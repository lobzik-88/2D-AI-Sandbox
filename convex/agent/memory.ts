import { safeSlice } from '../util/text';
import { currentLocale, type Locale } from '../i18n';
import { stFor } from '../i18n/server';
import { v } from 'convex/values';
import { ActionCtx, DatabaseReader, internalMutation, internalQuery } from '../_generated/server';
import { Doc, Id } from '../_generated/dataModel';
import { internal } from '../_generated/api';
import { LLMMessage, chatCompletion, fetchEmbedding } from '../util/llm';
import { asyncMap } from '../util/asyncMap';
import { GameId, agentId, conversationId, playerId } from '../aiTown/ids';
import { SerializedPlayer } from '../aiTown/player';
import { memoryFields } from './schema';

// How long to wait before updating a memory's last access time.
export const MEMORY_ACCESS_THROTTLE = 300_000; // In ms
// We fetch 10x the number of memories by relevance, to have more candidates
// for sorting by relevance + recency + importance.
const MEMORY_OVERFETCH = 10;
const selfInternal = internal.agent.memory;

export type Memory = Doc<'memories'>;
export type MemoryType = Memory['data']['type'];
export type MemoryOfType<T extends MemoryType> = Omit<Memory, 'data'> & {
  data: Extract<Memory['data'], { type: T }>;
};

export async function rememberObservation(
  ctx: ActionCtx,
  args: {
    agentId: GameId<'agents'>;
    playerId: GameId<'players'>;
    description: string;
    kind?: 'sighting' | 'thought' | 'outcome' | 'gift';
  },
): Promise<void> {
  const description = safeSlice(args.description.trim(), 300);
  if (!description) return;
  const kind = args.kind ?? 'thought';
  const importance = kind === 'gift' ? 4 : kind === 'outcome' ? 1 : kind === 'sighting' ? 1 : 3;
  const { embedding } = await fetchEmbedding(description);
  await ctx.runMutation(selfInternal.insertMemory, {
    agentId: args.agentId,
    playerId: args.playerId,
    description,
    importance,
    lastAccess: Date.now(),
    data: { type: 'observation', kind },
    embedding,
  });
}

export const THOUGHT_DEDUPE_WINDOW_MS = 15 * 60_000;
export const SIGHTING_DEDUPE_WINDOW_MS = 5 * 60_000;
export const OUTCOME_DEDUPE_WINDOW_MS = 60 * 60_000;

export function normalizeMemoryDescription(description: string): string {
  return description.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?;:]+$/u, '');
}

export function isDuplicateObservation(
  existing: { description: string; data?: any; lastAccess?: number; _creationTime?: number }[],
  incoming: { description: string; data?: any },
  now: number,
): boolean {
  const desc = normalizeMemoryDescription(incoming.description);
  // Подарки — отдельные социальные события: не схлопывать два подарка подряд.
  if (incoming.data?.kind === 'gift') return false;
  for (const row of existing) {
    if (row.data?.type !== 'observation') continue;
    if (normalizeMemoryDescription(row.description) !== desc) continue;
    const kind = row.data?.kind ?? 'thought';
    const windowMs =
      kind === 'outcome'
        ? OUTCOME_DEDUPE_WINDOW_MS
        : kind === 'sighting'
          ? SIGHTING_DEDUPE_WINDOW_MS
          : THOUGHT_DEDUPE_WINDOW_MS;
    const at = row.lastAccess ?? row._creationTime ?? 0;
    if (now - at < windowMs) return true;
  }
  return false;
}

// ─── Prompt-memory selection ───────────────────────────────────────────────

export type PromptMemoryEntry = {
  description: string;
  kind?: 'sighting' | 'thought' | 'conversation' | 'outcome' | 'gift';
  importance?: number;
  _creationTime: number;
};

/**
 * Pick memories for the decision prompt.
 *
 * Rules:
 *  1. Sort by _creationTime desc (fresh first).
 *  2. Deduplicate by description — first occurrence wins.
 *  3. If any `conversation` row is < 24 h old, the newest one gets 1 slot.
 *  4. Cap `sighting` at 2 in the final selection.
 *  5. Fill remaining slots with remaining unique entries (thoughts, stale conversations).
 */
export function pickPromptMemories(
  entries: PromptMemoryEntry[],
  limit: number,
  nowMs: number,
): string[] {
  if (entries.length === 0 || limit <= 0) return [];

  // 1. Sort by importance-decayed score (newer + more important wins; ties: newer first).
  const DECAY_TAU_MS = 3 * 24 * 60 * 60 * 1000;
  const scoreOf = (e: PromptMemoryEntry): number => {
    const age = Math.max(0, nowMs - e._creationTime);
    return (e.importance ?? 3) * Math.exp(-age / DECAY_TAU_MS);
  };
  const sorted = [...entries].sort((a, b) => {
    const diff = scoreOf(b) - scoreOf(a);
    return diff !== 0 ? diff : b._creationTime - a._creationTime;
  });

  // 2. Deduplicate by description (keep first = newest)
  const seen = new Set<string>();
  const unique: PromptMemoryEntry[] = [];
  for (const entry of sorted) {
    if (seen.has(entry.description)) continue;
    seen.add(entry.description);
    unique.push(entry);
  }

  const HOURS_24 = 24 * 60 * 60 * 1000;
  const cutoff = nowMs - HOURS_24;

  // 3. Find forced conversation (fresh, type = 'conversation')
  let forcedConversation: PromptMemoryEntry | null = null;
  for (const entry of unique) {
    if (entry.kind === 'conversation' && entry._creationTime > cutoff) {
      forcedConversation = entry;
      break;
    }
  }

  const result: PromptMemoryEntry[] = [];
  let sightingCount = 0;

  // Helper: add entry if we haven't exceeded limit and sighting cap
  function tryAdd(entry: PromptMemoryEntry): boolean {
    if (result.length >= limit) return false;
    if (entry.kind === 'sighting' && sightingCount >= 2) return false;
    result.push(entry);
    if (entry.kind === 'sighting') sightingCount++;
    return true;
  }

  // 4. Forced conversation gets its slot
  if (forcedConversation) {
    tryAdd(forcedConversation);
  }

  // 4b. Свежее craft-наблюдение («🎉 … сложил(а) … — получился …», ≤ 2 ч) — форс-слот:
  //     горизонтальный перенос должен доходить до соседа в ближайших решениях (владелец, 27.12.2026).
  const CRAFT_OBS_WINDOW_MS = 2 * 60 * 60 * 1000;
  let forcedCraft: PromptMemoryEntry | null = null;
  for (const entry of unique) {
    if (entry._creationTime > nowMs - CRAFT_OBS_WINDOW_MS && (entry.description ?? '').startsWith('🎉')) {
      forcedCraft = entry;
      break;
    }
  }
  if (forcedCraft && forcedCraft !== forcedConversation) {
    tryAdd(forcedCraft);
  }

  // 5. Fill remaining from unique list
  for (const entry of unique) {
    if (entry === forcedConversation || entry === forcedCraft) continue;
    if (result.length >= limit) break;
    tryAdd(entry);
  }

  return result.map((e) => e.description);
}

// ─── Legacy helpers ────────────────────────────────────────────────────────

export async function rememberConversation(
  ctx: ActionCtx,
  worldId: Id<'worlds'>,
  agentId: GameId<'agents'>,
  playerId: GameId<'players'>,
  conversationId: GameId<'conversations'>,
  lang: Locale = currentLocale(),
) {
  const data = await ctx.runQuery(selfInternal.loadConversation, {
    worldId,
    playerId,
    conversationId,
  });
  const { player, otherPlayer } = data;
  const messages = await ctx.runQuery(selfInternal.loadMessages, { worldId, conversationId });
  if (!messages.length) {
    return;
  }

  const llmMessages: LLMMessage[] = [
    {
      role: 'user',
      content: stFor(lang, 'Ты — {name}. Ты только что поговорил(а) с {other}. Перескажи беседу кратко от первого лица по-русски и скажи, понравилось ли общение.', { name: player.name, other: otherPlayer.name }),
    },
  ];
  const authors = new Set<GameId<'players'>>();
  for (const message of messages) {
    const author = message.author === player.id ? player : otherPlayer;
    authors.add(author.id as GameId<'players'>);
    const recipient = message.author === player.id ? otherPlayer : player;
    llmMessages.push({
      role: 'user',
      content: `${author.name} to ${recipient.name}: ${message.text}`,
    });
  }
  llmMessages.push({ role: 'user', content: 'Summary:' });
  const { content } = await chatCompletion({
    messages: llmMessages,
    max_tokens: 500,
  });
  const description = `Conversation with ${otherPlayer.name} at ${new Date(
    data.conversation._creationTime,
  ).toLocaleString()}: ${content}`;
  const importance = await calculateImportance(description, lang);
  const { embedding } = await fetchEmbedding(description);
  authors.delete(player.id as GameId<'players'>);
  await ctx.runMutation(selfInternal.insertMemory, {
    agentId,
    playerId: player.id,
    description,
    importance,
    lastAccess: messages[messages.length - 1]._creationTime,
    data: {
      type: 'conversation',
      conversationId,
      playerIds: [...authors],
    },
    embedding,
  });
  await reflectOnMemories(ctx, worldId, playerId, lang);
  return description;
}

export const loadConversation = internalQuery({
  args: {
    worldId: v.id('worlds'),
    playerId,
    conversationId,
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) {
      throw new Error(`World ${args.worldId} not found`);
    }
    const player = world.players.find((p) => p.id === args.playerId);
    if (!player) {
      throw new Error(`Player ${args.playerId} not found`);
    }
    const playerDescription = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId).eq('playerId', args.playerId))
      .first();
    if (!playerDescription) {
      throw new Error(`Player description for ${args.playerId} not found`);
    }
    const conversation = await ctx.db
      .query('archivedConversations')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId).eq('id', args.conversationId))
      .first();
    if (!conversation) {
      throw new Error(`Conversation ${args.conversationId} not found`);
    }
    const otherParticipator = await ctx.db
      .query('participatedTogether')
      .withIndex('conversation', (q) =>
        q
          .eq('worldId', args.worldId)
          .eq('player1', args.playerId)
          .eq('conversationId', args.conversationId),
      )
      .first();
    if (!otherParticipator) {
      throw new Error(
        `Couldn't find other participant in conversation ${args.conversationId} with player ${args.playerId}`,
      );
    }
    const otherPlayerId = otherParticipator.player2;
    let otherPlayer: SerializedPlayer | Doc<'archivedPlayers'> | null =
      world.players.find((p) => p.id === otherPlayerId) ?? null;
    if (!otherPlayer) {
      otherPlayer = await ctx.db
        .query('archivedPlayers')
        .withIndex('worldId', (q) => q.eq('worldId', world._id).eq('id', otherPlayerId))
        .first();
    }
    if (!otherPlayer) {
      throw new Error(`Conversation ${args.conversationId} other player not found`);
    }
    const otherPlayerDescription = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId).eq('playerId', otherPlayerId))
      .first();
    if (!otherPlayerDescription) {
      throw new Error(`Player description for ${otherPlayerId} not found`);
    }
    return {
      player: { ...player, name: playerDescription.name },
      conversation,
      otherPlayer: { ...otherPlayer, name: otherPlayerDescription.name },
    };
  },
});

export async function searchMemories(
  ctx: ActionCtx,
  playerId: GameId<'players'>,
  searchEmbedding: number[],
  n: number = 3,
) {
  const candidates = await ctx.vectorSearch('memoryEmbeddings', 'embedding', {
    vector: searchEmbedding,
    filter: (q) => q.eq('playerId', playerId),
    limit: n * MEMORY_OVERFETCH,
  });
  const rankedMemories = await ctx.runMutation(selfInternal.rankAndTouchMemories, {
    candidates,
    n,
  });
  return rankedMemories.map(({ memory }) => memory);
}

function makeRange(values: number[]) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  return [min, max] as const;
}

function normalize(value: number, range: readonly [number, number]) {
  const [min, max] = range;
  // When every candidate has the same value (often true for importance) the
  // range is zero. Dividing by it would make every overall score NaN.
  if (max === min) return 0;
  return (value - min) / (max - min);
}

export const rankAndTouchMemories = internalMutation({
  args: {
    candidates: v.array(v.object({ _id: v.id('memoryEmbeddings'), _score: v.number() })),
    n: v.number(),
  },
  handler: async (ctx, args) => {
    const ts = Date.now();
    const relatedMemories = await asyncMap(args.candidates, async ({ _id }) => {
      const memory = await ctx.db
        .query('memories')
        .withIndex('embeddingId', (q) => q.eq('embeddingId', _id))
        .first();
      if (!memory) throw new Error(`Memory for embedding ${_id} not found`);
      return memory;
    });

    // TODO: fetch <count> recent memories and <count> important memories
    // so we don't miss them in case they were a little less relevant.
    const recencyScore = relatedMemories.map((memory) => {
      const hoursSinceAccess = (ts - memory.lastAccess) / 1000 / 60 / 60;
      return 0.99 ** Math.floor(hoursSinceAccess);
    });
    const relevanceRange = makeRange(args.candidates.map((c) => c._score));
    const importanceRange = makeRange(relatedMemories.map((m) => m.importance));
    const recencyRange = makeRange(recencyScore);
    const memoryScores = relatedMemories.map((memory, idx) => ({
      memory,
      overallScore:
        normalize(args.candidates[idx]._score, relevanceRange) +
        normalize(memory.importance, importanceRange) +
        normalize(recencyScore[idx], recencyRange),
    }));
    memoryScores.sort((a, b) => b.overallScore - a.overallScore);
    const accessed = memoryScores.slice(0, args.n);
    await asyncMap(accessed, async ({ memory }) => {
      if (memory.lastAccess < ts - MEMORY_ACCESS_THROTTLE) {
        await ctx.db.patch(memory._id, { lastAccess: ts });
      }
    });
    return accessed;
  },
});

export const loadMessages = internalQuery({
  args: {
    worldId: v.id('worlds'),
    conversationId,
  },
  handler: async (ctx, args): Promise<Doc<'messages'>[]> => {
    const messages = await ctx.db
      .query('messages')
      .withIndex('conversationId', (q) =>
        q.eq('worldId', args.worldId).eq('conversationId', args.conversationId),
      )
      .collect();
    return messages;
  },
});

async function calculateImportance(description: string, lang: Locale = currentLocale()) {
  const { content: importanceRaw } = await chatCompletion({
    messages: [
      {
        role: 'user',
        content: stFor(lang, 'Оцени важность воспоминания для персонажа по шкале от 0 (бытовое) до 9 (крайне важное). Ответь только цифрой.\nВоспоминание: {description}', { description }),
      },
    ],
    temperature: 0.0,
    max_tokens: 1,
  });

  let importance = parseFloat(importanceRaw);
  if (isNaN(importance)) {
    importance = +(importanceRaw.match(/\d+/)?.[0] ?? NaN);
  }
  if (isNaN(importance)) {
    console.debug('Could not parse memory importance from: ', importanceRaw);
    importance = 5;
  }
  return importance;
}

const { embeddingId: _embeddingId, ...memoryFieldsWithoutEmbeddingId } = memoryFields;

export const insertMemory = internalMutation({
  args: {
    agentId,
    embedding: v.array(v.float64()),
    ...memoryFieldsWithoutEmbeddingId,
  },
  handler: async (ctx, { agentId: _, embedding, ...memory }): Promise<void> => {
    const recent = await ctx.db
      .query('memories')
      .withIndex('playerId', (q) => q.eq('playerId', memory.playerId))
      .order('desc')
      .take(30);
    if (isDuplicateObservation(recent as any[], { description: memory.description, data: memory.data }, Date.now())) {
      return;
    }
    const embeddingId = await ctx.db.insert('memoryEmbeddings', {
      playerId: memory.playerId,
      embedding,
    });
    await ctx.db.insert('memories', {
      ...memory,
      embeddingId,
    });
  },
});

export const insertReflectionMemories = internalMutation({
  args: {
    worldId: v.id('worlds'),
    playerId,
    reflections: v.array(
      v.object({
        description: v.string(),
        relatedMemoryIds: v.array(v.id('memories')),
        importance: v.number(),
        embedding: v.array(v.float64()),
      }),
    ),
  },
  handler: async (ctx, { playerId, reflections }) => {
    const lastAccess = Date.now();
    for (const { embedding, relatedMemoryIds, ...rest } of reflections) {
      const embeddingId = await ctx.db.insert('memoryEmbeddings', {
        playerId,
        embedding,
      });
      await ctx.db.insert('memories', {
        playerId,
        embeddingId,
        lastAccess,
        ...rest,
        data: {
          type: 'reflection',
          relatedMemoryIds,
        },
      });
    }
  },
});

async function reflectOnMemories(
  ctx: ActionCtx,
  worldId: Id<'worlds'>,
  playerId: GameId<'players'>,
  lang: Locale = currentLocale(),
) {
  const { memories, lastReflectionTs, name } = await ctx.runQuery(
    internal.agent.memory.getReflectionMemories,
    {
      worldId,
      playerId,
      numberOfItems: 100,
    },
  );

  // should only reflect if lastest 100 items have importance score of >500
  const sumOfImportanceScore = memories
    .filter((m) => m._creationTime > (lastReflectionTs ?? 0))
    .reduce((acc, curr) => acc + curr.importance, 0);
  const shouldReflect = sumOfImportanceScore > 500;

  if (!shouldReflect) {
    return false;
  }
  console.debug('sum of importance score = ', sumOfImportanceScore);
  console.debug('Reflecting...');
  const prompt = ['[Output only JSON]', stFor(lang, 'Ты — {name}. Твои утверждения:', { name })];
  memories.forEach((m, idx) => {
    prompt.push(`${idx}: ${m.description}`);
  });
  prompt.push(stFor(lang, 'Сделай 3 вывода высокого уровня по-русски.'));
  prompt.push(stFor(lang, 'Формат ответа: JSON-массив объектов {"insight": строка, "statementIds": [номера утверждений]}.'));

  const { content: reflection } = await chatCompletion({
    messages: [
      {
        role: 'user',
        content: prompt.join('\n'),
      },
    ],
  });

  try {
    const insights = JSON.parse(reflection) as { insight: string; statementIds: number[] }[];
    const memoriesToSave = await asyncMap(insights, async (item) => {
      const relatedMemoryIds = item.statementIds.map((idx: number) => memories[idx]._id);
      const importance = await calculateImportance(item.insight, lang);
      const { embedding } = await fetchEmbedding(item.insight);
      console.debug('adding reflection memory...', item.insight);
      return {
        description: item.insight,
        embedding,
        importance,
        relatedMemoryIds,
      };
    });

    await ctx.runMutation(selfInternal.insertReflectionMemories, {
      worldId,
      playerId,
      reflections: memoriesToSave,
    });
  } catch (e) {
    console.error('error saving or parsing reflection', e);
    console.debug('reflection', reflection);
    return false;
  }
  return true;
}
export const getReflectionMemories = internalQuery({
  args: { worldId: v.id('worlds'), playerId, numberOfItems: v.number() },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) {
      throw new Error(`World ${args.worldId} not found`);
    }
    const player = world.players.find((p) => p.id === args.playerId);
    if (!player) {
      throw new Error(`Player ${args.playerId} not found`);
    }
    const playerDescription = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId).eq('playerId', args.playerId))
      .first();
    if (!playerDescription) {
      throw new Error(`Player description for ${args.playerId} not found`);
    }
    const memories = await ctx.db
      .query('memories')
      .withIndex('playerId', (q) => q.eq('playerId', player.id))
      .order('desc')
      .take(args.numberOfItems);

    const lastReflection = await ctx.db
      .query('memories')
      .withIndex('playerId_type', (q) =>
        q.eq('playerId', args.playerId).eq('data.type', 'reflection'),
      )
      .order('desc')
      .first();

    return {
      name: playerDescription.name,
      memories,
      lastReflectionTs: lastReflection?._creationTime,
    };
  },
});

export async function latestMemoryOfType<T extends MemoryType>(
  db: DatabaseReader,
  playerId: GameId<'players'>,
  type: T,
) {
  const entry = await db
    .query('memories')
    .withIndex('playerId_type', (q) => q.eq('playerId', playerId).eq('data.type', type))
    .order('desc')
    .first();
  if (!entry) return null;
  return entry as MemoryOfType<T>;
}

// Last N observation + conversation memories for one player —
// fetched as full rows, then pickPromptMemories selects the best.
export const recentObservations = internalQuery({
  args: { playerId, limit: v.number() },
  handler: async (ctx, args) => {
    const n = Math.max(1, Math.min(10, Math.floor(args.limit)));

    // Fetch both observation and conversation types.
    // Глубокий срез observations (60): ищем свежее craft-наблюдение «🎉 …» (горизонтальный перенос),
    // даже если оно уже вытеснено из последних n мыслей (27.12.2026, владелец).
    const observationsAll = await ctx.db
      .query('memories')
      .withIndex('playerId_type', (q: any) =>
        q.eq('playerId', args.playerId as any).eq('data.type', 'observation'),
      )
      .order('desc')
      .take(Math.max(n, 60));
    const observations = observationsAll.slice(0, n);
    const freshCraftCutoff = Date.now() - 2 * 60 * 60 * 1000;
    for (const m of observationsAll.slice(n)) {
      if (
        m._creationTime > freshCraftCutoff &&
        typeof m.description === 'string' &&
        m.description.startsWith('🎉')
      ) {
        observations.push(m);
        break;
      }
    }

    const conversations = await ctx.db
      .query('memories')
      .withIndex('playerId_type', (q: any) =>
        q.eq('playerId', args.playerId as any).eq('data.type', 'conversation'),
      )
      .order('desc')
      .take(n);

    // Merge and deduplicate by description (keep newest)
    const merged: typeof observations = [];
    const seenDescriptions = new Set<string>();
    const all = [...observations, ...conversations];
    for (const m of all) {
      if (seenDescriptions.has(m.description)) continue;
      seenDescriptions.add(m.description);
      merged.push(m);
    }

    return merged;
  },
});

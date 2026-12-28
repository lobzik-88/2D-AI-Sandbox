import { safeSlice } from '../util/text';
import { v } from 'convex/values';
import { internalAction, internalMutation, internalQuery } from '../_generated/server';
import { WorldMap, serializedWorldMap } from './worldMap';
import { rememberConversation, rememberObservation } from '../agent/memory';
import { GameId, agentId, conversationId, playerId } from './ids';
import {
  continueConversationMessage,
  leaveConversationMessage,
  startConversationMessage,
} from '../agent/conversation';
import { assertNever } from '../util/assertNever';
import { serializedAgent } from './agent';
import {
  ACTIVITIES,
  activityDescription,
  ACTIVITY_COOLDOWN,
  CONVERSATION_COOLDOWN,
  PLAYER_CONVERSATION_COOLDOWN,
} from '../constants';
import { distance } from '../util/geometry';
import { insertInput } from './insertInput';
import { api, internal } from '../_generated/api';
import { sleep } from '../util/sleep';
import { serializedPlayer, Player } from './player';
import { serializedWorldItem, serializedPlot, serializedNode, serializedAppleTree, fishingSpotsValidator } from './world';
import { constructionSiteValidator } from './construction';
import { votingStateValidator } from './voting';
import { newsItemValidator } from './news';
import { millStateValidator } from './mill';
import { landValidator } from './lands';
import { buildPerception } from './perception';
import { activityAvailable } from './agentActions';
import { buildDecisionMessages, parseDecisionReply } from './agentPrompt';
import type { Locale } from '../i18n';
import { stFor } from '../i18n/server';
import { eventJson } from './events';
import { serializePlan } from './agentPlan';
import { chatCompletion, getAgentChatConfig } from '../util/llm';
import { pickPromptMemories } from '../agent/memory';

export const agentRememberGift = internalAction({
  args: {
    agentId,
    playerId,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    await rememberObservation(ctx, {
      agentId: args.agentId as GameId<'agents'>,
      playerId: args.playerId as GameId<'players'>,
      description: args.description,
      kind: 'gift',
    });
  },
});

/** Наблюдение соседа: кто-то успешно провёл опыт (26.12.2026, аудит). Только текст, без авто-обучения. */
export const agentRememberCraft = internalAction({
  args: {
    agentId,
    playerId,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    await rememberObservation(ctx, {
      agentId: args.agentId as GameId<'agents'>,
      playerId: args.playerId as GameId<'players'>,
      description: args.description,
      kind: 'thought',
    });
  },
});

/** Мысль персонажа (record_thought) → память (26.12.2026, аудит): гипотезы переживают таймаут. */
export const agentRememberThought = internalAction({
  args: {
    agentId,
    playerId,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    await rememberObservation(ctx, {
      agentId: args.agentId as GameId<'agents'>,
      playerId: args.playerId as GameId<'players'>,
      description: args.description,
      kind: 'thought',
    });
  },
});

export const agentRememberConversation = internalAction({
  args: {
    worldId: v.id('worlds'),
    playerId,
    agentId,
    conversationId,
    operationId: v.string(),
  },
  handler: async (ctx, args) => {
    const lang: Locale = ((await ctx.runQuery(internal.world.worldLocale, { worldId: args.worldId })) ?? 'ru') as Locale;
    await rememberConversation(
      ctx,
      args.worldId,
      args.agentId as GameId<'agents'>,
      args.playerId as GameId<'players'>,
      args.conversationId as GameId<'conversations'>,
      lang,
    );
    await sleep(Math.random() * 1000);
    await ctx.runMutation(api.aiTown.main.sendInput, {
      worldId: args.worldId,
      name: 'finishRememberConversation',
      args: {
        agentId: args.agentId,
        operationId: args.operationId,
      },
    });
  },
});

export const agentGenerateMessage = internalAction({
  args: {
    worldId: v.id('worlds'),
    playerId,
    agentId,
    conversationId,
    otherPlayerId: playerId,
    operationId: v.string(),
    type: v.union(v.literal('start'), v.literal('continue'), v.literal('leave')),
    messageUuid: v.string(),
  },
  handler: async (ctx, args) => {
    const lang: Locale = ((await ctx.runQuery(internal.world.worldLocale, { worldId: args.worldId })) ?? 'ru') as Locale;
    let completionFn;
    switch (args.type) {
      case 'start':
        completionFn = startConversationMessage;
        break;
      case 'continue':
        completionFn = continueConversationMessage;
        break;
      case 'leave':
        completionFn = leaveConversationMessage;
        break;
      default:
        assertNever(args.type);
    }
    let text: string;
    try {
      text = await completionFn(
        ctx,
        args.worldId,
        args.conversationId as GameId<'conversations'>,
        args.playerId as GameId<'players'>,
        args.otherPlayerId as GameId<'players'>,
        lang,
      );
      try {
        await ctx.runMutation(internal.aiTown.llmHealth.recordLlmSuccess, { worldId: args.worldId });
      } catch { /* здоровье LLM не должно ломать разговор */ }
    } catch (err) {
      try {
        await ctx.runMutation(internal.aiTown.llmHealth.recordLlmFailure, {
          worldId: args.worldId,
          error: safeSlice(String(err), 300),
        });
      } catch { /* здоровье LLM не должно маскировать ошибку */ }
      throw err;
    }

    await ctx.runMutation(internal.aiTown.agentOperations.agentSendMessage, {
      worldId: args.worldId,
      conversationId: args.conversationId,
      agentId: args.agentId,
      playerId: args.playerId,
      text,
      messageUuid: args.messageUuid,
      leaveConversation: args.type === 'leave',
      operationId: args.operationId,
    });
  },
});

export const agentDoSomething = internalAction({
  args: {
    worldId: v.id('worlds'),
    identity: v.optional(v.string()),
    plan: v.optional(v.string()),
    agentCharacter: v.optional(v.string()),
    agentName: v.optional(v.string()),
    player: v.object(serializedPlayer),
    agent: v.object(serializedAgent),
    map: v.object(serializedWorldMap),
    otherFreePlayers: v.array(v.object(serializedPlayer)),
    operationId: v.string(),
    items: v.array(v.object(serializedWorldItem)),
    players: v.array(v.object(serializedPlayer)),
    trades: v.optional(v.array(v.object({
      id: v.string(),
      aId: v.string(),
      bId: v.string(),
      aOffer: v.object({
        items: v.array(v.object({ itemType: v.string(), count: v.number() })),
        gold: v.number(),
      }),
      bOffer: v.object({
        items: v.array(v.object({ itemType: v.string(), count: v.number() })),
        gold: v.number(),
      }),
      aConfirmed: v.boolean(),
      bConfirmed: v.boolean(),
      created: v.optional(v.number()),
      kind: v.optional(v.string()),
    }))),
    tradeInvites: v.optional(
      v.array(
        v.object({
          id: v.string(),
          fromId: v.string(),
          toId: v.string(),
          kind: v.string(),
          created: v.number(),
          acceptedAt: v.optional(v.number()),
        }),
      ),
    ),
    shops: v.optional(
      v.array(
        v.object({
          id: v.string(),
          name: v.string(),
          zoneId: v.optional(v.string()),
          position: v.object({ x: v.number(), y: v.number() }),
          stock: v.array(v.object({ itemType: v.string(), count: v.number() })),
        }),
      ),
    ),
    plots: v.optional(v.array(v.object(serializedPlot))),
    nodes: v.optional(v.array(v.object(serializedNode))),
    appleTrees: v.optional(v.array(v.object(serializedAppleTree))),
    constructions: v.optional(v.array(constructionSiteValidator)),
    mill: v.optional(millStateValidator),
    lands: v.optional(v.array(landValidator)),
    voting: v.optional(votingStateValidator),
    fishingSpots: v.optional(fishingSpotsValidator),
    news: v.optional(v.array(newsItemValidator)),
    conversationInvite: v.optional(v.object({ playerId: v.string(), name: v.optional(v.string()) })),
    notes: v.optional(
      v.array(
        v.object({
          id: v.string(),
          authorId: v.string(),
          authorName: v.string(),
          text: v.string(),
          createdAt: v.number(),
        }),
      ),
    ),
    lastBoardReadAt: v.optional(v.number()),
    notice: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { player, agent } = args;
    const lang: Locale = ((await ctx.runQuery(internal.world.worldLocale, { worldId: args.worldId })) ?? 'ru') as Locale;
    const agentChat = getAgentChatConfig(args.agentCharacter, args.agentName);
    const map = new WorldMap(args.map);
    const now = Date.now();
    // Don't try to start a new conversation if we were just in one.
    const justLeftConversation =
      agent.lastConversation && now < agent.lastConversation + CONVERSATION_COOLDOWN;
    // Don't try again if we recently tried to find someone to invite.
    const recentlyAttemptedInvite =
      agent.lastInviteAttempt && now < agent.lastInviteAttempt + CONVERSATION_COOLDOWN;
    // A short thought (💭) or an explicit wait (⏳) is not a real activity: after it expires the NPC
    // must make a fresh LLM decision, not get a random wanderDestination (that bug carried Bob away
    // from the garden right after his "Иду к огороду" thought).
    const transientActivity = player.activity?.emoji === '💭' || player.activity?.emoji === '⏳';
    const recentActivity =
      player.activity && !transientActivity && now < player.activity.until + ACTIVITY_COOLDOWN;
    // Inside an active trade the NPC must still think (trade_confirm / trade_offer / trade_cancel),
    // even though the 'Торгуется' status keeps recentActivity true.
    const inTradeNow = (args.trades ?? []).some(
      (t: any) => t.aId === player.id || t.bId === player.id,
    );
    // Decide whether to do an activity or wander somewhere.
    if (!player.pathfinding || args.notice) {
      if (!args.notice && !inTradeNow && (recentActivity || justLeftConversation)) {
        await sleep(Math.random() * 1000);
        await ctx.runMutation(api.aiTown.main.sendInput, {
          worldId: args.worldId,
          name: 'finishDoSomething',
          args: {
            operationId: args.operationId,
            agentId: agent.id,
            destination: wanderDestination(map),
          },
        });
        return;
      } else {
        // LLM-based decision
        const players = args.players.map((p: any) => new Player(p));
        let approach;
        try {
          if (agent.approach) {
            const ap = JSON.parse(agent.approach);
            if (ap && typeof ap.label === 'string' && typeof ap.action === 'string') {
              approach = { label: ap.label, action: ap.action, x: Number(ap.x), y: Number(ap.y) };
            }
          }
        } catch { /* ignore malformed */ }
        const perception = buildPerception({
          map,
          lang,
          players,
          items: args.items,
          selfId: player.id,
          trades: args.trades ?? [],
          tradeInvites: args.tradeInvites ?? [],
          shops: args.shops ?? [],
          plots: args.plots ?? [],
          nodes: args.nodes ?? [],
          appleTrees: args.appleTrees ?? [],
          constructions: args.constructions ?? [],
          mill: args.mill,
          lands: args.lands ?? [],
          voting: args.voting,
          fishingSpots: args.fishingSpots ?? {},
          news: args.news ?? [],
          lastActionError: agent.lastActionError,
          conversationInvite: args.conversationInvite,
          notes: args.notes ?? [],
          lastBoardReadAt: args.lastBoardReadAt ?? 0,
          approach,
          now,
        });

        // Auto-observation: remember newly seen items (das-22)
        // Deduplicate fresh items by description, and skip if description
        // already exists among the player's last 20 observations.
        let seen: string[] = [];
        try {
          const a = JSON.parse(agent.seenItems ?? '[]');
          if (Array.isArray(a)) seen = a.filter((x: unknown) => typeof x === 'string') as string[];
        } catch {}
        const freshItems = perception.visible.items.filter((it) => !seen.includes(it.id)).slice(0, 2);
        let existingDescriptions: string[] = [];
        try {
          const recentObs = await ctx.runQuery(internal.agent.memory.recentObservations, {
            playerId: player.id as GameId<'players'>,
            limit: 20,
          });
          existingDescriptions = recentObs.map((m: any) => m.description);
        } catch {
          existingDescriptions = [];
        }
        const deduped = new Set<string>();
        for (const it of freshItems) {
          const desc = stFor(lang, 'Вижу рядом {name} ({type})', { name: it.name, type: it.type });
          if (deduped.has(desc) || existingDescriptions.includes(desc)) continue;
          deduped.add(desc);
          await rememberObservation(ctx, {
            agentId: agent.id as GameId<'agents'>,
            playerId: player.id as GameId<'players'>,
            description: desc,
            kind: 'sighting',
          });
        }
        const nextSeen = JSON.stringify([...seen, ...freshItems.map((it) => it.id)].slice(-50));

        // Failure outcome (low weight, deduped); never store record_thought as memory.
        if (agent.lastActionError) {
          try {
            const parsed = JSON.parse(agent.lastActionError);
            if (parsed && typeof parsed.message === 'string' && parsed.message.trim()) {
              const act = parsed.action ?? 'action';
              const base = parsed.message.startsWith(`${act}:`) ? parsed.message : `${act}: ${parsed.message}`;
              const desc = safeSlice(`🎯 ${base}`, 240);
              if (!existingDescriptions.includes(desc) && !deduped.has(desc)) {
                deduped.add(desc);
                await rememberObservation(ctx, {
                  agentId: agent.id as GameId<'agents'>,
                  playerId: player.id as GameId<'players'>,
                  description: desc,
                  kind: 'outcome',
                });
              }
            }
          } catch { /* malformed error state */ }
        }

        // Recent observations + conversations -> pickPromptMemories -> prompt
        let recentObs: string[] = [];
        try {
          const rawMemories = await ctx.runQuery(internal.agent.memory.recentObservations, {
            playerId: player.id as GameId<'players'>,
            limit: 20,
          });
          const promptMemories = rawMemories.map((m: any) => ({
            description: m.description,
            kind: m.data?.kind === 'sighting' || m.data?.kind === 'thought' || m.data?.kind === 'outcome' || m.data?.kind === 'gift'
              ? m.data.kind
              : m.data?.type === 'conversation'
                ? 'conversation'
                : undefined,
            importance: m.importance,
            _creationTime: m._creationTime,
          }));
          recentObs = pickPromptMemories(promptMemories, 5, Date.now());
        } catch {
          recentObs = [];
        }
        const messagesForLlm = buildDecisionMessages(perception, {
          memories: recentObs,
          notice: args.notice,
          identity: args.identity,
          plan: args.plan,
          lang,
        });
        const t0 = Date.now();
        let content: string;
        try {
          const res = await chatCompletion({
            messages: messagesForLlm,
            // 400 по умолчанию; при включённом размышлении (--reasoning-budget > 0)
            // думание съедает весь бюджет ответа — поднимать LLM_DECISION_MAX_TOKENS
            // (например 1600 под budget 1024 + сам JSON-ответ).
            max_tokens: Number(process.env.LLM_DECISION_MAX_TOKENS ?? 400),
            // Размышление включаем ТОЛЬКО для решения (per-call): остальные вызовы
            // (память, разговоры) остаются без thinking при LLM_DISABLE_THINKING=1.
            ...(process.env.LLM_DECISION_THINKING === '1'
              ? { chat_template_kwargs: { enable_thinking: true } }
              : {}),
          }, agentChat);
          content = res.content as string;
          try {
            await ctx.runMutation(internal.aiTown.llmHealth.recordLlmSuccess, { worldId: args.worldId });
          } catch { /* здоровье LLM не должно ломать решение */ }
        } catch (err) {
          try {
            await ctx.runMutation(internal.aiTown.llmHealth.recordLlmFailure, {
              worldId: args.worldId,
              error: safeSlice(String(err), 300),
            });
          } catch { /* здоровье LLM не должно маскировать ошибку */ }
          throw err;
        }
        const latencyMs = Date.now() - t0;
        const { valid, rejected } = parseDecisionReply(content, perception, lang);
        try {
          await ctx.runMutation(internal.aiTown.events.append, {
            worldId: args.worldId,
            t: Date.now(),
            actor: player.id,
            kind: 'decision',
            payload: eventJson({
              agentId: agent.id,
              model: agentChat.model,
              promptChars: JSON.stringify(messagesForLlm).length,
              latencyMs,
              rawReply: safeSlice(String(content ?? ''), 2000),
              notice: args.notice ? safeSlice(String(args.notice), 240) : undefined,
              valid: valid.map((a) => a.type),
              rejected: (rejected ?? []).map((r: any) => ({
                type: r.action?.type ?? r.type ?? '?',
                reason: r.reason ?? String(r),
              })),
            }),
          });
        } catch { /* logging must not break the decision */ }
        if (valid.length > 0 || args.notice) {
          await ctx.runMutation(api.aiTown.main.sendInput, {
            worldId: args.worldId,
            name: 'finishDecideActions',
            args: {
              operationId: args.operationId,
              agentId: agent.id,
              plan: serializePlan(valid),
              seenItems: nextSeen,
              ...(args.notice ? { urgent: true } : {}),
            },
          });
          return;
        }
        // Fallback: random available activity when LLM returns nothing valid
        const available = ACTIVITIES.map((a, idx) => ({ a, idx })).filter(
          ({ a, idx }) => a.active !== false && activityAvailable(idx, perception.self) === undefined,
        );
        const picked = available[Math.floor(Math.random() * available.length)] ?? {
          a: ACTIVITIES[1],
          idx: 1,
        };
        const activity = picked.a;
        const activityText = activityDescription(picked.idx, lang);
        try {
          await ctx.runMutation(internal.aiTown.events.append, {
            worldId: args.worldId,
            t: Date.now(),
            actor: player.id,
            kind: 'fallback',
            payload: eventJson({
              activity: activityText,
              emoji: activity.emoji,
              duration: activity.duration,
            }),
          });
        } catch { /* logging must not break the decision */ }
        await sleep(Math.random() * 1000);
        await ctx.runMutation(api.aiTown.main.sendInput, {
          worldId: args.worldId,
          name: 'finishDoSomething',
          args: {
            operationId: args.operationId,
            agentId: agent.id,
            activity: {
              description: activityText,
              emoji: activity.emoji,
              until: Date.now() + activity.duration,
            },
          },
        });
        return;
      }
    }
    const invitee =
      justLeftConversation || recentlyAttemptedInvite
        ? undefined
        : await ctx.runQuery(internal.aiTown.agentOperations.findConversationCandidate, {
            now,
            worldId: args.worldId,
            player: args.player,
            otherFreePlayers: args.otherFreePlayers,
          });

    // TODO: We hit a lot of OCC errors on sending inputs in this file. It's
    // easy for them to get scheduled at the same time and line up in time.
    await sleep(Math.random() * 1000);
    await ctx.runMutation(api.aiTown.main.sendInput, {
      worldId: args.worldId,
      name: 'finishDoSomething',
      args: {
        operationId: args.operationId,
        agentId: args.agent.id,
        invitee,
      },
    });
  },
});

function wanderDestination(worldMap: WorldMap) {
  // Wander someonewhere at least one tile away from the edge.
  return {
    x: 1 + Math.floor(Math.random() * (worldMap.width - 2)),
    y: 1 + Math.floor(Math.random() * (worldMap.height - 2)),
  };
}

// These live here rather than in agent.ts so the browser can import the
// Agent class (through world.ts) without pulling in convex/_generated/server.
export const agentSendMessage = internalMutation({
  args: {
    worldId: v.id('worlds'),
    conversationId,
    agentId,
    playerId,
    text: v.string(),
    messageUuid: v.string(),
    leaveConversation: v.boolean(),
    operationId: v.string(),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    // Поздний ответ протухшей операции (ACTION_TIMEOUT 60 с уже истёк, агент успел начать
    // новое действие) не должен попадать в ленту: иначе дубли реплик и «фантомные» сообщения,
    // которые не учитываются в conversation.numMessages. Сверяем operationId с живой операцией.
    const agent = world?.agents.find((a) => a.id === args.agentId);
    if (!agent || agent.inProgressOperation?.operationId !== args.operationId) {
      console.debug(`drop stale agentSendMessage ${args.operationId} from ${args.agentId}`);
      return;
    }
    const hasConvo = world?.conversations.some((c) => c.id === args.conversationId) ?? false;
    if (hasConvo) {
      await ctx.db.insert('messages', {
        conversationId: args.conversationId,
        author: args.playerId,
        text: args.text,
        messageUuid: args.messageUuid,
        worldId: args.worldId,
      });
    }
    await insertInput(ctx, args.worldId, 'agentFinishSendingMessage', {
      conversationId: args.conversationId,
      agentId: args.agentId,
      timestamp: Date.now(),
      leaveConversation: args.leaveConversation,
      operationId: args.operationId,
    });
  },
});

export const findConversationCandidate = internalQuery({
  args: {
    now: v.number(),
    worldId: v.id('worlds'),
    player: v.object(serializedPlayer),
    otherFreePlayers: v.array(v.object(serializedPlayer)),
  },
  handler: async (ctx, { now, worldId, player, otherFreePlayers }) => {
    const { position } = player;
    const candidates = [];

    for (const otherPlayer of otherFreePlayers) {
      // Find the latest conversation we're both members of.
      const lastMember = await ctx.db
        .query('participatedTogether')
        .withIndex('edge', (q) =>
          q.eq('worldId', worldId).eq('player1', player.id).eq('player2', otherPlayer.id),
        )
        .order('desc')
        .first();
      if (lastMember) {
        if (now < lastMember.ended + PLAYER_CONVERSATION_COOLDOWN) {
          continue;
        }
      }
      candidates.push({ id: otherPlayer.id, position });
    }

    // Sort by distance and take the nearest candidate.
    candidates.sort((a, b) => distance(a.position, position) - distance(b.position, position));
    return candidates[0]?.id;
  },
});

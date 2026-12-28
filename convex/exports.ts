import { v } from 'convex/values';
import { query } from './_generated/server';
import { requireMeatAdmin } from './accounts';
import { worldLang } from './i18n';
import {
  buildChronicle,
  type ChronicleAgentDescription,
  type ChronicleEvent,
  type ChronicleMemory,
  type ChroniclePlayerDescription,
} from './aiTown/chronicle';
import { buildRunReport } from './aiTown/runReport';

/**
 * Выгрузки для мясного админа: хроника по главам и отчёт о прогоне.
 *
 * Читаем только последние события/воспоминания (мир живёт долго, а лимиты
 * транзакции Convex — 32k документов / 16 MiB), но сортируем по времени
 * по возрастанию, чтобы текущий прогон не терялся. Память в схеме не имеет
 * worldId, поэтому фильтруем её по игрокам этого мира.
 */
const MAX_EVENTS = 10000;
const MAX_MEMORIES = 5000;
const MAX_MEMORIES_PER_PLAYER = 2000;

type DbCtx = { db: any };

async function loadWorldEvents(ctx: DbCtx, worldId: any) {
  const rows: any[] = await ctx.db
    .query('events')
    .withIndex('by_world_time', (q: any) => q.eq('worldId', worldId))
    .order('desc')
    .take(MAX_EVENTS);
  return rows.slice().sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
}

async function loadWorldMemories(
  ctx: DbCtx,
  world: any,
  playerDescriptions: any[],
) {
  const playerIds = new Set<string>();
  for (const p of (world?.players ?? []) as any[]) {
    if (p?.id) playerIds.add(String(p.id));
  }
  for (const a of (world?.agents ?? []) as any[]) {
    if (a?.playerId) playerIds.add(String(a.playerId));
  }
  for (const d of playerDescriptions) {
    if (d?.playerId) playerIds.add(String(d.playerId));
  }

  const rows: any[] = [];
  let remaining = MAX_MEMORIES;
  for (const pid of playerIds) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, MAX_MEMORIES_PER_PLAYER);
    const found: any[] = await ctx.db
      .query('memories')
      .withIndex('playerId', (q: any) => q.eq('playerId', pid))
      .order('desc')
      .take(take);
    if (!found.length) continue;
    rows.push(...found);
    remaining -= found.length;
  }
  return rows.slice().sort((a, b) => (a._creationTime ?? 0) - (b._creationTime ?? 0));
}

/**
 * Главы хроники (.md) для мира: события/память/описания жителей + состояние
 * мира. Детерминированно, без LLM. Только мясной админ.
 */
export const chronicleExport = query({
  args: { worldId: v.id('worlds'), token: v.string() },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    await requireMeatAdmin(ctx, args.token, lang);
    if (!world) {
      throw new Error(`Invalid world ID: ${args.worldId}`);
    }

    const events = await loadWorldEvents(ctx, args.worldId);
    const playerDescriptions = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .collect();
    const agentDescriptions = await ctx.db
      .query('agentDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .collect();
    const memories = await loadWorldMemories(ctx, world, playerDescriptions);

    const result = buildChronicle({
      events: events as ChronicleEvent[],
      memories: memories as ChronicleMemory[],
      playerDescriptions: playerDescriptions as ChroniclePlayerDescription[],
      agentDescriptions: agentDescriptions as ChronicleAgentDescription[],
      world: world as any,
      lang,
    });

    return {
      files: result.chapters.map((chapter) => ({
        name: chapter.name,
        content: chapter.markdown,
      })),
    };
  },
});

/**
 * Отчёт о текущем прогоне: markdown + CSV для сравнения. Только мясной админ.
 */
export const runReportExport = query({
  args: { worldId: v.id('worlds'), token: v.string() },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    await requireMeatAdmin(ctx, args.token, lang);
    if (!world) {
      throw new Error(`Invalid world ID: ${args.worldId}`);
    }

    const events = await loadWorldEvents(ctx, args.worldId);
    const playerDescriptions = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .collect();
    const worldStatus = await ctx.db
      .query('worldStatus')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .first();
    const memories = await loadWorldMemories(ctx, world, playerDescriptions);

    const report = buildRunReport(
      {
        events,
        worlds: world,
        worldStatus: worldStatus ?? {},
        playerDescriptions,
        memories,
      },
      lang,
    );

    return { markdown: report.markdown, csv: report.csv };
  },
});

import { v } from 'convex/values';
import { internalMutation, internalQuery, type MutationCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import { safeSlice, stripLoneSurrogates } from '../util/text';

export function eventJson(value: unknown, max = 4000): string {
  try {
    return stripLoneSurrogates(safeSlice(JSON.stringify(value), max));
  } catch {
    return '{"_unserializable":true}';
  }
}

export async function recordEvent(
  ctx: MutationCtx,
  e: { worldId: Id<'worlds'>; t: number; actor: string; kind: string; payload: string },
): Promise<void> {
  await ctx.db.insert('events', { worldId: e.worldId, t: e.t, actor: e.actor, kind: e.kind, payload: e.payload });
}

export const append = internalMutation({
  args: { worldId: v.id('worlds'), t: v.number(), actor: v.string(), kind: v.string(), payload: v.string() },
  handler: async (ctx, args) => {
    await recordEvent(ctx, args);
  },
});

export const list = internalQuery({
  args: {
    worldId: v.id('worlds'),
    since: v.optional(v.number()),
    until: v.optional(v.number()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    let results = await ctx.db
      .query('events')
      .withIndex('by_world_time', (qq) => qq.eq('worldId', args.worldId))
      .order('asc')
      .take(Math.min(args.limit ?? 500, 5000));
    // Apply time range filters in memory (Convex index only supports upper-bound
    // on the second key after eq on the first key).
    if (args.since != null || args.until != null) {
      results = results.filter((e) => {
        if (args.since != null && e.t < args.since) return false;
        if (args.until != null && e.t > args.until) return false;
        return true;
      });
    }
    return results;
  },
});

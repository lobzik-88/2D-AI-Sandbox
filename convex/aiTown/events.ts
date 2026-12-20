import { v } from 'convex/values';
import { internalMutation, type MutationCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';

export function eventJson(value: unknown, max = 4000): string {
  try {
    return JSON.stringify(value).slice(0, max);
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

import { v } from 'convex/values';
import { mutation } from './_generated/server';
import { internal } from './_generated/api';

// Local sandbox helper: stop the engine and wipe every table except the
// embeddings cache. Run `convex run init` afterwards to build a fresh world.
export const resetWorld = mutation({
  handler: async (ctx) => {
    const ws = await ctx.db.query('worldStatus').first();
    if (ws) {
      const engine = await ctx.db.get(ws.engineId);
      if (engine?.running) {
        await ctx.db.patch(ws.engineId, {
          running: false,
          generationNumber: engine.generationNumber + 1,
        });
      }
    }
    await ctx.runMutation(internal.testing.wipeAllTables, {});
    return 'wipe scheduled; run init next';
  },
});

// One-off helper for the local sandbox: update agent/player descriptions
// in place (the world was created from the original English characters.ts).
export const updateProfiles = mutation({
  args: {
    updates: v.array(
      v.object({
        oldName: v.string(),
        name: v.string(),
        identity: v.string(),
        plan: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.query('worlds').first();
    if (!world) {
      throw new Error('No world');
    }
    const pds = await ctx.db.query('playerDescriptions').collect();
    const ads = await ctx.db.query('agentDescriptions').collect();
    const updated: string[] = [];
    for (const u of args.updates) {
      const pd = pds.find((p) => p.name === u.oldName);
      if (!pd) {
        continue;
      }
      await ctx.db.patch(pd._id, { name: u.name, description: u.identity });
      const player = world.players.find((p) => p.id === pd.playerId);
      const agent = player && world.agents.find((a) => a.playerId === pd.playerId);
      const ad = agent && ads.find((a) => a.agentId === agent.id);
      if (ad) {
        await ctx.db.patch(ad._id, { identity: u.identity, plan: u.plan });
      }
      updated.push(u.name);
    }
    return updated;
  },
});

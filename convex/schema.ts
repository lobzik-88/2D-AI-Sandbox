import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { agentTables } from './agent/schema';
import { aiTownTables } from './aiTown/schema';
import { conversationId, playerId } from './aiTown/ids';
import { engineTables } from './engine/schema';

export default defineSchema({
  music: defineTable({
    storageId: v.string(),
    type: v.union(v.literal('background'), v.literal('player')),
  }),

  messages: defineTable({
    conversationId,
    messageUuid: v.string(),
    author: playerId,
    text: v.string(),
    worldId: v.optional(v.id('worlds')),
  })
    .index('conversationId', ['worldId', 'conversationId'])
    .index('messageUuid', ['conversationId', 'messageUuid']),

  // Map drafts drawn in the in-game paint editor. Drafts never touch `maps`/`worlds`
  // until an adult manually approves and promotes them.
  mapDrafts: defineTable({
    name: v.string(),
    width: v.number(),
    height: v.number(),
    tileSetUrl: v.string(),
    tileSetDimX: v.number(),
    tileSetDimY: v.number(),
    tileDim: v.number(),
    bgTiles: v.array(v.array(v.array(v.number()))),
    objectTiles: v.array(v.array(v.array(v.number()))),
    animatedSprites: v.array(
      v.object({
        x: v.number(),
        y: v.number(),
        w: v.number(),
        h: v.number(),
        layer: v.number(),
        sheet: v.string(),
        animation: v.string(),
      }),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index('by_updated', ['updatedAt']),

  ...agentTables,
  ...aiTownTables,
  ...engineTables,
});

import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import type { Locale } from './i18n';
import { stFor } from './i18n/server';

// Visual map data for drafts: keep the same tileset/layer layout as `maps` so an
// approved draft can later be promoted to a real world map without conversion.
export const DRAFT_TILESET_URL = '/ai-town/assets/gentle-obj.png';
export const DRAFT_TILESET_DIM_X = 1440;
export const DRAFT_TILESET_DIM_Y = 1024;
export const DRAFT_TILE_DIM = 32;
export const DRAFT_TILESET_COLS = DRAFT_TILESET_DIM_X / DRAFT_TILE_DIM; // 45
export const DRAFT_TILESET_ROWS = DRAFT_TILESET_DIM_Y / DRAFT_TILE_DIM; // 32
export const DRAFT_TILE_COUNT = DRAFT_TILESET_COLS * DRAFT_TILESET_ROWS; // 1440

export const MIN_DRAFT_SIZE = 2;
export const MAX_DRAFT_SIZE = 96;
export const DRAFT_BG_LAYERS = 2;
export const DRAFT_OBJECT_LAYERS = 2;
export const DEFAULT_DRAFT_SIZE = 10;

// Ground tile used to seed a blank map / newly revealed cells when resizing.
// 271 is the grass tile that fills most of gentle's bgTiles[0].
export const DEFAULT_GROUND_TILE = 271;

const animatedSpriteValidator = v.object({
  x: v.number(),
  y: v.number(),
  w: v.number(),
  h: v.number(),
  layer: v.number(),
  sheet: v.string(),
  animation: v.string(),
});

type Layer = number[][];

export function validateDraftLayerShape(layer: unknown, width: number, height: number): string | null {
  if (!Array.isArray(layer)) return 'layer is not an array';
  if (layer.length !== width) return `layer width ${layer.length} != ${width}`;
  for (let x = 0; x < width; x++) {
    const column = layer[x];
    if (!Array.isArray(column)) return `layer column ${x} is not an array`;
    if (column.length !== height) return `layer column ${x} height ${column.length} != ${height}`;
    for (let y = 0; y < height; y++) {
      const value = column[y];
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        return `layer[${x}][${y}] is not an integer tile id`;
      }
      if (value < -1 || value >= DRAFT_TILE_COUNT) {
        return `layer[${x}][${y}] tile id ${value} out of range (-1..${DRAFT_TILE_COUNT - 1})`;
      }
    }
  }
  return null;
}

export function validateDraftMap(args: {
  width: number;
  height: number;
  bgTiles: Layer[];
  objectTiles: Layer[];
}): string | null {
  const { width, height, bgTiles, objectTiles } = args;
  if (!Number.isInteger(width) || !Number.isInteger(height)) return 'width/height must be integers';
  if (width < MIN_DRAFT_SIZE || width > MAX_DRAFT_SIZE) {
    return `width must be ${MIN_DRAFT_SIZE}..${MAX_DRAFT_SIZE}`;
  }
  if (height < MIN_DRAFT_SIZE || height > MAX_DRAFT_SIZE) {
    return `height must be ${MIN_DRAFT_SIZE}..${MAX_DRAFT_SIZE}`;
  }
  if (!Array.isArray(bgTiles) || bgTiles.length !== DRAFT_BG_LAYERS) {
    return `bgTiles must have ${DRAFT_BG_LAYERS} layers`;
  }
  if (!Array.isArray(objectTiles) || objectTiles.length !== DRAFT_OBJECT_LAYERS) {
    return `objectTiles must have ${DRAFT_OBJECT_LAYERS} layers`;
  }
  for (let i = 0; i < bgTiles.length; i++) {
    const err = validateDraftLayerShape(bgTiles[i], width, height);
    if (err) return `bgTiles[${i}]: ${err}`;
  }
  for (let i = 0; i < objectTiles.length; i++) {
    const err = validateDraftLayerShape(objectTiles[i], width, height);
    if (err) return `objectTiles[${i}]: ${err}`;
  }
  return null;
}

export const listMapDrafts = query({
  args: {},
  handler: async (ctx) => {
    const drafts = await ctx.db.query('mapDrafts').withIndex('by_updated').order('desc').take(100);
    return drafts.map((d) => ({
      _id: d._id,
      name: d.name,
      width: d.width,
      height: d.height,
      updatedAt: d.updatedAt,
    }));
  },
});

export const getMapDraft = query({
  args: { id: v.id('mapDrafts') },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.id);
  },
});

export const currentMapForDraft = query({
  args: {},
  handler: async (ctx) => {
    const statuses = await ctx.db.query('worldStatus').collect();
    const status = statuses.find((s) => s.isDefault) ?? statuses[0];
    if (!status) return null;
    const map = await ctx.db
      .query('maps')
      .withIndex('worldId', (q) => q.eq('worldId', status.worldId))
      .first();
    if (!map) return null;
    return {
      width: map.width,
      height: map.height,
      bgTiles: map.bgTiles,
      objectTiles: map.objectTiles,
      animatedSprites: map.animatedSprites,
    };
  },
});

export const createMapDraft = mutation({
  args: {
    width: v.number(),
    height: v.number(),
    bgTiles: v.array(v.array(v.array(v.number()))),
    objectTiles: v.array(v.array(v.array(v.number()))),
    animatedSprites: v.optional(v.array(animatedSpriteValidator)),
    lang: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const lang: Locale = args.lang === 'en' ? 'en' : 'ru';
    const err = validateDraftMap(args);
    if (err) throw new Error(stFor(lang, 'Некорректная карта: {err}', { err }));
    const now = Date.now();
    const drafts = await ctx.db.query('mapDrafts').collect();
    const used = new Set(drafts.map((d) => d.name));
    const prefix = lang === 'en' ? 'Draft' : 'Черновик';
    let n = drafts.length + 1;
    while (used.has(`${prefix} ${n}`)) n++;
    const name = `${prefix} ${n}`;
    const id = await ctx.db.insert('mapDrafts', {
      name,
      width: args.width,
      height: args.height,
      tileSetUrl: DRAFT_TILESET_URL,
      tileSetDimX: DRAFT_TILESET_DIM_X,
      tileSetDimY: DRAFT_TILESET_DIM_Y,
      tileDim: DRAFT_TILE_DIM,
      bgTiles: args.bgTiles,
      objectTiles: args.objectTiles,
      animatedSprites: args.animatedSprites ?? [],
      createdAt: now,
      updatedAt: now,
    });
    return { id, name };
  },
});

export const updateMapDraft = mutation({
  args: {
    id: v.id('mapDrafts'),
    width: v.number(),
    height: v.number(),
    bgTiles: v.array(v.array(v.array(v.number()))),
    objectTiles: v.array(v.array(v.array(v.number()))),
    animatedSprites: v.optional(v.array(animatedSpriteValidator)),
    lang: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const lang: Locale = args.lang === 'en' ? 'en' : 'ru';
    const existing = await ctx.db.get(args.id);
    if (!existing) throw new Error(stFor(lang, 'Черновик не найден'));
    const err = validateDraftMap(args);
    if (err) throw new Error(stFor(lang, 'Некорректная карта: {err}', { err }));
    await ctx.db.patch(args.id, {
      width: args.width,
      height: args.height,
      bgTiles: args.bgTiles,
      objectTiles: args.objectTiles,
      ...(args.animatedSprites !== undefined ? { animatedSprites: args.animatedSprites } : {}),
      updatedAt: Date.now(),
    });
    return { id: args.id, name: existing.name };
  },
});

export const deleteMapDraft = mutation({
  args: { id: v.id('mapDrafts') },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.id);
    if (!existing) return null;
    await ctx.db.delete(args.id);
    return null;
  },
});

import { Infer, ObjectType, v } from 'convex/values';
import type { Zone } from '../../data/zones';
import { findZoneAt } from '../../data/zones';

// `layer[position.x][position.y]` is the tileIndex or -1 if empty.
const tileLayer = v.array(v.array(v.number()));
export type TileLayer = Infer<typeof tileLayer>;

const animatedSprite = {
  x: v.number(),
  y: v.number(),
  w: v.number(),
  h: v.number(),
  layer: v.number(),
  sheet: v.string(),
  animation: v.string(),
};
export type AnimatedSprite = ObjectType<typeof animatedSprite>;

const serializedZone = {
  id: v.string(),
  name: v.string(),
  description: v.string(),
  kind: v.string(),
  bounds: v.object({
    x: v.number(),
    y: v.number(),
    width: v.number(),
    height: v.number(),
  }),
} as any;
export type SerializedZone = ObjectType<typeof serializedZone>;

export const serializedWorldMap = {
  width: v.number(),
  height: v.number(),

  tileSetUrl: v.string(),
  //  Width & height of tileset image, px.
  tileSetDimX: v.number(),
  tileSetDimY: v.number(),

  // Tile size in pixels (assume square)
  tileDim: v.number(),
  bgTiles: v.array(v.array(v.array(v.number()))),
  objectTiles: v.array(tileLayer),
  animatedSprites: v.array(v.object(animatedSprite)),
  zones: v.optional(v.array(v.object(serializedZone))),
};
export type SerializedWorldMap = ObjectType<typeof serializedWorldMap>;

// Background tileset ids that are water (river/pond tiles in gentle.js bgtiles[0]).
export const WATER_TILE_IDS = new Set([319, 361, 362, 363, 406, 407, 408, 451, 452, 453, 499, 544, 589, 634]);

export class WorldMap {
  width: number;
  height: number;

  tileSetUrl: string;
  tileSetDimX: number;
  tileSetDimY: number;

  tileDim: number;

  bgTiles: TileLayer[];
  objectTiles: TileLayer[];
  animatedSprites: AnimatedSprite[];
  zones: Zone[];

  constructor(serialized: SerializedWorldMap) {
    this.width = serialized.width;
    this.height = serialized.height;
    this.tileSetUrl = serialized.tileSetUrl;
    this.tileSetDimX = serialized.tileSetDimX;
    this.tileSetDimY = serialized.tileSetDimY;
    this.tileDim = serialized.tileDim;
    this.bgTiles = serialized.bgTiles;
    this.objectTiles = serialized.objectTiles;
    this.animatedSprites = serialized.animatedSprites;
    this.zones = (serialized.zones ?? []) as Zone[];
  }

  serialize(): SerializedWorldMap {
    return {
      width: this.width,
      height: this.height,
      tileSetUrl: this.tileSetUrl,
      tileSetDimX: this.tileSetDimX,
      tileSetDimY: this.tileSetDimY,
      tileDim: this.tileDim,
      bgTiles: this.bgTiles,
      objectTiles: this.objectTiles,
      animatedSprites: this.animatedSprites,
      zones: this.zones,
    };
  }

  getZoneAt(x: number, y: number): Zone | undefined {
    return findZoneAt(this.zones, x, y);
  }

  /** True when the background tile at (tileX, tileY) is a water tile (any of the water tileset ids). */
  isWaterAt(tileX: number, tileY: number): boolean {
    const layer = this.bgTiles[0];
    if (!layer) return false;
    const col = layer[Math.floor(tileX)];
    if (!col) return false;
    return WATER_TILE_IDS.has(col[Math.floor(tileY)] as number);
  }

  /**
   * True when a player standing at (x, y) (position in tile units) is on land right next to water:
   * any of the 8 neighbouring tiles is water and its centre is within 1.6 tiles (ortho ~1.0, diagonal ~1.41).
   */
  isWaterNear(x: number, y: number): boolean {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        if (!this.isWaterAt(tx + dx, ty + dy)) continue;
        const cx = tx + dx + 0.5;
        const cy = ty + dy + 0.5;
        if (Math.hypot(x - cx, y - cy) <= 1.6) return true;
      }
    }
    return false;
  }

  getZoneById(id: string): Zone | undefined {
    return this.zones.find((z) => z.id === id);
  }

  /**
   * Ближайшая зона заданного вида в пределах `margin` тайлов (Chebyshev-рамка, как isNearZoneKind).
   * Для рыбалки: если игрок стоит внутри fishing-зоны или рядом с ней, вернёт именно этот спот.
   */
  nearestZoneOfKind(kind: string, x: number, y: number, margin = 1): Zone | undefined {
    let best: Zone | undefined;
    let bestD = Infinity;
    for (const z of this.zones) {
      if (z.kind !== kind) continue;
      const b = z.bounds;
      if (x < b.x - margin || x > b.x + b.width + margin || y < b.y - margin || y > b.y + b.height + margin) {
        continue;
      }
      const nx = Math.max(b.x, Math.min(b.x + b.width, x));
      const ny = Math.max(b.y, Math.min(b.y + b.height, y));
      const d = Math.hypot(x - nx, y - ny);
      if (d < bestD) {
        best = z;
        bestD = d;
      }
    }
    return best;
  }

  /** True when (x, y) (tile units) lies within `margin` tiles (Chebyshev) of any zone of the given kind. */
  isNearZoneKind(kind: string, x: number, y: number, margin = 1): boolean {
    for (const z of this.zones) {
      if (z.kind !== kind) continue;
      const b = z.bounds;
      if (x >= b.x - margin && x <= b.x + b.width + margin && y >= b.y - margin && y <= b.y + b.height + margin) {
        return true;
      }
    }
    return false;
  }
}

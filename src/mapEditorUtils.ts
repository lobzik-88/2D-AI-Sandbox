import { lookupMessage, t, type Locale } from '../convex/i18n';

// Pure data helpers for the in-game map paint editor. Kept separate from the React
// component so layer/resize behaviour can be unit-tested without a DOM.

export const TILE_DIM = 32;
export const TILESET_URL = '/ai-town/assets/gentle-obj.png';
export const TILESET_DIM_X = 1440;
export const TILESET_DIM_Y = 1024;
export const TILESET_COLS = TILESET_DIM_X / TILE_DIM; // 45
export const TILESET_ROWS = TILESET_DIM_Y / TILE_DIM; // 32
export const TILE_COUNT = TILESET_COLS * TILESET_ROWS; // 1440

export const MIN_MAP_SIZE = 2;
export const MAX_MAP_SIZE = 96;
export const DEFAULT_MAP_SIZE = 10;
export const DEFAULT_GROUND_TILE = 271; // grass tile used across gentle's bgTiles[0]

export type TileLayer = number[][]; // [x][y]

export interface MapSprite {
  x: number;
  y: number;
  w: number;
  h: number;
  layer: number;
  sheet: string;
  animation: string;
}

export interface MapEditorData {
  width: number;
  height: number;
  bgTiles: TileLayer[];
  objectTiles: TileLayer[];
  animatedSprites: MapSprite[];
}

export interface LayerMeta {
  label: string;
  hint: string;
  blocked: boolean;
}

// These are the real layers of the game's map document (`maps.bgTiles` + `maps.objectTiles`),
// so a saved draft can be promoted to a real map without remapping tile data.
export const LAYER_META: LayerMeta[] = [
  { label: t('ru', 'ui.editor.layer.ground.label'), hint: t('ru', 'ui.editor.layer.ground.hint'), blocked: false },
  { label: t('ru', 'ui.editor.layer.decor.label'), hint: t('ru', 'ui.editor.layer.decor.hint'), blocked: false },
  { label: t('ru', 'ui.editor.layer.objects.label'), hint: t('ru', 'ui.editor.layer.objects.hint'), blocked: true },
  { label: t('ru', 'ui.editor.layer.objects2.label'), hint: t('ru', 'ui.editor.layer.objects2.hint'), blocked: true },
];

export function emptyLayer(width: number, height: number, fill = -1): TileLayer {
  return Array.from({ length: width }, () => Array.from({ length: height }, () => fill));
}

export function createBlankMapData(
  width = DEFAULT_MAP_SIZE,
  height = DEFAULT_MAP_SIZE,
): MapEditorData {
  const w = clampSize(width);
  const h = clampSize(height);
  return {
    width: w,
    height: h,
    bgTiles: [
      emptyLayer(w, h, DEFAULT_GROUND_TILE), // ground
      emptyLayer(w, h, -1), // walkable decor
    ],
    objectTiles: [
      emptyLayer(w, h, -1), // blocking objects
      emptyLayer(w, h, -1), // second blocking layer, kept for map compatibility
    ],
    animatedSprites: [],
  };
}

export function clampSize(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MAP_SIZE;
  const n = Math.floor(value);
  return Math.max(MIN_MAP_SIZE, Math.min(MAX_MAP_SIZE, n));
}

export function clampTile(tile: number): number {
  if (!Number.isFinite(tile)) return -1;
  const n = Math.floor(tile);
  if (n < 0 || n >= TILE_COUNT) return -1;
  return n;
}

export function cloneLayers(layers: TileLayer[]): TileLayer[] {
  return layers.map((layer) => layer.map((column) => column.slice()));
}

export function cloneMapData(data: MapEditorData): MapEditorData {
  return {
    width: data.width,
    height: data.height,
    bgTiles: cloneLayers(data.bgTiles),
    objectTiles: cloneLayers(data.objectTiles),
    animatedSprites: data.animatedSprites.map((s) => ({ ...s })),
  };
}

export function getLayer(data: MapEditorData, layerIndex: number): TileLayer | undefined {
  if (layerIndex < data.bgTiles.length) return data.bgTiles[layerIndex];
  return data.objectTiles[layerIndex - data.bgTiles.length];
}

/** Set one tile on one of the 4 real map layers. Returns a new MapEditorData (or the same if no-op). */
export function paintTile(
  data: MapEditorData,
  layerIndex: number,
  x: number,
  y: number,
  tile: number,
): MapEditorData {
  if (x < 0 || y < 0 || x >= data.width || y >= data.height) return data;
  const value = tile < 0 ? -1 : clampTile(tile);
  const layer = getLayer(data, layerIndex);
  if (!layer) return data;
  if (layer[x]?.[y] === value) return data;
  const bgTiles = cloneLayers(data.bgTiles);
  const objectTiles = cloneLayers(data.objectTiles);
  const next: MapEditorData = { ...data, bgTiles, objectTiles };
  const target = getLayer(next, layerIndex)!;
  target[x][y] = value;
  return next;
}

/** True when any objectTiles layer has a non-empty tile at (x, y) — same rule as game collision. */
export function isCellBlocked(data: MapEditorData, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= data.width || y >= data.height) return false;
  for (const layer of data.objectTiles) {
    if (layer[x]?.[y] !== -1) return true;
  }
  return false;
}

/** Topmost non-empty tile in the cell (object layers first, then background layers). */
export function pickTileAt(
  data: MapEditorData,
  x: number,
  y: number,
): { layerIndex: number; tile: number } | null {
  if (x < 0 || y < 0 || x >= data.width || y >= data.height) return null;
  for (let i = data.objectTiles.length - 1; i >= 0; i--) {
    const t = data.objectTiles[i][x]?.[y];
    if (t !== undefined && t !== -1) return { layerIndex: data.bgTiles.length + i, tile: t };
  }
  for (let i = data.bgTiles.length - 1; i >= 0; i--) {
    const t = data.bgTiles[i][x]?.[y];
    if (t !== undefined && t !== -1) return { layerIndex: i, tile: t };
  }
  return null;
}

/** Count drawn (non-default) tiles that would be cropped away when resizing to newWidth × newHeight. */
export function countTilesOutside(data: MapEditorData, newWidth: number, newHeight: number): number {
  let count = 0;
  const countLayer = (layer: TileLayer, isGround: boolean) => {
    for (let x = 0; x < data.width; x++) {
      for (let y = 0; y < data.height; y++) {
        if (x < newWidth && y < newHeight) continue;
        const value = layer[x]?.[y];
        if (value === undefined || value === -1) continue;
        if (isGround && value === DEFAULT_GROUND_TILE) continue;
        count++;
      }
    }
  };
  data.bgTiles.forEach((layer, i) => countLayer(layer, i === 0));
  data.objectTiles.forEach((layer) => countLayer(layer, false));
  return count;
}

/**
 * Resize the map keeping all existing tiles inside the overlap. New cells are filled with
 * grass on the ground layer and -1 elsewhere. Content outside a shrunk area is cropped.
 */
export function resizeMapData(data: MapEditorData, newWidth: number, newHeight: number): MapEditorData {
  const w = clampSize(newWidth);
  const h = clampSize(newHeight);
  const copyLayers = (layers: TileLayer[], groundIndex?: number): TileLayer[] =>
    layers.map((layer, li) => {
      const next = emptyLayer(w, h, li === groundIndex ? DEFAULT_GROUND_TILE : -1);
      const maxX = Math.min(w, data.width);
      const maxY = Math.min(h, data.height);
      for (let x = 0; x < maxX; x++) {
        for (let y = 0; y < maxY; y++) {
          const value = layer[x]?.[y];
          if (value !== undefined) next[x][y] = value;
        }
      }
      return next;
    });
  return {
    width: w,
    height: h,
    bgTiles: copyLayers(data.bgTiles, 0),
    objectTiles: copyLayers(data.objectTiles),
    animatedSprites: data.animatedSprites.map((s) => ({ ...s })),
  };
}

const LAYER_KEYS = ['ground', 'decor', 'objects', 'objects2'] as const;

/** Localized layer label for the map editor. */
export function layerLabel(index: number, lang: Locale = 'ru'): string {
  const key = LAYER_KEYS[index];
  return key ? lookupMessageSafe(lang, `ui.editor.layer.${key}.label`) : '';
}

/** Localized layer hint for the map editor. */
export function layerHint(index: number, lang: Locale = 'ru'): string {
  const key = LAYER_KEYS[index];
  return key ? lookupMessageSafe(lang, `ui.editor.layer.${key}.hint`) : '';
}

function lookupMessageSafe(lang: Locale, key: string): string {
  return lookupMessage(lang, key) ?? '';
}

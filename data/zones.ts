import { lookupMessage, t, type Locale } from '../convex/i18n';
// Named landmark zones on the map (tile coordinates, inclusive bounds).
// No Convex imports — pure data + lookup utility.

// 'craft' (мастерская g3+, купленная из казны) и 'home' (домовладения) оставлены в типе на будущее —
// сами зоны home/kitchen/workshop из ZONES удалены 20.12.2026 как утратившие актуальность.
export type ZoneKind = 'garden' | 'water' | 'fishing' | 'mining' | 'craft' | 'shop' | 'home';

export interface ZoneBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Zone {
  id: string;
  name: string;
  description: string;
  kind: ZoneKind;
  bounds: ZoneBounds;
}

/**
 * First zone whose rectangular bounds contain tile (floor(x), floor(y)).
 * Works for both integer tile coords and fractional world positions (players stand between tile centres).
 * Bounds are inclusive in tiles: bx <= tx <= bx + width, by <= ty <= by + height (width=height=0 → 1 tile).
 */
export function findZoneAt(zones: Zone[], x: number, y: number): Zone | undefined {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  for (const zone of zones) {
    const { x: bx, y: by, width, height } = zone.bounds;
    if (
      tx >= bx &&
      tx <= bx + width &&
      ty >= by &&
      ty <= by + height
    ) {
      return zone;
    }
  }
  return undefined;
}

// Проходимые тайлы-подходы к рыбным местам (клик по споту → walk_to approach → fish).
export const FISHING_APPROACH: Record<string, { x: number; y: number }> = {
  fishing_1: { x: 22, y: 4 },
  fishing_2: { x: 28, y: 19 },
  fishing_3: { x: 28, y: 29 },
  fishing_4: { x: 32, y: 33 },
  fishing_5: { x: 36, y: 33 },
};

export const ZONES: Zone[] = [
  // Fishing spots (kind 'fishing'): a single WATER tile nested inside a water zone (bounds w=h=0 = 1 tile).
  // Listed FIRST so findZoneAt() returns the spot before the surrounding water zone.
  // You cannot stand on water: fishing is allowed when the angler stands within 2 tiles of a spot
  // (WorldMap.isNearZoneKind('fishing', x, y, 2)) — the nearest walkable bank is 1-2 tiles away;
  // collecting water works anywhere right at the bank.
  {
    id: 'fishing_1',
    name: t('ru', 'zone.fishing_1.name'),
    description: t('ru', 'zone.fishing_1.desc'),
    kind: 'fishing',
    bounds: { x: 22, y: 6, width: 0, height: 0 },
  },
  {
    id: 'fishing_2',
    name: t('ru', 'zone.fishing_2.name'),
    description: t('ru', 'zone.fishing_2.desc'),
    kind: 'fishing',
    bounds: { x: 28, y: 18, width: 0, height: 0 },
  },
  {
    id: 'fishing_3',
    name: t('ru', 'zone.fishing_3.name'),
    description: t('ru', 'zone.fishing_3.desc'),
    kind: 'fishing',
    bounds: { x: 28, y: 31, width: 0, height: 0 },
  },
  {
    id: 'fishing_4',
    name: t('ru', 'zone.fishing_4.name'),
    description: t('ru', 'zone.fishing_4.desc'),
    kind: 'fishing',
    bounds: { x: 32, y: 35, width: 0, height: 0 },
  },
  {
    id: 'fishing_5',
    name: t('ru', 'zone.fishing_5.name'),
    description: t('ru', 'zone.fishing_5.desc'),
    kind: 'fishing',
    bounds: { x: 36, y: 35, width: 0, height: 0 },
  },
  {
    id: 'garden',
    name: t('ru', 'zone.garden.name'),
    description: t('ru', 'zone.garden.desc'),
    kind: 'garden',
    bounds: { x: 12, y: 28, width: 9, height: 8 },
  },
  {
    id: 'pond',
    name: t('ru', 'zone.pond.name'),
    description: t('ru', 'zone.pond.desc'),
    kind: 'water',
    bounds: { x: 27, y: 31, width: 11, height: 8 },
  },
  {
    id: 'river',
    name: t('ru', 'zone.river.name'),
    description: t('ru', 'zone.river.desc'),
    kind: 'water',
    bounds: { x: 20, y: 0, width: 17, height: 27 },
  },
  {
    id: 'river_lower',
    name: t('ru', 'zone.river_lower.name'),
    description: t('ru', 'zone.river_lower.desc'),
    kind: 'water',
    bounds: { x: 24, y: 28, width: 8, height: 2 },
  },
  {
    id: 'mine',
    name: t('ru', 'zone.mine.name'),
    description: t('ru', 'zone.mine.desc'),
    kind: 'mining',
    bounds: { x: 0, y: 37, width: 4, height: 4 },
  },
  {
    id: 'shop',
    name: t('ru', 'zone.shop.name'),
    description: t('ru', 'zone.shop.desc'),
    kind: 'shop',
    bounds: { x: 8, y: 4, width: 6, height: 7 },
  },
  {
    id: 'tavern',
    name: t('ru', 'zone.tavern.name'),
    description: t('ru', 'zone.tavern.desc'),
    kind: 'shop',
    bounds: { x: 42, y: 10, width: 6, height: 2 },
  },
];

/** Localized zone name, by zone id. */
export function zoneName(zoneId: string, lang: Locale = 'ru'): string {
  return lookupMessage(lang, `zone.${zoneId}.name`) ?? ZONES.find((z) => z.id === zoneId)?.name ?? zoneId;
}

/** Localized zone description, by zone id. */
export function zoneDescription(zoneId: string, lang: Locale = 'ru'): string {
  return lookupMessage(lang, `zone.${zoneId}.desc`) ?? ZONES.find((z) => z.id === zoneId)?.description ?? '';
}

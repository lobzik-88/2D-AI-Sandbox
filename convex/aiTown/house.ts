import { v } from 'convex/values';

/**
 * Дом и его «зона»: завершённая частная стройка + признаки (features).
 *
 * Признаки — расширяемый набор: сейчас дом даёт кухню (готовка у дома быстрее костра)
 * и личный огород (3 грядки). В будущем сюда добавляются bed (отдых дома, этап 8)
 * и chest (сундук под замком); игрок сможет покупать апгрейды, добавляющие признаки.
 * Набор проверяется `houseFeatureValidator` (Convex-валидатор) и `normalizeHouseFeatures`.
 */
export const HOUSE_FEATURE_IDS = ['kitchen', 'garden', 'bed', 'chest'] as const;
export type HouseFeatureId = (typeof HOUSE_FEATURE_IDS)[number];

export const houseFeatureValidator = v.union(
  v.literal('kitchen'),
  v.literal('garden'),
  v.literal('bed'),
  v.literal('chest'),
);

/** Базовые признаки нового дома (кухня + огород). bed/chest — будущие апгрейды. */
export const DEFAULT_HOUSE_FEATURES: readonly HouseFeatureId[] = ['kitchen', 'garden'];

/** Дом — зона на 1 тайл шире участка (кольцо вокруг участка, где стоит игрок);
 *  зона привязана к участку, а не к смещённому footprint дома. */
export const HOUSE_ZONE_MARGIN = 1;

/** Исключения по зоне (владелец, 23.12.2026): у p4 зона расширена вправо до x32. */
export const HOUSE_ZONE_OVERRIDES: Record<string, { x: number; y: number; width: number; height: number }> = {
  p4: { x: 25, y: -1, width: 8, height: 6 }, // x25..32, y-1..4
};

export function houseZoneRect(land: { id: string; x: number; y: number; width: number; height: number }): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const override = HOUSE_ZONE_OVERRIDES[land.id];
  if (override) return override;
  return {
    x: land.x - HOUSE_ZONE_MARGIN,
    y: land.y - HOUSE_ZONE_MARGIN,
    width: land.width + HOUSE_ZONE_MARGIN * 2,
    height: land.height + HOUSE_ZONE_MARGIN * 2,
  };
}

/** Готовка дома быстрее костра: длительность ×0.7 (на 30% быстрее). */
export const HOUSE_COOK_DURATION_MULT = 0.7;

/** Будущий этап 8: множитель отдыха дома (с кроватью лучше). Пока только чистый helper. */
export const HOUSE_REST_MULT_NO_BED = 1;
export const HOUSE_REST_MULT_BED = 1.5;

/** Личный огород дома: ровно 3 грядки с западной стороны участка. */
export const PRIVATE_GARDEN_BEDS = 3;

export function normalizeHouseFeatures(raw: readonly string[] | undefined | null): HouseFeatureId[] {
  const seen = new Set<string>();
  for (const f of raw ?? []) {
    if ((HOUSE_FEATURE_IDS as readonly string[]).includes(f)) seen.add(f);
  }
  return HOUSE_FEATURE_IDS.filter((id) => seen.has(id));
}

/** Старые дома без поля features получают базовый набор; явный [] уважается. */
export function houseFeaturesOrDefault(raw: readonly string[] | undefined | null): HouseFeatureId[] {
  if (raw === undefined || raw === null) return [...DEFAULT_HOUSE_FEATURES];
  return normalizeHouseFeatures(raw);
}

export function hasHouseFeature(
  features: readonly string[] | undefined | null,
  id: HouseFeatureId,
): boolean {
  return normalizeHouseFeatures(features).includes(id);
}

/** Множитель отдыха дома: с bed — 1.5, без — 1.0 (сам отдых появится на этапе 8). */
export function houseRestMultiplier(features: readonly string[] | undefined | null): number {
  return hasHouseFeature(features, 'bed') ? HOUSE_REST_MULT_BED : HOUSE_REST_MULT_NO_BED;
}

export interface HouseZone {
  landId: string;
  siteId: string;
  ownerId: string;
  model?: string;
  features: HouseFeatureId[];
  /** Прямоугольник зоны (участок + HOUSE_ZONE_MARGIN), в тайлах. */
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ZoneSiteLike {
  id: string;
  kind?: string;
  ownerId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  status?: string;
}

interface ZoneLandLike {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  ownerId?: string;
  house?: { model?: string; siteId?: string; features?: readonly string[] };
}

/** Зоны всех завершённых частных домов: участок + признаки + кольцо вокруг участка.
 *  Геометрия зоны берётся от land (не от site): дом может стоять со смещением внутри зоны. */
export function houseZonesFromWorld(params: {
  lands?: readonly ZoneLandLike[];
  constructions?: readonly ZoneSiteLike[];
}): HouseZone[] {
  const sites = params.constructions ?? [];
  const zones: HouseZone[] = [];
  for (const land of params.lands ?? []) {
    if (!land.ownerId || !land.house) continue;
    const site =
      sites.find((s) => s.id === land.house!.siteId) ??
      sites.find((s) => s.kind === 'house' && s.id === `house_${land.id}`) ??
      sites.find((s) => s.kind === 'house' && s.ownerId === land.ownerId);
    if (!site || site.status !== 'completed') continue;
    const rect = houseZoneRect(land);
    zones.push({
      landId: land.id,
      siteId: site.id,
      ownerId: land.ownerId,
      ...(land.house.model ? { model: land.house.model } : {}),
      features: houseFeaturesOrDefault(land.house.features),
      ...rect,
    });
  }
  return zones;
}

export function isInHouseZone(
  zone: Pick<HouseZone, 'x' | 'y' | 'width' | 'height'>,
  pos: { x: number; y: number },
): boolean {
  const tx = Math.floor(pos.x);
  const ty = Math.floor(pos.y);
  return tx >= zone.x && tx < zone.x + zone.width && ty >= zone.y && ty < zone.y + zone.height;
}

export function houseZoneAt(
  zones: readonly HouseZone[],
  pos: { x: number; y: number },
): HouseZone | undefined {
  return zones.find((z) => isInHouseZone(z, pos));
}

/** Может ли игрок готовить в этой зоне: только владелец и только с признаком kitchen. */
export function canCookInHouseZone(zone: HouseZone, playerId: string): boolean {
  return zone.ownerId === playerId && zone.features.includes('kitchen');
}

/** Доступна ли домашняя готовка игроку прямо сейчас (завершённый свой дом + kitchen + в зоне). */
export function isHomeCookingAvailable(
  world: {
    lands?: readonly ZoneLandLike[];
    constructions?: readonly ZoneSiteLike[];
  } | undefined | null,
  playerId: string,
  pos: { x: number; y: number },
): boolean {
  if (!world) return false;
  const zone = houseZoneAt(houseZonesFromWorld(world), pos);
  return !!zone && canCookInHouseZone(zone, playerId);
}

/**
 * Личные грядки дома: 3 штуки. Раскладка владельца (23.12.2026) — проверена:
 * все 21 клетка лежат в зоне своего дома и на свободных тайлах карты.
 * Для неизвестных участков — fallback: западная сторона (x = land.x - 1, y = land.y + i).
 */
export const PRIVATE_GARDEN_LAYOUT: Record<string, Array<{ x: number; y: number }>> = {
  p1: [{ x: 44, y: 47 }, { x: 44, y: 45 }, { x: 44, y: 43 }],
  p2: [{ x: 47, y: 47 }, { x: 47, y: 45 }, { x: 47, y: 43 }],
  p3: [{ x: 55, y: 39 }, { x: 55, y: 41 }, { x: 55, y: 43 }],
  p4: [{ x: 32, y: 1 }, { x: 32, y: 3 }, { x: 30, y: 4 }],
  p5: [{ x: 15, y: 8 }, { x: 17, y: 8 }, { x: 19, y: 8 }],
  p6: [{ x: 32, y: 19 }, { x: 32, y: 21 }, { x: 32, y: 23 }],
  p7: [{ x: 8, y: 16 }, { x: 8, y: 14 }, { x: 8, y: 12 }],
};

export function privateGardenSlots(land: { id: string; x: number; y: number }): Array<{
  id: string;
  x: number;
  y: number;
}> {
  const layout = PRIVATE_GARDEN_LAYOUT[land.id];
  return Array.from({ length: PRIVATE_GARDEN_BEDS }, (_, i) => {
    const slot = layout?.[i];
    return {
      id: `garden_${land.id}_${i + 1}`,
      x: slot?.x ?? land.x - 1,
      y: slot?.y ?? land.y + i,
    };
  });
}

/**
 * Идемпотентно добавить личные грядки для завершённых домов (признак garden).
 * Вызывается при загрузке мира и на тике, после завершения стройки дома.
 */
export function ensurePrivateGardenPlots(world: {
  lands?: readonly ZoneLandLike[];
  constructions?: readonly ZoneSiteLike[];
  plots?: Array<{ id: string; x: number; y: number; ownerId?: string; landId?: string }>;
}): number {
  if (!world.plots) return 0;
  let added = 0;
  for (const zone of houseZonesFromWorld(world)) {
    if (!zone.features.includes('garden')) continue;
    const land = (world.lands ?? []).find((l) => l.id === zone.landId);
    if (!land) continue;
    for (const slot of privateGardenSlots({ id: land.id, x: land.x, y: land.y })) {
      if (world.plots.some((p) => p.id === slot.id)) continue;
      world.plots.push({
        id: slot.id,
        x: slot.x,
        y: slot.y,
        ownerId: zone.ownerId,
        landId: zone.landId,
      });
      added += 1;
    }
  }
  return added;
}

import {
  HOUSE_COOK_DURATION_MULT,
  HOUSE_REST_MULT_BED,
  HOUSE_REST_MULT_NO_BED,
  PRIVATE_GARDEN_BEDS,
  pruneRetiredGardenPlots,
  canCookInHouseZone,
  ensurePrivateGardenPlots,
  hasHouseFeature,
  houseFeaturesOrDefault,
  houseRestMultiplier,
  houseZonesFromWorld,
  isHomeCookingAvailable,
  isInHouseZone,
  normalizeHouseFeatures,
  privateGardenSlots,
} from './house';
import { DEFAULT_HOUSE_FEATURES } from './house';
import { RECIPES, craftDurationMs, stationBlockingError } from './crafting';

const LAND = {
  id: 'p1',
  x: 40,
  y: 44,
  width: 4,
  height: 4,
  ownerId: 'p:0',
  house: { model: 'cottage', price: 850, siteId: 'site:house:0', features: ['kitchen', 'garden'] },
};
const SITE = {
  id: 'site:house:0',
  kind: 'house',
  ownerId: 'p:0',
  x: 40,
  y: 44,
  width: 4,
  height: 4,
  status: 'completed',
};

describe('house features — проверяемый набор признаков', () => {
  it('базовый дом получает kitchen и garden; старые дома без features тоже', () => {
    expect(houseFeaturesOrDefault(undefined)).toEqual([...DEFAULT_HOUSE_FEATURES]);
    expect(houseFeaturesOrDefault([])).toEqual([]);
    expect(houseFeaturesOrDefault(['garden', 'bed'])).toEqual(['garden', 'bed']);
  });

  it('normalizeHouseFeatures отбрасывает неизвестные признаки и дубли', () => {
    expect(normalizeHouseFeatures(['chest', 'bogus', 'kitchen', 'kitchen'] as any)).toEqual([
      'kitchen',
      'chest',
    ]);
  });

  it('bed открывает отдых дома (множитель 1.5 вместо 1.0)', () => {
    expect(hasHouseFeature(['kitchen'], 'bed')).toBe(false);
    expect(houseRestMultiplier(['kitchen'])).toBe(HOUSE_REST_MULT_NO_BED);
    expect(houseRestMultiplier(['kitchen', 'bed'])).toBe(HOUSE_REST_MULT_BED);
  });
});

describe('house zone — завершённый дом + кольцо в 1 тайл', () => {
  it('строит зону только для completed дома и расширяет участок на 1 тайл', () => {
    const zones = houseZonesFromWorld({ lands: [LAND], constructions: [SITE] });
    expect(zones).toHaveLength(1);
    const z = zones[0];
    expect(z.landId).toBe('p1');
    expect(z.ownerId).toBe('p:0');
    expect(z.features).toEqual(['kitchen', 'garden']);
    expect(z).toMatchObject({ x: 39, y: 43, width: 6, height: 6 });
    expect(isInHouseZone(z, { x: 39.5, y: 45.5 })).toBe(true);
    expect(isInHouseZone(z, { x: 38.9, y: 45.5 })).toBe(false);
  });

  it('недостроенный дом зоны не даёт', () => {
    expect(
      houseZonesFromWorld({ lands: [LAND], constructions: [{ ...SITE, status: 'building' }] }),
    ).toEqual([]);
  });

  it('зона привязана к участку, а не к смещённому дому (p5: land 16,4 → zone 15,3)', () => {
    const p5land = { ...LAND, id: 'p5', x: 16, y: 4 };
    const p5site = { ...SITE, id: 'house_p5', x: 15, y: 3 };
    const z = houseZonesFromWorld({ lands: [p5land], constructions: [p5site] })[0];
    expect(z).toMatchObject({ x: 15, y: 3, width: 6, height: 6 });
  });

  it('p4: зона расширена до x25–32 (width 8), y-1..4', () => {
    const p4land = { ...LAND, id: 'p4', x: 26, y: 0, house: { ...LAND.house, siteId: 'house_p4' } };
    const p4site = { ...SITE, id: 'house_p4', x: 26, y: 0 };
    const z = houseZonesFromWorld({ lands: [p4land], constructions: [p4site] })[0];
    expect(z).toMatchObject({ x: 25, y: -1, width: 8, height: 6 });
    expect(isInHouseZone(z, { x: 32.5, y: 4.5 })).toBe(true);
    expect(isInHouseZone(z, { x: 33.0, y: 4.5 })).toBe(false);
  });

  it('готовить можно только владельцу и только с признаком kitchen', () => {
    const zone = houseZonesFromWorld({ lands: [LAND], constructions: [SITE] })[0];
    expect(canCookInHouseZone(zone, 'p:0')).toBe(true);
    expect(canCookInHouseZone(zone, 'p:2')).toBe(false);

    const noKitchen = houseZonesFromWorld({
      lands: [{ ...LAND, house: { ...LAND.house, features: ['garden'] } }],
      constructions: [SITE],
    })[0];
    expect(canCookInHouseZone(noKitchen, 'p:0')).toBe(false);
  });

  it('isHomeCookingAvailable требует владельца в зоне completed-дома с kitchen', () => {
    const world = { lands: [LAND], constructions: [SITE] };
    expect(isHomeCookingAvailable(world, 'p:0', { x: 39.5, y: 45.5 })).toBe(true);
    expect(isHomeCookingAvailable(world, 'p:0', { x: 20, y: 20 })).toBe(false);
    expect(isHomeCookingAvailable(world, 'p:2', { x: 39.5, y: 45.5 })).toBe(false);
    expect(isHomeCookingAvailable(world, 'p:0', { x: 39.5, y: 45.5 })).toBe(true);
    expect(isHomeCookingAvailable(undefined, 'p:0', { x: 39.5, y: 45.5 })).toBe(false);
  });
});

describe('домашняя готовка', () => {
  const campfireRecipe = RECIPES.find((r) => r.station === 'campfire')!;

  it('в зоне дома рецепт костра разрешён и длится ×0.7', () => {
    const base = craftDurationMs(campfireRecipe, {} as any);
    const home = craftDurationMs(campfireRecipe, {} as any, { homeCook: true });
    expect(home).toBeCloseTo(base * HOUSE_COOK_DURATION_MULT, 5);
    expect(stationBlockingError(campfireRecipe, { x: 0, y: 0 }, false)).toBeTruthy();
    expect(stationBlockingError(campfireRecipe, { x: 0, y: 0 }, true)).toBeNull();
  });

  it('homeCook не ускоряет не-campfire рецепты', () => {
    const flour = RECIPES.find((r) => r.id === 'flour')!;
    expect(craftDurationMs(flour, {} as any, { homeCook: true })).toBe(
      craftDurationMs(flour, {} as any),
    );
  });
});

describe('личный огород дома — 2 грядки (третья упразднена 25.12.2026)', () => {
  it('слоты: плановая раскладка p1 и p4 (23.12.2026), fallback запад для неизвестного участка', () => {
    expect(PRIVATE_GARDEN_BEDS).toBe(2);
    const slots = privateGardenSlots({ id: 'p1', x: 40, y: 44 });
    expect(slots).toEqual([
      { id: 'garden_p1_1', x: 44, y: 47 },
      { id: 'garden_p1_2', x: 44, y: 45 },
    ]);
    const p4 = privateGardenSlots({ id: 'p4', x: 26, y: 0 });
    expect(p4).toEqual([
      { id: 'garden_p4_1', x: 32, y: 2 },
      { id: 'garden_p4_2', x: 32, y: 4 },
    ]);
    const unknown = privateGardenSlots({ id: 'p99', x: 10, y: 20 });
    expect(unknown[0]).toMatchObject({ x: 9, y: 20 });
  });

  it('ensurePrivateGardenPlots добавляет 2 грядки владельцу после завершения дома и идемпотентна', () => {
    const world: any = { lands: [LAND], constructions: [SITE], plots: [] };
    expect(ensurePrivateGardenPlots(world)).toBe(2);
    expect(world.plots).toHaveLength(2);
    expect(world.plots[0]).toMatchObject({
      id: 'garden_p1_1',
      x: 44,
      y: 47,
      ownerId: 'p:0',
      landId: 'p1',
    });
    expect(ensurePrivateGardenPlots(world)).toBe(0);
    expect(world.plots).toHaveLength(2);
  });

  it('не добавляет грядки недостроенному дому или без признака garden', () => {
    const building: any = {
      lands: [LAND],
      constructions: [{ ...SITE, status: 'building' }],
      plots: [],
    };
    expect(ensurePrivateGardenPlots(building)).toBe(0);
    const noGarden: any = {
      lands: [{ ...LAND, house: { ...LAND.house, features: ['kitchen'] } }],
      constructions: [SITE],
      plots: [],
    };
    expect(ensurePrivateGardenPlots(noGarden)).toBe(0);
  });

  it('pruneRetiredGardenPlots убирает пустые третьи грядки, но не трогает грядки с посадками', () => {
    const world: any = {
      plots: [
        { id: 'garden_p4_1', ownerId: 'p:0', landId: 'p4', plantedAt: 1 },
        { id: 'garden_p4_2', ownerId: 'p:0', landId: 'p4' },
        { id: 'garden_p4_3', ownerId: 'p:0', landId: 'p4' },
        { id: 'garden_p1_3', ownerId: 'p:1', landId: 'p1', plantedAt: 1 },
        { id: 'plot:0' },
      ],
    };
    expect(pruneRetiredGardenPlots(world)).toBe(1);
    expect(world.plots.map((p: any) => p.id)).toEqual([
      'garden_p4_1',
      'garden_p4_2',
      'garden_p1_3',
      'plot:0',
    ]);
  });
});

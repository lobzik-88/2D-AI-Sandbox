import {
  PUBLIC_APPLE_TREE_ID,
  PUBLIC_APPLE_TREE_POS,
  PUBLIC_APPLE_TREE_APPROACH,
  PUBLIC_APPLE_TREE_MAX,
  PUBLIC_APPLE_REGEN_MS,
  PRIVATE_APPLE_TREE_MAX,
  PRIVATE_APPLE_REGEN_MS,
  PRIVATE_APPLE_TREE_LAYOUT,
  ensureAppleTrees,
  advanceAppleTrees,
  takeAppleFromTree,
  appleTreeMax,
  appleTreeWalkTile,
  type AppleTreeState,
} from './apples';
import { LAND_DEFS } from './lands';
import { houseZoneRect, PRIVATE_GARDEN_BEDS, PRIVATE_GARDEN_LAYOUT } from './house';

const MIN = 60_000;

function p4House() {
  return {
    land: {
      id: 'p4',
      x: 26,
      y: 0,
      width: 4,
      height: 4,
      ownerId: 'p:7',
      house: { model: 'cottage', siteId: 'house_p4', features: ['kitchen', 'garden'] },
    },
    site: {
      id: 'house_p4',
      kind: 'house',
      ownerId: 'p:7',
      x: 26,
      y: 0,
      width: 4,
      height: 4,
      status: 'completed',
    },
  };
}

describe('яблони: публичная и личные у домов', () => {
  it('публичная яблоня: (20,29), 3 яблока, подход снизу (20,30)', () => {
    expect(PUBLIC_APPLE_TREE_POS).toEqual({ x: 20, y: 29 });
    expect(PUBLIC_APPLE_TREE_APPROACH).toEqual({ x: 20, y: 30 });
    const world: any = { lands: [], constructions: [], appleTrees: [] };
    expect(ensureAppleTrees(world)).toBe(1);
    expect(world.appleTrees).toEqual([
      { id: PUBLIC_APPLE_TREE_ID, x: 20, y: 29, apples: 3 },
    ]);
    expect(appleTreeMax(world.appleTrees[0])).toBe(PUBLIC_APPLE_TREE_MAX);
    expect(appleTreeWalkTile(world.appleTrees[0])).toEqual({ x: 20, y: 30 });
    // Идемпотентность
    expect(ensureAppleTrees(world)).toBe(0);
    expect(world.appleTrees).toHaveLength(1);
  });

  it('личная яблоня появляется только у завершённого дома с признаком garden', () => {
    const { land, site } = p4House();
    const world: any = { lands: [land], constructions: [site], appleTrees: [] };
    expect(ensureAppleTrees(world)).toBe(2); // публичная + p4
    const p4 = world.appleTrees.find((t: any) => t.id === 'apple_tree_p4');
    expect(p4).toMatchObject({
      id: 'apple_tree_p4',
      x: 30,
      y: 4,
      apples: 1,
      ownerId: 'p:7',
      landId: 'p4',
    });
    expect(appleTreeWalkTile(p4)).toEqual({ x: 30, y: 4 });
    expect(ensureAppleTrees(world)).toBe(0);

    const building: any = {
      lands: [land],
      constructions: [{ ...site, status: 'building' }],
      appleTrees: [],
    };
    expect(ensureAppleTrees(building)).toBe(1);
    expect(building.appleTrees.some((t: any) => t.id === 'apple_tree_p4')).toBe(false);

    const noGarden: any = {
      lands: [{ ...land, house: { ...land.house, features: ['kitchen'] } }],
      constructions: [site],
      appleTrees: [],
    };
    expect(ensureAppleTrees(noGarden)).toBe(1);
    expect(noGarden.appleTrees.some((t: any) => t.id === 'apple_tree_p4')).toBe(false);
  });

  it('координаты личных яблонь: все 7 в зоне своего дома, в границах карты, не на грядках', () => {
    expect(Object.keys(PRIVATE_APPLE_TREE_LAYOUT).sort()).toEqual(
      LAND_DEFS.map((l) => l.id).sort(),
    );
    const seen = new Set<string>();
    for (const land of LAND_DEFS) {
      const tree = PRIVATE_APPLE_TREE_LAYOUT[land.id];
      expect(tree).toBeDefined();
      expect(tree.x).toBeGreaterThanOrEqual(0);
      expect(tree.x).toBeLessThan(64);
      expect(tree.y).toBeGreaterThanOrEqual(0);
      expect(tree.y).toBeLessThan(48);
      const zone = houseZoneRect({ ...land, width: 4, height: 4 });
      expect(tree.x).toBeGreaterThanOrEqual(zone.x);
      expect(tree.x).toBeLessThan(zone.x + zone.width);
      expect(tree.y).toBeGreaterThanOrEqual(zone.y);
      expect(tree.y).toBeLessThan(zone.y + zone.height);
      const key = `${tree.x},${tree.y}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      expect(PRIVATE_GARDEN_BEDS).toBe(2);
      for (const bed of PRIVATE_GARDEN_LAYOUT[land.id]) {
        expect({ x: bed.x, y: bed.y }).not.toEqual(tree);
      }
    }
  });
});

describe('яблони: баланс варианта A (3/60 мин публичная, 2/180 мин личная)', () => {
  it('публичная: +1 каждые 60 мин, на полной таймер стоит', () => {
    const tree: AppleTreeState = { id: 'apple_tree_public', x: 20, y: 29, apples: 3 };
    const t0 = 1_000_000;
    advanceAppleTrees([tree], t0);
    expect(tree.apples).toBe(3);
    expect(tree.nextAppleAt).toBeUndefined();

    expect(takeAppleFromTree(tree, t0)).toBe(true);
    expect(tree.apples).toBe(2);
    expect(tree.nextAppleAt).toBe(t0 + PUBLIC_APPLE_REGEN_MS);

    takeAppleFromTree(tree, t0 + 1000);
    expect(tree.apples).toBe(1);
    expect(tree.nextAppleAt).toBe(t0 + PUBLIC_APPLE_REGEN_MS);

    advanceAppleTrees([tree], t0 + 59 * MIN);
    expect(tree.apples).toBe(1);
    advanceAppleTrees([tree], t0 + 60 * MIN);
    expect(tree.apples).toBe(2);
    expect(tree.nextAppleAt).toBe(t0 + 120 * MIN);
    advanceAppleTrees([tree], t0 + 120 * MIN);
    expect(tree.apples).toBe(3);
    expect(tree.nextAppleAt).toBeUndefined();

    advanceAppleTrees([tree], t0 + 500 * MIN);
    expect(tree.apples).toBe(3);
    expect(tree.nextAppleAt).toBeUndefined();
  });

  it('личная: max 2, +1 каждые 180 мин, старт с 1 яблока — таймер запускается на тике', () => {
    const tree: AppleTreeState = { id: 'apple_tree_p4', x: 30, y: 4, apples: 1, ownerId: 'p:7', landId: 'p4' };
    const t0 = 2_000_000;
    expect(appleTreeMax(tree)).toBe(PRIVATE_APPLE_TREE_MAX);
    advanceAppleTrees([tree], t0);
    expect(tree.nextAppleAt).toBe(t0 + PRIVATE_APPLE_REGEN_MS);
    advanceAppleTrees([tree], t0 + 179 * MIN);
    expect(tree.apples).toBe(1);
    advanceAppleTrees([tree], t0 + 180 * MIN);
    expect(tree.apples).toBe(2);
    expect(tree.nextAppleAt).toBeUndefined();

    // Сняли яблоко — таймер снова пошёл
    takeAppleFromTree(tree, t0 + 200 * MIN);
    expect(tree.apples).toBe(1);
    expect(tree.nextAppleAt).toBe(t0 + 380 * MIN);
    // Догон нескольких интервалов за один тик
    advanceAppleTrees([tree], t0 + 1000 * MIN);
    expect(tree.apples).toBe(2);
    expect(tree.nextAppleAt).toBeUndefined();
  });

  it('takeAppleFromTree на пустом дереве — false', () => {
    const tree = { id: 'apple_tree_p1', x: 44, y: 43, apples: 0, ownerId: 'p:1', landId: 'p1' };
    expect(takeAppleFromTree(tree, 0)).toBe(false);
    expect(tree.apples).toBe(0);
  });
});

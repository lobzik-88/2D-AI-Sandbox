import {
  HOUSE_MODEL_IDS,
  HOUSE_PRICES,
  LAND_SIZE,
  LAND_DEFS,
  landDisplayName,
  landDisplayDescription,
  houseSiteDisplayName,
  houseModelValidatorFn,
  defaultLands,
  findLand,
  validateLandPurchase,
  validateHouseBuild,
  createHouseSite,
  CONSTRUCTION_BASE_DURATION_MS,
  houseConstructionDurationMs,
  type HouseModel,
} from './lands';
import { advanceConstructions, depositConstruction, resourceQuotasForCost, type ConstructionSite } from './construction';
import { HOUSE_FULL_STORAGE_DURATION_MS } from './lands';

// ===========================================================================
// Constants and definitions
// ===========================================================================

describe('LAND_DEFS', () => {
  it('has exactly 7 plots', () => {
    expect(LAND_DEFS).toHaveLength(7);
  });

  it('p1 coords (40,44) price 700', () => {
    const p = LAND_DEFS[0];
    expect(p.id).toBe('p1');
    expect(p.x).toBe(40);
    expect(p.y).toBe(44);
    expect(p.price).toBe(700);
  });

  it('p2 coords (48,44) price 700', () => {
    expect(LAND_DEFS[1]).toMatchObject({ id: 'p2', x: 48, y: 44, price: 700 });
  });

  it('p3 coords (56,40) price 750', () => {
    expect(LAND_DEFS[2]).toMatchObject({ id: 'p3', x: 56, y: 40, price: 750 });
  });

  it('p4 coords (28,0) price 1000', () => {
    expect(LAND_DEFS[3]).toMatchObject({ id: 'p4', x: 26, y: 0, price: 1000 });
  });

  it('p5 coords (16,4) price 1000', () => {
    expect(LAND_DEFS[4]).toMatchObject({ id: 'p5', x: 16, y: 4, price: 1000 });
  });

  it('p6 coords (28,20) price 850', () => {
    expect(LAND_DEFS[5]).toMatchObject({ id: 'p6', x: 28, y: 20, price: 850 });
  });

  it('p7 coords (4,12) price 900', () => {
    expect(LAND_DEFS[6]).toMatchObject({ id: 'p7', x: 4, y: 12, price: 900 });
  });

  it('LAND_SIZE is 4', () => {
    expect(LAND_SIZE).toBe(4);
  });

  it('HOUSE_MODEL_IDS has exactly 3 models', () => {
    expect(HOUSE_MODEL_IDS).toHaveLength(3);
    expect(HOUSE_MODEL_IDS).toEqual(['cottage', 'cottage_1', 'cottage_2']);
  });

  it('HOUSE_PRICES cottage=850 cottage_1=1500 cottage_2=2100', () => {
    expect(HOUSE_PRICES.cottage).toBe(850);
    expect(HOUSE_PRICES['cottage_1']).toBe(1500);
    expect(HOUSE_PRICES['cottage_2']).toBe(2100);
  });
});

// ===========================================================================
// defaultLands()
// ===========================================================================

describe('defaultLands', () => {
  it('returns 7 fresh Land objects', () => {
    const lands = defaultLands();
    expect(lands).toHaveLength(7);
  });

  it('each land has width/height=4 and correct price', () => {
    const lands = defaultLands();
    for (const land of lands) {
      expect(land.width).toBe(4);
      expect(land.height).toBe(4);
      expect(land.ownerId).toBeUndefined();
      expect(land.house).toBeUndefined();
    }
  });

  it('returns fresh copies (mutation does not affect subsequent calls)', () => {
    const lands1 = defaultLands();
    const lands2 = defaultLands();
    lands1[0].price = 9999;
    expect(lands2[0].price).not.toBe(9999);
  });

  it('finds plots by id', () => {
    const lands = defaultLands();
    expect(findLand(lands, 'p1')).toBeDefined();
    expect(findLand(lands, 'p3')?.price).toBe(750);
    expect(findLand(lands, 'p9')).toBeUndefined();
  });
});

// ===========================================================================
// validateLandPurchase
// ===========================================================================

describe('validateLandPurchase', () => {
  it('ok when land is available and player has enough gold', () => {
    const land = findLand(defaultLands(), 'p1')!;
    expect(validateLandPurchase(land, 'p1', 2000)).toEqual({
      ok: true,
      price: 700,
    });
  });

  it('ok when gold equals exact price', () => {
    const land = findLand(defaultLands(), 'p1')!;
    expect(validateLandPurchase(land, 'p1', 700)).toEqual({
      ok: true,
      price: 700,
    });
  });

  it('error when land is undefined', () => {
    expect(validateLandPurchase(undefined, 'p1', 2000)).toEqual({
      ok: false,
      error: 'Участок не найден',
    });
  });

  it('error when land is already owned', () => {
    const land = {
      id: 'p1',
      x: 40,
      y: 44,
      width: 4,
      height: 4,
      price: 1500,
      ownerId: 'p:1',
    };
    expect(validateLandPurchase(land, 'p1', 2000)).toEqual({
      ok: false,
      error: 'Участок уже куплен',
    });
  });

  it('error when player gold is insufficient', () => {
    const land = findLand(defaultLands(), 'p1')!;
    expect(validateLandPurchase(land, 'p1', 500)).toEqual({
      ok: false,
      error: 'Не хватает золота: нужно 700, есть 500',
    });
  });
});

// ===========================================================================
// validateHouseBuild
// ===========================================================================

describe('validateHouseBuild', () => {
  it('defaults to cottage when model is omitted', () => {
    const land = {
      id: 'p1',
      x: 40,
      y: 44,
      width: 4,
      height: 4,
      price: 1500,
      ownerId: 'p:1',
    };
    const result = validateHouseBuild(land, 'p1', 'p:1');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.model).toBe('cottage');
      expect(result.price).toBe(850);
    }
  });

  it('accepts valid model and returns correct price', () => {
    const land = {
      id: 'p1',
      x: 40,
      y: 44,
      width: 4,
      height: 4,
      price: 1500,
      ownerId: 'p:1',
    };
    const result = validateHouseBuild(land, 'p1', 'p:1', 'cottage_2');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.model).toBe('cottage_2');
      expect(result.price).toBe(2100);
    }
  });

  it('error when land is undefined', () => {
    const result = validateHouseBuild(undefined, 'p1', 'p:1');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('Участок не найден');
  });

  it('error when land is not owned by player', () => {
    const land = {
      id: 'p1',
      x: 40,
      y: 44,
      width: 4,
      height: 4,
      price: 1500,
      ownerId: 'p:2',
    };
    const result = validateHouseBuild(land, 'p1', 'p:1');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('Участок не твой');
  });

  it('error when house is already on the land', () => {
    const land = {
      id: 'p1',
      x: 40,
      y: 44,
      width: 4,
      height: 4,
      price: 1500,
      ownerId: 'p:1',
      house: { model: 'cottage' as const, price: 2000, siteId: 'house_p1' },
    };
    const result = validateHouseBuild(land, 'p1', 'p:1');
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.error).toBe('Дом уже строится или построен');
  });

  it('error when model is unknown', () => {
    const land = {
      id: 'p1',
      x: 40,
      y: 44,
      width: 4,
      height: 4,
      price: 1500,
      ownerId: 'p:1',
    };
    const result = validateHouseBuild(land, 'p1', 'p:1', 'barn');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('Неизвестная модель дома');
  });
});

// ===========================================================================
// createHouseSite
// ===========================================================================

describe('createHouseSite', () => {
  const land = {
    id: 'p1',
    x: 40,
    y: 44,
    width: 4,
    height: 4,
    price: 1500,
    ownerId: 'p:1',
  };

  it('returns correct id, kind, owner, rect', () => {
    const site = createHouseSite(land, 'cottage', 'p:1');
    expect(site.id).toBe('house_p1');
    expect(site.kind).toBe('house');
    expect(site.ownerId).toBe('p:1');
    expect(site.x).toBe(39);
    expect(site.y).toBe(44);
    expect(site.width).toBe(4);
    expect(site.height).toBe(4);
  });

  it('footprint домов по плану владельца: p1 x39, p5 (15,3), p6 (27,20), p7 (3,13); p2/p3/p4 без сдвига', () => {
    const mk = (id: string, x: number, y: number) => ({ id, x, y, width: 4, height: 4, price: 700, ownerId: 'p:1' });
    expect(createHouseSite(mk('p1', 40, 44), 'cottage', 'p:1')).toMatchObject({ x: 39, y: 44 });
    expect(createHouseSite(mk('p2', 48, 44), 'cottage', 'p:1')).toMatchObject({ x: 48, y: 44 });
    expect(createHouseSite(mk('p3', 56, 40), 'cottage', 'p:1')).toMatchObject({ x: 56, y: 40 });
    expect(createHouseSite(mk('p4', 26, 0), 'cottage', 'p:1')).toMatchObject({ x: 26, y: 0 });
    expect(createHouseSite(mk('p5', 16, 4), 'cottage', 'p:1')).toMatchObject({ x: 15, y: 3 });
    expect(createHouseSite(mk('p6', 28, 20), 'cottage', 'p:1')).toMatchObject({ x: 27, y: 20 });
    expect(createHouseSite(mk('p7', 4, 12), 'cottage', 'p:1')).toMatchObject({ x: 3, y: 13 });
  });

  it('has status building, cost from HOUSE_PRICES, duration for 10 min at full storage', () => {
    const site = createHouseSite(land, 'cottage', 'p:1');
    expect(site.status).toBe('building');
    expect(site.cost).toBe(850);
    expect(site.durationMs).toBe(houseConstructionDurationMs(850));
    expect(site.durationMs).toBeGreaterThanOrEqual(790_000);
    expect(site.durationMs).toBeLessThanOrEqual(800_000);
  });

  it('storage sticks=0 stones=0 gold=0; contributions=[]; carry=0', () => {
    const site = createHouseSite(land, 'cottage', 'p:1');
    expect(site.storage.sticks).toBe(0);
    expect(site.storage.stones).toBe(0);
    expect(site.storage.gold).toBe(0);
    expect(site.contributions).toEqual([]);
    expect(site.carryMs).toBe(0);
  });

  it('name is "Дом <id>"', () => {
    const site = createHouseSite(land, 'cottage', 'p:1');
    expect(site.name).toBe('Дом «Южный плёс»');
  });

  it('cost reflects the model price', () => {
    const siteCottage = createHouseSite(land, 'cottage', 'p:1');
    const siteCottage1 = createHouseSite(land, 'cottage_1', 'p:1');
    const siteCottage2 = createHouseSite(land, 'cottage_2', 'p:1');
    expect(siteCottage.cost).toBe(850);
    expect(siteCottage1.cost).toBe(1500);
    expect(siteCottage2.cost).toBe(2100);
  });

  it('full storage builds house in ~10 minutes (rules 25/25/50 + resource speed untouched)', () => {
    const site = createHouseSite(land, 'cottage', 'p:1');
    const quotas = resourceQuotasForCost(site.cost);
    const res = depositConstruction(
      site,
      { id: 'p:1', name: 'Гриша' },
      { sticks: quotas.sticks, stones: quotas.stones, gold: site.cost - quotas.sticks * 10 - quotas.stones * 10 },
      1000,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.tax).toBe(Math.floor(res.accepted.gold * 0.1));
    advanceConstructions([site], 1000 + HOUSE_FULL_STORAGE_DURATION_MS + 10);
    expect(site.status).toBe('completed');
    expect(site.completedAt).toBeGreaterThan(1000);
  });
});

// ===========================================================================
// World integration
// ===========================================================================

import { World } from './world';
import { type Land } from './lands';

describe('World lands', () => {
  it('new World without unlocked lands has no lands (fresh world)', () => {
    const world = new World({ nextId: 0, conversations: [], players: [], agents: [] } as any);
    expect(world.unlockedMechanics).toEqual([]);
    expect(world.lands).toEqual([]);
    expect(world.cityName).toBeUndefined();
  });

  it('serialize().lands is empty until lands unlocked', () => {
    const world = new World({ nextId: 0, conversations: [], players: [], agents: [] } as any);
    const ser = world.serialize();
    expect(ser.lands).toEqual([]);
    expect(ser.unlockedMechanics).toEqual([]);
  });

  it('lands unlocked by closed project vote: old world without lands field gets 7 plots', () => {
    const oldSer = {
      nextId: 0,
      conversations: [],
      players: [],
      agents: [],
      voting: {
        enabled: true,
        ballot: {
          id: 'ballot_1797968332975_r2',
          kind: 'project',
          question: 'Что стоит строить дальше',
          options: [
            { id: 'o1', label: 'Доски объявлений' },
            { id: 'o2', label: 'Восстановить мельницу' },
            { id: 'o3', label: 'Участки под частные дома' },
            { id: 'o4', label: 'Публичный дом' },
          ],
          votes: [],
          status: 'closed',
          round: 2,
          createdAt: 1,
          closedAt: 2,
          winnerOptionId: 'o3',
        },
      },
    } as any;
    const world = new World(oldSer);
    expect(world.unlockedMechanics).toContain('lands');
    expect(world.lands).toHaveLength(7);
    expect(world.lands[0].id).toBe('p1');
  });

  it('open project vote does not unlock lands yet', () => {
    const openSer = {
      nextId: 0,
      conversations: [],
      players: [],
      agents: [],
      voting: {
        enabled: true,
        ballot: {
          id: 'b_open',
          kind: 'project',
          question: 'Что строить?',
          options: [
            { id: 'o1', label: 'Доски объявлений' },
            { id: 'o3', label: 'Участки под частные дома' },
          ],
          votes: [{ playerId: 'p:0', optionId: 'o3', at: 1 }],
          status: 'open',
          createdAt: 1,
        },
      },
    } as any;
    const world = new World(openSer);
    expect(world.unlockedMechanics).toEqual([]);
    expect(world.lands).toEqual([]);
  });

  it('owned land + house survives serialize -> new World', () => {
    const originalLands = defaultLands();
    const ownedLand: Land = {
      ...originalLands[0],
      ownerId: 'p:1',
      house: { model: 'cottage', price: 2000, siteId: 'house_p1' },
    };
    const customLands: Land[] = originalLands.map((l, i) =>
      i === 0 ? ownedLand : l,
    );

    const ser = {
      nextId: 10,
      conversations: [] as any[],
      players: [] as any[],
      agents: [] as any[],
      lands: customLands,
    };

    const world = new World(ser as any);
    expect(world.lands).toHaveLength(7);

    const ser2 = world.serialize();
    expect(ser2.lands).toHaveLength(7);
    expect(ser2.lands![0]).toEqual(ownedLand);

    const roundTrip = new World(ser2 as any);
    expect(roundTrip.lands).toHaveLength(7);
    expect(roundTrip.lands[0]).toEqual(ownedLand);
  });
});


describe('landDisplayName / landDisplayDescription / houseSiteDisplayName', () => {
  it('красивые названия всех 7 участков и описания', () => {
    for (const d of LAND_DEFS) {
      expect(d.name.length).toBeGreaterThan(2);
      expect(d.description.length).toBeGreaterThan(10);
    }
    expect(landDisplayName('p4')).toBe('Северный исток');
    expect(landDisplayDescription('p4')).toContain('реки на севере');
    expect(landDisplayName({ id: 'p1', name: 'Своё имя' })).toBe('Своё имя');
    expect(houseSiteDisplayName({ id: 'house_p4', kind: 'house', name: 'Дом p4' })).toBe('Дом «Северный исток»');
    expect(houseSiteDisplayName({ id: 'town_hall', kind: 'town_hall', name: 'Ратуша' })).toBe('Ратуша');
    expect(houseSiteDisplayName({ id: 'town_hall', kind: 'town_hall', name: 'Ратуша' }, 'en')).toBe('Town hall');
    expect(houseSiteDisplayName({ id: 'social_board_west', kind: 'social', name: 'Доска объявлений (запад)' }, 'en')).toBe('Bulletin board (west)');
    expect(houseSiteDisplayName({ id: 'house_p4', kind: 'house', name: 'Дом p4' }, 'en')).toBe('House "Northern Spring"');
  });
});

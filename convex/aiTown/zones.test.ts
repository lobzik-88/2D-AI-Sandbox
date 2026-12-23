import { ZONES, findZoneAt } from '../../data/zones';
import { WorldMap } from './worldMap';
import { objmap, bgtiles } from '../../data/gentle.js';

describe('ZONES', () => {
  test('has 12 entries', () => {
    expect(ZONES).toHaveLength(12);
  });

  test('all zones have unique ids', () => {
    const ids = ZONES.map((z) => z.id);
    const unique = new Set(ids);
    expect(unique.size).toBe(ids.length);
  });

  test('all zones have non-empty name and description', () => {
    for (const z of ZONES) {
      expect(z.name.length).toBeGreaterThan(0);
      expect(z.description.length).toBeGreaterThan(0);
    }
  });

  test('all kinds are valid', () => {
    const validKinds = new Set([
      'garden',
      'water',
      'fishing',
      'mining',
      'craft',
      'shop',
      'home',
    ] as const);
    for (const z of ZONES) {
      expect(validKinds.has(z.kind)).toBe(true);
    }
  });

  test('all zones have width and height >= 0 (fishing spots are 1-tile zones: 0x0)', () => {
    for (const z of ZONES) {
      expect(z.bounds.width).toBeGreaterThanOrEqual(0);
      expect(z.bounds.height).toBeGreaterThanOrEqual(0);
    }
  });

  test('all zones fit inside 64x48 map', () => {
    for (const z of ZONES) {
      expect(z.bounds.x + z.bounds.width).toBeLessThanOrEqual(64);
      expect(z.bounds.y + z.bounds.height).toBeLessThanOrEqual(48);
    }
  });

  test('zones overlap only as a fishing spot nested inside a water zone', () => {
    for (let i = 0; i < ZONES.length; i++) {
      for (let j = i + 1; j < ZONES.length; j++) {
        const za = ZONES[i];
        const zb = ZONES[j];
        const a = za.bounds;
        const b = zb.bounds;
        // Inclusive overlap check
        const overlap =
          a.x <= b.x + b.width &&
          b.x <= a.x + a.width &&
          a.y <= b.y + b.height &&
          b.y <= a.y + a.height;
        if (!overlap) continue;
        const fish = za.kind === 'fishing' ? za : zb.kind === 'fishing' ? zb : null;
        const water = za.kind === 'water' ? za : zb.kind === 'water' ? zb : null;
        expect(fish).not.toBeNull();
        expect(water).not.toBeNull();
        if (fish && water) {
          const f = fish.bounds;
          const w = water.bounds;
          expect(f.x).toBeGreaterThanOrEqual(w.x);
          expect(f.y).toBeGreaterThanOrEqual(w.y);
          expect(f.x + f.width).toBeLessThanOrEqual(w.x + w.width);
          expect(f.y + f.height).toBeLessThanOrEqual(w.y + w.height);
        }
      }
    }
  });
});

describe('findZoneAt', () => {
  test('(12,28) returns garden', () => {
    const result = findZoneAt(ZONES, 12, 28);
    expect(result?.id).toBe('garden');
  });

  test('centre of each zone returns that zone', () => {
    for (const z of ZONES) {
      const cx = z.bounds.x + Math.floor(z.bounds.width / 2);
      const cy = z.bounds.y + Math.floor(z.bounds.height / 2);
      const result = findZoneAt(ZONES, cx, cy);
      // A water zone's centre may fall inside a nested fishing spot (spots win in findZoneAt).
      const nestedSpot = z.kind === 'water' && result?.kind === 'fishing';
      expect(nestedSpot || result?.id === z.id).toBe(true);
    }
  });

  test('(1,1) returns undefined', () => {
    const result = findZoneAt(ZONES, 1, 1);
    expect(result).toBeUndefined();
  });
});

describe('WorldMap zones', () => {
  const minimalSerialized = {
    width: 64,
    height: 48,
    tileSetUrl: '',
    tileSetDimX: 0,
    tileSetDimY: 0,
    tileDim: 32,
    bgTiles: [],
    objectTiles: [],
    animatedSprites: [],
  };

  test('builds with no zones → zones=[], getZoneAt undefined', () => {
    const map = new WorldMap(minimalSerialized);
    expect(map.zones).toHaveLength(0);
    expect(map.getZoneAt(15, 30)).toBeUndefined();
  });

  test('builds with zones → getZoneAt and getZoneById work', () => {
    const map = new WorldMap({
      ...minimalSerialized,
      zones: ZONES as never[],
    });
    expect(map.zones).toHaveLength(12);

    const garden = map.getZoneAt(15, 30);
    expect(garden?.id).toBe('garden');

    const pond = map.getZoneById('pond');
    expect(pond?.id).toBe('pond');

    const tavern = map.getZoneAt(45, 11);
    expect(tavern?.id).toBe('tavern');
    expect(tavern?.kind).toBe('shop');

    // fishing spot wins over the surrounding water zone (spots are listed first)
    expect(map.getZoneAt(28.5, 31.5)?.id).toBe('fishing_3');
    expect(map.getZoneAt(28.5, 31.5)?.kind).toBe('fishing');
    // mid-river away from a spot is plain water
    expect(map.getZoneAt(30.5, 10.5)?.kind).toBe('water');

    // stone mining zone around the south-west boulder
    const mine = map.getZoneAt(1.5, 39.5);
    expect(mine?.id).toBe('mine');
    expect(mine?.kind).toBe('mining');

    const missing = map.getZoneById('nonexistent');
    expect(missing).toBeUndefined();
  });

  test('serialize().zones round-trips', () => {
    const map = new WorldMap({
      ...minimalSerialized,
      zones: ZONES as never[],
    });
    const serialized = map.serialize();
    expect(serialized.zones).toBeDefined();
    expect(serialized.zones).toHaveLength(12);

    const roundtrip = new WorldMap(serialized as never);
    expect(roundtrip.zones).toHaveLength(12);
    expect(roundtrip.getZoneAt(15, 30)?.id).toBe('garden');
  });
});

// ---------------------------------------------------------------------------
// ZONES vs map tiles — zones must stay on walkable tiles (objmap)
// ---------------------------------------------------------------------------

const mapWidth = objmap[0].length;
const mapHeight = objmap[0][0].length;

/** A tile is blocked when any object layer has a non-–1 value at [x][y]. */
function isBlocked(x: number, y: number): boolean {
  return objmap.some(layer => layer[x][y] !== -1);
}

// Same water tile ids as WORLD water helper (gentle.js bgtiles[0]).
const WATER_IDS = new Set([319, 361, 362, 363, 406, 407, 408, 451, 452, 453, 499, 544, 589, 634]);
function isWater(x: number, y: number): boolean {
  const layer = (bgtiles as number[][][])[0];
  return layer[x] !== undefined && WATER_IDS.has(layer[x][y]);
}

describe('ZONES vs map tiles', () => {
  test('map dimensions cover all zone bounds', () => {
    for (const z of ZONES) {
      const maxX = z.bounds.x + z.bounds.width;
      const maxY = z.bounds.y + z.bounds.height;
      expect(maxX).toBeLessThan(mapWidth);
      expect(maxY).toBeLessThan(mapHeight);
    }
  });

  test('every zone has at least one walkable tile', () => {
    for (const z of ZONES) {
      if (z.kind === 'fishing') continue; // spot is a water tile; angler stands nearby
      const { x, y, width, height } = z.bounds;
      let walkable = 0;
      for (let ix = x; ix <= x + width; ix++) {
        for (let iy = y; iy <= y + height; iy++) {
          if (!isBlocked(ix, iy)) walkable++;
        }
      }
      expect(walkable).toBeGreaterThanOrEqual(1);
    }
  });

  test('non-water zone centres are walkable', () => {
    for (const z of ZONES) {
      if (z.kind === 'water' || z.kind === 'fishing') continue;
      const cx = z.bounds.x + Math.floor(z.bounds.width / 2);
      const cy = z.bounds.y + Math.floor(z.bounds.height / 2);
      expect(isBlocked(cx, cy)).toBe(false);
    }
  });

  test('non-water zones: blocked tiles ≤ 25 % of all tiles in bounds', () => {
    for (const z of ZONES) {
      if (z.kind === 'water' || z.kind === 'fishing') continue;
      const { x, y, width, height } = z.bounds;
      let total = 0, blocked = 0;
      for (let ix = x; ix <= x + width; ix++) {
        for (let iy = y; iy <= y + height; iy++) {
          total++;
          if (isBlocked(ix, iy)) blocked++;
        }
      }
      const ratio = blocked / total;
      expect(ratio).toBeLessThanOrEqual(0.25);
    }
  });

  test('water zones: ≥ 10 % walkable tiles (shore) and at least one water tile', () => {
    const waterZones = ZONES.filter(z => z.kind === 'water');
    expect(waterZones.length).toBe(3); // pond, river, river_lower
    for (const water of waterZones) {
      const { x, y, width, height } = water.bounds;
      let total = 0, walkable = 0, waterTiles = 0;
      for (let ix = x; ix <= x + width; ix++) {
        for (let iy = y; iy <= y + height; iy++) {
          total++;
          if (!isBlocked(ix, iy)) walkable++;
          if (isWater(ix, iy)) waterTiles++;
        }
      }
      expect(walkable / total).toBeGreaterThanOrEqual(0.1);
      expect(waterTiles).toBeGreaterThanOrEqual(1);
    }
  });

  test('fishing spots: 5 single water tiles, each with a walkable shore tile right next to it', () => {
    const spots = ZONES.filter(z => z.kind === 'fishing');
    expect(spots.length).toBe(5);
    for (const spot of spots) {
      const { x, y, width, height } = spot.bounds;
      expect(width).toBe(0);
      expect(height).toBe(0);
      // the spot tile itself is water
      expect(isWater(x, y)).toBe(true);
      // and a walkable shore tile (where the angler stands) exists within 2 tiles (fishing reach)
      let shoreNear = false;
      for (let dy = -2; dy <= 2 && !shoreNear; dy++) {
        for (let dx = -2; dx <= 2 && !shoreNear; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (!isWater(x + dx, y + dy) && !isBlocked(x + dx, y + dy)) shoreNear = true;
        }
      }
      expect(shoreNear).toBe(true);
    }
    // spot coordinates per owner 20.12: old tiles shifted down/left
    expect(spots.map(s => [s.id, s.bounds.x, s.bounds.y])).toEqual([
      ['fishing_1', 22, 6],
      ['fishing_2', 28, 18],
      ['fishing_3', 28, 31],
      ['fishing_4', 32, 35],
      ['fishing_5', 36, 35],
    ]);
  });
});


describe('Проход у рыбного места (x19-20, y3)', () => {
  test('расширен: x19..22,y3 все проходимы (не вода и не заблокированы)', () => {
    for (const x of [19, 20, 21, 22]) {
      expect(isWater(x, 3)).toBe(false);
      expect(isBlocked(x, 3)).toBe(false);
    }
  });
});

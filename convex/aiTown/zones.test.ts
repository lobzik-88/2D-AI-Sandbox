import { ZONES, findZoneAt } from '../../data/zones';
import { WorldMap } from './worldMap';
import { objmap } from '../../data/gentle.js';

describe('ZONES', () => {
  test('has 7 entries', () => {
    expect(ZONES).toHaveLength(7);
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
      'craft',
      'shop',
      'home',
    ] as const);
    for (const z of ZONES) {
      expect(validKinds.has(z.kind)).toBe(true);
    }
  });

  test('all zones have width and height > 0', () => {
    for (const z of ZONES) {
      expect(z.bounds.width).toBeGreaterThan(0);
      expect(z.bounds.height).toBeGreaterThan(0);
    }
  });

  test('all zones fit inside 64x48 map', () => {
    for (const z of ZONES) {
      expect(z.bounds.x + z.bounds.width).toBeLessThanOrEqual(64);
      expect(z.bounds.y + z.bounds.height).toBeLessThanOrEqual(48);
    }
  });

  test('no two zones overlap', () => {
    for (let i = 0; i < ZONES.length; i++) {
      for (let j = i + 1; j < ZONES.length; j++) {
        const a = ZONES[i].bounds;
        const b = ZONES[j].bounds;
        // Inclusive overlap check
        const overlap =
          a.x <= b.x + b.width &&
          b.x <= a.x + a.width &&
          a.y <= b.y + b.height &&
          b.y <= a.y + a.height;
        expect(overlap).toBe(false);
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
      expect(result?.id).toBe(z.id);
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
    expect(map.zones).toHaveLength(7);

    const garden = map.getZoneAt(15, 30);
    expect(garden?.id).toBe('garden');

    const pond = map.getZoneById('pond');
    expect(pond?.id).toBe('pond');

    const tavern = map.getZoneAt(45, 11);
    expect(tavern?.id).toBe('tavern');
    expect(tavern?.kind).toBe('shop');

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
    expect(serialized.zones).toHaveLength(7);

    const roundtrip = new WorldMap(serialized as never);
    expect(roundtrip.zones).toHaveLength(7);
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
      if (z.kind === 'water') continue;
      const cx = z.bounds.x + Math.floor(z.bounds.width / 2);
      const cy = z.bounds.y + Math.floor(z.bounds.height / 2);
      expect(isBlocked(cx, cy)).toBe(false);
    }
  });

  test('non-water zones: blocked tiles ≤ 25 % of all tiles in bounds', () => {
    for (const z of ZONES) {
      if (z.kind === 'water') continue;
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

  test('water zone: ≥ 10 % walkable tiles (shore)', () => {
    const water = ZONES.find(z => z.kind === 'water');
    expect(water).toBeDefined();
    if (!water) return;

    const { x, y, width, height } = water.bounds;
    let total = 0, walkable = 0;
    for (let ix = x; ix <= x + width; ix++) {
      for (let iy = y; iy <= y + height; iy++) {
        total++;
        if (!isBlocked(ix, iy)) walkable++;
      }
    }
    const ratio = walkable / total;
    expect(ratio).toBeGreaterThanOrEqual(0.1);
  });
});

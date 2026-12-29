import { World, type SerializedWorld } from './world';
import { WorldMap } from './worldMap';
import { blocked } from './movement';
import { createTownHallSite, depositConstruction, tickConstruction } from './construction';

function emptyWorld(extra: Partial<SerializedWorld> = {}): World {
  return new World({
    nextId: 0,
    conversations: [],
    players: [],
    agents: [],
    ...extra,
  } as SerializedWorld);
}

const MINIMAL_MAP = new WorldMap({
  width: 64,
  height: 48,
  tileSetUrl: '/assets/gentle-obj.png',
  tileSetDimX: 1440,
  tileSetDimY: 1024,
  tileDim: 32,
  bgTiles: [],
  objectTiles: [],
  animatedSprites: [],
  zones: [],
});

describe('World constructions integration', () => {
  it('legacy world without constructions gets the town hall site on load', () => {
    const world = emptyWorld();
    expect(world.constructions).toHaveLength(1);
    expect(world.constructions[0].id).toBe('town_hall');
    expect(world.constructions[0].status).toBe('building');
    expect(world.constructions[0].storage).toEqual({ sticks: 0, stones: 0, gold: 0 });
  });

  it('serializes and restores constructions', () => {
    const world = emptyWorld();
    const site = world.constructions[0];
    depositConstruction(site, { id: 'p:1', name: 'Гриша' }, { gold: 1000 }, 1_000);
    tickConstruction(site, 1_000 + 360_000 + 1000);
    expect(site.progressMs).toBeGreaterThan(350_000);
    expect(site.progressMs).toBeLessThan(380_000);

    const serialized = world.serialize();
    expect(serialized.constructions).toHaveLength(1);
    expect(serialized.constructions![0].storage.gold).toBeLessThanOrEqual(1000);
    expect(serialized.constructions![0].contributions[0].name).toBe('Гриша');

    const restored = new World(serialized);
    expect(restored.constructions[0].progressMs).toBeCloseTo(site.progressMs, 0);
    expect(restored.constructions[0].contributions).toEqual(site.contributions);
  });

  it('explicit empty constructions stays empty (no surprise for custom worlds)', () => {
    const world = emptyWorld({ constructions: [] });
    expect(world.constructions).toEqual([]);
  });

  it('movement.blocked blocks the 3×2 footprint and allows the interaction ring', () => {
    const world = emptyWorld();
    const game = { world, worldMap: MINIMAL_MAP, numPathfinds: 0, now: 0 } as any;
    for (let x = 52; x <= 54; x++) {
      for (let y = 17; y <= 18; y++) {
        expect(blocked(game, 1000, { x: x + 0.5, y: y + 0.5 })).toBe('world blocked');
      }
    }
    expect(blocked(game, 1000, { x: 51.5, y: 17.5 })).toBeNull();
    expect(blocked(game, 1000, { x: 55.5, y: 18.5 })).toBeNull();
    // Статичная доска 844 на (53,19) непроходима, соседние тайлы кольца — проходимы.
    expect(blocked(game, 1000, { x: 53.5, y: 19.5 })).toBe('world blocked');
    expect(blocked(game, 1000, { x: 52.5, y: 19.5 })).toBeNull();
    expect(blocked(game, 1000, { x: 53.5, y: 20.5 })).toBeNull();
  });

  it('createTownHallSite is independent per call (no shared mutable state)', () => {
    const a = createTownHallSite();
    const b = createTownHallSite();
    a.storage.gold = 50;
    expect(b.storage.gold).toBe(0);
  });
});

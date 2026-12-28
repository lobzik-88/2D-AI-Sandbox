import { Player, serializedPlayer } from './player';
import { INVENTORY_SIZE, CAPSULE_ITEM_TYPE } from './inventory';
import { Game } from './game';
import { characters } from '../../data/characters';
import { World } from './world';
import {
  GROW_MS,
  HARVEST_YIELD,
  NODE_RESPAWN_MS,
  ROCK_RESPAWN_MS,
  WorkKind,
  pickFishMessage,
  FISH_MESSAGES,
} from './forage';

// ── Fake Game helper ──────────────────────────────────────────────────────────

function makeFakeGame(
  plots: any[] = [],
  nodes: any[] = [],
): Game {
  const fakeWorld = {
    players: new Map(),
    conversations: new Map(),
    agents: new Map(),
    plots,
    nodes,
    nextId: 1,
  } as unknown as World;
  return {
    world: fakeWorld,
    worldMap: { width: 50, height: 50 } as any,
    playerDescriptions: new Map(),
    agentDescriptions: new Map(),
    descriptionsModified: false,
    numPathfinds: 0,
  } as unknown as Game;
}

describe('Player default state', () => {
  it('has 36 null inventory cells and empty equipment', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    expect(p.inventory).toHaveLength(INVENTORY_SIZE);
    for (const cell of p.inventory) {
      expect(cell).toBeNull();
    }
    expect(p.equipment).toEqual({});
    expect(p.gold).toBe(0);
  });

  it('serialize() keeps defaults', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    const s = p.serialize();
    expect(s.inventory).toHaveLength(INVENTORY_SIZE);
    for (const cell of s.inventory!) {
      expect(cell).toBeNull();
    }
    expect(s.equipment).toEqual({});
    expect(s.gold).toBe(0);
  });
});

describe('Player roundtrip with inventory and gold', () => {
  it('preserves inventory grid and equipment through serialize/unserialize', () => {
    const inventory = new Array(INVENTORY_SIZE).fill(null);
    inventory[0] = { itemType: 'bread', count: 2 };
    inventory[5] = { itemType: 'hat', count: 1 };
    const s = {
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      inventory,
      equipment: { hat: 'hat' },
      gold: 7,
    };
    const p = new Player(s);
    expect(p.inventory[0]).toEqual({ itemType: 'bread', count: 2 });
    expect(p.inventory[5]).toEqual({ itemType: 'hat', count: 1 });
    expect(p.equipment.hat).toBe('hat');
    expect(p.gold).toBe(7);

    const s2 = p.serialize();
    expect(s2.inventory![0]).toEqual({ itemType: 'bread', count: 2 });
    expect(s2.inventory![5]).toEqual({ itemType: 'hat', count: 1 });
    expect(s2.equipment!.hat).toBe('hat');
    expect(s2.gold).toBe(7);

    const p2 = new Player(s2);
    expect(p2.inventory[0]).toEqual({ itemType: 'bread', count: 2 });
    expect(p2.equipment.hat).toBe('hat');
    expect(p2.gold).toBe(7);
  });
});

describe('Player with old record-shaped inventory', () => {
  it('converts old record inventory to empty grid (no crash)', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      inventory: { bread: 2, gem: 1 } as any,
    } as any);
    // normalizeInventory receives a non-array → returns empty grid
    expect(p.inventory).toHaveLength(INVENTORY_SIZE);
    for (const cell of p.inventory) {
      expect(cell).toBeNull();
    }
  });
});

describe('Player statModifier', () => {
  it('returns 0 for player with no equipment', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    expect(p.statModifier('speed')).toBe(0);
  });

  it('returns 0.15 for player wearing sandals', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      equipment: { sandals: 'sandals' },
    });
    expect(p.statModifier('speed')).toBe(0.15);
  });

  it('returns 0 for player wearing hat (no speed modifier)', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      equipment: { hat: 'hat' },
    });
    expect(p.statModifier('speed')).toBe(0);
  });

  it('returns 0 for unknown itemType in equipment', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      equipment: { sandals: 'nonexistent-item' },
    });
    expect(p.statModifier('speed')).toBe(0);
  });
});

describe('serializedPlayer schema', () => {
  it('includes inventory, equipment, and gold fields', () => {
    const keys = Object.keys(serializedPlayer);
    expect(keys).toContain('inventory');
    expect(keys).toContain('equipment');
    expect(keys).toContain('gold');
  });

  it('includes knownRecipes field', () => {
    const keys = Object.keys(serializedPlayer);
    expect(keys).toContain('knownRecipes');
  });
});

describe('Player knownRecipes', () => {
  it('defaults to empty array', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    expect(p.knownRecipes).toEqual([]);
  });

  it('preserves knownRecipes through serialize/unserialize', () => {
    const s = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      knownRecipes: ['bread', 'coal'],
    });
    expect(s.knownRecipes).toEqual(['bread', 'coal']);
    const s2 = s.serialize();
    expect(s2.knownRecipes).toEqual(['bread', 'coal']);
    const p2 = new Player(s2);
    expect(p2.knownRecipes).toEqual(['bread', 'coal']);
  });
});

// ── Player completeWork tests ──────────────────────────────────────────────────

describe('Player completeWork — plant', () => {
  it('does not change plot before until', () => {
    const plot = { id: 'plot:0', x: 14, y: 32, plantedAt: undefined, readyAt: undefined };
    const game = makeFakeGame([plot]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'plant', targetId: 'plot:0', startedAt: 0, until: 1000 },
    });
    p.tick(game, 500);
    expect(p.pendingWork).toBeDefined();
    expect(plot.plantedAt).toBeUndefined();
  });

  it('sets plantedAt after until and clears pendingWork', () => {
    const now = 1000;
    const plot = { id: 'plot:0', x: 14, y: 32, plantedAt: undefined, readyAt: undefined };
    const game = makeFakeGame([plot]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'plant', targetId: 'plot:0', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.pendingWork).toBeUndefined();
    expect(plot.plantedAt).toBe(now);
    expect(p.activity?.description).toContain('water_plot');
  });

  it('ignores already-planted plot', () => {
    const now = 1000;
    const plot = { id: 'plot:0', x: 14, y: 32, plantedAt: 500, readyAt: undefined };
    const game = makeFakeGame([plot]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'plant', targetId: 'plot:0', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.pendingWork).toBeUndefined();
    expect(plot.plantedAt).toBe(500);
  });
});

describe('Player completeWork — water', () => {
  it('sets readyAt = now + GROW_MS on planted plot', () => {
    const now = 1000;
    const plot = { id: 'plot:0', x: 14, y: 32, plantedAt: 500, readyAt: undefined };
    const game = makeFakeGame([plot]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'water', targetId: 'plot:0', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.pendingWork).toBeUndefined();
    expect(plot.readyAt).toBe(now + GROW_MS);
    expect(p.activity?.description).toContain('harvest_plot');
  });

  it('ignores already-ready plot', () => {
    const now = 1000;
    const plot = { id: 'plot:0', x: 14, y: 32, plantedAt: 500, readyAt: 900 };
    const game = makeFakeGame([plot]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'water', targetId: 'plot:0', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(plot.readyAt).toBe(900);
  });
});

describe('Player completeWork — harvest', () => {
  it('adds HARVEST_YIELD wheat_seeds and clears plot when ripe', () => {
    const now = 1000;
    const plot = { id: 'plot:0', x: 14, y: 32, plantedAt: 0, readyAt: 800 };
    const game = makeFakeGame([plot]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
    });
    p.tick(game, now); // no pendingWork → no-op
    // Now set up the work
    const p2 = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'harvest', targetId: 'plot:0', startedAt: 0, until: now },
    });
    p2.tick(game, now);
    expect(p2.pendingWork).toBeUndefined();
    expect(p2.inventory.find(c => c?.itemType === 'wheat_seeds')?.count).toBe(HARVEST_YIELD);
    expect(plot.plantedAt).toBeUndefined();
    expect(plot.readyAt).toBeUndefined();
  });

  it('does nothing when plot not ripe', () => {
    const now = 1000;
    const plot = { id: 'plot:0', x: 14, y: 32, plantedAt: 500, readyAt: now + 100 };
    const game = makeFakeGame([plot]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'harvest', targetId: 'plot:0', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.pendingWork).toBeUndefined();
    expect(p.inventory.find(c => c?.itemType === 'wheat_seeds')).toBeUndefined();
  });
});

describe('Player completeWork — gather', () => {
  it('gathers stick from bush with stick tool', () => {
    const now = 1000;
    const node = { id: 'node:0', kind: 'bush' as const, x: 23, y: 30, depletedUntil: undefined };
    const game = makeFakeGame([], [node]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'gather', targetId: 'node:0', tool: 'stick', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.pendingWork).toBeUndefined();
    expect(p.inventory.find(c => c?.itemType === 'stick')?.count).toBe(2);
    expect(node.depletedUntil).toBe(now + NODE_RESPAWN_MS);
  });

  it('gathers stone from rock with hammer_1 (no bonus rolls) → 2 stones, камень без КД, персонажу 5 с отдыха', () => {
    const origRandom = Math.random; Math.random = () => 0.99;
    try {
      const now = 1000;
      const node = { id: 'node:0', kind: 'rock' as const, x: 1, y: 39, depletedUntil: undefined };
      const game = makeFakeGame([], [node]);
      const p = new Player({
        id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
        pendingWork: { kind: 'gather', targetId: 'node:0', tool: 'hammer_1', startedAt: 0, until: now },
      });
      p.tick(game, now);
      expect(p.pendingWork).toBeUndefined();
      expect(p.inventory.find(c => c?.itemType === 'stone')?.count).toBe(2);
      expect(p.inventory.find(c => c?.itemType === 'gem')).toBeUndefined();
      expect(node.depletedUntil).toBeUndefined();
      expect(p.gatherCooldownUntil).toBe(now + 5_000);
      expect(p.activity?.description ?? '').toContain('Переводит дух: 5 с.');
    } finally {
      Math.random = origRandom;
    }
  });

  it('hammer_1 with lucky roll (0.04): both bonuses → 3 stones + 1 gem', () => {
    const origRandom = Math.random; Math.random = () => 0.04;
    try {
      const now = 1000;
      const node = { id: 'node:0', kind: 'rock' as const, x: 1, y: 39, depletedUntil: undefined };
      const game = makeFakeGame([], [node]);
      const p = new Player({
        id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
        pendingWork: { kind: 'gather', targetId: 'node:0', tool: 'hammer_1', startedAt: 0, until: now },
      });
      p.tick(game, now);
      expect(p.inventory.find(c => c?.itemType === 'stone')?.count).toBe(3);
      expect(p.inventory.find(c => c?.itemType === 'gem')?.count).toBe(1);
    } finally {
      Math.random = origRandom;
    }
  });

  it('hammer_1 with roll 0.10: extra stone only → 3 stones, no gem', () => {
    const origRandom = Math.random; Math.random = () => 0.10;
    try {
      const now = 1000;
      const node = { id: 'node:0', kind: 'rock' as const, x: 1, y: 39, depletedUntil: undefined };
      const game = makeFakeGame([], [node]);
      const p = new Player({
        id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
        pendingWork: { kind: 'gather', targetId: 'node:0', tool: 'hammer_1', startedAt: 0, until: now },
      });
      p.tick(game, now);
      expect(p.inventory.find(c => c?.itemType === 'stone')?.count).toBe(3);
      expect(p.inventory.find(c => c?.itemType === 'gem')).toBeUndefined();
    } finally {
      Math.random = origRandom;
    }
  });

  it('hammer_2 with roll 0.07: extra stone + gem → 3 stones + 1 gem', () => {
    const origRandom = Math.random; Math.random = () => 0.07;
    try {
      const now = 1000;
      const node = { id: 'node:0', kind: 'rock' as const, x: 1, y: 39, depletedUntil: undefined };
      const game = makeFakeGame([], [node]);
      const p = new Player({
        id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
        pendingWork: { kind: 'gather', targetId: 'node:0', tool: 'hammer_2', startedAt: 0, until: now },
      });
      p.tick(game, now);
      expect(p.inventory.find(c => c?.itemType === 'stone')?.count).toBe(3);
      expect(p.inventory.find(c => c?.itemType === 'gem')?.count).toBe(1);
    } finally {
      Math.random = origRandom;
    }
  });

  it('stick on rock: always 1 stone, never gem/extra', () => {
    const origRandom = Math.random; Math.random = () => 0.0;
    try {
      const now = 1000;
      const node = { id: 'node:0', kind: 'rock' as const, x: 1, y: 39, depletedUntil: undefined };
      const game = makeFakeGame([], [node]);
      const p = new Player({
        id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
        pendingWork: { kind: 'gather', targetId: 'node:0', tool: 'stick', startedAt: 0, until: now },
      });
      p.tick(game, now);
      expect(p.inventory.find(c => c?.itemType === 'stone')?.count).toBe(1);
      expect(p.inventory.find(c => c?.itemType === 'gem')).toBeUndefined();
    } finally {
      Math.random = origRandom;
    }
  });

  it('gathers nothing from rock with hands', () => {
    const now = 1000;
    const node = { id: 'node:0', kind: 'rock' as const, x: 24, y: 34, depletedUntil: undefined };
    const game = makeFakeGame([], [node]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'gather', targetId: 'node:0', tool: undefined, startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.inventory.find(c => c?.itemType === 'stone')).toBeUndefined();
  });
});

describe('Player completeWork — collect_water', () => {
  it('adds 1 water to inventory', () => {
    const now = 1000;
    const game = makeFakeGame();
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'collect_water', targetId: undefined, startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.pendingWork).toBeUndefined();
    expect(p.inventory.find(c => c?.itemType === 'water')?.count).toBe(1);
  });
});

// ── Player completeWork — fish ─────────────────────────────────────────────────

let __originalRandom: () => number;

function mockRandom(value: number) {
  __originalRandom = (Math as any).random;
  (Math as any).random = () => value;
}
function restoreRandom() {
  if (__originalRandom) (Math as any).random = __originalRandom;
}

describe('Player completeWork — fish', () => {
  afterEach(restoreRandom);

  it('catches fish with high chance (random=0.01, rod chance=0.75)', () => {
    mockRandom(0.01);
    const now = 1000;
    const game = makeFakeGame();
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      fishByHands: 0,
      pendingWork: { kind: 'fish', targetId: undefined, tool: 'fishing_rod_1', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.pendingWork).toBeUndefined();
    expect(p.inventory.find(c => c?.itemType === 'fish')?.count).toBe(1);
    expect(p.activity?.description.toLowerCase()).toContain('рыба');
    expect(p.fishByHands).toBe(0); // used rod, not hands
  });

  it('first catch by hands → Горлум message, fishByHands increments', () => {
    mockRandom(0.01);
    const now = 1000;
    const game = makeFakeGame();
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      fishByHands: 0,
      pendingWork: { kind: 'fish', targetId: undefined, tool: undefined, startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.pendingWork).toBeUndefined();
    expect(p.inventory.find(c => c?.itemType === 'fish')?.count).toBe(1);
    expect(p.activity?.description).toBe('Свежая рыба у Вас в руках, вы счастливы как Горлум');
    expect(p.fishByHands).toBe(1);
  });

  it('second catch by hands → ok message, fishByHands increments', () => {
    mockRandom(0.01);
    const now = 1000;
    const game = makeFakeGame();
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      fishByHands: 1,
      pendingWork: { kind: 'fish', targetId: undefined, tool: undefined, startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.fishByHands).toBe(2);
    expect(p.activity?.description.toLowerCase()).toContain('рыба');
  });

  it('pole tool → pole group', () => {
    mockRandom(0.01);
    const now = 1000;
    const game = makeFakeGame();
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'fish', targetId: undefined, tool: 'stick', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.activity?.description.toLowerCase()).toContain('рыба');
  });

  it('fail → fail message, no fish added', () => {
    mockRandom(0.99);
    const now = 1000;
    const game = makeFakeGame();
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'fish', targetId: undefined, tool: undefined, startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.inventory.find(c => c?.itemType === 'fish')).toBeUndefined();
    expect(p.activity?.description).toContain('выскользнула');
    expect(p.fishByHands).toBe(0);
  });

  it('two catches within 3 min put the spot on a 10 min cooldown; third in-flight catch gets no fish', () => {
    mockRandom(0.01);
    const game = makeFakeGame();
    const mk = (until: number) => new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      fishByHands: 0,
      pendingWork: { kind: 'fish', targetId: 'fishing_1', tool: 'fishing_rod_1', startedAt: until - 1000, until },
    });
    const p1 = mk(1000);
    p1.tick(game as any, 1000);
    expect(game.world.fishingSpots.fishing_1.streak).toBe(1);
    expect(game.world.fishingSpots.fishing_1.cooldownUntil).toBeUndefined();
    const p2 = mk(1000 + 60_000);
    p2.tick(game as any, 1000 + 60_000);
    expect(game.world.fishingSpots.fishing_1.streak).toBe(0);
    expect(game.world.fishingSpots.fishing_1.cooldownUntil).toBe(1000 + 60_000 + 10 * 60_000);
    const fishBefore = p1.inventory.reduce((n, c) => n + (c?.itemType === 'fish' ? c.count : 0), 0) +
      p2.inventory.reduce((n, c) => n + (c?.itemType === 'fish' ? c.count : 0), 0);
    expect(fishBefore).toBe(2);
    const p3 = mk(1000 + 120_000);
    p3.tick(game as any, 1000 + 120_000);
    expect(p3.inventory.find(c => c?.itemType === 'fish')).toBeUndefined();
    expect(p3.activity?.description).toContain('Рыба ушла из этого места');
  });

  it('catch gap > 3 min resets the streak (second catch becomes the new first)', () => {
    mockRandom(0.01);
    const game = makeFakeGame();
    const mk = (until: number) => new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      fishByHands: 0,
      pendingWork: { kind: 'fish', targetId: 'fishing_2', tool: 'fishing_rod_1', startedAt: until - 1000, until },
    });
    const p1 = mk(1000);
    p1.tick(game as any, 1000);
    const gap = 3 * 60_000 + 1;
    const p2 = mk(1000 + gap);
    p2.tick(game as any, 1000 + gap);
    expect(game.world.fishingSpots.fishing_2.streak).toBe(1);
    expect(game.world.fishingSpots.fishing_2.cooldownUntil).toBeUndefined();
  });

  it('sets activity.emoji and activity.until', () => {
    mockRandom(0.01);
    const now = 1000;
    const game = makeFakeGame();
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'fish', targetId: undefined, tool: 'fishing_rod_1', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.activity?.emoji).toBe('🎣');
    expect(p.activity?.until).toBe(now + 5000);
  });
});

describe('Player leave()', () => {
  it('clears pendingWork', () => {
    const game = makeFakeGame();
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'fish', targetId: undefined, tool: undefined, startedAt: 0, until: 999 },
    });
    p.leave(game, 1000);
    expect(game.world.players.has(p.id)).toBe(false);
  });
});

// ── Duration feedback tests ───────────────────────────────────────────────────

describe('Player tick — craft completion activity feedback', () => {
  it('craft with short capsule → "Готово за … быстрее обычного"', () => {
    const now = 6000;
    const game = makeFakeGame();
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingCraft: { recipeId: 'fishing_rod_1', cellIndex: 0, startedAt: 0 },
      inventory: [
        { itemType: CAPSULE_ITEM_TYPE, count: 1, capsule: { recipeId: 'fishing_rod_1', progressMs: 0, durationMs: 5000, materials: [] } },
        ...new Array(INVENTORY_SIZE - 1).fill(null),
      ],
    });
    p.tick(game, now);
    expect(p.pendingCraft).toBeUndefined();
    expect(p.inventory[0]).toEqual({ itemType: 'fishing_rod_1', count: 1 });
    expect(p.activity).toBeDefined();
    expect(p.activity!.description).toContain('Готово за');
    expect(p.activity!.description).toContain('быстрее обычного');
    expect(p.activity!.emoji).toBe('✅');
  });

  it('craft with base-time capsule → "Готово за … как обычно"', () => {
    const now = 10000;
    const game = makeFakeGame();
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingCraft: { recipeId: 'fishing_rod_1', cellIndex: 0, startedAt: 0 },
      inventory: [
        { itemType: CAPSULE_ITEM_TYPE, count: 1, capsule: { recipeId: 'fishing_rod_1', progressMs: 0, durationMs: 10000, materials: [] } },
        ...new Array(INVENTORY_SIZE - 1).fill(null),
      ],
    });
    p.tick(game, now);
    expect(p.activity!.description).toContain('Готово за');
    expect(p.activity!.description).toContain('как обычно');
  });

  it('flour craft completion merges into an existing flour stack and frees the capsule cell', () => {
    const now = 10000;
    const game = makeFakeGame();
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingCraft: { recipeId: 'flour', cellIndex: 0, startedAt: 0 },
      equipment: { rightHand: 'hammer_1' },
      inventory: [
        { itemType: CAPSULE_ITEM_TYPE, count: 1, capsule: { recipeId: 'flour', progressMs: 0, durationMs: 10000, materials: [] } },
        { itemType: 'flour', count: 3 },
        ...new Array(INVENTORY_SIZE - 2).fill(null),
      ],
    });
    p.tick(game, now);
    expect(p.pendingCraft).toBeUndefined();
    expect(p.inventory[0]).toBeNull();
    expect(p.inventory[1]).toEqual({ itemType: 'flour', count: 4 });
    expect(p.inventory.filter((c) => c?.itemType === 'flour')).toHaveLength(1);
  });
});

describe('Player constructor — inventory stacking repair', () => {
  it('merges old duplicate flour bowls on load', () => {
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      inventory: [
        { itemType: 'flour', count: 1 },
        null,
        { itemType: 'flour', count: 2 },
        ...new Array(INVENTORY_SIZE - 3).fill(null),
      ],
    });
    expect(p.inventory.filter((c) => c?.itemType === 'flour')).toHaveLength(1);
    expect(p.inventory[0]).toEqual({ itemType: 'flour', count: 3 });
    expect(p.inventory[2]).toBeNull();
  });
});

describe('Player completeWork — gather activity feedback', () => {
  it('gather bush with stick → "… быстрее обычного"', () => {
    const now = 21250;
    const node = { id: 'node:0', kind: 'bush' as const, x: 23, y: 30, depletedUntil: undefined };
    const game = makeFakeGame([], [node]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'gather', targetId: 'node:0', tool: 'stick', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.pendingWork).toBeUndefined();
    expect(p.activity!.description).toContain('+');
    expect(p.activity!.description).toContain('быстрее обычного');
    expect(p.activity!.emoji).toBe('✅');
  });

  it('gather bush barehanded → "… как обычно"', () => {
    const now = 25000;
    const node = { id: 'node:0', kind: 'bush' as const, x: 23, y: 30, depletedUntil: undefined };
    const game = makeFakeGame([], [node]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'gather', targetId: 'node:0', tool: undefined, startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.pendingWork).toBeUndefined();
    expect(p.activity!.description).toContain('+');
    expect(p.activity!.description).toContain('как обычно');
  });
});

describe('Player completeWork — harvest activity feedback', () => {
  it('harvest ripe plot → "Урожай собран: 10 … как обычно"', () => {
    const now = 10000;
    const plot = { id: 'plot:0', x: 14, y: 32, plantedAt: 0, readyAt: 800 };
    const game = makeFakeGame([plot]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'harvest', targetId: 'plot:0', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.activity!.description).toContain('Урожай собран:');
    expect(p.activity!.description).toContain('как обычно');
    expect(p.activity!.emoji).toBe('✅');
  });
});

// ── Player completeWork — collect_water activity ───────────────────────────────

describe('Player completeWork — collect_water activity', () => {
  it('sets activity with duration feedback', () => {
    const now = 5000;
    const game = makeFakeGame();
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'collect_water', targetId: undefined, startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.pendingWork).toBeUndefined();
    expect(p.inventory.find(c => c?.itemType === 'water')?.count).toBe(1);
    expect(p.activity!.description).toContain('Готово за');
    expect(p.activity!.description).toContain('как обычно');
  });
});

// ── Player completeWork — steal ───────────────────────────────────────────────

describe('Player completeWork — steal', () => {
  it('крадёт урожай с чужой спелой грядки: +10 семян, грядка пустеет, activity и событие', () => {
    const now = 10_000;
    const plot = { id: 'garden_p1_1', x: 14, y: 32, plantedAt: 0, readyAt: 800, ownerId: 'p:0', landId: 'p1' };
    const game = makeFakeGame([plot]);
    game.playerDescriptions.set('p:0' as any, { name: 'Боб' } as any);
    const logCalls: any[] = [];
    const logEvent = (...args: any[]) => { logCalls.push(args); };
    (game as any).logEvent = logEvent;
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'steal', targetId: 'garden_p1_1', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.activity?.description).toContain('Украдено:');
    expect(p.activity?.description).toContain('у Боб');
    expect(p.activity?.emoji).toBe('🥷');
    expect(plot.readyAt).toBeUndefined();
    expect(plot.plantedAt).toBeUndefined();
    expect(p.inventory.some((c) => c?.itemType === 'wheat_seeds' && c?.count === HARVEST_YIELD)).toBe(true);
    expect(logCalls).toHaveLength(1);
    expect(logCalls[0][0]).toBe(now);
    expect(logCalls[0][1]).toBe('p:1');
    expect(logCalls[0][2]).toBe('crop_stolen');
    expect(logCalls[0][3]).toEqual(
      expect.objectContaining({ plotId: 'garden_p1_1', ownerId: 'p:0', ownerName: 'Боб', count: HARVEST_YIELD }),
    );
  });

  it('не крадёт урожай со своей грядки', () => {
    const now = 10_000;
    const plot = { id: 'garden_p1_1', x: 14, y: 32, plantedAt: 0, readyAt: 800, ownerId: 'p:1', landId: 'p1' };
    const game = makeFakeGame([plot]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'steal', targetId: 'garden_p1_1', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(plot.readyAt).toBe(800);
    expect(p.inventory.some((c) => c?.itemType === 'wheat_seeds')).toBe(false);
  });
});

// ── Player completeWork — яблони (25.12.2026) ────────────────────────────────

describe('Player completeWork — pick_apple и steal_apple', () => {
  it('pick_apple: +1 яблоко, apples−1, таймер запускается, activity', () => {
    const now = 20_000;
    const game = makeFakeGame();
    (game.world as any).appleTrees = [
      { id: 'apple_tree_public', x: 20, y: 29, apples: 3 },
    ];
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'pick_apple', targetId: 'apple_tree_public', startedAt: now - 4000, until: now },
    });
    p.tick(game, now);
    expect(p.inventory.some((c) => c?.itemType === 'apple' && c?.count === 1)).toBe(true);
    const tree = (game.world as any).appleTrees[0];
    expect(tree.apples).toBe(2);
    expect(tree.nextAppleAt).toBe(now + 60 * 60 * 1000);
    expect(p.activity?.description).toContain('Сорвано');
    expect(p.activity?.emoji).toBe('✅');
  });

  it('steal_apple: чужое личное дерево — +1 яблоко, событие apple_stolen с владельцем', () => {
    const now = 30_000;
    const game = makeFakeGame();
    (game.world as any).appleTrees = [
      { id: 'apple_tree_p4', x: 30, y: 4, apples: 2, ownerId: 'p:0', landId: 'p4' },
    ];
    game.playerDescriptions.set('p:0' as any, { name: 'Боб' } as any);
    const logCalls: any[] = [];
    (game as any).logEvent = (...args: any[]) => { logCalls.push(args); };
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'steal_apple', targetId: 'apple_tree_p4', startedAt: now - 5000, until: now },
    });
    p.tick(game, now);
    expect(p.inventory.some((c) => c?.itemType === 'apple' && c?.count === 1)).toBe(true);
    const tree = (game.world as any).appleTrees[0];
    expect(tree.apples).toBe(1);
    expect(tree.nextAppleAt).toBe(now + 180 * 60 * 1000);
    expect(p.activity?.description).toContain('у Боб');
    expect(p.activity?.emoji).toBe('🥷');
    expect(logCalls).toHaveLength(1);
    expect(logCalls[0][2]).toBe('apple_stolen');
    expect(logCalls[0][3]).toEqual(
      expect.objectContaining({ treeId: 'apple_tree_p4', ownerId: 'p:0', ownerName: 'Боб', count: 1 }),
    );
  });

  it('steal_apple не трогает своё или общее дерево и не выдаёт яблоко с пустого', () => {
    const now = 30_000;
    const game = makeFakeGame();
    (game.world as any).appleTrees = [
      { id: 'apple_tree_public', x: 20, y: 29, apples: 2 },
      { id: 'apple_tree_p1', x: 44, y: 43, apples: 2, ownerId: 'p:1', landId: 'p1' },
    ];
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'steal_apple', targetId: 'apple_tree_p1', startedAt: now - 5000, until: now },
    });
    p.tick(game, now);
    expect((game.world as any).appleTrees[1].apples).toBe(2);
    expect(p.inventory.some((c) => c?.itemType === 'apple')).toBe(false);
  });
});

// ── Player.join — возврат в своего персонажа после перелогина ────────────────

describe('Player.join — preferredPlayerId и ротация токена', () => {
  function makeJoinGame() {
    const players = new Map<any, any>();
    const world: any = { players, objects: [], constructions: [], conversations: new Map(), nextId: 5000 };
    const game: any = {
      world,
      worldMap: { width: 60, height: 40, objectTiles: [] },
      playerDescriptions: new Map(),
      agentDescriptions: new Map(),
      descriptionsModified: false,
      allocId: (t: string) => `${t}:${world.nextId++}`,
    };
    return { game, players };
  }
  const chName = characters[0].name;

  it('существующий p:2082 с прежним токеном перепривязывается, дубль не создаётся', () => {
    const { game, players } = makeJoinGame();
    const existing = new Player({ id: 'p:2082', human: 'acct:lbzk:old', lastInput: 0, position: { x: 5, y: 5 }, facing: { dx: 1, dy: 0 }, speed: 0 });
    players.set('p:2082', existing);
    const id = Player.join(game, 1000, 'Гриша', chName, 'Гриша — живой игрок', 'acct:lbzk:new', undefined, 'p:2082');
    expect(id).toBe('p:2082');
    expect(players.size).toBe(1);
    expect(players.get('p:2082').human).toBe('acct:lbzk:new');
  });

  it('повторный join тем же токеном и preferredPlayerId идемпотентен', () => {
    const { game, players } = makeJoinGame();
    const existing = new Player({ id: 'p:2082', human: 'acct:lbzk:same', lastInput: 0, position: { x: 5, y: 5 }, facing: { dx: 1, dy: 0 }, speed: 0 });
    players.set('p:2082', existing);
    const id = Player.join(game, 1000, 'Гриша', chName, 'Гриша — живой игрок', 'acct:lbzk:same', undefined, 'p:2082');
    expect(id).toBe('p:2082');
    expect(players.size).toBe(1);
  });

  it('если preferredPlayerId свободен — создаётся с этим id', () => {
    const { game, players } = makeJoinGame();
    const id = Player.join(game, 1000, 'Гриша', chName, 'Гриша — живой игрок', 'acct:lbzk:new', undefined, 'p:2082');
    expect(id).toBe('p:2082');
    expect(players.has('p:2082')).toBe(true);
  });
});


describe('Player completeWork — самоцвет и подсказка об инструменте', () => {
  it('удачный камень: activity с «Какая удача… самоцвет», emoji 💎 и дольше висит', () => {
    const origRandom = Math.random; Math.random = () => 0.04;
    try {
      const now = 1000;
      const node = { id: 'node:0', kind: 'rock' as const, x: 1, y: 39, depletedUntil: undefined };
      const game = makeFakeGame([], [node]);
      const p = new Player({
        id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
        pendingWork: { kind: 'gather', targetId: 'node:0', tool: 'hammer_1', startedAt: 0, until: now },
      });
      p.tick(game, now);
      expect(p.activity!.description).toContain('Какая удача!');
      expect(p.activity!.description).toContain('настоящий самоцвет');
      expect(p.activity!.description).toContain('Готово за');
      expect(p.activity!.emoji).toBe('💎');
      expect(p.activity!.until).toBe(now + 8000);
    } finally { Math.random = origRandom; }
  });
  it('камень палкой, а в кармане молоток → подсказка «с молотком в руках получилось бы лучше»', () => {
    const origRandom = Math.random; Math.random = () => 0.99;
    try {
      const now = 25000;
      const node = { id: 'node:0', kind: 'rock' as const, x: 1, y: 39, depletedUntil: undefined };
      const game = makeFakeGame([], [node]);
      const inv = new Array(INVENTORY_SIZE).fill(null);
      inv[0] = { itemType: 'hammer_1', count: 1 };
      const p = new Player({
        id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
        inventory: inv as any,
        pendingWork: { kind: 'gather', targetId: 'node:0', tool: 'stick', startedAt: 0, until: now },
      });
      p.tick(game, now);
      expect(p.activity!.description).toContain('с молотком в руках получилось бы лучше');
      expect(p.activity!.emoji).toBe('✅');
    } finally { Math.random = origRandom; }
  });
  it('рыбалка палкой, а в кармане удочка → подсказка про удочку', () => {
    const origRandom = Math.random; Math.random = () => 0.99;
    try {
      const now = 22500;
      const game = makeFakeGame();
      const inv = new Array(INVENTORY_SIZE).fill(null);
      inv[0] = { itemType: 'fishing_rod_1', count: 1 };
      const p = new Player({
        id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
        inventory: inv as any,
        pendingWork: { kind: 'fish', targetId: undefined, tool: 'stick', startedAt: 0, until: now },
      });
      p.tick(game, now);
      expect(p.activity!.description).toContain('с удочкой в руках получилось бы лучше');
    } finally { Math.random = origRandom; }
  });
});


describe('Player completeWork — лён, дефрагментация и дроп под ноги (25.12.2026)', () => {
  it('лён: сбор даёт 3 flax_seeds + 4 flax и очищает грядку', () => {
    const now = 10_000;
    const plot: any = { id: 'plot:0', x: 14, y: 32, plantedAt: 0, readyAt: 800, crop: 'flax' };
    const game = makeFakeGame([plot]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'harvest', targetId: 'plot:0', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.inventory.find((c) => c?.itemType === 'flax_seeds')?.count).toBe(3);
    expect(p.inventory.find((c) => c?.itemType === 'flax')?.count).toBe(4);
    expect(p.inventory.find((c) => c?.itemType === 'wheat_seeds')).toBeUndefined();
    expect(plot.plantedAt).toBeUndefined();
    expect(plot.readyAt).toBeUndefined();
    expect(plot.crop).toBeUndefined();
    expect(p.activity?.description ?? '').toContain('Урожай собран');
  });

  it('лён: кража даёт 3 flax_seeds + 4 flax и пишет событие crop_stolen с items/crop', () => {
    const now = 10_000;
    const plot: any = { id: 'garden_p1_1', x: 14, y: 32, plantedAt: 0, readyAt: 800, crop: 'flax', ownerId: 'p:2' };
    const game = makeFakeGame([plot]);
    const calls: any[] = [];
    (game as any).logEvent = (...args: any[]) => calls.push(args);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'steal', targetId: 'garden_p1_1', startedAt: 0, until: now },
    });
    p.tick(game, now);
    expect(p.inventory.find((c) => c?.itemType === 'flax_seeds')?.count).toBe(3);
    expect(p.inventory.find((c) => c?.itemType === 'flax')?.count).toBe(4);
    expect(plot.plantedAt).toBeUndefined();
    expect(plot.crop).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe(now);
    expect(calls[0][1]).toBe('p:1');
    expect(calls[0][2]).toBe('crop_stolen');
    expect(calls[0][3]).toMatchObject({ crop: 'flax', items: [{ itemType: 'flax_seeds', count: 3 }, { itemType: 'flax', count: 4 }] });
  });

  it('переполнение: сначала дефрагментация стаков — семена пшеницы помещаются', () => {
    const now = 10_000;
    const plot: any = { id: 'plot:0', x: 14, y: 32, plantedAt: 0, readyAt: 800 };
    const game = makeFakeGame([plot]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'harvest', targetId: 'plot:0', startedAt: 0, until: now },
    });
    for (let i = 0; i < 34; i++) p.inventory[i] = { itemType: 'bread', count: 10 };
    p.inventory[34] = { itemType: 'stone', count: 3 };
    p.inventory[35] = { itemType: 'stone', count: 4 };
    p.tick(game, now);
    expect(p.inventory.filter((c) => c?.itemType === 'stone')).toHaveLength(1);
    expect(p.inventory.find((c) => c?.itemType === 'wheat_seeds')?.count).toBe(10);
    expect((game.world as any).items ?? []).toHaveLength(0);
  });

  it('переполнение: если дефрагментация не помогла — урожай падает под ноги, грядка очищается', () => {
    const now = 10_000;
    const plot: any = { id: 'plot:0', x: 14, y: 32, plantedAt: 0, readyAt: 800 };
    const game = makeFakeGame([plot]);
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 3, y: 4 }, facing: { dx: 1, dy: 0 }, speed: 0,
      pendingWork: { kind: 'harvest', targetId: 'plot:0', startedAt: 0, until: now },
    });
    for (let i = 0; i < 36; i++) p.inventory[i] = { itemType: 'bread', count: 10 };
    p.tick(game, now);
    expect(plot.plantedAt).toBeUndefined();
    const dropped = ((game.world as any).items ?? []).find((it: any) => it.type === 'wheat_seeds');
    expect(dropped).toMatchObject({ type: 'wheat_seeds', count: 10, position: { x: 3, y: 4 } });
    expect(p.activity?.description ?? '').toContain('упало под ноги');
  });

  it('камень при полном рюкзаке: и камень, и самоцвет падают под ноги; КД персонажа ставится', () => {
    const origRandom = Math.random; Math.random = () => 0.04;
    try {
      const now = 1000;
      const node: any = { id: 'node:0', kind: 'rock', x: 1, y: 39, depletedUntil: undefined };
      const game = makeFakeGame([], [node]);
      const p = new Player({
        id: 'p:1', lastInput: 0, position: { x: 2, y: 3 }, facing: { dx: 1, dy: 0 }, speed: 0,
        pendingWork: { kind: 'gather', targetId: 'node:0', tool: 'hammer_1', startedAt: 0, until: now },
      });
      for (let i = 0; i < 36; i++) p.inventory[i] = { itemType: 'bread', count: 10 };
      p.tick(game, now);
      const items: any[] = (game.world as any).items ?? [];
      expect(items.find((it) => it.type === 'stone')).toMatchObject({ count: 3 });
      expect(items.find((it) => it.type === 'gem')).toMatchObject({ count: 1 });
      expect(node.depletedUntil).toBeUndefined();
      expect(p.gatherCooldownUntil).toBe(now + 5_000);
    } finally {
      Math.random = origRandom;
    }
  });
});

describe('tickPathfinding — лимит поисков на игрока за шаг', () => {
  it('застрявший игрок не тратит больше MAX_PATHFINDS_PER_PLAYER_PER_STEP поисков за шаг', () => {
    const game = makeFakeGame();
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    p.pathfinding = { destination: { x: 1, y: 0 }, started: 0, state: { kind: 'needsPath' } };
    p.pathfindsThisStep = 2;
    p.tickPathfinding(game as any, 1000);
    expect(p.pathfinding?.state.kind).toBe('needsPath');
    expect(game.numPathfinds).toBe(0);
  });

  it('общий лимит шага тоже уважается', () => {
    const game = makeFakeGame();
    game.numPathfinds = 16;
    const p = new Player({
      id: 'p:2',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    p.pathfinding = { destination: { x: 1, y: 0 }, started: 0, state: { kind: 'needsPath' } };
    p.tickPathfinding(game as any, 1000);
    expect(p.pathfinding?.state.kind).toBe('needsPath');
    expect(game.numPathfinds).toBe(16);
  });
});

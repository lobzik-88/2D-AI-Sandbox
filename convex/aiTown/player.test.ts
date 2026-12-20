import { Player, serializedPlayer } from './player';
import { INVENTORY_SIZE } from './inventory';
import { Game } from './game';
import { World } from './world';
import {
  GROW_MS,
  HARVEST_YIELD,
  NODE_RESPAWN_MS,
  WorkKind,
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
});

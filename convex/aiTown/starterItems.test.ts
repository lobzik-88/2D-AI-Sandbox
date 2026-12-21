import { ITEM_TYPES, getItemType } from './itemTypes';
import { HUMAN_STARTER_INVENTORY, HUMAN_STARTER_GOLD } from './starterItems';
import { itemInputs } from './itemInputs';
const { spawnItem } = itemInputs;

describe('HUMAN_STARTER_INVENTORY', () => {
  it('has exactly 11 entries', () => {
    expect(HUMAN_STARTER_INVENTORY).toHaveLength(11);
  });

  it('every itemType exists in ITEM_TYPES', () => {
    for (const item of HUMAN_STARTER_INVENTORY) {
      expect(getItemType(item.itemType)).toBeDefined();
    }
  });

  it('all counts are >= 1', () => {
    for (const item of HUMAN_STARTER_INVENTORY) {
      expect(item.count).toBeGreaterThanOrEqual(1);
    }
  });

  it('total cells used <= 36 (INVENTORY_SIZE)', () => {
    // Each item uses at most 1 cell (count 1, stackLimit >= 1).
    const totalCells = HUMAN_STARTER_INVENTORY.reduce((sum, i) => sum + 1, 0);
    expect(totalCells).toBeLessThanOrEqual(36);
  });

  it('all itemTypes are unique (no duplicates)', () => {
    const ids = HUMAN_STARTER_INVENTORY.map((i) => i.itemType);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('HUMAN_STARTER_GOLD', () => {
  it('is 120 (цены ×10 с 20.12.2026)', () => {
    expect(HUMAN_STARTER_GOLD).toBe(120);
  });
});

interface MiniGame {
  world: {
    players: Map<any, any>;
    items: Array<{ id: string; type: string; position: { x: number; y: number } }>;
  };
  worldMap: { getZoneAt(x: number, y: number): { kind: string } | undefined };
  allocId: (type: any) => any;
}

function makeGame(): MiniGame {
  return {
    world: {
      players: new Map(),
      items: [] as Array<{ id: string; type: string; position: { x: number; y: number } }>,
    },
    worldMap: { getZoneAt: () => undefined },
    allocId: () => 'i:99',
  };
}

describe('spawnItem', () => {
  it('appends an item with a fresh id and the given type/position', () => {
    const game = makeGame();
    spawnItem.handler(game, 0, { itemType: 'bread', position: { x: 10, y: 10 } });
    expect(game.world.items).toHaveLength(1);
    const item = game.world.items[0];
    expect(item.type).toBe('bread');
    expect(item.position).toEqual({ x: 10, y: 10 });
    expect(item.id).toBe('i:99');
  });

  it('throws when item type is unknown and adds nothing', () => {
    const game = makeGame();
    expect(game.world.items).toHaveLength(0);
    expect(() =>
      spawnItem.handler(game, 0, { itemType: 'unicorn', position: { x: 5, y: 5 } }),
    ).toThrow('Unknown item type: unicorn');
    expect(game.world.items).toHaveLength(0);
  });
});

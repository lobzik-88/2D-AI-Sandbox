import { ITEM_TYPES, getItemType } from './itemTypes';
import { STARTER_ITEMS } from './starterItems';
import { itemInputs } from './itemInputs';
const { spawnItem } = itemInputs;

describe('STARTER_ITEMS', () => {
  it('has exactly 8 entries', () => {
    expect(STARTER_ITEMS).toHaveLength(8);
  });

  it('every itemType exists in ITEM_TYPES', () => {
    for (const item of STARTER_ITEMS) {
      expect(getItemType(item.itemType)).toBeDefined();
    }
  });

  it('all positions are integers', () => {
    for (const item of STARTER_ITEMS) {
      expect(Number.isInteger(item.position.x)).toBe(true);
      expect(Number.isInteger(item.position.y)).toBe(true);
    }
  });

  it('all positions are within map bounds (0..44, 0..31)', () => {
    for (const item of STARTER_ITEMS) {
      expect(item.position.x).toBeGreaterThanOrEqual(0);
      expect(item.position.x).toBeLessThanOrEqual(44);
      expect(item.position.y).toBeGreaterThanOrEqual(0);
      expect(item.position.y).toBeLessThanOrEqual(31);
    }
  });

  it('all positions are unique', () => {
    const keys = STARTER_ITEMS.map((i) => `${i.position.x},${i.position.y}`);
    expect(new Set(keys).size).toBe(keys.length);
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

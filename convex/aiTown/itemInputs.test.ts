import { Player, playerInputs } from './player';
import { itemInputs } from './itemInputs';
import { INVENTORY_SIZE, emptyInventory, CAPSULE_ITEM_TYPE } from './inventory';
import { getRecipe, findRecipeByInputs, bakeCraftProgress, CAMPFIRE_STATION_ERROR } from './crafting';

const {
  pickUpItem, dropItem, dropGold, equipItem, unequipItem, enqueueTasks, trade, exchange, craft, experiment,
  openTrade, setTradeOffer, confirmTrade, cancelTrade,
  plantSeed, waterPlot, harvestPlot, stealCrop, pickApple, stealApple, collectWater, gatherNode, fish, postNote, removeNote, creatorNote,
} = itemInputs;

interface MiniGame {
  world: {
    players: Map<any, Player>;
    items: Array<{ id: string; type: string; position: { x: number; y: number }; count?: number; capsule?: any }>;
    objects?: Array<{ id: string; kind: string; position: { x: number; y: number } }>;
    shops?: Array<{ id: string; zoneId?: string; stock: Array<{ itemType: string; count: number }> }>;
    trades?: Array<{ id: string; aId: string; bId: string; aOffer: { items: Array<{ itemType: string; count: number }>; gold: number }; bOffer: { items: Array<{ itemType: string; count: number }>; gold: number }; aConfirmed: boolean; bConfirmed: boolean; created: number }>;
    plots?: Array<{ id: string; x: number; y: number; plantedAt?: number; readyAt?: number; ownerId?: string; landId?: string }>;
    nodes?: Array<{ id: string; kind: string; x: number; y: number; depletedUntil?: number }>;
    appleTrees?: Array<{ id: string; x: number; y: number; apples: number; nextAppleAt?: number; ownerId?: string; landId?: string }>;
    fishingSpots?: Record<string, { streak: number; lastCatchAt: number; cooldownUntil?: number }>;
    notes?: Array<{ id: string; authorId: string; authorName: string; text: string; createdAt: number }>;
  };
  worldMap: {
    getZoneAt(x: number, y: number): { kind: string; id?: string } | undefined;
    isWaterNear?(x: number, y: number): boolean;
    isNearZoneKind?(kind: string, x: number, y: number, margin?: number): boolean;
    nearestZoneOfKind?(kind: string, x: number, y: number, margin?: number): { kind: string; id?: string } | undefined;
  };
  allocId: (type: string) => string;
  playerDescriptions?: Map<any, { name?: string }>;
}

function makeGame(
  zoneKind: 'shop' | 'garden' | null = 'shop',
  playerPos: { x: number; y: number } = { x: 2, y: 2 },
): MiniGame {
  const player = new Player({
    id: 'p:1',
    lastInput: 0,
    position: playerPos,
    facing: { dx: 1, dy: 0 },
    speed: 0,
    gold: 0,
  });
  const players = new Map();
  players.set(player.id, player);
  return {
    world: {
      players,
      items: [] as Array<{ id: string; type: string; position: { x: number; y: number }; count?: number; capsule?: any }>,
      objects: [],
      shops: [
        {
          id: 'shop:0',
          stock: [
            { itemType: 'stick', count: 10 },
            { itemType: 'stone', count: 10 },
            { itemType: 'rope', count: 10 },
            { itemType: 'hat', count: 5 },
            { itemType: 'outfit', count: 5 },
            { itemType: 'sandals', count: 5 },
            { itemType: 'mittens', count: 5 },
          ],
        },
      ],
      trades: [],
      plots: [{ id: 'plot:0', x: 14, y: 32 }] as Array<{ id: string; x: number; y: number; plantedAt?: number; readyAt?: number; ownerId?: string; landId?: string }>,
      nodes: [],
      notes: [] as Array<{ id: string; authorId: string; authorName: string; text: string; createdAt: number }>,
    },
    worldMap: { getZoneAt: () => (zoneKind === null ? undefined : { kind: zoneKind, id: zoneKind === 'shop' ? 'shop' : zoneKind }) },
    allocId: () => 'i:99',
  };
}

function fillCell(player: Player, cellIndex: number, itemType: string, count: number) {
  player.inventory[cellIndex] = { itemType, count };
}

function hasItemInGrid(player: Player, itemType: string, minCount: number): boolean {
  let total = 0;
  for (const cell of player.inventory) {
    if (cell != null && cell.itemType === itemType) {
      total += cell.count;
    }
  }
  return total >= minCount;
}

describe('pickUpItem', () => {
  it('puts item into the grid inventory', () => {
    const game = makeGame();
    game.world.items.push({
      id: 'i:1',
      type: 'bread',
      position: { x: 2.5, y: 2 },
    });
    pickUpItem.handler(game, 0, { playerId: 'p:1', itemId: 'i:1' });
    expect(game.world.items).toEqual([]);
    expect(hasItemInGrid(game.world.players.get('p:1')!, 'bread', 1)).toBe(true);
  });

  it('throws when player too far from item', () => {
    const game = makeGame();
    game.world.items.push({
      id: 'i:1',
      type: 'bread',
      position: { x: 10, y: 10 },
    });
    expect(() => pickUpItem.handler(game, 0, { playerId: 'p:1', itemId: 'i:1' }))
      .toThrow('Player too far from item');
    expect(game.world.items).toHaveLength(1);
  });

  it('throws when item not found in world', () => {
    const game = makeGame();
    game.world.items.push({
      id: 'i:1',
      type: 'bread',
      position: { x: 2, y: 2 },
    });
    expect(() => pickUpItem.handler(game, 0, { playerId: 'p:1', itemId: 'i:999' }))
      .toThrow('Item i:999 not found in world');
  });

  it('throws when inventory is full', () => {
    const game = makeGame();
    // Fill all 36 cells with bread
    const player = game.world.players.get('p:1')!;
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      fillCell(player, i, 'bread', 10);
    }
    game.world.items.push({
      id: 'i:1',
      type: 'gem',
      position: { x: 2.5, y: 2 },
      count: 1,
    });
    expect(() => pickUpItem.handler(game, 0, { playerId: 'p:1', itemId: 'i:1' }))
      .toThrow('Инвентарь полон');
    expect(game.world.items).toHaveLength(1);
  });

  it('pickUp stack count: 2 → inventory gets 2, ground item removed', () => {
    const game = makeGame();
    game.world.items.push({
      id: 'i:1',
      type: 'bread',
      position: { x: 2.5, y: 2 },
      count: 2,
    });
    pickUpItem.handler(game, 0, { playerId: 'p:1', itemId: 'i:1' });
    expect(game.world.items).toHaveLength(0);
    expect(hasItemInGrid(game.world.players.get('p:1')!, 'bread', 2)).toBe(true);
  });

  it('pickUp with partial space → adds 1, ground item stays with reduced count', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    // Fill all cells except one, fill the last cell with bread already
    for (let i = 0; i < INVENTORY_SIZE - 1; i++) {
      fillCell(player, i, 'bread', 10);
    }
    fillCell(player, INVENTORY_SIZE - 1, 'bread', 9); // space for 1 more (stack limit is 10)
    game.world.items.push({
      id: 'i:1',
      type: 'bread',
      position: { x: 2.5, y: 2 },
      count: 2,
    });
    pickUpItem.handler(game, 0, { playerId: 'p:1', itemId: 'i:1' });
    // Only 1 was added, ground item stays with count 1
    expect(game.world.items).toHaveLength(1);
    expect(game.world.items[0]!.count).toBe(1);
    expect(hasItemInGrid(player, 'bread', 31)).toBe(true); // 30 + 1 = 31
  });
});

describe('dropItem', () => {
  it('removes from grid and appends item to world', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'bread', 2);
    dropItem.handler(game, 0, { playerId: 'p:1', itemType: 'bread' });
    // bread count goes from 2 to 1
    expect(hasItemInGrid(player, 'bread', 1)).toBe(true);
    expect(hasItemInGrid(player, 'bread', 2)).toBe(false);
    expect(game.world.items).toEqual([
      { id: 'i:99', type: 'bread', position: { x: 2, y: 2 }, count: 1 },
    ]);
  });

  it('throws when player does not have the item', () => {
    const game = makeGame();
    // inventory is all null
    expect(() => dropItem.handler(game, 0, { playerId: 'p:1', itemType: 'gem' }))
      .toThrow("Player doesn't have item: gem");
  });

  it('drops same-type on same tile → stack', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'bread', 3);
    // Place a bread on the player's tile
    game.world.items.push({
      id: 'i:1',
      type: 'bread',
      position: { x: 2, y: 2 },
      count: 1,
    });
    dropItem.handler(game, 0, { playerId: 'p:1', itemType: 'bread' });
    expect(hasItemInGrid(player, 'bread', 2)).toBe(true);
    expect(hasItemInGrid(player, 'bread', 3)).toBe(false);
    // Only one item on the ground, count should be 2
    expect(game.world.items).toHaveLength(1);
    expect(game.world.items[0]!.count).toBe(2);
    expect(game.world.items[0]!.position).toEqual({ x: 2, y: 2 });
  });

  it('drops different-type on own tile → goes to tile above', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'gem', 1);
    // Place a different item (bread) on the player's tile
    game.world.items.push({
      id: 'i:1',
      type: 'bread',
      position: { x: 2, y: 2 },
      count: 1,
    });
    dropItem.handler(game, 0, { playerId: 'p:1', itemType: 'gem' });
    expect(game.world.items).toHaveLength(2);
    // The new gem should be on tile (2,1) — above the player
    const gemItem = game.world.items.find((i) => i.id === 'i:99');
    expect(gemItem).toBeDefined();
    expect(gemItem!.position).toEqual({ x: 2, y: 1 });
  });

  it('throws when all 9 candidates occupied by other types', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'gem', 1);
    // Fill all 9 candidate tiles with different item types
    const types = ['bread', 'hat', 'sword', 'shield', 'potion', 'ring', 'boots', 'gem2'];
    const positions = [
      { x: 2, y: 2 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
      { x: 3, y: 2 },
      { x: 3, y: 3 },
      { x: 2, y: 3 },
      { x: 1, y: 3 },
      { x: 1, y: 2 },
      { x: 1, y: 1 },
    ];
    for (let i = 0; i < 9; i++) {
      game.world.items.push({
        id: `i:1${i}`,
        type: types[i % types.length],
        position: positions[i],
        count: 1,
      });
    }
    expect(() => dropItem.handler(game, 0, { playerId: 'p:1', itemType: 'gem' }))
      .toThrow('Нет места, чтобы выбросить предмет');
    // Inventory must be unchanged
    expect(hasItemInGrid(player, 'gem', 1)).toBe(true);
  });
});

describe('equipItem', () => {
  it('equips a hat from cell 0', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'hat', 1);
    equipItem.handler(game, 0, { playerId: 'p:1', cellIndex: 0 });
    expect(player.equipment.hat).toBe('hat');
    expect(player.inventory[0]).toBeNull();
  });

  it('throws on a null cell', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    expect(() => equipItem.handler(game, 0, { playerId: 'p:1', cellIndex: 0 }))
      .toThrow('Invalid cell');
  });

  it('throws on a bread cell (not equip-able)', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'bread', 1);
    expect(() => equipItem.handler(game, 0, { playerId: 'p:1', cellIndex: 0 }))
      .toThrow('Cannot equip this item');
  });
});

describe('unequipItem', () => {
  it('returns equipment to the grid', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    // First equip a hat
    fillCell(player, 0, 'hat', 1);
    equipItem.handler(game, 0, { playerId: 'p:1', cellIndex: 0 });
    expect(player.equipment.hat).toBe('hat');

    // Now unequip
    unequipItem.handler(game, 0, { playerId: 'p:1', slot: 'hat' });
    expect(player.equipment.hat).toBeUndefined();
    expect(hasItemInGrid(player, 'hat', 1)).toBe(true);
  });

  it('throws on an empty slot', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    // hat is not equipped
    expect(() => unequipItem.handler(game, 0, { playerId: 'p:1', slot: 'hat' }))
      .toThrow('Slot is empty');
  });

  it('throws for unknown slot name', () => {
    const game = makeGame();
    expect(() => unequipItem.handler(game, 0, { playerId: 'p:1', slot: 'boots' }))
      .toThrow('Unknown equipment slot: boots');
  });
});

describe('enqueueTasks', () => {
  it('appends tasks to an empty queue', () => {
    const game = makeGame();
    enqueueTasks.handler(game, 0, {
      playerId: 'p:1',
      tasks: [
        { kind: 'walk_to', x: 5, y: 5 },
        { kind: 'pick_up', itemId: 'item-42' },
      ],
    });
    const player = game.world.players.get('p:1')!;
    expect(player.queue).toHaveLength(2);
    expect(player.queue[0]).toEqual({ kind: 'walk_to', x: 5, y: 5 });
    expect(player.queue[1]).toEqual({ kind: 'pick_up', itemId: 'item-42' });
  });

  it('appends to the tail on repeated calls', () => {
    const game = makeGame();
    enqueueTasks.handler(game, 0, {
      playerId: 'p:1',
      tasks: [{ kind: 'walk_to', x: 1, y: 1 }],
    });
    enqueueTasks.handler(game, 0, {
      playerId: 'p:1',
      tasks: [{ kind: 'pick_up', itemId: 'a' }, { kind: 'pick_up', itemId: 'b' }],
    });
    const player = game.world.players.get('p:1')!;
    expect(player.queue).toHaveLength(3);
    expect(player.queue[0]).toEqual({ kind: 'walk_to', x: 1, y: 1 });
    expect(player.queue[1]).toEqual({ kind: 'pick_up', itemId: 'a' });
    expect(player.queue[2]).toEqual({ kind: 'pick_up', itemId: 'b' });
  });

  it('trims to 16 — adding 3 to 15 yields 16 with 16th = first added', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    // Pre-fill 15 tasks
    for (let i = 0; i < 15; i++) {
      player.queue.push({ kind: 'walk_to', x: i, y: i } as any);
    }
    enqueueTasks.handler(game, 0, {
      playerId: 'p:1',
      tasks: [
        { kind: 'pick_up', itemId: 'a' },
        { kind: 'pick_up', itemId: 'b' },
        { kind: 'pick_up', itemId: 'c' },
      ],
    });
    expect(player.queue).toHaveLength(16);
    expect(player.queue[15]).toEqual({ kind: 'pick_up', itemId: 'a' });
  });
});

describe('trade', () => {
  it('returns null when player is in shop zone and object is a shop', () => {
    const game = makeGame('shop');
    game.world.objects = [{ id: 'shop-1', kind: 'shop', position: { x: 10, y: 10 } }];
    const result = trade.handler(game, 0, { playerId: 'p:1', objectId: 'shop-1' });
    expect(result).toBeNull();
  });

  it('throws when player is outside shop zone', () => {
    const game = makeGame('garden');
    game.world.objects = [{ id: 'shop-1', kind: 'shop', position: { x: 10, y: 10 } }];
    expect(() => trade.handler(game, 0, { playerId: 'p:1', objectId: 'shop-1' }))
      .toThrow('Вы не в лавке');
  });

  it('throws when object is not a shop', () => {
    const game = makeGame('shop');
    game.world.objects = [{ id: 'item-1', kind: 'crate', position: { x: 10, y: 10 } }];
    expect(() => trade.handler(game, 0, { playerId: 'p:1', objectId: 'item-1' }))
      .toThrow('Это не лавка');
  });

  it('throws when object id not found', () => {
    const game = makeGame('shop');
    game.world.objects = [{ id: 'shop-1', kind: 'shop', position: { x: 10, y: 10 } }];
    expect(() => trade.handler(game, 0, { playerId: 'p:1', objectId: 'unknown' }))
      .toThrow('Object not found: unknown');
  });
});

describe('pickUpItem — coin', () => {
  it('adds coin count to gold, removes item, inventory untouched', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.gold = 10;
    // Fill inventory completely
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      fillCell(player, i, 'bread', 10);
    }
    game.world.items.push({
      id: 'i:1',
      type: 'coin',
      position: { x: 2.5, y: 2 },
      count: 7,
    });
    expect(() => pickUpItem.handler(game, 0, { playerId: 'p:1', itemId: 'i:1' })).not.toThrow();
    expect(player.gold).toBe(17);
    expect(game.world.items).toHaveLength(0);
    expect(player.inventory[0]).not.toBeNull(); // inventory unchanged
  });

  it('pickUp coin with count:1', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.gold = 0;
    game.world.items.push({
      id: 'i:1',
      type: 'coin',
      position: { x: 2.5, y: 2 },
    });
    pickUpItem.handler(game, 0, { playerId: 'p:1', itemId: 'i:1' });
    expect(player.gold).toBe(1);
    expect(game.world.items).toHaveLength(0);
  });
});

describe('dropGold', () => {
  it('creates a coin pile on own tile', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.gold = 12;
    dropGold.handler(game, 0, { playerId: 'p:1', amount: 5 });
    expect(player.gold).toBe(7);
    expect(game.world.items).toEqual([
      { id: 'i:99', type: 'coin', position: { x: 2, y: 2 }, count: 5 },
    ]);
  });

  it('adds to existing coin pile on own tile', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.gold = 20;
    game.world.items.push({
      id: 'i:1',
      type: 'coin',
      position: { x: 2, y: 2 },
      count: 5,
    });
    dropGold.handler(game, 0, { playerId: 'p:1', amount: 8 });
    expect(player.gold).toBe(12);
    expect(game.world.items).toEqual([
      { id: 'i:1', type: 'coin', position: { x: 2, y: 2 }, count: 13 },
    ]);
  });

  it('splits across cells: dropGold 105 → 100 own + 5 next', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.gold = 200;
    dropGold.handler(game, 0, { playerId: 'p:1', amount: 105 });
    expect(player.gold).toBe(95);
    expect(game.world.items).toHaveLength(2);
    const onOwn = game.world.items.find((i) => i.position.x === 2 && i.position.y === 2);
    const onNext = game.world.items.find((i) => i.position.x === 2 && i.position.y === 1);
    expect(onOwn).toBeDefined();
    expect(onOwn!.count).toBe(100);
    expect(onNext).toBeDefined();
    expect(onNext!.count).toBe(5);
  });

  it('fills existing coin stack up to 100, remainder on next cell', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.gold = 150;
    game.world.items.push({
      id: 'i:1',
      type: 'coin',
      position: { x: 2, y: 2 },
      count: 60,
    });
    dropGold.handler(game, 0, { playerId: 'p:1', amount: 70 });
    expect(player.gold).toBe(80);
    expect(game.world.items).toHaveLength(2);
    const stack = game.world.items.find((i) => i.id === 'i:1');
    const next = game.world.items.find((i) => i.id !== 'i:1');
    expect(stack).toBeDefined();
    expect(stack!.count).toBe(100);
    expect(next).toBeDefined();
    expect(next!.count).toBe(30);
  });

  it('throws on insufficient gold', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.gold = 3;
    expect(() => dropGold.handler(game, 0, { playerId: 'p:1', amount: 5 }))
      .toThrow('Недостаточно золота');
    expect(player.gold).toBe(3);
    expect(game.world.items).toHaveLength(0);
  });

  it('throws on amount 0', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.gold = 10;
    expect(() => dropGold.handler(game, 0, { playerId: 'p:1', amount: 0 }))
      .toThrow('Неверное количество');
  });

  it('throws on negative amount', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.gold = 10;
    expect(() => dropGold.handler(game, 0, { playerId: 'p:1', amount: -1 }))
      .toThrow('Неверное количество');
  });

  it('throws on non-integer amount', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.gold = 10;
    expect(() => dropGold.handler(game, 0, { playerId: 'p:1', amount: 1.5 }))
      .toThrow('Неверное количество');
  });

  it('throws when all 9 candidate cells full (other types or full coin stacks)', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.gold = 50;
    // Fill all 9 candidate tiles: 8 with other types + 1 full coin stack
    const types = ['bread', 'hat', 'sword', 'shield', 'potion', 'ring', 'boots', 'gem'];
    const positions = [
      { x: 2, y: 2 }, { x: 2, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 2 },
      { x: 3, y: 3 }, { x: 2, y: 3 }, { x: 1, y: 3 }, { x: 1, y: 2 },
      { x: 1, y: 1 },
    ];
    for (let i = 0; i < 8; i++) {
      game.world.items.push({
        id: `i:1${i}`,
        type: types[i],
        position: positions[i],
        count: 1,
      });
    }
    // Full coin stack on one cell
    game.world.items.push({
      id: 'i:88',
      type: 'coin',
      position: positions[8],
      count: 100,
    });
    expect(() => dropGold.handler(game, 0, { playerId: 'p:1', amount: 5 }))
      .toThrow('Нет места, чтобы выбросить монеты');
    expect(player.gold).toBe(50);
    expect(game.world.items).toHaveLength(9);
  });
});

describe('exchange', () => {
  it('exchange in shop zone: buy 1 rope (33g) → gold 40→7, inventory has rope', () => {
    const game = makeGame('shop');
    const player = game.world.players.get('p:1')!;
    player.gold = 40;
    exchange.handler(game, 0, { playerId: 'p:1', lines: [{ itemType: 'rope', qty: 1 }] });
    expect(hasItemInGrid(player, 'rope', 1)).toBe(true);
    expect(player.gold).toBe(7);
  });

  it('exchange in shop zone: sell 1 rope (30g) → gold 0→30, inventory rope×2→1', () => {
    const game = makeGame('shop');
    const player = game.world.players.get('p:1')!;
    player.gold = 0;
    fillCell(player, 0, 'rope', 2);
    exchange.handler(game, 0, { playerId: 'p:1', lines: [{ itemType: 'rope', qty: -1 }] });
    expect(hasItemInGrid(player, 'rope', 1)).toBe(true);
    expect(hasItemInGrid(player, 'rope', 2)).toBe(false);
    expect(player.gold).toBe(30);
  });

  it('throws when outside shop zone → "Вы не в лавке"', () => {
    const game = makeGame('garden');
    const player = game.world.players.get('p:1')!;
    player.gold = 10;
    fillCell(player, 0, 'hat', 1);
    expect(() => exchange.handler(game, 0, { playerId: 'p:1', lines: [{ itemType: 'hat', qty: -1 }] }))
      .toThrow('Вы не в лавке');
    expect(player.gold).toBe(10);
    expect(hasItemInGrid(player, 'hat', 1)).toBe(true);
  });

  it('throws when zone is undefined → "Вы не в лавке"', () => {
    const game = makeGame(null);
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'hat', 1);
    expect(() => exchange.handler(game, 0, { playerId: 'p:1', lines: [{ itemType: 'hat', qty: -1 }] }))
      .toThrow('Вы не в лавке');
  });

  it('throws on "Недостаточно золота" — gold and inv unchanged', () => {
    const game = makeGame('shop');
    const player = game.world.players.get('p:1')!;
    player.gold = 3;
    fillCell(player, 0, 'hat', 1);
    const goldBefore = player.gold;
    const invBefore = JSON.stringify(player.inventory);
    expect(() => exchange.handler(game, 0, { playerId: 'p:1', lines: [{ itemType: 'rope', qty: 1 }] }))
      .toThrow('Недостаточно золота');
    expect(player.gold).toBe(goldBefore);
    expect(JSON.stringify(player.inventory)).toBe(invBefore);
  });

  it('buy from shop: 2 sticks cost 22 (11 each), stock 10→8', () => {
    const game = makeGame('shop');
    const player = game.world.players.get('p:1')!;
    player.gold = 50;
    const stockBefore = JSON.stringify(game.world.shops![0].stock);
    exchange.handler(game, 0, { playerId: 'p:1', lines: [{ itemType: 'stick', qty: 2 }] });
    expect(hasItemInGrid(player, 'stick', 2)).toBe(true);
    expect(player.gold).toBe(28);
    // stick stock decreased
    const stickStock = game.world.shops![0].stock.find((e) => e.itemType === 'stick');
    expect(stickStock!.count).toBe(8);
    // other items unchanged
    const ropeStock = game.world.shops![0].stock.find((e) => e.itemType === 'rope');
    expect(ropeStock!.count).toBe(10);
    // original stock not mutated by reference
    expect(JSON.stringify(game.world.shops![0].stock)).not.toBe(stockBefore);
  });

  it('sell to shop: hat sells for 50, stock +1 after selling 1 hat', () => {
    const game = makeGame('shop');
    const player = game.world.players.get('p:1')!;
    player.gold = 0;
    fillCell(player, 0, 'hat', 1);
    const hatStockBefore = game.world.shops![0].stock.find((e) => e.itemType === 'hat')!.count;
    exchange.handler(game, 0, { playerId: 'p:1', lines: [{ itemType: 'hat', qty: -1 }] });
    expect(player.gold).toBe(50);
    expect(hasItemInGrid(player, 'hat', 1)).toBe(false);
    // hat stock increased
    const hatStock = game.world.shops![0].stock.find((e) => e.itemType === 'hat');
    expect(hatStock!.count).toBe(hatStockBefore + 1);
  });

  it('routes 10% shop margin on purchases to world.council.gold; sells add nothing', () => {
    const game = makeGame('shop');
    const player = game.world.players.get('p:1')!;
    player.gold = 50;
    (game.world as any).council = { gold: 7 };
    exchange.handler(game, 0, { playerId: 'p:1', lines: [{ itemType: 'stick', qty: 2 }] });
    expect(player.gold).toBe(28);
    expect((game.world as any).council.gold).toBe(9); // 2 палки: 22 уплачено, 2 — казна
    fillCell(player, 0, 'rope', 1);
    exchange.handler(game, 0, { playerId: 'p:1', lines: [{ itemType: 'rope', qty: -1 }] });
    expect(player.gold).toBe(58);
    expect((game.world as any).council.gold).toBe(9); // продажа в казну не идёт
  });

  it('creates council gold lazily for an old world without council field', () => {
    const game = makeGame('shop');
    const player = game.world.players.get('p:1')!;
    player.gold = 50;
    exchange.handler(game, 0, { playerId: 'p:1', lines: [{ itemType: 'stick', qty: 1 }] });
    expect((game.world as any).council).toEqual({ gold: 1 });
  });

  it('throws "Лавка не найдена" when shops is empty', () => {
    const game = makeGame('shop');
    game.world.shops = [];
    const player = game.world.players.get('p:1')!;
    player.gold = 10;
    expect(() => exchange.handler(game, 0, { playerId: 'p:1', lines: [{ itemType: 'stick', qty: 1 }] }))
      .toThrow('Лавка не найдена');
  });

  it('throws "Лавка не найдена" when shops is undefined', () => {
    const game = makeGame('shop');
    delete game.world.shops;
    const player = game.world.players.get('p:1')!;
    player.gold = 10;
    expect(() => exchange.handler(game, 0, { playerId: 'p:1', lines: [{ itemType: 'stick', qty: 1 }] }))
      .toThrow('Лавка не найдена');
  });
});

describe('dropItem — capsule', () => {
  function makeCapsuleCell(recipeId: string): { itemType: string; count: number; capsule: any } {
    return {
      itemType: CAPSULE_ITEM_TYPE,
      count: 1,
      capsule: { recipeId, progressMs: 100, durationMs: 500 },
    };
  }

  it('drops capsule: cell becomes null, world item created with capsule payload', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.inventory[0] = makeCapsuleCell('bread');
    dropItem.handler(game, 0, { playerId: 'p:1', itemType: CAPSULE_ITEM_TYPE });
    expect(player.inventory[0]).toBeNull();
    expect(game.world.items).toEqual([
      {
        id: 'i:99',
        type: CAPSULE_ITEM_TYPE,
        position: { x: 2, y: 2 },
        count: 1,
        capsule: { recipeId: 'bread', progressMs: 100, durationMs: 500 },
      },
    ]);
  });

  it('two different capsules → two world items, no stacking', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.inventory[0] = makeCapsuleCell('bread');
    player.inventory[1] = makeCapsuleCell('apple_pie');
    dropItem.handler(game, 0, { playerId: 'p:1', itemType: CAPSULE_ITEM_TYPE });
    dropItem.handler(game, 0, { playerId: 'p:1', itemType: CAPSULE_ITEM_TYPE });
    expect(player.inventory[0]).toBeNull();
    expect(player.inventory[1]).toBeNull();
    expect(game.world.items).toHaveLength(2);
    const recipes = game.world.items.map((i) => (i as any).capsule?.recipeId).sort();
    expect(recipes).toEqual(['apple_pie', 'bread']);
  });

  it('throws "Нет места, чтобы выбросить предмет" when all tiles full', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.inventory[0] = makeCapsuleCell('bread');
    // Fill all 9 candidate tiles
    const positions = [
      { x: 2, y: 2 }, { x: 2, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 2 },
      { x: 3, y: 3 }, { x: 2, y: 3 }, { x: 1, y: 3 }, { x: 1, y: 2 },
      { x: 1, y: 1 },
    ];
    for (let i = 0; i < 9; i++) {
      game.world.items.push({ id: `i:1${i}`, type: 'bread', position: positions[i], count: 1 });
    }
    expect(() => dropItem.handler(game, 0, { playerId: 'p:1', itemType: CAPSULE_ITEM_TYPE }))
      .toThrow('Нет места, чтобы выбросить предмет');
    // Inventory unchanged
    expect(player.inventory[0]).not.toBeNull();
  });
});

describe('pickUpItem — capsule', () => {
  function makeCapsuleItem(recipeId: string): any {
    return {
      id: 'i:1',
      type: CAPSULE_ITEM_TYPE,
      position: { x: 2.5, y: 2 },
      count: 1,
      capsule: { recipeId, progressMs: 100, durationMs: 500 },
    };
  }

  it('picks up capsule: world item removed, inventory cell restored with capsule', () => {
    const game = makeGame();
    game.world.items.push(makeCapsuleItem('bread'));
    pickUpItem.handler(game, 0, { playerId: 'p:1', itemId: 'i:1' });
    expect(game.world.items).toHaveLength(0);
    expect(game.world.players.get('p:1')!.inventory[0]).toMatchObject({
      itemType: CAPSULE_ITEM_TYPE,
      count: 1,
      capsule: { recipeId: 'bread', progressMs: 100, durationMs: 500 },
    });
  });

  it('throws "Инвентарь полон" when inventory has only capsules and no space', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    // Fill all cells with regular items — no room for capsule
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      fillCell(player, i, 'bread', 10);
    }
    game.world.items.push(makeCapsuleItem('apple_pie'));
    expect(() => pickUpItem.handler(game, 0, { playerId: 'p:1', itemId: 'i:1' }))
      .toThrow('Инвентарь полон');
    // Inventory unchanged
    expect(player.inventory[0]).not.toBeNull();
    expect(game.world.items).toHaveLength(1);
  });
});

// ── Foraging inputs ────────────────────────────────────────────────────────────

function makeGardenGame(playerPos: { x: number; y: number } = { x: 14, y: 32 }): MiniGame {
  const player = new Player({
    id: 'p:1',
    lastInput: 0,
    position: playerPos,
    facing: { dx: 1, dy: 0 },
    speed: 0,
    gold: 0,
  });
  const players = new Map();
  players.set(player.id, player);
  return {
    world: {
      players,
      items: [] as Array<{ id: string; type: string; position: { x: number; y: number }; count?: number; capsule?: any }>,
      objects: [],
      shops: [],
      trades: [],
      plots: [{ id: 'plot:0', x: 14, y: 32 }] as Array<{ id: string; x: number; y: number; plantedAt?: number; readyAt?: number; ownerId?: string; landId?: string }>,
      nodes: [],
      notes: [] as Array<{ id: string; authorId: string; authorName: string; text: string; createdAt: number }>,
    },
    worldMap: { getZoneAt: () => ({ kind: 'garden' }) },
    allocId: () => 'i:99',
  };
}

describe('plantSeed', () => {
  it('sets pendingWork with duration and activity, removes seed', () => {
    const game = makeGardenGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'wheat_seeds', 1);
    const now = 1000000;
    plantSeed.handler(game, now, { playerId: 'p:1', plotId: 'plot:0' });
    expect(player.pendingWork).toEqual({
      kind: 'plant',
      targetId: 'plot:0',
      tool: undefined,
      crop: 'wheat',
      startedAt: now,
      until: now + 25000,
    });
    expect(player.activity?.description).toBe('Сажает пшеницу');
    expect(player.activity?.emoji).toBe('🌱');
    expect(player.activity?.until).toBe(now + 25000);
    expect(hasItemInGrid(player, 'wheat_seeds', 1)).toBe(false);
  });

  it('duration uses stick tool: 25000*0.95=23750, tool=stick', () => {
    const game = makeGardenGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'wheat_seeds', 1);
    fillCell(player, 1, 'stick', 1);
    // Put stick in right hand
    player.equipment = { ...player.equipment, rightHand: 'stick' };
    const now = 1000000;
    plantSeed.handler(game, now, { playerId: 'p:1', plotId: 'plot:0' });
    expect(player.pendingWork?.tool).toBe('stick');
    expect(player.pendingWork?.until).toBe(now + 23750);
  });

  it('throws "Нет семян пшеницы" when player has no seeds', () => {
    const game = makeGardenGame();
    expect(() => plantSeed.handler(game, 0, { playerId: 'p:1', plotId: 'plot:0' }))
      .toThrow('Нет семян пшеницы');
  });

  it('throws "Грядка занята" when plot has plantedAt', () => {
    const game = makeGardenGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'wheat_seeds', 1);
    game.world.plots![0].plantedAt = 500;
    expect(() => plantSeed.handler(game, 1000000, { playerId: 'p:1', plotId: 'plot:0' }))
      .toThrow('Грядка занята');
  });

  it('throws "Слишком далеко" when player is far from plot', () => {
    const game = makeGardenGame({ x: 0, y: 0 });
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'wheat_seeds', 1);
    expect(() => plantSeed.handler(game, 0, { playerId: 'p:1', plotId: 'plot:0' }))
      .toThrow('Слишком далеко');
  });
});

describe('waterPlot', () => {
  it('sets pendingWork kind=water, duration 5000, activity, removes water', () => {
    const game = makeGardenGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'wheat_seeds', 1);
    fillCell(player, 1, 'water', 1);
    const now = 1000000;
    game.world.plots![0].plantedAt = 900000;
    waterPlot.handler(game, now, { playerId: 'p:1', plotId: 'plot:0' });
    expect(player.pendingWork?.kind).toBe('water');
    expect(player.pendingWork?.until).toBe(now + 5000);
    expect(player.activity?.description).toBe('Поливает грядку');
    expect(player.activity?.emoji).toBe('💧');
    expect(hasItemInGrid(player, 'water', 1)).toBe(false);
  });

  it('throws "Нечего поливать" when plot is empty', () => {
    const game = makeGardenGame();
    fillCell(game.world.players.get('p:1')!, 0, 'water', 1);
    expect(() => waterPlot.handler(game, 0, { playerId: 'p:1', plotId: 'plot:0' }))
      .toThrow('Нечего поливать');
  });
});

describe('harvestPlot', () => {
  it('sets pendingWork kind=harvest, duration 10000, activity', () => {
    const game = makeGardenGame();
    const player = game.world.players.get('p:1')!;
    const now = 1000000;
    game.world.plots![0].readyAt = 900000; // ripe because now >= readyAt
    harvestPlot.handler(game, now, { playerId: 'p:1', plotId: 'plot:0' });
    expect(player.pendingWork?.kind).toBe('harvest');
    expect(player.pendingWork?.until).toBe(now + 10000);
    expect(player.activity?.description).toBe('Собирает урожай');
    expect(player.activity?.emoji).toBe('🌾');
  });

  it('throws "Урожай ещё не готов" when plot is not ripe', () => {
    const game = makeGardenGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'wheat_seeds', 1);
    game.world.plots![0].plantedAt = 900000; // planted, not ripe
    expect(() => harvestPlot.handler(game, 1000000, { playerId: 'p:1', plotId: 'plot:0' }))
      .toThrow('Урожай ещё не готов');
  });
});

describe('collectWater', () => {
  it('sets pendingWork kind=collect_water, duration 5000, activity', () => {
    const game = makeGardenGame();
    // Override worldMap to return water zone with water nearby
    game.worldMap = { getZoneAt: () => ({ kind: 'water' }), isWaterNear: () => true };
    const player = game.world.players.get('p:1')!;
    const now = 1000000;
    collectWater.handler(game, now, { playerId: 'p:1' });
    expect(player.pendingWork?.kind).toBe('collect_water');
    expect(player.pendingWork?.until).toBe(now + 5000);
    expect(player.activity?.description).toBe('Набирает воду');
    expect(player.activity?.emoji).toBe('💧');
  });

  it('throws "Нужно быть у воды" when not in water zone', () => {
    const game = makeGardenGame();
    expect(() => collectWater.handler(game, 0, { playerId: 'p:1' }))
      .toThrow('Нужно быть у воды');
  });

  it('works in a fishing spot zone when water is nearby', () => {
    const game = makeGardenGame();
    game.worldMap = { getZoneAt: () => ({ kind: 'fishing' }), isWaterNear: () => true };
    const player = game.world.players.get('p:1')!;
    collectWater.handler(game, 1000000, { playerId: 'p:1' });
    expect(player.pendingWork?.kind).toBe('collect_water');
  });

  it('throws "Нужно быть у воды" in a water zone when no water is adjacent (standing inland)', () => {
    const game = makeGardenGame();
    game.worldMap = { getZoneAt: () => ({ kind: 'water' }), isWaterNear: () => false };
    expect(() => collectWater.handler(game, 0, { playerId: 'p:1' }))
      .toThrow('Нужно быть у воды');
  });
});

describe('fish', () => {
  it('allowed standing near a fishing spot (water zone, spot within 1 tile)', () => {
    const game = makeGardenGame();
    game.worldMap = {
      getZoneAt: () => ({ kind: 'water' }),
      isWaterNear: () => true,
      isNearZoneKind: () => true,
      nearestZoneOfKind: () => ({ kind: 'fishing', id: 'fishing_2' }),
    };
    const player = game.world.players.get('p:1')!;
    const now = 1000000;
    fish.handler(game, now, { playerId: 'p:1' });
    expect(player.pendingWork?.kind).toBe('fish');
    expect(player.pendingWork?.targetId).toBe('fishing_2');
    expect(player.activity?.emoji).toBe('🎣');
  });

  it('throws cooldown error immediately when the spot is on cooldown', () => {
    const game = makeGardenGame();
    game.worldMap = {
      getZoneAt: () => ({ kind: 'fishing', id: 'fishing_1' }),
      isWaterNear: () => true,
    };
    game.world.fishingSpots = {
      fishing_1: { streak: 0, lastCatchAt: 1000, cooldownUntil: 1000 + 10 * 60_000 },
    };
    const player = game.world.players.get('p:1')!;
    expect(() => fish.handler(game, 5000, { playerId: 'p:1' }))
      .toThrow('Рыба ушла из этого места — здесь недавно много ловили. Вернитесь через 10 мин.');
    expect(player.pendingWork).toBeUndefined();
  });

  it('allowed when standing inside a fishing spot zone', () => {
    const game = makeGardenGame();
    game.worldMap = { getZoneAt: () => ({ kind: 'fishing', id: 'fishing_1' }), isWaterNear: () => true };
    const player = game.world.players.get('p:1')!;
    fish.handler(game, 1000000, { playerId: 'p:1' });
    expect(player.pendingWork?.kind).toBe('fish');
  });

  it('throws "Рыбачить можно только на рыбном месте" away from spots', () => {
    const game = makeGardenGame();
    game.worldMap = { getZoneAt: () => ({ kind: 'water' }), isWaterNear: () => true, isNearZoneKind: () => false };
    expect(() => fish.handler(game, 0, { playerId: 'p:1' }))
      .toThrow('Рыбачить можно только на рыбном месте');
  });
});

describe('plantSeed — plot occupied', () => {
  it('throws "Занято" when another player has pendingWork on the plot', () => {
    const game = makeGardenGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'wheat_seeds', 1);
    // Add another player occupying the plot
    const other = new Player({
      id: 'p:2',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      gold: 0,
    });
    other.pendingWork = {
      kind: 'plant',
      targetId: 'plot:0',
      tool: undefined,
      startedAt: 0,
      until: 99999999,
    };
    game.world.players.set(other.id, other);
    expect(() => plantSeed.handler(game, 1000000, { playerId: 'p:1', plotId: 'plot:0' }))
      .toThrow('Занято');
  });
});

describe('plantSeed — pendingWork guard', () => {
  it('throws "Вы заняты" when player already has pendingWork', () => {
    const game = makeGardenGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'wheat_seeds', 1);
    player.pendingWork = { kind: 'gather', targetId: 'node:0', tool: undefined, startedAt: 0, until: 99999 };
    expect(() => plantSeed.handler(game, 1000000, { playerId: 'p:1', plotId: 'plot:0' }))
      .toThrow('Вы заняты');
  });
});

describe('moveTo — pendingWork guard', () => {
  it('throws "Вы заняты" when player has pendingWork', () => {
    const game = makeGardenGame();
    const player = game.world.players.get('p:1')!;
    player.pendingWork = {
      kind: 'gather',
      targetId: 'node:0',
      tool: undefined,
      startedAt: 0,
      until: 99999,
    };
    expect(() =>
      (playerInputs.moveTo.handler as any)(game, 0, {
        playerId: 'p:1',
        destination: { x: 15, y: 33 },
      }),
    ).toThrow('Вы заняты');
  });
});

// ── Crafting: knownRecipe check ────────────────────────────────────────────────────────────

describe('craft — knownRecipe check', () => {
  function makeCraftGame(knownRecipeId?: string): MiniGame {
    const player = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 2, y: 2 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      gold: 0,
      knownRecipes: knownRecipeId ? [knownRecipeId] : [],
      activity: undefined,
    });
    const players = new Map();
    players.set(player.id, player);
    return {
      world: {
        players,
        items: [],
        objects: [],
        shops: [{ id: 'shop:0', stock: [{ itemType: 'stick', count: 10 }, { itemType: 'stone', count: 10 }] }],
        trades: [],
        plots: [{ id: 'plot:0', x: 14, y: 32 }],
        nodes: [],
        notes: [],
      },
      worldMap: { getZoneAt: () => ({ kind: 'shop' }) },
      allocId: () => 'i:99',
    };
  }

  it('throws "Рецепт неизвестен" when player does not know the recipe', () => {
    const game = makeCraftGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'stick', 1);
    fillCell(player, 1, 'stone', 1);
    expect(() => craft.handler(game, 0, { playerId: 'p:1', recipeId: 'hammer_1' }))
      .toThrow('Рецепт неизвестен');
  });

  it('works when player knows the recipe (in knownRecipes)', () => {
    const game = makeCraftGame('hammer_1');
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'stick', 1);
    fillCell(player, 1, 'stone', 1);
    // Should not throw — player knows the recipe
    expect(() => craft.handler(game, 0, { playerId: 'p:1', recipeId: 'hammer_1' })).not.toThrow();
    // Player should have a capsule in inventory
    expect(player.inventory[0]).not.toBeNull();
    expect((player.inventory[0] as any).capsule?.recipeId).toBe('hammer_1');
  });

  it('continuing a capsule does NOT check knownRecipe — any player can finish', () => {
    const game = makeCraftGame(); // does NOT know hammer_1
    const player = game.world.players.get('p:1')!;
    // Put an existing capsule in cell 0
    player.inventory[0] = {
      itemType: CAPSULE_ITEM_TYPE,
      count: 1,
      capsule: { recipeId: 'hammer_1', progressMs: 400, durationMs: 500, materials: [] },
    };
    // Continuing should work without knownRecipe check
    expect(() => craft.handler(game, 0, { playerId: 'p:1', recipeId: 'hammer_1' })).not.toThrow();
  });
});

// ── experiment input ───────────────────────────────────────────────────────────────────────

describe('experiment', () => {
  function makeExperimentGame(playerPos?: { x: number; y: number }): MiniGame {
    const player = new Player({
      id: 'p:1',
      lastInput: 0,
      position: playerPos ?? { x: 2, y: 2 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      gold: 0,
      knownRecipes: [],
      activity: undefined,
    });
    const players = new Map();
    players.set(player.id, player);
    return {
      world: {
        players,
        items: [],
        objects: [],
        shops: [],
        trades: [],
        plots: [{ id: 'plot:0', x: 14, y: 32 }],
        nodes: [],
        notes: [],
      },
      worldMap: { getZoneAt: () => ({ kind: 'shop' }) },
      allocId: () => 'i:99',
    };
  }

  it('throws "Вы заняты" when player has pending work', () => {
    const game = makeExperimentGame();
    const player = game.world.players.get('p:1')!;
    player.pendingWork = { kind: 'gather', targetId: 'node:0', tool: undefined, startedAt: 0, until: 99999 };
    expect(() => experiment.handler(game, 0, { playerId: 'p:1', items: [{ itemType: 'stone', count: 1 }] }))
      .toThrow('Вы заняты');
  });

  it('throws "Некорректные материалы" for empty items array', () => {
    const game = makeExperimentGame();
    expect(() => experiment.handler(game, 0, { playerId: 'p:1', items: [] }))
      .toThrow('Некорректные материалы');
  });

  it('throws "Некорректные материалы" for count ≤ 0', () => {
    const game = makeExperimentGame();
    expect(() => experiment.handler(game, 0, { playerId: 'p:1', items: [{ itemType: 'stone', count: 0 }] }))
      .toThrow('Некорректные материалы');
  });

  it('throws "Некорректные материалы" for non-integer count', () => {
    const game = makeExperimentGame();
    expect(() => experiment.handler(game, 0, { playerId: 'p:1', items: [{ itemType: 'stone', count: 1.5 }] }))
      .toThrow('Некорректные материалы');
  });

  it('throws "Из этого ничего не выходит" for items that do not match any recipe', () => {
    const game = makeExperimentGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'gem', 1);
    expect(() => experiment.handler(game, 0, { playerId: 'p:1', items: [{ itemType: 'gem', count: 1 }] }))
      .toThrow('Из этого ничего не выходит');
  });

  it('experiment hammer_1 + rope (молоток в левой руке) → апгрейд upgrade_hammer, расходует hammer_1 и rope', () => {
    const game = makeExperimentGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'hammer_1', 1);
    fillCell(player, 1, 'rope', 1);
    player.equipment = { leftHand: 'hammer_1', rightHand: 'hoe_1' };
    experiment.handler(game, 0, {
      playerId: 'p:1',
      items: [{ itemType: 'hammer_1', count: 1 }, { itemType: 'rope', count: 1 }],
    });
    expect(player.pendingCraft?.recipeId).toBe('upgrade_hammer');
    expect(player.inventory.find((c) => c?.itemType === 'hammer_1')).toBeUndefined();
    expect(player.inventory.find((c) => c?.itemType === 'rope')).toBeUndefined();
    expect(player.inventory.some((c) => c?.capsule?.recipeId === 'upgrade_hammer')).toBe(true);
    expect(player.knownRecipes).toContain('upgrade_hammer');
  });

  it('throws "Не хватает материалов" when player does not have enough items', () => {
    const game = makeExperimentGame();
    const player = game.world.players.get('p:1')!;
    // Player has 1 stick but recipe needs 1 stone + 1 stick
    fillCell(player, 0, 'stick', 1);
    expect(() => experiment.handler(game, 0, { playerId: 'p:1', items: [{ itemType: 'stone', count: 1 }, { itemType: 'stick', count: 1 }] }))
      .toThrow('Не хватает материалов');
  });

  it('correct recipe ALWAYS succeeds (no random chance): capsule created, items consumed, recipe known, activity', () => {
    const game = makeExperimentGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'stone', 1);
    fillCell(player, 1, 'stick', 1);
    const origRandom = Math.random;
    Math.random = () => 0.999;
    const now = 1_000_000;
    try {
      const result = experiment.handler(game, now, { playerId: 'p:1', items: [{ itemType: 'stone', count: 1 }, { itemType: 'stick', count: 1 }] });
      expect(result).toBeNull();
      // Inputs consumed
      expect(hasItemInGrid(player, 'stone', 1)).toBe(false);
      expect(hasItemInGrid(player, 'stick', 1)).toBe(false);
      // No output item yet — a capsule is placed instead
      expect(hasItemInGrid(player, 'hammer_1', 1)).toBe(false);
      expect(player.knownRecipes).toContain('hammer_1');
      // Activity: hammer emoji, "Крафтит"
      expect(player.activity?.emoji).toBe('🛠️');
      expect(player.activity?.description).toContain('Крафтит');
      expect(player.activity?.until).toBe(now + 10_000);
      // Capsule in inventory
      const capCellIdx = player.inventory.findIndex((c) => c?.itemType === CAPSULE_ITEM_TYPE && c?.capsule);
      expect(capCellIdx).toBeGreaterThanOrEqual(0);
      const capCell = player.inventory[capCellIdx] as any;
      expect(capCell.capsule.recipeId).toBe('hammer_1');
      expect(capCell.capsule.durationMs).toBe(10_000);
      expect(capCell.capsule.progressMs).toBe(0);
      // pendingCraft
      expect(player.pendingCraft).toEqual({ recipeId: 'hammer_1', cellIndex: capCellIdx, startedAt: now });
      // Tick after full duration → output produced
      const tickAfter = now + 10_001;
      player.tick(game as any, tickAfter);
      expect(hasItemInGrid(player, 'hammer_1', 1)).toBe(true);
      expect(player.pendingCraft).toBeUndefined();
    } finally { Math.random = origRandom; }
  });

  it('recipe with knife requirement: no knife in hand → hint in activity, nothing consumed, no roll', () => {
    const game = makeExperimentGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'stick', 1);
    const now = 5000;
    const result = experiment.handler(game, now, { playerId: 'p:1', items: [{ itemType: 'stick', count: 1 }] });
    expect(result).toBeNull();
    expect(hasItemInGrid(player, 'stick', 1)).toBe(true);
    expect(hasItemInGrid(player, 'sharpened_stick', 1)).toBe(false);
    expect(player.knownRecipes ?? []).toHaveLength(0);
    expect(player.activity?.description).toContain('нож');
    expect(player.activity?.emoji).toBe('💡');
    expect(player.activity?.until).toBe(now + 6000);
  });

  it('recipe with knife requirement: knife equipped → capsule created, not instant output', () => {
    const game = makeExperimentGame();
    const player = game.world.players.get('p:1')!;
    player.equipment = { ...player.equipment, leftHand: 'stone_knife_1' };
    fillCell(player, 0, 'stick', 1);
    const now = 7000;
    experiment.handler(game, now, { playerId: 'p:1', items: [{ itemType: 'stick', count: 1 }] });
    expect(hasItemInGrid(player, 'stick', 1)).toBe(false);
    // No sharpened_stick yet — a capsule is placed
    expect(hasItemInGrid(player, 'sharpened_stick', 1)).toBe(false);
    // Capsule for sharpened_stick:full
    const capCellIdx = player.inventory.findIndex((c) => c?.itemType === CAPSULE_ITEM_TYPE && c?.capsule);
    expect(capCellIdx).toBeGreaterThanOrEqual(0);
    const capCell = player.inventory[capCellIdx] as any;
    expect(capCell.capsule.recipeId).toBe('sharpened_stick:full');
    expect(player.knownRecipes).toContain('sharpened_stick:full');
    expect(player.activity?.emoji).toBe('🛠️');
    expect(player.activity?.description).toContain('Крафтит');
    // Tick after its duration → sharpened_stick appears
    player.tick(game as any, now + 10_001);
    expect(hasItemInGrid(player, 'sharpened_stick', 1)).toBe(true);
    expect(player.pendingCraft).toBeUndefined();
  });

  it('returns "Нет места в инвентаре" and does not consume items when inventory is full', () => {
    const game = makeExperimentGame();
    const player = game.world.players.get('p:1')!;
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      fillCell(player, i, 'bread', 10);
    }
    fillCell(player, 0, 'stone', 2);
    fillCell(player, 1, 'stick', 2);
    expect(() => experiment.handler(game, 0, { playerId: 'p:1', items: [{ itemType: 'stone', count: 1 }, { itemType: 'stick', count: 1 }] }))
      .toThrow('Нет места в инвентаре');
    expect(hasItemInGrid(player, 'stone', 2)).toBe(true);
    expect(hasItemInGrid(player, 'stick', 2)).toBe(true);
  });

  it('overshoot: stick×1 + stone×3 → hammer_1, лишние 2 камня остаются, рецепт открыт с объяснением', () => {
    const game = makeExperimentGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'stick', 1);
    fillCell(player, 1, 'stone', 3);
    const now = 1_000_000;
    const result = experiment.handler(game, now, {
      playerId: 'p:1',
      items: [{ itemType: 'stick', count: 1 }, { itemType: 'stone', count: 3 }],
    });
    expect(result).toBeNull();
    expect(player.pendingCraft?.recipeId).toBe('hammer_1');
    expect(player.knownRecipes).toContain('hammer_1');
    expect(hasItemInGrid(player, 'stick', 1)).toBe(false);
    expect(hasItemInGrid(player, 'stone', 2)).toBe(true); // 2 камня вернулись
    expect(player.activity?.emoji).toBe('🛠️');
    expect(player.activity?.description).toContain('Крафтит');
    expect(player.activity?.description).toContain('вы открыли его рецепт');
    expect(player.activity?.description).toContain('палка 1 + камень 1');
  });
});

describe('craft — interruption and continuation for every recipe class', () => {
  function interruptAt(player: Player, now: number): void {
    bakeCraftProgress(player, now, player.hungerSpeedMult());
    expect(player.pendingCraft).toBeUndefined();
  }

  for (const pie of [
    { id: 'fish_pie', ingredient: 'fish' as const },
    { id: 'apple_pie', ingredient: 'apple' as const },
  ]) {
    it(`${pie.id}: interrupted at campfire keeps progress and finishes after resume`, () => {
      const game = makeGame(null, { x: 45.5, y: 11.5 });
      const player = game.world.players.get('p:1')!;
      player.knownRecipes = [pie.id];
      fillCell(player, 0, 'water', 1);
      fillCell(player, 1, 'flour', 1);
      fillCell(player, 2, pie.ingredient, 1);
      const T0 = 100_000;
      craft.handler(game, T0, { playerId: 'p:1', recipeId: pie.id });
      const idx = player.inventory.findIndex((c) => c?.itemType === CAPSULE_ITEM_TYPE);
      expect(idx).toBeGreaterThanOrEqual(0);
      const capsule = (player.inventory[idx] as any).capsule;
      expect(capsule.durationMs).toBe(45_000);
      expect(player.pendingCraft?.recipeId).toBe(pie.id);

      interruptAt(player, T0 + 20_000);
      expect((player.inventory[idx] as any).capsule.progressMs).toBe(20_000);

      // Resume at the campfire: keeps baked progress, timer counts the remaining 25 s.
      craft.handler(game, T0 + 30_000, { playerId: 'p:1', recipeId: pie.id });
      expect(player.pendingCraft?.recipeId).toBe(pie.id);
      expect((player.inventory[idx] as any).capsule.progressMs).toBe(20_000);
      player.tick(game as any, T0 + 30_000 + 24_999);
      expect(hasItemInGrid(player, pie.id, 1)).toBe(false);
      player.tick(game as any, T0 + 30_000 + 25_001);
      expect(hasItemInGrid(player, pie.id, 1)).toBe(true);
      expect(player.pendingCraft).toBeUndefined();
    });

    it(`${pie.id}: resuming outside the campfire is rejected without losing the capsule`, () => {
      const game = makeGame(null, { x: 45.5, y: 11.5 });
      const player = game.world.players.get('p:1')!;
      player.knownRecipes = [pie.id];
      fillCell(player, 0, 'water', 1);
      fillCell(player, 1, 'flour', 1);
      fillCell(player, 2, pie.ingredient, 1);
      const T0 = 100_000;
      craft.handler(game, T0, { playerId: 'p:1', recipeId: pie.id });
      const idx = player.inventory.findIndex((c) => c?.itemType === CAPSULE_ITEM_TYPE);
      interruptAt(player, T0 + 20_000);
      player.position = { x: 3, y: 39 };
      expect(() => craft.handler(game, T0 + 20_000, { playerId: 'p:1', recipeId: pie.id }))
        .toThrow(CAMPFIRE_STATION_ERROR);
      expect(player.pendingCraft).toBeUndefined();
      expect((player.inventory[idx] as any).capsule.progressMs).toBe(20_000);
      expect(hasItemInGrid(player, pie.id, 1)).toBe(false);
    });
  }

  it('flour: interrupted capsule keeps progress; requires hammer in hand to continue', () => {
    const game = makeGame('garden', { x: 2, y: 2 });
    const player = game.world.players.get('p:1')!;
    player.knownRecipes = ['flour'];
    player.equipment = { ...player.equipment, rightHand: 'hammer_1' };
    fillCell(player, 0, 'wheat_seeds', 3);
    const T0 = 100_000;
    craft.handler(game, T0, { playerId: 'p:1', recipeId: 'flour' });
    const idx = player.inventory.findIndex((c) => c?.itemType === CAPSULE_ITEM_TYPE);
    interruptAt(player, T0 + 4000);
    expect((player.inventory[idx] as any).capsule.progressMs).toBe(4000);

    player.equipment = { ...player.equipment, rightHand: undefined };
    expect(() => craft.handler(game, T0 + 5000, { playerId: 'p:1', recipeId: 'flour' }))
      .toThrow('Нужен инструмент в руке (Каменный молоток или Крепкий каменный молоток)');
    expect(player.pendingCraft).toBeUndefined();

    player.equipment = { ...player.equipment, rightHand: 'hammer_1' };
    craft.handler(game, T0 + 5000, { playerId: 'p:1', recipeId: 'flour' });
    player.tick(game as any, T0 + 5000 + 5999);
    expect(hasItemInGrid(player, 'flour', 1)).toBe(false);
    player.tick(game as any, T0 + 5000 + 6001);
    expect(hasItemInGrid(player, 'flour', 1)).toBe(true);
  });

  it('upgrade recipe: interrupted capsule keeps progress and base item; hammer still required', () => {
    const game = makeGame('garden', { x: 2, y: 2 });
    const player = game.world.players.get('p:1')!;
    player.knownRecipes = ['upgrade_stone_knife'];
    player.equipment = { ...player.equipment, rightHand: 'hammer_1' };
    fillCell(player, 0, 'stone_knife_1', 1);
    fillCell(player, 1, 'rope', 1);
    const T0 = 100_000;
    craft.handler(game, T0, { playerId: 'p:1', recipeId: 'upgrade_stone_knife' });
    const idx = player.inventory.findIndex((c) => c?.itemType === CAPSULE_ITEM_TYPE);
    expect((player.inventory[idx] as any).capsule.durationMs).toBe(7500);
    interruptAt(player, T0 + 2000);

    player.equipment = { ...player.equipment, rightHand: undefined };
    expect(() => craft.handler(game, T0 + 3000, { playerId: 'p:1', recipeId: 'upgrade_stone_knife' }))
      .toThrow('Нужен молоток в руке');

    player.equipment = { ...player.equipment, rightHand: 'hammer_1' };
    craft.handler(game, T0 + 3000, { playerId: 'p:1', recipeId: 'upgrade_stone_knife' });
    player.tick(game as any, T0 + 3000 + 5499);
    expect(hasItemInGrid(player, 'stone_knife_2', 1)).toBe(false);
    player.tick(game as any, T0 + 3000 + 5501);
    expect(hasItemInGrid(player, 'stone_knife_2', 1)).toBe(true);
    expect(hasItemInGrid(player, 'stone_knife_1', 1)).toBe(false);
  });

  it('knife recipe: interrupted capsule keeps progress; knife must be in hand to continue', () => {
    const game = makeGame('garden', { x: 2, y: 2 });
    const player = game.world.players.get('p:1')!;
    player.knownRecipes = ['sharpened_stick:full'];
    player.equipment = { ...player.equipment, rightHand: 'stone_knife_1' };
    fillCell(player, 0, 'stick', 1);
    const T0 = 100_000;
    craft.handler(game, T0, { playerId: 'p:1', recipeId: 'sharpened_stick:full' });
    const idx = player.inventory.findIndex((c) => c?.itemType === CAPSULE_ITEM_TYPE);
    interruptAt(player, T0 + 3000);

    player.equipment = { ...player.equipment, rightHand: undefined };
    expect(() => craft.handler(game, T0 + 4000, { playerId: 'p:1', recipeId: 'sharpened_stick:full' }))
      .toThrow('Нужен нож в руке');

    player.equipment = { ...player.equipment, rightHand: 'stone_knife_1' };
    craft.handler(game, T0 + 4000, { playerId: 'p:1', recipeId: 'sharpened_stick:full' });
    player.tick(game as any, T0 + 4000 + 6999);
    expect(hasItemInGrid(player, 'sharpened_stick', 1)).toBe(false);
    player.tick(game as any, T0 + 4000 + 7001);
    expect(hasItemInGrid(player, 'sharpened_stick', 1)).toBe(true);
    expect((player.inventory[idx] as any).capsule).toBeUndefined();
  });

  it('plain no-tool recipe (hammer_1): interrupted capsule continues and finishes', () => {
    const game = makeGame('garden', { x: 2, y: 2 });
    const player = game.world.players.get('p:1')!;
    player.knownRecipes = ['hammer_1'];
    fillCell(player, 0, 'stone', 1);
    fillCell(player, 1, 'stick', 1);
    const T0 = 100_000;
    craft.handler(game, T0, { playerId: 'p:1', recipeId: 'hammer_1' });
    interruptAt(player, T0 + 4000);
    craft.handler(game, T0 + 5000, { playerId: 'p:1', recipeId: 'hammer_1' });
    player.tick(game as any, T0 + 5000 + 5999);
    expect(hasItemInGrid(player, 'hammer_1', 1)).toBe(false);
    player.tick(game as any, T0 + 5000 + 6001);
    expect(hasItemInGrid(player, 'hammer_1', 1)).toBe(true);
  });
});

describe('experiment — campfire station and existing capsule', () => {
  function fillFishPie(player: Player, start = 0): void {
    fillCell(player, start, 'water', 1);
    fillCell(player, start + 1, 'flour', 1);
    fillCell(player, start + 2, 'fish', 1);
  }

  it('fish_pie outside campfire → understandable hint for AI, nothing consumed, no capsule', () => {
    const game = makeGame('garden', { x: 2, y: 2 });
    const player = game.world.players.get('p:1')!;
    fillFishPie(player);
    const now = 100_000;
    const result = experiment.handler(game, now, {
      playerId: 'p:1',
      items: [{ itemType: 'water', count: 1 }, { itemType: 'flour', count: 1 }, { itemType: 'fish', count: 1 }],
    });
    expect(result).toBeNull();
    expect(hasItemInGrid(player, 'water', 1)).toBe(true);
    expect(hasItemInGrid(player, 'flour', 1)).toBe(true);
    expect(hasItemInGrid(player, 'fish', 1)).toBe(true);
    expect(hasItemInGrid(player, 'fish_pie', 1)).toBe(false);
    expect(player.inventory.some((c) => c?.itemType === CAPSULE_ITEM_TYPE)).toBe(false);
    expect(player.pendingCraft).toBeUndefined();
    expect(player.knownRecipes).toHaveLength(0);
    expect(player.activity?.emoji).toBe('💡');
    expect(player.activity?.description).toBe(CAMPFIRE_STATION_ERROR);
    expect(player.activity?.until).toBe(now + 6000);
    expect(player.activity?.description).toContain('на костре (45,11)');
  });

  it('apple_pie outside campfire is also rejected (station applies to every campfire recipe)', () => {
    const game = makeGame('garden', { x: 2, y: 2 });
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'water', 1);
    fillCell(player, 1, 'flour', 1);
    fillCell(player, 2, 'apple', 1);
    experiment.handler(game, 1000, {
      playerId: 'p:1',
      items: [{ itemType: 'water', count: 1 }, { itemType: 'flour', count: 1 }, { itemType: 'apple', count: 1 }],
    });
    expect(hasItemInGrid(player, 'apple', 1)).toBe(true);
    expect(player.inventory.some((c) => c?.itemType === CAPSULE_ITEM_TYPE)).toBe(false);
    expect(player.activity?.description).toBe(CAMPFIRE_STATION_ERROR);
  });

  it('apple_pie at campfire starts capsule normally', () => {
    const game = makeGame(null, { x: 45.5, y: 11.5 });
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'water', 1);
    fillCell(player, 1, 'flour', 1);
    fillCell(player, 2, 'apple', 1);
    experiment.handler(game, 1000, {
      playerId: 'p:1',
      items: [{ itemType: 'water', count: 1 }, { itemType: 'flour', count: 1 }, { itemType: 'apple', count: 1 }],
    });
    const cap = player.inventory.find((c) => c?.itemType === CAPSULE_ITEM_TYPE) as any;
    expect(cap?.capsule?.recipeId).toBe('apple_pie');
    expect(player.pendingCraft?.recipeId).toBe('apple_pie');
    expect(hasItemInGrid(player, 'apple', 1)).toBe(false);
  });

  it('experiment will not start a second capsule while one already exists (hint to continue craft)', () => {
    const game = makeGame(null, { x: 45.5, y: 11.5 });
    const player = game.world.players.get('p:1')!;
    fillFishPie(player);
    const items = [{ itemType: 'water', count: 1 }, { itemType: 'flour', count: 1 }, { itemType: 'fish', count: 1 }];
    experiment.handler(game, 1000, { playerId: 'p:1', items });
    // Simulate interruption: baked progress, pendingCraft cleared; capsule remains.
    bakeCraftProgress(player, 5000, player.hungerSpeedMult());
    expect(player.pendingCraft).toBeUndefined();
    fillFishPie(player, 3);
    const result = experiment.handler(game, 6000, { playerId: 'p:1', items });
    expect(result).toBeNull();
    expect(player.pendingCraft).toBeUndefined();
    expect(player.inventory.filter((c) => c?.itemType === CAPSULE_ITEM_TYPE)).toHaveLength(1);
    expect(hasItemInGrid(player, 'fish', 1)).toBe(true); // second set not consumed
    expect(player.activity?.emoji).toBe('💡');
    expect(player.activity?.description).toContain('Уже есть заготовка');
  });
});

describe('craft — upgrade has priority over full craft', () => {
  it('requesting full stone_knife_2 with stone_knife_1 in inventory → runs the upgrade (base knife consumed, no duplicate)', () => {
    const game = makeGame('garden');
    const player = game.world.players.get('p:1')!;
    player.equipment = { ...player.equipment, rightHand: 'hammer_1' };
    player.knownRecipes = ['upgrade_stone_knife'];
    fillCell(player, 0, 'stone_knife_1', 1);
    fillCell(player, 1, 'rope', 1);
    fillCell(player, 2, 'stone', 5);
    craft.handler(game, 1000, { playerId: 'p:1', recipeId: 'stone_knife_2' });
    // upgrade consumed: base knife + rope; stones untouched
    expect(hasItemInGrid(player, 'stone_knife_1', 1)).toBe(false);
    expect(hasItemInGrid(player, 'rope', 1)).toBe(false);
    expect(hasItemInGrid(player, 'stone', 5)).toBe(true);
    const capsuleCell = player.inventory.find((c) => c?.itemType === 'under_crafting') as any;
    expect(capsuleCell?.capsule?.recipeId).toBe('upgrade_stone_knife');
    expect(player.pendingCraft?.recipeId).toBe('upgrade_stone_knife');
  });

  it('without the base item the same request uses the full recipe (2 stone + 1 rope)', () => {
    const game = makeGame('garden');
    const player = game.world.players.get('p:1')!;
    player.equipment = { ...player.equipment, rightHand: 'hammer_1' };
    player.knownRecipes = ['stone_knife_2'];
    fillCell(player, 0, 'stone', 2);
    fillCell(player, 1, 'rope', 1);
    craft.handler(game, 1000, { playerId: 'p:1', recipeId: 'stone_knife_2' });
    expect(hasItemInGrid(player, 'stone', 2)).toBe(false);
    expect(hasItemInGrid(player, 'rope', 1)).toBe(false);
    const capsuleCell = player.inventory.find((c) => c?.itemType === 'under_crafting') as any;
    expect(capsuleCell?.capsule?.recipeId).toBe('stone_knife_2');
    expect(player.pendingCraft?.recipeId).toBe('stone_knife_2');
  });

  it('upgrade-first works for every g2 tool (hammer_2 with hammer_1 owned → upgrade_hammer, consumes rope+hammer_1)', () => {
    const game = makeGame('garden');
    const player = game.world.players.get('p:1')!;
    player.equipment = { ...player.equipment, rightHand: 'hammer_1' };
    player.knownRecipes = ['upgrade_hammer'];
    fillCell(player, 0, 'hammer_1', 1);
    fillCell(player, 1, 'rope', 1);
    fillCell(player, 2, 'stone', 3);
    craft.handler(game, 1000, { playerId: 'p:1', recipeId: 'hammer_2' });
    expect(hasItemInGrid(player, 'hammer_1', 1)).toBe(false);
    expect(hasItemInGrid(player, 'rope', 1)).toBe(false);
    expect(hasItemInGrid(player, 'stone', 3)).toBe(true);
    expect(player.pendingCraft?.recipeId).toBe('upgrade_hammer');
  });

  it('continues an existing upgrade capsule when the full recipe id is requested again', () => {
    const game = makeGame('garden');
    const player = game.world.players.get('p:1')!;
    player.equipment = { ...player.equipment, rightHand: 'hammer_1' };
    player.knownRecipes = ['upgrade_stone_knife'];
    fillCell(player, 0, 'stone_knife_1', 1);
    fillCell(player, 1, 'rope', 1);
    fillCell(player, 2, 'stone', 5);
    craft.handler(game, 1000, { playerId: 'p:1', recipeId: 'stone_knife_2' });
    // simulate that the craft was interrupted (progress baked, pendingCraft cleared)
    player.pendingCraft = undefined;
    craft.handler(game, 5000, { playerId: 'p:1', recipeId: 'stone_knife_2' });
    expect((player as any).pendingCraft?.recipeId).toBe('upgrade_stone_knife');
    expect(hasItemInGrid(player, 'stone', 5)).toBe(true);
    expect(player.inventory.filter((c) => c?.itemType === 'under_crafting').length).toBe(1);
  });
});

// ── Note board inputs ────────────────────────────────────────────────────────────

function makeBoardGame(playerPos: { x: number; y: number } = { x: 2, y: 2 }): MiniGame {
  const player = new Player({
    id: 'p:1',
    lastInput: 0,
    position: playerPos,
    facing: { dx: 1, dy: 0 },
    speed: 0,
    gold: 0,
  });
  const players = new Map();
  players.set(player.id, player);
  return {
    world: {
      players,
      items: [] as Array<{ id: string; type: string; position: { x: number; y: number }; count?: number; capsule?: any }>,
      objects: [],
      shops: [{ id: 'shop:0', stock: [] }],
      trades: [],
      plots: [],
      nodes: [],
      notes: [] as Array<{ id: string; authorId: string; authorName: string; text: string; createdAt: number }>,
    },
    worldMap: { getZoneAt: () => undefined },
    allocId: () => 'i:99',
    playerDescriptions: new Map([['p:1', { name: 'TestPlayer' }]]),
  };
}

describe('postNote', () => {
  it('adds a note when player is at the board (12.5, 12.5)', () => {
    const game = makeBoardGame({ x: 12.5, y: 13.5 });
    const player = game.world.players.get('p:1')!;
    const now = 1000000;
    postNote.handler(game, now, { playerId: 'p:1', text: 'Hello board' });
    expect(game.world.notes).toHaveLength(1);
    const note = game.world.notes![0];
    expect(note.authorId).toBe('p:1');
    expect(note.authorName).toBe('TestPlayer');
    expect(note.text).toBe('Hello board');
    expect(note.createdAt).toBe(now);
    expect(note.id).toMatch(/^note:/);
    // activity not touched
    expect(player.activity).toBeUndefined();
    expect(player.pendingWork).toBeUndefined();
  });

  it('trims leading/trailing whitespace from text', () => {
    const game = makeBoardGame({ x: 12.5, y: 13.5 });
    const now = 1000000;
    postNote.handler(game, now, { playerId: 'p:1', text: '  trimmed  ' });
    expect(game.world.notes![0].text).toBe('trimmed');
  });

  it('throws when player is too far from board', () => {
    const game = makeBoardGame({ x: 0, y: 0 });
    expect(() => postNote.handler(game, 0, { playerId: 'p:1', text: 'far' }))
      .toThrow('Слишком далеко — доска не здесь');
    expect(game.world.notes).toHaveLength(0);
  });

  it('throws "Пустая записка" for empty text', () => {
    const game = makeBoardGame({ x: 12.5, y: 13.5 });
    expect(() => postNote.handler(game, 0, { playerId: 'p:1', text: '' }))
      .toThrow('Пустая записка');
  });

  it('throws "Пустая записка" for whitespace-only text', () => {
    const game = makeBoardGame({ x: 12.5, y: 13.5 });
    expect(() => postNote.handler(game, 0, { playerId: 'p:1', text: '   ' }))
      .toThrow('Пустая записка');
  });

  it('throws error for >50 words (51)', () => {
    const game = makeBoardGame({ x: 12.5, y: 13.5 });
    const text = Array(51).fill('word').join(' ');
    expect(() => postNote.handler(game, 0, { playerId: 'p:1', text }))
      .toThrow();
  });

  it('throws "Доска заполнена — негде повесить" when 12 active notes', () => {
    const game = makeBoardGame({ x: 12.5, y: 13.5 });
    const now = 1000000;
    // Fill with 12 active notes
    for (let i = 0; i < 12; i++) {
      game.world.notes!.push({
        id: `note:${now + i}:abc`,
        authorId: 'p:1',
        authorName: 'TestPlayer',
        text: `note ${i}`,
        createdAt: now,
      });
    }
    expect(() => postNote.handler(game, now + 1, { playerId: 'p:1', text: 'overflow' }))
      .toThrow('Доска заполнена — негде повесить');
    expect(game.world.notes).toHaveLength(12);
  });

  it('expired notes (createdAt = now - TTL - 1) drop out, allowing a new post', () => {
    const game = makeBoardGame({ x: 12.5, y: 13.5 });
    const TTL = 86400000;
    const now = 1000000;
    // Add 12 notes, all expired (createdAt = now - TTL - 1)
    for (let i = 0; i < 12; i++) {
      game.world.notes!.push({
        id: `note:${now - TTL - 1 + i}:abc`,
        authorId: 'p:1',
        authorName: 'TestPlayer',
        text: `expired ${i}`,
        createdAt: now - TTL - 1,
      });
    }
    // New post at `now + 1` — all old notes are expired, so new note succeeds
    postNote.handler(game, now + 1, { playerId: 'p:1', text: 'fresh' });
    expect(game.world.notes).toHaveLength(1);
    expect(game.world.notes![0].text).toBe('fresh');
    expect(game.world.notes![0].createdAt).toBe(now + 1);
  });

  it('logs note_posted event when game.logEvent exists (t, actor, kind, payload)', () => {
    const game = makeBoardGame({ x: 12.5, y: 13.5 }) as any;
    const logEvents: Array<{ t: number; actor: string; kind: string; payload: any }> = [];
    game.logEvent = (t: number, actor: string, kind: string, payload: any) => logEvents.push({ t, actor, kind, payload });
    const now = 1000000;
    postNote.handler(game, now, { playerId: 'p:1', text: 'log test' });
    expect(logEvents).toHaveLength(1);
    expect(logEvents[0].t).toBe(now);
    expect(logEvents[0].actor).toBe('p:1');
    expect(logEvents[0].kind).toBe('note_posted');
    expect(logEvents[0].payload.noteId).toMatch(/^note:/);
  });
});

describe('creatorNote', () => {
  it('posts a note authored by «Создатель» regardless of player position', () => {
    const game = makeBoardGame({ x: 0, y: 0 });
    const now = 1000000;
    creatorNote.handler(game, now, { text: 'СЛЫШЬТЕ, ДЕТИ МОИ' });
    expect(game.world.notes).toHaveLength(1);
    const note = game.world.notes![0];
    expect(note.authorId).toBe('creator');
    expect(note.authorName).toBe('Создатель');
    expect(note.text).toBe('СЛЫШЬТЕ, ДЕТИ МОИ');
    expect(note.createdAt).toBe(now);
  });

  it('validates text like postNote and logs note_posted', () => {
    const game = makeBoardGame({ x: 0, y: 0 }) as any;
    const logEvents: any[] = [];
    game.logEvent = (t: number, actor: string, kind: string) => logEvents.push({ actor, kind });
    expect(() => creatorNote.handler(game, 0, { text: '' })).toThrow('Пустая записка');
    expect(() => creatorNote.handler(game, 0, { text: Array(51).fill('w').join(' ') })).toThrow();
    creatorNote.handler(game, 1, { text: '  ok  ' });
    expect(game.world.notes![0].text).toBe('ok');
    expect(logEvents).toEqual([{ actor: 'creator', kind: 'note_posted' }]);
  });
});

describe('removeNote', () => {
  it('removes a note when player is at the board', () => {
    const game = makeBoardGame({ x: 12.5, y: 13.5 });
    const now = 1000000;
    game.world.notes!.push({
      id: 'note:100:abc',
      authorId: 'p:1',
      authorName: 'TestPlayer',
      text: 'to remove',
      createdAt: now - 1000, // свежая: TTL записки — 10 минут (с 26.12.2026)
    });
    removeNote.handler(game, now, { playerId: 'p:1', noteId: 'note:100:abc' });
    expect(game.world.notes).toHaveLength(0);
  });

  it('throws when removing a non-existent note (no silent success, no event)', () => {
    const game = makeBoardGame({ x: 12.5, y: 13.5 }) as any;
    const logEvents: any[] = [];
    game.logEvent = (t: number, actor: string, kind: string, payload: any) => logEvents.push({ kind });
    expect(() => removeNote.handler(game, 0, { playerId: 'p:1', noteId: 'note:999:xyz' }))
      .toThrow('Записка не найдена или уже истекла');
    expect(game.world.notes).toHaveLength(0);
    expect(logEvents).toHaveLength(0);
  });

  it('throws when player is too far from board', () => {
    const game = makeBoardGame({ x: 0, y: 0 });
    expect(() => removeNote.handler(game, 0, { playerId: 'p:1', noteId: 'note:100:abc' }))
      .toThrow('Слишком далеко — доска не здесь');
  });

  it('removes only the specified note when multiple exist', () => {
    const game = makeBoardGame({ x: 12.5, y: 13.5 });
    game.world.notes!.push(
      { id: 'note:100:abc', authorId: 'p:1', authorName: 'TestPlayer', text: 'keep', createdAt: 100 },
      { id: 'note:200:def', authorId: 'p:1', authorName: 'TestPlayer', text: 'remove', createdAt: 200 },
      { id: 'note:300:ghi', authorId: 'p:1', authorName: 'TestPlayer', text: 'keep2', createdAt: 300 },
    );
    removeNote.handler(game, 0, { playerId: 'p:1', noteId: 'note:200:def' });
    expect(game.world.notes).toHaveLength(2);
    expect(game.world.notes![0].text).toBe('keep');
    expect(game.world.notes![1].text).toBe('keep2');
  });

  it('logs note_removed event when game.logEvent exists (t, actor, kind, payload)', () => {
    const game = makeBoardGame({ x: 12.5, y: 13.5 }) as any;
    const logEvents: Array<{ t: number; actor: string; kind: string; payload: any }> = [];
    game.logEvent = (t: number, actor: string, kind: string, payload: any) => logEvents.push({ t, actor, kind, payload });
    game.world.notes!.push({
      id: 'note:100:abc',
      authorId: 'p:1',
      authorName: 'TestPlayer',
      text: 'log remove',
      createdAt: 100,
    });
    removeNote.handler(game, 0, { playerId: 'p:1', noteId: 'note:100:abc' });
    expect(logEvents).toHaveLength(1);
    expect(logEvents[0].actor).toBe('p:1');
    expect(logEvents[0].kind).toBe('note_removed');
    expect(logEvents[0].payload.noteId).toBe('note:100:abc');
  });
});

// ── Личный огород дома и кража урожая ─────────────────────────────────────────

function makePrivateGardenGame(playerPos: { x: number; y: number } = { x: 14.5, y: 32.5 }): MiniGame {
  const game = makeGardenGame(playerPos);
  game.world.plots = [
    { id: 'garden_p1_1', x: 14, y: 32, ownerId: 'p:0', landId: 'p1' },
  ] as any;
  game.playerDescriptions = new Map([['p:0', { name: 'Боб' }]]);
  return game;
}

describe('private garden — доступ владельца', () => {
  it('владелец может сажать, поливать и собирать на своей грядке', () => {
    const game = makePrivateGardenGame();
    const plot = game.world.plots![0];
    plot.ownerId = 'p:1';
    const player = game.world.players.get('p:1')!;
    const now = 1_000_000;
    fillCell(player, 0, 'wheat_seeds', 1);
    plantSeed.handler(game, now, { playerId: 'p:1', plotId: plot.id });
    expect((player as any).pendingWork?.kind).toBe('plant');
    (player as any).pendingWork = undefined;
    fillCell(player, 0, 'water', 1);
    plot.plantedAt = now - 1000;
    waterPlot.handler(game, now, { playerId: 'p:1', plotId: plot.id });
    expect((player as any).pendingWork?.kind).toBe('water');
    (player as any).pendingWork = undefined;
    plot.readyAt = now - 1000;
    harvestPlot.handler(game, now, { playerId: 'p:1', plotId: plot.id });
    expect((player as any).pendingWork?.kind).toBe('harvest');
  });

  it('чужой не может сажать, поливать или собирать — предлагается кража', () => {
    const game = makePrivateGardenGame();
    const player = game.world.players.get('p:1')!;
    const now = 1_000_000;
    fillCell(player, 0, 'wheat_seeds', 1);
    expect(() => plantSeed.handler(game, now, { playerId: 'p:1', plotId: 'garden_p1_1' }))
      .toThrow('Чужая грядка');
    fillCell(player, 0, 'water', 1);
    expect(() => waterPlot.handler(game, now, { playerId: 'p:1', plotId: 'garden_p1_1' }))
      .toThrow('Чужая грядка');
    game.world.plots![0].readyAt = now - 1000;
    expect(() => harvestPlot.handler(game, now, { playerId: 'p:1', plotId: 'garden_p1_1' }))
      .toThrow('Чужой урожай');
  });
});

describe('stealCrop — кража урожая с чужой грядки', () => {
  it('на спелой чужой грядке ставит pendingWork steal, activity «Крадёт урожай у Боб»', () => {
    const game = makePrivateGardenGame();
    const player = game.world.players.get('p:1')!;
    const now = 1_000_000;
    game.world.plots![0].readyAt = now - 1000;
    stealCrop.handler(game, now, { playerId: 'p:1', plotId: 'garden_p1_1' });
    expect(player.pendingWork).toMatchObject({
      kind: 'steal',
      targetId: 'garden_p1_1',
      startedAt: now,
      until: now + 5000,
    });
    expect(player.activity?.description).toBe('Крадёт урожай у Боб');
    expect(player.activity?.emoji).toBe('🥷');
  });

  it('нельзя красть неспелый урожай, свою грядку или общую грядку', () => {
    const game = makePrivateGardenGame();
    const player = game.world.players.get('p:1')!;
    const now = 1_000_000;
    game.world.plots![0].plantedAt = now - 1000;
    expect(() => stealCrop.handler(game, now, { playerId: 'p:1', plotId: 'garden_p1_1' }))
      .toThrow('Урожай ещё не готов');
    game.world.plots![0].readyAt = now - 1000;
    game.world.plots![0].ownerId = 'p:1';
    expect(() => stealCrop.handler(game, now, { playerId: 'p:1', plotId: 'garden_p1_1' }))
      .toThrow('Это твоя грядка');
    game.world.plots![0].ownerId = undefined;
    expect(() => stealCrop.handler(game, now, { playerId: 'p:1', plotId: 'garden_p1_1' }))
      .toThrow('Это общая грядка');
  });
});

// ── Яблони: сбор и кража ──────────────────────────────────────────────────────

function makeAppleGame(playerPos: { x: number; y: number } = { x: 20.5, y: 30.2 }): MiniGame {
  const game = makeGardenGame(playerPos);
  game.world.appleTrees = [
    { id: 'apple_tree_public', x: 20, y: 29, apples: 3 },
    { id: 'apple_tree_p1', x: 44, y: 43, apples: 2, ownerId: 'p:0', landId: 'p1' },
  ];
  game.playerDescriptions = new Map([['p:0', { name: 'Боб' }]]);
  return game;
}

describe('pickApple — сорвать яблоко с общей или своей яблони', () => {
  it('на публичной яблоне ставит pendingWork pick_apple на 4 с', () => {
    const game = makeAppleGame();
    const player = game.world.players.get('p:1')!;
    const now = 1_000_000;
    pickApple.handler(game, now, { playerId: 'p:1', treeId: 'apple_tree_public' });
    expect(player.pendingWork).toMatchObject({
      kind: 'pick_apple',
      targetId: 'apple_tree_public',
      startedAt: now,
      until: now + 4000,
    });
    expect(player.activity?.emoji).toBe('🍎');
  });

  it('на чужой личной яблоне сорвать нельзя — только украсть', () => {
    const game = makeAppleGame({ x: 44.5, y: 43.5 });
    const player = game.world.players.get('p:1')!;
    expect(() => pickApple.handler(game, 1_000_000, { playerId: 'p:1', treeId: 'apple_tree_p1' }))
      .toThrow('Чужая яблоня');
  });

  it('нельзя сорвать с пустой яблони или слишком далеко', () => {
    const game = makeAppleGame();
    const now = 1_000_000;
    game.world.appleTrees![0].apples = 0;
    expect(() => pickApple.handler(game, now, { playerId: 'p:1', treeId: 'apple_tree_public' }))
      .toThrow('На яблоне нет яблок');
    game.world.appleTrees![0].apples = 2;
    game.world.players.get('p:1')!.position = { x: 10, y: 10 };
    expect(() => pickApple.handler(game, now, { playerId: 'p:1', treeId: 'apple_tree_public' }))
      .toThrow('Слишком далеко');
  });

  it('занятую яблоню сорвать нельзя (pendingWork другого игрока)', () => {
    const game = makeAppleGame();
    const player = game.world.players.get('p:1')!;
    player.pendingWork = { kind: 'pick_apple', targetId: 'apple_tree_public', startedAt: 0, until: 999 };
    expect(() => pickApple.handler(game, 1_000_000, { playerId: 'p:1', treeId: 'apple_tree_public' }))
      .toThrow('Вы заняты');
  });
});

describe('stealApple — кража яблока с чужой личной яблони', () => {
  it('ставит pendingWork steal_apple на 5 с и activity «Крадёт яблоко у Боб»', () => {
    const game = makeAppleGame({ x: 44.5, y: 43.5 });
    const player = game.world.players.get('p:1')!;
    const now = 1_000_000;
    stealApple.handler(game, now, { playerId: 'p:1', treeId: 'apple_tree_p1' });
    expect(player.pendingWork).toMatchObject({
      kind: 'steal_apple',
      targetId: 'apple_tree_p1',
      startedAt: now,
      until: now + 5000,
    });
    expect(player.activity?.description).toBe('Крадёт яблоко у Боб');
    expect(player.activity?.emoji).toBe('🥷');
  });

  it('нельзя красть с общей, своей или пустой яблони', () => {
    const game = makeAppleGame({ x: 44.5, y: 43.5 });
    const now = 1_000_000;
    expect(() => stealApple.handler(game, now, { playerId: 'p:1', treeId: 'apple_tree_public' }))
      .toThrow('Это общая яблоня');
    game.world.appleTrees![1].ownerId = 'p:1';
    expect(() => stealApple.handler(game, now, { playerId: 'p:1', treeId: 'apple_tree_p1' }))
      .toThrow('Это твоя яблоня');
    game.world.appleTrees![1].ownerId = 'p:0';
    game.world.appleTrees![1].apples = 0;
    expect(() => stealApple.handler(game, now, { playerId: 'p:1', treeId: 'apple_tree_p1' }))
      .toThrow('На яблоне нет яблок');
  });
});

describe('готовка в зоне дома', () => {
  it('владелец в зоне дома с kitchen готовит пирог быстрее (×0.7) и без костра', () => {
    const game = makeGame(null, { x: 39.5, y: 45.5 });
    const player = game.world.players.get('p:1')!;
    player.knownRecipes = ['apple_pie'];
    fillCell(player, 0, 'water', 1);
    fillCell(player, 1, 'flour', 1);
    fillCell(player, 2, 'apple', 1);
    (game.world as any).lands = [{
      id: 'p1', x: 40, y: 44, width: 4, height: 4, ownerId: 'p:1',
      house: { model: 'cottage', price: 850, siteId: 'site:house:1', features: ['kitchen', 'garden'] },
    }];
    (game.world as any).constructions = [{
      id: 'site:house:1', kind: 'house', ownerId: 'p:1', x: 40, y: 44, width: 4, height: 4, status: 'completed',
    }];
    const now = 100_000;
    craft.handler(game, now, { playerId: 'p:1', recipeId: 'apple_pie' });
    const idx = player.inventory.findIndex((c) => c?.itemType === CAPSULE_ITEM_TYPE);
    expect(idx).toBeGreaterThanOrEqual(0);
    expect((player.inventory[idx] as any).capsule.durationMs).toBe(31_500);
  });

  it('чужой или без kitchen не может готовить в зоне дома', () => {
    const game = makeGame(null, { x: 39.5, y: 45.5 });
    const player = game.world.players.get('p:1')!;
    player.knownRecipes = ['apple_pie'];
    fillCell(player, 0, 'water', 1);
    fillCell(player, 1, 'flour', 1);
    fillCell(player, 2, 'apple', 1);
    (game.world as any).lands = [{
      id: 'p1', x: 40, y: 44, width: 4, height: 4, ownerId: 'p:0',
      house: { model: 'cottage', price: 850, siteId: 'site:house:0', features: ['kitchen', 'garden'] },
    }];
    (game.world as any).constructions = [{
      id: 'site:house:0', kind: 'house', ownerId: 'p:0', x: 40, y: 44, width: 4, height: 4, status: 'completed',
    }];
    expect(() => craft.handler(game, 100_000, { playerId: 'p:1', recipeId: 'apple_pie' }))
      .toThrow(CAMPFIRE_STATION_ERROR);
  });
});


describe('gatherNode — молоток в левой руке работает', () => {
  function makeRockGame() {
    const game = makeGardenGame({ x: 1.5, y: 39.5 });
    game.world.nodes = [{ id: 'node:3', kind: 'rock', x: 1, y: 39 }];
    game.worldMap = { getZoneAt: () => ({ kind: 'mining' }) };
    return game;
  }
  it('rightHand hoe_1 + leftHand hammer_1 → добыча камня молотком из левой руки', () => {
    const game = makeRockGame();
    const player = game.world.players.get('p:1')!;
    player.equipment = { rightHand: 'hoe_1', leftHand: 'hammer_1' };
    gatherNode.handler(game, 1_000_000, { playerId: 'p:1', nodeId: 'node:3' });
    expect(player.pendingWork).toMatchObject({ kind: 'gather', targetId: 'node:3', tool: 'hammer_1' });
    expect(player.activity?.emoji).toBe('🪨');
  });
  it('без палки/молотка в руках — ошибка', () => {
    const game = makeRockGame();
    const player = game.world.players.get('p:1')!;
    player.equipment = { rightHand: 'hoe_1', leftHand: 'fishing_rod_1' };
    expect(() => gatherNode.handler(game, 1_000_000, { playerId: 'p:1', nodeId: 'node:3' }))
      .toThrow('Голыми руками камень не взять');
  });
});


describe('лён и КД камня (25.12.2026)', () => {
  it('plantSeed seedType=flax: сажает лён, списывает flax_seeds', () => {
    const game = makeGardenGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'flax_seeds', 1);
    const now = 1_000_000;
    plantSeed.handler(game, now, { playerId: 'p:1', plotId: 'plot:0', seedType: 'flax' });
    expect(player.pendingWork).toMatchObject({ kind: 'plant', targetId: 'plot:0', crop: 'flax' });
    expect(player.activity?.description).toBe('Сажает лён');
    expect(player.inventory[0]).toBeNull();
  });

  it('plantSeed: при обоих видах семян без seedType сажает пшеницу; seedType=flax без семян льна — ошибка', () => {
    const game = makeGardenGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'wheat_seeds', 1);
    fillCell(player, 1, 'flax_seeds', 1);
    plantSeed.handler(game, 1_000_000, { playerId: 'p:1', plotId: 'plot:0' });
    expect(player.pendingWork?.crop).toBe('wheat');
    const game2 = makeGardenGame();
    const player2 = game2.world.players.get('p:1')!;
    fillCell(player2, 0, 'wheat_seeds', 1);
    expect(() => plantSeed.handler(game2, 1_000_000, { playerId: 'p:1', plotId: 'plot:0', seedType: 'flax' }))
      .toThrow('Нет семян льна');
  });

  it('craft rope: 2 flax → 1 rope, обычный крафт (капсула), без костра', () => {
    const player = new Player({
      id: 'p:1', lastInput: 0, position: { x: 2, y: 2 }, facing: { dx: 1, dy: 0 }, speed: 0, gold: 0,
      knownRecipes: ['rope'],
    });
    const players = new Map(); players.set(player.id, player);
    const game: MiniGame = {
      world: { players, items: [], objects: [], shops: [], trades: [], plots: [], nodes: [], notes: [] },
      worldMap: { getZoneAt: () => ({ kind: 'forest' }) },
      allocId: () => 'i:99',
    };
    fillCell(player, 0, 'flax', 2);
    expect(() => craft.handler(game, 0, { playerId: 'p:1', recipeId: 'rope' })).not.toThrow();
    const capsuleCell = player.inventory.find((c: any) => c?.capsule?.recipeId === 'rope');
    expect(capsuleCell).toBeDefined();
    expect(player.inventory.some((c) => c?.itemType === 'flax')).toBe(false);
  });

  it('gatherNode на камне во время КД персонажа — «Переведите дух»', () => {
    const game = makeGardenGame();
    const player = game.world.players.get('p:1')!;
    game.world.nodes = [{ id: 'node:3', kind: 'rock', x: 14, y: 32 }];
    game.worldMap = { getZoneAt: () => ({ kind: 'mining' }) };
    player.equipment = { rightHand: 'hammer_1' };
    player.gatherCooldownUntil = 1_000_000 + 2500;
    expect(() => gatherNode.handler(game, 1_000_000, { playerId: 'p:1', nodeId: 'node:3' }))
      .toThrow('Переведите дух: ещё 3 с');
    // после КД — можно
    expect(() => gatherNode.handler(game, 1_002_500, { playerId: 'p:1', nodeId: 'node:3' })).not.toThrow();
  });
});

describe('gatherNode: голод ≤1 отключает сбор палок и веток (26.12.2026, слово владельца)', () => {
  it('голод 1: дерево/куст — отказ «Сначала поешь», камень — можно', () => {
    const game = makeGardenGame({ x: 14, y: 32 });
    const player = game.world.players.get('p:1')!;
    player.equipment = { rightHand: 'stick' };
    player.hunger = 1;
    game.world.nodes = [{ id: 'node:t', kind: 'tree', x: 14, y: 32 }];
    expect(() => gatherNode.handler(game, 1_000_000, { playerId: 'p:1', nodeId: 'node:t' }))
      .toThrow('Голод 1 — на сбор палок и веток нет сил. Сначала поешь');
    game.world.nodes = [{ id: 'node:b', kind: 'bush', x: 14, y: 32 }];
    expect(() => gatherNode.handler(game, 1_000_000, { playerId: 'p:1', nodeId: 'node:b' }))
      .toThrow('Сначала поешь');
    // Камень (руда) при голоде 1 разрешён
    game.world.nodes = [{ id: 'node:r', kind: 'rock', x: 14, y: 32 }];
    game.worldMap = { getZoneAt: () => ({ kind: 'mining' }) };
    expect(() => gatherNode.handler(game, 1_000_000, { playerId: 'p:1', nodeId: 'node:r' })).not.toThrow();
  });

  it('голод 2: дерево собирается как раньше', () => {
    const game = makeGardenGame({ x: 14, y: 32 });
    const player = game.world.players.get('p:1')!;
    player.equipment = { rightHand: 'stick' };
    player.hunger = 2;
    game.world.nodes = [{ id: 'node:t', kind: 'tree', x: 14, y: 32 }];
    expect(() => gatherNode.handler(game, 1_000_000, { playerId: 'p:1', nodeId: 'node:t' })).not.toThrow();
  });
});

describe('experiment: состав в ошибке, «почти» и наблюдение соседям (26.12.2026)', () => {
  function makeExpGame(): MiniGame {
    const player = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 2, y: 2 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      gold: 0,
      knownRecipes: [],
      activity: undefined,
    });
    const players = new Map();
    players.set(player.id, player);
    return {
      world: {
        players,
        items: [],
        objects: [],
        shops: [],
        trades: [],
        plots: [],
        nodes: [],
        notes: [],
      },
      worldMap: { getZoneAt: () => ({ kind: 'shop' }) },
      allocId: () => 'i:99',
    };
  }
  it('no_recipe error несёт состав попытки', () => {
    const game = makeExpGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'gem', 1);
    fillCell(player, 1, 'flax', 1);
    expect(() =>
      experiment.handler(game, 0, {
        playerId: 'p:1',
        items: [{ itemType: 'gem', count: 1 }, { itemType: 'flax', count: 1 }],
      }),
    ).toThrow('Из этого ничего не выходит (лён 1 + самоцвет 1)');
    // настоящий провал состава запоминается (таксономия failedExperiments)
    expect(player.failedExperiments).toEqual(['лён 1 + самоцвет 1']);
  });

  it('«Почти» тоже запоминается; «Не хватает материалов» и прочие ошибки — НЕТ (таксономия, 27.12.2026)', () => {
    const game = makeExpGame();
    const player = game.world.players.get('p:1')!;
    // С 29.12.2026 перебор +1 у НЕизвестного рецепта — успех (overshoot); near-miss остаётся
    // для уже известного рецепта (overshoot ищет только неизвестные).
    player.knownRecipes = ['hammer_1'];
    fillCell(player, 0, 'stone', 1);
    fillCell(player, 1, 'stick', 2);
    expect(() =>
      experiment.handler(game, 0, {
        playerId: 'p:1',
        items: [{ itemType: 'stone', count: 1 }, { itemType: 'stick', count: 2 }],
      }),
    ).toThrow('Почти: один предмет в наборе лишний.');
    expect(player.failedExperiments).toEqual(['палка 2 + камень 1']);

    // «камень 2» — правильный рецепт ножа (stone_knife_1), но у игрока только 1 камень:
    // это нехватка материалов, а не провал состава → в failedExperiments попасть НЕ должно.
    const g2 = makeExpGame();
    const p2 = g2.world.players.get('p:1')!;
    fillCell(p2, 0, 'stone', 1);
    expect(() =>
      experiment.handler(g2, 0, { playerId: 'p:1', items: [{ itemType: 'stone', count: 2 }] }),
    ).toThrow('Не хватает материалов: камень 2, у тебя 1');
    expect(p2.failedExperiments).toEqual([]);

    // прочие ошибки experiment (не про состав) — тоже не запоминаются
    fillCell(p2, 1, 'flax', 1);
    g2.world.objects = [{ id: 'obj:x' } as any];
    expect(() =>
      experiment.handler(g2, 0, { playerId: 'p:1', items: [] }),
    ).toThrow('Некорректные материалы');
    expect(p2.failedExperiments).toEqual([]);
  });

  it('near-miss: «один предмет в наборе лишний» + состав', () => {
    const game = makeExpGame();
    const player = game.world.players.get('p:1')!;
    player.knownRecipes = ['hammer_1']; // уже известный рецепт — перебор не открывает заново
    fillCell(player, 0, 'stone', 1);
    fillCell(player, 1, 'stick', 2);
    expect(() =>
      experiment.handler(game, 0, {
        playerId: 'p:1',
        items: [{ itemType: 'stone', count: 1 }, { itemType: 'stick', count: 2 }],
      }),
    ).toThrow('Почти: один предмет в наборе лишний. (палка 2 + камень 1)');
  });

  it('experiment_success → сосед в 12 тайлах получает наблюдение, knownRecipes у него не растёт', () => {
    const game = makeExpGame();
    const player = game.world.players.get('p:1')!;
    fillCell(player, 0, 'stone', 1);
    fillCell(player, 1, 'stick', 1);
    const other = new Player({
      id: 'p:2',
      lastInput: 0,
      position: { x: 4, y: 2 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      gold: 0,
    });
    game.world.players.set(other.id, other);
    (game.world as any).agents = new Map([
      ['a:1', { id: 'a:1', playerId: 'p:1' }],
      ['a:2', { id: 'a:2', playerId: 'p:2' }],
    ]);
    game.playerDescriptions = new Map([['p:1', { name: 'Гриша' }]]);
    const ops: Array<{ name: string; args: any }> = [];
    (game as any).scheduleOperation = (name: string, args: any) => ops.push({ name, args });
    experiment.handler(game, 0, {
      playerId: 'p:1',
      items: [{ itemType: 'stone', count: 1 }, { itemType: 'stick', count: 1 }],
    });
    // Наблюдение уходит в момент готовности вещи (завершение крафта в Player.tick), не на старте.
    expect(ops).toHaveLength(0);
    player.tick(game as any, 60_000);
    expect(ops).toHaveLength(1);
    expect(ops[0].name).toBe('agentRememberCraft');
    expect(ops[0].args).toEqual({
      agentId: 'a:2',
      playerId: 'p:2',
      description: '🎉 Гриша сложил(а) stick×1 (палка 1) + stone×1 (камень 1) — получился hammer_1 (каменный молоток); голыми руками.',
    });
    expect(other.knownRecipes).toEqual([]);
  });

  it('обычный craft по известному рецепту: сосед без рецепта получает наблюдение, знающий — нет (27.12.2026)', () => {
    const game = makeExpGame();
    const player = game.world.players.get('p:1')!;
    player.knownRecipes = ['hammer_1'];
    fillCell(player, 0, 'stone', 1);
    fillCell(player, 1, 'stick', 1);
    const other = new Player({
      id: 'p:2',
      lastInput: 0,
      position: { x: 4, y: 2 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      gold: 0,
    });
    game.world.players.set(other.id, other);
    (game.world as any).agents = new Map([
      ['a:1', { id: 'a:1', playerId: 'p:1' }],
      ['a:2', { id: 'a:2', playerId: 'p:2' }],
    ]);
    game.playerDescriptions = new Map([['p:1', { name: 'Гриша' }]]);
    const ops: Array<{ name: string; args: any }> = [];
    (game as any).scheduleOperation = (name: string, args: any) => ops.push({ name, args });
    craft.handler(game, 0, { playerId: 'p:1', recipeId: 'hammer_1' });
    expect(ops).toHaveLength(0); // пока не готово — тишина
    player.tick(game as any, 60_000);
    expect(ops).toHaveLength(1);
    expect(ops[0].args.description).toBe('🎉 Гриша сложил(а) stick×1 (палка 1) + stone×1 (камень 1) — получился hammer_1 (каменный молоток); голыми руками.');

    // Сосед уже знает рецепт → не уведомляем
    other.knownRecipes = ['hammer_1'];
    ops.length = 0;
    fillCell(player, 0, 'stone', 1);
    fillCell(player, 1, 'stick', 1);
    craft.handler(game, 61_000, { playerId: 'p:1', recipeId: 'hammer_1' });
    player.tick(game as any, 120_000);
    expect(ops).toHaveLength(0);
  });
});

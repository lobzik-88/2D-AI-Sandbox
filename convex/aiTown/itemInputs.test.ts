import { Player } from './player';
import { itemInputs } from './itemInputs';
import { INVENTORY_SIZE } from './inventory';

const { pickUpItem, dropItem, equipItem, unequipItem } = itemInputs;

interface MiniGame {
  world: {
    players: Map<any, Player>;
    items: Array<{ id: string; type: string; position: { x: number; y: number } }>;
  };
  allocId: (type: string) => string;
}

function makeGame(): MiniGame {
  const player = new Player({
    id: 'p:1',
    lastInput: 0,
    position: { x: 2, y: 2 },
    facing: { dx: 1, dy: 0 },
    speed: 0,
  });
  const players = new Map();
  players.set(player.id, player);
  return {
    world: {
      players,
      items: [] as Array<{ id: string; type: string; position: { x: number; y: number } }>,
    },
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
    });
    expect(() => pickUpItem.handler(game, 0, { playerId: 'p:1', itemId: 'i:1' }))
      .toThrow('Инвентарь полон');
    expect(game.world.items).toHaveLength(1);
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
      { id: 'i:99', type: 'bread', position: { x: 2, y: 2 } },
    ]);
  });

  it('throws when player does not have the item', () => {
    const game = makeGame();
    // inventory is all null
    expect(() => dropItem.handler(game, 0, { playerId: 'p:1', itemType: 'gem' }))
      .toThrow("Player doesn't have item: gem");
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

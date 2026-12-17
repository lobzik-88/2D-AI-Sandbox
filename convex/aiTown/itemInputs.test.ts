import { Player } from './player';
import { itemInputs } from './itemInputs';

const { pickUpItem, dropItem, spawnItem } = itemInputs;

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

describe('pickUpItem', () => {
  it('removes item from world and adds to player inventory', () => {
    const game = makeGame();
    game.world.items.push({
      id: 'i:1',
      type: 'bread',
      position: { x: 2.5, y: 2 },
    });
    pickUpItem.handler(game, 0, { playerId: 'p:1', itemId: 'i:1' });
    expect(game.world.items).toEqual([]);
    expect(game.world.players.get('p:1')!.inventory).toEqual({ bread: 1 });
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
    // Item should still be in world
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
});

describe('dropItem', () => {
  it('decrements player inventory and appends item to world', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.inventory = { bread: 2 };
    dropItem.handler(game, 0, { playerId: 'p:1', itemType: 'bread' });
    expect(player.inventory).toEqual({ bread: 1 });
    expect(game.world.items).toEqual([
      { id: 'i:99', type: 'bread', position: { x: 2, y: 2 } },
    ]);
  });

  it('throws when player does not have the item', () => {
    const game = makeGame();
    const player = game.world.players.get('p:1')!;
    player.inventory = { bread: 1 };
    expect(() => dropItem.handler(game, 0, { playerId: 'p:1', itemType: 'gem' }))
      .toThrow("Player doesn't have item: gem");
    expect(player.inventory).toEqual({ bread: 1 });
  });
});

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

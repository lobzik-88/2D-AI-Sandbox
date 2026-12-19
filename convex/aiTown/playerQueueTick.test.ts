import { Player } from './player';
import { Game } from './game';
import { itemInputs } from './itemInputs';
import { normalizeInventory, serializePlayerQueue } from './inventory';
import { PlayerTask } from './playerQueue';

const { pickUpItem, trade } = itemInputs;

// ——— helpers ———

function fakeGame(opts: {
  players: Map<any, any>;
  items: Array<{ id: string; type: string; position: { x: number; y: number }; count?: number }>;
  objects: Array<{ id: string; kind: string; position: { x: number; y: number } }>;
  conversations: Map<any, any>;
  playerConversation?: (player: any) => any;
  worldMapGetZoneAt?: (x: number, y: number) => { kind: string } | undefined;
  capturedInputs: string[];
}): { game: any } {
  const { players, items, objects, conversations, capturedInputs } = opts;
  const playerConversation =
    opts.playerConversation ??
    (() => {
      return undefined;
    });
  const worldMapGetZoneAt = opts.worldMapGetZoneAt ?? (() => undefined);

  return {
    game: {
      world: {
        players,
        items,
        objects,
        conversations,
        playerConversation,
      },
      worldMap: {
        getZoneAt: worldMapGetZoneAt,
      },
      handleInput: (now: number, name: string, args: any) => {
        capturedInputs.push(name);

        // For pickUpItem / trade, delegate to real handlers so inventory / shop logic is tested.
        if (name === 'pickUpItem') {
          return pickUpItem.handler({
            world: { players, items, objects },
            worldMap: { getZoneAt: worldMapGetZoneAt },
            allocId: () => 'alloc-0',
          }, now, args);
        }
        if (name === 'trade') {
          return trade.handler({
            world: { players, items, objects },
            worldMap: { getZoneAt: worldMapGetZoneAt },
            allocId: () => 'alloc-0',
          }, now, args);
        }
        return null;
      },
    },
  };
}

function makePlayer(
  x: number,
  y: number,
  opts: { human?: boolean; inventory?: any[]; queue?: PlayerTask[]; pathfinding?: any } = {},
): Player {
  return new Player({
    id: 'player-0' as any,
    human: opts.human ?? false ? 'user-token' : undefined,
    lastInput: 0,
    position: { x, y },
    facing: { dx: 1, dy: 0 },
    speed: 0,
    inventory: normalizeInventory(opts.inventory),
    equipment: {},
    gold: 0,
    queue: opts.queue ?? [],
    pathfinding: opts.pathfinding,
  });
}

// ——— tests ———

describe('tickQueue', () => {
  it('walk_to: queue empties, pathfinding.destination set', () => {
    const { game } = fakeGame({
      players: new Map(),
      items: [],
      objects: [],
      conversations: new Map(),
      capturedInputs: [],
    });
    const player = makePlayer(1, 1, { human: true, queue: [{ kind: 'walk_to', x: 5, y: 6 }] });
    game.world.players.set(player.id, player);

    player.tickQueue(game as any, 1000);

    expect(player.queue).toEqual([]);
    expect(player.pathfinding).toBeDefined();
    expect(player.pathfinding!.destination).toEqual({ x: 5, y: 6 });
  });

  it('walk_to: already at destination (dist < 0.5) — no pathfinding set, task dropped', () => {
    const { game } = fakeGame({
      players: new Map(),
      items: [],
      objects: [],
      conversations: new Map(),
      capturedInputs: [],
    });
    const player = makePlayer(3, 3, { human: true, queue: [{ kind: 'walk_to', x: 3, y: 3 }] });
    game.world.players.set(player.id, player);

    player.tickQueue(game as any, 1000);

    expect(player.queue).toEqual([]);
    expect(player.pathfinding).toBeUndefined();
  });

  it('while pathfinding active — queue untouched', () => {
    const { game } = fakeGame({
      players: new Map(),
      items: [],
      objects: [],
      conversations: new Map(),
      capturedInputs: [],
    });
    const player = makePlayer(1, 1, {
      human: true,
      queue: [{ kind: 'walk_to', x: 5, y: 6 }],
      pathfinding: {
        destination: { x: 5, y: 6 },
        started: 900,
        state: { kind: 'needsPath' as const },
      },
    });
    game.world.players.set(player.id, player);

    player.tickQueue(game as any, 1000);

    expect(player.queue).toEqual([{ kind: 'walk_to', x: 5, y: 6 }]);
  });

  it('pick_up in range with item present — item ends up in inventory', () => {
    const captured: string[] = [];
    const items: Array<{ id: string; type: string; position: { x: number; y: number }; count?: number }> = [
      { id: 'item-1', type: 'bread', position: { x: 2, y: 2 }, count: 1 },
    ];
    const { game } = fakeGame({
      players: new Map(),
      items,
      objects: [],
      conversations: new Map(),
      capturedInputs: captured,
    });
    const player = makePlayer(2, 2, { human: true, inventory: [], queue: [{ kind: 'pick_up', itemId: 'item-1' }] });
    game.world.players.set(player.id, player);

    player.tickQueue(game as any, 1000);

    expect(captured).toContain('pickUpItem');
    expect(player.queue).toEqual([]);
    expect(items).toEqual([]); // removed from world
    // bread was added to inventory
    const breadInInv = player.inventory.find((slot: any) => slot?.itemType === 'bread' && slot.count === 1);
    expect(breadInInv).toBeDefined();
  });

  it('race: two players queue for same item; first gets it, second gets no-op', () => {
    const capturedA: string[] = [];
    const items: Array<{ id: string; type: string; position: { x: number; y: number }; count?: number }> = [
      { id: 'item-1', type: 'bread', position: { x: 2, y: 2 }, count: 1 },
    ];
    const { game: gameA } = fakeGame({
      players: new Map(),
      items,
      objects: [],
      conversations: new Map(),
      capturedInputs: capturedA,
    });
    const playerA = makePlayer(2, 2, { human: true, inventory: [], queue: [{ kind: 'pick_up', itemId: 'item-1' }] });
    gameA.world.players.set(playerA.id, playerA);

    // Player B queues for same item, stays away
    const capturedB: string[] = [];
    const { game: gameB } = fakeGame({
      players: new Map(),
      items: [], // already taken
      objects: [],
      conversations: new Map(),
      capturedInputs: capturedB,
    });
    const playerB = makePlayer(10, 10, { human: true, inventory: [], queue: [{ kind: 'pick_up', itemId: 'item-1' }] });
    gameB.world.players.set(playerB.id, playerB);

    // Player A processes first → gets the item
    playerA.tickQueue(gameA as any, 1000);
    expect(capturedA).toContain('pickUpItem');

    // Player B processes second → item gone, no call
    playerB.tickQueue(gameB as any, 1000);
    expect(capturedB).not.toContain('pickUpItem');
    expect(playerB.inventory.filter((s: any) => s).length).toBe(0);
  });

  it('pick_up far away — task dropped, no handleInput call', () => {
    const captured: string[] = [];
    const items: Array<{ id: string; type: string; position: { x: number; y: number }; count?: number }> = [
      { id: 'item-1', type: 'bread', position: { x: 20, y: 20 }, count: 1 },
    ];
    const { game } = fakeGame({
      players: new Map(),
      items,
      objects: [],
      conversations: new Map(),
      capturedInputs: captured,
    });
    const player = makePlayer(1, 1, { human: true, inventory: [], queue: [{ kind: 'pick_up', itemId: 'item-1' }] });
    game.world.players.set(player.id, player);

    player.tickQueue(game as any, 1000);

    expect(captured).not.toContain('pickUpItem');
    expect(player.queue).toEqual([]); // task consumed (no-op)
  });

  it('trade in shop zone with shop object — handleInput trade called', () => {
    const captured: string[] = [];
    const objects = [{ id: 'shop-1', kind: 'shop', position: { x: 8, y: 4 } }];
    const { game } = fakeGame({
      players: new Map(),
      items: [],
      objects,
      conversations: new Map(),
      capturedInputs: captured,
      worldMapGetZoneAt: () => ({ kind: 'shop' }),
    });
    const player = makePlayer(8, 4, { human: true, inventory: [], queue: [{ kind: 'trade', objectId: 'shop-1' }] });
    game.world.players.set(player.id, player);

    player.tickQueue(game as any, 1000);

    expect(captured).toContain('trade');
    expect(player.queue).toEqual([]);
  });

  it('trade outside shop zone — task dropped, no call', () => {
    const captured: string[] = [];
    const objects = [{ id: 'shop-1', kind: 'shop', position: { x: 8, y: 4 } }];
    const { game } = fakeGame({
      players: new Map(),
      items: [],
      objects,
      conversations: new Map(),
      capturedInputs: captured,
      worldMapGetZoneAt: () => ({ kind: 'garden' }),
    });
    const player = makePlayer(15, 30, { human: true, inventory: [], queue: [{ kind: 'trade', objectId: 'shop-1' }] });
    game.world.players.set(player.id, player);

    player.tickQueue(game as any, 1000);

    expect(captured).not.toContain('trade');
    expect(player.queue).toEqual([]);
  });

  it('non-human player — ignored', () => {
    const captured: string[] = [];
    const { game } = fakeGame({
      players: new Map(),
      items: [],
      objects: [],
      conversations: new Map(),
      capturedInputs: captured,
    });
    const player = makePlayer(1, 1, { human: false, queue: [{ kind: 'walk_to', x: 5, y: 6 }] });
    game.world.players.set(player.id, player);

    player.tickQueue(game as any, 1000);

    expect(player.queue).toEqual([{ kind: 'walk_to', x: 5, y: 6 }]); // untouched
  });

  it('active conversation — queue not changed', () => {
    const captured: string[] = [];
    const conv = { id: 'conv-1' } as any;
    const { game } = fakeGame({
      players: new Map(),
      items: [],
      objects: [],
      conversations: new Map(),
      playerConversation: () => conv,
      capturedInputs: captured,
    });
    const player = makePlayer(1, 1, { human: true, queue: [{ kind: 'walk_to', x: 5, y: 6 }] });
    game.world.players.set(player.id, player);

    player.tickQueue(game as any, 1000);

    expect(player.queue).toEqual([{ kind: 'walk_to', x: 5, y: 6 }]); // untouched
  });

  it('empty queue — no-op', () => {
    const captured: string[] = [];
    const { game } = fakeGame({
      players: new Map(),
      items: [],
      objects: [],
      conversations: new Map(),
      capturedInputs: captured,
    });
    const player = makePlayer(1, 1, { human: true, queue: [] });
    game.world.players.set(player.id, player);

    player.tickQueue(game as any, 1000);

    expect(player.queue).toEqual([]);
  });
});

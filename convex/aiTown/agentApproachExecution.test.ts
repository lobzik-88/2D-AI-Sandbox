import { Agent } from './agent';
import { Player } from './player';
import { AbstractGame } from '../engine/abstractGame';
import { createTownHallSite } from './construction';
import type { Value } from 'convex/values';
import { isNearMill } from './millInputs';
import { millInputs } from './millInputs';
import { emptyInventory, addItemsToInventory } from './inventory';

class FakeGame extends AbstractGame {
  tickDuration = 16;
  stepDuration = 1000;
  maxTicksPerStep = 600;
  maxInputsPerStep = 32;
  world: any;
  worldMap: any;
  inputs: Array<{ name: string; args: any }> = [];
  ops: any[] = [];

  constructor() {
    super({ _id: 'eng-0' as any, _creationTime: 0, running: true, generationNumber: 1 } as any);
    this.world = {
      players: new Map(),
      conversations: new Map(),
      agents: new Map(),
      items: [],
      plots: [{ id: 'plot:0', x: 14, y: 32 }],
      nodes: [{ id: 'node:0', kind: 'tree', x: 45, y: 36 }],
      shops: [
        { id: 'shop:0', zoneId: 'shop', stock: [{ itemType: 'stick', count: 10 }] },
        { id: 'shop:1', zoneId: 'tavern', stock: [{ itemType: 'bread', count: 10 }] },
      ],
      trades: [],
      tradeInvites: [],
      notes: [],
      constructions: [createTownHallSite()],
      playerConversation: () => undefined,
    };
    this.worldMap = {
      getZoneAt: () => undefined,
      isNearZoneKind: () => false,
      serialize: () => ({ width: 60, height: 40, tileSetUrl: '', tileSetDimX: 1, tileSetDimY: 1, tileDim: 16, bgTiles: [], objectTiles: [], animatedSprites: [], zones: [] }),
    };
  }
  handleInput(_now: number, name: string, args: any): Value {
    this.inputs.push({ name, args });
    return null as any;
  }
  scheduleOperation(name: string, args: any) { this.ops.push({ name, args }); }
  allocId(type: string) { return `${type}:1`; }
  tick(_now: number) { /* noop */ }
  async saveStep(_ctx: any, _update: any) { /* noop */ }
}

function addPlayer(game: FakeGame, x = 2, y = 2): Player {
  const player = new Player({ id: 'p:1', lastInput: 0, position: { x, y }, facing: { dx: 1, dy: 0 }, speed: 0 } as any);
  game.world.players.set(player.id, player);
  return player;
}

function arrive(player: Player, x: number, y: number) {
  player.position = { x, y };
  delete player.pathfinding;
}

describe('Agent auto-approach execution (R2D-17c)', () => {
  it('plot action: walks to plot tile, re-queues action, executes on arrival', () => {
    const game = new FakeGame();
    const player = addPlayer(game);
    const agent = new Agent({ id: 'a:1' as any, playerId: 'p:1', plan: JSON.stringify([{ type: 'plant_seed', plotId: 'plot:0' }]) } as any);
    agent.tick(game as any, 1000);
    expect(player.pathfinding?.destination).toEqual({ x: 14, y: 32 });
    expect(game.inputs).toHaveLength(0);
    expect(JSON.parse(agent.approach!).action).toBe('plant_seed');
    arrive(player, 14, 32);
    agent.tick(game as any, 2000);
    expect(game.inputs).toEqual([{ name: 'plantSeed', args: { playerId: 'p:1', plotId: 'plot:0' } }]);
    expect(agent.approach).toBeUndefined();
  });

  it('shop action: walks to target shop approach and exchanges only inside target zone', () => {
    const game = new FakeGame();
    const player = addPlayer(game);
    const plan = JSON.stringify([{ type: 'shop', lines: [{ itemType: 'stick', qty: 1 }] }]);
    const agent = new Agent({ id: 'a:2' as any, playerId: 'p:1', plan } as any);
    agent.tick(game as any, 1000);
    expect(player.pathfinding?.destination).toEqual({ x: 10, y: 10 });
    expect(game.inputs).toHaveLength(0);

    arrive(player, 10, 10);
    game.worldMap.getZoneAt = () => ({ id: 'shop', kind: 'shop' });
    agent.tick(game as any, 2000);
    expect(game.inputs).toEqual([{ name: 'exchange', args: { playerId: 'p:1', lines: [{ itemType: 'stick', qty: 1 }] } }]);
  });

  it('shop action outside target zone is not exchanged and records error', () => {
    const game = new FakeGame();
    const player = addPlayer(game, 5, 5);
    game.worldMap.getZoneAt = () => ({ id: 'garden', kind: 'garden' });
    const agent = new Agent({ id: 'a:3' as any, playerId: 'p:1', plan: JSON.stringify([{ type: 'shop', lines: [{ itemType: 'stick', qty: 1 }] }]) } as any);
    agent.tick(game as any, 1000);
    // it should have queued a walk first
    expect(player.pathfinding?.destination).toEqual({ x: 10, y: 10 });
    // simulate arriving at the approach tile but the zone there is not the target shop
    arrive(player, 10, 10);
    agent.tick(game as any, 2000);
    expect(game.inputs.filter((i) => i.name === 'exchange')).toHaveLength(0);
    expect(agent.lastActionError).toContain('shop');
  });
  it('build_deposit: plan survives parseStoredPlan, walks to construction ring, then deposits', () => {
    const game = new FakeGame();
    const player = addPlayer(game, 43, 14);
    player.inventory[0] = { itemType: 'stick', count: 10 };
    player.inventory[1] = { itemType: 'stone', count: 5 };
    const plan = JSON.stringify([
      { type: 'record_thought', text: 'помогу со стройкой' },
      { type: 'build_deposit', sticks: 10, stones: 5 },
    ]);
    const agent = new Agent({ id: 'a:9' as any, playerId: 'p:1', plan } as any);
    // record_thought выполняется первым и ставит 5-секундную активность
    agent.tick(game as any, 1000);
    expect(game.inputs).toHaveLength(0);
    agent.tick(game as any, 7000);
    // подходит к кольцу стройки, вклад ещё не отправлен
    expect(player.pathfinding?.destination).toBeDefined();
    expect(game.inputs).toHaveLength(0);
    expect(JSON.parse(agent.approach!).action).toBe('build_deposit');
    const dest = player.pathfinding!.destination;
    arrive(player, dest.x, dest.y);
    agent.tick(game as any, 8000);
    expect(game.inputs).toEqual([
      { name: 'buildDeposit', args: { playerId: 'p:1', siteId: 'town_hall', sticks: 10, stones: 5 } },
    ]);
    expect(agent.approach).toBeUndefined();
  });

  it('approach state serializes and incoming trade invite interrupts walking', () => {
    const game = new FakeGame();
    const player = addPlayer(game);
    const agent = new Agent({ id: 'a:5' as any, playerId: 'p:1', plan: JSON.stringify([{ type: 'plant_seed', plotId: 'plot:0' }]) } as any);
    agent.tick(game as any, 1000);
    expect(agent.approach).toBeDefined();
    const clone = new Agent(agent.serialize() as any);
    expect(clone.approach).toBe(agent.approach);

    game.world.tradeInvites = [{ id: 'inv:1', fromId: 'p:2', toId: 'p:1', kind: 'trade', created: 1 }];
    agent.tick(game as any, 2000);
    expect(player.pathfinding).toBeUndefined();
    expect(agent.approach).toBeUndefined();
    expect(agent.plan).toBeUndefined();
  });
});

describe('Board actions execution (R2D-22c)', () => {
  it('decision near board does NOT mark notes read — only real read_note does', () => {
    const game = new FakeGame();
    const player = addPlayer(game, 12, 13);
    game.world.notes = [{ id: 'n:1', authorId: 'p:2', authorName: 'Боб', text: 'Совет', createdAt: 500 }];
    const agent = new Agent({ id: 'a:6' as any, playerId: 'p:1' } as any);
    agent.tick(game as any, 1000);
    expect(game.ops).toHaveLength(1);
    expect(game.ops[0].name).toBe('agentDoSomething');
    expect(game.ops[0].args.notes).toHaveLength(1);
    expect(game.ops[0].args.lastBoardReadAt).toBe(0);
    expect(agent.lastBoardReadAt).toBeUndefined();
    expect(player).toBeDefined();
  });

  it('read_note: walks to nearest board, then executes readNote on arrival and marks lastBoardReadAt', () => {
    const game = new FakeGame();
    const player = addPlayer(game);
    game.world.notes = [{ id: 'n:1', authorId: 'p:2', authorName: 'Боб', text: 'Совет', createdAt: 500 }];
    const agent = new Agent({
      id: 'a:7' as any,
      playerId: 'p:1',
      plan: JSON.stringify([{ type: 'read_note', noteId: 'n:1' }]),
    } as any);
    agent.tick(game as any, 1000);
    expect(player.pathfinding?.destination).toEqual({ x: 12, y: 13 });
    expect(game.inputs).toHaveLength(0);
    expect(agent.lastBoardReadAt).toBeUndefined();
    expect(JSON.parse(agent.approach!).label).toBe('доска объявлений');
    expect(JSON.parse(agent.approach!).action).toBe('read_note');

    arrive(player, 12, 13);
    agent.tick(game as any, 2000);
    expect(game.inputs).toEqual([{ name: 'readNote', args: { playerId: 'p:1', noteId: 'n:1' } }]);
    expect(agent.lastBoardReadAt).toBe(2000);
    expect(agent.approach).toBeUndefined();
  });

  it('walks to nearest board approach, then posts note on arrival', () => {
    const game = new FakeGame();
    const player = addPlayer(game);
    const agent = new Agent({ id: 'a:4' as any, playerId: 'p:1', plan: JSON.stringify([{ type: 'post_note', text: 'Совет' }]) } as any);
    agent.tick(game as any, 1000);
    expect(player.pathfinding?.destination).toEqual({ x: 12, y: 13 });
    expect(game.inputs).toHaveLength(0);
    arrive(player, 12, 13);
    agent.tick(game as any, 2000);
    expect(game.inputs).toEqual([{ name: 'postNote', args: { playerId: 'p:1', text: 'Совет' } }]);
    expect(agent.approach).toBeUndefined();
  });
});


describe('Mill actions approach & execution (das-168)', () => {
  it('all three mill actions walk to a tile near the mill, then execute input once', () => {
    const cases: Array<{ action: any; input: any }> = [
      { action: { type: 'mill_load', count: 2 }, input: { name: 'millLoad', args: { playerId: 'p:1', count: 2 } } },
      { action: { type: 'mill_take' }, input: { name: 'millTake', args: { playerId: 'p:1' } } },
      { action: { type: 'mill_steal', ownerId: 'p:2' }, input: { name: 'millSteal', args: { playerId: 'p:1', ownerId: 'p:2' } } },
    ];
    for (const c of cases) {
      const game = new FakeGame();
      game.world.mill = { restoredAt: 1000, cells: {}, totalFlourMilled: 0 };
      const player = addPlayer(game, 5, 38);
      const agent = new Agent({ id: 'a:10' as any, playerId: 'p:1', plan: JSON.stringify([c.action]) } as any);
      agent.tick(game as any, 1000);
      expect(player.pathfinding?.destination).toBeDefined();
      expect(isNearMill(player.pathfinding!.destination)).toBe(true);
      expect(game.inputs).toHaveLength(0);
      const dest = player.pathfinding!.destination;
      arrive(player, dest.x, dest.y);
      agent.tick(game as any, 2000);
      expect(game.inputs).toEqual([c.input]);
      expect(agent.approach).toBeUndefined();
    }
  });

  it('self steal / not restored rejected by mill input handler', () => {
    const player: any = { id: 'p:1', position: { x: 5.5, y: 35.5 }, inventory: addItemsToInventory(emptyInventory(), 'wheat_seeds', 2).inventory };
    const game: any = {
      world: { players: new Map([['p:1', player]]), mill: { restoredAt: 1000, cells: { 'p:1': { seeds: 0, flour: 2, progressMs: 0 } }, totalFlourMilled: 0 } },
      logEvent: () => {},
    };
    expect(() => (millInputs.millSteal.handler as any)(game, 2000, { playerId: 'p:1', ownerId: 'p:1' })).toThrow('самого себя');
    game.world.mill = { restoredAt: undefined, cells: {}, totalFlourMilled: 0 };
    expect(() => (millInputs.millLoad.handler as any)(game, 2000, { playerId: 'p:1', count: 1 })).toThrow('не восстановлена');
  });
});

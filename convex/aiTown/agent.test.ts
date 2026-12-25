import { Agent } from './agent';
import { Player } from './player';
import { AbstractGame } from '../engine/abstractGame';
import type { Value } from 'convex/values';

// ---------------------------------------------------------------------------
// Agent — plan consumption (das-20)
// ---------------------------------------------------------------------------

/**
 * Minimal stub of Game that satisfies AbstractGame shape
 * and provides the world state used by agent.tick() plan path.
 */
class FakeGame extends AbstractGame {
  tickDuration = 16;
  stepDuration = 1000;
  maxTicksPerStep = 600;
  maxInputsPerStep = 32;

  world: {
    players: Map<string, any>;
    conversations: Map<any, any>;
    items: Array<{ id: string; type: string; position: { x: number; y: number } }>;
    playerConversation: (player: any) => any;
  };

  constructor() {
    super({
      _id: 'eng-0' as any,
      _creationTime: Date.now(),
      running: true,
      generationNumber: 1,
    } as any);
    this.world = {
      players: new Map(),
      conversations: new Map(),
      items: [],
      playerConversation: () => undefined,
    };
  }

  handleInput(_now: number, _name: string, _args: any): Value {
    throw new Error('FakeGame.handleInput not implemented');
  }

  tick(_now: number) {
    /* no-op */
  }

  async saveStep(_ctx: any, _update: any) {
    /* no-op */
  }
}

function makeFakeGame() {
  return new FakeGame();
}

describe('Agent plan consumption', () => {
  it('executes a wait action: sets activity and shortens the plan', () => {
    const game = makeFakeGame();
    const player = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 2, y: 2 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    game.world.players.set(player.id, player);

    const plan = JSON.stringify([{ type: 'wait', seconds: 3 }]);
    const agent = new Agent({
      id: 'a:1' as any,
      playerId: 'p:1',
      inProgressOperation: undefined,
      lastConversation: undefined,
      lastInviteAttempt: undefined,
      plan,
    });

    agent.tick(game as any, 1000);

    expect(player.activity).toEqual({ description: 'ждёт', emoji: '⏳', until: 4000 });
    expect(agent.plan).toBeUndefined();
  });

  it('executes a move action: sets pathfinding and shortens the plan', () => {
    const game = makeFakeGame();
    const player = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 2, y: 2 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    game.world.players.set(player.id, player);

    const plan = JSON.stringify([{ type: 'move', x: 5, y: 10 }]);
    const agent = new Agent({
      id: 'a:2' as any,
      playerId: 'p:1',
      inProgressOperation: undefined,
      lastConversation: undefined,
      lastInviteAttempt: undefined,
      plan,
    });

    agent.tick(game as any, 1000);

    expect(player.pathfinding).toEqual({
      destination: { x: 5, y: 10 },
      started: 1000,
      state: { kind: 'needsPath' },
    });
    expect(agent.plan).toBeUndefined();
  });

  it('swallows pick_up error for unknown itemId and advances plan', () => {
    const game = makeFakeGame();
    const player = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 2, y: 2 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    game.world.players.set(player.id, player);
    game.world.items = [];

    // Two actions: pick_up (will fail) then wait (will succeed)
    const plan = JSON.stringify([
      { type: 'pick_up', itemId: 'nonexistent' },
      { type: 'wait', seconds: 5 },
    ]);
    const agent = new Agent({
      id: 'a:3' as any,
      playerId: 'p:1',
      inProgressOperation: undefined,
      lastConversation: undefined,
      lastInviteAttempt: undefined,
      plan,
    });

    agent.tick(game as any, 1000);

    // pick_up threw → swallowed → plan advanced to rest
    expect(agent.plan).toBe(JSON.stringify([{ type: 'wait', seconds: 5 }]));
  });

  it('clears plan after the last action is consumed', () => {
    const game = makeFakeGame();
    const player = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 2, y: 2 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    game.world.players.set(player.id, player);

    const plan = JSON.stringify([{ type: 'wait', seconds: 3 }]);
    const agent = new Agent({
      id: 'a:4' as any,
      playerId: 'p:1',
      inProgressOperation: undefined,
      lastConversation: undefined,
      lastInviteAttempt: undefined,
      plan,
    });

    agent.tick(game as any, 1000);

    expect(agent.plan).toBeUndefined();
  });
});


describe('Agent — AI покупает участок и начинает стройку дома', () => {
  function makeLandGame() {
    const game = makeFakeGame();
    (game.world as any).constructions = [{
      id: 'town_hall', kind: 'town_hall', name: 'Ратуша', status: 'completed',
      x: 52, y: 17, width: 3, height: 2, cost: 5000, durationMs: 1800000,
      progressMs: 1800000, storage: { sticks: 0, stones: 0, gold: 0 },
    }];
    (game.world as any).lands = [{
      id: 'p1', x: 40, y: 44, width: 4, height: 4, price: 700,
      name: 'Южный плёс', description: 'Тихий участок на юге',
    }];
    const player = new Player({
      id: 'p:1', lastInput: 0,
      position: { x: 51.5, y: 18.5 }, // кольцо взаимодействия ратуши
      facing: { dx: 1, dy: 0 }, speed: 0,
    });
    (player as any).gold = 1000;
    game.world.players.set(player.id, player);
    const calls: Array<{ name: string; args: any }> = [];
    (game as any).handleInput = (_now: number, name: string, args: any) => {
      calls.push({ name, args });
      return null as any;
    };
    return { game, calls };
  }
  function runPlan(game: any, plan: string) {
    const agent = new Agent({
      id: 'a:5' as any, playerId: 'p:1',
      inProgressOperation: undefined, lastConversation: undefined,
      lastInviteAttempt: undefined, plan,
    });
    agent.tick(game, 1000);
  }
  it('buy_land → input buyLand {playerId, landId}', () => {
    const { game, calls } = makeLandGame();
    runPlan(game, JSON.stringify([{ type: 'buy_land', landId: 'p1' }]));
    expect(calls).toEqual([{ name: 'buyLand', args: { playerId: 'p:1', landId: 'p1' } }]);
  });
  it('build_house → input buildHouse с выбранной моделью cottage_2 (не теряется)', () => {
    const { game, calls } = makeLandGame();
    ((game.world as any).lands[0] as any).ownerId = 'p:1';
    runPlan(game, JSON.stringify([{ type: 'build_house', landId: 'p1', model: 'cottage_2' }]));
    expect(calls).toEqual([{
      name: 'buildHouse',
      args: { playerId: 'p:1', landId: 'p1', model: 'cottage_2' },
    }]);
  });
});


describe('Agent — яблони: план → input pickApple / stealApple', () => {
  function makeAppleGame() {
    const game = makeFakeGame();
    (game.world as any).appleTrees = [
      { id: 'apple_tree_public', x: 20, y: 29, apples: 3 },
      { id: 'apple_tree_p1', x: 44, y: 43, apples: 2, ownerId: 'p:2', landId: 'p1' },
    ];
    const player = new Player({
      id: 'p:1', lastInput: 0,
      position: { x: 20.5, y: 30.2 },
      facing: { dx: 1, dy: 0 }, speed: 0,
    });
    game.world.players.set(player.id, player);
    const calls: Array<{ name: string; args: any }> = [];
    (game as any).handleInput = (_now: number, name: string, args: any) => {
      calls.push({ name, args });
      return null as any;
    };
    return { game, calls };
  }
  function runPlan(game: any, plan: string) {
    const agent = new Agent({
      id: 'a:6' as any, playerId: 'p:1',
      inProgressOperation: undefined, lastConversation: undefined,
      lastInviteAttempt: undefined, plan,
    });
    agent.tick(game, 1000);
  }
  it('pick_apple → input pickApple {playerId, treeId}', () => {
    const { game, calls } = makeAppleGame();
    runPlan(game, JSON.stringify([{ type: 'pick_apple', treeId: 'apple_tree_public' }]));
    expect(calls).toEqual([{ name: 'pickApple', args: { playerId: 'p:1', treeId: 'apple_tree_public' } }]);
  });
  it('steal_apple → input stealApple {playerId, treeId}', () => {
    const { game, calls } = makeAppleGame();
    (game.world.players.get('p:1') as any).position = { x: 44.5, y: 43.2 };
    runPlan(game, JSON.stringify([{ type: 'steal_apple', treeId: 'apple_tree_p1' }]));
    expect(calls).toEqual([{ name: 'stealApple', args: { playerId: 'p:1', treeId: 'apple_tree_p1' } }]);
  });
});


describe('Agent — лён: plant_seed.seedType доезжает до handleInput (25.12.2026)', () => {
  it('plant_seed {plotId, seedType:"flax"} → input plantSeed {playerId, plotId, seedType:"flax"}', () => {
    const game = makeFakeGame();
    (game.world as any).plots = [{ id: 'plot:0', x: 14, y: 32 }];
    const player = new Player({
      id: 'p:1', lastInput: 0,
      position: { x: 14.5, y: 32.5 },
      facing: { dx: 1, dy: 0 }, speed: 0,
    });
    game.world.players.set(player.id, player);
    const calls: Array<{ name: string; args: any }> = [];
    (game as any).handleInput = (_now: number, name: string, args: any) => {
      calls.push({ name, args });
      return null as any;
    };
    const agent = new Agent({
      id: 'a:7' as any, playerId: 'p:1',
      inProgressOperation: undefined, lastConversation: undefined,
      lastInviteAttempt: undefined,
      plan: JSON.stringify([{ type: 'plant_seed', plotId: 'plot:0', seedType: 'flax' }]),
    });
    agent.tick(game as any, 1000);
    expect(calls).toEqual([{ name: 'plantSeed', args: { playerId: 'p:1', plotId: 'plot:0', seedType: 'flax' } }]);
  });
});

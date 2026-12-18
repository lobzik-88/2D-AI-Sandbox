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
    playerConversation(_player: any): any { return undefined; };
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

import { Agent } from './agent';
import { Player } from './player';
import { AbstractGame } from '../engine/abstractGame';
import type { Value } from 'convex/values';

class FakeGame extends AbstractGame {
  tickDuration = 16;
  stepDuration = 1000;
  maxTicksPerStep = 600;
  maxInputsPerStep = 32;
  world: any;
  worldMap: any = { getZoneAt: () => undefined, isNearZoneKind: () => false };
  inputs: Array<{ name: string; args: any }> = [];
  throwOnInput: string | undefined;

  constructor() {
    super({ _id: 'eng-0' as any, _creationTime: 0, running: true, generationNumber: 1 } as any);
    this.world = {
      players: new Map(),
      conversations: new Map(),
      agents: new Map(),
      items: [],
      plots: [],
      nodes: [],
      shops: [],
      trades: [],
      tradeInvites: [],
      notes: [],
      playerConversation: () => undefined,
    };
  }
  handleInput(_now: number, name: string, args: any): Value {
    this.inputs.push({ name, args });
    if (this.throwOnInput === name) throw new Error('boom from handler');
    return null as any;
  }
  tick(_now: number) { /* noop */ }
  async saveStep(_ctx: any, _update: any) { /* noop */ }
}

function setup() {
  const game = new FakeGame();
  const player = new Player({ id: 'p:1', lastInput: 0, position: { x: 5, y: 5 }, facing: { dx: 1, dy: 0 }, speed: 0 } as any);
  game.world.players.set(player.id, player);
  game.world.nodes = [{ id: 'node:0', kind: 'tree', x: 5, y: 5 }];
  const makeAgent = () => new Agent({ id: 'a:1' as any, playerId: 'p:1', plan: JSON.stringify([{ type: 'gather_node', nodeId: 'node:0' }]) } as any);
  return { game, player, makeAgent };
}

describe('Agent lastActionError anti-repeat (R2D-13a)', () => {
  it('records handler error and serializes state roundtrip', () => {
    const { game, makeAgent } = setup();
    game.throwOnInput = 'gatherNode';
    const agent = makeAgent();
    agent.tick(game as any, 1000);
    expect(game.inputs).toHaveLength(1);
    const err = JSON.parse(agent.lastActionError!);
    expect(err.action).toBe('gather_node');
    expect(err.message).toContain('gather_node:');
    expect(err.attempts).toBe(0);
    const clone = new Agent(agent.serialize() as any);
    expect(clone.lastActionError).toBe(agent.lastActionError);
  });

  it('blocks the same failing action while context unchanged, allows after context change', () => {
    const { game, player, makeAgent } = setup();
    game.throwOnInput = 'gatherNode';
    const agent = makeAgent();
    agent.tick(game as any, 1000);
    expect(game.inputs).toHaveLength(1);

    // same action + same state much later: skipped, attempts increment (no flat cooldown)
    agent.plan = JSON.stringify([{ type: 'gather_node', nodeId: 'node:0' }]);
    agent.tick(game as any, 31_000);
    expect(game.inputs).toHaveLength(1);
    expect(JSON.parse(agent.lastActionError!).attempts).toBe(1);

    agent.plan = JSON.stringify([{ type: 'gather_node', nodeId: 'node:0' }]);
    agent.tick(game as any, 121_000);
    expect(game.inputs).toHaveLength(1);
    expect(JSON.parse(agent.lastActionError!).attempts).toBe(2);

    // context changed (inventory changed): retry allowed
    player.inventory[0] = { itemType: 'stick', count: 1 } as any;
    agent.plan = JSON.stringify([{ type: 'gather_node', nodeId: 'node:0' }]);
    agent.tick(game as any, 122_000);
    expect(game.inputs).toHaveLength(2);
    expect(JSON.parse(agent.lastActionError!).attempts).toBe(0);
  });

  it('same action success clears error; another action success does not', () => {
    const { game, player, makeAgent } = setup();
    game.throwOnInput = 'waitNo';
    const agent = makeAgent();
    game.throwOnInput = 'gatherNode';
    agent.tick(game as any, 1000);
    expect(agent.lastActionError).toBeDefined();

    // another action (wait) does not clear the error
    game.throwOnInput = undefined;
    agent.plan = JSON.stringify([{ type: 'wait', seconds: 1 }]);
    agent.tick(game as any, 4000);
    expect(agent.lastActionError).toBeDefined();

    // same action succeeds (context changed so anti-repeat lets it execute) -> cleared
    player.inventory[0] = { itemType: 'stick', count: 1 } as any;
    agent.plan = JSON.stringify([{ type: 'gather_node', nodeId: 'node:0' }]);
    agent.tick(game as any, 5000);
    expect(agent.lastActionError).toBeUndefined();
  });
});

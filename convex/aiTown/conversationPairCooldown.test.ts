import { Conversation } from './conversation';
import { Agent } from './agent';
import { Player } from './player';
import { parseGameId } from './ids';
import { AbstractGame } from '../engine/abstractGame';
import type { Value } from 'convex/values';

// ---------------------------------------------------------------------------
// Conversation pair cooldown (R2D-10)
// ---------------------------------------------------------------------------

/**
 * Minimal FakeGame that satisfies the world-state shape needed for
 * Conversation.start / Conversation.stop tests.
 * Uses `as any` casts — same pattern as agent.test.ts.
 */
class FakeGame extends AbstractGame {
  tickDuration = 16;
  stepDuration = 1000;
  maxTicksPerStep = 600;
  maxInputsPerStep = 32;

  world: {
    players: Map<string, Player>;
    agents: Map<any, Agent>;
    conversations: Map<any, Conversation>;
    items: Array<{ id: string; type: string; position: { x: number; y: number } }>;
    playerConversation: (player: any) => any;
    nextId: number;
    playerDescriptions: Map<string, { name: string }>;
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
      agents: new Map(),
      conversations: new Map(),
      items: [],
      playerConversation: () => undefined,
      nextId: 0,
      playerDescriptions: new Map(),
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

  allocId<T extends string>(idType: T): string {
    const short = { agents: 'a', conversations: 'c', players: 'p', operations: 'o', items: 'i', trades: 't' } as Record<string, string>;
    const code = short[idType];
    if (!code) throw new Error(`Unknown idType: ${idType}`);
    const id = `${code}:${this.world.nextId}` as any;
    this.world.nextId += 1;
    return id;
  }
}

function makeFakeGame() {
  return new FakeGame();
}

function makeAgent(game: FakeGame, playerName: string, talkedWith: Record<string, number> = {}): Agent {
  const id = `a:${game.world.agents.size + 1}` as any;
  const agent = new Agent({
    id,
    playerId: parseGameId('players', playerName),
    talkedWith: Object.keys(talkedWith).length > 0 ? JSON.stringify(talkedWith) : undefined,
  });
  game.world.agents.set(agent.id, agent);
  return agent;
}

describe('Conversation pair cooldown (R2D-10)', () => {
  it('rejects same-pair restart within cooldown (60 000 ms)', () => {
    const game = makeFakeGame();
    const pA = new Player({
      id: parseGameId('players', 'p:1'),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    const pB = new Player({
      id: parseGameId('players', 'p:2'),
      lastInput: 0,
      position: { x: 6, y: 5 },
      facing: { dx: -1, dy: 0 },
      speed: 0,
    });
    game.world.players.set('p:1', pA);
    game.world.players.set('p:2', pB);
    game.world.playerDescriptions.set('p:1', { name: 'p:1' });
    game.world.playerDescriptions.set('p:2', { name: 'p:2' });
    makeAgent(game, 'p:1');
    makeAgent(game, 'p:2');

    // Start conversation at t=0.
    const conv = new Conversation({
      id: 'c:1' as any,
      created: 0,
      creator: pA.id,
      numMessages: 0,
      participants: [
        { playerId: pA.id, invited: 0, status: { kind: 'participating' as const, started: 0 } },
        { playerId: pB.id, invited: 0, status: { kind: 'participating' as const, started: 0 } },
      ],
    });
    game.world.conversations.set(conv.id, conv);

    // Stop at t=0 — records talkedWith.
    conv.stop(game as any, 0);

    // Try to restart at t=60_000 (within 120_000 cooldown).
    const result = Conversation.start(game as any, 60_000, pA, pB);
    expect(result.conversationId).toBeUndefined();
    expect(result.error).toContain('недавно');
  });

  it('allows same-pair restart after cooldown expires (120 001 ms)', () => {
    const game = makeFakeGame();
    const pA = new Player({
      id: parseGameId('players', 'p:1'),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    const pB = new Player({
      id: parseGameId('players', 'p:2'),
      lastInput: 0,
      position: { x: 6, y: 5 },
      facing: { dx: -1, dy: 0 },
      speed: 0,
    });
    game.world.players.set('p:1', pA);
    game.world.players.set('p:2', pB);
    game.world.playerDescriptions.set('p:1', { name: 'p:1' });
    game.world.playerDescriptions.set('p:2', { name: 'p:2' });
    makeAgent(game, 'p:1');
    makeAgent(game, 'p:2');

    const conv = new Conversation({
      id: 'c:1' as any,
      created: 0,
      creator: pA.id,
      numMessages: 0,
      participants: [
        { playerId: pA.id, invited: 0, status: { kind: 'participating' as const, started: 0 } },
        { playerId: pB.id, invited: 0, status: { kind: 'participating' as const, started: 0 } },
      ],
    });
    game.world.conversations.set(conv.id, conv);
    conv.stop(game as any, 0);

    // Restart at t=120_001 — past the cooldown.
    const result = Conversation.start(game as any, 120_001, pA, pB);
    expect(result.conversationId).toBeDefined();
  });

  it('allows different pairs independently (A-B and A-C)', () => {
    const game = makeFakeGame();
    const pA = new Player({
      id: parseGameId('players', 'p:1'),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    const pB = new Player({
      id: parseGameId('players', 'p:2'),
      lastInput: 0,
      position: { x: 6, y: 5 },
      facing: { dx: -1, dy: 0 },
      speed: 0,
    });
    const pC = new Player({
      id: parseGameId('players', 'p:3'),
      lastInput: 0,
      position: { x: 7, y: 5 },
      facing: { dx: -1, dy: 0 },
      speed: 0,
    });
    game.world.players.set('p:1', pA);
    game.world.players.set('p:2', pB);
    game.world.players.set('p:3', pC);
    game.world.playerDescriptions.set('p:1', { name: 'p:1' });
    game.world.playerDescriptions.set('p:2', { name: 'p:2' });
    game.world.playerDescriptions.set('p:3', { name: 'p:3' });
    makeAgent(game, 'p:1');
    makeAgent(game, 'p:2');
    makeAgent(game, 'p:3');

    // A-B conversation at t=0, stop immediately.
    const convAB = new Conversation({
      id: 'c:1' as any,
      created: 0,
      creator: pA.id,
      numMessages: 0,
      participants: [
        { playerId: pA.id, invited: 0, status: { kind: 'participating' as const, started: 0 } },
        { playerId: pB.id, invited: 0, status: { kind: 'participating' as const, started: 0 } },
      ],
    });
    game.world.conversations.set(convAB.id, convAB);
    convAB.stop(game as any, 0);

    // Isolate pair rule: clear A's personal cooldown so it doesn't
    // block the A-C pair test.
    const agentA = [...game.world.agents.values()].find((a) => a.playerId === pA.id);
    if (agentA) agentA.lastConversation = undefined;

    // A-C at t=60_000 — should be allowed (different pair).
    const result = Conversation.start(game as any, 60_000, pA, pC);
    expect(result.conversationId).toBeDefined();
  });

  it('human–NPC pair: cooldown applied (human has no agent)', () => {
    const game = makeFakeGame();
    const human = new Player({
      id: parseGameId('players', 'p:1'),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      human: 'test-human',
    });
    const npc = new Player({
      id: parseGameId('players', 'p:2'),
      lastInput: 0,
      position: { x: 6, y: 5 },
      facing: { dx: -1, dy: 0 },
      speed: 0,
    });
    game.world.players.set('p:1', human);
    game.world.players.set('p:2', npc);
    game.world.playerDescriptions.set('p:1', { name: 'p:1' });
    game.world.playerDescriptions.set('p:2', { name: 'p:2' });
    // Only NPC has an agent.
    makeAgent(game, 'p:2');

    const conv = new Conversation({
      id: 'c:1' as any,
      created: 0,
      creator: human.id,
      numMessages: 0,
      participants: [
        { playerId: human.id, invited: 0, status: { kind: 'participating' as const, started: 0 } },
        { playerId: npc.id, invited: 0, status: { kind: 'participating' as const, started: 0 } },
      ],
    });
    game.world.conversations.set(conv.id, conv);
    conv.stop(game as any, 0);

    // Human tries to restart with NPC within cooldown — NPC's talkedWith[human] is set.
    const result = Conversation.start(game as any, 60_000, human, npc);
    expect(result.conversationId).toBeUndefined();
    expect(result.error).toContain('недавно');

    // After cooldown expires — allowed.
    const result2 = Conversation.start(game as any, 120_001, human, npc);
    expect(result2.conversationId).toBeDefined();
  });

  it('Agent.talkedWith round-trips through serialize/constructor', () => {
    const talkedWith = { 'p:2': 1000, 'p:3': 2000 };
    const agent = new Agent({
      id: 'a:1' as any,
      playerId: parseGameId('players', 'p:1'),
      talkedWith: JSON.stringify(talkedWith),
    });
    expect(agent.talkedWith).toEqual(talkedWith);

    const serialized = agent.serialize();
    expect(serialized.talkedWith).toBe(JSON.stringify(talkedWith));

    const restored = new Agent(serialized as any);
    expect(restored.talkedWith).toEqual(talkedWith);
  });

  it('Agent without talkedWith loads as empty object', () => {
    const agent = new Agent({
      id: 'a:1' as any,
      playerId: parseGameId('players', 'p:1'),
    } as any);
    expect(agent.talkedWith).toEqual({});

    const serialized = agent.serialize();
    expect(serialized.talkedWith).toBeUndefined();
  });
});

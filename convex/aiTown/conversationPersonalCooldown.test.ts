import { describe, it, expect } from '@jest/globals';
import { Agent } from './agent';
import { Player } from './player';
import { parseGameId } from './ids';
import { AbstractGame } from '../engine/abstractGame';
import type { Value } from 'convex/values';
import { conversationId, playerId } from './ids';
import { Conversation } from './conversation';

// ---------------------------------------------------------------------------
// Per-NPC personal cooldown (R2D-11)
// ---------------------------------------------------------------------------

/**
 * Minimal FakeGame that satisfies the world-state shape needed for
 * Conversation.start. Uses `as any` casts — same pattern as
 * conversationPairCooldown.test.ts.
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
  };

  // Per-NPC name registry (R2D-11).
  playerDescriptions: Map<string, { name: string }>;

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
    };
    this.playerDescriptions = new Map();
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

function makeAgent(
  game: FakeGame,
  playerName: string,
  lastConversation?: number,
): Agent {
  const id = `a:${game.world.agents.size + 1}` as any;
  const agent = new Agent({
    id,
    playerId: parseGameId('players', playerName),
    lastConversation,
  });
  game.world.agents.set(agent.id, agent);
  return agent;
}

// --- Уве (300 000 ms) -------------------------------------------------------

describe('per-NPC personal cooldown (R2D-11)', () => {
  it('rejects Уве within 300 000 ms of last conversation', () => {
    const game = makeFakeGame();
    // p:1 = NPC agent, p:2 = other participant (distinct, not self)
    const npcId = 'p:1';
    const otherId = 'p:2';
    game.world.players.set(npcId, new Player({
      id: parseGameId('players', npcId),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    }));
    game.world.players.set(otherId, new Player({
      id: parseGameId('players', otherId),
      lastInput: 0,
      position: { x: 6, y: 5 },
      facing: { dx: -1, dy: 0 },
      speed: 0,
    }));
    game.playerDescriptions.set(npcId, { name: 'Уве' });
    makeAgent(game, npcId, 0); // lastConversation = 0

    const npc = game.world.players.get(npcId)!;
    const other = game.world.players.get(otherId)!;

    // Boundary: rejected at lastConversation + N - 1 = 299 999
    const result = Conversation.start(game as any, 299_999, other, npc);
    expect(result).toEqual({ error: 'Уве не расположен(а) к разговору — попробуйте позже' });

    // Allowed at lastConversation + N + 1 = 300 001
    const ok = Conversation.start(game as any, 300_001, other, npc);
    expect(ok.error).toBeUndefined();
    expect(ok.conversationId).toBeDefined();
  });

  it('rejects Скарлетт within 60 000 ms of last conversation', () => {
    const game = makeFakeGame();
    const npcId = 'p:1';
    const otherId = 'p:2';
    game.world.players.set(npcId, new Player({
      id: parseGameId('players', npcId),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    }));
    game.world.players.set(otherId, new Player({
      id: parseGameId('players', otherId),
      lastInput: 0,
      position: { x: 6, y: 5 },
      facing: { dx: -1, dy: 0 },
      speed: 0,
    }));
    game.playerDescriptions.set(npcId, { name: 'Скарлетт' });
    makeAgent(game, npcId, 0);

    const npc = game.world.players.get(npcId)!;
    const other = game.world.players.get(otherId)!;

    // Boundary: rejected at 59 999
    const result = Conversation.start(game as any, 59_999, other, npc);
    expect(result).toEqual({ error: 'Скарлетт не расположен(а) к разговору — попробуйте позже' });

    // Allowed at 60 001
    const ok = Conversation.start(game as any, 60_001, other, npc);
    expect(ok.error).toBeUndefined();
    expect(ok.conversationId).toBeDefined();
  });

  it('rejects NPC with default cooldown (120 000 ms)', () => {
    const game = makeFakeGame();
    const npcId = 'p:1';
    const otherId = 'p:2';
    game.world.players.set(npcId, new Player({
      id: parseGameId('players', npcId),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    }));
    game.world.players.set(otherId, new Player({
      id: parseGameId('players', otherId),
      lastInput: 0,
      position: { x: 6, y: 5 },
      facing: { dx: -1, dy: 0 },
      speed: 0,
    }));
    game.playerDescriptions.set(npcId, { name: 'Амели' });
    makeAgent(game, npcId, 0);

    const npc = game.world.players.get(npcId)!;
    const other = game.world.players.get(otherId)!;

    // Boundary: rejected at 119 999
    const result = Conversation.start(game as any, 119_999, other, npc);
    expect(result).toEqual({ error: 'Амели не расположен(а) к разговору — попробуйте позже' });

    // Allowed at 120 001
    const ok = Conversation.start(game as any, 120_001, other, npc);
    expect(ok.error).toBeUndefined();
    expect(ok.conversationId).toBeDefined();
  });

  // --- human + NPC interaction ----------------------------------------------

  it('rejects when human invites NPC that is in personal cooldown', () => {
    const game = makeFakeGame();
    const humanId = 'p:1';
    const npcId = 'p:2';

    game.world.players.set(humanId, new Player({
      id: parseGameId('players', humanId),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      human: 'test-human',
    }));
    game.world.players.set(npcId, new Player({
      id: parseGameId('players', npcId),
      lastInput: 0,
      position: { x: 6, y: 5 },
      facing: { dx: -1, dy: 0 },
      speed: 0,
    }));
    game.playerDescriptions.set(npcId, { name: 'Уве' });
    makeAgent(game, npcId, 0); // NPC in cooldown

    const human = game.world.players.get(humanId)!;
    const npc = game.world.players.get(npcId)!;

    // NPC in cooldown — rejected (boundary: 299 999 < 300 000)
    const result = Conversation.start(game as any, 299_999, human, npc);
    expect(result).toEqual({ error: 'Уве не расположен(а) к разговору — попробуйте позже' });
  });

  it('human–human: no personal cooldown applied', () => {
    const game = makeFakeGame();
    const aliceId = 'p:1';
    const bobId = 'p:2';

    game.world.players.set(aliceId, new Player({
      id: parseGameId('players', aliceId),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      human: 'test-alice',
    }));
    game.world.players.set(bobId, new Player({
      id: parseGameId('players', bobId),
      lastInput: 0,
      position: { x: 6, y: 5 },
      facing: { dx: -1, dy: 0 },
      speed: 0,
      human: 'test-bob',
    }));
    // No agents, no playerDescriptions — humans have no personal cooldown.

    const alice = game.world.players.get(aliceId)!;
    const bob = game.world.players.get(bobId)!;

    const result = Conversation.start(game as any, 0, alice, bob);
    expect(result.conversationId).toBeDefined();
    expect(result.error).toBeUndefined();
  });

  it('invitee in cooldown: NPC initiating toward a player', () => {
    const game = makeFakeGame();
    const bobId = 'p:1';
    const aliceId = 'p:2';

    game.world.players.set(bobId, new Player({
      id: parseGameId('players', bobId),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    }));
    game.world.players.set(aliceId, new Player({
      id: parseGameId('players', aliceId),
      lastInput: 0,
      position: { x: 6, y: 5 },
      facing: { dx: -1, dy: 0 },
      speed: 0,
    }));
    game.playerDescriptions.set(bobId, { name: 'Уве' });
    makeAgent(game, bobId, 0); // Уве in cooldown

    const bob = game.world.players.get(bobId)!;
    const alice = game.world.players.get(aliceId)!;

    // Bob (invitee) is in cooldown — even if Bob initiates, Alice cannot start
    // because the invitee cooldown is checked too.
    // Boundary: 299 999 < 300 000
    const result = Conversation.start(game as any, 299_999, bob, alice);
    expect(result).toEqual({ error: 'Уве не расположен(а) к разговору — попробуйте позже' });
  });

  it('agent without name falls back to default cooldown', () => {
    const game = makeFakeGame();
    const npcId = 'p:1';
    const otherId = 'p:2';
    game.world.players.set(npcId, new Player({
      id: parseGameId('players', npcId),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    }));
    game.world.players.set(otherId, new Player({
      id: parseGameId('players', otherId),
      lastInput: 0,
      position: { x: 6, y: 5 },
      facing: { dx: -1, dy: 0 },
      speed: 0,
    }));
    // No entry in playerDescriptions — name is undefined.
    makeAgent(game, npcId, 0);

    const npc = game.world.players.get(npcId)!;
    const other = game.world.players.get(otherId)!;

    // Boundary: rejected at 119 999 (default 120 000 cooldown)
    const result = Conversation.start(game as any, 119_999, other, npc);
    expect(result).toEqual({ error: 'p:1 не расположен(а) к разговору — попробуйте позже' });

    // Allowed at 120 001
    const ok = Conversation.start(game as any, 120_001, other, npc);
    expect(ok.error).toBeUndefined();
    expect(ok.conversationId).toBeDefined();
  });
});

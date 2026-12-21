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

// --- Боб (300 000 ms) -------------------------------------------------------

describe('per-NPC personal cooldown (R2D-11)', () => {
  it('rejects Боб within 300 000 ms of last conversation', () => {
    const game = makeFakeGame();
    const bobId = 'players:bob';
    game.world.players.set(bobId, new Player({
      id: parseGameId('players', bobId),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    }));
    game.playerDescriptions.set(bobId, { name: 'Боб' });
    makeAgent(game, bobId, 0); // lastConversation = 0

    const result = Conversation.start(game as any, 299_999, game.world.players.get(bobId)!, game.world.players.get(bobId)!);
    expect(result).toEqual({ error: 'Боб не расположен(а) к разговору — попробуйте позже' });

    const ok = Conversation.start(game as any, 300_001, game.world.players.get(bobId)!, game.world.players.get(bobId)!);
    expect(ok.error).toBeUndefined();
    expect(ok.conversationId).toBeDefined();
  });

  it('rejects Стелла within 60 000 ms of last conversation', () => {
    const game = makeFakeGame();
    const stellaId = 'players:stella';
    game.world.players.set(stellaId, new Player({
      id: parseGameId('players', stellaId),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    }));
    game.playerDescriptions.set(stellaId, { name: 'Стелла' });
    makeAgent(game, stellaId, 0);

    const result = Conversation.start(game as any, 59_999, game.world.players.get(stellaId)!, game.world.players.get(stellaId)!);
    expect(result).toEqual({ error: 'Стелла не расположен(а) к разговору — попробуйте позже' });

    const ok = Conversation.start(game as any, 60_001, game.world.players.get(stellaId)!, game.world.players.get(stellaId)!);
    expect(ok.error).toBeUndefined();
    expect(ok.conversationId).toBeDefined();
  });

  it('rejects NPC with default cooldown (120 000 ms)', () => {
    const game = makeFakeGame();
    const luckyId = 'players:lucky';
    game.world.players.set(luckyId, new Player({
      id: parseGameId('players', luckyId),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    }));
    game.playerDescriptions.set(luckyId, { name: 'Лаки' });
    makeAgent(game, luckyId, 0);

    const result = Conversation.start(game as any, 119_999, game.world.players.get(luckyId)!, game.world.players.get(luckyId)!);
    expect(result).toEqual({ error: 'Лаки не расположен(а) к разговору — попробуйте позже' });

    const ok = Conversation.start(game as any, 120_001, game.world.players.get(luckyId)!, game.world.players.get(luckyId)!);
    expect(ok.error).toBeUndefined();
    expect(ok.conversationId).toBeDefined();
  });

  // --- human + NPC interaction ----------------------------------------------

  it('rejects when human invites NPC that is in personal cooldown', () => {
    const game = makeFakeGame();
    const humanId = 'players:alice';
    const npcId = 'players:bob';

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
    game.playerDescriptions.set(npcId, { name: 'Боб' });
    makeAgent(game, npcId, 0); // NPC in cooldown

    const human = game.world.players.get(humanId)!;
    const npc = game.world.players.get(npcId)!;

    const result = Conversation.start(game as any, 300_000, human, npc);
    expect(result).toEqual({ error: 'Боб не расположен(а) к разговору — попробуйте позже' });
  });

  it('human–human: no personal cooldown applied', () => {
    const game = makeFakeGame();
    const aliceId = 'players:alice';
    const bobId = 'players:bob';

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
    const bobId = 'players:bob';
    const aliceId = 'players:alice';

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
    game.playerDescriptions.set(bobId, { name: 'Боб' });
    makeAgent(game, bobId, 0); // Боб in cooldown

    const bob = game.world.players.get(bobId)!;
    const alice = game.world.players.get(aliceId)!;

    // Bob (invitee) is in cooldown, so even if Bob initiates, Alice cannot
    // join — the invitee cooldown is checked too.
    const result = Conversation.start(game as any, 299_999, bob, alice);
    expect(result).toEqual({ error: 'Боб не расположен(а) к разговору — попробуйте позже' });
  });

  it('agent without name falls back to default cooldown', () => {
    const game = makeFakeGame();
    const npcId = 'players:unknown';
    game.world.players.set(npcId, new Player({
      id: parseGameId('players', npcId),
      lastInput: 0,
      position: { x: 5, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    }));
    // No entry in playerDescriptions — name is undefined.
    makeAgent(game, npcId, 0);

    const npc = game.world.players.get(npcId)!;

    const result = Conversation.start(game as any, 119_999, npc, npc);
    expect(result).toEqual({ error: 'unknown не расположен(а) к разговору — попробуйте позже' });

    const ok = Conversation.start(game as any, 120_001, npc, npc);
    expect(ok.error).toBeUndefined();
    expect(ok.conversationId).toBeDefined();
  });
});

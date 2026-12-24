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
  worldMap: any = {
    getZoneAt: () => undefined,
    isNearZoneKind: () => false,
    serialize: () => ({ width: 60, height: 40, tileSetUrl: '', tileSetDimX: 1, tileSetDimY: 1, tileDim: 16, bgTiles: [], objectTiles: [], animatedSprites: [], zones: [] }),
  };
  ops: any[] = [];
  inputs: any[] = [];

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
    return null as any;
  }
  scheduleOperation(name: string, args: any) { this.ops.push({ name, args }); }
  allocId(type: string) { return `${type}:1`; }
  tick(_now: number) { /* noop */ }
  async saveStep(_ctx: any, _update: any) { /* noop */ }
}

function setupConversation(plan?: any) {
  const game = new FakeGame();
  const player = new Player({ id: 'p:1', lastInput: 0, position: { x: 2, y: 2 }, facing: { dx: 1, dy: 0 }, speed: 0 } as any);
  const other = new Player({ id: 'p:2', lastInput: 0, position: { x: 3, y: 2 }, facing: { dx: 1, dy: 0 }, speed: 0 } as any);
  game.world.players.set(player.id, player);
  game.world.players.set(other.id, other);
  let accepted = 0;
  let rejected = 0;
  const conversation: any = {
    id: 'c:1',
    participants: new Map([
      ['p:1', { status: { kind: 'invited', invited: 1000 } }],
      ['p:2', { status: { kind: 'participating', started: 1000 } }],
    ]),
    acceptInvite: () => { accepted += 1; },
    rejectInvite: () => { rejected += 1; },
  };
  game.world.playerConversation = (p: any) => (p.id === 'p:1' ? conversation : undefined);
  (game as any).playerDescriptions = new Map([['p:2', { name: 'Лаки' }]]);
  const agent = new Agent({
    id: 'a:1' as any,
    playerId: 'p:1',
    ...(plan ? { plan: JSON.stringify(plan) } : {}),
  } as any);
  return { game, player, agent, conversation, getAccepted: () => accepted, getRejected: () => rejected };
}

describe('Conversation invite is agent decision (R2D-19/20)', () => {
  it('no deterministic accept: invited agent gets a decision operation with conversationInvite', () => {
    const { game, agent, getAccepted, getRejected } = setupConversation();
    agent.tick(game as any, 1000);
    expect(getAccepted()).toBe(0);
    expect(getRejected()).toBe(0);
    expect(game.ops).toHaveLength(1);
    expect(game.ops[0].name).toBe('agentDoSomething');
    expect(game.ops[0].args.conversationInvite).toEqual({ playerId: 'p:2', name: 'Лаки' });
  });

  it('talk_accept accepts the conversation and clears plan/pathfinding', () => {
    const { game, agent, getAccepted, getRejected } = setupConversation([{ type: 'talk_accept' }]);
    agent.tick(game as any, 1000);
    expect(getAccepted()).toBe(1);
    expect(getRejected()).toBe(0);
    expect(agent.plan).toBeUndefined();
    expect(agent.approach).toBeUndefined();
  });

  it('talk_decline rejects the conversation', () => {
    const { game, agent, getAccepted, getRejected } = setupConversation([{ type: 'talk_decline' }]);
    agent.tick(game as any, 1000);
    expect(getAccepted()).toBe(0);
    expect(getRejected()).toBe(1);
  });

  it('talk_decline after a leading record_thought still rejects (24.12.2026: answer was lost with the plan)', () => {
    const { game, agent, getAccepted, getRejected } = setupConversation([
      { type: 'record_thought', text: 'Опять этот Гриша лезет болтать. Не до него сейчас.' },
      { type: 'talk_decline' },
      { type: 'activity', index: 0 },
    ]);
    agent.tick(game as any, 1000); // skip thought, keep the answer in plan
    expect(getRejected()).toBe(0);
    expect(agent.plan).toContain('talk_decline');
    agent.tick(game as any, 1032); // execute decline
    expect(getAccepted()).toBe(0);
    expect(getRejected()).toBe(1);
    expect(agent.plan).toBeUndefined();
  });

  it('talk_accept after record_thought + wait is still executed once the answer is reached', () => {
    const { game, agent, getAccepted, getRejected } = setupConversation([
      { type: 'record_thought', text: 'Ладно, поговорю.' },
      { type: 'wait', seconds: 1 },
      { type: 'talk_accept' },
    ]);
    agent.tick(game as any, 1000);
    agent.tick(game as any, 1032);
    expect(getAccepted()).toBe(0);
    agent.tick(game as any, 1064);
    expect(getAccepted()).toBe(1);
    expect(getRejected()).toBe(0);
    expect(agent.plan).toBeUndefined();
  });

  it('old non-answer plan is dropped and decision starts; incoming trade invite interrupts walking', () => {
    const { game, player, agent } = setupConversation([{ type: 'move', x: 5, y: 5 }]);
    player.pathfinding = { destination: { x: 5, y: 5 }, started: 1, state: { kind: 'needsPath' } } as any;
    agent.approach = JSON.stringify({ label: 'грядка', action: 'plant_seed', x: 14, y: 32, startedAt: 1 });
    agent.tick(game as any, 1000);
    expect(player.pathfinding).toBeUndefined();
    expect(agent.approach).toBeUndefined();
    expect(game.ops.some((o) => o.name === 'agentDoSomething')).toBe(true);
  });
});

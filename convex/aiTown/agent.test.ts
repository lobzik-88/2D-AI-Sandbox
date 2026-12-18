import { Agent, serializedAgent } from './agent';
import { parseGameId } from './ids';

// ---------------------------------------------------------------------------
// Agent — plan field
// ---------------------------------------------------------------------------

describe('Agent plan field', () => {
  it('serializes with plan when provided', () => {
    const plan = JSON.stringify([{ type: 'wait', seconds: 3 }]);
    const agent = new Agent({
      id: parseGameId('agents', 'a:1'),
      playerId: parseGameId('players', 'p:1'),
      inProgressOperation: undefined,
      lastConversation: undefined,
      lastInviteAttempt: undefined,
      plan,
    });
    const serialized = agent.serialize();
    expect(serialized.plan).toBe(plan);
    expect(agent.plan).toBe(plan);
  });

  it('serializes with plan undefined when not provided', () => {
    const agent = new Agent({
      id: parseGameId('agents', 'a:2'),
      playerId: parseGameId('players', 'p:2'),
      inProgressOperation: undefined,
      lastConversation: undefined,
      lastInviteAttempt: undefined,
    });
    const serialized = agent.serialize();
    expect(serialized.plan).toBe(undefined);
    expect(agent.plan).toBe(undefined);
  });

  it('serializedAgent schema accepts plan as optional string', () => {
    const schema = serializedAgent;
    expect(schema.plan).toBeDefined();
    // v.optional(v.string()) means it can be undefined or a string
    expect(schema.plan).not.toHaveProperty('of', 'number');
  });
});

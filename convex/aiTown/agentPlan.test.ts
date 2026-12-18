import {
  serializePlan,
  parseStoredPlan,
  shiftPlan,
  describeAction,
} from './agentPlan';
import { MAX_ACTIONS_PER_PLAN } from './agentActions';
import type { AgentAction } from './agentActions';

// ---------------------------------------------------------------------------
// serializePlan
// ---------------------------------------------------------------------------

describe('serializePlan', () => {
  it('serializes a plan to JSON', () => {
    const plan: AgentAction[] = [
      { type: 'wait', seconds: 3 },
      { type: 'move', x: 10, y: 20 },
    ];
    expect(serializePlan(plan)).toBe(
      JSON.stringify(plan),
    );
  });

  it('caps at MAX_ACTIONS_PER_PLAN', () => {
    const plan: AgentAction[] = Array.from({ length: 10 }, () => ({
      type: 'wait',
      seconds: 1,
    }));
    const result = JSON.parse(serializePlan(plan));
    expect(result).toHaveLength(MAX_ACTIONS_PER_PLAN);
  });
});

// ---------------------------------------------------------------------------
// parseStoredPlan — round-trip
// ---------------------------------------------------------------------------

describe('parseStoredPlan — round-trip', () => {
  it('round-trips a 2-action plan (wait + move)', () => {
    const plan: AgentAction[] = [
      { type: 'wait', seconds: 5 },
      { type: 'move', x: 7, y: 14 },
    ];
    const raw = serializePlan(plan);
    expect(parseStoredPlan(raw)).toEqual(plan);
  });
});

// ---------------------------------------------------------------------------
// parseStoredPlan — garbage input
// ---------------------------------------------------------------------------

describe('parseStoredPlan — garbage input', () => {
  const garbage = ['', '{}', '[1,2]', 'not json'];

  for (const g of garbage) {
    it(`returns [] for "${g}"`, () => {
      expect(parseStoredPlan(g)).toEqual([]);
    });
  }

  it('returns [] for undefined', () => {
    expect(parseStoredPlan(undefined)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// parseStoredPlan — known vs unknown types
// ---------------------------------------------------------------------------

describe('parseStoredPlan — type filtering', () => {
  it('drops unknown type entries, keeps valid ones', () => {
    const raw = JSON.stringify([
      { type: 'wait', seconds: 2 },
      { type: 'fly', speed: 10 },
      { type: 'move', x: 1, y: 2 },
    ]);
    expect(parseStoredPlan(raw)).toEqual([
      { type: 'wait', seconds: 2 },
      { type: 'move', x: 1, y: 2 },
    ]);
  });

  it('6 actions → 4 kept (MAX_ACTIONS_PER_PLAN cap)', () => {
    const raw = JSON.stringify([
      { type: 'wait', seconds: 1 },
      { type: 'wait', seconds: 1 },
      { type: 'wait', seconds: 1 },
      { type: 'wait', seconds: 1 },
      { type: 'wait', seconds: 1 },
      { type: 'wait', seconds: 1 },
    ]);
    expect(parseStoredPlan(raw)).toHaveLength(MAX_ACTIONS_PER_PLAN);
  });

  it('non-array entries are skipped', () => {
    const raw = JSON.stringify([42, 'hello', null, { type: 'wait', seconds: 1 }]);
    expect(parseStoredPlan(raw)).toEqual([{ type: 'wait', seconds: 1 }]);
  });
});

// ---------------------------------------------------------------------------
// shiftPlan
// ---------------------------------------------------------------------------

describe('shiftPlan', () => {
  it('returns first action and rest for a 2-action plan', () => {
    const plan: AgentAction[] = [
      { type: 'wait', seconds: 3 },
      { type: 'move', x: 5, y: 5 },
    ];
    const result = shiftPlan(plan);
    expect(result).toBeDefined();
    expect(result!.action).toEqual({ type: 'wait', seconds: 3 });
    expect(result!.rest).toHaveLength(1);
    expect(result!.rest[0]).toEqual({ type: 'move', x: 5, y: 5 });
  });

  it('returns undefined for an empty plan', () => {
    expect(shiftPlan([])).toBeUndefined();
  });

  it('returns single action and empty rest for a 1-action plan', () => {
    const plan: AgentAction[] = [{ type: 'drop', itemType: 'gold' }];
    const result = shiftPlan(plan);
    expect(result).toBeDefined();
    expect(result!.action).toEqual({ type: 'drop', itemType: 'gold' });
    expect(result!.rest).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// describeAction
// ---------------------------------------------------------------------------

describe('describeAction', () => {
  it('wait → ждёт', () => {
    expect(describeAction({ type: 'wait', seconds: 5 })).toBe('ждёт');
  });

  it('move → идёт к (x, y)', () => {
    expect(describeAction({ type: 'move', x: 12, y: 34 })).toBe('идёт к (12, 34)');
  });

  it('pick_up → подбирает предмет', () => {
    expect(describeAction({ type: 'pick_up', itemId: 'bread' })).toBe(
      'подбирает предмет',
    );
  });

  it('drop → выбрасывает itemType', () => {
    expect(describeAction({ type: 'drop', itemType: 'gold' })).toBe(
      'выбрасывает gold',
    );
  });

  it('record_thought → first 60 chars', () => {
    const longText = 'a'.repeat(100);
    expect(describeAction({ type: 'record_thought', text: longText })).toBe(
      'a'.repeat(60),
    );
  });

  it('record_thought short text unchanged', () => {
    expect(describeAction({ type: 'record_thought', text: 'hi' })).toBe('hi');
  });

  it('all 5 action types return a non-empty string', () => {
    const actions: AgentAction[] = [
      { type: 'wait', seconds: 1 },
      { type: 'move', x: 0, y: 0 },
      { type: 'pick_up', itemId: 'x' },
      { type: 'drop', itemType: 'y' },
      { type: 'record_thought', text: 'z' },
    ];
    for (const a of actions) {
      const label = describeAction(a);
      expect(typeof label).toBe('string');
      expect(label.length).toBeGreaterThan(0);
    }
  });
});

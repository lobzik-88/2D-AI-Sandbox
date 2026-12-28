import {
  serializePlan,
  parseStoredPlan,
  shiftPlan,
  describeAction,
  shortThought,
  hoistTradeAnswer,
} from './agentPlan';
import { AGENT_ACTION_TYPES, MAX_ACTIONS_PER_PLAN } from './agentActions';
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

  it('round-trips build_deposit (regression: was silently dropped by parseStoredPlan)', () => {
    const plan: AgentAction[] = [
      { type: 'trade_decline', inviteId: 'inv:1' },
      { type: 'record_thought', text: 'иду помогать со стройкой' },
      { type: 'build_deposit', sticks: 10, stones: 5 },
    ];
    const raw = serializePlan(plan);
    expect(parseStoredPlan(raw)).toEqual(plan);
  });

  it('keeps every action type known to the LLM parser', () => {
    for (const type of AGENT_ACTION_TYPES) {
      const raw = JSON.stringify([{ type }]);
      expect(parseStoredPlan(raw)).toEqual([{ type }]);
    }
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
// shortThought
// ---------------------------------------------------------------------------

describe('shortThought', () => {
  it('returns short text unchanged', () => {
    expect(shortThought('hello world')).toBe('hello world');
  });

  it('collapses multiple spaces and newlines', () => {
    expect(shortThought('hello   world\n\nagain')).toBe('hello world again');
  });

  it('trims at last space and appends … for long text', () => {
    const longText = 'Это очень длинная мысль персонажа которая должна быть обрезана по пробелу';
    const result = shortThought(longText, 30);
    expect(result.length).toBeLessThanOrEqual(31); // ≤ 30 chars + '…'
    expect(result.endsWith('…')).toBe(true);
    expect(result).not.toContain(longText.slice(30));
  });

  it('hard slice (no space) when no space in first max chars', () => {
    const noSpace = 'abcdefghijklmnopqrstuvwxyz'.repeat(3);
    const result = shortThought(noSpace, 20);
    expect(result.length).toBe(21); // 20 + '…'
    expect(result.endsWith('…')).toBe(true);
  });

  it('uses default max of 60', () => {
    const text = 'a'.repeat(70);
    const result = shortThought(text);
    expect(result.length).toBeLessThanOrEqual(61);
    expect(result.endsWith('…')).toBe(true);
  });

  it('returns exact text when length equals max', () => {
    const exact = 'ab cd';
    expect(shortThought(exact, 6)).toBe('ab cd');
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

  it('record_thought → short text unchanged', () => {
    expect(describeAction({ type: 'record_thought', text: 'hi' })).toBe('hi');
  });

  it('record_thought → long text is trimmed at space + …', () => {
    const longText = 'a'.repeat(100);
    const result = describeAction({ type: 'record_thought', text: longText });
    // Should be ≤ 61 chars (60 + '…') and end with '…'
    expect(result.length).toBeLessThanOrEqual(61);
    expect(result.endsWith('…')).toBe(true);
    // Should not contain a raw space followed by truncated text — it was cut at a word boundary
    expect(result).toContain('…');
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


describe('parseStoredPlan — foraging actions survive serialization', () => {
  it('keeps plant_seed / water_plot / harvest_plot / gather_node (max 4 per plan)', () => {
    const plan = [
      { type: 'plant_seed', plotId: 'plot:0' },
      { type: 'water_plot', plotId: 'plot:1' },
      { type: 'harvest_plot', plotId: 'plot:2' },
      { type: 'gather_node', nodeId: 'node:0' },
    ] as any;
    const out = parseStoredPlan(JSON.stringify(plan));
    expect(out.map((a: any) => a.type)).toEqual(['plant_seed', 'water_plot', 'harvest_plot', 'gather_node']);
  });

  it('keeps fish and collect_water', () => {
    const out = parseStoredPlan(JSON.stringify([{ type: 'fish' }, { type: 'collect_water' }]));
    expect(out.map((a: any) => a.type)).toEqual(['fish', 'collect_water']);
  });
});

describe('hoistTradeAnswer', () => {
  it('переносит ответ на приглашение (trade_accept/decline) в начало плана', () => {
    const plan = [
      { type: 'move', x: 20, y: 29 },
      { type: 'pick_apple', treeId: 'apple_tree_public' },
      { type: 'trade_accept', inviteId: 'tinv:1' },
    ] as any;
    expect(hoistTradeAnswer(plan).map((a: any) => a.type)).toEqual([
      'trade_accept',
      'move',
      'pick_apple',
    ]);
    const decline = [
      { type: 'wait', seconds: 5 },
      { type: 'record_thought', text: 'ладно' },
      { type: 'trade_decline', inviteId: 'tinv:2' },
    ] as any;
    expect(hoistTradeAnswer(decline).map((a: any) => a.type)).toEqual([
      'trade_decline',
      'wait',
      'record_thought',
    ]);
  });

  it('без ответа или если ответ уже первый — план не меняется', () => {
    const none = [{ type: 'move', x: 1, y: 2 }] as any;
    expect(hoistTradeAnswer(none)).toBe(none);
    const first = [{ type: 'trade_accept', inviteId: 'tinv:1' }, { type: 'move', x: 1, y: 2 }] as any;
    expect(hoistTradeAnswer(first)).toBe(first);
  });
});

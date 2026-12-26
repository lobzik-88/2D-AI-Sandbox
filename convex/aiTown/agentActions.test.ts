import {
  parseAgentActions,
  validateAgentAction,
  validateAgentActions,
  MAX_ACTIONS_PER_PLAN,
  type AgentAction,
  activityAvailable,
  type ActivitySelf,
} from './agentActions';
import type { AgentPerception } from './perception';
import { ACTIVITIES } from '../constants';

// ---------------------------------------------------------------------------
// Helper: build a minimal perception snapshot
// ---------------------------------------------------------------------------

function makePerception(
  overrides: { self?: Partial<AgentPerception['self']>; visible?: Partial<AgentPerception['visible']>; map?: Partial<AgentPerception['map']>; myTrades?: AgentPerception['myTrades']; tradeInvites?: AgentPerception['tradeInvites']; shops?: AgentPerception['shops']; lands?: AgentPerception['lands'] } = {},
): AgentPerception {
  const baseSelf: AgentPerception['self'] = {
    id: 'p:1',
    position: { x: 15, y: 30 },
    zoneId: undefined,
    activity: undefined,
    inventory: { bread: 2, apple: 1 },
    inventoryInfo: [],
    capsules: [],
    equipment: [],
    gold: 10,
    knownRecipes: [],
  };
  return {
    self: { ...baseSelf, ...overrides.self },
    map: { width: 60, height: 40, ...overrides.map },
    landmarks: [],
    visionRadius: 12,
    visible: {
      items: [
        { id: 'item-1', type: 'bread', name: 'Bread', emoji: '🍞', count: 1, distance: 0 },
        { id: 'item-2', type: 'apple', name: 'Apple', emoji: '🍎', count: 1, distance: 2.5 },
      ],
      agents: [],
      plots: [],
      nodes: [],
      appleTrees: [],
      ...overrides.visible,
    },
    myTrades: overrides.myTrades ?? [],
    tradeInvites: overrides.tradeInvites ?? [],
    shops: overrides.shops ?? [],
    lands: overrides.lands,
  } as AgentPerception;
}

// ===========================================================================
// parseAgentActions — unit tests
// ===========================================================================

describe('parseAgentActions', () => {
  it(`MAX_ACTIONS_PER_PLAN is ${MAX_ACTIONS_PER_PLAN}`, () => {
    expect(MAX_ACTIONS_PER_PLAN).toBe(4);
  });

  it('parses a bare JSON array', () => {
    const raw = JSON.stringify([
      { type: 'move', x: 10, y: 20 },
      { type: 'wait', seconds: 5 },
    ]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([
      { type: 'move', x: 10, y: 20 },
      { type: 'wait', seconds: 5 },
    ]);
  });

  it('parses { "actions": [...] }', () => {
    const raw = JSON.stringify({ actions: [{ type: 'wait', seconds: 10 }] });
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'wait', seconds: 10 }]);
  });

  it('extracts JSON array from fenced code block', () => {
    const raw = '```\n[\n  {"type": "move", "x": 5, "y": 5}\n]\n```';
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'move', x: 5, y: 5 }]);
  });

  it('extracts JSON from Russian prose', () => {
    const raw = 'Я вижу хлеб и хочу его взять. План действий: [{"type": "pick_up", "itemId": "item-1"}, {"type": "wait", "seconds": 3}] Затем я подожду.';
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([
      { type: 'pick_up', itemId: 'item-1' },
      { type: 'wait', seconds: 3 },
    ]);
  });

  it('garbage input → empty actions + error', () => {
    const result = parseAgentActions('hello world!');
    expect(result.actions).toEqual([]);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('bad entries are skipped with error, good ones kept', () => {
    const raw = JSON.stringify([
      { type: 'move', x: 1, y: 2 },
      { type: 'wait', seconds: -1 },
      { type: 'move', x: 3, y: 4 },
    ]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBe(1);
    expect(result.actions).toHaveLength(2);
    expect(result.actions[0]).toEqual({ type: 'move', x: 1, y: 2 });
    expect(result.actions[1]).toEqual({ type: 'move', x: 3, y: 4 });
  });

  it('unknown type → error and skip', () => {
    const raw = JSON.stringify([{ type: 'teleport', x: 99, y: 99 }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBe(1);
    expect(result.actions).toEqual([]);
  });

  it('5 valid entries → first 4 kept + "too many" error', () => {
    const entries = Array.from({ length: 5 }, (_, i) => ({ type: 'wait', seconds: 1 + i }));
    const raw = JSON.stringify(entries);
    const result = parseAgentActions(raw);
    expect(result.actions).toHaveLength(4);
    expect(result.errors).toContainEqual(expect.stringContaining('too many actions'));
  });

  it('bad fields per type', () => {
    const cases = [
      { input: { type: 'wait', seconds: 0 }, expectErr: true },
      { input: { type: 'wait', seconds: 61 }, expectErr: true },
      { input: { type: 'wait', seconds: NaN }, expectErr: true },
      { input: { type: 'move', x: 5.5, y: 5 }, expectErr: false }, // move allows non-integers in parse
      { input: { type: 'pick_up', itemId: '' }, expectErr: true },
      { input: { type: 'drop', itemType: '' }, expectErr: true },
      { input: { type: 'equip', itemType: '' }, expectErr: true },
      { input: { type: 'unequip', slot: '' }, expectErr: true },
      { input: { type: 'record_thought', text: '' }, expectErr: true },
      { input: { type: 'record_thought', text: 'x'.repeat(301) }, expectErr: true },
    ];

    for (const c of cases) {
      const raw = JSON.stringify([c.input]);
      const result = parseAgentActions(raw);
      if (c.expectErr) {
        expect(result.errors.length).toBeGreaterThanOrEqual(1);
        expect(result.actions).toEqual([]);
      } else {
        // non-integer move coords are accepted by parser
        expect(result.errors).toEqual([]);
      }
    }
  });
});

// ===========================================================================
// validateAgentAction — unit tests
// ===========================================================================

describe('validateAgentAction', () => {
  const perception = makePerception();

  it('wait 1..60 ok', () => {
    expect(validateAgentAction({ type: 'wait', seconds: 1 }, perception)).toBeUndefined();
    expect(validateAgentAction({ type: 'wait', seconds: 60 }, perception)).toBeUndefined();
  });

  it('wait 0 or 61 → error', () => {
    expect(validateAgentAction({ type: 'wait', seconds: 0 }, perception)).toBeDefined();
    expect(validateAgentAction({ type: 'wait', seconds: 61 }, perception)).toBeDefined();
  });

  it('move (5,5) ok', () => {
    expect(validateAgentAction({ type: 'move', x: 5, y: 5 }, perception)).toBeUndefined();
  });

  it('move (64,5) out of bounds → error', () => {
    const reason = validateAgentAction({ type: 'move', x: 64, y: 5 }, perception);
    expect(reason).toBeDefined();
    expect(reason).toContain('out of bounds');
  });

  it('move (5.5, 5) non-integer → error', () => {
    const reason = validateAgentAction({ type: 'move', x: 5.5, y: 5 }, perception);
    expect(reason).toBeDefined();
    expect(reason).toContain('integer tile coordinates');
  });

  it('move negative → error', () => {
    const reason = validateAgentAction({ type: 'move', x: -1, y: 0 }, perception);
    expect(reason).toBeDefined();
    expect(reason).toContain('out of bounds');
  });

  it('pick_up visible item id → ok', () => {
    expect(validateAgentAction({ type: 'pick_up', itemId: 'item-1' }, perception)).toBeUndefined();
  });

  it('pick_up unknown id → error', () => {
    const reason = validateAgentAction({ type: 'pick_up', itemId: 'item-999' }, perception);
    expect(reason).toBeDefined();
    expect(reason).toContain('is not visible');
  });

  it('drop item in inventory → ok', () => {
    expect(validateAgentAction({ type: 'drop', itemType: 'bread' }, perception)).toBeUndefined();
    expect(validateAgentAction({ type: 'drop', itemType: 'apple' }, perception)).toBeUndefined();
  });

  it('drop item not in inventory → error', () => {
    const reason = validateAgentAction({ type: 'drop', itemType: 'sword' }, perception);
    expect(reason).toBeDefined();
    expect(reason).toContain("you don't have sword");
  });

  it('record_thought ok (≤ 300 chars)', () => {
    expect(validateAgentAction({ type: 'record_thought', text: 'hello' }, perception)).toBeUndefined();
    expect(validateAgentAction({ type: 'record_thought', text: 'x'.repeat(300) }, perception)).toBeUndefined();
  });

  it("record_thought '' → error", () => {
    const reason = validateAgentAction({ type: 'record_thought', text: '' }, perception);
    expect(reason).toBeDefined();
    expect(reason).toContain('non-empty');
  });

  it('record_thought 301 chars → error', () => {
    const reason = validateAgentAction({ type: 'record_thought', text: 'x'.repeat(301) }, perception);
    expect(reason).toBeDefined();
    expect(reason).toContain('≤ 300');
  });

  it('custom map bounds', () => {
    const small = makePerception({ map: { width: 10, height: 10 } });
    expect(validateAgentAction({ type: 'move', x: 9, y: 9 }, small)).toBeUndefined();
    expect(validateAgentAction({ type: 'move', x: 10, y: 0 }, small)).toBeDefined();
  });

  it('equip item in inventory → ok', () => {
    const p = makePerception({ self: { ...makePerception().self, inventory: { hammer_1: 1 } } });
    expect(validateAgentAction({ type: 'equip', itemType: 'hammer_1' }, p)).toBeUndefined();
  });

  it('equip non-equippable item → rejected; stick is equippable', () => {
    const p = makePerception({
      self: { ...makePerception().self, inventory: { bread: 1, stone: 1, stick: 1 } },
    });
    expect(validateAgentAction({ type: 'equip', itemType: 'bread' }, p)).toBe('item is not equippable');
    expect(validateAgentAction({ type: 'equip', itemType: 'stone' }, p)).toBe('item is not equippable');
    expect(validateAgentAction({ type: 'equip', itemType: 'stick' }, p)).toBeUndefined();
  });

  it('equip item not in inventory → rejected', () => {
    expect(validateAgentAction({ type: 'equip', itemType: 'sword' }, perception)).toBeDefined();
    expect(validateAgentAction({ type: 'equip', itemType: 'sword' }, perception)).toBe('item not in inventory');
  });

  it('unequip occupied slot → ok', () => {
    const p = makePerception({ self: { ...makePerception().self, equipment: [{ slot: 'rightHand', itemType: 'hammer', name: 'Молот', emoji: '🔨', description: '' }] } });
    expect(validateAgentAction({ type: 'unequip', slot: 'rightHand' }, p)).toBeUndefined();
  });

  it('unequip empty slot → rejected', () => {
    const p = makePerception({ self: { ...makePerception().self, equipment: [{ slot: 'rightHand', itemType: 'hammer', name: 'Молот', emoji: '🔨', description: '' }] } });
    const reason = validateAgentAction({ type: 'unequip', slot: 'hat' }, p);
    expect(reason).toBeDefined();
    expect(reason).toBe('slot is empty');
  });
});

// ===========================================================================
// validateAgentActions — unit tests
// ===========================================================================

describe('validateAgentActions', () => {
  const perception = makePerception();

  it('all valid → valid list, empty rejected', () => {
    const actions: AgentAction[] = [
      { type: 'wait', seconds: 1 },
      { type: 'move', x: 5, y: 5 },
    ];
    const result = validateAgentActions(actions, perception);
    expect(result.valid).toEqual(actions);
    expect(result.rejected).toEqual([]);
  });

  it('mix of valid and rejected', () => {
    const actions: AgentAction[] = [
      { type: 'move', x: 5, y: 5 },
      { type: 'pick_up', itemId: 'item-999' },
      { type: 'wait', seconds: 2 },
      { type: 'drop', itemType: 'sword' },
    ];
    const result = validateAgentActions(actions, perception);
    expect(result.valid).toHaveLength(2);
    expect(result.valid[0]).toEqual({ type: 'move', x: 5, y: 5 });
    expect(result.valid[1]).toEqual({ type: 'wait', seconds: 2 });
    expect(result.rejected).toHaveLength(2);
    expect(result.rejected[0].action).toEqual({ type: 'pick_up', itemId: 'item-999' });
    expect(result.rejected[0].reason).toContain('is not visible');
    expect(result.rejected[1].action).toEqual({ type: 'drop', itemType: 'sword' });
    expect(result.rejected[1].reason).toContain("you don't have");
  });

  it('all rejected', () => {
    const actions: AgentAction[] = [
      { type: 'move', x: 100, y: 100 },
      { type: 'pick_up', itemId: 'ghost' },
      { type: 'drop', itemType: 'nothing' },
    ];
    const result = validateAgentActions(actions, perception);
    expect(result.valid).toEqual([]);
    expect(result.rejected).toHaveLength(3);
  });
});

// ===========================================================================
// parseAgentActions — activity type
// ===========================================================================

describe('parseAgentActions — activity', () => {
  it('valid index 0 → ok', () => {
    const raw = JSON.stringify([{ type: 'activity', index: 0 }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'activity', index: 0 }]);
  });

  it('valid middle index → ok', () => {
    const raw = JSON.stringify([{ type: 'activity', index: 8 }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'activity', index: 8 }]);
  });

  it('index out of range (999) → error', () => {
    const raw = JSON.stringify([{ type: 'activity', index: 999 }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });

  it('index pointing to inactive entry → error', () => {
    const inactiveIdx = ACTIVITIES.findIndex((a) => a.active === false);
    expect(inactiveIdx).toBeGreaterThanOrEqual(0);
    const raw = JSON.stringify([{ type: 'activity', index: inactiveIdx }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });

  it('index not a number (string) → error', () => {
    const raw = JSON.stringify([{ type: 'activity', index: '0' }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });

  it('index is float → error', () => {
    const raw = JSON.stringify([{ type: 'activity', index: 0.5 }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });

  it('index negative → error', () => {
    const raw = JSON.stringify([{ type: 'activity', index: -1 }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });
});

// ===========================================================================
// activityAvailable — unit tests
// ===========================================================================

function makeSelf(overrides: Partial<ActivitySelf> = {}): ActivitySelf {
  return {
    zoneId: 'home',
    inventory: {},
    equipment: [],
    ...overrides,
  };
}

describe('activityAvailable', () => {
  it('no requires → available everywhere', () => {
    // index 1 "мечтает" has no requires → available everywhere
    expect(activityAvailable(1, makeSelf())).toBeUndefined();
  });

  it('inactive activity → rejected', () => {
    const inactiveIdx = ACTIVITIES.findIndex((a) => a.active === false);
    expect(inactiveIdx).toBeGreaterThanOrEqual(0);
    expect(activityAvailable(inactiveIdx, makeSelf())).toBeDefined();
    expect(activityAvailable(inactiveIdx, makeSelf())).toContain('inactive');
  });

  // Zone-based activities
  it('zone-only: "читает книгу" (0) requires library → rejected at home', () => {
    expect(activityAvailable(0, makeSelf({ zoneId: 'home' }))).toBeDefined();
    expect(activityAvailable(0, makeSelf({ zoneId: 'home' }))).toContain('requires zone');
  });

  it('zone-only: "читает книгу" (0) ok in library', () => {
    expect(activityAvailable(0, makeSelf({ zoneId: 'library' }))).toBeUndefined();
  });

  it('zone-only: "возится в огороде" (2) rejected outside garden', () => {
    expect(activityAvailable(2, makeSelf({ zoneId: 'home' }))).toBeDefined();
    expect(activityAvailable(2, makeSelf({ zoneId: 'home' }))).toContain('requires zone');
  });

  it('zone-only: "возится в огороде" (2) ok in garden', () => {
    expect(activityAvailable(2, makeSelf({ zoneId: 'garden' }))).toBeUndefined();
  });

  it('zone-only: "поливает грядки" (12) ok in garden', () => {
    expect(activityAvailable(12, makeSelf({ zoneId: 'garden' }))).toBeUndefined();
    expect(activityAvailable(12, makeSelf({ zoneId: 'home' }))).toBeDefined();
  });

  it('zone-only: "оценивает товар" (15) rejected outside shop', () => {
    expect(activityAvailable(15, makeSelf({ zoneId: 'home' }))).toBeDefined();
    expect(activityAvailable(15, makeSelf({ zoneId: 'shop' }))).toBeUndefined();
  });

  it('zone-only: "торгуется" (16) rejected outside shop', () => {
    expect(activityAvailable(16, makeSelf({ zoneId: 'home' }))).toBeDefined();
    expect(activityAvailable(16, makeSelf({ zoneId: 'shop' }))).toBeUndefined();
  });

  it('zone-only: "хлопочет у костра" (10) requires campfire', () => {
    expect(activityAvailable(10, makeSelf({ zoneId: 'campfire' }))).toBeUndefined();
    expect(activityAvailable(10, makeSelf({ zoneId: 'home' }))).toBeDefined();
  });

  it('zone-only: "мастерит" (4) ok in craft', () => {
    expect(activityAvailable(4, makeSelf({ zoneId: 'craft' }))).toBeUndefined();
    expect(activityAvailable(4, makeSelf({ zoneId: 'home' }))).toBeDefined();
  });

  // Item-based activities
  it('item-only: "точит инструмент" (13) rejected without tool', () => {
    expect(activityAvailable(13, makeSelf({ inventory: {}, equipment: [] }))).toBeDefined();
    expect(activityAvailable(13, makeSelf({ inventory: {}, equipment: [] }))).toContain('requires item');
  });

  it('item-only: "точит инструмент" (13) ok with hammer_1 in inventory', () => {
    expect(
      activityAvailable(13, makeSelf({ inventory: { hammer_1: 1 } })),
    ).toBeUndefined();
  });

  it('item-only: "точит инструмент" (13) ok with stone_knife_1 in equipment', () => {
    expect(
      activityAvailable(13, makeSelf({ equipment: [{ itemType: 'stone_knife_1' }] })),
    ).toBeUndefined();
  });

  it('item-only: "пишет в дневник" (3) requires diary', () => {
    expect(activityAvailable(3, makeSelf({ inventory: {} }))).toBeDefined();
    expect(activityAvailable(3, makeSelf({ inventory: { diary: 1 } }))).toBeUndefined();
  });

  // Zone + item activities
  it('zone+item: "возится с рассадой" (11) rejected outside garden', () => {
    expect(activityAvailable(11, makeSelf({ zoneId: 'home', inventory: { wheat_seeds: 1 } }))).toBeDefined();
  });

  it('zone+item: "возится с рассадой" (11) rejected in garden without seeds', () => {
    expect(activityAvailable(11, makeSelf({ zoneId: 'garden', inventory: {} }))).toBeDefined();
  });

  it('zone+item: "возится с рассадой" (11) ok in garden with wheat_seeds', () => {
    expect(
      activityAvailable(11, makeSelf({ zoneId: 'garden', inventory: { wheat_seeds: 1 } })),
    ).toBeUndefined();
  });

  it('zone+item: "месит тесто" (9) rejected in home without flour', () => {
    expect(activityAvailable(9, makeSelf({ zoneId: 'home', inventory: {} }))).toBeDefined();
  });

  it('zone+item: "месит тесто" (9) ok in home with flour', () => {
    expect(
      activityAvailable(9, makeSelf({ zoneId: 'home', inventory: { flour: 1 } })),
    ).toBeUndefined();
  });

  // No-zone-id should reject zone-required activities
  it('zone-required: undefined zoneId → rejected', () => {
    expect(activityAvailable(2, makeSelf({ zoneId: undefined }))).toBeDefined();
  });
});

// ===========================================================================
// validateAgentAction — activity with zones/items
// ===========================================================================

describe('validateAgentAction — activity requirements', () => {
  it('activity "читает книгу" (0) in library → ok', () => {
    const p = makePerception({ self: { zoneId: 'library' } });
    expect(validateAgentAction({ type: 'activity', index: 0 }, p)).toBeUndefined();
  });

  it('activity "читает книгу" (0) in home → rejected', () => {
    const p = makePerception({ self: { zoneId: 'home' } });
    const reason = validateAgentAction({ type: 'activity', index: 0 }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('requires zone');
  });

  it('activity "возится с рассадой" (11) outside garden → rejected', () => {
    const p = makePerception({ self: { zoneId: 'home' } });
    const reason = validateAgentAction({ type: 'activity', index: 11 }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('requires zone');
  });

  it('activity "возится с рассадой" (11) in garden without seeds → rejected', () => {
    const p = makePerception({ self: { zoneId: 'garden' } });
    const reason = validateAgentAction({ type: 'activity', index: 11 }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('requires item');
  });

  it('activity "возится с рассадой" (11) in garden with wheat_seeds → ok', () => {
    const p = makePerception({ self: { zoneId: 'garden', inventory: { wheat_seeds: 1 } } });
    expect(validateAgentAction({ type: 'activity', index: 11 }, p)).toBeUndefined();
  });

  it('activity "оценивает товар" (15) outside shop → rejected', () => {
    const p = makePerception({ self: { zoneId: 'home' } });
    const reason = validateAgentAction({ type: 'activity', index: 15 }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('requires zone');
  });

  it('activity "оценивает товар" (15) in shop → ok', () => {
    const p = makePerception({ self: { zoneId: 'shop' } });
    expect(validateAgentAction({ type: 'activity', index: 15 }, p)).toBeUndefined();
  });

  it('activity "точит инструмент" (13) without tool → rejected', () => {
    const p = makePerception({ self: { inventory: {} } });
    const reason = validateAgentAction({ type: 'activity', index: 13 }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('requires item');
  });

  it('activity "точит инструмент" (13) with hammer_1 in inventory → ok', () => {
    const p = makePerception({ self: { inventory: { hammer_1: 1 } } });
    expect(validateAgentAction({ type: 'activity', index: 13 }, p)).toBeUndefined();
  });

  it('activity "точит инструмент" (13) with hammer_1 in equipment → ok', () => {
    const p = makePerception({ self: { equipment: [{ slot: 'rightHand', itemType: 'hammer_1', name: 'hammer', emoji: '🔨', description: '' }] } });
    expect(validateAgentAction({ type: 'activity', index: 13 }, p)).toBeUndefined();
  });

  it('free activity "мечтает" (1) → available everywhere', () => {
    expect(validateAgentAction({ type: 'activity', index: 1 }, makePerception())).toBeUndefined();
    expect(validateAgentAction({ type: 'activity', index: 1 }, makePerception({ self: { zoneId: 'home' } }))).toBeUndefined();
    expect(validateAgentAction({ type: 'activity', index: 1 }, makePerception({ self: { zoneId: 'garden' } }))).toBeUndefined();
  });
});

// ===========================================================================
// parseAgentActions — equip / unequip
// ===========================================================================

describe('parseAgentActions — equip / unequip', () => {
  it('equip ok', () => {
    const raw = JSON.stringify([{ type: 'equip', itemType: 'hammer_1' }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'equip', itemType: 'hammer_1' }]);
  });

  it('unequip ok', () => {
    const raw = JSON.stringify([{ type: 'unequip', slot: 'rightHand' }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'unequip', slot: 'rightHand' }]);
  });

  it('unequip unknown slot → error and empty actions', () => {
    const raw = JSON.stringify([{ type: 'unequip', slot: 'tail' }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.errors[0]).toContain('unknown equipment slot');
    expect(result.actions).toEqual([]);
  });

  it('equip empty itemType → error', () => {
    const raw = JSON.stringify([{ type: 'equip', itemType: '' }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });
});

// ===========================================================================
// parseAgentActions — trade types
// ===========================================================================

describe('parseAgentActions — trade types', () => {
  it('trade_open ok', () => {
    const raw = JSON.stringify([{ type: 'trade_open', playerId: 'p:2' }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'trade_open', playerId: 'p:2' }]);
  });

  it('trade_open empty playerId → error', () => {
    const raw = JSON.stringify([{ type: 'trade_open', playerId: '' }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });

  it('trade_open missing playerId → error', () => {
    const raw = JSON.stringify([{ type: 'trade_open' }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });

  it('trade_offer ok (with items and gold)', () => {
    const raw = JSON.stringify([{ type: 'trade_offer', tradeId: 't:1', items: [{ itemType: 'bread', count: 2 }], gold: 5 }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'trade_offer', tradeId: 't:1', items: [{ itemType: 'bread', count: 2 }], gold: 5 }]);
  });

  it('trade_offer ok (empty items, zero gold)', () => {
    const raw = JSON.stringify([{ type: 'trade_offer', tradeId: 't:1', items: [], gold: 0 }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'trade_offer', tradeId: 't:1', items: [], gold: 0 }]);
  });

  it('trade_offer count 0 → error', () => {
    const raw = JSON.stringify([{ type: 'trade_offer', tradeId: 't:1', items: [{ itemType: 'bread', count: 0 }], gold: 0 }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });

  it('trade_offer fractional count → error', () => {
    const raw = JSON.stringify([{ type: 'trade_offer', tradeId: 't:1', items: [{ itemType: 'bread', count: 1.5 }], gold: 0 }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });

  it('trade_offer negative gold → error', () => {
    const raw = JSON.stringify([{ type: 'trade_offer', tradeId: 't:1', items: [], gold: -1 }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });

  it('trade_offer empty tradeId → error', () => {
    const raw = JSON.stringify([{ type: 'trade_offer', tradeId: '', items: [], gold: 0 }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });

  it('trade_offer empty itemType → error', () => {
    const raw = JSON.stringify([{ type: 'trade_offer', tradeId: 't:1', items: [{ itemType: '', count: 1 }], gold: 0 }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });

  it('trade_confirm ok (true)', () => {
    const raw = JSON.stringify([{ type: 'trade_confirm', tradeId: 't:1', confirmed: true }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'trade_confirm', tradeId: 't:1', confirmed: true }]);
  });

  it('trade_confirm ok (false)', () => {
    const raw = JSON.stringify([{ type: 'trade_confirm', tradeId: 't:1', confirmed: false }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'trade_confirm', tradeId: 't:1', confirmed: false }]);
  });

  it('trade_confirm missing tradeId → error', () => {
    const raw = JSON.stringify([{ type: 'trade_confirm', confirmed: true }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });

  it('trade_confirm confirmed not boolean → error', () => {
    const raw = JSON.stringify([{ type: 'trade_confirm', tradeId: 't:1', confirmed: 'yes' }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });

  it('trade_cancel ok', () => {
    const raw = JSON.stringify([{ type: 'trade_cancel', tradeId: 't:1' }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'trade_cancel', tradeId: 't:1' }]);
  });

  it('trade_cancel empty tradeId → error', () => {
    const raw = JSON.stringify([{ type: 'trade_cancel', tradeId: '' }]);
    const result = parseAgentActions(raw);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.actions).toEqual([]);
  });
});

// ===========================================================================
// validateAgentAction — trade types
// ===========================================================================

describe('validateAgentAction — trade types', () => {
  it('trade_open with visible agent → ok', () => {
    const perception = makePerception({
      visible: { items: [], agents: [{ id: 'p:2', name: 'Alice', position: { x: 10, y: 20 }, distance: 3 }], plots: [], nodes: [] },
    });
    expect(validateAgentAction({ type: 'trade_open', playerId: 'p:2' }, perception)).toBeUndefined();
  });

  it('trade_open with invisible agent → rejected', () => {
    const perception = makePerception({ visible: { items: [], agents: [], plots: [], nodes: [] } });
    const reason = validateAgentAction({ type: 'trade_open', playerId: 'p:99' }, perception);
    expect(reason).toBeDefined();
    expect(reason).toContain('is not visible');
  });

  it('trade_offer with known tradeId → ok', () => {
    const perception = makePerception({
      myTrades: [{
        id: 't:1',
        partnerId: 'p:2',
        myItems: [], myGold: 0,
        partnerItems: [], partnerGold: 0,
        myConfirmed: false, partnerConfirmed: false,
        kind: 'trade' as const,
        secondsLeft: 90,
      }],
    });
    expect(validateAgentAction({ type: 'trade_offer', tradeId: 't:1', items: [{ itemType: 'bread', count: 1 }], gold: 0 }, perception)).toBeUndefined();
  });

  it('trade_offer with unknown tradeId → rejected', () => {
    const perception = makePerception({ myTrades: [] });
    const reason = validateAgentAction({ type: 'trade_offer', tradeId: 't:999', items: [], gold: 0 }, perception);
    expect(reason).toBeDefined();
    expect(reason).toContain('unknown trade');
  });

  it('gift trade_offer with empty items/gold → rejected; with an item → ok', () => {
    const gift = {
      id: 't:gift', partnerId: 'p:2',
      myItems: [], myGold: 0, partnerItems: [], partnerGold: 0,
      myConfirmed: false, partnerConfirmed: false,
      kind: 'gift' as const, secondsLeft: 90,
    };
    const perception = makePerception({ myTrades: [gift] });
    const empty = validateAgentAction({ type: 'trade_offer', tradeId: 't:gift', items: [], gold: 0 }, perception);
    expect(empty).toBeDefined();
    expect(empty).toContain('пустой подарок');
    expect(validateAgentAction({ type: 'trade_offer', tradeId: 't:gift', items: [{ itemType: 'stone', count: 1 }], gold: 0 }, perception)).toBeUndefined();
  });

  it('trade_confirm with known tradeId → ok', () => {
    const perception = makePerception({
      myTrades: [{
        id: 't:1',
        partnerId: 'p:2',
        myItems: [], myGold: 0,
        partnerItems: [], partnerGold: 0,
        myConfirmed: false, partnerConfirmed: false,
        kind: 'trade' as const,
        secondsLeft: 90,
      }],
    });
    expect(validateAgentAction({ type: 'trade_confirm', tradeId: 't:1', confirmed: true }, perception)).toBeUndefined();
  });

  it('trade_confirm with unknown tradeId → rejected', () => {
    const perception = makePerception({ myTrades: [] });
    const reason = validateAgentAction({ type: 'trade_confirm', tradeId: 't:999', confirmed: false }, perception);
    expect(reason).toBeDefined();
    expect(reason).toContain('unknown trade');
  });

  it('trade_cancel with known tradeId → ok', () => {
    const perception = makePerception({
      myTrades: [{
        id: 't:1',
        partnerId: 'p:2',
        myItems: [], myGold: 0,
        partnerItems: [], partnerGold: 0,
        myConfirmed: false, partnerConfirmed: false,
        kind: 'trade' as const,
        secondsLeft: 90,
      }],
    });
    expect(validateAgentAction({ type: 'trade_cancel', tradeId: 't:1' }, perception)).toBeUndefined();
  });

  it('trade_cancel with unknown tradeId → rejected', () => {
    const perception = makePerception({ myTrades: [] });
    const reason = validateAgentAction({ type: 'trade_cancel', tradeId: 't:999' }, perception);
    expect(reason).toBeDefined();
    expect(reason).toContain('unknown trade');
  });
});

describe('craft action (finish a capsule)', () => {
  it('parses {"type":"craft","recipeId":"fishing_rod_1"}', () => {
    const parsed = parseAgentActions(JSON.stringify({ actions: [{ type: 'craft', recipeId: 'fishing_rod_1' }] }));
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([{ type: 'craft', recipeId: 'fishing_rod_1' }]);
  });

  it('rejects empty recipeId', () => {
    const parsed = parseAgentActions(JSON.stringify({ actions: [{ type: 'craft', recipeId: '' }] }));
    expect(parsed.actions).toEqual([]);
    expect(parsed.errors.join(' ')).toContain('craft.recipeId');
  });

  it('validate: recipe unknown → rejected', () => {
    const p = makePerception({ self: { ...makePerception().self, knownRecipes: [] } });
    const reason = validateAgentAction({ type: 'craft', recipeId: 'fishing_rod_1' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('unknown to you');
  });

  it('validate: known recipe but no capsule → rejected with hint', () => {
    const p = makePerception({
      self: {
        ...makePerception().self,
        knownRecipes: ['fishing_rod_1'],
        capsules: [],
      } as any,
    });
    const reason = validateAgentAction({ type: 'craft', recipeId: 'fishing_rod_1' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('нет заготовки');
  });

  it('validate: known recipe + capsule present → ok', () => {
    const p = makePerception({
      self: {
        ...makePerception().self,
        knownRecipes: ['fishing_rod_1'],
        capsules: [{ recipeId: 'fishing_rod_1', name: 'Заготовка: Удочка 1 (готово 31%)', progressPct: 31 }],
      } as any,
    });
    expect(validateAgentAction({ type: 'craft', recipeId: 'fishing_rod_1' }, p)).toBeUndefined();
  });
});

// ===========================================================================
// parseAgentActions — experiment
// ===========================================================================

describe('parseAgentActions — experiment', () => {
  it('parses {type:"experiment",items:[{itemType:"wood",count:3}]}', () => {
    const raw = JSON.stringify([{ type: 'experiment', items: [{ itemType: 'wood', count: 3 }] }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'experiment', items: [{ itemType: 'wood', count: 3 }] }]);
  });

  it('parses multiple items', () => {
    const raw = JSON.stringify([{ type: 'experiment', items: [{ itemType: 'wood', count: 2 }, { itemType: 'nail', count: 4 }] }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'experiment', items: [{ itemType: 'wood', count: 2 }, { itemType: 'nail', count: 4 }] }]);
  });

  it('empty items → error', () => {
    const raw = JSON.stringify([{ type: 'experiment', items: [] }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.join(' ')).toContain('non-empty array');
  });

  it('items not an array → error', () => {
    const raw = JSON.stringify([{ type: 'experiment', items: 'wood' }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.join(' ')).toContain('must be an array');
  });

  it('missing items → error', () => {
    const raw = JSON.stringify([{ type: 'experiment' }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.join(' ')).toContain('must be an array');
  });

  it('count 0 → error', () => {
    const raw = JSON.stringify([{ type: 'experiment', items: [{ itemType: 'wood', count: 0 }] }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.join(' ')).toContain('positive integer');
  });

  it('negative count → error', () => {
    const raw = JSON.stringify([{ type: 'experiment', items: [{ itemType: 'wood', count: -1 }] }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.join(' ')).toContain('positive integer');
  });

  it('float count → error', () => {
    const raw = JSON.stringify([{ type: 'experiment', items: [{ itemType: 'wood', count: 1.5 }] }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.join(' ')).toContain('positive integer');
  });

  it('empty itemType → error', () => {
    const raw = JSON.stringify([{ type: 'experiment', items: [{ itemType: '', count: 1 }] }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.join(' ')).toContain('itemType must be a non-empty string');
  });

  it('non-object item entry → error', () => {
    const raw = JSON.stringify([{ type: 'experiment', items: ['wood'] }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.join(' ')).toContain('entry must be an object');
  });

  it('validate: not enough materials → rejected', () => {
    const p = makePerception({ self: { ...makePerception().self, inventory: { wood: 1 } } });
    const reason = validateAgentAction(
      { type: 'experiment', items: [{ itemType: 'wood', count: 3 }] },
      p,
    );
    expect(reason).toBeDefined();
    expect(reason).toContain('not enough materials');
  });

  it('validate: duplicate item lines are aggregated before inventory comparison', () => {
    const one = makePerception({ self: { ...makePerception().self, inventory: { stone: 1 } } });
    expect(
      validateAgentAction(
        { type: 'experiment', items: [{ itemType: 'stone', count: 1 }, { itemType: 'stone', count: 1 }] },
        one,
      ),
    ).toBe('not enough materials');
    const two = makePerception({ self: { ...makePerception().self, inventory: { stone: 2 } } });
    expect(
      validateAgentAction(
        { type: 'experiment', items: [{ itemType: 'stone', count: 1 }, { itemType: 'stone', count: 1 }] },
        two,
      ),
    ).toBeUndefined();
  });

  it('validate: enough materials → ok', () => {
    const p = makePerception({ self: { ...makePerception().self, inventory: { wood: 5, nail: 10 } } });
    expect(validateAgentAction(
      { type: 'experiment', items: [{ itemType: 'wood', count: 2 }, { itemType: 'nail', count: 4 }] },
      p,
    )).toBeUndefined();
  });

  it('validate: missing item type → rejected', () => {
    const p = makePerception({ self: { ...makePerception().self, inventory: { wood: 2 } } });
    const reason = validateAgentAction(
      { type: 'experiment', items: [{ itemType: 'nail', count: 1 }] },
      p,
    );
    expect(reason).toBeDefined();
    expect(reason).toContain('not enough materials');
  });
});

// ===========================================================================
// parseAgentActions — harvest/gather types
// ===========================================================================

describe('parseAgentActions — plant_seed / water_plot / harvest_plot / gather_node / fish / collect_water', () => {
  it('plant_seed ok', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'plant_seed', plotId: 'plot:0' }]));
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([{ type: 'plant_seed', plotId: 'plot:0' }]);
  });

  it('water_plot ok', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'water_plot', plotId: 'plot:0' }]));
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([{ type: 'water_plot', plotId: 'plot:0' }]);
  });

  it('harvest_plot ok', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'harvest_plot', plotId: 'plot:0' }]));
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([{ type: 'harvest_plot', plotId: 'plot:0' }]);
  });

  it('gather_node ok', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'gather_node', nodeId: 'node:0' }]));
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([{ type: 'gather_node', nodeId: 'node:0' }]);
  });

  it('fish ok', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'fish' }]));
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([{ type: 'fish' }]);
  });

  it('collect_water ok', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'collect_water' }]));
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([{ type: 'collect_water' }]);
  });

  it('plant_seed empty plotId → error', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'plant_seed', plotId: '' }]));
    expect(parsed.actions).toEqual([]);
    expect(parsed.errors.join(' ')).toContain('plotId must be a non-empty string');
  });

  it('plant_seed missing plotId → error', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'plant_seed' }]));
    expect(parsed.actions).toEqual([]);
    expect(parsed.errors.join(' ')).toContain('plotId must be a non-empty string');
  });

  it('water_plot empty plotId → error', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'water_plot', plotId: '' }]));
    expect(parsed.actions).toEqual([]);
    expect(parsed.errors.join(' ')).toContain('plotId must be a non-empty string');
  });

  it('harvest_plot empty plotId → error', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'harvest_plot', plotId: '' }]));
    expect(parsed.actions).toEqual([]);
    expect(parsed.errors.join(' ')).toContain('plotId must be a non-empty string');
  });

  it('gather_node empty nodeId → error', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'gather_node', nodeId: '' }]));
    expect(parsed.actions).toEqual([]);
    expect(parsed.errors.join(' ')).toContain('nodeId must be a non-empty string');
  });

  it('gather_node missing nodeId → error', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'gather_node' }]));
    expect(parsed.actions).toEqual([]);
    expect(parsed.errors.join(' ')).toContain('nodeId must be a non-empty string');
  });

  // Validation
  it('validate: plant_seed on empty plot → ok', () => {
    const p = makePerception({
      self: { inventory: { wheat_seeds: 1 } },
      visible: {
        items: [], agents: [],
        plots: [{ id: 'plot:0', x: 10, y: 10, stage: 'empty' }],
        nodes: [],
      },
    });
    expect(validateAgentAction({ type: 'plant_seed', plotId: 'plot:0' }, p)).toBeUndefined();
  });

  it('validate: plant_seed without seeds → rejected', () => {
    const p = makePerception({
      self: { inventory: {} },
      visible: {
        items: [], agents: [],
        plots: [{ id: 'plot:0', x: 10, y: 10, stage: 'empty' }],
        nodes: [],
      },
    });
    expect(validateAgentAction({ type: 'plant_seed', plotId: 'plot:0' }, p)).toContain('нет семян');
  });

  it('validate: plant_seed on planted plot → rejected', () => {
    const p = makePerception({
      visible: {
        items: [], agents: [],
        plots: [{ id: 'plot:0', x: 10, y: 10, stage: 'planted' }],
        nodes: [],
      },
    });
    const reason = validateAgentAction({ type: 'plant_seed', plotId: 'plot:0' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('plot is not free');
  });

  it('validate: plant_seed on ripe plot → rejected', () => {
    const p = makePerception({
      visible: {
        items: [], agents: [],
        plots: [{ id: 'plot:0', x: 10, y: 10, stage: 'ripe' }],
        nodes: [],
      },
    });
    const reason = validateAgentAction({ type: 'plant_seed', plotId: 'plot:0' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('plot is not free');
  });

  it('validate: water_plot on planted plot → ok', () => {
    const p = makePerception({
      self: { inventory: { water: 1 } },
      visible: {
        items: [], agents: [],
        plots: [{ id: 'plot:0', x: 10, y: 10, stage: 'planted' }],
        nodes: [],
      },
    });
    expect(validateAgentAction({ type: 'water_plot', plotId: 'plot:0' }, p)).toBeUndefined();
  });

  it('validate: water_plot without water → rejected', () => {
    const p = makePerception({
      self: { inventory: {} },
      visible: {
        items: [], agents: [],
        plots: [{ id: 'plot:0', x: 10, y: 10, stage: 'planted' }],
        nodes: [],
      },
    });
    expect(validateAgentAction({ type: 'water_plot', plotId: 'plot:0' }, p)).toContain('нет воды');
  });

  it('validate: water_plot on empty plot → rejected', () => {
    const p = makePerception({
      visible: {
        items: [], agents: [],
        plots: [{ id: 'plot:0', x: 10, y: 10, stage: 'empty' }],
        nodes: [],
      },
    });
    const reason = validateAgentAction({ type: 'water_plot', plotId: 'plot:0' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('plot is not planted');
  });

  it('validate: harvest_plot on ripe plot → ok', () => {
    const p = makePerception({
      visible: {
        items: [], agents: [],
        plots: [{ id: 'plot:0', x: 10, y: 10, stage: 'ripe' }],
        nodes: [],
      },
    });
    expect(validateAgentAction({ type: 'harvest_plot', plotId: 'plot:0' }, p)).toBeUndefined();
  });

  it('validate: harvest_plot on growing plot → rejected', () => {
    const p = makePerception({
      visible: {
        items: [], agents: [],
        plots: [{ id: 'plot:0', x: 10, y: 10, stage: 'growing' }],
        nodes: [],
      },
    });
    const reason = validateAgentAction({ type: 'harvest_plot', plotId: 'plot:0' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('plot is not ripe');
  });

  it('validate: harvest_plot on empty plot → rejected', () => {
    const p = makePerception({
      visible: {
        items: [], agents: [],
        plots: [{ id: 'plot:0', x: 10, y: 10, stage: 'empty' }],
        nodes: [],
      },
    });
    const reason = validateAgentAction({ type: 'harvest_plot', plotId: 'plot:0' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('plot is not ripe');
  });

  it('validate: gather_node on ready node → ok', () => {
    const p = makePerception({
      visible: {
        items: [], agents: [],
        plots: [],
        nodes: [{ id: 'node:0', kind: 'tree', x: 10, y: 10, ready: true }],
      },
    });
    expect(validateAgentAction({ type: 'gather_node', nodeId: 'node:0' }, p)).toBeUndefined();
  });

  it('validate: gather_node on depleted node → rejected', () => {
    const p = makePerception({
      visible: {
        items: [], agents: [],
        plots: [],
        nodes: [{ id: 'node:0', kind: 'tree', x: 10, y: 10, ready: false }],
      },
    });
    const reason = validateAgentAction({ type: 'gather_node', nodeId: 'node:0' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('node is depleted');
  });

  it('validate: plant_seed with unknown plotId → rejected', () => {
    const p = makePerception({
      visible: {
        items: [], agents: [],
        plots: [{ id: 'plot:1', x: 10, y: 10, stage: 'empty' }],
        nodes: [],
      },
    });
    const reason = validateAgentAction({ type: 'plant_seed', plotId: 'plot:999' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('no such plot nearby');
  });

  it('validate: gather_node with unknown nodeId → rejected', () => {
    const p = makePerception({
      visible: {
        items: [], agents: [],
        plots: [],
        nodes: [{ id: 'node:1', kind: 'tree', x: 10, y: 10, ready: true }],
      },
    });
    const reason = validateAgentAction({ type: 'gather_node', nodeId: 'node:999' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('no such node nearby');
  });

  it('validate: fish → always ok (no perception check)', () => {
    expect(validateAgentAction({ type: 'fish' }, makePerception())).toBeUndefined();
  });

  it('validate: collect_water → always ok (no perception check)', () => {
    expect(validateAgentAction({ type: 'collect_water' }, makePerception())).toBeUndefined();
  });

  // ---- talk action tests --------------------------------------------------

  it('parse: talk with playerId ok', () => {
    const raw = JSON.stringify([{ type: 'talk', playerId: 'p:3' }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'talk', playerId: 'p:3' }]);
  });

  it('parse: talk with empty playerId → error', () => {
    const raw = JSON.stringify([{ type: 'talk', playerId: '' }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
  });

  it('parse: talk without playerId → error', () => {
    const raw = JSON.stringify([{ type: 'talk' }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
  });

  it('validate: talk to self → rejected', () => {
    const p = makePerception({
      self: {
        id: 'p:1', position: { x: 15, y: 30 }, inventory: {}, gold: 0, knownRecipes: [],
        inventoryInfo: [], capsules: [], equipment: [],
      },
    });
    const reason = validateAgentAction({ type: 'talk', playerId: 'p:1' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain("can't invite yourself");
  });

  it('validate: talk to invisible target → rejected', () => {
    const p = makePerception({
      visible: { items: [], agents: [], plots: [], nodes: [] },
    });
    const reason = validateAgentAction({ type: 'talk', playerId: 'p:99' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('not visible');
  });

  it('validate: talk while in a trade → rejected', () => {
    const p = makePerception({
      self: { id: 'p:1', position: { x: 15, y: 30 }, inventory: {}, gold: 0, knownRecipes: [], inventoryInfo: [], capsules: [], equipment: [] },
      visible: {
        items: [],
        agents: [{ id: 'p:3', name: 'Bob', position: { x: 16, y: 30 }, distance: 1 }],
        plots: [],
        nodes: [],
      },
      myTrades: [{ id: 't:1' } as any],
    });
    const reason = validateAgentAction({ type: 'talk', playerId: 'p:3' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('in a deal');
  });

  it('validate: talk to visible agent → ok', () => {
    const p = makePerception({
      self: {
        id: 'p:1', position: { x: 15, y: 30 }, inventory: {}, gold: 0, knownRecipes: [],
        inventoryInfo: [], capsules: [], equipment: [],
      },
      visible: {
        items: [],
        agents: [{ id: 'p:3', name: 'Bob', position: { x: 16, y: 30 }, distance: 1 }],
        plots: [],
        nodes: [],
      },
    });
    expect(validateAgentAction({ type: 'talk', playerId: 'p:3' }, p)).toBeUndefined();
  });
});

// ===========================================================================
// parseAgentActions — buy_land
// ===========================================================================

describe('parseAgentActions — buy_land', () => {
  it('parses {"type":"buy_land","landId":"p1"}', () => {
    const raw = JSON.stringify([{ type: 'buy_land', landId: 'p1' }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'buy_land', landId: 'p1' }]);
  });

  it('empty landId → error', () => {
    const raw = JSON.stringify([{ type: 'buy_land', landId: '' }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.errors.join(' ')).toContain('landId must be a non-empty string');
  });

  it('missing landId → error', () => {
    const raw = JSON.stringify([{ type: 'buy_land' }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.errors.join(' ')).toContain('landId must be a non-empty string');
  });

  it('landId not a string → error', () => {
    const raw = JSON.stringify([{ type: 'buy_land', landId: 42 }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
  });
});

// ===========================================================================
// validateAgentAction — buy_land
// ===========================================================================

describe('validateAgentAction — buy_land', () => {
  it('buy_land valid land → ok', () => {
    const p = makePerception({
      self: { ...makePerception().self, gold: 2000 },
      lands: [{ id: 'p1', x: 10, y: 10, width: 1, height: 1, price: 1500, ownerId: undefined, isOwn: false, canBuy: true }],
    });
    expect(validateAgentAction({ type: 'buy_land', landId: 'p1' }, p)).toBeUndefined();
  });

  it('buy_land unknown id → rejected', () => {
    const p = makePerception({
      self: { ...makePerception().self, gold: 2000 },
      lands: [{ id: 'p1', x: 10, y: 10, width: 1, height: 1, price: 1500, ownerId: undefined, isOwn: false, canBuy: true }],
    });
    const reason = validateAgentAction({ type: 'buy_land', landId: 'p999' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('участок не найден');
  });

  it('buy_land owned land → rejected', () => {
    const p = makePerception({
      self: { ...makePerception().self, gold: 2000 },
      lands: [{ id: 'p1', x: 10, y: 10, width: 1, height: 1, price: 1500, ownerId: 'p:2', isOwn: false, canBuy: true }],
    });
    const reason = validateAgentAction({ type: 'buy_land', landId: 'p1' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('уже куплен');
  });

  it('buy_land canBuy false → rejected', () => {
    const p = makePerception({
      self: { ...makePerception().self, gold: 500 },
      lands: [{ id: 'p1', x: 10, y: 10, width: 1, height: 1, price: 1500, ownerId: undefined, isOwn: false, canBuy: false }],
    });
    const reason = validateAgentAction({ type: 'buy_land', landId: 'p1' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('не хватает золота');
  });

  it('buy_land no lands → rejected', () => {
    const p = makePerception({ self: { ...makePerception().self, gold: 2000 } });
    const reason = validateAgentAction({ type: 'buy_land', landId: 'p1' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('участок не найден');
  });
});

// ===========================================================================
// parseAgentActions — build_house
// ===========================================================================

describe('parseAgentActions — build_house', () => {
  it('parses {"type":"build_house","landId":"p1"}', () => {
    const raw = JSON.stringify([{ type: 'build_house', landId: 'p1' }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'build_house', landId: 'p1' }]);
  });

  it('parses with model cottage', () => {
    const raw = JSON.stringify([{ type: 'build_house', landId: 'p1', model: 'cottage' }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'build_house', landId: 'p1', model: 'cottage' }]);
  });

  it('parses with model cottage_1', () => {
    const raw = JSON.stringify([{ type: 'build_house', landId: 'p2', model: 'cottage_1' }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'build_house', landId: 'p2', model: 'cottage_1' }]);
  });

  it('parses with model cottage_2', () => {
    const raw = JSON.stringify([{ type: 'build_house', landId: 'p3', model: 'cottage_2' }]);
    const result = parseAgentActions(raw);
    expect(result.errors).toEqual([]);
    expect(result.actions).toEqual([{ type: 'build_house', landId: 'p3', model: 'cottage_2' }]);
  });

  it('empty landId → error', () => {
    const raw = JSON.stringify([{ type: 'build_house', landId: '' }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.errors.join(' ')).toContain('build_house.landId must be a non-empty string');
  });

  it('missing landId → error', () => {
    const raw = JSON.stringify([{ type: 'build_house' }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.errors.join(' ')).toContain('build_house.landId must be a non-empty string');
  });

  it('landId not a string → error', () => {
    const raw = JSON.stringify([{ type: 'build_house', landId: 42 }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.errors.join(' ')).toContain('build_house.landId must be a non-empty string');
  });

  it('invalid model → error', () => {
    const raw = JSON.stringify([{ type: 'build_house', landId: 'p1', model: 'villa' }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.errors.join(' ')).toContain('build_house.model must be one of cottage, cottage_1, cottage_2');
  });

  it('empty model → error', () => {
    const raw = JSON.stringify([{ type: 'build_house', landId: 'p1', model: '' }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.errors.join(' ')).toContain('build_house.model must be a non-empty string');
  });

  it('model not a string → error', () => {
    const raw = JSON.stringify([{ type: 'build_house', landId: 'p1', model: 123 }]);
    const result = parseAgentActions(raw);
    expect(result.actions).toEqual([]);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
  });
});

// ===========================================================================
// validateAgentAction — build_house
// ===========================================================================

describe('validateAgentAction — build_house', () => {
  it('valid own land, no house, default model → ok', () => {
    const p = makePerception({
      self: { id: 'p:1' },
      lands: [{ id: 'p1', x: 10, y: 10, width: 4, height: 4, price: 1500, ownerId: 'p:1', isOwn: true, canBuy: false, house: undefined }],
    });
    expect(validateAgentAction({ type: 'build_house', landId: 'p1' }, p)).toBeUndefined();
  });

  it('valid own land with explicit model cottage → ok', () => {
    const p = makePerception({
      self: { id: 'p:1' },
      lands: [{ id: 'p1', x: 10, y: 10, width: 4, height: 4, price: 1500, ownerId: 'p:1', isOwn: true, canBuy: false, house: undefined }],
    });
    expect(validateAgentAction({ type: 'build_house', landId: 'p1', model: 'cottage' }, p)).toBeUndefined();
  });

  it('valid own land with explicit model cottage_1 → ok', () => {
    const p = makePerception({
      self: { id: 'p:1' },
      lands: [{ id: 'p1', x: 10, y: 10, width: 4, height: 4, price: 1500, ownerId: 'p:1', isOwn: true, canBuy: false, house: undefined }],
    });
    expect(validateAgentAction({ type: 'build_house', landId: 'p1', model: 'cottage_1' }, p)).toBeUndefined();
  });

  it('valid own land with explicit model cottage_2 → ok', () => {
    const p = makePerception({
      self: { id: 'p:1' },
      lands: [{ id: 'p1', x: 10, y: 10, width: 4, height: 4, price: 1500, ownerId: 'p:1', isOwn: true, canBuy: false, house: undefined }],
    });
    expect(validateAgentAction({ type: 'build_house', landId: 'p1', model: 'cottage_2' }, p)).toBeUndefined();
  });

  it('unknown landId → rejected', () => {
    const p = makePerception({
      self: { id: 'p:1' },
      lands: [{ id: 'p1', x: 10, y: 10, width: 4, height: 4, price: 1500, ownerId: 'p:1', isOwn: true, canBuy: false, house: undefined }],
    });
    const reason = validateAgentAction({ type: 'build_house', landId: 'p999' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('участок не найден');
  });

  it('unowned land → rejected', () => {
    const p = makePerception({
      self: { id: 'p:1' },
      lands: [{ id: 'p1', x: 10, y: 10, width: 4, height: 4, price: 1500, ownerId: undefined, isOwn: false, canBuy: true, house: undefined }],
    });
    const reason = validateAgentAction({ type: 'build_house', landId: 'p1' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('ещё не куплен');
  });

  it('alien land (owned by someone else) → rejected', () => {
    const p = makePerception({
      self: { id: 'p:1' },
      lands: [{ id: 'p1', x: 10, y: 10, width: 4, height: 4, price: 1500, ownerId: 'p:2', isOwn: false, canBuy: false, house: undefined }],
    });
    const reason = validateAgentAction({ type: 'build_house', landId: 'p1' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('чужой участок');
  });

  it('land with existing house → rejected', () => {
    const p = makePerception({
      self: { id: 'p:1' },
      lands: [{ id: 'p1', x: 10, y: 10, width: 4, height: 4, price: 1500, ownerId: 'p:1', isOwn: true, canBuy: false, house: { model: 'cottage', price: 2000, siteId: 'house_p1' } }],
    });
    const reason = validateAgentAction({ type: 'build_house', landId: 'p1' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('дом уже строится или построен');
  });

  it('no lands array → rejected', () => {
    const p = makePerception({ self: { id: 'p:1' } });
    const reason = validateAgentAction({ type: 'build_house', landId: 'p1' }, p);
    expect(reason).toBeDefined();
    expect(reason).toContain('участок не найден');
  });
});

describe('steal_crop — парсинг и валидация', () => {
  it('parse: steal_crop ok', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'steal_crop', plotId: 'garden_p1_1' }]));
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([{ type: 'steal_crop', plotId: 'garden_p1_1' }]);
  });

  it('parse: steal_crop с пустым plotId → ошибка', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'steal_crop', plotId: '' }]));
    expect(parsed.actions).toEqual([]);
    expect(parsed.errors.length).toBeGreaterThan(0);
  });

  it('validate: можно только на чужой спелой грядке с canSteal=true', () => {
    const okPlot: any = { id: 'garden_p1_1', x: 15, y: 30, stage: 'ripe', canHarvest: false, ownerId: 'p:2', ownerName: 'Боб', isOwn: false, canSteal: true };
    const pOk = makePerception({ visible: { plots: [okPlot] } });
    expect(validateAgentAction({ type: 'steal_crop', plotId: 'garden_p1_1' }, pOk)).toBeUndefined();

    const ownPlot: any = { ...okPlot, ownerId: 'p:1', isOwn: true, canHarvest: true, canSteal: false };
    const pOwn = makePerception({ visible: { plots: [ownPlot] } });
    expect(validateAgentAction({ type: 'steal_crop', plotId: 'garden_p1_1' }, pOwn)).toBeTruthy();
  });

  it('validate: harvest_plot на чужой грядке (canHarvest=false) отклоняется', () => {
    const foreign: any = { id: 'garden_p1_1', x: 15, y: 30, stage: 'ripe', canHarvest: false, ownerId: 'p:2', isOwn: false, canSteal: true };
    const p = makePerception({ visible: { plots: [foreign] } });
    expect(validateAgentAction({ type: 'harvest_plot', plotId: 'garden_p1_1' }, p)).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// das-167: mill actions parse & validate
// ---------------------------------------------------------------------------

describe('mill actions parse', () => {
  test('parses mill_load, mill_take, mill_steal', () => {
    const r = parseAgentActions(JSON.stringify([
      { type: 'mill_load', count: 4 },
      { type: 'mill_take' },
      { type: 'mill_steal', ownerId: 'p:2' },
    ]));
    expect(r.errors).toEqual([]);
    expect(r.actions).toEqual([
      { type: 'mill_load', count: 4 },
      { type: 'mill_take' },
      { type: 'mill_steal', ownerId: 'p:2' },
    ]);
  });

  test('rejects bad mill_load count and empty mill_steal ownerId', () => {
    const bad = parseAgentActions(JSON.stringify([
      { type: 'mill_load', count: 0 },
      { type: 'mill_load', count: -2 },
      { type: 'mill_load', count: 101 },
      { type: 'mill_load', count: 1.5 },
      { type: 'mill_steal', ownerId: '' },
    ]));
    expect(bad.actions).toEqual([]);
    expect(bad.errors.length).toBe(5);
  });
});

describe('mill actions validate', () => {
  const makeP = (mill: any, selfInv: Record<string, number> = { wheat_seeds: 5 }) => ({
    self: { id: 'p:1', inventory: selfInv },
    map: { width: 100, height: 100 },
    visible: { items: [], agents: [], plots: [], nodes: [] },
    mill,
  }) as any;
  const baseMill = {
    restored: true,
    inReach: true,
    myCell: { seeds: 0, flour: 0, progressMs: 0 },
    otherCells: [{ ownerId: 'p:2', ownerName: 'Уве', flour: 3 }],
    totalFlourMilled: 0,
    canLoad: true,
    canTake: false,
    canSteal: true,
  };

  test('valid mill_load / mill_take / mill_steal pass', () => {
    expect(validateAgentAction({ type: 'mill_load', count: 2 }, makeP(baseMill))).toBeUndefined();
    expect(validateAgentAction({ type: 'mill_take' }, makeP({ ...baseMill, myCell: { seeds: 0, flour: 2, progressMs: 0 } }))).toBeUndefined();
    expect(validateAgentAction({ type: 'mill_steal', ownerId: 'p:2' }, makeP(baseMill))).toBeUndefined();
  });

  test('not restored / not near / no seeds / full cell rejections', () => {
    expect(validateAgentAction({ type: 'mill_load', count: 2 }, makeP({ ...baseMill, restored: false }))).toContain('не восстановлена');
    expect(validateAgentAction({ type: 'mill_load', count: 2 }, makeP({ ...baseMill, inReach: false }))).toContain('далеко');
    expect(validateAgentAction({ type: 'mill_load', count: 2 }, makeP(baseMill, {}))).toContain('нет семян');
    expect(validateAgentAction({ type: 'mill_load', count: 9 }, makeP(baseMill, { wheat_seeds: 1 }))).toContain('не хватает семян');
    expect(validateAgentAction({ type: 'mill_load', count: 2 }, makeP({ ...baseMill, myCell: { seeds: 0, flour: 20, progressMs: 0 } }))).toBe('Нет места, дождитесь текущего помола');
    expect(validateAgentAction({ type: 'mill_take' }, makeP({ ...baseMill, myCell: { seeds: 0, flour: 0, progressMs: 0 } }))).toContain('нет готовой муки');
  });

  test('mill_steal rejects self and empty target', () => {
    expect(validateAgentAction({ type: 'mill_steal', ownerId: 'p:1' }, makeP(baseMill))).toContain('самого себя');
    expect(validateAgentAction({ type: 'mill_steal', ownerId: 'p:9' }, makeP(baseMill))).toContain('нет готовой муки');
    expect(validateAgentAction({ type: 'mill_steal', ownerId: 'p:2' }, makeP({ ...baseMill, restored: false }))).toContain('не восстановлена');
  });
});


// ===========================================================================
// Apple trees: pick_apple / steal_apple
// ===========================================================================

describe('apple tree actions', () => {
  const pub = { id: 'apple_tree_public', x: 20, y: 29, kind: 'public' as const, apples: 3, maxApples: 3, canPick: true, canSteal: false };
  const foreign = { id: 'apple_tree_p4', x: 30, y: 4, kind: 'personal' as const, apples: 1, maxApples: 2, ownerId: 'p:2', ownerName: 'Боб', isOwn: false, canPick: false, canSteal: true };
  const own = { id: 'apple_tree_p1', x: 44, y: 43, kind: 'personal' as const, apples: 2, maxApples: 2, ownerId: 'p:1', ownerName: 'Я', isOwn: true, canPick: true, canSteal: false };

  it('parses pick_apple / steal_apple with treeId', () => {
    const parsed = parseAgentActions(JSON.stringify([
      { type: 'pick_apple', treeId: 'apple_tree_public' },
      { type: 'steal_apple', treeId: 'apple_tree_p4' },
    ]));
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([
      { type: 'pick_apple', treeId: 'apple_tree_public' },
      { type: 'steal_apple', treeId: 'apple_tree_p4' },
    ]);
    expect(parseAgentActions(JSON.stringify([{ type: 'pick_apple' }])).errors.length).toBeGreaterThan(0);
    expect(parseAgentActions(JSON.stringify([{ type: 'steal_apple', treeId: '' }])).errors.length).toBeGreaterThan(0);
  });

  it('validates pick_apple: public/own with apples ok; foreign or empty rejected; unknown tree rejected', () => {
    const p = makePerception({ visible: { appleTrees: [pub, foreign, own] } });
    expect(validateAgentAction({ type: 'pick_apple', treeId: 'apple_tree_public' }, p)).toBeUndefined();
    expect(validateAgentAction({ type: 'pick_apple', treeId: 'apple_tree_p1' }, p)).toBeUndefined();
    expect(validateAgentAction({ type: 'pick_apple', treeId: 'apple_tree_p4' }, p)).toContain('чужая яблоня');
    expect(validateAgentAction({ type: 'pick_apple', treeId: 'apple_tree_nope' }, p)).toContain('no such apple tree');
    const empty = makePerception({ visible: { appleTrees: [{ ...pub, apples: 0, canPick: false }] } });
    expect(validateAgentAction({ type: 'pick_apple', treeId: 'apple_tree_public' }, empty)).toContain('нет яблок');
  });

  it('validates steal_apple: foreign with apples ok; own or public rejected', () => {
    const p = makePerception({ visible: { appleTrees: [pub, foreign, own] } });
    expect(validateAgentAction({ type: 'steal_apple', treeId: 'apple_tree_p4' }, p)).toBeUndefined();
    expect(validateAgentAction({ type: 'steal_apple', treeId: 'apple_tree_public' }, p)).toContain('canSteal=true');
    expect(validateAgentAction({ type: 'steal_apple', treeId: 'apple_tree_p1' }, p)).toContain('canSteal=true');
    expect(validateAgentAction({ type: 'steal_apple', treeId: 'apple_tree_nope' }, p)).toContain('no such apple tree');
  });
});


describe('лён: plant_seed.seedType и plantable (25.12.2026)', () => {
  it('parse: seedType flax принят, невалидный отклонён', () => {
    const ok = parseAgentActions(JSON.stringify([{ type: 'plant_seed', plotId: 'plot:0', seedType: 'flax' }]));
    expect(ok.errors).toEqual([]);
    expect(ok.actions).toEqual([{ type: 'plant_seed', plotId: 'plot:0', seedType: 'flax' }]);
    const bad = parseAgentActions(JSON.stringify([{ type: 'plant_seed', plotId: 'plot:0', seedType: 'rice' }]));
    expect(bad.actions).toEqual([]);
    expect(bad.errors.join(' ')).toContain('seedType must be');
  });

  it('validate: seedType=flax с семенами льна — ok; без семян льна — отказ', () => {
    const p = makePerception({
      self: { inventory: { wheat_seeds: 1, flax_seeds: 1 } },
      visible: { items: [], agents: [], plots: [{ id: 'plot:0', x: 10, y: 10, stage: 'empty', plantable: ['wheat', 'flax'] }], nodes: [] },
    });
    expect(validateAgentAction({ type: 'plant_seed', plotId: 'plot:0', seedType: 'flax' }, p)).toBeUndefined();
    const pNoFlax = makePerception({
      self: { inventory: { wheat_seeds: 1 } },
      visible: { items: [], agents: [], plots: [{ id: 'plot:0', x: 10, y: 10, stage: 'empty', plantable: ['wheat'] }], nodes: [] },
    });
    expect(validateAgentAction({ type: 'plant_seed', plotId: 'plot:0', seedType: 'flax' }, pNoFlax)).toContain('нет семян льна');
  });

  it('validate: только один вид семян (лён) без seedType — ok', () => {
    const p = makePerception({
      self: { inventory: { flax_seeds: 1 } },
      visible: { items: [], agents: [], plots: [{ id: 'plot:0', x: 10, y: 10, stage: 'empty', plantable: ['flax'] }], nodes: [] },
    });
    expect(validateAgentAction({ type: 'plant_seed', plotId: 'plot:0' }, p)).toBeUndefined();
  });

  it('validate: gather_node во время ВД персонажа (gatherCooldownSec) — отказ с «переведите дух»', () => {
    const p = makePerception({
      self: { gatherCooldownSec: 4, equipment: [{ slot: 'rightHand', itemType: 'hammer_1', name: 'Каменный молоток', emoji: '🔨', description: 'Каменный молоток' }] },
      visible: { items: [], agents: [], plots: [], nodes: [{ id: 'node:0', kind: 'rock', x: 10, y: 10, ready: true, canGather: false }] },
    });
    expect(validateAgentAction({ type: 'gather_node', nodeId: 'node:0' }, p)).toContain('переведите дух');
  });

  it('validate: голод ≤1 — gather_node по дереву/кусту отказ, по камню можно; голод 2 — можно', () => {
    const nodes = [
      { id: 'node:t', kind: 'tree', x: 10, y: 10, ready: true },
      { id: 'node:b', kind: 'bush', x: 10, y: 10, ready: true },
      { id: 'node:r', kind: 'rock', x: 10, y: 10, ready: true },
    ];
    const mk = (hunger: number) =>
      makePerception({
        self: {
          needs: { hunger: { value: hunger, max: 9, label: 'голоден' } },
          equipment: [{ slot: 'rightHand', itemType: 'stick', name: 'Палка', emoji: '🌿', description: 'Палка' }],
        },
        visible: { items: [], agents: [], plots: [], nodes },
      });
    const p1 = mk(1);
    expect(validateAgentAction({ type: 'gather_node', nodeId: 'node:t' }, p1)).toContain('голод 1');
    expect(validateAgentAction({ type: 'gather_node', nodeId: 'node:b' }, p1)).toContain('голод 1');
    expect(validateAgentAction({ type: 'gather_node', nodeId: 'node:r' }, p1)).toBeUndefined();
    expect(validateAgentAction({ type: 'gather_node', nodeId: 'node:t' }, mk(2))).toBeUndefined();
  });
});

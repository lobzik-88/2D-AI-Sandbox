import {
  parseAgentActions,
  validateAgentAction,
  type AgentAction,
} from './agentActions';
import { parseStoredPlan, serializePlan } from './agentPlan';
import { buildSystemPrompt } from './agentPrompt';
import type { AgentPerception } from './perception';

function basePerception(over: any = {}): AgentPerception {
  return {
    self: {
      id: 'p:1',
      position: { x: 15, y: 30 },
      zoneId: 'garden',
      inventory: {},
      inventoryInfo: [],
      capsules: [],
      gold: 100,
      equipment: [],
      knownRecipes: [],
      ...over.self,
    },
    map: { width: 60, height: 40 },
    landmarks: [],
    visionRadius: 12,
    visible: { items: [], agents: [], plots: [], nodes: [] },
    myTrades: [],
    tradeInvites: [],
    shops: [],
    ...over,
  } as any;
}

const boardsWithNotes = [
  {
    id: 'board:0', x: 12, y: 12, approach: { x: 12, y: 13 }, distance: 1, inReach: true,
    notes: [
      { id: 'n:mine', authorId: 'p:1', authorName: 'Я', text: 'Моя', createdAt: 1, isNew: true },
      { id: 'n:other', authorId: 'p:2', authorName: 'Боб', text: 'Чужая', createdAt: 2, isNew: true },
    ],
  },
];

describe('R2D-19 actions: talk_accept / talk_decline', () => {
  it('parse + validate require conversationInvite', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'talk_accept' }, { type: 'talk_decline' }]));
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([{ type: 'talk_accept' }, { type: 'talk_decline' }]);
    const p = basePerception();
    expect(validateAgentAction({ type: 'talk_accept' }, p)).toContain('no incoming conversation invite');
    expect(validateAgentAction({ type: 'talk_decline' }, p)).toContain('no incoming conversation invite');
    const p2 = basePerception({ conversationInvite: { playerId: 'p:2', name: 'Боб' } });
    expect(validateAgentAction({ type: 'talk_accept' }, p2)).toBeUndefined();
    expect(validateAgentAction({ type: 'talk_decline' }, p2)).toBeUndefined();
  });
});

describe('R2D-22 board actions: post_note / remove_note', () => {
  it('parse both types', () => {
    const parsed = parseAgentActions(JSON.stringify([
      { type: 'post_note', text: 'Совет' },
      { type: 'remove_note', noteId: 'n:mine' },
    ]));
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toHaveLength(2);
    expect(parseAgentActions(JSON.stringify([{ type: 'post_note', text: '' }])).errors.length).toBeGreaterThan(0);
    expect(parseAgentActions(JSON.stringify([{ type: 'remove_note', noteId: '' }])).errors.length).toBeGreaterThan(0);
  });

  it('validation: text limits, capacity, remove_note any note', () => {
    const p = basePerception({ boards: boardsWithNotes });
    expect(validateAgentAction({ type: 'post_note', text: 'Рецепт хлеба: мука + вода' }, p)).toBeUndefined();
    expect(validateAgentAction({ type: 'post_note', text: '' }, p)).toBeDefined();
    expect(validateAgentAction({ type: 'post_note', text: Array(51).fill('слово').join(' ') }, p)).toContain('Слишком длинно');
    expect(validateAgentAction({ type: 'remove_note', noteId: 'n:mine' }, p)).toBeUndefined();
    // 24.12.2026: снимать можно любую записку (свою или чужую) — чистим доску от спама.
    expect(validateAgentAction({ type: 'remove_note', noteId: 'n:other' }, p)).toBeUndefined();
    expect(validateAgentAction({ type: 'remove_note', noteId: 'n:unknown' }, p)).toContain('unknown noteId');
    const full = basePerception({
      boards: [{ ...boardsWithNotes[0], notes: Array.from({ length: 12 }, (_, i) => ({
        id: `n:${i}`, authorId: 'p:2', authorName: 'Боб', text: 'x', createdAt: i, isNew: false,
      })) }],
    });
    expect(validateAgentAction({ type: 'post_note', text: 'Не влезет' }, full)).toContain('все доски заполнены');
  });
});

describe('R2D-19/22 plan roundtrip (KNOWN_TYPES)', () => {
  it('keeps talk_accept, talk_decline, post_note, remove_note', () => {
    const actions: AgentAction[] = [
      { type: 'talk_accept' },
      { type: 'talk_decline' },
      { type: 'post_note', text: 'Совет' },
      { type: 'remove_note', noteId: 'n:1' },
    ];
    expect(parseStoredPlan(serializePlan(actions))).toEqual(actions);
  });
});

describe('R2D-14b/17b structural validation gates', () => {
  it('plant_seed/water_plot/gather_node require seeds/water/tool', () => {
    const p = basePerception({
      self: { inventory: {}, equipment: [] },
      visible: {
        items: [], agents: [],
        plots: [{ id: 'plot:0', x: 14, y: 32, stage: 'empty' }, { id: 'plot:1', x: 16, y: 32, stage: 'planted' }],
        nodes: [{ id: 'node:0', kind: 'rock', x: 1, y: 39, ready: true }],
      },
    });
    expect(validateAgentAction({ type: 'plant_seed', plotId: 'plot:0' }, p)).toContain('нет семян');
    expect(validateAgentAction({ type: 'water_plot', plotId: 'plot:1' }, p)).toContain('нет воды');
    expect(validateAgentAction({ type: 'gather_node', nodeId: 'node:0' }, p)).toContain('нужен инструмент');
    const withItems = basePerception({
      self: { inventory: { wheat_seeds: 1, water: 1 }, equipment: [{ slot: 'rightHand', itemType: 'stick', name: '', emoji: '', description: '' }] },
      visible: {
        items: [], agents: [],
        plots: [{ id: 'plot:0', x: 14, y: 32, stage: 'empty' }, { id: 'plot:1', x: 16, y: 32, stage: 'planted' }],
        nodes: [{ id: 'node:0', kind: 'rock', x: 1, y: 39, ready: true }],
      },
    });
    expect(validateAgentAction({ type: 'plant_seed', plotId: 'plot:0' }, withItems)).toBeUndefined();
    expect(validateAgentAction({ type: 'water_plot', plotId: 'plot:1' }, withItems)).toBeUndefined();
    expect(validateAgentAction({ type: 'gather_node', nodeId: 'node:0' }, withItems)).toBeUndefined();
  });

  it('shop validates target shop preconditions outside shop zone', () => {
    const shops = [
      { id: 'shop:0', name: 'Лавка', zoneId: 'shop', position: { x: 10, y: 8 }, items: [
        { itemType: 'stick', name: 'Палка', emoji: '🌿', buyPrice: 11, stock: 5 },
      ] },
    ];
    const rich = basePerception({ self: { gold: 100, inventory: { rope: 2, water: 1 } }, shops });
    expect(validateAgentAction({ type: 'shop', lines: [{ itemType: 'stick', qty: 2 }] }, rich)).toBeUndefined();
    expect(validateAgentAction({ type: 'shop', lines: [{ itemType: 'rope', qty: -1 }] }, rich)).toBeUndefined();
    const poor = basePerception({ self: { gold: 0 }, shops });
    expect(validateAgentAction({ type: 'shop', lines: [{ itemType: 'stick', qty: 1 }] }, poor)).toContain('не хватает золота');
    expect(validateAgentAction({ type: 'shop', lines: [{ itemType: 'water', qty: -1 }] }, rich)).toContain('нет лавки');
  });
});

describe('R2D prompt features', () => {
  it('contains new action tokens, rules and removed old Growing water chain', () => {
    const prompt = buildSystemPrompt(basePerception());
    for (const s of [
      '"type":"talk_accept"', '"type":"talk_decline"', '"type":"post_note"', '"type":"remove_note"',
      'conversationInvite', 'self.lastError', 'self.approach', 'boards', 'isNew',
      'canPlant', 'canWater', 'canGather', 'canAfford', 'NEVER pick_up',
      'receiver (bId)', 'do NOT trade_confirm before the giver offered',
    ]) {
      expect(prompt).toContain(s);
    }
    expect(prompt).not.toContain('water_plot it now');
    expect(prompt).not.toContain('WITHOUT watering growth never starts');
    expect(prompt).not.toContain('Put water_plot right after plant_seed');
  });
});

import { describe, expect, it } from '@jest/globals';
import { buildRunReport, type RunReportInput } from './runReport';

const BASE = 1_700_000_000_000; // 2023-11-14T22:13:20Z

function ev(t: number, kind: string, payload: unknown, actor = 'p:1') {
  return { t, actor, kind, payload: typeof payload === 'string' ? payload : JSON.stringify(payload) };
}

const INPUT: RunReportInput = {
  events: [
    ev(BASE, 'decision', {
      model: 'gemma',
      latencyMs: 1000,
      rawReply: '{"actions":[{"type":"move","x":1,"y":2},{"type":"record_thought","text":"иду"}]}',
      valid: ['move', 'record_thought'],
      rejected: [],
    }),
    // payload объектом, а не JSON-строкой — тоже допустимо
    {
      t: BASE + 60_000,
      actor: 'p:2',
      kind: 'decision',
      payload: {
        model: 'gemma',
        latencyMs: 3000,
        rawReply: '{"actions":[{"type":"gather_node"},{"type":"gather_node"},{"type":"craft"},{"type":"experiment"}]}',
        valid: ['gather_node', 'gather_node', 'craft', 'experiment'],
        rejected: [{ type: 'eat', reason: 'нет хлеба' }],
      },
    },
    ev(BASE + 120_000, 'decision', {
      model: 'qwen',
      latencyMs: 2000,
      rawReply: 'просто текст без действий',
      valid: [],
      rejected: [{ type: 'talk', reason: 'далеко' }],
    }),
    ev(BASE + 125_000, 'fallback', { activity: 'мечтает', emoji: '🤔' }),
    ev(BASE + 140_000, 'input', { name: 'plantSeed', args: {}, ok: false, error: 'Слишком далеко' }),
    ev(BASE + 150_000, 'input', { name: 'experiment', args: { playerId: 'p:2' }, ok: true }),
    ev(BASE + 160_000, 'experiment_success', { recipeId: 'hammer_1', durationMs: 45000 }, 'p:2'),
    ev(BASE + 165_000, 'note_posted', { noteId: 'note:1' }),
    ev(BASE + 170_000, 'note_read', { noteId: 'note:1' }, 'p:2'),
    ev(BASE + 180_000, 'trade_created', { tradeId: 't:1', aId: 'p:1', bId: 'p:2' }),
  ],
  worlds: [
    {
      players: [
        { id: 'p:1', knownRecipes: ['hammer_1', 'rope'] },
        { id: 'p:2', knownRecipes: ['hammer_1', 'hammer_1'] },
        { id: 'p:3', human: 'acct:test:secret' },
      ],
      agents: [{ id: 'a:1' }, { id: 'a:2' }],
      conversations: [
        { id: 'c:1', numMessages: 4, participants: [{ playerId: 'p:1' }, { playerId: 'p:2' }] },
        { id: 'c:2', numMessages: 2, participants: [{ playerId: 'p:1' }, { playerId: 'p:3' }] },
      ],
      notes: [{ id: 'note:1' }, { id: 'note:2' }],
      trades: [{ id: 't:1' }],
      constructions: [
        { id: 'town_hall', kind: 'town_hall', name: 'Ратуша', status: 'building', durationMs: 100000, progressMs: 42500 },
        { id: 'social_mill', kind: 'mill', name: 'Мельница', status: 'completed', durationMs: 60000, progressMs: 30000 },
      ],
      council: { gold: 137 },
      mill: {
        totalFlourMilled: 9,
        cells: {
          'p:1': { seeds: 4, flour: 2, progressMs: 0 },
          'p:2': { seeds: 6, flour: 3, progressMs: 0 },
        },
      },
      locale: 'ru',
    },
  ],
  worldStatus: { status: 'running' },
  playerDescriptions: [{ playerId: 'p:1', name: 'Амели' }],
  memories: [
    { playerId: 'p:1', data: { type: 'observation', kind: 'sighting' } },
    { playerId: 'p:1', data: { type: 'conversation' } },
    { playerId: 'p:2', data: { type: 'reflection' } },
  ],
};

describe('buildRunReport', () => {
  it('computes decisions, actions, social, craft, construction and world metrics', () => {
    const report = buildRunReport(INPUT, 'ru');
    const m = report.metrics as any;

    expect(m.period).toEqual({
      startUtc: '2023-11-14T22:13:20Z',
      endUtc: '2023-11-14T22:16:20Z',
      durationH: 0.05,
      durationMin: 3,
    });
    expect(m.world).toEqual({
      status: 'running',
      players: 3,
      agents: 2,
      humans: 1,
      locale: 'ru',
      cityName: null,
    });

    // decisions
    expect(m.decisions.count).toBe(3);
    expect(m.decisions.perHour).toBe(60);
    expect(m.decisions.models).toEqual({ gemma: 2, qwen: 1 });
    expect(m.decisions.emptyValid).toBe(1);
    expect(m.decisions.emptyValidPct).toBe(33.33);
    expect(m.decisions.fallbackEvents).toBe(1);
    expect(m.decisions.fallbackPct).toBe(33.33);
    expect(m.decisions.rejectedDecisions).toBe(2);
    expect(m.decisions.rejectedTotal).toBe(2);
    expect(m.decisions.rejectedTop).toEqual({ eat: 1, talk: 1 });
    expect(m.decisions.latencyMs).toEqual({ avg: 2000, p50: 2000, p95: 3000, max: 3000 });
    expect(m.decisions.validActionsTotal).toBe(6);
    expect(m.decisions.validTypes).toBe(5);
    expect(m.decisions.diversityEntropy).toBeCloseTo(0.97, 2);
    expect(m.decisions.activeSharePct).toBe(83.3);

    // valid actions & categories
    expect(m.validActions).toEqual({ gather_node: 2, craft: 1, experiment: 1, move: 1, record_thought: 1 });
    expect(m.per100ByAction.gather_node).toBe(66.67);
    expect(m.categories.gathering).toEqual({ n: 2, per100: 66.67, sharePct: 33.3 });
    expect(m.categories.crafting).toEqual({ n: 2, per100: 66.67, sharePct: 33.3 });
    expect(m.categories.movement).toEqual({ n: 1, per100: 33.33, sharePct: 16.7 });
    expect(m.categories.idle).toEqual({ n: 1, per100: 33.33, sharePct: 16.7 });
    expect(m.categories.trading).toEqual({ n: 0, per100: 0, sharePct: 0 });
    expect(m.categories.other).toEqual({ n: 0, per100: 0, sharePct: 0 });

    // social
    expect(m.social.messages).toBe(6);
    expect(m.social.conversations).toBe(2);
    expect(m.social.pairs).toBe(2);
    expect(m.social.notesPosted).toBe(1);
    expect(m.social.notesRead).toBe(1);
    expect(m.social.notesRemoved).toBe(0);
    expect(m.social.notesOnBoard).toBe(2);
    expect(m.social.tradesCreated).toBe(1);
    expect(m.social.tradesExpired).toBe(0);
    expect(m.social.activeTrades).toBe(1);
    expect(m.social.talkSent).toBe(0);

    // craft & research
    expect(m.craft).toEqual({
      experimentAttempts: 1,
      experimentActions: 1,
      experimentSuccess: 1,
      discoveriesByRecipe: { hammer_1: 1 },
      craftActions: 1,
      equipActions: 0,
      eatActions: 0,
      knownRecipesTotal: 3,
    });

    // construction, treasury, mill, memories, inputs
    expect(m.construction.townHallPct).toBe(42.5);
    expect(m.construction.townHallStatus).toBe('building');
    expect(m.construction.constructions).toHaveLength(2);
    expect(m.construction.constructions[1]).toMatchObject({ id: 'social_mill', progressPct: 50 });
    expect(m.treasuryGold).toBe(137);
    expect(m.mill).toEqual({ flourMilled: 9, flourInCells: 5, seedsInCells: 10 });
    expect(m.memories).toEqual({
      total: 3,
      byType: { conversation: 1, observation: 1, reflection: 1 },
    });
    expect(m.inputs.total).toBe(2);
    expect(m.inputs.errors).toBe(1);
    expect(m.inputs.topErrors).toEqual({ 'plantSeed: Слишком далеко': 1 });
  });

  it('renders localized markdown (ru/en) and a CSV with a header row', () => {
    const ru = buildRunReport(INPUT, 'ru');
    const en = buildRunReport(INPUT, 'en');

    expect(ru.markdown).toContain('# Отчёт прогона');
    expect(ru.markdown).toContain('## 2. Решения и стабильность');
    expect(ru.markdown).toContain('добыча');
    expect(ru.markdown).toContain('Fallback-событий');
    expect(ru.markdown).toContain('```csv');

    expect(en.markdown).toContain('# Run report');
    expect(en.markdown).toContain('## 2. Decisions and stability');
    expect(en.markdown).toContain('gathering');
    expect(en.markdown).not.toContain('Отчёт прогона');
    expect(en.metrics).toEqual(ru.metrics);
    expect(en.csv).toBe(ru.csv);

    const rows = ru.csv.trim().split('\n');
    expect(rows).toHaveLength(2);
    const cols = rows[0].split(',');
    const vals = rows[1].split(',');
    expect(cols[0]).toBe('start_utc');
    expect(vals).toHaveLength(cols.length);
    const get = (name: string) => vals[cols.indexOf(name)];
    expect(get('start_utc')).toBe('2023-11-14T22:13:20Z');
    expect(get('end_utc')).toBe('2023-11-14T22:16:20Z');
    expect(get('duration_h')).toBe('0.05');
    expect(get('decisions')).toBe('3');
    expect(get('decisions_per_hour')).toBe('60');
    expect(get('empty_valid')).toBe('1');
    expect(get('empty_valid_pct')).toBe('33.33');
    expect(get('fallback_events')).toBe('1');
    expect(get('latency_avg_ms')).toBe('2000');
    expect(get('latency_p50_ms')).toBe('2000');
    expect(get('latency_p95_ms')).toBe('3000');
    expect(get('latency_max_ms')).toBe('3000');
    expect(get('top_action')).toBe('gather_node');
    expect(get('top_action_count')).toBe('2');
    expect(get('per100_gathering')).toBe('66.67');
    expect(get('town_hall_pct')).toBe('42.5');
    expect(get('council_gold')).toBe('137');
    expect(get('mill_flour_milled')).toBe('9');
    expect(get('world_status')).toBe('running');
  });

  it('falls back to rawReply actions and tolerates malformed payloads', () => {
    const report = buildRunReport(
      {
        events: [
          { t: BASE, kind: 'decision', payload: 'not json at all' },
          {
            t: BASE + 1000,
            kind: 'decision',
            payload: JSON.stringify({
              rawReply: 'вот план: {"actions":[{"type":"fish"},{"type":"eat","itemType":"bread"}]} конец',
              latencyMs: 500,
            }),
          },
          { t: BASE + 2000, kind: 'decision', payload: { rawReply: 'мусор' } },
        ],
      },
      'ru',
    );
    const m = report.metrics as any;
    expect(m.decisions.count).toBe(3);
    expect(m.decisions.emptyValid).toBe(2);
    expect(m.decisions.validActionsTotal).toBe(2);
    expect(m.decisions.validTypes).toBe(2);
    expect(m.decisions.latencyMs).toEqual({ avg: 500, p50: 500, p95: 500, max: 500 });
    expect(m.validActions).toEqual({ eat: 1, fish: 1 });
    expect(m.categories.food.n).toBe(1);
    expect(m.categories.gathering.n).toBe(1);
  });

  it('handles empty or missing input without throwing', () => {
    const empty = buildRunReport({ events: [] }, 'ru');
    const m = empty.metrics as any;
    expect(m.decisions.count).toBe(0);
    expect(m.decisions.perHour).toBeNull();
    expect(m.decisions.emptyValidPct).toBeNull();
    expect(m.decisions.fallbackPct).toBeNull();
    expect(m.decisions.latencyMs).toEqual({ avg: null, p50: null, p95: null, max: null });
    expect(m.decisions.diversityEntropy).toBeNull();
    expect(m.decisions.activeSharePct).toBeNull();
    expect(m.period).toEqual({ startUtc: null, endUtc: null, durationH: null, durationMin: null });
    expect(m.validActions).toEqual({});
    expect(m.categories.gathering).toEqual({ n: 0, per100: null, sharePct: null });
    expect(m.construction).toEqual({ townHallPct: null, townHallStatus: null, constructions: [] });
    expect(m.treasuryGold).toBeNull();
    expect(m.mill).toBeNull();
    expect(m.world.players).toBe(0);
    expect(empty.markdown).toContain('Отчёт прогона');
    expect(empty.markdown).toContain('—');

    const cols = empty.csv.trim().split('\n')[0].split(',');
    const row = empty.csv.trim().split('\n')[1].split(',');
    expect(cols[0]).toBe('start_utc');
    expect(row).toHaveLength(cols.length);

    const noFields = buildRunReport({}, 'en');
    expect((noFields.metrics as any).decisions.count).toBe(0);
    expect(noFields.markdown).toContain('# Run report');
  });

  it('uses supplied messages and accepts a single world object', () => {
    const report = buildRunReport(
      {
        events: [],
        worlds: {
          constructions: [
            { id: 'town_hall', kind: 'town_hall', status: 'building', durationMs: 200, progressMs: 50 },
          ],
          council: { gold: 5 },
        },
        messages: [
          { conversationId: 'c:1', author: 'p:1' },
          { conversationId: 'c:1', author: 'p:2' },
          { conversationId: 'c:1', author: 'p:1' },
          { conversationId: 'c:2', author: 'p:1' },
          { conversationId: 'c:2', author: 'p:3' },
        ],
        worldStatus: [{ status: 'inactive' }],
      },
      'en',
    );
    const m = report.metrics as any;
    expect(m.social.messages).toBe(5);
    expect(m.social.conversations).toBe(2);
    expect(m.social.pairs).toBe(2);
    expect(m.social.speakers).toEqual({ 'p:1': 3, 'p:2': 1, 'p:3': 1 });
    expect(m.construction.townHallPct).toBe(25);
    expect(m.treasuryGold).toBe(5);
    expect(m.world.status).toBe('inactive');
    expect(report.markdown).toContain('Town hall progress');
  });
});

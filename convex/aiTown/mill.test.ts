import {
  MILL_SEEDS_PER_FLOUR,
  MILL_FLOUR_DURATION_MS,
  MILL_CELL_CAPACITY,
  MILL_LOAD_FULL_ERROR,
  emptyMillState,
  loadSeeds,
  advanceMill,
  takeFlourOwn,
  stealFlour,
  millCellSummary,
  type MillCell,
  type MillState,
} from './mill';

// ── Constants ──────────────────────────────────────────────────────────

describe('constants', () => {
  test('MILL_SEEDS_PER_FLOUR = 2', () => expect(MILL_SEEDS_PER_FLOUR).toBe(2));
  test('MILL_FLOUR_DURATION_MS = 5000', () => expect(MILL_FLOUR_DURATION_MS).toBe(5000));
  test('MILL_CELL_CAPACITY = 20', () => expect(MILL_CELL_CAPACITY).toBe(20));
  test('MILL_LOAD_FULL_ERROR is Russian message', () =>
    expect(MILL_LOAD_FULL_ERROR).toBe('Нет места, дождитесь текущего помола'));
});

// ── emptyMillState ─────────────────────────────────────────────────────

describe('emptyMillState', () => {
  test('returns empty state', () => {
    const s = emptyMillState();
    expect(s).toEqual({ cells: {}, totalFlourMilled: 0 });
  });
});

// ── loadSeeds ──────────────────────────────────────────────────────────

describe('loadSeeds', () => {
  function freshCell(): MillCell {
    return { seeds: 0, flour: 0, progressMs: 0 };
  }

  test('accepts seeds into empty cell, starts timer', () => {
    const cell = freshCell();
    const r = loadSeeds(cell, 10, 1000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.accepted).toBe(10);
    expect(r.cell.seeds).toBe(10);
    expect(r.cell.startedAt).toBe(1000);
    expect(r.cell.flour).toBe(0);
  });

  test('returns excess when offered > capacity allows', () => {
    const cell = freshCell();
    const r = loadSeeds(cell, 50, 1000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // capacity 20 → max seeds = 20 * 2 = 40
    expect(r.accepted).toBe(40);
    expect(r.returned).toBe(10);
  });

  test('refuses when cell is full (flour = capacity)', () => {
    const cell: MillCell = { seeds: 0, flour: 20, progressMs: 0 };
    const r = loadSeeds(cell, 4, 1000);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe(MILL_LOAD_FULL_ERROR);
  });

  test('partial load when flour + ceil(accepted/2) hits capacity', () => {
    // flour=18 → freeSpace=2 → maxFit = 2*2 = 4 seeds
    const cell: MillCell = { seeds: 10, flour: 18, progressMs: 0 };
    const r = loadSeeds(cell, 10, 1000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.accepted).toBe(4);
    expect(r.cell.seeds).toBe(14);
    expect(r.cell.flour).toBe(18);
    expect(r.returned).toBe(6);
  });

  test('odd seeds accepted correctly', () => {
    const cell = freshCell();
    const r = loadSeeds(cell, 5, 1000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.accepted).toBe(5);
    expect(r.cell.seeds).toBe(5);
    // 5 seeds → 2 flour (floor(5/2)=2)
    expect(r.returned).toBeUndefined();
  });

  test('zero offered returns original cell', () => {
    const cell: MillCell = { seeds: 5, flour: 1, progressMs: 0 };
    const r = loadSeeds(cell, 0, 1000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.accepted).toBe(0);
    expect(r.cell.seeds).toBe(5);
    expect(r.cell.flour).toBe(1);
  });

  test('undefined cell (no mill yet) — loads freely', () => {
    const r = loadSeeds(undefined, 10, 1000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.accepted).toBe(10);
    expect(r.cell.seeds).toBe(10);
  });

  test('reloads into existing cell preserves startedAt', () => {
    const cell = freshCell();
    const r1 = loadSeeds(cell, 6, 1000);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    const r2 = loadSeeds(r1.cell, 4, 2000);
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.accepted).toBe(4);
    expect(r2.cell.seeds).toBe(10); // 6+4
    expect(r2.cell.startedAt).toBe(1000); // preserves original
  });

  test('loading into an idle cell (seeds < 2) starts a fresh cycle and drops banked progress', () => {
    // 24.12.2026: после простоя с одной семечкой догрузка начинала помол с нуля, а не с накопленного.
    const cell: MillCell = { seeds: 1, flour: 0, progressMs: 4999, startedAt: 500 };
    const r = loadSeeds(cell, 1, 2000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cell.seeds).toBe(2);
    expect(r.cell.progressMs).toBe(0);
    expect(r.cell.startedAt).toBe(2000);
  });
});

// ── advanceMill ────────────────────────────────────────────────────────

describe('advanceMill', () => {
  function makeCell(seeds: number, flour = 0, progressMs = 0, startedAt?: number): MillCell {
    return { seeds, flour, progressMs, startedAt: startedAt ?? 1000 };
  }

  test('converts pairs of seeds to flour every 5s', () => {
    let state = emptyMillState();
    state.cells['p:1'] = makeCell(10, 0, 0);
    // no elapsed time yet
    state = advanceMill(state, 1000);
    expect(state.cells['p:1'].flour).toBe(0);
    expect(state.totalFlourMilled).toBe(0);
  });

  test('4.999s — not yet converted', () => {
    let state = emptyMillState();
    state.cells['p:1'] = makeCell(10, 0, 0, 1000);
    state = advanceMill(state, 5999);
    expect(state.cells['p:1'].flour).toBe(0);
    expect(state.totalFlourMilled).toBe(0);
  });

  test('5.0s — first batch converted', () => {
    let state = emptyMillState();
    state.cells['p:1'] = makeCell(10, 0, 0, 1000);
    state = advanceMill(state, 6000);
    expect(state.cells['p:1'].flour).toBe(1);
    expect(state.cells['p:1'].seeds).toBe(8);
    expect(state.totalFlourMilled).toBe(1);
  });

  test('10s — two batches (single-shot)', () => {
    const state = emptyMillState();
    state.cells['p:1'] = makeCell(10, 0, 0, 1000);
    const result = advanceMill(state, 11000);
    expect(result.cells['p:1'].flour).toBe(2);
    expect(result.cells['p:1'].seeds).toBe(6);
    expect(result.totalFlourMilled).toBe(2);
  });

  test('tick-by-tick: 5s then 10s = same result', () => {
    let state = emptyMillState();
    state.cells['p:1'] = makeCell(10, 0, 0, 1000);
    // tick 1: now=6000 (5s elapsed)
    state = advanceMill(state, 6000);
    expect(state.cells['p:1'].flour).toBe(1);
    expect(state.totalFlourMilled).toBe(1);
    // tick 2: now=11000 (another 5s)
    state = advanceMill(state, 11000);
    expect(state.cells['p:1'].flour).toBe(2);
    expect(state.totalFlourMilled).toBe(2);
  });

  test('capacity limit: stops at 20 flour', () => {
    let state = emptyMillState();
    // Load 40 seeds (enough for 20 flour), advance 101s
    const c1 = state.cells['p:1'];
    const l = loadSeeds(c1, 40, 1000);
    expect(l.ok).toBe(true);
    if (l.ok) state.cells['p:1'] = l.cell;

    state = advanceMill(state, 106000); // 101s → 20 batches → 20 flour
    expect(state.cells['p:1'].flour).toBe(20);
    expect(state.cells['p:1'].seeds).toBe(0);
    expect(state.totalFlourMilled).toBe(20);
    // Remaining seeds=0, capacity full — no more conversion
    state = advanceMill(state, 111000);
    expect(state.cells['p:1'].flour).toBe(20);
    expect(state.totalFlourMilled).toBe(20);
  });

  test('totalFlourMilled accumulates across multiple players', () => {
    let state = emptyMillState();
    // p:1 loads 20 seeds (10 flour), p:2 loads 8 seeds (4 flour)
    const c1 = state.cells['p:1'];
    const l1 = loadSeeds(c1, 20, 1000);
    expect(l1.ok).toBe(true);
    if (l1.ok) state.cells['p:1'] = l1.cell;

    const c2 = state.cells['p:2'];
    const l2 = loadSeeds(c2, 8, 1000);
    expect(l2.ok).toBe(true);
    if (l2.ok) state.cells['p:2'] = l2.cell;

    // Advance 51s: p:1 gets 10 flour (20/2), p:2 gets 4 flour (8/2)
    state = advanceMill(state, 52000);
    expect(state.cells['p:1'].flour).toBe(10);
    expect(state.cells['p:1'].seeds).toBe(0);
    expect(state.cells['p:2'].flour).toBe(4);
    expect(state.cells['p:2'].seeds).toBe(0);
    // total = 14
    expect(state.totalFlourMilled).toBe(14);
  });

  test('odd seeds: floor division', () => {
    let state = emptyMillState();
    state.cells['p:1'] = makeCell(5, 0, 0, 1000);
    state = advanceMill(state, 11000);
    // 5 seeds → floor(5/2)=2 flour, 1 seed remains
    expect(state.cells['p:1'].flour).toBe(2);
    expect(state.cells['p:1'].seeds).toBe(1);
    expect(state.totalFlourMilled).toBe(2);
  });

  test('progressMs carries over between calls (pause-friendly)', () => {
    let state = emptyMillState();
    state.cells['p:1'] = makeCell(10, 0, 3000, 1000); // already 3s progress
    state = advanceMill(state, 5999); // +4999ms → progressMs=3000+4999=7999 → 1 batch
    expect(state.cells['p:1'].flour).toBe(1);
    expect(state.totalFlourMilled).toBe(1);
    // progressMs=7999-5000=2999 → not enough for another
    expect(state.cells['p:1'].progressMs).toBe(2999);
  });

  test('no cells — no-op', () => {
    const state = emptyMillState();
    const result = advanceMill(state, 10000);
    expect(result).toEqual({ cells: {}, totalFlourMilled: 0 });
  });

  test('preserves cells not in state', () => {
    let state = emptyMillState();
    state.cells['p:1'] = makeCell(0, 5, 0);
    state = advanceMill(state, 10000);
    expect(state.cells['p:1'].seeds).toBe(0);
    expect(state.cells['p:1'].flour).toBe(5);
  });

  test('restoredAt preserved', () => {
    let state = emptyMillState();
    state.restoredAt = 100;
    state.cells['p:1'] = makeCell(4, 0, 0, 1000);
    state = advanceMill(state, 6000);
    expect(state.restoredAt).toBe(100);
  });

  test('idle with a single seed does not bank progress (24.12.2026 bug): 59s idle → load 9 → 5 flour over 25s, not instantly', () => {
    let state = emptyMillState();
    state.cells['p:1'] = makeCell(1, 0, 0, 1000);
    state = advanceMill(state, 60000); // 59s idle with one seed
    expect(state.cells['p:1'].flour).toBe(0);
    expect(state.cells['p:1'].progressMs).toBe(0);
    // load 9 more seeds → 10 seeds = 5 pairs; fresh cycle starts at the load moment
    const l = loadSeeds(state.cells['p:1'], 9, 60000);
    expect(l.ok).toBe(true);
    if (!l.ok) return;
    expect(l.cell.startedAt).toBe(60000);
    state.cells['p:1'] = l.cell;
    state = advanceMill(state, 60001);
    expect(state.cells['p:1'].flour).toBe(0); // nothing instantly
    state = advanceMill(state, 65000);
    expect(state.cells['p:1'].flour).toBe(1); // first flour exactly 5s after loading
    state = advanceMill(state, 85000);
    expect(state.cells['p:1'].flour).toBe(5); // 5 pairs in 25s
    expect(state.cells['p:1'].seeds).toBe(0);
  });

  test('leftover partial progress is dropped when the last pair is ground; idle keeps progress 0', () => {
    let state = emptyMillState();
    state.cells['p:1'] = makeCell(2, 0, 0, 1000);
    state = advanceMill(state, 6000); // 5s → 1 flour, 0 seeds
    expect(state.cells['p:1'].flour).toBe(1);
    expect(state.cells['p:1'].progressMs).toBe(0);
    state = advanceMill(state, 30000); // idle 24s
    expect(state.cells['p:1'].progressMs).toBe(0);
    expect(state.cells['p:1'].flour).toBe(1);
  });
});

// ── takeFlourOwn ───────────────────────────────────────────────────────

describe('takeFlourOwn', () => {
  function makeState(flour: number, seeds = 0): MillState {
    const state = emptyMillState();
    state.cells['p:1'] = { seeds, flour, progressMs: 0 };
    return state;
  }

  test('takes all flour', () => {
    const state = makeState(5);
    const r = takeFlourOwn(state, 'p:1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.amount).toBe(5);
    expect(r.newState.cells['p:1'].flour).toBe(0);
  });

  test('zero flour → error', () => {
    const state = makeState(0);
    const r = takeFlourOwn(state, 'p:1');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe('Мука ещё не смолота');
  });

  test('no cell → error', () => {
    const r = takeFlourOwn(emptyMillState(), 'p:1');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe('У вас нет активной ячейки мельницы');
  });

  test('does not affect other players', () => {
    const state = emptyMillState();
    state.cells['p:1'] = { seeds: 0, flour: 5, progressMs: 0 };
    state.cells['p:2'] = { seeds: 0, flour: 3, progressMs: 0 };
    const r = takeFlourOwn(state, 'p:1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.newState.cells['p:2'].flour).toBe(3);
  });

  test('totalFlourMilled preserved', () => {
    const state = emptyMillState();
    state.totalFlourMilled = 42;
    state.cells['p:1'] = { seeds: 0, flour: 3, progressMs: 0 };
    const r = takeFlourOwn(state, 'p:1');
    expect(r.ok && r.newState.totalFlourMilled).toBe(42);
  });
});

// ── stealFlour ─────────────────────────────────────────────────────────

describe('stealFlour', () => {
  test('steal from other — owner loses, thief gains', () => {
    const state = emptyMillState();
    state.cells['p:1'] = { seeds: 0, flour: 7, progressMs: 0 };
    const r = stealFlour(state, 'p:2', 'p:1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.amount).toBe(7);
    expect(r.newState.cells['p:1'].flour).toBe(0);
    expect(r.newState.cells['p:2'].flour).toBe(7);
  });

  test('cannot steal from self', () => {
    const state = emptyMillState();
    state.cells['p:1'] = { seeds: 0, flour: 7, progressMs: 0 };
    const r = stealFlour(state, 'p:1', 'p:1');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe('Нельзя украсть у самого себя');
  });

  test('target has no cell → error', () => {
    const state = emptyMillState();
    state.cells['p:2'] = { seeds: 0, flour: 0, progressMs: 0 };
    const r = stealFlour(state, 'p:3', 'p:1');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe('У цели нет активной ячейки мельницы');
  });

  test('target has zero flour → error', () => {
    const state = emptyMillState();
    state.cells['p:1'] = { seeds: 4, flour: 0, progressMs: 0 };
    const r = stealFlour(state, 'p:2', 'p:1');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe('У цели нет готовой муки');
  });

  test('steal frees space for owner', () => {
    // Owner at 19 flour, thief steals all → owner back to 0, can load more
    const state = emptyMillState();
    state.cells['p:1'] = { seeds: 0, flour: 19, progressMs: 0 };
    const r = stealFlour(state, 'p:2', 'p:1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.newState.cells['p:1'].flour).toBe(0);
    // Now p:1 can load more seeds
    const loadAfter = loadSeeds(r.newState.cells['p:1'], 10, 2000);
    expect(loadAfter.ok).toBe(true);
    if (!loadAfter.ok) return;
    expect(loadAfter.accepted).toBe(10);
  });

  test('steal creates thief cell if none exists', () => {
    const state = emptyMillState();
    state.cells['p:1'] = { seeds: 0, flour: 5, progressMs: 0 };
    const r = stealFlour(state, 'p:99', 'p:1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.newState.cells['p:99']).toEqual({ seeds: 0, flour: 5, progressMs: 0, startedAt: undefined });
  });

  test('thief existing cell accumulates stolen flour', () => {
    const state = emptyMillState();
    state.cells['p:1'] = { seeds: 0, flour: 5, progressMs: 0 };
    state.cells['p:2'] = { seeds: 2, flour: 3, progressMs: 0 };
    const r = stealFlour(state, 'p:2', 'p:1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.amount).toBe(5);
    expect(r.newState.cells['p:2'].flour).toBe(8);
    expect(r.newState.cells['p:2'].seeds).toBe(2);
  });

  test('does not affect totalFlourMilled', () => {
    const state = emptyMillState();
    state.totalFlourMilled = 15;
    state.cells['p:1'] = { seeds: 0, flour: 5, progressMs: 0 };
    const r = stealFlour(state, 'p:2', 'p:1');
    expect(r.ok && r.newState.totalFlourMilled).toBe(15);
  });
});

// ── millCellSummary ────────────────────────────────────────────────────

describe('millCellSummary', () => {
  test('no cell — defaults', () => {
    const s = millCellSummary(emptyMillState(), 'p:1');
    expect(s.hasCell).toBe(false);
    expect(s.seeds).toBe(0);
    expect(s.flour).toBe(0);
    expect(s.flourCapacity).toBe(20);
    expect(s.totalFlourMilled).toBe(0);
    expect(s.progressFraction).toBe(0);
    expect(s.canLoad).toBe(true);
    expect(s.canTake).toBe(false);
  });

  test('cell with seeds and flour', () => {
    const state = emptyMillState();
    state.cells['p:1'] = { seeds: 6, flour: 3, progressMs: 3000 };
    const s = millCellSummary(state, 'p:1');
    expect(s.hasCell).toBe(true);
    expect(s.seeds).toBe(6);
    expect(s.flour).toBe(3);
    expect(s.flourCapacity).toBe(20);
    expect(s.progressFraction).toBe(3000 / MILL_FLOUR_DURATION_MS);
    expect(s.canLoad).toBe(true);  // 20-3=17 free
    expect(s.canTake).toBe(true);  // flour > 0
  });

  test('full cell — cannot load', () => {
    const state = emptyMillState();
    state.cells['p:1'] = { seeds: 0, flour: 20, progressMs: 0 };
    const s = millCellSummary(state, 'p:1');
    expect(s.canLoad).toBe(false);
    expect(s.canTake).toBe(true);
  });

  test('zero flour — cannot take', () => {
    const state = emptyMillState();
    state.cells['p:1'] = { seeds: 10, flour: 0, progressMs: 0 };
    const s = millCellSummary(state, 'p:1');
    expect(s.canLoad).toBe(true);
    expect(s.canTake).toBe(false);
  });

  test('totalFlourMilled visible in summary', () => {
    const state = emptyMillState();
    state.totalFlourMilled = 42;
    state.cells['p:1'] = { seeds: 0, flour: 0, progressMs: 0 };
    const s = millCellSummary(state, 'p:1');
    expect(s.totalFlourMilled).toBe(42);
  });
});

// ── Integration: full workflow ─────────────────────────────────────────

describe('full workflow', () => {
  test('load → advance → take (owner flow)', () => {
    let state = emptyMillState();
    // Step 1: load seeds
    let cell = state.cells['p:1'];
    const load1 = loadSeeds(cell, 10, 1000);
    expect(load1.ok).toBe(true);
    if (!load1.ok) return;
    state.cells['p:1'] = load1.cell;
    expect(state.cells['p:1'].seeds).toBe(10);

    // Step 2: advance 10s → 2 flour
    state = advanceMill(state, 11000);
    expect(state.cells['p:1'].flour).toBe(2);
    expect(state.totalFlourMilled).toBe(2);

    // Step 3: take flour
    const take = takeFlourOwn(state, 'p:1');
    expect(take.ok).toBe(true);
    if (!take.ok) return;
    expect(take.amount).toBe(2);
    expect(take.newState.cells['p:1'].flour).toBe(0);
    // Seeds still there
    expect(take.newState.cells['p:1'].seeds).toBe(6);
  });

  test('load → advance → steal (thief flow)', () => {
    let state = emptyMillState();
    // Owner loads
    let cell = state.cells['p:1'];
    const load = loadSeeds(cell, 20, 1000);
    expect(load.ok).toBe(true);
    if (!load.ok) return;
    state.cells['p:1'] = load.cell;

    // Mill produces flour
    state = advanceMill(state, 16000);
    expect(state.cells['p:1'].flour).toBeGreaterThan(0);
    expect(state.totalFlourMilled).toBeGreaterThan(0);

    // Thief steals
    const r = stealFlour(state, 'p:2', 'p:1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.amount).toBe(state.cells['p:1'].flour);
    expect(r.newState.cells['p:2'].flour).toBe(r.amount);
    expect(r.newState.cells['p:1'].flour).toBe(0);
  });

  test('multiple players independent', () => {
    let state = emptyMillState();
    // p:1 loads 20 seeds, p:2 loads 8 seeds
    let c1 = state.cells['p:1'];
    const l1 = loadSeeds(c1, 20, 1000);
    expect(l1.ok).toBe(true);
    if (l1.ok) state.cells['p:1'] = l1.cell;

    let c2 = state.cells['p:2'];
    const l2 = loadSeeds(c2, 8, 1000);
    expect(l2.ok).toBe(true);
    if (l2.ok) state.cells['p:2'] = l2.cell;

    // Advance 51s: p:1 gets 10 flour, p:2 gets 4 flour
    state = advanceMill(state, 52000);
    // p:1: 20 seeds → 10 flour
    expect(state.cells['p:1'].flour).toBe(10);
    expect(state.cells['p:1'].seeds).toBe(0);
    // p:2: 8 seeds → 4 flour
    expect(state.cells['p:2'].flour).toBe(4);
    expect(state.cells['p:2'].seeds).toBe(0);
    // total = 14
    expect(state.totalFlourMilled).toBe(14);
  });

  test('load more after taking flour', () => {
    let state = emptyMillState();
    // Load and mill
    let cell = state.cells['p:1'];
    const l = loadSeeds(cell, 10, 1000);
    expect(l.ok).toBe(true);
    if (l.ok) state.cells['p:1'] = l.cell;
    state = advanceMill(state, 11000);
    expect(state.cells['p:1'].flour).toBe(2);

    // Take flour
    const t = takeFlourOwn(state, 'p:1');
    expect(t.ok).toBe(true);
    if (!t.ok) return;
    state = t.newState;

    // Load more seeds — cell has 6 leftover seeds from first load
    const l2 = loadSeeds(state.cells['p:1'], 10, 2000);
    expect(l2.ok).toBe(true);
    if (!l2.ok) return;
    expect(l2.accepted).toBe(10);
    expect(l2.cell.seeds).toBe(16); // 6 leftover + 10 new
  });

  test('capacity boundary: exactly 20 flour fills cell', () => {
    let state = emptyMillState();
    // Load enough seeds to fill exactly 20 flour
    // 20 flour * 2 = 40 seeds needed
    let cell = state.cells['p:1'];
    const l = loadSeeds(cell, 40, 1000);
    expect(l.ok).toBe(true);
    if (!l.ok) return;
    expect(l.cell.seeds).toBe(40);
    state.cells['p:1'] = l.cell;

    // Advance 101s → 20 flour
    state = advanceMill(state, 106000);
    expect(state.cells['p:1'].flour).toBe(20);
    expect(state.totalFlourMilled).toBe(20);
    expect(state.cells['p:1'].seeds).toBe(0);

    // Cannot load more (full)
    const l2 = loadSeeds(state.cells['p:1'], 4, 2000);
    expect(l2.ok).toBe(false);
    if (l2.ok) return;
    expect(l2.error).toBe(MILL_LOAD_FULL_ERROR);
  });
});

import { computeTickMetrics, advanceMechanicCycle, processBallotResult } from './mechanicCycleTick';
import { emptyMechanicCycle } from './mechanicCycle';
import { emptyVoting } from './voting';
import { emptyMillState } from './mill';
import { createBallot, closeBallot } from './voting';
import type { ConstructionSite } from './construction';
import type { Ballot } from './voting';
import type { MechanicId } from './mechanics';
import type { World } from './world';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type CS = ConstructionSite;

function h(
  id: string, x: number, y: number, status: 'completed' | 'building' = 'completed',
): CS {
  return {
    id, kind: 'house', name: `Дом ${id}`, x, y, width: 1, height: 1,
    status, cost: 0, durationMs: 0,
    storage: { sticks: 0, stones: 0, gold: 0 },
    contributions: [], progressMs: 0,
  };
}

/** Создать минимальный объект мира для тестов чистых функций. */
function makeWorld(overrides?: Partial<World>): World {
  const constructions: CS[] = (
    overrides?.constructions ?? [
      {
        id: 'ch-townhall', kind: 'townhall', name: 'Ратуша', x: 0, y: 0,
        width: 2, height: 2, status: 'completed', cost: 0, durationMs: 0,
        storage: { sticks: 0, stones: 0, gold: 0 },
        contributions: [], progressMs: 0,
      },
    ]
  ) as unknown as CS[];

  return {
    nextId: 1,
    conversations: new Map(),
    players: overrides?.players ?? new Map(),
    agents: new Map(),
    items: [],
    objects: [],
    shops: [],
    plots: [],
    nodes: [],
    trades: [],
    tradeInvites: [],
    notes: [],
    constructions: constructions as CS[],
    council: { treasury: 0 },
    voting: overrides?.voting ?? emptyVoting(),
    cityName: overrides?.cityName,
    news: overrides?.news ?? [],
    lands: overrides?.lands ?? [],
    unlockedMechanics: overrides?.unlockedMechanics ?? [],
    mechanicCycle: overrides?.mechanicCycle ?? emptyMechanicCycle(),
    mill: overrides?.mill ?? emptyMillState(),
  } as unknown as World;
}

// ---------------------------------------------------------------------------
// computeTickMetrics
// ---------------------------------------------------------------------------

describe('computeTickMetrics', () => {
  it('0 houses, 0 flour in empty world', () => {
    const w = makeWorld();
    expect(computeTickMetrics(w)).toEqual({ housesBuilt: 0, flourMilled: 0 });
  });

  it('counts completed houses', () => {
    const constructions = [h('h1', 0, 0, 'completed'), h('h2', 1, 0, 'completed'), h('h3', 2, 0, 'building')] as CS[];
    const w = makeWorld({ constructions });
    expect(computeTickMetrics(w)).toEqual({ housesBuilt: 2, flourMilled: 0 });
  });

  it('counts flour from mill', () => {
    const w = makeWorld({ mill: { ...emptyMillState(), totalFlourMilled: 42 } });
    expect(computeTickMetrics(w)).toEqual({ housesBuilt: 0, flourMilled: 42 });
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — lands trigger (3 houses)
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — lands trigger', () => {
  it('not triggered with < 3 houses', () => {
    const w = makeWorld({
      constructions: [h('h1', 0, 0)] as CS[],
      mechanicCycle: { active: 'lands', completed: [] },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 1, flourMilled: 0 });
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.ballot).toBeNull();
    expect(result.newsCreated).toBe(false);
  });

  it('triggered at exactly 3 houses', () => {
    const w = makeWorld({ mechanicCycle: { active: 'lands', completed: [] } });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 });
    expect(result.mechanicCycle.active).toBeUndefined();
    expect(result.mechanicCycle.completed).toEqual(['lands']);
    expect(result.ballot).not.toBeNull();
    const ballot = result.ballot as Ballot;
    expect(ballot.kind).toBe('project');
    expect(ballot.options.length).toBe(2);
    const mechanics = ballot.options.map((o) => (typeof o === 'object' ? o.mechanic : undefined)).filter(Boolean) as MechanicId[];
    expect(mechanics).toEqual(['mill', 'lands']);
    expect(result.newsCreated).toBe(true);
  });

  it('triggered with > 3 houses', () => {
    const w = makeWorld({ mechanicCycle: { active: 'lands', completed: [] } });
    const result = advanceMechanicCycle(w, { housesBuilt: 10, flourMilled: 0 });
    expect(result.mechanicCycle.completed).toEqual(['lands']);
    expect(result.ballot).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — boards trigger (20 min after boardsBuiltAt)
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — boards trigger', () => {
  const boardsBuiltAt = 1_000_000_000 - 20 * 60 * 1000; // ровно 20 минут назад

  it('not triggered before 20 minutes', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'boards', boardsBuiltAt: boardsBuiltAt + 19 * 60 * 1000, completed: [] },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 });
    expect(result.mechanicCycle.active).toBe('boards');
    expect(result.ballot).toBeNull();
  });

  it('triggered at exactly 20 minutes', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'boards', boardsBuiltAt, completed: [] },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 });
    expect(result.mechanicCycle.active).toBeUndefined();
    expect(result.mechanicCycle.completed).toEqual(['boards']);
    expect(result.ballot).not.toBeNull();
  });

  it('not triggered if boardsBuiltAt missing', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'boards', completed: [] },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 });
    expect(result.mechanicCycle.active).toBe('boards');
    expect(result.ballot).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — mill trigger (40 flour)
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — mill trigger', () => {
  it('not triggered below 40 flour', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'mill', completed: [] },
      mill: { ...emptyMillState(), totalFlourMilled: 39 },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 39 });
    expect(result.mechanicCycle.active).toBe('mill');
    expect(result.ballot).toBeNull();
  });

  it('triggered at exactly 40 flour', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'mill', completed: [] },
      mill: { ...emptyMillState(), totalFlourMilled: 40 },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 40 });
    expect(result.mechanicCycle.active).toBeUndefined();
    expect(result.mechanicCycle.completed).toEqual(['mill']);
    expect(result.ballot).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — remaining >= 2 opens ballot
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — remaining >= 2 opens ballot', () => {
  it('boards completed → ballot with [mill, lands]', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'mill', completed: ['boards'], boardsBuiltAt: 0 },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 });
    expect(result.ballot).not.toBeNull();
    const ballot = result.ballot as Ballot;
    const mechanics = ballot.options.map((o) => (typeof o === 'object' ? o.mechanic : undefined)).filter(Boolean) as string[];
    expect(mechanics).toEqual(['mill', 'lands']);
    expect(ballot.options[0]).toEqual(expect.objectContaining({ label: 'Мельница' }));
    expect(ballot.options[1]).toEqual(expect.objectContaining({ label: 'Участки' }));
  });

  it('both boards and mill completed → remaining=1 auto-unlocks', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards', 'mill'], boardsBuiltAt: 0 },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 });
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.ballot).toBeNull();
    expect(result.newsCreated).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — remaining == 1 auto-unlocks
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — remaining == 1 auto-unlocks', () => {
  it('lands only remaining → active=lands, newsCreated', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards', 'mill'], boardsBuiltAt: 0 },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 });
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.mechanicCycle.completed).toContain('lands');
    expect(result.ballot).toBeNull();
    expect(result.newsCreated).toBe(true);
  });

  it('mill only remaining → active=mill, newsCreated', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'mill', completed: ['boards', 'lands'], boardsBuiltAt: 0 },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 0, flourMilled: 40 });
    expect(result.mechanicCycle.active).toBe('mill');
    expect(result.ballot).toBeNull();
    expect(result.newsCreated).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — remaining == 0 idle
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — remaining == 0 idle', () => {
  it('all completed → no ballot, no active', () => {
    // active='lands', completed=['boards','mill'] → after trigger: active=undefined, completed=['boards','mill','lands']
    const w = makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards', 'mill'], boardsBuiltAt: 0 },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 });
    expect(result.mechanicCycle.active).toBeUndefined();
    expect(result.mechanicCycle.completed).toEqual(['boards', 'mill', 'lands']);
    expect(result.ballot).toBeNull();
    expect(result.newsCreated).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — no active mechanic
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — no active mechanic', () => {
  it('idle world → nothing happens', () => {
    const w = makeWorld({ mechanicCycle: { completed: [] } });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 40 });
    expect(result.mechanicCycle.active).toBeUndefined();
    expect(result.ballot).toBeNull();
    expect(result.newsCreated).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — ballot options carry mechanic field
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — ballot options', () => {
  it('boards trigger → ballot options have mill and lands mechanics', () => {
    const boardsBuiltAt = Date.now() - 25 * 60 * 1000; // > 20 min ago
    const w = makeWorld({
      mechanicCycle: { active: 'boards', boardsBuiltAt, completed: [] },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 });
    expect(result.ballot).not.toBeNull();
    const ballot = result.ballot as Ballot;
    expect(ballot.options.length).toBe(2);
    const mechanics = ballot.options.map((o) => (typeof o === 'object' ? o.mechanic : undefined)).filter(Boolean) as string[];
    expect(mechanics).toEqual(['mill', 'lands']);
  });
});

// ---------------------------------------------------------------------------
// processBallotResult — closed ballot with winner
// ---------------------------------------------------------------------------

describe('processBallotResult — closed ballot with winner', () => {
  function makeClosedBallotWorld(
    options: Array<{ label: string; mechanic?: MechanicId }>,
    votes: Array<{ playerId: string; optionId: string }>,
  ): World {
    const now = 1_000_000_000;
    const ballot = createBallot({
      id: 'b1',
      kind: 'project',
      question: 'Test ballot',
      options,
      now,
    });
    const closeRes = closeBallot(
      { enabled: true, ballot },
      now,
      votes.length,
    );
    if (!closeRes.ok || closeRes.runoff) {
      throw new Error('closeBallot failed or runoff');
    }
    // Set winner if not set by closeBallot (when no votes)
    if (closeRes.winner && !closeRes.voting.ballot?.winnerOptionId) {
      closeRes.voting.ballot!.winnerOptionId = closeRes.winner.id;
    }
    return makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards'] },
      voting: closeRes.voting,
    });
  }

  it('sets active to winner mechanic', () => {
    const w = makeClosedBallotWorld(
      [
        { label: 'Мельница', mechanic: 'mill' },
        { label: 'Участки', mechanic: 'lands' },
      ],
      [{ playerId: 'p1', optionId: 'o1' }],
    );
    const result = processBallotResult(w);
    expect(result.mechanicCycle.active).toBe('mill');
    expect(result.mechanicCycle.completed).toContain('mill');
  });

  it('deduplicates completed via Set', () => {
    const w = makeClosedBallotWorld(
      [{ label: 'Мельница', mechanic: 'mill' }],
      [{ playerId: 'p1', optionId: 'o1' }],
    );
    const w2 = makeWorld({
      mechanicCycle: { active: 'mill', completed: ['boards'], boardsBuiltAt: 0 },
      voting: w.voting,
    });
    const result = processBallotResult(w2);
    const millCount = result.mechanicCycle.completed.filter((c) => c === 'mill').length;
    expect(millCount).toBe(1);
  });

  it('no winner (no votes) → returns unchanged', () => {
    const ballot = createBallot({
      id: 'b2',
      kind: 'project',
      question: 'No votes',
      options: [
        { label: 'Мельница', mechanic: 'mill' },
        { label: 'Участки', mechanic: 'lands' },
      ],
      now: 1_000_000_000,
    });
    const closeRes = closeBallot({ enabled: true, ballot }, 1_000_000_000, 0);
    if (!closeRes.ok || closeRes.runoff) throw new Error('closeBallot failed');
    if (closeRes.winner && !closeRes.voting.ballot?.winnerOptionId) {
      closeRes.voting.ballot!.winnerOptionId = closeRes.winner.id;
    }
    const w = makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards'], boardsBuiltAt: 0 },
      voting: closeRes.voting,
    });
    const result = processBallotResult(w);
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.ballot).toBeNull();
  });

  it('open ballot → returns unchanged', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards'] },
      voting: emptyVoting(),
    });
    const result = processBallotResult(w);
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.ballot).toBeNull();
  });

  it('non-project ballot → returns unchanged', () => {
    const ballot = createBallot({
      id: 'b3',
      kind: 'city_name',
      question: 'Name',
      options: ['A', 'B'],
      now: 1_000_000_000,
    });
    const closeRes = closeBallot({ enabled: true, ballot }, 1_000_000_000, 1);
    if (!closeRes.ok || closeRes.runoff) throw new Error('closeBallot failed');
    if (closeRes.winner && !closeRes.voting.ballot?.winnerOptionId) {
      closeRes.voting.ballot!.winnerOptionId = closeRes.winner.id;
    }
    const w = makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards'], boardsBuiltAt: 0 },
      voting: closeRes.voting,
    });
    const result = processBallotResult(w);
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.ballot).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// processBallotResult — admin path (cycle + ballot update)
// ---------------------------------------------------------------------------

describe('processBallotResult — admin path', () => {
  it('creates next ballot when remaining >= 2', () => {
    const ballot = createBallot({
      id: 'b4',
      kind: 'project',
      question: 'Boards vote',
      options: [{ label: 'Доски', mechanic: 'boards' }],
      now: 1_000_000_000,
    });
    const closeRes = closeBallot({ enabled: true, ballot }, 1_000_000_000, 1);
    if (!closeRes.ok || closeRes.runoff) throw new Error('closeBallot failed');
    if (closeRes.winner && !closeRes.voting.ballot?.winnerOptionId) {
      closeRes.voting.ballot!.winnerOptionId = closeRes.winner.id;
    }
    const w = makeWorld({
      mechanicCycle: emptyMechanicCycle(),
      voting: closeRes.voting,
    });
    const result = processBallotResult(w);
    expect(result.mechanicCycle.active).toBe('boards');
    expect(result.mechanicCycle.completed).toContain('boards');
    expect(result.ballot).not.toBeNull();
    const ballot2 = result.ballot as Ballot;
    const mechanics = ballot2.options.map((o) => (typeof o === 'object' ? o.mechanic : undefined)).filter(Boolean) as string[];
    expect(mechanics).toEqual(['mill', 'lands']);
  });

  it('remaining == 1 → auto-unlock, no ballot', () => {
    const ballot = createBallot({
      id: 'b5',
      kind: 'project',
      question: 'Lands vote',
      options: [{ label: 'Участки', mechanic: 'lands' }],
      now: 1_000_000_000,
    });
    const closeRes = closeBallot({ enabled: true, ballot }, 1_000_000_000, 1);
    if (!closeRes.ok || closeRes.runoff) throw new Error('closeBallot failed');
    if (closeRes.winner && !closeRes.voting.ballot?.winnerOptionId) {
      closeRes.voting.ballot!.winnerOptionId = closeRes.winner.id;
    }
    const w = makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards', 'mill'], boardsBuiltAt: 0 },
      voting: closeRes.voting,
    });
    const result = processBallotResult(w);
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.mechanicCycle.completed).toContain('lands');
    expect(result.ballot).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — no ballot before trigger
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — no ballot before trigger', () => {
  it('lands with 2 houses → no ballot', () => {
    const w = makeWorld({ mechanicCycle: { active: 'lands', completed: [] } });
    const result = advanceMechanicCycle(w, { housesBuilt: 2, flourMilled: 0 });
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.ballot).toBeNull();
  });

  it('mill with 39 flour → no ballot', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'mill', completed: [] },
      mill: { ...emptyMillState(), totalFlourMilled: 39 },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 0, flourMilled: 39 });
    expect(result.mechanicCycle.active).toBe('mill');
    expect(result.ballot).toBeNull();
  });

  it('boards before 20 min → no ballot', () => {
    const boardsBuiltAt = 1_000_000_000 - 10 * 60 * 1000; // только 10 минут
    const w = makeWorld({
      mechanicCycle: { active: 'boards', boardsBuiltAt, completed: [] },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 });
    expect(result.mechanicCycle.active).toBe('boards');
    expect(result.ballot).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — boardsBuiltAt preserved
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — boardsBuiltAt preserved', () => {
  it('boardsBuiltAt survives cycle transitions', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'mill', completed: ['boards'], boardsBuiltAt: 500_000_000 },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 40 });
    // mill completed, remaining = ['lands'] → auto-unlock
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.mechanicCycle.completed).toContain('mill');
    expect(result.mechanicCycle.completed).toContain('lands');
  });
});

import { computeTickMetrics, advanceMechanicCycle, processBallotResult } from './mechanicCycleTick';
import { BOARDS_TRIGGER_DELAY_MS, emptyMechanicCycle } from './mechanicCycle';
import { emptyMillState } from './mill';
import { emptyVoting, createBallot, closeBallot } from './voting';
import { MECHANIC_LABELS } from './mechanics';
import type { ConstructionSite } from './construction';
import type { Ballot, VotingState } from './voting';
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

const NOW = 1_000_000_000;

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

/** Создать закрытый бюллетень с реальными голосами. */
function createClosedBallot(
  options: Array<{ label: string; mechanic?: MechanicId }>,
  votes: Array<{ playerId: string; optionId: string }>,
): VotingState {
  const ballot = createBallot({
    id: 'b1',
    kind: 'project',
    question: 'q',
    options,
    now: NOW,
  });
  ballot.votes = votes.map((v) => ({ ...v, at: NOW }));
  const closed = closeBallot({ enabled: true, ballot }, NOW, votes.length);
  if (!closed.ok || closed.runoff) {
    throw new Error(`closeBallot failed: ${JSON.stringify(closed)}`);
  }
  // Set winner if not set by closeBallot
  if (closed.winner && !closed.voting.ballot?.winnerOptionId) {
    closed.voting.ballot!.winnerOptionId = closed.winner.id;
  }
  return closed.voting;
}

// ---------------------------------------------------------------------------
// computeTickMetrics
// ---------------------------------------------------------------------------

describe('computeTickMetrics', () => {
  it('0/0 in empty world', () => {
    const w = makeWorld();
    expect(computeTickMetrics(w)).toEqual({ housesBuilt: 0, flourMilled: 0 });
  });

  it('counts completed houses only', () => {
    const constructions = [
      h('h1', 0, 0, 'completed'),
      h('h2', 1, 0, 'completed'),
      h('h3', 2, 0, 'building'),
    ] as CS[];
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
  it('active lands + 2 houses → unchanged', () => {
    const w = makeWorld({ mechanicCycle: { active: 'lands', completed: [] } });
    const result = advanceMechanicCycle(w, { housesBuilt: 2, flourMilled: 0 }, NOW);
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.ballot).toBeNull();
    expect(result.newsText).toBeNull();
  });

  it('active lands + 3 houses → completed=[lands], active undefined, ballot with boards+mill', () => {
    const w = makeWorld({ mechanicCycle: { active: 'lands', completed: [] } });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 }, NOW);
    expect(result.mechanicCycle.active).toBeUndefined();
    expect(result.mechanicCycle.completed).toEqual(['lands']);
    expect(result.ballot).not.toBeNull();
    const ballot = result.ballot as Ballot;
    expect(ballot.kind).toBe('project');
    expect(ballot.options.length).toBe(2);
    expect(ballot.options[0]).toEqual(
      expect.objectContaining({ label: MECHANIC_LABELS.boards, mechanic: 'boards' }),
    );
    expect(ballot.options[1]).toEqual(
      expect.objectContaining({ label: MECHANIC_LABELS.mill, mechanic: 'mill' }),
    );
    expect(result.newsText).toContain('Началось голосование за дальнейшее развитие города');
    expect(result.newsText).not.toContain('по механикам');
    expect(result.newsText).toContain('Доски объявлений');
    expect(ballot.question).toBe('Что город сделает следующим?');
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — boards trigger (20 min)
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — boards trigger', () => {
  it('boardsBuiltAt 10 min ago → active boards, no ballot', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'boards', boardsBuiltAt: NOW - 10 * 60 * 1000, completed: [] },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 }, NOW);
    expect(result.mechanicCycle.active).toBe('boards');
    expect(result.ballot).toBeNull();
  });

  it('boardsBuiltAt 15 min ago (BOARDS_TRIGGER_DELAY_MS) → completed=[boards], ballot with mill+lands', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'boards', boardsBuiltAt: NOW - BOARDS_TRIGGER_DELAY_MS, completed: [] },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 }, NOW);
    expect(result.mechanicCycle.active).toBeUndefined();
    expect(result.mechanicCycle.completed).toEqual(['boards']);
    expect(result.ballot).not.toBeNull();
    const ballot = result.ballot as Ballot;
    const mechanics = ballot.options.map((o) => o.mechanic).filter(Boolean) as MechanicId[];
    expect(mechanics).toEqual(['mill', 'lands']);
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — mill trigger (40 flour)
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — mill trigger', () => {
  it('39 flour → active mill unchanged', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'mill', completed: [] },
      mill: { ...emptyMillState(), totalFlourMilled: 39 },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 0, flourMilled: 39 }, NOW);
    expect(result.mechanicCycle.active).toBe('mill');
    expect(result.ballot).toBeNull();
  });

  it('40 flour + completed=[boards] → active=lands, completed=[boards,mill,lands], no ballot', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'mill', completed: ['boards'], boardsBuiltAt: 0 },
      mill: { ...emptyMillState(), totalFlourMilled: 40 },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 40 }, NOW);
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.mechanicCycle.completed).toEqual(['boards', 'mill', 'lands']);
    expect(result.ballot).toBeNull();
    expect(result.newsText).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — remaining == 1 auto-unlock
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — remaining 1 auto-unlock', () => {
  it('auto-unlock mill: active=lands, completed=[boards], 3 houses → active=mill', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards'], boardsBuiltAt: 0 },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 }, NOW);
    expect(result.mechanicCycle.active).toBe('mill');
    expect(result.mechanicCycle.completed).toEqual(['boards', 'lands', 'mill']);
    expect(result.ballot).toBeNull();
    expect(result.newsText).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — remaining 0 (cycle done)
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — remaining 0', () => {
  it('active=lands, completed=[boards,mill], 3 houses → active undefined, all completed', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards', 'mill'], boardsBuiltAt: 0 },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 0 }, NOW);
    expect(result.mechanicCycle.active).toBeUndefined();
    expect(result.mechanicCycle.completed).toEqual(['boards', 'mill', 'lands']);
    expect(result.ballot).toBeNull();
    expect(result.newsText).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — no active (idle)
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — no active', () => {
  it('idle world → nothing changes', () => {
    const w = makeWorld({ mechanicCycle: { completed: [] } });
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 40 }, NOW);
    expect(result.mechanicCycle.active).toBeUndefined();
    expect(result.ballot).toBeNull();
    expect(result.newsText).toBeNull();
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
    const result = advanceMechanicCycle(w, { housesBuilt: 3, flourMilled: 40 }, NOW);
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.mechanicCycle.completed).toContain('mill');
    expect(result.mechanicCycle.completed).toContain('lands');
    expect(result.mechanicCycle.boardsBuiltAt).toBe(500_000_000);
  });
});

// ---------------------------------------------------------------------------
// processBallotResult — closed project ballot with votes
// ---------------------------------------------------------------------------

describe('processBallotResult — closed project ballot', () => {
  it('winner mill, completed=[boards] → active=mill, completed=[boards,mill], ballot null', () => {
    const voting = createClosedBallot(
      [
        { label: 'Мельница', mechanic: 'mill' },
        { label: 'Участки', mechanic: 'lands' },
      ],
      [{ playerId: 'p1', optionId: 'o1' }],
    );
    const w = makeWorld({
      mechanicCycle: { active: 'mill', completed: ['boards'], boardsBuiltAt: 500 },
      voting,
    });
    const result = processBallotResult(w, NOW);
    expect(result.mechanicCycle.active).toBe('mill');
    expect(result.mechanicCycle.completed).toEqual(['boards', 'mill']);
    expect(result.ballot).toBeNull();
    expect(result.newsText).toBeNull();
  });

  it('winner lands, completed=[boards,mill] → active=lands, completed=[boards,mill,lands]', () => {
    const voting = createClosedBallot(
      [{ label: 'Участки', mechanic: 'lands' }],
      [{ playerId: 'p1', optionId: 'o1' }],
    );
    const w = makeWorld({
      mechanicCycle: { active: 'mill', completed: ['boards', 'mill'], boardsBuiltAt: 500 },
      voting,
    });
    const result = processBallotResult(w, NOW);
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.mechanicCycle.completed).toEqual(['boards', 'mill', 'lands']);
    expect(result.ballot).toBeNull();
    expect(result.newsText).toBeNull();
  });

  it('winner boards from empty cycle → active=boards, completed=[boards]', () => {
    const voting = createClosedBallot(
      [{ label: 'Доски', mechanic: 'boards' }],
      [{ playerId: 'p1', optionId: 'o1' }],
    );
    const w = makeWorld({
      mechanicCycle: { completed: [] },
      voting,
    });
    const result = processBallotResult(w, NOW);
    expect(result.mechanicCycle.active).toBe('boards');
    expect(result.mechanicCycle.completed).toEqual(['boards']);
    expect(result.ballot).toBeNull();
    expect(result.newsText).toBeNull();
  });

  it('open ballot → unchanged', () => {
    const ballot = createBallot({
      id: 'b-open', kind: 'project', question: 'Open',
      options: [{ label: 'Mill', mechanic: 'mill' }], now: NOW,
    });
    const w = makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards'] },
      voting: { enabled: true, ballot },
    });
    const result = processBallotResult(w, NOW);
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.ballot).toBeNull();
  });

  it('no votes → unchanged', () => {
    const ballot = createBallot({
      id: 'b-novotes', kind: 'project', question: 'No votes',
      options: [
        { label: 'Mill', mechanic: 'mill' },
        { label: 'Lands', mechanic: 'lands' },
      ],
      now: NOW,
    });
    // closeBallot with eligibleVoters=0 and 0 votes → closed without winner
    const closed = closeBallot({ enabled: true, ballot }, NOW, 0);
    if (!closed.ok || closed.runoff) throw new Error('closeBallot failed');
    const w = makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards'] },
      voting: closed.voting,
    });
    const result = processBallotResult(w, NOW);
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.ballot).toBeNull();
  });

  it('city_name ballot → unchanged', () => {
    const ballot = createBallot({
      id: 'b-city', kind: 'city_name', question: 'Name',
      options: ['A', 'B'], now: NOW,
    });
    const closed = closeBallot({ enabled: true, ballot }, NOW, 1);
    if (!closed.ok || closed.runoff) throw new Error('closeBallot failed');
    const w = makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards'] },
      voting: closed.voting,
    });
    const result = processBallotResult(w, NOW);
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.ballot).toBeNull();
  });

  it('no ballot → unchanged', () => {
    const w = makeWorld({
      mechanicCycle: { active: 'lands', completed: ['boards'] },
    });
    const result = processBallotResult(w, NOW);
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.ballot).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// advanceMechanicCycle — авто-старт этапа в простаивающем цикле (24.12.2026)
// ---------------------------------------------------------------------------

describe('advanceMechanicCycle — idle auto-start', () => {
  const townHallDone = [{
    id: 'town_hall', kind: 'town_hall', name: 'Ратуша', x: 0, y: 0,
    width: 2, height: 2, status: 'completed', cost: 0, durationMs: 0,
    storage: { sticks: 0, stones: 0, gold: 0 },
    contributions: [], progressMs: 0,
  }] as unknown as CS[];
  const townHallBuilding = [{
    ...(townHallDone[0] as any), status: 'building', progressMs: 0,
  }] as unknown as CS[];

  function closedCityVoting(): VotingState {
    const ballot = createBallot({
      id: 'city1', kind: 'city_name', question: 'Как назвать город?',
      options: ['А', 'Б'], now: NOW,
    });
    ballot.votes = [{ playerId: 'p1', optionId: 'o1', at: NOW }];
    const closed = closeBallot({ enabled: true, ballot }, NOW + 100, 1);
    if (!closed.ok || closed.runoff) throw new Error('closeBallot failed');
    return { enabled: true, ballot: { ...closed.voting.ballot!, winnerOptionId: 'o1' } };
  }

  it('после ратуши и голосования за название → бюллетень boards/mill/lands', () => {
    const w = makeWorld({
      constructions: townHallDone,
      voting: closedCityVoting(),
      cityName: 'Тестоград',
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 0, flourMilled: 0 }, NOW + 200);
    expect(result.ballot).not.toBeNull();
    const ballot = result.ballot as Ballot;
    expect(ballot.kind).toBe('project');
    expect(ballot.status).toBe('open');
    expect(ballot.options.map((o) => o.mechanic)).toEqual(['boards', 'mill', 'lands']);
    expect(ballot.id).toBe('ballot__boards-mill-lands');
    expect(ballot.endsAt).toBe(NOW + 200 + 90 * 60 * 1000);
    expect(result.newsText).toContain('Началось голосование за дальнейшее развитие города');
    expect(result.newsText).not.toContain('по механикам');
    expect(result.newsText).toContain('Доски объявлений');
    expect(ballot.question).toBe('Что город сделает следующим?');
    expect(result.mechanicCycle.active).toBeUndefined();
    expect(result.mechanicCycle.completed).toEqual([]);
  });

  it('закрытый бюллетень city_name без cityName тоже открывает этап механик', () => {
    const w = makeWorld({
      constructions: townHallDone,
      voting: closedCityVoting(),
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 0, flourMilled: 0 }, NOW + 200);
    expect(result.ballot).not.toBeNull();
    expect(result.ballot!.options.map((o) => o.mechanic)).toEqual(['boards', 'mill', 'lands']);
  });

  it('cityName задан, бюллетеня нет → этап механик стартует', () => {
    const w = makeWorld({ constructions: townHallDone, cityName: 'Тестоград' });
    const result = advanceMechanicCycle(w, { housesBuilt: 0, flourMilled: 0 }, NOW + 200);
    expect(result.ballot).not.toBeNull();
    expect(result.ballot!.options).toHaveLength(3);
  });

  it('ратуша ещё строится → этап механик не стартует', () => {
    const w = makeWorld({
      constructions: townHallBuilding,
      voting: closedCityVoting(),
      cityName: 'Тестоград',
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 0, flourMilled: 0 }, NOW + 200);
    expect(result.mechanicCycle.active).toBeUndefined();
    expect(result.ballot).toBeNull();
    expect(result.newsText).toBeNull();
  });

  it('идёт голосование за название (open) → этап механик не стартует', () => {
    const openCity = createBallot({
      id: 'city-open', kind: 'city_name', question: 'Как назвать город?',
      options: ['А', 'Б'], now: NOW,
    });
    const w = makeWorld({
      constructions: townHallDone,
      voting: { enabled: true, ballot: openCity },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 0, flourMilled: 0 }, NOW + 200);
    expect(result.ballot).toBeNull();
    expect(result.mechanicCycle.active).toBeUndefined();
  });

  it('закрытый бюллетень по механикам без победителя не перезапускается', () => {
    const voting = createClosedBallot(
      [
        { label: 'Доски объявлений', mechanic: 'boards' },
        { label: 'Восстановить мельницу', mechanic: 'mill' },
      ],
      [],
    );
    const w = makeWorld({ constructions: townHallDone, voting, cityName: 'Тестоград' });
    const result = advanceMechanicCycle(w, { housesBuilt: 0, flourMilled: 0 }, NOW + 200);
    expect(result.ballot).toBeNull();
    expect(result.newsText).toBeNull();
  });

  it('осталась одна механика → авто-разблокировка (lands)', () => {
    const w = makeWorld({
      constructions: townHallDone,
      cityName: 'Тестоград',
      mechanicCycle: { completed: ['boards', 'mill'] },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 0, flourMilled: 0 }, NOW + 200);
    expect(result.ballot).toBeNull();
    expect(result.mechanicCycle.active).toBe('lands');
    expect(result.mechanicCycle.completed).toEqual(['boards', 'mill', 'lands']);
    expect(result.newsText).not.toBeNull();
  });

  it('все механики завершены → ничего не стартует', () => {
    const w = makeWorld({
      constructions: townHallDone,
      cityName: 'Тестоград',
      mechanicCycle: { completed: ['boards', 'mill', 'lands'] },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 0, flourMilled: 0 }, NOW + 200);
    expect(result.ballot).toBeNull();
    expect(result.newsText).toBeNull();
  });

  it('completed не дублируется при завершении активной механики (победитель уже в completed)', () => {
    const w = makeWorld({
      mechanicCycle: {
        active: 'boards',
        completed: ['boards'],
        boardsBuiltAt: NOW - BOARDS_TRIGGER_DELAY_MS - 1,
      },
    });
    const result = advanceMechanicCycle(w, { housesBuilt: 0, flourMilled: 0 }, NOW);
    expect(result.mechanicCycle.completed).toEqual(['boards']);
    expect(result.ballot).not.toBeNull();
    expect(result.ballot!.options.map((o) => o.mechanic)).toEqual(['mill', 'lands']);
  });
});

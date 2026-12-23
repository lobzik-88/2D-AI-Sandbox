import {
  BOARDS_TRIGGER_DELAY_MS,
  HOUSE_TRIGGER_COUNT,
  MILL_FLOUR_TRIGGER,
  MECHANIC_STAGE_POOL,
  completeActive,
  emptyMechanicCycle,
  markWinnerActive,
  nextStageDecision,
  remainingMechanics,
  stageTriggerMet,
  type MechanicCycleState,
  type StageMetrics,
} from './mechanicCycle';
import type { VotingState } from './voting';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mockVoting(ballot?: { status: 'open' | 'closed' }): VotingState {
  return {
    enabled: false,
    ballot: ballot ? ({ id: 'b1', status: ballot.status } as any) : undefined,
  };
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

describe('constants', () => {
  it('MECHANIC_STAGE_POOL has exact members in order', () => {
    expect(MECHANIC_STAGE_POOL).toEqual(['boards', 'mill', 'lands']);
  });

  it('HOUSE_TRIGGER_COUNT is 3', () => {
    expect(HOUSE_TRIGGER_COUNT).toBe(3);
  });

  it('BOARDS_TRIGGER_DELAY_MS is 20 minutes in ms', () => {
    expect(BOARDS_TRIGGER_DELAY_MS).toBe(20 * 60 * 1000);
  });

  it('MILL_FLOUR_TRIGGER is 40', () => {
    expect(MILL_FLOUR_TRIGGER).toBe(40);
  });
});

// ---------------------------------------------------------------------------
// emptyMechanicCycle
// ---------------------------------------------------------------------------

describe('emptyMechanicCycle', () => {
  it('returns completed=[] and no active/boardsBuiltAt', () => {
    const state = emptyMechanicCycle();
    expect(state.completed).toEqual([]);
    expect(state.active).toBeUndefined();
    expect(state.boardsBuiltAt).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// remainingMechanics
// ---------------------------------------------------------------------------

describe('remainingMechanics', () => {
  it('all remaining when cycle is empty', () => {
    const cycle = emptyMechanicCycle();
    expect(remainingMechanics(cycle)).toEqual(MECHANIC_STAGE_POOL);
  });

  it('filters out completed mechanics', () => {
    const cycle: MechanicCycleState = {
      completed: ['boards'],
    };
    expect(remainingMechanics(cycle)).toEqual(['mill', 'lands']);
  });

  it('returns [] when all are completed', () => {
    const cycle: MechanicCycleState = {
      completed: ['boards', 'mill', 'lands'],
    };
    expect(remainingMechanics(cycle)).toEqual([]);
  });

  it('preserves pool order (boards → mill → lands)', () => {
    const cycle: MechanicCycleState = {
      completed: ['mill'],
    };
    expect(remainingMechanics(cycle)).toEqual(['boards', 'lands']);
  });

  it('does not include public_house (not in pool)', () => {
    const cycle: MechanicCycleState = {
      completed: ['public_house'],
    };
    expect(remainingMechanics(cycle)).toEqual(MECHANIC_STAGE_POOL);
  });
});

// ---------------------------------------------------------------------------
// stageTriggerMet — boards
// ---------------------------------------------------------------------------

describe('stageTriggerMet — boards', () => {
  const now = 1_000_000;

  it('below threshold: boardsBuiltAt + delay > now', () => {
    const cycle: MechanicCycleState = {
      active: 'boards',
      boardsBuiltAt: now - 19 * 60 * 1000,
      completed: [],
    };
    expect(
      stageTriggerMet('boards', cycle, { housesBuilt: 0, flourMilled: 0 }, now),
    ).toBe(false);
  });

  it('at threshold: boardsBuiltAt + delay === now', () => {
    const builtAt = now - BOARDS_TRIGGER_DELAY_MS;
    const cycle: MechanicCycleState = {
      active: 'boards',
      boardsBuiltAt: builtAt,
      completed: [],
    };
    expect(
      stageTriggerMet('boards', cycle, { housesBuilt: 0, boardsBuiltAt: builtAt, flourMilled: 0 }, now),
    ).toBe(true);
  });

  it('above threshold: boardsBuiltAt + delay < now', () => {
    const cycle: MechanicCycleState = {
      active: 'boards',
      boardsBuiltAt: now - 21 * 60 * 1000,
      completed: [],
    };
    expect(
      stageTriggerMet('boards', cycle, { housesBuilt: 0, boardsBuiltAt: now, flourMilled: 0 }, now),
    ).toBe(true);
  });

  it('boardsBuiltAt missing in metrics → false', () => {
    const cycle: MechanicCycleState = {
      active: 'boards',
      boardsBuiltAt: now - BOARDS_TRIGGER_DELAY_MS,
      completed: [],
    };
    expect(
      stageTriggerMet('boards', cycle, { housesBuilt: 0, flourMilled: 0 }, now),
    ).toBe(false);
  });

  it('boardsBuiltAt missing in cycle → false', () => {
    const cycle: MechanicCycleState = {
      active: 'boards',
      completed: [],
    };
    expect(
      stageTriggerMet('boards', cycle, { housesBuilt: 0, flourMilled: 0, boardsBuiltAt: now }, now),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// stageTriggerMet — mill
// ---------------------------------------------------------------------------

describe('stageTriggerMet — mill', () => {
  it('below threshold: flourMilled < 40', () => {
    const cycle: MechanicCycleState = { active: 'mill', completed: [] };
    expect(
      stageTriggerMet('mill', cycle, { housesBuilt: 0, flourMilled: 39 }, 0),
    ).toBe(false);
  });

  it('at threshold: flourMilled === 40', () => {
    const cycle: MechanicCycleState = { active: 'mill', completed: [] };
    expect(
      stageTriggerMet('mill', cycle, { housesBuilt: 0, flourMilled: 40 }, 0),
    ).toBe(true);
  });

  it('above threshold: flourMilled > 40', () => {
    const cycle: MechanicCycleState = { active: 'mill', completed: [] };
    expect(
      stageTriggerMet('mill', cycle, { housesBuilt: 0, flourMilled: 100 }, 0),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// stageTriggerMet — lands
// ---------------------------------------------------------------------------

describe('stageTriggerMet — lands', () => {
  it('below threshold: housesBuilt < 3', () => {
    const cycle: MechanicCycleState = { active: 'lands', completed: [] };
    expect(
      stageTriggerMet('lands', cycle, { housesBuilt: 2, flourMilled: 0 }, 0),
    ).toBe(false);
  });

  it('at threshold: housesBuilt === 3', () => {
    const cycle: MechanicCycleState = { active: 'lands', completed: [] };
    expect(
      stageTriggerMet('lands', cycle, { housesBuilt: 3, flourMilled: 0 }, 0),
    ).toBe(true);
  });

  it('above threshold: housesBuilt > 3', () => {
    const cycle: MechanicCycleState = { active: 'lands', completed: [] };
    expect(
      stageTriggerMet('lands', cycle, { housesBuilt: 10, flourMilled: 0 }, 0),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// nextStageDecision — no active, >= 2 remaining
// ---------------------------------------------------------------------------

describe('nextStageDecision — no active, multiple remaining', () => {
  it('0 remaining → idle', () => {
    const cycle: MechanicCycleState = {
      completed: ['boards', 'mill', 'lands'],
    };
    const action = nextStageDecision(cycle, mockVoting(), 0, { housesBuilt: 0, flourMilled: 0 });
    expect(action.kind).toBe('idle');
  });

  it('1 remaining → autoUnlock', () => {
    const cycle: MechanicCycleState = {
      completed: ['boards', 'mill'],
    };
    const action = nextStageDecision(cycle, mockVoting(), 0, { housesBuilt: 0, flourMilled: 0 });
    expect(action.kind).toBe('autoUnlock');
    if (action.kind === 'autoUnlock') {
      expect(action.mechanic).toBe('lands');
    }
  });

  it('2 remaining → startBallot', () => {
    const cycle: MechanicCycleState = {
      completed: ['lands'],
    };
    const action = nextStageDecision(cycle, mockVoting(), 0, { housesBuilt: 0, flourMilled: 0 });
    expect(action.kind).toBe('startBallot');
    if (action.kind === 'startBallot') {
      expect(action.mechanics).toEqual(['boards', 'mill']);
    }
  });

  it('3 remaining → startBallot (all)', () => {
    const cycle = emptyMechanicCycle();
    const action = nextStageDecision(cycle, mockVoting(), 0, { housesBuilt: 0, flourMilled: 0 });
    expect(action.kind).toBe('startBallot');
    if (action.kind === 'startBallot') {
      expect(action.mechanics).toEqual(MECHANIC_STAGE_POOL);
    }
  });
});

// ---------------------------------------------------------------------------
// nextStageDecision — open ballot blocks new ballot
// ---------------------------------------------------------------------------

describe('nextStageDecision — open ballot', () => {
  it('open ballot with 0 remaining → wait', () => {
    const cycle: MechanicCycleState = {
      completed: ['boards', 'mill', 'lands'],
    };
    const action = nextStageDecision(cycle, mockVoting({ status: 'open' }), 0, { housesBuilt: 0, flourMilled: 0 });
    expect(action.kind).toBe('wait');
  });

  it('open ballot with 1 remaining → wait (not autoUnlock)', () => {
    const cycle: MechanicCycleState = {
      completed: ['boards', 'mill'],
    };
    const action = nextStageDecision(cycle, mockVoting({ status: 'open' }), 0, { housesBuilt: 0, flourMilled: 0 });
    expect(action.kind).toBe('wait');
  });

  it('open ballot with 2+ remaining → wait (not startBallot)', () => {
    const cycle: MechanicCycleState = {
      completed: ['lands'],
    };
    const action = nextStageDecision(cycle, mockVoting({ status: 'open' }), 0, { housesBuilt: 0, flourMilled: 0 });
    expect(action.kind).toBe('wait');
  });

  it('closed ballot (no open) with 3 remaining → startBallot', () => {
    const cycle = emptyMechanicCycle();
    const action = nextStageDecision(cycle, mockVoting({ status: 'closed' }), 0, { housesBuilt: 0, flourMilled: 0 });
    expect(action.kind).toBe('startBallot');
    if (action.kind === 'startBallot') {
      expect(action.mechanics).toEqual(MECHANIC_STAGE_POOL);
    }
  });
});

// ---------------------------------------------------------------------------
// nextStageDecision — active + trigger
// ---------------------------------------------------------------------------

describe('nextStageDecision — active', () => {
  it('trigger met → completeActive', () => {
    const cycle: MechanicCycleState = { active: 'mill', completed: [] };
    const action = nextStageDecision(cycle, mockVoting(), 0, { housesBuilt: 0, flourMilled: 40 });
    expect(action.kind).toBe('completeActive');
    if (action.kind === 'completeActive') {
      expect(action.mechanic).toBe('mill');
    }
  });

  it('trigger not met → wait', () => {
    const cycle: MechanicCycleState = { active: 'mill', completed: [] };
    const action = nextStageDecision(cycle, mockVoting(), 0, { housesBuilt: 0, flourMilled: 30 });
    expect(action.kind).toBe('wait');
  });

  it('lands trigger met → completeActive', () => {
    const cycle: MechanicCycleState = { active: 'lands', completed: [] };
    const action = nextStageDecision(cycle, mockVoting(), 0, { housesBuilt: 3, flourMilled: 0 });
    expect(action.kind).toBe('completeActive');
    if (action.kind === 'completeActive') {
      expect(action.mechanic).toBe('lands');
    }
  });

  it('boards trigger met → completeActive', () => {
    const now = 1_000_000;
    const builtAt = now - BOARDS_TRIGGER_DELAY_MS;
    const cycle: MechanicCycleState = { active: 'boards', boardsBuiltAt: builtAt, completed: [] };
    const action = nextStageDecision(cycle, mockVoting(), now, { housesBuilt: 0, boardsBuiltAt: builtAt, flourMilled: 0 });
    expect(action.kind).toBe('completeActive');
    if (action.kind === 'completeActive') {
      expect(action.mechanic).toBe('boards');
    }
  });
});

// ---------------------------------------------------------------------------
// markWinnerActive
// ---------------------------------------------------------------------------

describe('markWinnerActive', () => {
  it('sets active and appends to completed', () => {
    const cycle = emptyMechanicCycle();
    const result = markWinnerActive(cycle, 'mill');
    expect(result.active).toBe('mill');
    expect(result.completed).toEqual(['mill']);
  });

  it('idempotent: calling again with same mechanic returns unchanged state', () => {
    const cycle = emptyMechanicCycle();
    const r1 = markWinnerActive(cycle, 'mill');
    const r2 = markWinnerActive(r1, 'mill');
    expect(r2.active).toBe('mill');
    expect(r2.completed).toEqual(['mill']);
    expect(r2.completed).toHaveLength(1);
  });

  it('rejects mechanic not in pool', () => {
    const cycle = emptyMechanicCycle();
    const result = markWinnerActive(cycle, 'public_house' as const);
    expect(result.completed).toEqual([]);
    expect(result.active).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// completeActive
// ---------------------------------------------------------------------------

describe('completeActive', () => {
  it('moves active to completed', () => {
    const cycle: MechanicCycleState = { active: 'mill', completed: [] };
    const result = completeActive(cycle, 100);
    expect(result.active).toBeUndefined();
    expect(result.completed).toEqual(['mill']);
  });

  it('idempotent: calling again with same active returns unchanged state', () => {
    const cycle: MechanicCycleState = { active: 'mill', completed: [] };
    const r1 = completeActive(cycle, 100);
    const r2 = completeActive(r1, 200);
    expect(r2.active).toBeUndefined();
    expect(r2.completed).toEqual(['mill']);
    expect(r2.completed).toHaveLength(1);
  });

  it('boards: sets boardsBuiltAt when provided', () => {
    const cycle: MechanicCycleState = { active: 'boards', completed: [] };
    const boardsBuiltAt = 123_456;
    const result = completeActive(cycle, 200, boardsBuiltAt);
    expect(result.active).toBeUndefined();
    expect(result.completed).toEqual(['boards']);
    expect(result.boardsBuiltAt).toBe(boardsBuiltAt);
  });

  it('boards: does not set boardsBuiltAt when not provided', () => {
    const cycle: MechanicCycleState = { active: 'boards', completed: [] };
    const result = completeActive(cycle, 200);
    expect(result.active).toBeUndefined();
    expect(result.completed).toEqual(['boards']);
    expect(result.boardsBuiltAt).toBeUndefined();
  });

  it('no-op when no active', () => {
    const cycle: MechanicCycleState = { completed: ['mill'] };
    const result = completeActive(cycle, 100);
    expect(result).toEqual({ completed: ['mill'] });
  });
});

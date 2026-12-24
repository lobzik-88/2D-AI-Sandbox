import { v } from 'convex/values';
import type { MechanicId } from './mechanics';
import { mechanicIdValidator } from './mechanics';
import type { VotingState } from './voting';

// ---------------------------------------------------------------------------
// Validator
// ---------------------------------------------------------------------------

/** Валидатор состояния цикла механик. */
export const mechanicCycleValidator = v.object({
  active: v.optional(mechanicIdValidator),
  completed: v.array(mechanicIdValidator),
  boardsBuiltAt: v.optional(v.number()),
});

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Pool stage-механик (без public_house — он разблокируется через админку). */
export const MECHANIC_STAGE_POOL = ['boards', 'mill', 'lands'] as const;

/** Число застроенных участков, чтобы триггернуть `lands`. */
export const HOUSE_TRIGGER_COUNT = 3;

/** Задержка после постройки досок, чтобы триггернуть `boards` (15 минут; 24.12.2026 — было 20, владелец попросил короче). */
export const BOARDS_TRIGGER_DELAY_MS = 15 * 60 * 1000;

/** Число муки, чтобы триггернуть `mill`. */
export const MILL_FLOUR_TRIGGER = 40;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Состояние цикла механик. */
export type MechanicCycleState = {
  /** Текущая активная механика (голосование или авто-разблокировка). */
  active?: MechanicId;
  /** Уже завершённые / разблокированные механики. */
  completed: MechanicId[];
  /** Момент постройки досок (для триггера boards). */
  boardsBuiltAt?: number;
};

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/** Создать пустое состояние цикла механик. */
export function emptyMechanicCycle(): MechanicCycleState {
  return { completed: [] };
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** Метрики, необходимые для проверки триггеров стадий. */
export interface StageMetrics {
  housesBuilt: number;
  boardsBuiltAt?: number;
  flourMilled: number;
}

/**
 * Проверить, выполнен ли триггер для активной механики.
 *
 * `boards` — boardsBuiltAt не null И now >= boardsBuiltAt + BOARDS_TRIGGER_DELAY_MS.
 * `mill` — flourMilled >= 40.
 * `lands` — housesBuilt >= 3.
 */
export function stageTriggerMet(
  active: MechanicId,
  cycle: MechanicCycleState,
  metrics: StageMetrics,
  now: number,
): boolean {
  switch (active) {
    case 'boards':
      return (
        metrics.boardsBuiltAt != null &&
        cycle.boardsBuiltAt != null &&
        now >= cycle.boardsBuiltAt + BOARDS_TRIGGER_DELAY_MS
      );
    case 'mill':
      return metrics.flourMilled >= MILL_FLOUR_TRIGGER;
    case 'lands':
      return metrics.housesBuilt >= HOUSE_TRIGGER_COUNT;
    default:
      return false;
  }
}

/**
 * Оставшиеся механики — элементы pool, которых ещё нет в completed,
 * в порядке pool (детерминированный).
 */
export function remainingMechanics(
  cycle: MechanicCycleState,
): MechanicId[] {
  const done = new Set(cycle.completed);
  return MECHANIC_STAGE_POOL.filter((id) => !done.has(id));
}

// ---------------------------------------------------------------------------
// Decision
// ---------------------------------------------------------------------------

/** Результат определения следующего шага цикла. */
export type CycleAction =
  /** Нет активных механик — цикл ждёт (нет достаточного пула). */
  | { kind: 'idle' }
  /** Активная механика ещё не триггернута — ждём выполнения условий. */
  | { kind: 'wait' }
  /** Активная механика триггернута — завершить её. */
  | { kind: 'completeActive'; mechanic: MechanicId }
  /** Нужно запустить голосование за одну из оставшихся механик. */
  | { kind: 'startBallot'; mechanics: MechanicId[] }
  /** Осталась ровно одна механика — авто-разблокировка. */
  | { kind: 'autoUnlock'; mechanic: MechanicId };

/**
 * Определить следующее действие цикла механик.
 *
 * Алгоритм:
 *  1. Если active есть и триггер выполнен → completeActive.
 *  2. Если active есть и триггер НЕ выполнен → wait.
 *  3. Если active нет:
 *     - есть открытый бюллетень → wait (ждём его результата).
 *     - 0 оставшихся → idle.
 *     - 1 оставшаяся → autoUnlock.
 *     - >= 2 оставшихся → startBallot.
 */
export function nextStageDecision(
  cycle: MechanicCycleState,
  voting: VotingState,
  now: number,
  metrics: StageMetrics,
): CycleAction {
  // --- Есть активная механика? ---
  if (cycle.active) {
    if (stageTriggerMet(cycle.active, cycle, metrics, now)) {
      return { kind: 'completeActive', mechanic: cycle.active };
    }
    return { kind: 'wait' };
  }

  // --- Нет активной: смотрим на оставшиеся ---
  const remaining = remainingMechanics(cycle);
  const hasOpenBallot = voting.ballot?.status === 'open';

  if (hasOpenBallot) {
    return { kind: 'wait' };
  }

  if (remaining.length === 0) {
    return { kind: 'idle' };
  }

  if (remaining.length === 1) {
    return { kind: 'autoUnlock', mechanic: remaining[0] };
  }

  // >= 2 — нужно голосование
  return { kind: 'startBallot', mechanics: remaining };
}

// ---------------------------------------------------------------------------
// State transitions
// ---------------------------------------------------------------------------

/**
 * Зафиксировать победу активной механики:
 * убрать из active, добавить в completed (idempotent).
 */
export function markWinnerActive(
  cycle: MechanicCycleState,
  mechanic: MechanicId,
): MechanicCycleState {
  if (!MECHANIC_STAGE_POOL.includes(mechanic as typeof MECHANIC_STAGE_POOL[number])) {
    return cycle;
  }
  const done = new Set(cycle.completed);
  if (done.has(mechanic)) {
    return cycle;
  }
  return {
    ...cycle,
    active: mechanic,
    completed: [...cycle.completed, mechanic],
  };
}

/**
 * Завершить активную механику: убрать из active, добавить в completed,
 * записать boardsBuiltAt если механика — boards.
 */
export function completeActive(
  cycle: MechanicCycleState,
  now: number,
  boardsBuiltAt?: number,
): MechanicCycleState {
  if (!cycle.active) {
    return cycle;
  }
  const done = new Set(cycle.completed);
  if (done.has(cycle.active)) {
    return cycle;
  }
  const updated: MechanicCycleState = {
    ...cycle,
    active: undefined,
    completed: [...cycle.completed, cycle.active],
  };

  if (cycle.active === 'boards' && boardsBuiltAt != null) {
    updated.boardsBuiltAt = boardsBuiltAt;
  }

  return updated;
}

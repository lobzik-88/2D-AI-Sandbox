import { World } from './world';
import { emptyMechanicCycle, MECHANIC_STAGE_POOL } from './mechanicCycle';
import { createBallot, winnerOptionId } from './voting';
import type { Ballot } from './voting';
import type { MechanicId } from './mechanics';
import { MECHANIC_LABELS, inferMechanicFromLabel } from './mechanics';
import { mechanicUnlockedNewsText } from './news';

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

/** Считает метрики цикла механик из текущего мира. */
export function computeTickMetrics(world: World): { housesBuilt: number; flourMilled: number } {
  const constructions = world.constructions;
  const housesBuilt = constructions.filter(
    (c) => c.kind === 'house' && c.status === 'completed',
  ).length;

  const flourMilled = world.mill?.totalFlourMilled ?? 0;

  return { housesBuilt, flourMilled };
}

// ---------------------------------------------------------------------------
// Cycle advancement
// ---------------------------------------------------------------------------

export interface CycleAdvanceResult {
  mechanicCycle: ReturnType<typeof emptyMechanicCycle>;
  ballot: Ballot | null;
  newsText: string | null;
  newsCreated: boolean;
}

/**
 * Прогрессировать цикл механик на основе текущих метрик мира.
 *
 * Если активная механика триггер достигнут — отмечаем завершённой,
 * вычисляем оставшиеся и запускаем голосование или авто-разблокировку.
 */
export function advanceMechanicCycle(
  world: World,
  metrics: { housesBuilt: number; flourMilled: number },
  now = Date.now(),
): CycleAdvanceResult {
  const cycle = { ...world.mechanicCycle } as ReturnType<typeof emptyMechanicCycle>;
  if (!cycle.active) {
    return { mechanicCycle: cycle, ballot: null, newsText: null, newsCreated: false };
  }

  // --- Проверка триггеров ---
  let triggerMet = false;
  switch (cycle.active) {
    case 'lands':
      triggerMet = metrics.housesBuilt >= 3;
      break;
    case 'boards': {
      const boardsBuiltAt = world.mechanicCycle.boardsBuiltAt;
      if (boardsBuiltAt !== undefined) {
        triggerMet = now >= boardsBuiltAt + 20 * 60 * 1000;
      }
      break;
    }
    case 'mill':
      triggerMet = metrics.flourMilled >= 40;
      break;
  }

  if (!triggerMet) {
    return { mechanicCycle: cycle, ballot: null, newsText: null, newsCreated: false };
  }

  // --- Триггер достигнут: отмечаем активную завершённой ---
  const completed = [...(cycle.completed ?? [])];
  const activeId = cycle.active!;
  completed.push(activeId);
  const newCycle: ReturnType<typeof emptyMechanicCycle> = {
    ...cycle,
    active: undefined,
    completed,
    boardsBuiltAt: world.mechanicCycle.boardsBuiltAt,
  };

  // --- Вычисляем оставшиеся ---
  const remainingPool = remainingMechanicsPool(newCycle);
  const remainingCount = remainingPool.length;

  if (remainingCount >= 2) {
    return createNextBallot(newCycle, remainingPool, now);
  } else if (remainingCount === 1) {
    const last = remainingPool[0];
    newCycle.active = last;
    newCycle.completed = dedupe([...completed, last]);
    const newsText = mechanicUnlockedNewsText(last, now, MECHANIC_LABELS[last]);
    return {
      mechanicCycle: newCycle,
      ballot: null,
      newsText,
      newsCreated: newsText !== null,
    };
  }

  // 0 — цикл завершён
  return { mechanicCycle: newCycle, ballot: null, newsText: null, newsCreated: false };
}

/** Механики, ещё не завершённые и не активные. */
function remainingMechanicsPool(cycle: ReturnType<typeof emptyMechanicCycle>): MechanicId[] {
  const completed = cycle.completed ?? [];
  const active = cycle.active ?? null;
  return MECHANIC_STAGE_POOL.filter((m) => !completed.includes(m) && m !== active);
}

/**
 * Создать бюллетень голосования для оставшихся механик.
 */
function createNextBallot(
  cycle: ReturnType<typeof emptyMechanicCycle>,
  remaining: MechanicId[],
  now: number,
): CycleAdvanceResult {
  // Детерминированный ID: ballot_{completed}-{remaining}
  const completed = cycle.completed ?? [];
  const ballotId = `ballot_${completed.join('-')}_${remaining.join('-')}`;

  const question = 'Голосование по механикам';
  const options: Array<{ id: string; label: string; mechanic?: MechanicId }> = remaining.map(
    (m) => ({ id: `opt_${m}`, label: MECHANIC_LABELS[m], mechanic: m }),
  );

  const ballot = createBallot({
    id: ballotId,
    kind: 'project',
    question,
    options,
    now,
    durationMs: 24 * 60 * 60 * 1000,
  });

  const newsText = 'Началось голосование по механикам: ' + remaining.map((m) => MECHANIC_LABELS[m]).join(', ');

  return {
    mechanicCycle: cycle,
    ballot,
    newsText,
    newsCreated: newsText !== null,
  };
}

// ---------------------------------------------------------------------------
// Dedupe helpers
// ---------------------------------------------------------------------------

/** Сохраняет порядок первого появления, дедуплицирует. */
function dedupe<T>(arr: T[]): T[] {
  const seen = new Set<T>();
  const result: T[] = [];
  for (const item of arr) {
    if (!seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Ballot result processing
// ---------------------------------------------------------------------------

/**
 * Обработать результат закрытого бюллетеня: победитель-механика.
 *
 * Устанавливает active и добавляет в completed. Не продвигает
 * следующую стадию — caller должен вызвать advanceMechanicCycle отдельно.
 */
export function processBallotResult(
  world: World,
  now = Date.now(),
): { mechanicCycle: ReturnType<typeof emptyMechanicCycle>; ballot: Ballot | null; newsText: string | null } {
  const cycle = { ...world.mechanicCycle } as ReturnType<typeof emptyMechanicCycle>;
  const ballot = world.voting.ballot;

  // Act ONLY when project ballot is closed
  if (!ballot || ballot.kind !== 'project' || ballot.status !== 'closed') {
    return { mechanicCycle: cycle, ballot: null, newsText: null };
  }

  const winId = winnerOptionId(ballot);
  if (!winId) {
    return { mechanicCycle: cycle, ballot: null, newsText: null };
  }

  const winOpt = ballot.options.find((o) => o.id === winId);
  if (!winOpt) {
    return { mechanicCycle: cycle, ballot: null, newsText: null };
  }

  // Извлекаем механику из победителя (явно заданную или из подписи).
  const mechanic: MechanicId | undefined =
    winOpt.mechanic ?? inferMechanicFromLabel(winOpt.label);
  if (!mechanic) {
    return { mechanicCycle: cycle, ballot: null, newsText: null };
  }

  // Отмечаем победителя: active + completed (deduplicated, order-preserving).
  const completed = dedupe([...(cycle.completed ?? []), mechanic]);

  return {
    mechanicCycle: {
      ...cycle,
      active: mechanic,
      completed,
      boardsBuiltAt: world.mechanicCycle.boardsBuiltAt,
    },
    ballot: null,
    newsText: null,
  };
}

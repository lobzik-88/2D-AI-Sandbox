import { World } from './world';
import { BOARDS_TRIGGER_DELAY_MS, emptyMechanicCycle, MECHANIC_STAGE_POOL } from './mechanicCycle';
import { createBallot, winnerOptionId, VOTING_DEFAULT_DURATION_MS } from './voting';
import type { Ballot } from './voting';
import type { MechanicId } from './mechanics';
import { inferMechanicFromLabel, mechanicLabel } from './mechanics';
import { currentLocale } from '../i18n';
import { st } from '../i18n/server';
import { mechanicUnlockedNewsText } from './news';
import { isTownHallCompleted } from './board';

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
  now: number,
): CycleAdvanceResult {
  const cycle = { ...world.mechanicCycle } as ReturnType<typeof emptyMechanicCycle>;
  if (!cycle.active) {
    // Цикл простаивает (ещё не стартовал или предыдущий этап завершился без
    // победителя): запускаем этап сами, как только город к этому готов.
    return startIdleStage(world, cycle, now);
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
        triggerMet = now >= boardsBuiltAt + BOARDS_TRIGGER_DELAY_MS;
      }
      break;
    }
    case 'mill':
      triggerMet = metrics.flourMilled >= 40;
      break;
  }

  if (!triggerMet) {
    return { mechanicCycle: cycle, ballot: null, newsText: null };
  }

  // --- Триггер достигнут: отмечаем активную завершённой ---
  const activeId = cycle.active!;
  const completed = dedupe([...(cycle.completed ?? []), activeId]);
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
    const newsText = mechanicUnlockedNewsText(last, now, mechanicLabel(last, currentLocale()));
    return {
      mechanicCycle: newCycle,
      ballot: null,
      newsText,
    };
  }

  // 0 — цикл завершён
  return { mechanicCycle: newCycle, ballot: null, newsText: null };
}

/** Механики, ещё не завершённые и не активные. */
function remainingMechanicsPool(cycle: ReturnType<typeof emptyMechanicCycle>): MechanicId[] {
  const completed = cycle.completed ?? [];
  const active = cycle.active ?? null;
  return MECHANIC_STAGE_POOL.filter((m) => !completed.includes(m) && m !== active);
}

/** Голосование за название города завершено (название выбрано или бюллетень city_name закрыт). */
function cityPhaseFinished(world: World): boolean {
  if ((world.cityName ?? '').trim()) return true;
  const ballot = world.voting.ballot;
  return ballot?.kind === 'city_name' && ballot.status === 'closed';
}

/** Проектный бюллетень, в котором голосовали за механики (опции с механикой или узнаваемой меткой). */
function isMechanicsBallot(ballot: Ballot | undefined): boolean {
  if (!ballot || ballot.kind !== 'project') return false;
  return ballot.options.some(
    (o) => o.mechanic !== undefined || inferMechanicFromLabel(o.label) !== undefined,
  );
}

/**
 * Старт этапа, когда цикл простаивает (`active` не задан).
 *
 * Запускаем сами, только если город готов: ратуша построена, голосование за
 * название завершено (cityName выбран или бюллетень city_name закрыт), нет
 * открытого бюллетеня. Если закрытое голосование по механикам только что
 * провалилось (0 голосов, победителя нет) — не перезапускаем его каждый тик.
 *  - >= 2 оставшихся механик → новый бюллетень (`createNextBallot`);
 *  - 1 оставшаяся → авто-разблокировка (active + completed + новость);
 *  - 0 → цикл завершён.
 */
function startIdleStage(
  world: World,
  cycle: ReturnType<typeof emptyMechanicCycle>,
  now: number,
): CycleAdvanceResult {
  const idle: CycleAdvanceResult = { mechanicCycle: cycle, ballot: null, newsText: null };
  if (!isTownHallCompleted(world.constructions)) return idle;
  if (!cityPhaseFinished(world)) return idle;
  const ballot = world.voting.ballot;
  if (ballot?.status === 'open') return idle;
  if (ballot?.status === 'closed' && isMechanicsBallot(ballot)) return idle;

  const remainingPool = remainingMechanicsPool(cycle);
  if (remainingPool.length >= 2) {
    return createNextBallot(cycle, remainingPool, now);
  }
  if (remainingPool.length === 1) {
    const last = remainingPool[0];
    const newCycle: ReturnType<typeof emptyMechanicCycle> = {
      ...cycle,
      active: last,
      completed: dedupe([...(cycle.completed ?? []), last]),
    };
    const newsText = mechanicUnlockedNewsText(last, now, mechanicLabel(last, currentLocale()));
    return { mechanicCycle: newCycle, ballot: null, newsText };
  }
  return idle;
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

  const question = st('Что город сделает следующим?');
  const options: Array<{ id: string; label: string; mechanic?: MechanicId }> = remaining.map(
    (m) => ({ id: `opt_${m}`, label: mechanicLabel(m, currentLocale()), mechanic: m }),
  );

  const ballot = createBallot({
    id: ballotId,
    kind: 'project',
    question,
    options,
    now,
    durationMs: VOTING_DEFAULT_DURATION_MS,
  });

  const newsText =
    st('Началось голосование за дальнейшее развитие города: ') +
    remaining.map((m) => mechanicLabel(m, currentLocale())).join(', ') +
    '.';

  return {
    mechanicCycle: cycle,
    ballot,
    newsText,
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
  now: number,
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

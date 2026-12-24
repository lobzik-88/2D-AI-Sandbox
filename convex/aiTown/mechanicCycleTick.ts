import { World } from './world';
import { emptyMechanicCycle, MECHANIC_STAGE_POOL } from './mechanicCycle';
import { createBallot, winnerOptionId, tallyBallot } from './voting';
import type { Ballot } from './voting';
import type { MechanicId } from './mechanics';
import { MECHANIC_LABELS, inferMechanicFromLabel } from './mechanics';
import { appendNews, createNewsItem, mechanicUnlockedNewsText } from './news';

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
): CycleAdvanceResult {
  const cycle = { ...world.mechanicCycle } as ReturnType<typeof emptyMechanicCycle>;
  if (!cycle.active) {
    return { mechanicCycle: cycle, ballot: null, newsCreated: false };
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
        triggerMet = Date.now() - boardsBuiltAt >= 20 * 60 * 1000;
      }
      break;
    }
    case 'mill':
      triggerMet = metrics.flourMilled >= 40;
      break;
  }

  if (!triggerMet) {
    return { mechanicCycle: cycle, ballot: null, newsCreated: false };
  }

  // --- Триггер достигнут: отмечаем активную завершённой ---
  const completed = [...(cycle.completed ?? [])];
  const activeId = cycle.active!;
  completed.push(activeId);
  const newCycle: ReturnType<typeof emptyMechanicCycle> = {
    ...cycle,
    active: undefined,
    completed,
  };
  const boardsBuiltAt = world.mechanicCycle.boardsBuiltAt;

  // --- Вычисляем оставшиеся ---
  const remainingPool = remainingMechanicsPool(newCycle);
  const remainingCount = remainingPool.length;

  if (remainingCount >= 2) {
    return createNextBallot(world, newCycle, boardsBuiltAt, remainingPool);
  } else if (remainingCount === 1) {
    const last = remainingPool[0];
    newCycle.active = last;
    newCycle.completed = [...completed];
    return {
      mechanicCycle: newCycle,
      ballot: null,
      newsCreated: true, // unlock news handled by caller
    };
  }

  // 0 — цикл завершён
  return { mechanicCycle: newCycle, ballot: null, newsCreated: false };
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
  world: World,
  cycle: ReturnType<typeof emptyMechanicCycle>,
  boardsBuiltAt: number | undefined,
  remaining: MechanicId[],
): CycleAdvanceResult {
  const isRunoff = world.voting?.previous !== null;
  const options: { id: string; label: string }[] = [];
  let ballotId: string;
  let question: string;

  if (isRunoff) {
    // Повторное голосование: берём из предыдущего бюллетеня те, что в оставшихся.
    const previousOptions = (world.voting?.previous as any)?.options ?? [];
    const validIds = remaining;
    const runoffCandidates = previousOptions.filter(
      (o: { id: string; label: string; mechanic?: MechanicId }) =>
        o.mechanic && validIds.includes(o.mechanic),
    );

    if (runoffCandidates.length >= 2) {
      options.push(
        ...runoffCandidates.map((o: { id: string; label: string }) => ({
          id: o.id,
          label: o.label,
        })),
      );
      ballotId = `runoff_${cycle.completed.join('-')}`;
      question = `Голосование по механизам: повторный тур (${options.map((o) => o.label).join(', ')})`;
    } else {
      ballotId = `ballot_${Date.now()}`;
      question = `Голосование по механизам: ${remaining.map((m) => MECHANIC_LABELS[m]).join(' и ')}`;
      options.push(
        ...remaining.map((m) => ({
          id: `opt_${m}`,
          label: MECHANIC_LABELS[m],
        })),
      );
    }
  } else {
    ballotId = `ballot_${Date.now()}`;
    question = `Голосование по механизам: ${remaining.map((m) => MECHANIC_LABELS[m]).join(' и ')}`;
    options.push(
      ...remaining.map((m) => ({
        id: `opt_${m}`,
        label: MECHANIC_LABELS[m],
      })),
    );
  }

  const now = Date.now();
  const ballot = createBallot({
    id: ballotId,
    kind: 'project',
    question,
    options: options.map((o) => ({ id: o.id, label: o.label })),
    now,
  });

  const newsText = `Началось голосование по механизам: ${remaining.map((m) => MECHANIC_LABELS[m]).join(', ')}`;
  const newsItem = createNewsItem({ text: newsText, now });
  const newsCreated = newsItem.ok;

  return {
    mechanicCycle: cycle,
    ballot,
    newsCreated,
  };
}

// ---------------------------------------------------------------------------
// Ballot result processing
// ---------------------------------------------------------------------------

/**
 * Обработать результат закрытого бюллетеня: победитель-механика.
 *
 * Устанавливает active, разблокирует механику, публикует новость,
 * затем инициирует следующий шаг цикла.
 */
export function processBallotResult(world: World): {
  mechanicCycle: ReturnType<typeof emptyMechanicCycle>;
  ballot: Ballot | null;
  newsCreated: boolean;
} {
  const cycle = { ...world.mechanicCycle } as ReturnType<typeof emptyMechanicCycle>;
  if (!world.voting.ballot || world.voting.ballot.status !== 'closed') {
    return { mechanicCycle: cycle, ballot: null, newsCreated: false };
  }

  const ballot = world.voting.ballot;
  const winId = winnerOptionId(ballot);
  if (!winId) {
    return { mechanicCycle: cycle, ballot: null, newsCreated: false };
  }

  const counts = tallyBallot(ballot);
  const winOpt = ballot.options.find((o) => o.id === winId);
  if (!winOpt) {
    return { mechanicCycle: cycle, ballot: null, newsCreated: false };
  }

  // Извлекаем механику из победителя (явно заданную или из подписи).
  const mechanic: MechanicId | undefined =
    winOpt.mechanic ?? inferMechanicFromLabel(winOpt.label);
  if (!mechanic) {
    return { mechanicCycle: cycle, ballot: null, newsCreated: false };
  }

  const completed = [...(cycle.completed ?? [])];
  cycle.active = mechanic;
  cycle.completed = completed;
  cycle.boardsBuiltAt = world.mechanicCycle.boardsBuiltAt;

  // Запускаем следующий шаг цикла.
  const metrics = computeTickMetrics(world);
  const next = advanceMechanicCycle(world, metrics);

  return {
    mechanicCycle: next.mechanicCycle,
    ballot: next.ballot,
    newsCreated: next.newsCreated,
  };
}

/**
 * Механика автоматической мельницы (das-156).
 *
 * Ветеран открывает восстановленную мельницу → игрок загружает семена
 * в обменное окно, мельница перемалывает их в муку автоматически (2 семени
 * → 1 мука каждые 5 секунд). Каждый игрок имеет свою «ячейку» ёмкостью
 * 20 муки. Хозяин забирает муку, другой игрок может «украсть».
 */

import { v } from 'convex/values';
import { st } from '../i18n/server';

// ── Constants ──────────────────────────────────────────────────────────

export const MILL_SEEDS_PER_FLOUR = 2;
export const MILL_FLOUR_DURATION_MS = 5000;
export const MILL_CELL_CAPACITY = 20;
export const MILL_LOAD_FULL_ERROR = 'Нет места, дождитесь текущего помола';

// ── Types ──────────────────────────────────────────────────────────────

export interface MillCell {
  seeds: number;
  flour: number;
  progressMs: number;
  startedAt?: number;
}

export interface MillState {
  cells: Record<string, MillCell>;
  totalFlourMilled: number;
  restoredAt?: number;
  brokenAt?: number;
  brokenBy?: string;
}

// ── Validators (для сериализации мира) ─────────────────────────────────

export const millCellValidator = v.object({
  seeds: v.number(),
  flour: v.number(),
  progressMs: v.number(),
  startedAt: v.optional(v.number()),
});

export const millStateValidator = v.object({
  cells: v.record(v.string(), millCellValidator),
  totalFlourMilled: v.number(),
  restoredAt: v.optional(v.number()),
  brokenAt: v.optional(v.number()),
  brokenBy: v.optional(v.string()),
});

// ── Factory ────────────────────────────────────────────────────────────

export function emptyMillState(): MillState {
  return { cells: {}, totalFlourMilled: 0 };
}

// ── break / repair ─────────────────────────────────────────────────────

/**
 * Сломать мельницу (камни разрушают работу).
 *
 * Возвращает НОВОЕ состояние: ячейки очищаются (зерно/мука теряются),
 * totalFlourMilled и restoredAt сохраняются, ставится brokenAt/brokenBy.
 * Входной объект не мутируется.
 */
export function breakMill(state: MillState, now: number, byId: string): MillState {
  return {
    cells: {},
    totalFlourMilled: state.totalFlourMilled,
    restoredAt: state.restoredAt,
    brokenAt: now,
    brokenBy: byId,
  };
}

/**
 * Восстановить мельницу после поломки.
 *
 * Возвращает НОВОЕ состояние: brokenAt/brokenBy убираются,
 * restoredAt ставится (если ещё не было — на now),
 * ячейки восстанавливаются (state.cells ?? {}).
 * Входной объект не мутируется.
 */
export function repairMill(state: MillState, now: number): MillState {
  return {
    cells: state.cells ?? {},
    totalFlourMilled: state.totalFlourMilled,
    restoredAt: state.restoredAt ?? now,
  };
}

// ── Helpers ────────────────────────────────────────────────────────────

/** Сколько муки получится из квантума семян. */
function flourYield(seeds: number): number {
  return Math.floor(seeds / MILL_SEEDS_PER_FLOUR);
}

/** Сколько муки получится из N семян (округляем вверх). */
function flourNeeded(seeds: number): number {
  return Math.ceil(seeds / MILL_SEEDS_PER_FLOUR);
}

/** Сколько ещё муки можно произвести с оставшимися семенами. */
function remainingFlourPotential(cell: MillCell): number {
  return flourYield(cell.seeds);
}

// ── loadSeeds ──────────────────────────────────────────────────────────

/**
 * Загрузить семена в ячейку игрока.
 *
 * Принимает столько семян, сколько влезет в ячейку
 * (с учётом: flour + ceil(accepted / 2) <= capacity).
 *
 * Возвращает `ok:false + error` если ячейка полна.
 * Возвращает `returned` если игрок предложил больше, чем влезает
 * (инвентарь игрока — caller ответственность).
 */
export function loadSeeds(
  cell: MillCell | undefined,
  offered: number,
  now: number,
  capacity: number = MILL_CELL_CAPACITY,
): {
  ok: true;
  accepted: number;
  returned?: number;
  cell: MillCell;
} | {
  ok: false;
  error: string;
} {
  if (offered <= 0) {
    return { ok: true, accepted: 0, cell: cell ?? { seeds: 0, flour: 0, progressMs: 0 } };
  }

  if (!cell) {
    // Пустая ячейка — место есть.
    const maxFit = Math.floor((capacity - 0) * MILL_SEEDS_PER_FLOUR);
    const accepted = Math.min(offered, maxFit);
    if (accepted === 0) {
      return { ok: false, error: MILL_LOAD_FULL_ERROR };
    }
    return {
      ok: true,
      accepted,
      returned: offered - accepted > 0 ? offered - accepted : undefined,
      cell: { seeds: accepted, flour: 0, progressMs: 0, startedAt: now },
    };
  }

  const freeSpace = capacity - cell.flour;

  // Если нет свободного места под новую муку — отказ.
  if (freeSpace <= 0) {
    return { ok: false, error: MILL_LOAD_FULL_ERROR };
  }

  // Сколько максимум семян влезет в свободное место.
  const maxFit = Math.floor(freeSpace * MILL_SEEDS_PER_FLOUR);
  const accepted = Math.min(offered, maxFit);

  if (accepted === 0) {
    return { ok: false, error: MILL_LOAD_FULL_ERROR };
  }

  // Инициализируем таймер при первой загрузке. Если ячейка простаивала (семян меньше
  // пары — мельница не мелет), цикл начинаем заново с now: простой не засчитывается
  // (24.12.2026, баг «одна семечка тикала помол» — догрузка семян мгновенно давала муку).
  const wasGrinding = cell.seeds >= MILL_SEEDS_PER_FLOUR && freeSpace > 0;
  const cellCopy: MillCell = {
    seeds: cell.seeds,
    flour: cell.flour,
    progressMs: wasGrinding ? cell.progressMs : 0,
    startedAt: wasGrinding ? (cell.startedAt ?? now) : now,
  };
  cellCopy.seeds += accepted;

  return {
    ok: true,
    accepted,
    returned: offered - accepted > 0 ? offered - accepted : undefined,
    cell: cellCopy,
  };
}

// ── advanceMill ────────────────────────────────────────────────────────

/**
 * Автоматически перемолоть пары семян в муку для всех ячеек.
 *
 * Конвертирует по 2 семени в 1 муку каждые MILL_FLOUR_DURATION_MS мс.
 * Учитывает startedAt/progressMs (пауза-friendly).
 * Никогда не превышает capacity.
 * Увеличивает totalFlourMilled.
 * Если мельница сломана (brokenAt != null) — прогресс не тикает, мука не производится.
 */
export function advanceMill(
  state: MillState,
  now: number,
  durationMs: number = MILL_FLOUR_DURATION_MS,
  capacity: number = MILL_CELL_CAPACITY,
): MillState {
  // Сломанная мельница: ничего не тикает, состояние сохраняется целиком.
  if (state.brokenAt != null) {
    return {
      cells: state.cells,
      totalFlourMilled: state.totalFlourMilled,
      restoredAt: state.restoredAt,
      brokenAt: state.brokenAt,
      brokenBy: state.brokenBy,
    };
  }

  const newState: MillState = {
    cells: {},
    totalFlourMilled: state.totalFlourMilled,
    restoredAt: state.restoredAt,
  };

  for (const [pid, cell] of Object.entries(state.cells)) {
    const cellCopy: MillCell = {
      seeds: cell.seeds,
      flour: cell.flour,
      progressMs: cell.progressMs,
      startedAt: cell.startedAt,
    };

    // Мелет, только когда есть пара семян и есть куда сыпать муку (24.12.2026, баг:
    // одна семечка «тикала» и копила progressMs — после догрузки семян мука сыпалась
    // мгновенно). В простое прогресс не копим и сбрасываем незавершённый цикл.
    const canGrind = cellCopy.seeds >= MILL_SEEDS_PER_FLOUR && cellCopy.flour < capacity;
    if (!canGrind) {
      cellCopy.progressMs = 0;
      cellCopy.startedAt = now;
      newState.cells[pid] = cellCopy;
      continue;
    }

    // Прогресс: сколько мс прошло с момента старта (учитывая паузу).
    const elapsed = cellCopy.startedAt ? now - cellCopy.startedAt : 0;
    cellCopy.progressMs = cellCopy.progressMs + elapsed;

    // Переводим пары семян в муку.
    while (
      cellCopy.seeds >= MILL_SEEDS_PER_FLOUR &&
      cellCopy.flour < capacity &&
      cellCopy.progressMs >= durationMs
    ) {
      cellCopy.seeds -= MILL_SEEDS_PER_FLOUR;
      cellCopy.flour += 1;
      cellCopy.progressMs -= durationMs;
      newState.totalFlourMilled += 1;
    }

    // Молоть больше нечего (семян меньше пары или ячейка полна) — незавершённый
    // цикл не храним, следующая загрузка начнёт с чистого листа.
    if (cellCopy.seeds < MILL_SEEDS_PER_FLOUR || cellCopy.flour >= capacity) {
      cellCopy.progressMs = 0;
    }

    // Обновляем startedAt на текущее время для следующего тика.
    cellCopy.startedAt = now;
    newState.cells[pid] = cellCopy;
  }

  return newState;
}

// ── takeFlourOwn ───────────────────────────────────────────────────────

/**
 * Забрать готовую муку из своей ячейки.
 *
 * Берёт ВСЮ доступную муку. Если 0 муки — ошибка.
 */
export function takeFlourOwn(
  state: MillState,
  playerId: string,
): {
  ok: true;
  amount: number;
  newState: MillState;
} | {
  ok: false;
  error: string;
} {
  const cell = state.cells[playerId];
  if (!cell) {
    return { ok: false, error: st('У вас нет активной ячейки мельницы') };
  }
  if (cell.flour <= 0) {
    return { ok: false, error: st('Мука ещё не смолота') };
  }

  const newState: MillState = {
    cells: { ...state.cells },
    totalFlourMilled: state.totalFlourMilled,
    restoredAt: state.restoredAt,
  };

  const cellCopy: MillCell = { ...cell };
  const amount = cellCopy.flour;
  cellCopy.flour = 0;
  newState.cells[playerId] = cellCopy;

  return { ok: true, amount, newState };
}

// ── stealFlour ─────────────────────────────────────────────────────────

/**
 * Украсть муку у другого игрока.
 *
 * Берёт ВСЮ доступную муку у ownerId, начисляет thiefId.
 * Нельзя украсть у самого себя.
 */
export function stealFlour(
  state: MillState,
  thiefId: string,
  ownerId: string,
): {
  ok: true;
  amount: number;
  newState: MillState;
} | {
  ok: false;
  error: string;
} {
  if (thiefId === ownerId) {
    return { ok: false, error: st('Нельзя украсть у самого себя') };
  }

  const ownerCell = state.cells[ownerId];
  if (!ownerCell) {
    return { ok: false, error: st('У цели нет активной ячейки мельницы') };
  }
  if (ownerCell.flour <= 0) {
    return { ok: false, error: st('У цели нет готовой муки') };
  }

  const newState: MillState = {
    cells: { ...state.cells },
    totalFlourMilled: state.totalFlourMilled,
    restoredAt: state.restoredAt,
  };

  // Забираем муку у владельца.
  const ownerCopy: MillCell = { ...ownerCell };
  const amount = ownerCopy.flour;
  ownerCopy.flour = 0;
  newState.cells[ownerId] = ownerCopy;

  // Начисляем ворам (создаём/обновляем их ячейку).
  const thiefCell = newState.cells[thiefId] ?? {
    seeds: 0,
    flour: 0,
    progressMs: 0,
  };
  const thiefCopy: MillCell = {
    seeds: thiefCell.seeds,
    flour: thiefCell.flour + amount,
    progressMs: thiefCell.progressMs,
    startedAt: thiefCell.startedAt,
  };
  newState.cells[thiefId] = thiefCopy;

  return { ok: true, amount, newState };
}

// ── millCellSummary ────────────────────────────────────────────────────

/**
 * Сводка по ячейке мельницы для UI/перцепции.
 */
export function millCellSummary(
  state: MillState,
  playerId: string,
): {
  hasCell: boolean;
  seeds: number;
  flour: number;
  flourCapacity: number;
  totalFlourMilled: number;
  progressFraction: number;
  canLoad: boolean;
  canTake: boolean;
} {
  const cell = state.cells[playerId];

  if (!cell) {
    return {
      hasCell: false,
      seeds: 0,
      flour: 0,
      flourCapacity: MILL_CELL_CAPACITY,
      totalFlourMilled: state.totalFlourMilled,
      progressFraction: 0,
      canLoad: true,
      canTake: false,
    };
  }

  const freeSpace = MILL_CELL_CAPACITY - cell.flour;
  const maxFit = Math.floor(freeSpace * MILL_SEEDS_PER_FLOUR);

  return {
    hasCell: true,
    seeds: cell.seeds,
    flour: cell.flour,
    flourCapacity: MILL_CELL_CAPACITY,
    totalFlourMilled: state.totalFlourMilled,
    progressFraction: cell.progressMs / MILL_FLOUR_DURATION_MS,
    canLoad: freeSpace > 0,
    canTake: cell.flour > 0,
  };
}

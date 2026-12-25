/**
 * Пауза движка (stop/resume) не должна «съедать» голод, крафт, стройку и т.п.
 * startEngine() при возобновлении прыгает currentTime на Date.now(); все абсолютные
 * таймстампы в мире сдвигаются на длительность паузы, чтобы таймеры продолжились с того же места.
 */

function shiftNumber(v: any, gap: number): any {
  return typeof v === 'number' ? v + gap : v;
}

/**
 * Единые «игровые часы» для клиентских таймеров: пока мир идёт — обычное время,
 * на паузе (`stoppedByDeveloper`/`inactive`) — pausedAt (последний тик движка).
 * Сервер при resume сдвигает readyAt/plantedAt/... на ту же паузу, поэтому рост
 * растений и полосы прогресса на паузе не тикают и после resume продолжаются с того же места.
 */
export function effectiveGameNow(
  status: string | undefined,
  pausedAt: number | undefined,
  wallNow: number,
): number {
  if (status === 'running') return wallNow;
  return typeof pausedAt === 'number' ? pausedAt : wallNow;
}

export function shiftWorldTimestampsOnResume(world: any, gapMs: number): Record<string, any> | null {
  if (!world || !Number.isFinite(gapMs) || gapMs <= 0) return null;
  const patch: Record<string, any> = {};

  if (Array.isArray(world.players)) {
    patch.players = world.players.map((p: any) => {
      const c = { ...p };
      if (typeof c.lastNeedsAt === 'number') c.lastNeedsAt += gapMs;
      if (typeof c.lastInput === 'number') c.lastInput += gapMs;
      if (typeof c.gatherCooldownUntil === 'number') c.gatherCooldownUntil += gapMs;
      if (c.activity && typeof c.activity.until === 'number') {
        // Мысли (💭) и «ждёт» (⏳) — не работа, а короткая зацепка в промпте; после паузы
        // они устаревают (например, «Голоден (3/9)» при уже полном голоде) и сбивают NPC.
        // Рабочие активности (рыбачит, читает, крафтит) сдвигаем, как и раньше.
        const transient = c.activity.emoji === '💭' || c.activity.emoji === '⏳';
        c.activity = transient ? undefined : { ...c.activity, until: c.activity.until + gapMs };
      }
      if (c.pendingCraft && typeof c.pendingCraft.startedAt === 'number') {
        c.pendingCraft = { ...c.pendingCraft, startedAt: c.pendingCraft.startedAt + gapMs };
      }
      if (c.pendingWork) {
        c.pendingWork = {
          ...c.pendingWork,
          ...(typeof c.pendingWork.startedAt === 'number' ? { startedAt: c.pendingWork.startedAt + gapMs } : {}),
          ...(typeof c.pendingWork.until === 'number' ? { until: c.pendingWork.until + gapMs } : {}),
        };
      }
      if (c.pathfinding) {
        c.pathfinding = {
          ...c.pathfinding,
          ...(typeof c.pathfinding.started === 'number' ? { started: c.pathfinding.started + gapMs } : {}),
        };
        // Идущий путь хранит времена сегментов; сдвигаем и их, чтобы персонаж не «телепортировался»
        // в конец маршрута после долгой паузы.
        if (c.pathfinding.state?.kind === 'moving' && Array.isArray(c.pathfinding.state.path)) {
          c.pathfinding.state = {
            ...c.pathfinding.state,
            path: c.pathfinding.state.path.map((pt: any) =>
              Array.isArray(pt) ? pt.map((x: any, i: number) => (i === 4 && typeof x === 'number' ? x + gapMs : x)) : pt,
            ),
          };
        } else if (c.pathfinding.state?.kind === 'waiting' && typeof c.pathfinding.state.until === 'number') {
          c.pathfinding.state = { ...c.pathfinding.state, until: c.pathfinding.state.until + gapMs };
        }
      }
      return c;
    });
  }

  if (Array.isArray(world.agents)) {
    patch.agents = world.agents.map((a: any) => {
      const c = { ...a };
      for (const key of ['lastConversation', 'lastInviteAttempt', 'lastBoardReadAt', 'lastSighting', 'lastAlertedItemId'] as const) {
        if (key === 'lastAlertedItemId') continue;
        if (typeof c[key] === 'number') c[key] += gapMs;
      }
      if (c.inProgressOperation && typeof c.inProgressOperation.started === 'number') {
        c.inProgressOperation = { ...c.inProgressOperation, started: c.inProgressOperation.started + gapMs };
      }
      return c;
    });
  }

  if (Array.isArray(world.constructions)) {
    patch.constructions = world.constructions.map((s: any) => {
      const c = { ...s };
      for (const key of ['lastTickAt', 'startedAt', 'completedAt'] as const) {
        if (typeof c[key] === 'number') c[key] += gapMs;
      }
      return c;
    });
  }

  if (Array.isArray(world.plots)) {
    patch.plots = world.plots.map((p: any) => {
      const c = { ...p };
      if (typeof c.plantedAt === 'number') c.plantedAt += gapMs;
      if (typeof c.readyAt === 'number') c.readyAt += gapMs;
      return c;
    });
  }

  if (Array.isArray(world.nodes)) {
    patch.nodes = world.nodes.map((n: any) => {
      const c = { ...n };
      if (typeof c.depletedUntil === 'number') c.depletedUntil += gapMs;
      return c;
    });
  }

  if (Array.isArray(world.appleTrees)) {
    patch.appleTrees = world.appleTrees.map((t: any) => {
      const c = { ...t };
      if (typeof c.nextAppleAt === 'number') c.nextAppleAt += gapMs;
      return c;
    });
  }

  if (Array.isArray(world.notes)) {
    patch.notes = world.notes.map((n: any) => {
      const c = { ...n };
      if (typeof c.createdAt === 'number') c.createdAt += gapMs;
      return c;
    });
  }

  if (Array.isArray(world.trades)) {
    patch.trades = world.trades.map((t: any) => {
      const c = { ...t };
      if (typeof c.created === 'number') c.created += gapMs;
      return c;
    });
  }

  if (Array.isArray(world.tradeInvites)) {
    patch.tradeInvites = world.tradeInvites.map((t: any) => {
      const c = { ...t };
      if (typeof c.created === 'number') c.created += gapMs;
      if (typeof c.acceptedAt === 'number') c.acceptedAt += gapMs;
      return c;
    });
  }

  // Рыбалка: серия/КД — абсолютные времена; пауза мира сдвигает их вместе с игровыми часами.
  if (world.fishingSpots && typeof world.fishingSpots === 'object') {
    patch.fishingSpots = Object.fromEntries(
      Object.entries(world.fishingSpots).map(([id, st]: [string, any]) => {
        const c = { ...st };
        if (typeof c.lastCatchAt === 'number') c.lastCatchAt += gapMs;
        if (typeof c.cooldownUntil === 'number') c.cooldownUntil += gapMs;
        return [id, c];
      }),
    );
  }

  // Мельница: сдвигаем только startedAt в ячейках (абсолютный таймстарт помола).
  // Не сдвигаем progressMs, flour, seeds, totalFlourMilled, restoredAt.
  // Сдвиг startedAt делает elapsed=0 на resume, поэтому пауза не производит муку.
  if (world.mill && typeof world.mill === 'object') {
    const mill = world.mill;
    const cellEntries = Object.entries(mill.cells ?? {});
    if (cellEntries.length > 0) {
      patch.mill = {
        cells: Object.fromEntries(
          cellEntries.map(([id, cell]: [string, any]) => {
            const c = { ...cell };
            if (typeof c.startedAt === 'number') c.startedAt += gapMs;
            return [id, c];
          }),
        ),
        totalFlourMilled: mill.totalFlourMilled,
        restoredAt: mill.restoredAt,
      };
    }
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

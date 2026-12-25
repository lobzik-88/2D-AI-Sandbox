import { IDLE_WORLD_TIMEOUT } from '../constants';

// Наследие AI-Town: мир останавливался через IDLE_WORLD_TIMEOUT без наблюдателя
// (UI обновлял lastViewed через heartbeatWorld). Требование владельца: мир работает
// heedless — без наблюдателя и heartbeat не останавливается. Явные паузы
// (stoppedByDeveloper, в т.ч. авто-пауза при отказе LLM в llmHealth.ts) и watchdog
// движка (restartDeadWorlds) — отдельные пути, их это не затрагивает.
export const WORLD_IDLE_STOP_ENABLED = false;

export type IdleStopCandidate = {
  status: string;
  lastViewed?: number;
};

/** Решение «можно ли остановить мир по неактивности» (чистая функция). */
export function shouldStopInactiveWorld(
  world: IdleStopCandidate,
  now: number,
  idleStopEnabled: boolean = WORLD_IDLE_STOP_ENABLED,
): boolean {
  if (!idleStopEnabled) {
    return false;
  }
  if (world.status !== 'running') {
    return false;
  }
  const lastViewed = world.lastViewed ?? 0;
  return lastViewed < now - IDLE_WORLD_TIMEOUT;
}

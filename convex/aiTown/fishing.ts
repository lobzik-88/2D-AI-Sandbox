import { st } from '../i18n/server';
/**
 * Рыбалка: общий КД на рыбное место.
 *
 * Правила (owner 24.12.2026):
 *  - КД общий на спот (не личный): две выловленные рыбы на одном месте за серию → спот на 10 минут.
 *  - Считаются только реально выловленные рыбы; неудачные попытки не считаются.
 *  - Если между соседними поимками прошло больше 3 минут — серия сбрасывается (текущая поимка снова первая).
 *  - После КД серия начинается заново.
 *  - Спот на КД: ошибка «Рыба ушла из этого места — здесь недавно много ловили. Вернитесь через N мин.»
 */
export const FISHING_MAX_CATCH = 2;
export const FISHING_STREAK_WINDOW_MS = 3 * 60_000;
export const FISHING_COOLDOWN_MS = 10 * 60_000;

export type FishingSpotState = {
  /** Сколько рыб поймано в текущей серии (0 после КД или сброса). */
  streak: number;
  /** Время последней засчитанной поимки (ms). */
  lastCatchAt: number;
  /** Если задано и > now — спот на КД до этого времени (ms). */
  cooldownUntil?: number;
};

export type FishingSpotsState = Record<string, FishingSpotState>;

/** Остаток КД в миллисекундах (0 — спот готов). */
export function fishingCooldownRemainingMs(
  state: FishingSpotState | undefined,
  now: number,
): number {
  if (!state || typeof state.cooldownUntil !== 'number') return 0;
  return Math.max(0, state.cooldownUntil - now);
}

/** Остаток КД в секундах для снимка/промпта (undefined — спот готов). */
export function fishingReadyInSec(
  state: FishingSpotState | undefined,
  now: number,
): number | undefined {
  const rem = fishingCooldownRemainingMs(state, now);
  return rem > 0 ? Math.ceil(rem / 1000) : undefined;
}

/** Текст ошибки/подсказки, если спот на КД; null — можно рыбачить. */
export function fishingCooldownMessage(
  state: FishingSpotState | undefined,
  now: number,
): string | null {
  const rem = fishingCooldownRemainingMs(state, now);
  if (rem <= 0) return null;
  const mins = Math.max(1, Math.ceil(rem / 60_000));
  return st('Рыба ушла из этого места — здесь недавно много ловили. Вернитесь через {mins} мин.', { mins });
}

/**
 * Засчитать выловленную рыбу на споте и вернуть новое состояние.
 * Вызывать только при реально добавленной в инвентарь рыбе.
 */
export function registerFishCatch(
  prev: FishingSpotState | undefined,
  now: number,
): { state: FishingSpotState; triggerCooldown: boolean } {
  // На КД новые поимки не засчитываются (защита от гонки in-flight забросов).
  if (prev && typeof prev.cooldownUntil === 'number' && prev.cooldownUntil > now) {
    return { state: prev, triggerCooldown: false };
  }

  let streak = prev?.streak ?? 0;
  const last = prev?.lastCatchAt;

  // КД истёк — серия начинается заново.
  if (prev?.cooldownUntil !== undefined && now >= prev.cooldownUntil) {
    streak = 0;
  }
  // Между соседними поимками прошло больше 3 минут — первая обнуляется.
  if (typeof last === 'number' && now - last > FISHING_STREAK_WINDOW_MS) {
    streak = 0;
  }

  streak += 1;
  if (streak >= FISHING_MAX_CATCH) {
    return {
      state: { streak: 0, lastCatchAt: now, cooldownUntil: now + FISHING_COOLDOWN_MS },
      triggerCooldown: true,
    };
  }
  return {
    state: { streak, lastCatchAt: now },
    triggerCooldown: false,
  };
}

import { applyClockOffset } from '../convex/aiTown/serverClock.ts';

let offsetMs = 0;

/** Game.tsx вызывает при каждом ответе world.serverNow (раз в 30 с). */
export function setServerClockOffset(ms: number) {
  offsetMs = ms;
}

/**
 * Текущее серверное время (мс). Для игровых таймеров UI использовать его, а не Date.now():
 * часы клиента могут отставать/спешить, а движок живёт по серверному времени
 * (24.12.2026: при отставании часов на ~10 с таймер 5-секундного набора воды показывал 15 с).
 */
export function serverNow(): number {
  return applyClockOffset(Date.now(), offsetMs);
}

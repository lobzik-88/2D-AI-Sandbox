// Поправка часов клиента (24.12.2026): игровые таймеры (прогресс-бары работ, крафт,
// садки, голосования) должны идти по серверному времени. Если локальные часы клиента
// отстают (например, Windows без синхронизации времени), прогресс-бар 5-секундной работы
// показывал «15 с». Game.tsx раз в 30 с получает серверное время (world.serverNow) и
// кладёт сюда поправку; компоненты берут serverNow() вместо Date.now().

/** Поправка: серверное время минус локальное в момент получения ответа, мс. */
export function clockOffsetMs(serverNowMs: number, clientNowMs: number): number {
  return serverNowMs - clientNowMs;
}

/** Серверное время из локального с поправкой, мс. */
export function applyClockOffset(clientNowMs: number, offsetMs: number): number {
  return clientNowMs + offsetMs;
}

// Persistent per-browser player token.
// Обычный режим — случайный UUID в localStorage; после входа по логину —
// сессионный токен аккаунта `acct:<login>:<секрет>`.

import { randomUUID } from './uuid';

let cachedToken: string | undefined;
const STORAGE_KEY = 'ai-town-player-token';

export function getPlayerToken(): string {
  if (cachedToken) {
    return cachedToken;
  }
  try {
    cachedToken = localStorage.getItem(STORAGE_KEY) ?? undefined;
  } catch {
    // localStorage unavailable — fall through to in-memory uuid
  }
  if (!cachedToken) {
    cachedToken = randomUUID();
    try {
      localStorage.setItem(STORAGE_KEY, cachedToken);
    } catch {
      // storage unavailable — token lives only in memory for this page load
    }
  }
  return cachedToken;
}

export function setPlayerToken(token: string): void {
  cachedToken = token;
  try {
    localStorage.setItem(STORAGE_KEY, token);
  } catch {
    // ignore storage errors — session lives in memory
  }
}

export function clearPlayerToken(): void {
  cachedToken = undefined;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function accountLoginFromClientToken(token?: string): string | undefined {
  if (!token || !token.startsWith('acct:')) return undefined;
  const rest = token.slice(5);
  const idx = rest.indexOf(':');
  if (idx <= 0) return undefined;
  return rest.slice(0, idx);
}

export function isLoggedIn(): boolean {
  try {
    return (localStorage.getItem(STORAGE_KEY) ?? '').startsWith('acct:');
  } catch {
    return false;
  }
}

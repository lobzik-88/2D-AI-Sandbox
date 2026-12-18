// Persistent per-browser player token.
// das-30 / das-37: client identity is a random UUID stored in localStorage.

import { randomUUID } from './uuid';

let cachedToken: string | undefined;

export function getPlayerToken(): string {
  if (cachedToken) {
    return cachedToken;
  }
  try {
    cachedToken = localStorage.getItem('ai-town-player-token') ?? undefined;
  } catch {
    // localStorage unavailable — fall through to in-memory uuid
  }
  if (!cachedToken) {
    cachedToken = randomUUID();
    try {
      localStorage.setItem('ai-town-player-token', cachedToken);
    } catch {
      // storage unavailable — token lives only in memory for this page load
    }
  }
  return cachedToken;
}

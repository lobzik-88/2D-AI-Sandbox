import { useQuery } from 'convex/react';
import { useSyncExternalStore } from 'react';
import { api } from '../convex/_generated/api';
import { LEGACY_LOCALE, isLocale, type Locale } from '../convex/i18n';

/** localStorage key holding the browser-local interface language preference. */
export const UI_LOCALE_STORAGE_KEY = 'ai-town-ui-lang';

/**
 * Pick the interface language:
 *   1. an explicit browser-local UI preference (LanguageToggle),
 *   2. the world's locale (fallback for first-time visitors),
 *   3. the legacy default (Russian).
 */
export function resolveUiLocale(pref: unknown, worldLocale: unknown): Locale {
  if (isLocale(pref)) {
    return pref;
  }
  if (isLocale(worldLocale)) {
    return worldLocale;
  }
  return LEGACY_LOCALE;
}

function readStoredUiLocale(): Locale | null {
  try {
    if (typeof localStorage === 'undefined') {
      return null;
    }
    const value = localStorage.getItem(UI_LOCALE_STORAGE_KEY);
    return isLocale(value) ? value : null;
  } catch {
    // Storage can be blocked (private mode, embedded frames); fall back silently.
    return null;
  }
}

// `undefined` means "not read from localStorage yet"; loaded lazily so module
// import stays safe on the server and never touches storage before mount.
let uiLocalePref: Locale | null | undefined;
const listeners = new Set<() => void>();

function subscribeUiLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getUiLocalePref(): Locale | null {
  if (uiLocalePref === undefined) {
    uiLocalePref = readStoredUiLocale();
  }
  return uiLocalePref;
}

function getServerUiLocalePref(): Locale | null {
  return null;
}

/**
 * Change the interface language for this browser only. Does not touch
 * `world.locale`: AI players and server-side texts keep the world language.
 */
export function setUiLocale(lang: Locale): void {
  if (!isLocale(lang)) {
    return;
  }
  const changed = getUiLocalePref() !== lang;
  uiLocalePref = lang;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(UI_LOCALE_STORAGE_KEY, lang);
    }
  } catch {
    // Keep the in-memory preference even if persistence fails.
  }
  if (changed) {
    listeners.forEach((listener) => listener());
  }
}

/**
 * The language of the current world, as stored on `world.locale`.
 *
 * Worlds created before the field existed are treated as Russian
 * (`LEGACY_LOCALE`). The value is reactive: every open tab switches together
 * when the world language is changed on the server.
 */
export function useWorldLocale(): Locale {
  const worldId = useQuery(api.world.defaultWorldStatus)?.worldId;
  const worldState = useQuery(api.world.worldState, worldId ? { worldId } : 'skip');
  const locale = (worldState?.world as { locale?: string } | undefined)?.locale;
  return isLocale(locale) ? locale : LEGACY_LOCALE;
}

/**
 * The language of the interface (labels, item/zone names, character cards).
 *
 * Derived from the browser-local preference when one is set, otherwise falls
 * back to the world locale. Reactive across all components.
 */
export function useLocale(): Locale {
  const worldLocale = useWorldLocale();
  const pref = useSyncExternalStore(subscribeUiLocale, getUiLocalePref, getServerUiLocalePref);
  return resolveUiLocale(pref, worldLocale);
}

/**
 * Shared i18n core: locales, message lookup and pluralization.
 *
 * Runs unchanged in the Convex backend (V8 isolate) and in the Vite frontend,
 * so both sides speak the same catalogues and the same interpolation rules.
 */
import { ru } from './catalog.ru';
import { en } from './catalog.en';

export type Locale = 'ru' | 'en';

export const LOCALES: readonly Locale[] = ['ru', 'en'] as const;

/**
 * Fallback for worlds that were created before the `locale` field existed:
 * their stored content is Russian, so they stay Russian until switched.
 */
export const LEGACY_LOCALE: Locale = 'ru';

/** Locale for brand-new worlds/installations unless DEFAULT_LOCALE says otherwise. */
export const NEW_WORLD_LOCALE: Locale = 'en';

export type MessageKey = keyof typeof ru;

export type MessageParams = Record<string, string | number>;

export function isLocale(value: unknown): value is Locale {
  return value === 'ru' || value === 'en';
}

export function normalizeLocale(value: unknown, fallback: Locale = LEGACY_LOCALE): Locale {
  return isLocale(value) ? value : fallback;
}

/**
 * Locale for a world being created right now (Convex `init`).
 * `DEFAULT_LOCALE=ru|en` overrides the default; anything else falls back to `en`.
 */
export function defaultNewWorldLocale(
  env: Record<string, string | undefined> | undefined = typeof process !== 'undefined'
    ? process.env
    : undefined,
): Locale {
  const value = env?.DEFAULT_LOCALE;
  return isLocale(value) ? value : NEW_WORLD_LOCALE;
}

const catalogs: Record<Locale, Partial<Record<string, string>>> = { ru, en };

export function interpolate(template: string, params?: MessageParams): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}

/**
 * Translate `key` into `lang`. Falls back to Russian when the target catalogue
 * lacks the key, and returns the key itself when nothing matches.
 */
export function t(lang: Locale, key: MessageKey, params?: MessageParams): string {
  const table = catalogs[lang] ?? catalogs.ru;
  const template = table[key] ?? catalogs.ru[key] ?? key;
  return interpolate(template as string, params);
}

/** Raw lookup without type constraints (used by pluralization and tests). */
export function lookupMessage(lang: Locale, key: string): string | undefined {
  const table = catalogs[lang] ?? catalogs.ru;
  return table[key] ?? catalogs.ru[key];
}

const pluralRulesCache: Partial<Record<Locale, Intl.PluralRules>> = {};

export function pluralCategory(lang: Locale, n: number): Intl.LDMLPluralRule {
  try {
    let rules = pluralRulesCache[lang];
    if (!rules) {
      rules = new Intl.PluralRules(lang);
      pluralRulesCache[lang] = rules;
    }
    return rules.select(n);
  } catch {
    // No ICU data available: a simple English-like fallback.
    return n === 1 ? 'one' : 'other';
  }
}

/**
 * Pluralized message. The catalogue holds variants under `<base>.<category>`
 * (`one`, `few`, `many`, `other`); the category comes from `Intl.PluralRules`
 * (ru: one/few/many/other, en: one/other). `{n}` is always passed to params.
 */
export function tPlural(lang: Locale, base: string, n: number, params?: MessageParams): string {
  const category = pluralCategory(lang, n);
  const specific = `${base}.${category}`;
  const template =
    lookupMessage(lang, specific) ?? lookupMessage(lang, `${base}.other`) ?? `${base}.other`;
  return interpolate(template, { ...(params ?? {}), n });
}

/** Locale stored on a world document/instance (legacy worlds without the field are Russian). */
export function worldLang(world: { locale?: unknown } | null | undefined): Locale {
  return world?.locale === 'en' ? 'en' : 'ru';
}

let activeLocale: Locale | null = null;

/**
 * Run `fn` with the given locale as the active one. Server code uses this around
 * synchronous engine steps (input handlers, tick) so message helpers pick up the
 * world language without threading `lang` through every function signature.
 */
export function withLocale<T>(lang: Locale, fn: () => T): T {
  const prev = activeLocale;
  activeLocale = lang;
  try {
    return fn();
  } finally {
    activeLocale = prev;
  }
}

/** Currently active world locale (falls back to Russian outside a world step). */
export function currentLocale(fallback: Locale = LEGACY_LOCALE): Locale {
  return activeLocale ?? fallback;
}

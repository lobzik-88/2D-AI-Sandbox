/**
 * City name options for the naming vote.
 * Localized strings live in the shared message catalogues (`city.0` … `city.7`).
 */
import { t, type Locale } from '../convex/i18n';

export const CITY_NAME_KEYS = [
  'city.0',
  'city.1',
  'city.2',
  'city.3',
  'city.4',
  'city.5',
  'city.6',
  'city.7',
] as const;

/** Russian (base) options; kept as a stable constant for ballots and tests. */
export const CITY_NAME_OPTIONS: string[] = CITY_NAME_KEYS.map((key) => t('ru', key));

/** Options in the given locale. */
export function cityNameOptions(lang: Locale): string[] {
  return CITY_NAME_KEYS.map((key) => t(lang, key));
}

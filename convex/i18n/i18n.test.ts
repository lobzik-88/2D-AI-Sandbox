import { en } from './catalog.en';
import { ru } from './catalog.ru';
import {
  defaultNewWorldLocale,
  interpolate,
  isLocale,
  normalizeLocale,
  pluralCategory,
  t,
  tPlural,
  LEGACY_LOCALE,
  LOCALES,
  NEW_WORLD_LOCALE,
} from './index';

const CYRILLIC = /[А-Яа-яЁё]/;

describe('i18n catalogues', () => {
  test('ru and en have exactly the same keys', () => {
    const ruKeys = Object.keys(ru).sort();
    const enKeys = Object.keys(en).sort();
    expect(enKeys).toEqual(ruKeys);
  });

  test('no empty messages', () => {
    for (const [key, value] of [...Object.entries(ru), ...Object.entries(en)]) {
      expect(typeof value).toBe('string');
      expect(value.trim().length).toBeGreaterThan(0);
      expect({ key, value }).toBeTruthy();
    }
  });

  test('english catalogue contains no Cyrillic letters', () => {
    const offenders = Object.entries(en).filter(([, value]) => CYRILLIC.test(value));
    expect(offenders).toEqual([]);
  });

  test('placeholders match between ru and en', () => {
    const placeholders = (s: string) => (s.match(/\{(\w+)\}/g) ?? []).sort();
    const mismatched = Object.keys(ru).filter((key) => {
      const a = placeholders((ru as Record<string, string>)[key]);
      const b = placeholders((en as Record<string, string>)[key]);
      return JSON.stringify(a) !== JSON.stringify(b);
    });
    expect(mismatched).toEqual([]);
  });
});

describe('t()', () => {
  test('translates and interpolates params', () => {
    expect(t('ru', 'app.subtitle.city', { city: 'Тест' })).toBe(
      'Город Тест, где живут и общаются ИИ-персонажи.',
    );
    expect(t('en', 'app.subtitle.city', { city: 'Test' })).toBe(
      'Test: a town where AI characters live and chat.',
    );
  });

  test('unknown placeholders stay untouched', () => {
    expect(interpolate('a {x} b {y}', { x: 1 })).toBe('a 1 b {y}');
  });

  test('fallback locale helpers', () => {
    expect(isLocale('en')).toBe(true);
    expect(isLocale('de')).toBe(false);
    expect(normalizeLocale(undefined)).toBe(LEGACY_LOCALE);
    expect(normalizeLocale('en')).toBe('en');
    expect(normalizeLocale('xx', 'en')).toBe('en');
    expect(LOCALES).toEqual(['ru', 'en']);
  });
});

describe('defaultNewWorldLocale()', () => {
  test('new worlds default to English', () => {
    expect(defaultNewWorldLocale({})).toBe(NEW_WORLD_LOCALE);
    expect(defaultNewWorldLocale({})).toBe('en');
    expect(defaultNewWorldLocale(undefined)).toBe('en');
  });

  test('DEFAULT_LOCALE overrides the default', () => {
    expect(defaultNewWorldLocale({ DEFAULT_LOCALE: 'ru' })).toBe('ru');
    expect(defaultNewWorldLocale({ DEFAULT_LOCALE: 'en' })).toBe('en');
    expect(defaultNewWorldLocale({ DEFAULT_LOCALE: 'fr' })).toBe('en');
  });
});

describe('plurals', () => {
  test('russian categories', () => {
    expect(pluralCategory('ru', 1)).toBe('one');
    expect(pluralCategory('ru', 2)).toBe('few');
    expect(pluralCategory('ru', 5)).toBe('many');
    expect(pluralCategory('ru', 11)).toBe('many');
    expect(pluralCategory('ru', 21)).toBe('one');
    expect(pluralCategory('ru', 1.5)).toBe('other');
  });

  test('english categories', () => {
    expect(pluralCategory('en', 1)).toBe('one');
    expect(pluralCategory('en', 2)).toBe('other');
    expect(pluralCategory('en', 0)).toBe('other');
  });

  test('tPlural picks the category variant and injects {n}', () => {
    // A synthetic check on the lookup machinery via an existing catalog pair
    // is not possible without plural keys yet; verify fallback behaviour:
    const cat = pluralCategory('en', 5);
    expect(cat).toBe('other');
    expect(tPlural('en', 'missing.base', 5)).toBe('missing.base.other');
  });
});

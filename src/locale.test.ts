import { LEGACY_LOCALE } from '../convex/i18n';
import { resolveUiLocale, setUiLocale, UI_LOCALE_STORAGE_KEY } from './locale';

describe('resolveUiLocale', () => {
  it('prefers an explicit UI preference over the world locale', () => {
    expect(resolveUiLocale('en', 'ru')).toBe('en');
    expect(resolveUiLocale('ru', 'en')).toBe('ru');
  });

  it('falls back to the world locale when there is no UI preference', () => {
    expect(resolveUiLocale(null, 'en')).toBe('en');
    expect(resolveUiLocale(undefined, 'ru')).toBe('ru');
  });

  it('falls back to the legacy locale when neither value is valid', () => {
    expect(resolveUiLocale(null, undefined)).toBe(LEGACY_LOCALE);
    expect(resolveUiLocale(undefined, null)).toBe(LEGACY_LOCALE);
    expect(resolveUiLocale('de', 'fr')).toBe(LEGACY_LOCALE);
    expect(resolveUiLocale('', '')).toBe(LEGACY_LOCALE);
  });

  it('ignores an invalid UI preference and uses the world locale', () => {
    expect(resolveUiLocale('de', 'en')).toBe('en');
    expect(resolveUiLocale('EN', 'ru')).toBe('ru');
  });
});

describe('setUiLocale', () => {
  // Read only the descriptor: touching the value would invoke Node's lazy
  // localStorage getter and print an ExperimentalWarning in tests.
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

  const installLocalStorage = (value: unknown) => {
    Object.defineProperty(globalThis, 'localStorage', {
      value,
      configurable: true,
      writable: true,
    });
  };

  afterEach(() => {
    if (originalDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
    } else {
      delete (globalThis as any).localStorage;
    }
  });

  it('persists the preference under the UI localStorage key', () => {
    const store = new Map<string, string>();
    installLocalStorage({
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    });
    setUiLocale('en');
    expect(store.get(UI_LOCALE_STORAGE_KEY)).toBe('en');
    setUiLocale('ru');
    expect(store.get(UI_LOCALE_STORAGE_KEY)).toBe('ru');
  });

  it('does not throw when localStorage is unavailable or blocked', () => {
    installLocalStorage(undefined);
    expect(() => setUiLocale('ru')).not.toThrow();
    installLocalStorage({
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(() => setUiLocale('en')).not.toThrow();
  });
});

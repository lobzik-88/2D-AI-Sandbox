/** Server-generated text: the Russian source string is the message id. */
import { currentLocale, interpolate, type Locale, type MessageParams } from './index';
import { serverEn } from './server.en';

export function stFor(lang: Locale, ru: string, params?: MessageParams): string {
  const template = lang === 'en' ? serverEn[ru] ?? ru : ru;
  return interpolate(template, params);
}

/** Text in the active world locale (see withLocale / engine wrappers). */
export function st(ru: string, params?: MessageParams): string {
  return stFor(currentLocale(), ru, params);
}

/** True when an English translation exists for the Russian source string. */
export function hasServerTranslation(ru: string): boolean {
  return Object.prototype.hasOwnProperty.call(serverEn, ru);
}

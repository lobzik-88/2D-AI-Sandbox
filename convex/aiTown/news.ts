import { Infer, v } from 'convex/values';
import { currentLocale, type Locale } from '../i18n';
import { st, stFor } from '../i18n/server';

/**
 * Городские новости у ратуши («доска объявлений для новостей»).
 * Новости публичные: люди видят их в панели «О городе», NPC — в снимке (`news`).
 */
export const newsItemValidator = v.object({
  id: v.string(),
  text: v.string(),
  authorName: v.string(),
  createdAt: v.number(),
});
export type NewsItem = Infer<typeof newsItemValidator>;

export const NEWS_MAX_TEXT = 1000;

export function createNewsItem(args: {
  text: string;
  authorName?: string;
  now: number;
  id?: string;
}):
  | { ok: true; item: NewsItem }
  | { ok: false; error: string } {
  const text = args.text.trim();
  if (!text) return { ok: false, error: st('Пустая новость') };
  if (text.length > NEWS_MAX_TEXT) {
    return {
      ok: false,
      error: st('Слишком длинная новость — не больше {max} символов', { max: NEWS_MAX_TEXT }),
    };
  }
  const authorName = (args.authorName ?? '').trim() || st('Городская управа');
  const id =
    args.id ??
    `news:${args.now}:${Math.random().toString(36).slice(2, 8)}`;
  return { ok: true, item: { id, text, authorName, createdAt: args.now } };
}

/** Добавить новость в конец хронологического списка. */
export function appendNews(news: readonly NewsItem[], item: NewsItem): NewsItem[] {
  return [...news, item];
}

/** Дата/время в МСК (UTC+3) без зависимости от локальной таймзоны сервера. */
export function formatMoscowDateTime(now: number, lang: Locale = currentLocale()): string {
  const d = new Date(now + 3 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  if (lang === 'en') return `${date}, ${time} (MSK)`;
  return `${date} в ${time} (МСК)`;
}

const MECHANIC_UNLOCK_NEWS: Record<string, string> = {
  lands: 'Участки под частные дома',
  boards: 'Доски объявлений',
  mill: 'Восстановить мельницу',
  public_house: 'Публичный дом',
};

const MECHANIC_UNLOCK_ACTION: Record<string, string> = {
  lands: 'теперь участки можно покупать в ратуше и строить частные дома',
  boards: 'теперь в городе доступны новые доски объявлений',
  mill: 'теперь открыто восстановление мельницы',
  public_house: 'теперь открыт публичный дом',
};

/** Новость о победе голосования за механику: что открылось и когда (МСК). */
export function mechanicUnlockedNewsText(
  mechanic: string,
  now: number,
  optionLabel?: string,
): string | null {
  const lang = currentLocale();
  const when = formatMoscowDateTime(now, lang);
  const label = (optionLabel ?? '').trim() || stFor(lang, MECHANIC_UNLOCK_NEWS[mechanic] ?? '');
  const action = MECHANIC_UNLOCK_ACTION[mechanic];
  if (!action) {
    return label
      ? stFor(lang, 'Голосование завершено: открыта механика «{label}» ({when}).', { label, when })
      : null;
  }
  return stFor(lang, 'Жители проголосовали за «{label}»: {action} ({when}).', {
    label,
    action: stFor(lang, action),
    when,
  });
}

/** Текст новости об автоматическом старте голосования за название города после постройки ратуши. */
export function cityNameVoteStartedNewsText(
  now: number,
  endsAt: number | undefined,
  optionsCount: number,
): string {
  const lang = currentLocale();
  const when = formatMoscowDateTime(now, lang);
  const close = endsAt !== undefined ? stFor(lang, ' Голосование закроется {when}.', { when: formatMoscowDateTime(endsAt, lang) }) : '';
  return stFor(
    lang,
    'Ратуша возведена ({when}) — началось голосование за название города, вариантов: {count}.{close}',
    { when, count: optionsCount, close },
  );
}

/** Текст новости о завершении восстановления мельницы: на чьи пожертвования и налоги, когда (МСК). */
export function millRestoredNewsText(
  contributions: ReadonlyArray<{
    playerId?: string;
    name?: string;
    sticks?: number;
    stones?: number;
    gold?: number;
  }>,
  now: number,
): string {
  const lang = currentLocale();
  const when = formatMoscowDateTime(now, lang);
  const names: string[] = [];
  let treasuryGold = 0;
  for (const c of contributions) {
    const name = (c.name ?? '').trim();
    if (c.playerId === 'treasury' || name === 'Казна' || name === 'Treasury') {
      treasuryGold += c.gold ?? 0;
      continue;
    }
    const total = (c.sticks ?? 0) + (c.stones ?? 0) + (c.gold ?? 0);
    if (total > 0 && name && !names.includes(name)) names.push(name);
  }
  if (names.length > 0 && treasuryGold > 0) {
    return stFor(
      lang,
      'Ветряная мельница восстановлена на пожертвования горожан ({names}) и налоги ({gold} зол. из казны) ({when}).',
      { names: names.join(', '), gold: treasuryGold, when },
    );
  }
  if (names.length > 0) {
    return stFor(
      lang,
      'Ветряная мельница восстановлена на пожертвования горожан: {names} ({when}).',
      { names: names.join(', '), when },
    );
  }
  if (treasuryGold > 0) {
    return stFor(
      lang,
      'Ветряная мельница восстановлена на налоги горожан: {gold} зол. из казны ({when}).',
      { gold: treasuryGold, when },
    );
  }
  return stFor(lang, 'Жители восстановили ветряную мельницу ({when}).', { when });
}

/** Текст новости о том, что кто-то сломал мельницу камнями (МСК). */
export function millBrokenNewsText(actorName: string, now: number): string {
  const lang = currentLocale();
  const when = formatMoscowDateTime(now, lang);
  const name = actorName.trim() || stFor(lang, 'Кто-то');
  return stFor(
    lang,
    '{name} сломал(а) мельницу — в жернова попали камни. Не суйте в мельницу камни! Горожане могут восстановить её на стройке за 500 (молоток, палки, камни или золото) ({when}).',
    { name, when },
  );
}

/** Текст первой новости ратуши: кто пожертвовал и когда она возведена (МСК). */
export function townHallCompletedNewsText(
  contributions: ReadonlyArray<{ name?: string; sticks?: number; stones?: number; gold?: number }>,
  now: number,
): string {
  const lang = currentLocale();
  const names: string[] = [];
  for (const c of contributions) {
    const name = (c.name ?? '').trim();
    if (!name) continue;
    const total = (c.sticks ?? 0) + (c.stones ?? 0) + (c.gold ?? 0);
    if (total > 0 && !names.includes(name)) names.push(name);
  }
  const when = formatMoscowDateTime(now, lang);
  if (names.length === 0) {
    return stFor(lang, 'Ратуша была возведена на пожертвования горожан ({when}).', { when });
  }
  return stFor(
    lang,
    'Ратуша была возведена на пожертвования горожан: {names} ({when}).',
    { names: names.join(', '), when },
  );
}

import { Infer, v } from 'convex/values';

/**
 * Городские новости у ратуши («доска объявлений для новостей»).
 * Пока постить может только владелец через Hermes: admin:postNews (на паузе).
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
  if (!text) return { ok: false, error: 'Пустая новость' };
  if (text.length > NEWS_MAX_TEXT) {
    return { ok: false, error: `Слишком длинная новость — не больше ${NEWS_MAX_TEXT} символов` };
  }
  const authorName = (args.authorName ?? '').trim() || 'Городская управа';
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
export function formatMoscowDateTime(now: number): string {
  const d = new Date(now + 3 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} в ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} (МСК)`;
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
  const when = formatMoscowDateTime(now);
  const label = (optionLabel ?? '').trim() || MECHANIC_UNLOCK_NEWS[mechanic] || '';
  const action = MECHANIC_UNLOCK_ACTION[mechanic];
  if (!action) {
    return label ? `Голосование завершено: открыта механика «${label}» (${when}).` : null;
  }
  return `Жители проголосовали за «${label}»: ${action} (${when}).`;
}

/** Текст новости об автоматическом старте голосования за название города после постройки ратуши. */
export function cityNameVoteStartedNewsText(
  now: number,
  endsAt: number | undefined,
  optionsCount: number,
): string {
  const when = formatMoscowDateTime(now);
  const close = endsAt !== undefined ? ` Голосование закроется ${formatMoscowDateTime(endsAt)}.` : '';
  return `Ратуша возведена (${when}) — началось голосование за название города, вариантов: ${optionsCount}.${close}`;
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
  const when = formatMoscowDateTime(now);
  const names: string[] = [];
  let treasuryGold = 0;
  for (const c of contributions) {
    const name = (c.name ?? '').trim();
    if (c.playerId === 'treasury' || name === 'Казна') {
      treasuryGold += c.gold ?? 0;
      continue;
    }
    const total = (c.sticks ?? 0) + (c.stones ?? 0) + (c.gold ?? 0);
    if (total > 0 && name && !names.includes(name)) names.push(name);
  }
  if (names.length > 0 && treasuryGold > 0) {
    return `Ветряная мельница восстановлена на пожертвования горожан (${names.join(', ')}) и налоги (${treasuryGold} зол. из казны) (${when}).`;
  }
  if (names.length > 0) {
    return `Ветряная мельница восстановлена на пожертвования горожан: ${names.join(', ')} (${when}).`;
  }
  if (treasuryGold > 0) {
    return `Ветряная мельница восстановлена на налоги горожан: ${treasuryGold} зол. из казны (${when}).`;
  }
  return `Жители восстановили ветряную мельницу (${when}).`;
}

/** Текст первой новости ратуши: кто пожертвовал и когда она возведена (МСК). */
export function townHallCompletedNewsText(
  contributions: ReadonlyArray<{ name?: string; sticks?: number; stones?: number; gold?: number }>,
  now: number,
): string {
  const names: string[] = [];
  for (const c of contributions) {
    const name = (c.name ?? '').trim();
    if (!name) continue;
    const total = (c.sticks ?? 0) + (c.stones ?? 0) + (c.gold ?? 0);
    if (total > 0 && !names.includes(name)) names.push(name);
  }
  const when = formatMoscowDateTime(now);
  if (names.length === 0) {
    return `Ратуша была возведена на пожертвования горожан (${when}).`;
  }
  return `Ратуша была возведена на пожертвования горожан: ${names.join(', ')} (${when}).`;
}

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

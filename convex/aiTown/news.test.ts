import { appendNews, createNewsItem, type NewsItem } from './news';
import { World } from './world';
import { buildSystemPrompt } from './agentPrompt';

describe('news', () => {
  test('createNewsItem: trim, author default, validating', () => {
    const r = createNewsItem({ text: '  Ратуша построена  ', now: 1000, id: 'n1' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.item).toEqual({
        id: 'n1',
        text: 'Ратуша построена',
        authorName: 'Городская управа',
        createdAt: 1000,
      });
    }
    const empty = createNewsItem({ text: '   ', now: 1000 });
    expect(empty.ok).toBe(false);
    const long = createNewsItem({ text: 'x'.repeat(1001), now: 1000 });
    expect(long.ok).toBe(false);
    const custom = createNewsItem({ text: 'Важно', authorName: ' Гриша ', now: 5, id: 'n2' });
    expect(custom.ok && custom.item.authorName).toBe('Гриша');
  });

  test('appendNews складывает в хронологическом порядке', () => {
    const a: NewsItem = { id: 'a', text: '1', authorName: 'Городская управа', createdAt: 1 };
    const b: NewsItem = { id: 'b', text: '2', authorName: 'Городская управа', createdAt: 2 };
    expect(appendNews([a], b)).toEqual([a, b]);
    expect(appendNews([], a)).toEqual([a]);
  });

  test('World: news по умолчанию [], старые миры получают [], сериализуется', () => {
    const w = new World({ nextId: 0, conversations: [], players: [], agents: [] } as any);
    expect(w.news).toEqual([]);
    expect(w.serialize().news).toEqual([]);
    const item: NewsItem = { id: 'n1', text: 'Новость', authorName: 'Городская управа', createdAt: 10 };
    const w2 = new World({ nextId: 0, conversations: [], players: [], agents: [], news: [item] } as any);
    expect(w2.serialize().news).toEqual([item]);
  });

  test('промпт: правило news появляется только когда новости есть', () => {
    const base: any = { self: { knownRecipes: [] } };
    expect(buildSystemPrompt(base)).not.toContain('- news (есть в снимке)');
    const withNews = buildSystemPrompt({
      ...base,
      news: [{ id: 'n1', text: 'Ратуша построена', authorName: 'Городская управа', createdAt: 1 }],
    });
    expect(withNews).toContain('- news (есть в снимке)');
    expect(withNews).toContain('публичные объявления города');
  });
});

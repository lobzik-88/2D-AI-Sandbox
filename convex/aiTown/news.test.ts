import {
  appendNews,
  cityNameVoteStartedNewsText,
  createNewsItem,
  formatMoscowDateTime,
  mechanicUnlockedNewsText,
  millBrokenNewsText,
  millRestoredNewsText,
  townHallCompletedNewsText,
  type NewsItem,
} from './news';
import { withLocale } from '../i18n';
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

  test('formatMoscowDateTime: UTC+3, фиксированная дата', () => {
    const now = Date.UTC(2026, 11, 22, 18, 37);
    expect(formatMoscowDateTime(now)).toBe('22.12.2026 в 21:37 (МСК)');
    const midnight = Date.UTC(2026, 11, 22, 21, 5);
    expect(formatMoscowDateTime(midnight)).toBe('23.12.2026 в 00:05 (МСК)');
  });

  test('cityNameVoteStartedNewsText: дата старта, число вариантов, дата закрытия (МСК)', () => {
    const now = Date.UTC(2026, 11, 24, 9, 31);
    const endsAt = now + 24 * 60 * 60 * 1000;
    const text = cityNameVoteStartedNewsText(now, endsAt, 8);
    expect(text).toContain('24.12.2026 в 12:31 (МСК)');
    expect(text).toContain('вариантов: 8');
    expect(text).toContain('Голосование закроется 25.12.2026 в 12:31 (МСК).');
    expect(cityNameVoteStartedNewsText(now, undefined, 8)).not.toContain('закроется');
  });

  test('townHallCompletedNewsText: уникальные имена вкладчиков, без нулевых взносов, fallback', () => {
    const now = Date.UTC(2026, 11, 22, 18, 37);
    const text = townHallCompletedNewsText(
      [
        { name: 'Лаки', sticks: 10, stones: 0, gold: 0 },
        { name: 'Боб', sticks: 0, stones: 0, gold: 500 },
        { name: 'Лаки', sticks: 0, stones: 5, gold: 0 },
        { name: 'Пит', sticks: 0, stones: 0, gold: 0 },
        { name: '  Стелла ', sticks: 0, stones: 2, gold: 0 },
      ],
      now,
    );
    expect(text).toBe(
      'Ратуша была возведена на пожертвования горожан: Лаки, Боб, Стелла (22.12.2026 в 21:37 (МСК)).',
    );
    expect(townHallCompletedNewsText([], now)).toBe(
      'Ратуша была возведена на пожертвования горожан (22.12.2026 в 21:37 (МСК)).',
    );
  });

  test('millRestoredNewsText: пожертвования горожан + налоги из казны, fallback', () => {
    const now = Date.UTC(2026, 11, 24, 13, 10);
    const text = millRestoredNewsText(
      [
        { playerId: 'treasury', name: 'Казна', sticks: 0, stones: 0, gold: 677 },
        { playerId: 'p:51', name: 'Гриша', sticks: 14, stones: 38, gold: 500 },
        { playerId: 'p:6', name: 'М. Купер', sticks: 4, stones: 13, gold: 0 },
        { playerId: 'p:2', name: 'Уве', sticks: 0, stones: 0, gold: 0 },
      ],
      now,
    );
    expect(text).toBe(
      'Ветряная мельница восстановлена на пожертвования горожан (Гриша, М. Купер) и налоги (677 зол. из казны) (24.12.2026 в 16:10 (МСК)).',
    );
    expect(millRestoredNewsText([{ name: 'Амели', sticks: 3 }], now)).toBe(
      'Ветряная мельница восстановлена на пожертвования горожан: Амели (24.12.2026 в 16:10 (МСК)).',
    );
    expect(millRestoredNewsText([{ playerId: 'treasury', name: 'Казна', gold: 120 }], now)).toBe(
      'Ветряная мельница восстановлена на налоги горожан: 120 зол. из казны (24.12.2026 в 16:10 (МСК)).',
    );
    expect(millRestoredNewsText([], now)).toBe(
      'Жители восстановили ветряную мельницу (24.12.2026 в 16:10 (МСК)).',
    );
  });
});


describe('mechanicUnlockedNewsText', () => {
  const now = Date.UTC(2026, 11, 23, 5, 20);
  it('lands: новость об открытии покупки участков с датой МСК', () => {
    expect(mechanicUnlockedNewsText('lands', now, 'Участки под частные дома')).toBe(
      'Жители проголосовали за «Участки под частные дома»: теперь участки можно покупать в ратуше и строить частные дома (23.12.2026 в 08:20 (МСК)).',
    );
  });
  it('подставляет стандартную метку, если вариант не передан; неизвестная механика — fallback/null', () => {
    expect(mechanicUnlockedNewsText('mill', now)).toContain('«Восстановить мельницу»');
    expect(mechanicUnlockedNewsText('unknown_mech', now, 'Новая возможность')).toContain(
      'Голосование завершено: открыта механика «Новая возможность»',
    );
    expect(mechanicUnlockedNewsText('unknown_mech', now)).toBeNull();
  });
});

describe('millBrokenNewsText', () => {
  const now = Date.UTC(2026, 11, 22, 18, 37);

  it('ru: содержит имя, ключевые слова и дату МСК', () => {
    const text = millBrokenNewsText('Амели', now);
    expect(text).toContain('Амели');
    expect(text).toContain('сломал(а) мельницу');
    expect(text).toContain('камни');
    expect(text).toContain('500');
    expect(text).toContain('22.12.2026 в 21:37 (МСК)');
  });

  it('ru: пустое имя → "Кто-то"', () => {
    const text = millBrokenNewsText('', now);
    expect(text).toContain('Кто-то');
  });

  it('ru: имя с пробелами обрезается', () => {
    const text = millBrokenNewsText('  Боб  ', now);
    expect(text).toContain('Боб');
    expect(text).not.toContain('  ');
  });

  it('en: переводит текст', () => {
    const text = withLocale('en', () => millBrokenNewsText('Alice', now));
    expect(text).toContain('Alice broke the mill');
    expect(text).toContain('stones');
    expect(text).toContain('500');
    expect(text).toContain('hammer');
    expect(text).toContain('22.12.2026, 21:37 (MSK)');
  });

  it('en: пустое имя → "Someone"', () => {
    const text = withLocale('en', () => millBrokenNewsText('', now));
    expect(text).toContain('Someone broke the mill');
  });
});

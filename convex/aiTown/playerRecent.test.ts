import { describe, expect, it } from '@jest/globals';
import { extractRecentPlayerLog, type RecentPlayerEvent } from './playerRecent';

function decision(t: number, rawReply: string, valid: string[], rejected: { type: string; reason: string }[] = []): RecentPlayerEvent {
  return {
    t,
    actor: 'p:8',
    kind: 'decision',
    payload: JSON.stringify({ rawReply, valid, rejected }),
  };
}

describe('extractRecentPlayerLog', () => {
  it('returns latest five valid thoughts/actions newest first, ignoring other players and invalid actions', () => {
    const events: RecentPlayerEvent[] = [
      decision(1, 'prose before {"actions":[{"type":"record_thought","text":"старая мысль"}]}', ['record_thought']),
      {
        t: 2,
        actor: 'p:0',
        kind: 'decision',
        payload: JSON.stringify({ rawReply: '{"actions":[{"type":"record_thought","text":"чужое"}]}', valid: ['record_thought'] }),
      },
      decision(
        3,
        `{
          "actions": [
            {"type":"move","x":10,"y":12},
            {"type":"record_thought","text":"пора в лавку"},
            {"type":"eat","itemType":"bread"}
          ]
        }`,
        ['move', 'record_thought'],
        [{ type: 'eat', reason: 'в карманах нет «bread»' }],
      ),
      decision(4, '{"actions":[{"type":"shop","lines":[{"itemType":"apple","qty":2},{"itemType":"stick","qty":-1}]},{"type":"read_note","noteId":"note:1"}]}', ['shop', 'read_note']),
    ];
    const log = extractRecentPlayerLog(events, 'p:8', 5);
    expect(log.map((e) => e.text)).toEqual([
      'читает записку',
      'в лавке: покупает Яблоко×2, продаёт Палка×1',
      'пора в лавку',
      'идёт к (10, 12)',
      'старая мысль',
    ]);
    expect(log.map((e) => e.kind)).toEqual(['action', 'action', 'thought', 'action', 'thought']);
    expect(log[0].at).toBeGreaterThan(log[1].at);
    expect(log.some((e) => e.text.includes('bread'))).toBe(false);
  });

  it('does not show a rejected action of a type that also has a valid action', () => {
    const events = [
      decision(
        5,
        '{"actions":[{"type":"record_thought","text":"раз"},{"type":"record_thought","text":"два"}]}',
        ['record_thought'],
      ),
    ];
    expect(extractRecentPlayerLog(events, 'p:8', 5).map((e) => e.text)).toEqual(['раз']);
  });

  it('returns an empty list for empty/malformed replies', () => {
    expect(extractRecentPlayerLog([decision(6, '', [])], 'p:8')).toEqual([]);
    expect(extractRecentPlayerLog([decision(6, 'not json at all', [])], 'p:8')).toEqual([]);
  });

  it('заменяет id игрока в record_thought на имя из карты имён', () => {
    const events = [
      decision(
        7,
        '{"actions":[{"type":"record_thought","text":"Кошелёк у этого (p:13) аж распирает."}]}',
        ['record_thought'],
      ),
    ];
    const log = extractRecentPlayerLog(events, 'p:8', 5, { 'p:13': 'Гриша' });
    expect(log[0].text).toBe('Кошелёк у этого (Гриша) аж распирает.');
  });

  it('показывает имена игроков вместо технических id (talk/trade_open), с запасным id', () => {
    const events = [
      decision(
        7,
        '{"actions":[{"type":"talk","playerId":"p:10"},{"type":"trade_open","playerId":"p:2","kind":"gift"},{"type":"trade_open","playerId":"p:4","kind":"trade"}]}',
        ['talk', 'trade_open', 'trade_open'],
      ),
    ];
    const withNames = extractRecentPlayerLog(events, 'p:8', 5, { 'p:10': 'Джерри Бойл', 'p:2': 'Уве', 'p:4': 'Скарлетт' });
    expect(withNames.map((e) => e.text)).toEqual([
      'предлагает обмен Скарлетт',
      'предлагает подарок Уве',
      'говорит с Джерри Бойл',
    ]);
    const noNames = extractRecentPlayerLog(events, 'p:8', 5);
    expect(noNames.map((e) => e.text)).toContain('говорит с p:10');
  });

  it('describes actions in world language (EN) while keeping thoughts verbatim', () => {
    const events: RecentPlayerEvent[] = [
      decision(
        7,
        '{"actions":[{"type":"record_thought","text":"sunny morning"},{"type":"shop","lines":[{"itemType":"apple","qty":2},{"itemType":"stick","qty":-1}]},{"type":"read_note","noteId":"note:1"}]}',
        ['record_thought', 'shop', 'read_note'],
      ),
    ];
    const en = extractRecentPlayerLog(events, 'p:8', 5, {}, 'en');
    expect(en.map((e) => e.text)).toEqual([
      'reads a note',
      'at the shop: buying Apple×2, selling Stick×1',
      'sunny morning',
    ]);
    const ru = extractRecentPlayerLog(events, 'p:8', 5, {}, 'ru');
    expect(ru[0].text).toBe('читает записку');
    expect(ru[1].text).toBe('в лавке: покупает Яблоко×2, продаёт Палка×1');
  });
});

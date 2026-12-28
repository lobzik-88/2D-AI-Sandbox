import { describe, expect, it } from '@jest/globals';
import { buildChronicle, type ChronicleEvent, type ChronicleMemory, type ChronicleWorld } from './chronicle';

// 2026-12-23 18:33 UTC = 21:33 МСК, 23.12.2026.
const T0 = Date.UTC(2026, 11, 23, 18, 33, 0);
const MIN = 60_000;

function decision(t: number, actor: string, actions: unknown[]): ChronicleEvent {
  return {
    t,
    actor,
    kind: 'decision',
    payload: JSON.stringify({ rawReply: JSON.stringify({ actions }) }),
  };
}

function noteRemoved(t: number, actor: string): ChronicleEvent {
  return { t, actor, kind: 'note_removed', payload: '{}' };
}

function makeWorld(over: Partial<ChronicleWorld> = {}): ChronicleWorld {
  return {
    cityName: 'Тестовоград',
    players: [
      { id: 'p:1', human: false },
      { id: 'p:2', human: true },
    ],
    agents: [{ id: 'agent:1', playerId: 'p:1' }],
    constructions: [
      { id: 'town_hall', name: 'Ратуша', progressMs: 600_000, durationMs: 1_200_000, status: 'completed' },
    ],
    voting: {
      ballot: {
        id: 'b1',
        question: 'Как назвать город?',
        status: 'open',
        options: [
          { id: 'o1', label: 'Тестовоград' },
          { id: 'o2', label: 'Примеровск' },
        ],
      },
    },
    unlockedMechanics: ['boards'],
    council: { gold: 42 },
    ...over,
  };
}

function baseInput() {
  const events: ChronicleEvent[] = [
    decision(T0, 'p:1', [
      { type: 'record_thought', text: 'Первая мысль' },
      { type: 'gather_node' },
      { type: 'gather_node' },
      { type: 'move', x: 1, y: 2 },
      { type: 'shop' },
    ]),
    decision(T0 + 1_000, 'p:2', [{ type: 'move', x: 2, y: 3 }]),
    {
      t: T0 + 2_000,
      actor: 'p:1',
      kind: 'input',
      payload: JSON.stringify({ name: 'postNote', args: { text: 'Записка' }, ok: true }),
    },
    {
      t: T0 + 3_000,
      actor: 'p:1',
      kind: 'input',
      payload: JSON.stringify({ name: 'postNote', args: { text: 'Не прошло' }, ok: false }),
    },
    {
      t: T0 + 4_000,
      actor: 'p:1',
      kind: 'input',
      payload: JSON.stringify({ name: 'buildDeposit', args: { siteId: 'town_hall', amount: 5 }, ok: true }),
    },
    {
      t: T0 + 5_000,
      actor: 'p:2',
      kind: 'input',
      payload: JSON.stringify({ name: 'vote', args: { ballotId: 'b1', optionId: 'o2' }, ok: true }),
    },
    {
      t: T0 + 6_000,
      actor: 'p:1',
      kind: 'build_deposit',
      payload: JSON.stringify({
        siteId: 'town_hall',
        accepted: { sticks: 2, stones: 1, gold: 5 },
        returned: { sticks: 1 },
      }),
    },
    noteRemoved(T0 + 7_000, 'p:2'),
    { t: T0 + 8_000, actor: 'p:1', kind: 'note_posted', payload: '{}' },
    { t: T0 + 9_000, actor: 'p:1', kind: 'note_read', payload: '{}' },
    {
      t: T0 + 10_000,
      actor: 'p:1',
      kind: 'trade_invited',
      payload: JSON.stringify({ inviteId: 'i1', toId: 'p:2', kind: 'gift' }),
    },
    {
      t: T0 + 11_000,
      actor: 'p:2',
      kind: 'trade_invite_accepted',
      payload: JSON.stringify({ inviteId: 'i1' }),
    },
    {
      t: T0 + 14_000,
      actor: 'system',
      kind: 'mechanic_unlock',
      payload: JSON.stringify({ unlockedMechanics: ['windmill', 'boards'] }),
    },
    {
      t: T0 + 15_000,
      actor: 'system',
      kind: 'vote_started',
      payload: JSON.stringify({
        ballotId: 'b1',
        question: 'Как назвать город?',
        options: [{ id: 'x', label: 'игнорируется' }],
      }),
    },
    { t: T0 + 16_000, actor: 'treasury', kind: 'treasury_social_work', payload: JSON.stringify({ amount: 30 }) },
    {
      t: T0 + 17_000,
      actor: 'p:2',
      kind: 'fishing_spot_cooldown',
      payload: JSON.stringify({ spotId: 'spot:1' }),
    },
    { t: T0 + 18_000, actor: 'system', kind: 'town_hall_news', payload: JSON.stringify({ text: '' }) },
    decision(T0 + 19_000, 'p:1', [{ type: 'record_thought', text: 'После ратуши' }]),
    {
      t: T0 + 25_000,
      actor: 'system',
      kind: 'social_work_completed',
      payload: JSON.stringify({ kind: 'mill' }),
    },
  ];
  const memories: ChronicleMemory[] = [
    {
      _id: 'm1',
      _creationTime: T0 + 500,
      description: 'старая сводка',
      data: { type: 'conversation', conversationId: 'c1' },
    },
    {
      _id: 'm2',
      _creationTime: T0 + 9_500,
      description: 'Conversation with Боб at 12/23/2026, 9:33:00 PM: Обсудили стройку',
      data: { type: 'conversation', conversationId: 'c1' },
    },
    {
      _id: 'm3',
      _creationTime: T0 + 9_600,
      description: 'наблюдение',
      data: { type: 'observation', conversationId: 'c2' },
    },
    {
      _id: 'm4',
      _creationTime: T0 + 9_700,
      description: 'Вторая беседа',
      data: { type: 'conversation', conversationId: 'c2' },
    },
  ];
  return {
    events,
    memories,
    players: { 'p:1': 'Алиса', 'p:2': 'Боб' } as Record<string, string>,
    world: makeWorld(),
    playerDescriptions: [
      { playerId: 'p:1', name: 'Алиса', description: 'пекарь' },
      { playerId: 'p:2', name: 'Боб', description: 'рыбак' },
    ],
    agentDescriptions: [{ agentId: 'agent:1', identity: 'Алиса — пекарь', plan: 'печь хлеб' }],
    sim: 1,
    now: 1_700_000_000_000,
  };
}

describe('buildChronicle', () => {
  it('собирает главы по границам строек, фильтрует шум и форматирует события', () => {
    const result = buildChronicle(baseInput());

    expect(result.chapters.map((c) => c.name)).toEqual(['chapter-01.md', 'chapter-02.md', 'chapter-03.md']);
    expect(result.state.simulation).toBe(1);
    expect(result.state.generatedAt).toBe(1_700_000_000_000);
    expect(result.state.period).toEqual({ start: T0, end: T0 + 25_000 });
    expect(result.state.sources).toEqual({ events: 19, memories: 4, conversations: 2 });
    expect(result.state.chapters).toEqual([
      { number: 1, title: 'Старт', status: 'завершена', start: T0, end: T0 + 18_000, file: 'chapter-01.md', items: 14 },
      {
        number: 2,
        title: 'Ратуша построена',
        status: 'завершена',
        start: T0 + 18_000,
        end: T0 + 25_000,
        file: 'chapter-02.md',
        items: 2,
      },
      {
        number: 3,
        title: 'Мельница восстановлена',
        status: 'в работе',
        start: T0 + 25_000,
        end: null,
        file: 'chapter-03.md',
        items: 1,
      },
    ]);

    const ch1 = result.chapters[0].markdown;
    expect(ch1).toContain('# Симуляция 1 · Глава 1. Старт');
    expect(ch1).toContain('**Статус:** завершена  ');
    expect(ch1).toContain('**Элементов хроники в главе:** 14 (срез на 23.12.2026 21:33 МСК)');
    expect(ch1).toContain('## Состав города');
    expect(ch1).toContain('- **Алиса** — пекарь Цель: печь хлеб');
    expect(ch1).toContain('- **Боб** (человек) — рыбак');
    expect(ch1).toContain('## Мир на момент среза');
    expect(ch1).toContain('- Город: **Тестовоград**');
    expect(ch1).toContain('- Ратуша: построена (50%)');
    expect(ch1).toContain('- Открытые механики: boards');
    expect(ch1).toContain('- Голосование: «Как назвать город?» — статус open, варианты: Тестовоград, Примеровск');
    expect(ch1).toContain('- Игроков: 2 (NPC: 1, человек: 1)');
    expect(ch1).toContain('- Казна: 42 зол.');
    expect(ch1).toContain(
      '**В главе:** мыслей: 1; разговоров (сводок): 2; записок: 1; вкладов в стройку: 1; сделок/подарков: 2.',
    );
    expect(ch1).toContain('### 23.12.2026');
    expect(ch1).toContain('- `21:33` 💭 **Алиса:** «Первая мысль»');
    expect(ch1).toContain('- `21:33` 🛠 Алиса: добывает ресурс×2; торгует в лавке');
    expect(ch1).toContain('- `21:33` 📝 **Алиса** (доска): «Записка»');
    expect(ch1).not.toContain('Не прошло');
    expect(ch1).toContain('- `21:33` 🗳 **Боб** голосует «Примеровск» (Как назвать город?)');
    expect(ch1).toContain(
      '- `21:33` 🏗 **Алиса** вносит в стройку (Ратуша): палок 2, камней 1, золота 5; возвращено: палки 1',
    );
    expect(ch1).toContain('- `21:33` **Боб**: снимает свою записку с доски');
    expect(ch1).toContain('- `21:33` 🤝 **Алиса** предлагает Боб подарок');
    expect(ch1).toContain('- `21:33` 🤝 **Боб** принимает подарок от Алиса');
    expect(ch1).toContain('- `21:33` 🏛 **открыты механики: windmill, boards**');
    expect(ch1).toContain(
      '- `21:33` 🏛 **стартует голосование: Как назвать город? (варианты: Тестовоград, Примеровск)**',
    );
    expect(ch1).toContain('- `21:33` **Город**: казна оплачивает общественную работу (30 зол.)');
    expect(ch1).toContain('- `21:33` 🎣 **Боб**: рыбное место spot:1 уходит на КД');
    expect(ch1).toContain('- `21:33` 💬 Разговор с Боб: Обсудили стройку');
    expect(ch1).toContain('- `21:33` 💬 Вторая беседа');
    expect(ch1).not.toContain('старая сводка');
    expect(ch1).not.toContain('наблюдение');
    expect(ch1).not.toContain('После ратуши');
    expect(ch1).not.toContain('Ратуша возведена');

    const ch2 = result.chapters[1].markdown;
    expect(ch2).toContain('# Симуляция 1 · Глава 2. Ратуша построена');
    expect(ch2).toContain('- `21:33` 🏛 **Ратуша возведена**');
    expect(ch2).toContain('- `21:33` 💭 **Алиса:** «После ратуши»');
    expect(ch2).not.toContain('## Состав города');

    const ch3 = result.chapters[2].markdown;
    expect(ch3).toContain('# Симуляция 1 · Глава 3. Мельница восстановлена');
    expect(ch3).toContain('**Статус:** в работе  ');
    expect(ch3).toContain('продолжается (срез 23.12.2026 21:33 МСК)');
    expect(ch3).toContain('- `21:33` 🏛 **завершена общественная стройка: mill**');
  });

  it('сворачивает повторы одного автора в пределах 2 минут, но не чужие и не поздние', () => {
    const events: ChronicleEvent[] = [
      noteRemoved(T0, 'p:1'),
      noteRemoved(T0 + 120_000, 'p:1'), // ровно 2 минуты — схлопывается
      noteRemoved(T0 + 120_001, 'p:1'), // больше 2 минут — остаётся
      noteRemoved(T0 + 120_002, 'p:2'), // другой автор — остаётся
      decision(T0 + 10, 'p:1', [{ type: 'record_thought', text: 'Повтор' }]),
      decision(T0 + 5_000, 'p:1', [{ type: 'record_thought', text: 'Повтор' }]),
      decision(T0 + 130_000, 'p:1', [{ type: 'record_thought', text: 'Повтор' }]),
    ];
    const result = buildChronicle({
      events,
      players: { 'p:1': 'Алиса', 'p:2': 'Боб' },
      world: {},
    });
    const md = result.chapters[0].markdown;
    expect(md.match(/снимает свою записку с доски/g)?.length).toBe(3);
    expect(md.match(/\*\*Алиса:\*\* «Повтор»/g)?.length).toBe(2);
    expect(result.state.chapters[0].items).toBe(5);
  });

  it('сортирует мысль → действия → диалог при равном времени и отбрасывает неизвестные события', () => {
    const events: ChronicleEvent[] = [
      noteRemoved(T0, 'p:1'),
      decision(T0, 'p:1', [
        { type: 'record_thought', text: 'Думаю' },
        { type: 'fish' },
      ]),
      { t: T0, actor: 'p:1', kind: 'fallback', payload: '{}' },
      { t: T0, actor: 'p:1', kind: 'decision', payload: 'not json' },
      { t: T0, actor: 'p:1', kind: 'decision', payload: JSON.stringify({ rawReply: 'prose' }) },
      { t: T0, actor: 'p:1', kind: 'input', payload: JSON.stringify({ name: 'postNote', args: { text: 'Без ok' } }) },
    ];
    const memories: ChronicleMemory[] = [
      {
        _id: 'm1',
        _creationTime: T0,
        description: 'Сводка',
        data: { type: 'conversation', conversationId: 'c1' },
      },
    ];
    const result = buildChronicle({
      events,
      memories,
      players: { 'p:1': 'Алиса' },
      world: {},
    });
    const md = result.chapters[0].markdown;
    const thoughtIdx = md.indexOf('«Думаю»');
    const actionsIdx = md.indexOf('Алиса: рыбачит');
    const dialogueIdx = md.indexOf('💬 Сводка');
    expect(thoughtIdx).toBeGreaterThan(-1);
    expect(actionsIdx).toBeGreaterThan(thoughtIdx);
    expect(dialogueIdx).toBeGreaterThan(actionsIdx);
    expect(md).not.toContain('fallback');
    expect(md).toContain('«Без ok»');
    expect(result.state.sources).toEqual({ events: 6, memories: 1, conversations: 1 });
  });

  it('поддерживает английские подписи и язык мира', () => {
    const events: ChronicleEvent[] = [
      decision(T0, 'p:1', [{ type: 'record_thought', text: 'Hello' }, { type: 'gather_node' }, { type: 'shop' }]),
      {
        t: T0 + 1_000,
        actor: 'p:1',
        kind: 'input',
        payload: JSON.stringify({ name: 'postNote', args: { text: 'A note' }, ok: true }),
      },
      { t: T0 + 2_000, actor: 'system', kind: 'town_hall_news', payload: '{}' },
    ];
    const result = buildChronicle({
      events,
      players: { 'p:1': 'Alice' },
      world: { cityName: 'Testville', players: [{ id: 'p:1' }] },
      lang: 'en',
      sim: 2,
      now: 123,
    });
    expect(result.chapters).toHaveLength(2);
    const ch1 = result.chapters[0].markdown;
    expect(ch1).toContain('# Simulation 2 · Chapter 1. Start');
    expect(ch1).toContain('**Status:** completed  ');
    expect(ch1).toContain('## Town cast');
    expect(ch1).toContain('## World at snapshot');
    expect(ch1).toContain('- Town: **Testville**');
    expect(ch1).toContain('- Town hall: under construction (0%)');
    expect(ch1).toContain('- Unlocked mechanics: none yet');
    expect(ch1).toContain('- Players: 1 (NPC: 0, human: 0)');
    expect(ch1).toContain('- Treasury: 0 gold');
    expect(ch1).toContain('**In the chapter:** thoughts: 1; notes: 1.');
    expect(ch1).toContain('- `21:33` 💭 **Alice:** "Hello"');
    expect(ch1).toContain('- `21:33` 🛠 Alice: gathers a resource; trades at the shop');
    expect(ch1).toContain('- `21:33` 📝 **Alice** (board): "A note"');
    const ch2 = result.chapters[1].markdown;
    expect(ch2).toContain('# Simulation 2 · Chapter 2. Town hall built');
    expect(ch2).toContain('**Status:** in progress  ');
    expect(ch2).toContain('- `21:33` 🏛 **Town hall erected**');
    expect(result.state.note).toContain('deterministic');
    expect(result.state.chapters[1].title).toBe('Town hall built');
    expect(result.state.chapters[1].status).toBe('in progress');
  });

  it('использует русский язык по умолчанию и бросает ошибку без событий', () => {
    const result = buildChronicle({
      events: [noteRemoved(T0, 'p:1')],
      players: { 'p:1': 'Алиса' },
      world: {},
      now: 1,
    });
    expect(result.chapters[0].markdown).toContain('# Симуляция 1 · Глава 1. Старт');
    expect(result.state.note).toContain('Хроника детерминированная');
    expect(() => buildChronicle({ events: [], memories: [], world: {} })).toThrow('Нет событий для хроники');
  });

  it('заменяет id игрока в мысли на имя из playerNames', () => {
    const result = buildChronicle({
      events: [
        decision(T0, 'p:1', [
          { type: 'record_thought', text: 'Кошелёк у этого (p:2) аж распирает.' },
        ]),
      ],
      players: { 'p:1': 'Бойл', 'p:2': 'Гриша' },
      world: {},
      now: 1,
    });
    expect(result.chapters[0].markdown).toContain('Кошелёк у этого (Гриша) аж распирает.');
    expect(result.chapters[0].markdown).not.toContain('p:2');
  });
});

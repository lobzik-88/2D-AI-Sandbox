import {
  applyVote,
  autoAdvanceVoting,
  autoStartCityNameVote,
  closeBallot,
  createBallot,
  createCityNameBallot,
  emptyVoting,
  tallyBallot,
  validateVoteProposal,
  votingInputs,
  winnerOptionId,
  VOTING_DEFAULT_DURATION_MS,
  type VotingState,
  type VoteOption,
} from './voting';
import { type MechanicId } from './mechanics';
import { validateAgentActions, parseAgentActions } from './agentActions';
import { buildSystemPrompt } from './agentPrompt';
import { World } from './world';
import { CITY_NAME_OPTIONS } from '../../data/cityNameOptions';

function openVoting(): VotingState {
  const ballot = createBallot({
    id: 'b1',
    kind: 'city_name',
    question: 'Как назвать город?',
    options: ['Первый', 'Второй', 'Третий'],
    now: 1000,
  });
  return { enabled: true, ballot };
}

describe('voting', () => {
  test('выключенное голосование не принимает голоса', () => {
    const res = applyVote(emptyVoting(), 'p:1', 'b1', 'o1', 1000);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('не проводится');
  });

  test('один игрок — один голос, переголосование заменяет прежний', () => {
    let state = openVoting();
    const r1 = applyVote(state, 'p:1', 'b1', 'o1', 1000);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    state = r1.voting;
    expect(tallyBallot(state.ballot!)).toEqual({ o1: 1, o2: 0, o3: 0 });

    const r2 = applyVote(state, 'p:1', 'b1', 'o2', 2000);
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    state = r2.voting;
    expect(tallyBallot(state.ballot!)).toEqual({ o1: 0, o2: 1, o3: 0 });
    expect(state.ballot!.votes).toHaveLength(1); // не дублируется
    expect(state.ballot!.votes[0]).toMatchObject({ playerId: 'p:1', optionId: 'o2', at: 2000 });

    const same = applyVote(state, 'p:1', 'b1', 'o2', 3000);
    expect(same.ok && same.changed).toBe(false);
  });

  test('отклоняет чужой ballotId, несуществующий вариант и закрытое голосование', () => {
    let state = openVoting();
    const badBallot = applyVote(state, 'p:1', 'other', 'o1', 1000);
    expect(badBallot.ok).toBe(false);
    if (!badBallot.ok) expect(badBallot.error).toContain('изменилось');
    const badOption = applyVote(state, 'p:1', 'b1', 'o99', 1000);
    expect(badOption.ok).toBe(false);
    if (!badOption.ok) expect(badOption.error).toContain('варианта');

    const closed = closeBallot(state, 4000);
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    state = closed.voting;
    expect(state.ballot?.status).toBe('closed');
    const late = applyVote(state, 'p:1', 'b1', 'o1', 5000);
    expect(late.ok).toBe(false);
    if (!late.ok) expect(late.error).toContain('закрыто');
  });

  test('победитель — большинство; при ничьей автоматический второй тур', () => {
    let state = openVoting();
    for (const [who, opt] of [['p:1', 'o2'], ['p:2', 'o2'], ['p:3', 'o1']] as const) {
      const r = applyVote(state, who, 'b1', opt, 1000);
      expect(r.ok).toBe(true);
      if (r.ok) state = r.voting;
    }
    expect(winnerOptionId(state.ballot!)).toBe('o2');
    const res = closeBallot(state, 5000);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.winner).toEqual({ id: 'o2', label: 'Второй', votes: 2 });
      expect(res.voting.ballot?.winnerOptionId).toBe('o2');
      expect(res.voting.ballot?.closedAt).toBe(5000);
    }

    // Ничья 1:1 между o1 и o2 → явного лидера нет, автоматический второй тур.
    let tie = openVoting();
    for (const [who, opt] of [['p:1', 'o2'], ['p:2', 'o1']] as const) {
      const r = applyVote(tie, who, 'b1', opt, 1000);
      if (r.ok) tie = r.voting;
    }
    const closedTie = closeBallot(tie, 5000);
    expect(closedTie.ok).toBe(true);
    if (closedTie.ok) {
      expect(closedTie.runoff).toBe(true);
      expect(closedTie.winner).toBeUndefined();
      expect(closedTie.voting.previous?.status).toBe('closed');
      expect(closedTie.voting.ballot?.round).toBe(2);
      expect(closedTie.voting.ballot?.status).toBe('open');
      expect(closedTie.voting.ballot?.options.map((o) => o.label)).toEqual(['Первый', 'Второй']);
      // Второй тур: снова ничья 1:1 → побеждает первый по порядку финалист.
      let r2 = closedTie.voting;
      const ballotId = r2.ballot!.id;
      for (const [who, opt] of [['p:1', 'o2'], ['p:2', 'o1']] as const) {
        const r = applyVote(r2, who, ballotId, opt, 5500);
        if (r.ok) r2 = r.voting;
      }
      const final = closeBallot(r2, 6000);
      expect(final.ok && final.runoff).toBeFalsy();
      expect(final.ok && final.winner?.label).toBe('Первый');
    }
  });

  test('явный лидер — строго больше половины всех жителей (4 из 6)', () => {
    let state = openVoting();
    for (const who of ['p:1', 'p:2', 'p:3', 'p:4']) {
      const r = applyVote(state, who, 'b1', 'o2', 1000);
      if (r.ok) state = r.voting;
    }
    const res = closeBallot(state, 5000, 6);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.runoff).toBeFalsy();
      expect(res.winner).toEqual({ id: 'o2', label: 'Второй', votes: 4 });
    }
  });

  test('нет большинства — второй тур: лидер + все, кто делит второе место', () => {
    // 5 избирателей, голоса: o1=2, o2=1 (один воздержался) → 2 из 5 — не большинство.
    let state = openVoting();
    for (const [who, opt] of [['p:1', 'o1'], ['p:2', 'o1'], ['p:3', 'o2']] as const) {
      const r = applyVote(state, who, 'b1', opt, 1000);
      if (r.ok) state = r.voting;
    }
    const res = closeBallot(state, 5000, 5);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.runoff).toBe(true);
      expect(res.voting.ballot?.round).toBe(2);
      expect(res.voting.ballot?.options.map((o) => o.label)).toEqual(['Первый', 'Второй']);
      expect(res.voting.previous?.winnerOptionId).toBeUndefined();
      expect(tallyBallot(res.voting.previous!)).toEqual({ o1: 2, o2: 1, o3: 0 });
    }
  });

  test('если голосовал только один кандидат — он побеждает даже без большинства', () => {
    let state = openVoting();
    for (const who of ['p:1', 'p:2']) {
      const r = applyVote(state, who, 'b1', 'o1', 1000);
      if (r.ok) state = r.voting;
    }
    const res = closeBallot(state, 5000, 6);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.runoff).toBeFalsy();
      expect(res.winner?.label).toBe('Первый');
    }
  });

  test('таймер голосования: создаётся endsAt, авто-закрытие по всем проголосовавшим и по таймеру', () => {
    let state = openVoting();
    expect(state.ballot!.endsAt).toBe(1000 + VOTING_DEFAULT_DURATION_MS);
    // Не все проголосовали и таймер не истёк → не меняется.
    const one = applyVote(state, 'p:1', 'b1', 'o2', 1000);
    expect(one.ok).toBe(true);
    if (!one.ok) return;
    state = one.voting;
    expect(autoAdvanceVoting(state, 2000, ['p:1', 'p:2']).changed).toBe(false);

    // Все проголосовали (2 из 2) → авто-закрытие и победитель.
    const two = applyVote(state, 'p:2', 'b1', 'o2', 1500);
    expect(two.ok).toBe(true);
    if (!two.ok) return;
    state = two.voting;
    const all = autoAdvanceVoting(state, 2000, ['p:1', 'p:2']);
    expect(all.changed).toBe(true);
    expect(all.reason).toBe('all_voted');
    expect(all.winner?.label).toBe('Второй');
    expect(all.voting.ballot?.status).toBe('closed');

    // Таймер истёк без всех голосов → закрывает (один голосовавший кандидат побеждает).
    let partial = openVoting();
    const p1 = applyVote(partial, 'p:1', 'b1', 'o3', 1000);
    if (p1.ok) partial = p1.voting;
    const expired = autoAdvanceVoting(partial, 1000 + VOTING_DEFAULT_DURATION_MS + 1, ['p:1', 'p:2']);
    expect(expired.changed).toBe(true);
    expect(expired.reason).toBe('timer');
    expect(expired.winner?.label).toBe('Третий');
    expect(expired.voting.ballot?.status).toBe('closed');

    // Таймер истёк при ничьей → автоматический второй тур с новым таймером.
    let tie = openVoting();
    const t1 = applyVote(tie, 'p:1', 'b1', 'o1', 1000);
    if (t1.ok) tie = t1.voting;
    const t2 = applyVote(tie, 'p:2', 'b1', 'o2', 1000);
    if (t2.ok) tie = t2.voting;
    const runoff = autoAdvanceVoting(tie, 1000 + VOTING_DEFAULT_DURATION_MS + 1, ['p:1', 'p:2', 'p:3']);
    expect(runoff.changed).toBe(true);
    expect(runoff.reason).toBe('timer');
    expect(runoff.runoff).toBe(true);
    expect(runoff.voting.ballot?.round).toBe(2);
    expect(runoff.voting.ballot?.status).toBe('open');
    expect(runoff.voting.ballot?.endsAt).toBeGreaterThan(1000 + VOTING_DEFAULT_DURATION_MS + 1);
  });

  test('финальный список названий — 8 уникальных вариантов владельца', () => {
    expect(CITY_NAME_OPTIONS).toHaveLength(8);
    expect(new Set(CITY_NAME_OPTIONS).size).toBe(8);
    for (const option of CITY_NAME_OPTIONS) {
      expect(typeof option).toBe('string');
      expect(option.trim().length).toBeGreaterThan(0);
    }
  });

  test('без голосов закрытие не назначает победителя', () => {
    const res = closeBallot(openVoting(), 5000);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.winner).toBeUndefined();
      expect(res.voting.ballot?.status).toBe('closed');
      expect(res.voting.ballot?.winnerOptionId).toBeUndefined();
    }
  });

  test('input vote записывает голос и ставит activity 🗳', () => {
    const player: any = { id: 'p:1', inventory: [], activity: undefined };
    const game: any = {
      world: {
        players: new Map([['p:1', player]]),
        voting: openVoting(),
      },
    };
    votingInputs.vote.handler(game, 5000, { playerId: 'p:1', ballotId: 'b1', optionId: 'o3' });
    expect(tallyBallot(game.world.voting.ballot)).toEqual({ o1: 0, o2: 0, o3: 1 });
    expect(player.activity).toMatchObject({ emoji: '🗳', description: 'Голос: Третий', until: 13000 });
  });

  test('запуск голосования человеком: валидация вопроса/вариантов/таймера и input startVote', () => {
    expect(validateVoteProposal('  ', ['А', 'Б']).ok).toBe(false);
    expect(validateVoteProposal('Вопрос?', ['А']).ok).toBe(false);
    expect(validateVoteProposal('Вопрос?', ['А', 'а']).ok).toBe(false);
    expect(validateVoteProposal('Вопрос?', ['1', '2', '3', '4', '5', '6', '7', '8', '9']).ok).toBe(false);
    expect(validateVoteProposal('Вопрос?', ['А', 'Б'], 1000).ok).toBe(false);
    const ok = validateVoteProposal('  Что построить?  ', [' А ', '', ' Б ', 'В'], 2 * 60 * 60 * 1000);
    expect(ok).toEqual({
      ok: true,
      question: 'Что построить?',
      options: ['А', 'Б', 'В'],
      durationMs: 2 * 60 * 60 * 1000,
    });

    const player: any = { id: 'p:2082', inventory: [], activity: undefined };
    const game: any = {
      world: { players: new Map([['p:2082', player]]), voting: { enabled: true, ballot: closeBallot(openVoting(), 2000, 2).ok ? (closeBallot(openVoting(), 2000, 2) as any).voting.ballot : undefined } },
    };
    votingInputs.startVote.handler(game, 9000, {
      playerId: 'p:2082',
      question: 'Что построить из казны?',
      options: ['Сталелитейка', 'Библиотека'],
      durationMs: 6 * 60 * 60 * 1000,
    });
    const b = game.world.voting.ballot;
    expect(game.world.voting.enabled).toBe(true);
    expect(b).toMatchObject({
      id: 'ballot_9000',
      kind: 'project',
      question: 'Что построить из казны?',
      status: 'open',
      endsAt: 9000 + 6 * 60 * 60 * 1000,
    });
    expect(b.options.map((o: any) => o.label)).toEqual(['Сталелитейка', 'Библиотека']);
    expect(player.activity).toMatchObject({ emoji: '🗳', description: 'Голосование: Что построить из казны?' });
    // Пока голосование открыто, второе запустить нельзя.
    expect(() =>
      votingInputs.startVote.handler(game, 10000, {
        playerId: 'p:2082',
        question: 'Ещё вопрос?',
        options: ['Да', 'Нет'],
      }),
    ).toThrow('уже идёт голосование');
  });

  test('World по умолчанию выключает голосование и сериализует cityName', () => {
    const w = new World({ nextId: 0, conversations: [], players: [], agents: [] } as any);
    expect(w.voting).toEqual({ enabled: false });
    expect(w.serialize().voting).toEqual({ enabled: false });
    expect(w.serialize().cityName).toBeUndefined();

    const ballot = createBallot({ id: 'b9', kind: 'city_name', question: 'Q', options: ['А', 'Б'], now: 1 });
    const w2 = new World({
      nextId: 0,
      conversations: [],
      players: [],
      agents: [],
      voting: { enabled: true, ballot },
      cityName: 'Б',
    } as any);
    expect(w2.serialize().voting).toEqual({ enabled: true, ballot });
    expect(w2.serialize().cityName).toBe('Б');
  });

  test('агентский экшен vote: парсинг и валидация по снимку', () => {
    const parsed = parseAgentActions('{"actions":[{"type":"vote","ballotId":"b1","optionId":"o2"}]}');
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([{ type: 'vote', ballotId: 'b1', optionId: 'o2' }]);

    const perception: any = {
      self: { knownRecipes: [], inventory: {}, equipment: [], gold: 0 },
      map: { width: 64, height: 48 },
      visible: { items: [], agents: [], plots: [], nodes: [] },
      myTrades: [],
      voting: {
        enabled: true,
        ballot: {
          id: 'b1',
          kind: 'city_name',
          question: 'Как назвать город?',
          options: [{ id: 'o1', label: 'Первый' }, { id: 'o2', label: 'Второй' }],
          counts: [{ optionId: 'o1', votes: 0 }, { optionId: 'o2', votes: 0 }],
          votesTotal: 0,
          status: 'open',
        },
      },
    };
    expect(validateAgentActions([{ type: 'vote', ballotId: 'b1', optionId: 'o2' }] as any, perception).valid).toHaveLength(1);
    expect(validateAgentActions([{ type: 'vote', ballotId: 'b1', optionId: 'o9' }] as any, perception).valid).toHaveLength(0);
    expect(validateAgentActions([{ type: 'vote', ballotId: 'old', optionId: 'o1' }] as any, perception).valid).toHaveLength(0);

    const noVoting: any = { ...perception, voting: undefined };
    const none = validateAgentActions([{ type: 'vote', ballotId: 'b1', optionId: 'o1' }] as any, noVoting);
    expect(none.valid).toHaveLength(0);
    expect(none.rejected[0].reason).toContain('голосования нет');

    const closed: any = { ...perception, voting: { ...perception.voting, ballot: { ...perception.voting.ballot, status: 'closed' } } };
    const late = validateAgentActions([{ type: 'vote', ballotId: 'b1', optionId: 'o1' }] as any, closed);
    expect(late.valid).toHaveLength(0);
    expect(late.rejected[0].reason).toContain('закрыто');
  });

  test('промпт: vote появляется только при включённом открытом голосовании', () => {
    const base: any = { self: { knownRecipes: [] } };
    const off = buildSystemPrompt(base);
    expect(off).not.toContain('"type":"vote"');
    expect(off).not.toContain('voting (есть в снимке');

    const on = buildSystemPrompt({
      ...base,
      voting: {
        enabled: true,
        ballot: {
          id: 'b1',
          kind: 'city_name',
          question: 'Как назвать город?',
          options: [{ id: 'o1', label: 'Первый' }, { id: 'o2', label: 'Второй' }],
          counts: [{ optionId: 'o1', votes: 0 }, { optionId: 'o2', votes: 0 }],
          votesTotal: 0,
          status: 'open',
        },
      },
    });
    expect(on).toContain('"type":"vote"');
    expect(on).toContain('ballotId');
    expect(on).toContain('voting (есть в снимке');
    expect(on).toContain('myVoteOptionId (если поле есть) — вариант, за который ты уже отдал голос: это твой текущий голос, он учтён');
    expect(on).toContain('повторный vote за тот же вариант ничего не меняет');

    const closed = buildSystemPrompt({
      ...base,
      voting: {
        enabled: true,
        ballot: {
          id: 'b1',
          kind: 'city_name',
          question: 'Как назвать город?',
          options: [{ id: 'o1', label: 'Первый' }],
          counts: [{ optionId: 'o1', votes: 1 }],
          votesTotal: 1,
          status: 'closed',
          winnerOptionId: 'o1',
        },
      },
    });
    expect(closed).not.toContain('"type":"vote"');
  });

  test('createBallot: string options produce no mechanic field', () => {
    const b = createBallot({
      id: 'b1',
      kind: 'project',
      question: 'Test',
      options: ['Один', 'Два', 'Три'],
      now: 1000,
    });
    expect(b.options).toHaveLength(3);
    for (const opt of b.options) {
      expect(opt.mechanic).toBeUndefined();
    }
    expect(b.options[0]).toEqual({ id: 'o1', label: 'Один' });
  });

  test('createBallot: object option with mechanic stores mechanic', () => {
    const opt: { label: string; mechanic: MechanicId } = { label: 'Участки под частные дома', mechanic: 'lands' };
    const b = createBallot({
      id: 'b2',
      kind: 'project',
      question: 'Build what?',
      options: ['Доски объявлений', opt],
      now: 2000,
    });
    expect(b.options).toHaveLength(2);
    expect(b.options[0]).toEqual({ id: 'o1', label: 'Доски объявлений' });
    expect(b.options[1]).toEqual({ id: 'o2', label: 'Участки под частные дома', mechanic: 'lands' });
  });

  test('createBallot: mixed string and object options', () => {
    const b = createBallot({
      id: 'b3',
      kind: 'project',
      question: 'Q',
      options: [
        'Просто вариант',
        { label: 'Участки под частные дома', mechanic: 'lands' },
        'Ещё один',
        { label: 'Восстановить мельницу', mechanic: 'mill' },
      ],
      now: 3000,
    });
    expect(b.options).toHaveLength(4);
    expect(b.options[0].mechanic).toBeUndefined();
    expect(b.options[1]).toEqual({ id: 'o2', label: 'Участки под частные дома', mechanic: 'lands' });
    expect(b.options[2].mechanic).toBeUndefined();
    expect(b.options[3]).toEqual({ id: 'o4', label: 'Восстановить мельницу', mechanic: 'mill' });
  });

  test('runoff preserves mechanic from round-1 ballot', () => {
    // Round 1: 3 options, one with explicit mechanic, no majority → runoff.
    const round1 = createBallot({
      id: 'b1',
      kind: 'project',
      question: 'Что построить?',
      options: [
        'Доски объявлений',
        { label: 'Участки под частные дома', mechanic: 'lands' },
        'Публичный дом',
      ],
      now: 1000,
    });
    let state: VotingState = { enabled: true, ballot: round1 };

    // 3 voters, split 1:1:1 → no majority, runoff.
    for (const [who, optId] of [['p:1', 'o1'], ['p:2', 'o2'], ['p:3', 'o3']] as const) {
      const r = applyVote(state, who, 'b1', optId, 1000);
      expect(r.ok).toBe(true);
      if (r.ok) state = r.voting;
    }

    // Close → runoff (tie at 1 each).
    const closed = closeBallot(state, 5000, 3);
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    expect(closed.runoff).toBe(true);

    // Round 2 ballot should preserve the mechanic on the lands option.
    const round2 = closed.voting.ballot!;
    expect(round2.round).toBe(2);
    expect(round2.options).toHaveLength(3);
    const landsOpt = round2.options.find((o) => o.label.includes('частные'));
    expect(landsOpt).toBeDefined();
    expect(landsOpt!.mechanic).toBe('lands');

    // Other finalists should have no mechanic.
    const boardsOpt = round2.options.find((o) => o.label.includes('Доски'));
    expect(boardsOpt!.mechanic).toBeUndefined();
  });
});

describe('autoStartCityNameVote', () => {
  const NOW = 1_000_000;

  test('стартует после постройки ратуши: 8 названий, включено, таймер 1,5 ч', () => {
    expect(VOTING_DEFAULT_DURATION_MS).toBe(90 * 60 * 1000);
    const res = autoStartCityNameVote({
      voting: emptyVoting(),
      townHallCompleted: true,
      now: NOW,
    });
    expect(res).not.toBeNull();
    const ballot = res!.ballot;
    expect(ballot.kind).toBe('city_name');
    expect(ballot.status).toBe('open');
    expect(ballot.round).toBe(1);
    expect(ballot.question).toBe('Как назвать город?');
    expect(ballot.options.map((o) => o.label)).toEqual([...CITY_NAME_OPTIONS]);
    expect(ballot.options.map((o) => o.id)).toEqual(['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7', 'o8']);
    expect(ballot.endsAt).toBe(NOW + VOTING_DEFAULT_DURATION_MS);
    expect(res!.voting.enabled).toBe(true);
    expect(res!.voting.ballot).toBe(ballot);
  });

  test('не стартует, пока ратуша не построена', () => {
    expect(
      autoStartCityNameVote({ voting: emptyVoting(), townHallCompleted: false, now: NOW }),
    ).toBeNull();
  });

  test('не стартует, если название города уже выбрано', () => {
    expect(
      autoStartCityNameVote({
        voting: emptyVoting(),
        townHallCompleted: true,
        cityName: 'Тестовоград',
        now: NOW,
      }),
    ).toBeNull();
  });

  test('не стартует поверх открытого голосования (любого)', () => {
    const open = createBallot({
      id: 'p1',
      kind: 'project',
      question: 'Q',
      options: ['А', 'Б'],
      now: NOW,
    });
    expect(
      autoStartCityNameVote({
        voting: { enabled: true, ballot: open },
        townHallCompleted: true,
        now: NOW,
      }),
    ).toBeNull();
  });

  test('не стартует повторно: голосование за название уже было (закрытый 1-й тур или 2-й тур)', () => {
    const closedCity = createCityNameBallot({ now: NOW });
    closedCity.status = 'closed';
    closedCity.closedAt = NOW + 1;
    expect(
      autoStartCityNameVote({
        voting: { enabled: true, ballot: closedCity },
        townHallCompleted: true,
        now: NOW + 100,
      }),
    ).toBeNull();

    const runoff: VotingState = {
      enabled: true,
      previous: closedCity,
      ballot: createBallot({
        id: 'x_r2',
        kind: 'city_name',
        question: 'Q',
        options: ['А', 'Б'],
        now: NOW + 2,
        round: 2,
      }),
    };
    expect(
      autoStartCityNameVote({ voting: runoff, townHallCompleted: true, now: NOW + 100 }),
    ).toBeNull();
  });

  test('идемпотентность: после старта повторный вызов на следующем тике ничего не делает', () => {
    const first = autoStartCityNameVote({
      voting: emptyVoting(),
      townHallCompleted: true,
      now: NOW,
    })!;
    expect(
      autoStartCityNameVote({ voting: first.voting, townHallCompleted: true, now: NOW + 1 }),
    ).toBeNull();
  });

  test('после открытого project-голосования (без названия) ждёт его закрытия и запускает своё', () => {
    const project = createBallot({
      id: 'pr1',
      kind: 'project',
      question: 'Что строить?',
      options: [
        { label: 'Доски объявлений', mechanic: 'boards' },
        { label: 'Восстановить мельницу', mechanic: 'mill' },
      ],
      now: NOW,
    });
    expect(
      autoStartCityNameVote({
        voting: { enabled: true, ballot: project },
        townHallCompleted: true,
        now: NOW + 5,
      }),
    ).toBeNull();
    const closed: VotingState = {
      enabled: true,
      ballot: { ...project, status: 'closed', closedAt: NOW + 10, winnerOptionId: 'o1' },
    };
    const started = autoStartCityNameVote({
      voting: closed,
      townHallCompleted: true,
      now: NOW + 11,
    });
    expect(started).not.toBeNull();
    expect(started!.ballot.kind).toBe('city_name');
    expect(started!.voting.previous).toBeUndefined();
  });
});


describe('all_voted: голос вышедшего учитывается, выход не закрывает голосование', () => {
  test('голоса ушедших остаются в tally и могут быть решающими', () => {
    let state = openVoting();
    // p:3 проголосовал и вышел; в мире остались p:1 и p:2
    const r = applyVote(state, 'p:3', 'b1', 'o2', 1000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    state = r.voting;
    // Текущие игроки еще не голосовали — выход p:3 не закрывает голосование
    expect(autoAdvanceVoting(state, 2000, ['p:1', 'p:2']).changed).toBe(false);
    // Таймер истёк: голос ушедшего p:3 (o2) решает исход
    const res = autoAdvanceVoting(state, 1000 + VOTING_DEFAULT_DURATION_MS + 1, ['p:1', 'p:2']);
    expect(res.changed).toBe(true);
    expect(res.reason).toBe('timer');
    expect(res.winner?.label).toBe('Второй');
  });

  test('покинувшие избиратели с голосами не считаются «все проголосовали», пока текущие молчат', () => {
    let state = openVoting();
    for (const who of ['p:3', 'p:4']) {
      const r = applyVote(state, who, 'b1', 'o1', 1000);
      if (r.ok) state = r.voting;
    }
    // В мире остались p:1 и p:2, оба еще не голосовали; votes.length=2 = players.size
    expect(autoAdvanceVoting(state, 2000, ['p:1', 'p:2']).changed).toBe(false);
  });

  test('все текущие проголосовали — закрытие all_voted, даже если были голоса ушедших', () => {
    let state = openVoting();
    for (const who of ['p:1', 'p:2', 'p:3']) {
      const r = applyVote(state, who, 'b1', 'o1', 1000);
      if (r.ok) state = r.voting;
    }
    // p:3 вышел; p:1 и p:2 (текущие) проголосовали
    const res = autoAdvanceVoting(state, 2000, ['p:1', 'p:2']);
    expect(res.changed).toBe(true);
    expect(res.reason).toBe('all_voted');
    expect(res.winner?.label).toBe('Первый');
  });
});

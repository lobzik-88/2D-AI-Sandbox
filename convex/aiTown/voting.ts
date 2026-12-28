import { Infer, v } from 'convex/values';
import { inputHandler } from './inputHandler';
import { parseGameId, playerId } from './ids';
import type { Game } from './game';
import { mechanicIdValidator, type MechanicId } from './mechanics';
import { CITY_NAME_OPTIONS } from '../../data/cityNameOptions';
import { st } from '../i18n/server';

/**
 * Городские голосования жителей (NPC и человек).
 *
 * Правила простые:
 *  - один игрок — один голос; до закрытия голос можно поменять (переголосовать);
 *  - голосовать можно только при включённом флаге `voting.enabled` и открытом бюллетене;
 *  - победитель — вариант с наибольшим числом голосов; при равенстве побеждает
 *    вариант, который раньше стоит в списке (детерминированно, без жребия);
 *  - голосование закрывается вручную (админ-командой), после закрытия голоса не принимаются;
 *  - для `city_name` победитель становится `world.cityName`.
 *
 * Пока в живом мире `voting.enabled = false` — механика готова, но не запущена.
 */
export const voteOptionValidator = v.object({
  id: v.string(),
  label: v.string(),
  mechanic: v.optional(mechanicIdValidator),
});

export const ballotVoteValidator = v.object({
  playerId: v.string(),
  optionId: v.string(),
  at: v.number(),
});

export const ballotValidator = v.object({
  id: v.string(),
  kind: v.union(v.literal('city_name'), v.literal('project')),
  question: v.string(),
  options: v.array(voteOptionValidator),
  votes: v.array(ballotVoteValidator),
  status: v.union(v.literal('open'), v.literal('closed')),
  /** Тур: 1 — первый, 2 — второй (автоматический при отсутствии явного лидера). */
  round: v.optional(v.number()),
  /** Дедлайн голосования (мс epoch). Нет у старых бюллетеней — тогда работает только отсечка по явке. */
  endsAt: v.optional(v.number()),
  createdAt: v.number(),
  closedAt: v.optional(v.number()),
  winnerOptionId: v.optional(v.string()),
});

export const votingStateValidator = v.object({
  enabled: v.boolean(),
  ballot: v.optional(ballotValidator),
  /** Закрытый бюллетень первого тура, если идёт второй. */
  previous: v.optional(ballotValidator),
});

/**
 * Таймер голосования по умолчанию — 1,5 часа (90 минут; решение владельца 24.12.2026:
 * 24 ч — перебор, за сутки NPC выедают весь контент песочницы, а голосование — лишь
 * страховка от непроголосовавших). Переопределяется `durationMs` при старте.
 */
export const VOTING_DEFAULT_DURATION_MS = 90 * 60 * 1000;
export const VOTE_MIN_OPTIONS = 2;
export const VOTE_MAX_OPTIONS = 8;
export const VOTE_QUESTION_MAX = 200;
export const VOTE_OPTION_MAX = 80;
export const VOTE_MIN_DURATION_MS = 60_000;
export const VOTE_MAX_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

export type VoteProposal =
  | { ok: true; question: string; options: string[]; durationMs: number }
  | { ok: false; error: string };

/** Проверка вопроса/вариантов/таймера для голосования, запускаемого человеком из ратуши. */
export function validateVoteProposal(
  questionRaw: string,
  optionsRaw: readonly string[],
  durationMsRaw?: number,
): VoteProposal {
  const question = questionRaw.trim();
  if (!question) return { ok: false, error: st('Напиши вопрос голосования') };
  if (question.length > VOTE_QUESTION_MAX) {
    return { ok: false, error: st('Вопрос слишком длинный — не больше {max} символов', { max: VOTE_QUESTION_MAX }) };
  }
  const options = optionsRaw.map((s) => s.trim()).filter((s) => s.length > 0);
  if (options.length < VOTE_MIN_OPTIONS) {
    return { ok: false, error: st('Нужно хотя бы {n} варианта', { n: VOTE_MIN_OPTIONS }) };
  }
  if (options.length > VOTE_MAX_OPTIONS) {
    return { ok: false, error: st('Слишком много вариантов — не больше {max}', { max: VOTE_MAX_OPTIONS }) };
  }
  for (const o of options) {
    if (o.length > VOTE_OPTION_MAX) {
      return { ok: false, error: st('Вариант слишком длинный — не больше {max} символов', { max: VOTE_OPTION_MAX }) };
    }
  }
  const seen = new Set<string>();
  for (const o of options) {
    const key = o.toLowerCase();
    if (seen.has(key)) return { ok: false, error: st('Варианты повторяются: «{opt}»', { opt: o }) };
    seen.add(key);
  }
  const durationMs = durationMsRaw ?? VOTING_DEFAULT_DURATION_MS;
  if (!Number.isFinite(durationMs) || durationMs < VOTE_MIN_DURATION_MS || durationMs > VOTE_MAX_DURATION_MS) {
    return { ok: false, error: st('Таймер — от 1 минуты до 7 суток') };
  }
  return { ok: true, question, options, durationMs };
}

export type VoteOption = Infer<typeof voteOptionValidator>;
export type BallotVote = Infer<typeof ballotVoteValidator>;
export type Ballot = Infer<typeof ballotValidator>;
export type VotingState = Infer<typeof votingStateValidator>;

export function emptyVoting(): VotingState {
  return { enabled: false };
}

export const CITY_NAME_VOTE_QUESTION = 'Как назвать город?';

/** Бюллетень выбора названия города из финального списка владельца (`data/cityNameOptions.ts`). */
export function createCityNameBallot(args: {
  now: number;
  id?: string;
  question?: string;
  durationMs?: number;
}): Ballot {
  const defaultQuestion = st(CITY_NAME_VOTE_QUESTION);
  const question = (args.question ?? defaultQuestion).trim() || defaultQuestion;
  return createBallot({
    id: args.id ?? `ballot_${args.now}`,
    kind: 'city_name',
    question,
    options: [...CITY_NAME_OPTIONS],
    now: args.now,
    durationMs: args.durationMs,
  });
}

/**
 * Автоматический старт голосования за название города после постройки ратуши.
 *
 * Стартуем, только если:
 *  - ратуша построена (`townHallCompleted`);
 *  - название города ещё не выбрано (`cityName` не задан);
 *  - сейчас нет открытого голосования (любого);
 *  - голосование за название ещё не проводилось: ни текущий, ни прошлый
 *    (`previous`, закрытый 1-й тур) бюллетень не имеет `kind: 'city_name'`.
 *
 * Возвращает новое состояние голосования (включённое, с новым бюллетенем) и
 * сам бюллетень; `null` — стартовать не нужно. Чистая функция, вызывается из
 * `Game.tick` на каждом тике (идемпотентно: после старта бюллетень уже есть).
 */
export function autoStartCityNameVote(args: {
  voting: VotingState;
  townHallCompleted: boolean;
  cityName?: string;
  now: number;
}): { voting: VotingState; ballot: Ballot } | null {
  if (!args.townHallCompleted) return null;
  if ((args.cityName ?? '').trim()) return null;
  const voting = args.voting;
  if (voting.ballot?.status === 'open') return null;
  if (voting.ballot?.kind === 'city_name' || voting.previous?.kind === 'city_name') return null;
  const ballot = createCityNameBallot({ now: args.now });
  return { voting: { enabled: true, ballot }, ballot };
}

/** Создать открытый бюллетень; id вариантов — o1..oN в порядке списка. */
export function createBallot(args: {
  id: string;
  kind: 'city_name' | 'project';
  question: string;
  options: Array<string | { label: string; mechanic?: MechanicId }>;
  now: number;
  round?: number;
  durationMs?: number;
}): Ballot {
  const duration = args.durationMs ?? VOTING_DEFAULT_DURATION_MS;
  return {
    id: args.id,
    kind: args.kind,
    question: args.question,
    options: args.options.map((opt, i) => {
      const label = typeof opt === 'string' ? opt : opt.label;
      const entry: { id: string; label: string; mechanic?: MechanicId } = { id: `o${i + 1}`, label };
      if (typeof opt !== 'string' && opt.mechanic) {
        entry.mechanic = opt.mechanic;
      }
      return entry;
    }),
    votes: [],
    status: 'open',
    round: args.round ?? 1,
    endsAt: args.now + Math.max(1, duration),
    createdAt: args.now,
  };
}

/** Посчитать голоса по вариантам (включая нулевые). */
export function tallyBallot(ballot: Ballot): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const o of ballot.options) counts[o.id] = 0;
  for (const vote of ballot.votes) {
    if (vote.optionId in counts) counts[vote.optionId] += 1;
  }
  return counts;
}

/** Победитель: больше всех голосов; при равенстве — первый по порядку вариантов. */
export function winnerOptionId(ballot: Ballot): string | undefined {
  const counts = tallyBallot(ballot);
  let best: string | undefined;
  let bestCount = 0;
  for (const o of ballot.options) {
    const n = counts[o.id] ?? 0;
    if (n > bestCount) {
      best = o.id;
      bestCount = n;
    }
  }
  return best;
}

export type ApplyVoteResult =
  | { ok: true; voting: VotingState; optionLabel: string; changed: boolean }
  | { ok: false; error: string };

/** Отдать/поменять голос. Чистая функция: возвращает новое состояние. */
export function applyVote(
  state: VotingState,
  who: string,
  ballotId: string,
  optionId: string,
  now: number,
): ApplyVoteResult {
  if (!state.enabled) return { ok: false, error: st('Голосование сейчас не проводится') };
  const ballot = state.ballot;
  if (!ballot) return { ok: false, error: st('Сейчас нет голосования') };
  if (ballot.status !== 'open') return { ok: false, error: st('Голосование уже закрыто') };
  if (ballot.id !== ballotId) return { ok: false, error: st('Голосование изменилось — посмотри свежий бюллетень') };
  const option = ballot.options.find((o) => o.id === optionId);
  if (!option) return { ok: false, error: st('Нет такого варианта') };
  const existing = ballot.votes.find((v) => v.playerId === who);
  const changed = !existing || existing.optionId !== optionId;
  const votes = existing
    ? ballot.votes.map((v) =>
        v.playerId === who ? { playerId: who, optionId, at: now } : v,
      )
    : [...ballot.votes, { playerId: who, optionId, at: now }];
  return {
    ok: true,
    voting: { ...state, ballot: { ...ballot, votes } },
    optionLabel: option.label,
    changed,
  };
}

export type CloseBallotResult =
  | {
      ok: true;
      voting: VotingState;
      winner?: { id: string; label: string; votes: number };
      /** true — явного лидера нет, автоматически открыт второй тур (voting.ballot). */
      runoff?: boolean;
    }
  | { ok: false; error: string };

/**
 * Закрыть открытое голосование.
 *
 * Явный лидер — строго больше половины всех избирателей (`eligibleVoters`):
 *  - есть явный лидер → он победитель, голосование закрыто;
 *  - нет явного лидера (первый тур) → автоматически создаётся второй тур:
 *    в него проходят кандидаты с максимальным числом голосов; если лидер
 *    единственный, к нему добавляются все, кто делит второе место (чтобы
 *    второй тур был соревнованием, а не подтверждением одного кандидата).
 *    Если голосовал только один кандидат (у остальных 0) — он победитель.
 *  - во втором туре побеждает набравший больше всех; при равенстве — первый
 *    по порядку вариантов (детерминированно, без третьего тура);
 *  - если голосов нет — победителя нет.
 * `eligibleVoters` не передан — считаем по числу проголосовавших (для тестов/чистых функций).
 */
export function closeBallot(
  state: VotingState,
  now: number,
  eligibleVoters?: number,
): CloseBallotResult {
  const ballot = state.ballot;
  if (!ballot) return { ok: false, error: st('Нет голосования') };
  if (ballot.status !== 'open') return { ok: false, error: st('Голосование уже закрыто') };

  const counts = tallyBallot(ballot);
  const maxCount = Math.max(0, ...ballot.options.map((o) => counts[o.id] ?? 0));
  if (maxCount <= 0) {
    const closed: Ballot = { ...ballot, status: 'closed', closedAt: now };
    return { ok: true, voting: { ...state, ballot: closed } };
  }

  const round = ballot.round ?? 1;
  const eligible = eligibleVoters ?? ballot.votes.length;
  const leaders = ballot.options.filter((o) => (counts[o.id] ?? 0) === maxCount);
  const hasMajority = maxCount * 2 > eligible;

  let winner: VoteOption | undefined;
  let finalists: VoteOption[] = [];

  if (hasMajority || round >= 2) {
    winner = leaders[0];
  } else if (leaders.length > 1) {
    // Ничья на вершине — во второй тур идут все лидеры.
    finalists = leaders;
  } else {
    // Единственный лидер без большинства — добавляем всех, кто делит второе место.
    const others = ballot.options.filter((o) => (counts[o.id] ?? 0) < maxCount);
    const secondMax = Math.max(0, ...others.map((o) => counts[o.id] ?? 0));
    if (secondMax <= 0) {
      winner = leaders[0];
    } else {
      finalists = ballot.options.filter((o) => {
        const n = counts[o.id] ?? 0;
        return n === maxCount || n === secondMax;
      });
    }
  }

  if (winner) {
    const closed: Ballot = {
      ...ballot,
      status: 'closed',
      closedAt: now,
      winnerOptionId: winner.id,
    };
    return {
      ok: true,
      voting: { ...state, ballot: closed },
      winner: { id: winner.id, label: winner.label, votes: counts[winner.id] ?? 0 },
    };
  }

  // Автоматический второй тур: старый бюллетень закрыт и сохранён в previous.
  const closedRound: Ballot = { ...ballot, status: 'closed', closedAt: now };
  const runoff = createBallot({
    id: `${ballot.id}_r2`,
    kind: ballot.kind,
    question: ballot.question,
    options: finalists.map((o) => ({ label: o.label, ...(o.mechanic ? { mechanic: o.mechanic } : {}) })),
    now,
    round: 2,
  });
  return {
    ok: true,
    runoff: true,
    voting: { ...state, previous: closedRound, ballot: runoff },
  };
}

export type AutoVoteAdvance = {
  changed: boolean;
  voting: VotingState;
  reason?: 'all_voted' | 'timer';
  winner?: { id: string; label: string; votes: number };
  runoff?: boolean;
};

/**
 * Автоматическое закрытие голосования на тике мира:
 *  - проголосовали все ТЕКУЩИЕ игроки (`eligibleVoterIds`) — закрываем/запускаем 2-й тур;
 *  - истёк таймер `endsAt` — закрываем/запускаем 2-й тур.
 * Голоса вышедших игроков остаются в `ballot.votes` и учитываются при подсчёте (могут быть
 * решающими), но сам выход игрока никогда не закрывает голосование: «все проголосовали» =
 * у каждого текущего игрока есть голос в бюллетене.
 * Если голосование ещё открыто и условия не выполнены — возвращает changed:false.
 * Старые бюллетени без endsAt закрываются только по явке.
 */
export function autoAdvanceVoting(
  state: VotingState,
  now: number,
  eligibleVoterIds: readonly string[],
): AutoVoteAdvance {
  const ballot = state.ballot;
  if (!state.enabled || !ballot || ballot.status !== 'open') {
    return { changed: false, voting: state };
  }
  const votedIds = new Set(ballot.votes.map((v) => v.playerId));
  const allVoted =
    eligibleVoterIds.length > 0 && eligibleVoterIds.every((id) => votedIds.has(id));
  const timerExpired = typeof ballot.endsAt === 'number' && now >= ballot.endsAt;
  if (!allVoted && !timerExpired) return { changed: false, voting: state };
  const reason: 'all_voted' | 'timer' = allVoted ? 'all_voted' : 'timer';
  const res = closeBallot(state, now, eligibleVoterIds.length);
  if (!res.ok) return { changed: false, voting: state };
  return {
    changed: true,
    voting: res.voting,
    reason,
    ...(res.winner ? { winner: res.winner } : {}),
    ...(res.runoff ? { runoff: true } : {}),
  };
}

/**
 * Input `vote`: отдать голос. NPC приходит к ратуше сам (auto-approach),
 * человек голосует из панели «О городе», открытой у ратуши.
 */
export const votingInputs = {
  vote: inputHandler({
    args: {
      playerId,
      ballotId: v.string(),
      optionId: v.string(),
    },
    handler: (game: Game, now: number, args: { playerId: string; ballotId: string; optionId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) throw new Error(st('Игрок {id} не найден', { id: args.playerId }));
      const res = applyVote(game.world.voting, pId, args.ballotId, args.optionId, now);
      if (!res.ok) throw new Error(res.error);
      game.world.voting = res.voting;
      player.activity = {
        description: st('Голос: {label}', { label: res.optionLabel }),
        emoji: '🗳',
        until: now + 8_000,
      };
      return null;
    },
  }),
  /** Input `startVote`: человек в ратуше объявляет новое голосование (kind='project'). */
  startVote: inputHandler({
    args: {
      playerId,
      question: v.string(),
      options: v.array(v.string()),
      durationMs: v.optional(v.number()),
    },
    handler: (
      game: Game,
      now: number,
      args: { playerId: string; question: string; options: string[]; durationMs?: number },
    ) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) throw new Error(st('Игрок {id} не найден', { id: args.playerId }));
      const proposal = validateVoteProposal(args.question, args.options, args.durationMs);
      if (!proposal.ok) throw new Error(proposal.error);
      if (game.world.voting.ballot?.status === 'open') {
        throw new Error(st('Сейчас уже идёт голосование — дождись его завершения'));
      }
      const ballot = createBallot({
        id: `ballot_${now}`,
        kind: 'project',
        question: proposal.question,
        options: proposal.options,
        now,
        durationMs: proposal.durationMs,
      });
      game.world.voting = { enabled: true, ballot };
      player.activity = {
        description: st('Голосование: {question}', { question: proposal.question }),
        emoji: '🗳',
        until: now + 8_000,
      };
      return null;
    },
  }),
};

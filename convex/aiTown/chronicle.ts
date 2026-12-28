/**
 * Детерминированный сборщик хроники (порт scripts/chronicle.py).
 *
 * Чистый TypeScript без импортов convex/server и без чтения файлов: на вход
 * приходят события/память/имена/состояние мира, на выходе — markdown-главы и
 * state.json-подобное состояние. Никаких LLM-вызовов.
 *
 * Главы привязаны к стройкам: новая глава начинается на завершении стройки
 * (`town_hall_news`, `social_work_completed`). Глава 1 — старт.
 */

import { replacePlayerIdsInText } from './agentActions';

export type ChronicleLang = 'ru' | 'en';

export interface ChronicleEvent {
  _creationTime?: number | string | null;
  t?: number | string | null;
  actor?: string | null;
  kind?: string | null;
  payload?: string | Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface ChronicleMemory {
  _id?: string | null;
  _creationTime?: number | string | null;
  description?: string | null;
  data?: { type?: string | null; conversationId?: string | null; [key: string]: unknown } | null;
  [key: string]: unknown;
}

export interface ChroniclePlayerDescription {
  playerId?: string | null;
  name?: string | null;
  description?: string | null;
  [key: string]: unknown;
}

export interface ChronicleAgentDescription {
  agentId?: string | null;
  identity?: string | null;
  plan?: string | null;
  [key: string]: unknown;
}

export interface ChronicleWorld {
  cityName?: string | null;
  players?: Array<{ id?: string | null; human?: boolean; [key: string]: unknown }> | null;
  agents?: Array<{ id?: string | null; playerId?: string | null; [key: string]: unknown }> | null;
  voting?: {
    ballot?: Record<string, unknown> | null;
    previous?: Record<string, unknown> | null;
    [key: string]: unknown;
  } | null;
  constructions?: Array<Record<string, unknown>> | null;
  unlockedMechanics?: string[] | null;
  council?: { gold?: number | string | null } | number | string | null;
  [key: string]: unknown;
}

export type PlayerNames = Record<string, string> | Map<string, string>;

export interface ChronicleInput {
  events?: ChronicleEvent[] | null;
  memories?: ChronicleMemory[] | null;
  /** Имена игроков playerId → name. */
  players?: PlayerNames | null;
  /** Алиасы для карты имён. */
  playerNames?: PlayerNames | null;
  names?: PlayerNames | null;
  /** Состояние мира (или массив миров — берётся первый). */
  world?: ChronicleWorld | null;
  worlds?: ChronicleWorld[] | null;
  playerDescriptions?: ChroniclePlayerDescription[] | null;
  agentDescriptions?: ChronicleAgentDescription[] | null;
  sim?: number | null;
  lang?: ChronicleLang;
  since?: number | null;
  /** Для детерминированных тестов; по умолчанию Date.now(). */
  now?: number | null;
  generatedAt?: number | null;
}

export interface ChronicleChapter {
  name: string;
  markdown: string;
}

export interface ChronicleStateChapter {
  number: number;
  title: string;
  status: string;
  start: number;
  end: number | null;
  file: string;
  items: number;
}

export interface ChronicleState {
  simulation: number;
  generatedAt: number;
  period: { start: number; end: number };
  sources: { events: number; memories: number; conversations: number };
  chapters: ChronicleStateChapter[];
  note: string;
}

export interface ChronicleResult {
  chapters: ChronicleChapter[];
  state: ChronicleState;
}

type Dict = Record<string, unknown>;

interface ChronicleItem {
  t: number;
  kind: string;
  who?: string;
  text: string;
  cid?: string;
  saves?: number;
}

interface ChronicleLabels {
  town: string;
  mskSuffix: string;
  statusInProgress: string;
  statusCompleted: string;
  start: string;
  boundaryTownHall: string;
  boundaryMill: string;
  boundaryBoards: string;
  boundaryConstruction: (kind: string) => string;
  simulationTitle: (sim: number, idx: number, title: string) => string;
  statusLine: (status: string) => string;
  periodLine: (period: string) => string;
  itemsLine: (count: number, snapshot: string) => string;
  continues: (snapshot: string) => string;
  castHeading: string;
  worldHeading: string;
  humanTag: string;
  castAgentLine: (name: string, ident: string, plan: string) => string;
  castHumanLine: (name: string, description: string) => string;
  cityLine: (city: string) => string;
  cityNotChosen: string;
  townHallLine: (status: string, pct: number) => string;
  townHallBuilt: string;
  townHallBuilding: string;
  mechanicsLine: (list: string) => string;
  mechanicsNone: string;
  votingLine: (question: string, status: string, options: string) => string;
  playersLine: (total: number, npc: number, human: number) => string;
  treasuryLine: (gold: number) => string;
  inChapterPrefix: string;
  statThought: (n: number) => string;
  statDialogue: (n: number) => string;
  statNote: (n: number) => string;
  statDeposit: (n: number) => string;
  statTrade: (n: number) => string;
  chronicleHeading: string;
  emptyChapter: string;
  dayHeading: (day: string) => string;
  lineThought: (tm: string, who: string, text: string) => string;
  lineActions: (tm: string, who: string, text: string) => string;
  lineNote: (tm: string, who: string, text: string) => string;
  lineDeposit: (tm: string, who: string, text: string) => string;
  lineTrade: (tm: string, who: string, text: string) => string;
  lineVote: (tm: string, who: string, text: string) => string;
  lineMilestone: (tm: string, text: string) => string;
  lineDialogue: (tm: string, text: string) => string;
  lineFishing: (tm: string, who: string, text: string) => string;
  lineGeneric: (tm: string, who: string, text: string) => string;
  dialogueRewrite: (who: string, summary: string) => string;
  voteText: (label: string, question: string) => string;
  depositSticks: (value: string) => string;
  depositStones: (value: string) => string;
  depositGold: (value: string) => string;
  returnedSticks: string;
  returnedStones: string;
  returnedGold: string;
  depositText: (site: string, parts: string, returned: string) => string;
  siteDefault: string;
  noteRemoved: string;
  tradeInvited: (to: string, kindWord: string) => string;
  tradeDeclined: (kindWord: string, giver: string) => string;
  tradeAccepted: (kindWord: string, giver: string) => string;
  tradeExpired: (a: string, b: string) => string;
  gift: string;
  barter: string;
  townHallNewsDefault: string;
  socialWorkDefault: string;
  socialWorkDone: (kind: string) => string;
  mechanicsUnlocked: (list: string) => string;
  mechanicNewsDefault: string;
  voteStarted: (question: string, labels: string[]) => string;
  treasuryWork: (amount: string) => string;
  fishingCooldown: (spotId: string) => string;
  stateNote: string;
}

const RU: ChronicleLabels = {
  town: 'Город',
  mskSuffix: 'МСК',
  statusInProgress: 'в работе',
  statusCompleted: 'завершена',
  start: 'Старт',
  boundaryTownHall: 'Ратуша построена',
  boundaryMill: 'Мельница восстановлена',
  boundaryBoards: 'Доски объявлений',
  boundaryConstruction: (kind) => `Стройка завершена: ${kind}`.trim(),
  simulationTitle: (sim, idx, title) => `# Симуляция ${sim} · Глава ${idx}. ${title}`,
  statusLine: (status) => `**Статус:** ${status}  `,
  periodLine: (period) => `**Период:** ${period}  `,
  itemsLine: (count, snapshot) => `**Элементов хроники в главе:** ${count} (срез на ${snapshot})`,
  continues: (snapshot) => `продолжается (срез ${snapshot})`,
  castHeading: '## Состав города',
  worldHeading: '## Мир на момент среза',
  humanTag: 'человек',
  castAgentLine: (name, ident, plan) => `- **${name}** — ${ident}${plan ? ` Цель: ${plan}` : ''}`,
  castHumanLine: (name, description) => `- **${name}** (человек) — ${description}`,
  cityLine: (city) => `- Город: **${city}**`,
  cityNotChosen: '- Город: название ещё не выбрано',
  townHallLine: (status, pct) => `- Ратуша: ${status} (${pct}%)`,
  townHallBuilt: 'построена',
  townHallBuilding: 'строится',
  mechanicsLine: (list) => `- Открытые механики: ${list}`,
  mechanicsNone: '- Открытые механики: пока нет',
  votingLine: (question, status, options) =>
    `- Голосование: «${question}» — статус ${status}, варианты: ${options}`,
  playersLine: (total, npc, human) => `- Игроков: ${total} (NPC: ${npc}, человек: ${human})`,
  treasuryLine: (gold) => `- Казна: ${gold} зол.`,
  inChapterPrefix: '**В главе:** ',
  statThought: (n) => `мыслей: ${n}`,
  statDialogue: (n) => `разговоров (сводок): ${n}`,
  statNote: (n) => `записок: ${n}`,
  statDeposit: (n) => `вкладов в стройку: ${n}`,
  statTrade: (n) => `сделок/подарков: ${n}`,
  chronicleHeading: '## Хроника',
  emptyChapter: '- *(событий в главе пока нет)*',
  dayHeading: (day) => `### ${day}`,
  lineThought: (tm, who, text) => `- \`${tm}\` 💭 **${who}:** «${text}»`,
  lineActions: (tm, who, text) => `- \`${tm}\` 🛠 ${who}: ${text}`,
  lineNote: (tm, who, text) => `- \`${tm}\` 📝 **${who}** (доска): «${text}»`,
  lineDeposit: (tm, who, text) => `- \`${tm}\` 🏗 **${who}** ${text}`,
  lineTrade: (tm, who, text) => `- \`${tm}\` 🤝 **${who}** ${text}`,
  lineVote: (tm, who, text) => `- \`${tm}\` 🗳 **${who}** ${text}`,
  lineMilestone: (tm, text) => `- \`${tm}\` 🏛 **${text}**`,
  lineDialogue: (tm, text) => `- \`${tm}\` 💬 ${text}`,
  lineFishing: (tm, who, text) => `- \`${tm}\` 🎣 **${who}**: ${text}`,
  lineGeneric: (tm, who, text) => `- \`${tm}\` **${who}**: ${text}`,
  dialogueRewrite: (who, summary) => `Разговор с ${who}: ${summary}`,
  voteText: (label, question) => `голосует «${label}»${question ? ` (${question})` : ''}`,
  depositSticks: (value) => `палок ${value}`,
  depositStones: (value) => `камней ${value}`,
  depositGold: (value) => `золота ${value}`,
  returnedSticks: 'палки',
  returnedStones: 'камни',
  returnedGold: 'золото',
  depositText: (site, parts, returned) =>
    `вносит в стройку (${site}): ${parts}${returned ? `; возвращено: ${returned}` : ''}`,
  siteDefault: 'стройка',
  noteRemoved: 'снимает свою записку с доски',
  tradeInvited: (to, kindWord) => `предлагает ${to} ${kindWord}`,
  tradeDeclined: (kindWord, giver) => `отклоняет ${kindWord} от ${giver}`,
  tradeAccepted: (kindWord, giver) => `принимает ${kindWord} от ${giver}`,
  tradeExpired: (a, b) => `сделка ${a} ↔ ${b} истекла`,
  gift: 'подарок',
  barter: 'обмен',
  townHallNewsDefault: 'Ратуша возведена',
  socialWorkDefault: 'стройка',
  socialWorkDone: (kind) => `завершена общественная стройка: ${kind}`,
  mechanicsUnlocked: (list) => `открыты механики: ${list}`,
  mechanicNewsDefault: 'новость о механике',
  voteStarted: (question, labels) =>
    `стартует голосование${question ? `: ${question}` : ''}${labels.length ? ` (варианты: ${labels.join(', ')})` : ''}`,
  treasuryWork: (amount) => `казна оплачивает общественную работу${amount ? ` (${amount} зол.)` : ''}`,
  fishingCooldown: (spotId) => `рыбное место ${spotId} уходит на КД`,
  stateNote:
    'Хроника детерминированная: события/память из Convex, без LLM-вызовов; диалоги — одна сводка на разговор.',
};

const EN: ChronicleLabels = {
  town: 'Town',
  mskSuffix: 'MSK',
  statusInProgress: 'in progress',
  statusCompleted: 'completed',
  start: 'Start',
  boundaryTownHall: 'Town hall built',
  boundaryMill: 'Mill restored',
  boundaryBoards: 'Bulletin boards',
  boundaryConstruction: (kind) => `Construction completed: ${kind}`.trim(),
  simulationTitle: (sim, idx, title) => `# Simulation ${sim} · Chapter ${idx}. ${title}`,
  statusLine: (status) => `**Status:** ${status}  `,
  periodLine: (period) => `**Period:** ${period}  `,
  itemsLine: (count, snapshot) => `**Chronicle items in the chapter:** ${count} (snapshot at ${snapshot})`,
  continues: (snapshot) => `ongoing (snapshot ${snapshot})`,
  castHeading: '## Town cast',
  worldHeading: '## World at snapshot',
  humanTag: 'human',
  castAgentLine: (name, ident, plan) => `- **${name}** — ${ident}${plan ? ` Goal: ${plan}` : ''}`,
  castHumanLine: (name, description) => `- **${name}** (human) — ${description}`,
  cityLine: (city) => `- Town: **${city}**`,
  cityNotChosen: '- Town: name not chosen yet',
  townHallLine: (status, pct) => `- Town hall: ${status} (${pct}%)`,
  townHallBuilt: 'built',
  townHallBuilding: 'under construction',
  mechanicsLine: (list) => `- Unlocked mechanics: ${list}`,
  mechanicsNone: '- Unlocked mechanics: none yet',
  votingLine: (question, status, options) =>
    `- Vote: "${question}" — status ${status}, options: ${options}`,
  playersLine: (total, npc, human) => `- Players: ${total} (NPC: ${npc}, human: ${human})`,
  treasuryLine: (gold) => `- Treasury: ${gold} gold`,
  inChapterPrefix: '**In the chapter:** ',
  statThought: (n) => `thoughts: ${n}`,
  statDialogue: (n) => `conversations (summaries): ${n}`,
  statNote: (n) => `notes: ${n}`,
  statDeposit: (n) => `construction contributions: ${n}`,
  statTrade: (n) => `deals/gifts: ${n}`,
  chronicleHeading: '## Chronicle',
  emptyChapter: '- *(no events in this chapter yet)*',
  dayHeading: (day) => `### ${day}`,
  lineThought: (tm, who, text) => `- \`${tm}\` 💭 **${who}:** "${text}"`,
  lineActions: (tm, who, text) => `- \`${tm}\` 🛠 ${who}: ${text}`,
  lineNote: (tm, who, text) => `- \`${tm}\` 📝 **${who}** (board): "${text}"`,
  lineDeposit: (tm, who, text) => `- \`${tm}\` 🏗 **${who}** ${text}`,
  lineTrade: (tm, who, text) => `- \`${tm}\` 🤝 **${who}** ${text}`,
  lineVote: (tm, who, text) => `- \`${tm}\` 🗳 **${who}** ${text}`,
  lineMilestone: (tm, text) => `- \`${tm}\` 🏛 **${text}**`,
  lineDialogue: (tm, text) => `- \`${tm}\` 💬 ${text}`,
  lineFishing: (tm, who, text) => `- \`${tm}\` 🎣 **${who}**: ${text}`,
  lineGeneric: (tm, who, text) => `- \`${tm}\` **${who}**: ${text}`,
  dialogueRewrite: (who, summary) => `Conversation with ${who}: ${summary}`,
  voteText: (label, question) => `votes for "${label}"${question ? ` (${question})` : ''}`,
  depositSticks: (value) => `sticks ${value}`,
  depositStones: (value) => `stones ${value}`,
  depositGold: (value) => `gold ${value}`,
  returnedSticks: 'sticks',
  returnedStones: 'stones',
  returnedGold: 'gold',
  depositText: (site, parts, returned) =>
    `contributes to construction (${site}): ${parts}${returned ? `; returned: ${returned}` : ''}`,
  siteDefault: 'construction site',
  noteRemoved: 'removes their note from the board',
  tradeInvited: (to, kindWord) => `offers ${to} ${kindWord}`,
  tradeDeclined: (kindWord, giver) => `declines ${kindWord} from ${giver}`,
  tradeAccepted: (kindWord, giver) => `accepts ${kindWord} from ${giver}`,
  tradeExpired: (a, b) => `deal ${a} ↔ ${b} expired`,
  gift: 'a gift',
  barter: 'a trade',
  townHallNewsDefault: 'Town hall erected',
  socialWorkDefault: 'construction',
  socialWorkDone: (kind) => `public construction completed: ${kind}`,
  mechanicsUnlocked: (list) => `mechanics unlocked: ${list}`,
  mechanicNewsDefault: 'mechanics news',
  voteStarted: (question, labels) =>
    `voting starts${question ? `: ${question}` : ''}${labels.length ? ` (options: ${labels.join(', ')})` : ''}`,
  treasuryWork: (amount) => `the treasury pays for public work${amount ? ` (${amount} gold)` : ''}`,
  fishingCooldown: (spotId) => `fishing spot ${spotId} goes on cooldown`,
  stateNote:
    'The chronicle is deterministic: events/memory from Convex, no LLM calls; dialogues are one summary per conversation.',
};

const LABELS: Record<ChronicleLang, ChronicleLabels> = { ru: RU, en: EN };

const ACTION_LABELS: Record<ChronicleLang, Record<string, string>> = {
  ru: {
    gather_node: 'добывает ресурс',
    fish: 'рыбачит',
    plant_seed: 'сажает семена',
    water_plot: 'поливает грядку',
    harvest_plot: 'собирает урожай',
    steal_crop: 'крадёт урожай',
    eat: 'ест',
    shop: 'идёт в лавку',
    craft: 'мастерит',
    equip: 'берёт инструмент в руку',
    unequip: 'убирает инструмент',
    talk: 'заводит разговор',
    talk_accept: 'принимает разговор',
    talk_decline: 'отклоняет разговор',
    mill_load: 'работает у мельницы',
    mill_take: 'забирает муку',
    mill_steal: 'крадёт муку',
    collect_water: 'набирает воду',
    experiment: 'ставит опыт',
    pick_up: 'поднимает предмет',
    drop: 'выбрасывает предмет',
    buy_land: 'покупает участок',
    build_house: 'строит дом',
    steal: 'крадёт урожай',
    harvest: 'собирает урожай',
    water: 'поливает грядку',
  },
  en: {
    gather_node: 'gathers a resource',
    fish: 'fishes',
    plant_seed: 'plants seeds',
    water_plot: 'waters the plot',
    harvest_plot: 'harvests crops',
    steal_crop: 'steals crops',
    eat: 'eats',
    shop: 'goes to the shop',
    craft: 'crafts',
    equip: 'takes a tool in hand',
    unequip: 'puts the tool away',
    talk: 'starts a conversation',
    talk_accept: 'accepts a conversation',
    talk_decline: 'declines a conversation',
    mill_load: 'works at the mill',
    mill_take: 'takes flour',
    mill_steal: 'steals flour',
    collect_water: 'collects water',
    experiment: 'runs an experiment',
    pick_up: 'picks up an item',
    drop: 'drops an item',
    buy_land: 'buys a plot',
    build_house: 'builds a house',
    steal: 'steals crops',
    harvest: 'harvests crops',
    water: 'waters the plot',
  },
};

const SHOP_ACTION_LABEL: Record<ChronicleLang, string> = {
  ru: 'торгует в лавке',
  en: 'trades at the shop',
};

// Эти действия уже отражены отдельными событиями (input/system) или шумны.
const SKIP_ACTION_SUMMARY = new Set<string>([
  'record_thought',
  'move',
  'wait',
  'read_note',
  'activity',
  'post_note',
  'remove_note',
  'build_deposit',
  'vote',
  'talk',
  'talk_accept',
  'talk_decline',
  'trade_open',
  'trade_accept',
  'trade_decline',
  'trade_offer',
  'trade_confirm',
  'trade_cancel',
  'trade_sell',
]);

const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
const DEDUP_WINDOW_MS = 120_000;

function asDict(value: unknown): Dict {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {};
}

function num(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return 0;
}

function str(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  return String(value);
}

function clean(value: unknown, limit?: number | null): string {
  let s = value ? String(value) : '';
  s = s.replace(/\s+/g, ' ').trim();
  if (limit && s.length > limit) {
    s = s.slice(0, limit - 1).trimEnd() + '…';
  }
  return s;
}

function parsePayload(raw: unknown): Dict {
  if (typeof raw === 'string') {
    try {
      return asDict(JSON.parse(raw));
    } catch {
      return {};
    }
  }
  return asDict(raw);
}

function eventTime(e: ChronicleEvent): number {
  return Math.trunc(num(e.t) || num(e._creationTime) || 0);
}

function memoryTime(m: ChronicleMemory): number {
  return Math.trunc(num(m._creationTime) || 0);
}

function mskParts(t: number) {
  const d = new Date(t + MSK_OFFSET_MS);
  return {
    hh: String(d.getUTCHours()).padStart(2, '0'),
    mm: String(d.getUTCMinutes()).padStart(2, '0'),
    dd: String(d.getUTCDate()).padStart(2, '0'),
    mo: String(d.getUTCMonth() + 1).padStart(2, '0'),
    yyyy: String(d.getUTCFullYear()),
  };
}

function fmtTime(t: number): string {
  const p = mskParts(t);
  return `${p.hh}:${p.mm}`;
}

function fmtDate(t: number): string {
  const p = mskParts(t);
  return `${p.dd}.${p.mo}.${p.yyyy}`;
}

function fmtDt(t: number, L: ChronicleLabels): string {
  const p = mskParts(t);
  return `${p.dd}.${p.mo}.${p.yyyy} ${p.hh}:${p.mm} ${L.mskSuffix}`;
}

function playerNameMap(input: ChronicleInput): Map<string, string> {
  const map = new Map<string, string>();
  const source = input.players ?? input.names ?? input.playerNames ?? null;
  if (source instanceof Map) {
    for (const [pid, name] of source) {
      if (pid) {
        map.set(String(pid), name ? String(name) : String(pid));
      }
    }
  } else if (source && typeof source === 'object') {
    for (const [pid, name] of Object.entries(source)) {
      if (pid) {
        map.set(pid, name ? String(name) : pid);
      }
    }
  }
  for (const p of input.playerDescriptions ?? []) {
    const pid = str(p.playerId);
    if (pid) {
      map.set(pid, str(p.name) || map.get(pid) || pid);
    }
  }
  for (const p of input.world?.players ?? input.worlds?.[0]?.players ?? []) {
    const pd = asDict(p);
    const pid = str(pd.id);
    if (pid && !map.has(pid)) {
      map.set(pid, pid);
    }
  }
  return map;
}

function actorName(names: Map<string, string>, actor: unknown, L: ChronicleLabels): string {
  const a = str(actor);
  if (!a || a === 'system' || a === 'treasury') {
    return L.town;
  }
  return names.get(a) ?? a;
}

function extractDecision(
  payload: Dict,
  names?: Map<string, string> | null,
  lang: ChronicleLang = 'ru',
): { thought: string | null; actions: Dict[] } {
  const raw = payload.rawReply;
  if (typeof raw !== 'string') {
    return { thought: null, actions: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { thought: null, actions: [] };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { thought: null, actions: [] };
  }
  const acts = (parsed as Dict).actions;
  if (!Array.isArray(acts)) {
    return { thought: null, actions: [] };
  }
  let thought: string | null = null;
  const rest: Dict[] = [];
  for (const a of acts) {
    if (a === null || typeof a !== 'object' || Array.isArray(a)) {
      continue;
    }
    const action = a as Dict;
    if (action.type === 'record_thought' && action.text && thought === null) {
      thought = replacePlayerIdsInText(
        clean(action.text),
        names,
        lang === 'en' ? 'neighbor' : 'сосед',
      );
    } else {
      rest.push(action);
    }
  }
  return { thought, actions: rest };
}

function describeActions(actions: Dict[], lang: ChronicleLang): string[] {
  const out: string[] = [];
  const counts = new Map<string, number>();
  for (const a of actions) {
    const rawType = a.type;
    const t = rawType ? String(rawType) : '';
    if (!t || SKIP_ACTION_SUMMARY.has(t)) {
      continue;
    }
    if (t === 'talk') {
      continue;
    }
    let label = ACTION_LABELS[lang][t] ?? t;
    if (t === 'shop') {
      label = SHOP_ACTION_LABEL[lang];
    }
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  for (const [label, n] of counts) {
    out.push(n > 1 ? `${label}×${n}` : label);
  }
  return out;
}

function buildMemoriesSection(memories: ChronicleMemory[]): ChronicleItem[] {
  const groups = new Map<string, ChronicleMemory[]>();
  for (const m of memories) {
    const data = asDict(m.data);
    if (data.type !== 'conversation') {
      continue;
    }
    const cid = String(data.conversationId || m._id || '?');
    const rows = groups.get(cid) ?? [];
    rows.push(m);
    groups.set(cid, rows);
  }
  const items: ChronicleItem[] = [];
  for (const [cid, rows] of groups) {
    rows.sort((a, b) => memoryTime(a) - memoryTime(b));
    const m = rows[rows.length - 1];
    const desc = clean(m.description ?? '');
    const t = memoryTime(m);
    items.push({ t, kind: 'dialogue', cid, text: desc, saves: rows.length });
  }
  return items;
}

function buildItems(
  events: ChronicleEvent[],
  memories: ChronicleMemory[],
  world: Dict,
  names: Map<string, string>,
  L: ChronicleLabels,
  lang: ChronicleLang,
): { items: ChronicleItem[]; boundaryTs: Array<[number, string]> } {
  const items: ChronicleItem[] = [];

  const invitesById = new Map<string, { actor: unknown; toId: unknown; kind: string }>();
  const ballotsById = new Map<string, Dict>();
  const voting = asDict(world.voting);
  for (const b of [voting.ballot, voting.previous]) {
    if (b !== null && typeof b === 'object' && !Array.isArray(b)) {
      const ballot = b as Dict;
      if (ballot.id) {
        ballotsById.set(String(ballot.id), ballot);
      }
    }
  }
  const siteNames = new Map<string, string>();
  if (Array.isArray(world.constructions)) {
    for (const c of world.constructions) {
      const cd = asDict(c);
      if (cd.id !== undefined && cd.id !== null && cd.id !== '') {
        siteNames.set(String(cd.id), str(cd.name) || String(cd.id));
      }
    }
  }

  for (const e of events) {
    const t = eventTime(e);
    const kind = str(e.kind) || '';
    const actorRaw = str(e.actor) || 'system';
    const who = actorName(names, actorRaw, L);
    const payload = parsePayload(e.payload);

    if (kind === 'decision') {
      const { thought, actions } = extractDecision(payload, names, lang);
      if (thought) {
        items.push({ t, kind: 'thought', who, text: thought });
      }
      const desc = describeActions(actions, lang);
      if (desc.length) {
        items.push({ t, kind: 'actions', who, text: desc.join('; ') });
      }
    } else if (kind === 'input') {
      const name = payload.name;
      const args = asDict(payload.args);
      const ok = Object.prototype.hasOwnProperty.call(payload, 'ok') ? payload.ok : true;
      if (!ok) {
        continue;
      }
      if (name === 'postNote') {
        const txt = clean(args.text);
        if (txt) {
          items.push({ t, kind: 'note', who, text: txt });
        }
      } else if (name === 'buildDeposit') {
        // отдельное системное событие build_deposit
      } else if (name === 'vote') {
        const bid = str(args.ballotId) || '';
        const opt = str(args.optionId) || '';
        const ballot = ballotsById.get(bid);
        let label = opt;
        let q = '';
        if (ballot) {
          q = str(ballot.question) || '';
          const options = Array.isArray(ballot.options) ? ballot.options : [];
          for (const o of options) {
            const od = asDict(o);
            if (od.id !== undefined && String(od.id) === opt) {
              label = str(od.label) || opt;
            }
          }
        }
        items.push({ t, kind: 'vote', who, text: L.voteText(label, q) });
      }
    } else if (kind === 'build_deposit') {
      const acc = asDict(payload.accepted);
      const parts: string[] = [];
      if (acc.sticks) {
        parts.push(L.depositSticks(String(acc.sticks)));
      }
      if (acc.stones) {
        parts.push(L.depositStones(String(acc.stones)));
      }
      if (acc.gold) {
        parts.push(L.depositGold(String(acc.gold)));
      }
      const ret = asDict(payload.returned);
      const retParts: string[] = [];
      const retKeys: Array<[string, string]> = [
        ['sticks', L.returnedSticks],
        ['stones', L.returnedStones],
        ['gold', L.returnedGold],
      ];
      for (const [key, label] of retKeys) {
        if (ret[key]) {
          retParts.push(`${label} ${String(ret[key])}`);
        }
      }
      const rawSiteId = payload.siteId;
      const site =
        (rawSiteId !== undefined && rawSiteId !== null && siteNames.get(String(rawSiteId))) ||
        str(rawSiteId) ||
        L.siteDefault;
      if (parts.length) {
        items.push({
          t,
          kind: 'deposit',
          who,
          text: L.depositText(site, parts.join(', '), retParts.join(', ')),
        });
      }
    } else if (kind === 'note_posted') {
      // текст берём из input postNote
    } else if (kind === 'note_removed') {
      items.push({ t, kind: 'note_removed', who, text: L.noteRemoved });
    } else if (kind === 'note_read') {
      // шум
    } else if (kind === 'trade_invited') {
      const inv = str(payload.inviteId) || '';
      const kindRaw = str(payload.kind) || 'trade';
      invitesById.set(inv, { actor: actorRaw, toId: payload.toId, kind: kindRaw });
      const to = actorName(names, payload.toId, L);
      const kindt = kindRaw === 'gift' ? L.gift : L.barter;
      items.push({ t, kind: 'trade', who, text: L.tradeInvited(to, kindt) });
    } else if (kind === 'trade_invite_declined') {
      const inv = invitesById.get(str(payload.inviteId) || '');
      const giver = actorName(names, inv?.actor, L);
      const kindt = inv?.kind === 'gift' ? L.gift : L.barter;
      items.push({ t, kind: 'trade', who, text: L.tradeDeclined(kindt, giver) });
    } else if (kind === 'trade_invite_accepted') {
      const inv = invitesById.get(str(payload.inviteId) || '');
      const giver = actorName(names, inv?.actor, L);
      const kindt = inv?.kind === 'gift' ? L.gift : L.barter;
      items.push({ t, kind: 'trade', who, text: L.tradeAccepted(kindt, giver) });
    } else if (kind === 'trade_expired') {
      const a = actorName(names, payload.aId, L);
      const b = actorName(names, payload.bId, L);
      items.push({ t, kind: 'trade', who: L.town, text: L.tradeExpired(a, b) });
    } else if (kind === 'town_hall_news') {
      const text = clean(payload.text ? String(payload.text) : L.townHallNewsDefault);
      items.push({ t, kind: 'milestone', who: L.town, text });
    } else if (kind === 'social_work_completed') {
      const k = str(payload.kind) || L.socialWorkDefault;
      items.push({ t, kind: 'milestone', who: L.town, text: L.socialWorkDone(k) });
    } else if (kind === 'mechanic_unlock') {
      const ms = payload.unlockedMechanics;
      if (Array.isArray(ms) && ms.length) {
        items.push({
          t,
          kind: 'milestone',
          who: L.town,
          text: L.mechanicsUnlocked(ms.map((x) => String(x)).join(', ')),
        });
      }
    } else if (kind === 'mechanic_news') {
      const text = clean(payload.text ? String(payload.text) : L.mechanicNewsDefault);
      items.push({ t, kind: 'milestone', who: L.town, text });
    } else if (kind === 'vote_started') {
      const q = str(payload.question) || '';
      let opts: unknown = payload.options || [];
      const ballot = ballotsById.get(str(payload.ballotId) || '');
      if (ballot && Array.isArray(ballot.options)) {
        opts = ballot.options;
      }
      const labels: string[] = [];
      if (Array.isArray(opts)) {
        for (const o of opts) {
          if (o !== null && typeof o === 'object' && !Array.isArray(o)) {
            const od = o as Dict;
            labels.push(String(od.label || od.id));
          } else {
            labels.push(String(o));
          }
        }
      }
      items.push({ t, kind: 'milestone', who: L.town, text: L.voteStarted(q, labels) });
    } else if (kind === 'treasury_social_work') {
      const amt = payload.amount || payload.gold;
      items.push({
        t,
        kind: 'treasury',
        who: L.town,
        text: L.treasuryWork(amt ? String(amt) : ''),
      });
    } else if (kind === 'fishing_spot_cooldown') {
      const spotId = payload.spotId === undefined || payload.spotId === null ? '' : String(payload.spotId);
      items.push({ t, kind: 'fishing', who, text: L.fishingCooldown(spotId) });
    }
  }

  // Диалоги — по одной сводке на разговор.
  items.push(...buildMemoriesSection(memories));

  const filtered = items.filter((it) => it.t);
  const kindRank: Record<string, number> = { thought: 0, actions: 1, dialogue: 2 };
  filtered.sort((a, b) => {
    if (a.t !== b.t) {
      return a.t - b.t;
    }
    return (kindRank[a.kind] ?? 3) - (kindRank[b.kind] ?? 3);
  });

  // Убираем подряд идущие точные повторы одного автора в пределах 2 минут.
  const deduped: ChronicleItem[] = [];
  const lastSeen = new Map<string, number>();
  for (const it of filtered) {
    const key = JSON.stringify([it.kind, it.who ?? '', it.text]);
    const prev = lastSeen.get(key);
    if (prev !== undefined && it.t - prev <= DEDUP_WINDOW_MS) {
      continue;
    }
    lastSeen.set(key, it.t);
    deduped.push(it);
  }

  // Границы глав: старт + завершения строек.
  const boundaryRaw: Array<[number, string]> = [];
  for (const e of events) {
    const k = str(e.kind) || '';
    if (k !== 'town_hall_news' && k !== 'social_work_completed') {
      continue;
    }
    const t = eventTime(e);
    const payload = parsePayload(e.payload);
    if (k === 'town_hall_news') {
      boundaryRaw.push([t, L.boundaryTownHall]);
    } else {
      const kindVal = str(payload.kind);
      const title =
        kindVal === 'mill'
          ? L.boundaryMill
          : kindVal === 'boards'
            ? L.boundaryBoards
            : L.boundaryConstruction(kindVal ?? '');
      boundaryRaw.push([t, title]);
    }
  }
  const boundaryUnique = new Map<string, [number, string]>();
  for (const pair of boundaryRaw) {
    boundaryUnique.set(`${pair[0]}\u0000${pair[1]}`, pair);
  }
  const boundaryTs = Array.from(boundaryUnique.values()).sort((a, b) => {
    if (a[0] !== b[0]) {
      return a[0] - b[0];
    }
    return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0;
  });

  return { items: deduped, boundaryTs };
}

function buildCastLines(
  world: Dict,
  names: Map<string, string>,
  playerDescriptions: ChroniclePlayerDescription[],
  agentDescriptions: ChronicleAgentDescription[],
  L: ChronicleLabels,
): string[] {
  const castLines: string[] = [];
  const agentPlayer = new Map<string, string>();
  if (Array.isArray(world.agents)) {
    for (const a of world.agents) {
      if (a !== null && typeof a === 'object' && !Array.isArray(a)) {
        const ad = a as Dict;
        if (ad.id !== undefined && ad.id !== null) {
          agentPlayer.set(String(ad.id), ad.playerId === undefined || ad.playerId === null ? '' : String(ad.playerId));
        }
      }
    }
  }
  for (const ad of agentDescriptions) {
    const pid = ad.agentId !== undefined && ad.agentId !== null ? agentPlayer.get(String(ad.agentId)) : undefined;
    const name = pid ? actorName(names, pid, L) : String(ad.agentId ?? '');
    let ident = clean(ad.identity ?? '');
    const plan = clean(ad.plan ?? '');
    if (ident) {
      const prefix = `${name} — `;
      if (ident.startsWith(prefix)) {
        ident = ident.slice(prefix.length);
      }
      castLines.push(L.castAgentLine(name, ident, plan));
    }
  }
  const agentPlayerIds = new Set(Array.from(agentPlayer.values()).filter((v) => v));
  for (const p of playerDescriptions) {
    const pid = p.playerId;
    if (pid && agentPlayerIds.has(String(pid))) {
      continue;
    }
    const txt = clean(p.description ?? '');
    if (txt) {
      const name = str(p.name) || actorName(names, pid, L);
      castLines.push(L.castHumanLine(name, txt));
    }
  }
  return castLines;
}

function buildWorldSummary(
  world: Dict,
  agentDescriptions: ChronicleAgentDescription[],
  L: ChronicleLabels,
): string[] {
  const summary: string[] = [];
  const city = str(world.cityName);
  if (city) {
    summary.push(L.cityLine(city));
  } else {
    summary.push(L.cityNotChosen);
  }
  const constructions = Array.isArray(world.constructions) ? world.constructions : [];
  let th: Dict | undefined;
  for (const c of constructions) {
    const cd = asDict(c);
    if (cd.id === 'town_hall') {
      th = cd;
      break;
    }
  }
  let thPct = 0;
  if (th) {
    const progress = num(th.progressMs);
    const duration = num(th.durationMs) || 1;
    thPct = Math.min(100, Math.trunc((progress / duration) * 100));
  }
  const built = !!th && th.status === 'completed';
  summary.push(L.townHallLine(built ? L.townHallBuilt : L.townHallBuilding, thPct));
  const mech = world.unlockedMechanics;
  if (Array.isArray(mech) && mech.length) {
    summary.push(L.mechanicsLine(mech.map((m) => String(m)).join(', ')));
  } else if (!Array.isArray(mech) && mech) {
    summary.push(L.mechanicsLine(String(mech)));
  } else {
    summary.push(L.mechanicsNone);
  }
  const voting = asDict(world.voting);
  const ballotRaw = voting.ballot;
  const ballot =
    ballotRaw !== null && typeof ballotRaw === 'object' && !Array.isArray(ballotRaw)
      ? (ballotRaw as Dict)
      : null;
  if (ballot) {
    const options = (Array.isArray(ballot.options) ? ballot.options : [])
      .map((o) => {
        const od = asDict(o);
        return String(od.label ?? od.id ?? '?');
      })
      .join(', ');
    summary.push(
      L.votingLine(str(ballot.question) ?? '?', str(ballot.status) ?? '?', options),
    );
  }
  const players = Array.isArray(world.players) ? world.players : [];
  const humans = players.filter((p) => !!asDict(p).human).length;
  summary.push(L.playersLine(players.length, agentDescriptions.length, humans));
  let gold = 0;
  const council = world.council;
  if (council !== null && typeof council === 'object' && !Array.isArray(council)) {
    gold = num((council as Dict).gold) || 0;
  } else {
    gold = num(council) || 0;
  }
  summary.push(L.treasuryLine(gold));
  return summary;
}

function renderItemLine(it: ChronicleItem, L: ChronicleLabels): string {
  const tm = fmtTime(it.t);
  const who = it.who ?? '';
  switch (it.kind) {
    case 'thought':
      return L.lineThought(tm, who, it.text);
    case 'actions':
      return L.lineActions(tm, who, it.text);
    case 'note':
      return L.lineNote(tm, who, it.text);
    case 'deposit':
      return L.lineDeposit(tm, who, it.text);
    case 'trade':
      return L.lineTrade(tm, who, it.text);
    case 'vote':
      return L.lineVote(tm, who, it.text);
    case 'milestone':
      return L.lineMilestone(tm, it.text);
    case 'dialogue': {
      let text = it.text;
      const m =
        /^Conversation with (.+?) at (\d{1,2}\/\d{1,2}\/\d{4}, \d{1,2}:\d{2}:\d{2} [AP]M):\s*([\s\S]*)$/.exec(
          text,
        );
      if (m) {
        text = L.dialogueRewrite(m[1], clean(m[3]));
      }
      return L.lineDialogue(tm, text);
    }
    case 'fishing':
      return L.lineFishing(tm, who, it.text);
    default:
      return L.lineGeneric(tm, who, it.text);
  }
}

/**
 * Собрать главы хроники и состояние.
 */
export function buildChronicle(input: ChronicleInput = {}): ChronicleResult {
  const lang: ChronicleLang = input.lang === 'en' ? 'en' : 'ru';
  const L = LABELS[lang];
  const sim = typeof input.sim === 'number' && Number.isFinite(input.sim) ? input.sim : 1;
  const generatedAt =
    typeof input.now === 'number'
      ? input.now
      : typeof input.generatedAt === 'number'
        ? input.generatedAt
        : Date.now();

  let events = [...(input.events ?? [])];
  let memories = [...(input.memories ?? [])];
  const since = typeof input.since === 'number' && Number.isFinite(input.since) ? input.since : null;
  if (since !== null) {
    events = events.filter((e) => eventTime(e) >= since);
    memories = memories.filter((m) => memoryTime(m) >= since);
  }

  const world = asDict(input.world ?? input.worlds?.[0] ?? {});
  const names = playerNameMap(input);
  const playerDescriptions = input.playerDescriptions ?? [];
  const agentDescriptions = input.agentDescriptions ?? [];

  const { items, boundaryTs } = buildItems(events, memories, world, names, L, lang);
  if (!items.length) {
    throw new Error('Нет событий для хроники');
  }

  const startT = Math.min(...items.map((it) => it.t));
  const endT = Math.max(...items.map((it) => it.t));

  // Границы: каждая milestone-стройка начинает следующую главу.
  const btsAll = Array.from(new Set(boundaryTs.map(([t]) => t))).sort((a, b) => a - b);
  const bts = btsAll.filter((t) => t > startT);
  const chapterStartsRaw = [startT, ...bts];
  const chapterTitlesRaw = [
    L.start,
    ...boundaryTs.filter(([t]) => bts.includes(t)).map(([, title]) => title),
  ];
  const seenStarts = new Set<number>();
  const chapterStarts: number[] = [];
  const chapterTitles: string[] = [];
  for (let i = 0; i < chapterStartsRaw.length && i < chapterTitlesRaw.length; i++) {
    const st = chapterStartsRaw[i];
    if (seenStarts.has(st)) {
      continue;
    }
    seenStarts.add(st);
    chapterStarts.push(st);
    chapterTitles.push(chapterTitlesRaw[i]);
  }

  const castLines = buildCastLines(world, names, playerDescriptions, agentDescriptions, L);
  const worldSummary = buildWorldSummary(world, agentDescriptions, L);

  const chapters: ChronicleChapter[] = [];
  const stateChapters: ChronicleStateChapter[] = [];

  for (let i = 0; i < chapterStarts.length; i++) {
    const idx = i + 1;
    const st = chapterStarts[i];
    const title = chapterTitles[i];
    const en = i + 1 < chapterStarts.length ? chapterStarts[i + 1] : null;
    const isLast = i + 1 === chapterStarts.length;

    const chItems =
      en === null
        ? items.filter((it) => it.t >= st)
        : items.filter((it) => st <= it.t && it.t < en);
    const status = en === null ? L.statusInProgress : L.statusCompleted;

    let period: string;
    if (isLast) {
      if (chItems.length) {
        const minT = Math.min(...chItems.map((it) => it.t));
        period = `${fmtDt(minT, L)} — ${L.continues(fmtDt(endT, L))}`;
      } else {
        period = fmtDt(st, L);
      }
    } else {
      const lastT = chItems.length ? Math.max(...chItems.map((it) => it.t)) : st;
      if (chItems.length) {
        const minT = Math.min(...chItems.map((it) => it.t));
        period = `${fmtDt(minT, L)} — ${fmtDt(lastT, L)}`;
      } else {
        period = fmtDt(st, L);
      }
    }

    const lines: string[] = [];
    lines.push(L.simulationTitle(sim, idx, title));
    lines.push('');
    lines.push(L.statusLine(status));
    lines.push(L.periodLine(period));
    lines.push(L.itemsLine(chItems.length, fmtDt(endT, L)));
    lines.push('');

    if (idx === 1) {
      lines.push(L.castHeading);
      lines.push(...castLines);
      lines.push('');
      lines.push(L.worldHeading);
      lines.push(...worldSummary);
      lines.push('');
    }

    const kinds = new Map<string, number>();
    for (const it of chItems) {
      kinds.set(it.kind, (kinds.get(it.kind) ?? 0) + 1);
    }
    const stats: string[] = [];
    const kcount = (kind: string) => kinds.get(kind) ?? 0;
    if (kcount('thought')) {
      stats.push(L.statThought(kcount('thought')));
    }
    if (kcount('dialogue')) {
      stats.push(L.statDialogue(kcount('dialogue')));
    }
    if (kcount('note')) {
      stats.push(L.statNote(kcount('note')));
    }
    if (kcount('deposit')) {
      stats.push(L.statDeposit(kcount('deposit')));
    }
    if (kcount('trade')) {
      stats.push(L.statTrade(kcount('trade')));
    }
    if (stats.length) {
      lines.push(`${L.inChapterPrefix}${stats.join('; ')}.`);
      lines.push('');
    }

    lines.push(L.chronicleHeading);
    lines.push('');
    let currentDay: string | null = null;
    for (const it of chItems) {
      const day = fmtDate(it.t);
      if (day !== currentDay) {
        currentDay = day;
        lines.push(L.dayHeading(day));
        lines.push('');
      }
      lines.push(renderItemLine(it, L));
    }
    if (!chItems.length) {
      lines.push(L.emptyChapter);
    }
    lines.push('');

    const filename = `chapter-${String(idx).padStart(2, '0')}.md`;
    chapters.push({ name: filename, markdown: lines.join('\n') });
    stateChapters.push({
      number: idx,
      title,
      status,
      start: st,
      end: en,
      file: filename,
      items: chItems.length,
    });
  }

  const state: ChronicleState = {
    simulation: sim,
    generatedAt,
    period: { start: startT, end: endT },
    sources: {
      events: events.length,
      memories: memories.length,
      conversations: items.filter((it) => it.kind === 'dialogue').length,
    },
    chapters: stateChapters,
    note: L.stateNote,
  };

  return { chapters, state };
}

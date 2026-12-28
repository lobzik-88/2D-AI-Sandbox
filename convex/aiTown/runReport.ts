/**
 * Чистый модуль отчёта о текущем прогоне (этап 9.1, das-178).
 *
 * Портирует метрики sandbox_report.py / sandbox_run_report.py в репо-код:
 * решения/fallback/rejected/latency, действия по категориям, социалка,
 * крафт/эксперименты, прогресс ратуши, казна, мельница, период прогона.
 *
 * Без импортов convex/server, без ssh/файлов/CLI: на вход подаются уже
 * выгруженные таблицы (events/worlds/worldStatus/playerDescriptions/memories),
 * на выходе — metrics, markdown (ru/en) и CSV с заголовком.
 */

export type RunReportLang = 'ru' | 'en';

export type RunReportEvent = {
  t?: number;
  _creationTime?: number;
  actor?: string;
  kind?: string;
  payload?: unknown;
};

export type RunReportInput = {
  events?: Array<RunReportEvent | Record<string, unknown>>;
  worlds?: unknown;
  worldStatus?: unknown;
  playerDescriptions?: unknown;
  memories?: unknown;
  /** Необязательно: если задано, используется вместо world.conversations для социалки. */
  messages?: unknown;
};

export type RunReportResult = {
  metrics: Record<string, unknown>;
  markdown: string;
  csv: string;
};

type Counter = Record<string, number>;

type NormEvent = {
  tMs: number | null;
  kind: string;
  actor: string;
  payload: Record<string, any> | null;
};

/** Категории valid-действий. Ключи стабильные (en), подписи — в LABELS. */
const CATEGORIES: Record<string, string[]> = {
  gathering: [
    'gather_node',
    'fish',
    'pick_apple',
    'steal_apple',
    'collect_water',
    'harvest_plot',
    'steal_crop',
    'plant_seed',
    'water_plot',
  ],
  crafting: ['craft', 'experiment', 'equip', 'unequip', 'mill_load', 'mill_take', 'mill_steal'],
  building: ['build_deposit', 'buy_land', 'build_house'],
  trading: [
    'shop',
    'trade',
    'trade_open',
    'trade_offer',
    'trade_confirm',
    'trade_accept',
    'trade_decline',
    'trade_cancel',
    'trade_open_invite',
  ],
  food: ['eat'],
  social: ['talk', 'talk_accept', 'talk_decline', 'post_note', 'read_note', 'remove_note', 'vote'],
  activity: ['activity'],
  idle: ['wait', 'record_thought'],
  movement: ['move'],
};

const CATEGORY_ORDER = ['gathering', 'crafting', 'building', 'trading', 'food', 'social', 'activity', 'idle', 'movement', 'other'];

const CAT_OF: Record<string, string> = {};
for (const [cat, actions] of Object.entries(CATEGORIES)) {
  for (const action of actions) CAT_OF[action] = cat;
}

const TRADE_ACTIONS = new Set([
  'trade',
  'trade_open',
  'trade_offer',
  'trade_confirm',
  'trade_accept',
  'trade_decline',
  'trade_cancel',
  'trade_open_invite',
]);

const IDLE_ACTIONS = new Set(['wait', 'record_thought']);

const LABELS: Record<RunReportLang, Record<string, string>> = {
  ru: {
    title: 'Отчёт прогона',
    overview: '1. Паспорт',
    decisions: '2. Решения и стабильность',
    actions: '3. Во что играли',
    social: '4. Социалка',
    craft: '5. Крафт и исследования',
    world: '6. Мир и стройка',
    csv: 'Для сравнения (CSV)',
    metric: 'Метрика',
    value: 'Значение',
    period: 'Период (UTC)',
    duration: 'Длительность',
    hours: 'ч',
    minutes: 'мин',
    worldStatus: 'Статус мира',
    population: 'NPC / людей',
    models: 'Модели (по решениям)',
    decisionsCount: 'Решений',
    decisionsPerHour: 'Решений в час',
    emptyValid: 'Пустых/невалидных решений (valid пуст)',
    fallbackEvents: 'Fallback-событий',
    fallbackPct: 'Fallback, %',
    rejectedDecisions: 'Отклонённых решений',
    rejectedTotal: 'Отклонённых действий (всего)',
    rejectedTop: 'Отклонённые (топ)',
    latency: 'Latency, мс (avg / p50 / p95 / max)',
    validTypes: 'Видов действий',
    validTotal: 'Валидных действий',
    entropy: 'Разнообразие (энтропия 0–1)',
    activeShare: 'Активная доля (не wait/thought), %',
    categoriesTitle: 'Категории действий (valid-действия из решений):',
    category: 'Категория',
    n: 'n',
    per100: 'на 100 решений',
    share: 'доля',
    topActions: 'Топ действий',
    messages: 'Сообщений / диалогов / пар',
    talk: 'talk / accepted / declined',
    notes: 'Записки: создано / прочитано / снято (на доске)',
    trades: 'Сделки: создано / истекло / активно',
    experimentAttempts: 'Попытки experiment',
    discoveries: 'Открытий (experiment_success)',
    craftActions: 'craft-действия (valid)',
    experimentActions: 'experiment-действия (valid)',
    equipActions: 'equip-действия (valid)',
    eatActions: 'eat-действия (valid)',
    knownRecipes: 'Открытые рецепты (сумма по игрокам)',
    townHall: 'Ратуша, прогресс',
    treasury: 'Казна, золото',
    mill: 'Мельница: мука',
    memories: 'Воспоминаний',
    constructionsTitle: 'Стройки',
    object: 'Объект',
    status: 'Статус',
    progress: 'Прогресс',
    none: '—',
    cat_gathering: 'добыча',
    cat_crafting: 'крафт/эксперимент/экипировка',
    cat_building: 'стройка',
    cat_trading: 'торговля',
    cat_food: 'еда',
    cat_social: 'социалка',
    cat_activity: 'деятельность',
    cat_idle: 'ожидание/мысли',
    cat_movement: 'движение',
    cat_other: 'прочее',
  },
  en: {
    title: 'Run report',
    overview: '1. Overview',
    decisions: '2. Decisions and stability',
    actions: '3. Actions breakdown',
    social: '4. Social',
    craft: '5. Craft and research',
    world: '6. World and construction',
    csv: 'For comparison (CSV)',
    metric: 'Metric',
    value: 'Value',
    period: 'Period (UTC)',
    duration: 'Duration',
    hours: 'h',
    minutes: 'min',
    worldStatus: 'World status',
    population: 'NPCs / humans',
    models: 'Models (decisions)',
    decisionsCount: 'Decisions',
    decisionsPerHour: 'Decisions per hour',
    emptyValid: 'Empty/invalid decisions (empty valid)',
    fallbackEvents: 'Fallback events',
    fallbackPct: 'Fallback, %',
    rejectedDecisions: 'Rejected decisions',
    rejectedTotal: 'Rejected actions (total)',
    rejectedTop: 'Rejected (top)',
    latency: 'Latency, ms (avg / p50 / p95 / max)',
    validTypes: 'Action types',
    validTotal: 'Valid actions',
    entropy: 'Diversity (entropy 0–1)',
    activeShare: 'Active share (not wait/thought), %',
    categoriesTitle: 'Action categories (valid actions from decisions):',
    category: 'Category',
    n: 'n',
    per100: 'per 100 decisions',
    share: 'share',
    topActions: 'Top actions',
    messages: 'Messages / conversations / pairs',
    talk: 'talk / accepted / declined',
    notes: 'Notes: posted / read / removed (on board)',
    trades: 'Trades: created / expired / active',
    experimentAttempts: 'Experiment attempts',
    discoveries: 'Discoveries (experiment_success)',
    craftActions: 'craft actions (valid)',
    experimentActions: 'experiment actions (valid)',
    equipActions: 'equip actions (valid)',
    eatActions: 'eat actions (valid)',
    knownRecipes: 'Known recipes (total across players)',
    townHall: 'Town hall progress',
    treasury: 'Treasury gold',
    mill: 'Mill: flour milled',
    memories: 'Memories',
    constructionsTitle: 'Constructions',
    object: 'Object',
    status: 'Status',
    progress: 'Progress',
    none: '—',
    cat_gathering: 'gathering',
    cat_crafting: 'craft / experiment / equip',
    cat_building: 'building',
    cat_trading: 'trading',
    cat_food: 'food',
    cat_social: 'social',
    cat_activity: 'activity',
    cat_idle: 'wait / thoughts',
    cat_movement: 'movement',
    cat_other: 'other',
  },
};

function isRecord(v: unknown): v is Record<string, any> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function asArray<T = any>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

function firstObject(v: unknown): Record<string, any> {
  const arr = Array.isArray(v) ? v : v ? [v] : [];
  for (const item of arr) {
    if (isRecord(item)) return item;
  }
  return {};
}

function round(n: number, digits = 2): number {
  const f = Math.pow(10, digits);
  return Math.round(n * f) / f;
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function fmt(v: unknown, suffix = ''): string {
  if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) return LABELS.ru.none;
  return `${typeof v === 'number' ? round(v, 2) : String(v)}${suffix}`;
}

function mdCell(v: unknown): string {
  if (v === null || v === undefined) return '—';
  return String(v).replace(/\|/g, '/').replace(/\r?\n/g, ' ');
}

function isoOrNull(ms: number | null): string | null {
  if (ms === null || !Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().slice(0, 19) + 'Z';
}

function inc(map: Counter, key: string, n = 1): void {
  if (!key) key = '?';
  map[key] = (map[key] ?? 0) + n;
}

function sortedEntries(map: Counter): Array<[string, number]> {
  return Object.entries(map).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function sortedObject(map: Counter, limit?: number): Counter {
  const entries = sortedEntries(map);
  const out: Counter = {};
  for (const [k, v] of limit ? entries.slice(0, limit) : entries) out[k] = v;
  return out;
}

function percentile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const i = Math.max(0, Math.min(sorted.length - 1, Math.round((sorted.length - 1) * q)));
  return sorted[i];
}

function median(sorted: number[]): number | null {
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function entropyNorm(map: Counter): number | null {
  const values = Object.values(map);
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  if (values.length <= 1) return 0;
  let h = 0;
  for (const v of values) {
    const p = v / total;
    h -= p * Math.log(p);
  }
  return round(h / Math.log(values.length), 3);
}

function parsePayload(p: unknown): Record<string, any> | null {
  if (typeof p === 'string') {
    try {
      const parsed = JSON.parse(p);
      return isRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return isRecord(p) ? p : null;
}

function normalizeEvents(raw: unknown): NormEvent[] {
  const out: NormEvent[] = [];
  for (const e of asArray<Record<string, any>>(raw)) {
    if (!isRecord(e)) continue;
    const rawT = typeof e.t === 'number' ? e.t : typeof e._creationTime === 'number' ? e._creationTime : null;
    let tMs: number | null = null;
    if (rawT !== null && Number.isFinite(rawT) && rawT > 0) {
      // Секунды (старые выгрузки) приводим к мс.
      tMs = rawT < 1e12 ? rawT * 1000 : rawT;
    }
    out.push({
      tMs,
      kind: typeof e.kind === 'string' ? e.kind : '',
      actor: typeof e.actor === 'string' ? e.actor : '',
      payload: parsePayload(e.payload),
    });
  }
  return out;
}

function tryJson(s: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(s) };
  } catch {
    return { ok: false };
  }
}

/** Достаём JSON-кандидатов из текста ответа модели (массив или {actions:[...]}). */
function findJsonCandidates(raw: string): unknown[] {
  const found: unknown[] = [];
  const whole = tryJson(raw.trim());
  if (whole.ok) found.push(whole.value);
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '{' && ch !== '[') continue;
    const close = ch === '{' ? '}' : ']';
    let depth = 0;
    for (let j = i; j < raw.length; j++) {
      if (raw[j] === ch) depth++;
      else if (raw[j] === close) {
        depth--;
        if (depth === 0) {
          const parsed = tryJson(raw.slice(i, j + 1));
          if (parsed.ok) found.push(parsed.value);
          i = j;
          break;
        }
      }
    }
  }
  return found;
}

function actionTypesFromParsed(parsed: unknown): string[] | null {
  let entries: unknown[] | null = null;
  if (Array.isArray(parsed)) entries = parsed;
  else if (isRecord(parsed) && Array.isArray(parsed.actions)) entries = parsed.actions;
  if (!entries) return null;
  const types: string[] = [];
  for (const a of entries) {
    if (isRecord(a) && typeof a.type === 'string') types.push(a.type);
  }
  return types;
}

/** Fallback-разбор rawReply, когда в payload нет готового списка valid. */
function extractActionTypes(rawReply: unknown): string[] {
  if (typeof rawReply !== 'string' || !rawReply.trim()) return [];
  for (const cand of findJsonCandidates(rawReply)) {
    const types = actionTypesFromParsed(cand);
    if (types) return types;
  }
  return [];
}

function validTypesOf(payload: Record<string, any> | null): string[] {
  if (!payload) return [];
  if (Array.isArray(payload.valid)) {
    const out: string[] = [];
    for (const x of payload.valid) {
      if (typeof x === 'string') out.push(x);
      else if (isRecord(x) && typeof x.type === 'string') out.push(x.type);
    }
    return out;
  }
  return extractActionTypes(payload.rawReply);
}

function rejectedTypesOf(payload: Record<string, any> | null): string[] {
  if (!payload || !Array.isArray(payload.rejected)) return [];
  const out: string[] = [];
  for (const r of payload.rejected) {
    if (typeof r === 'string') out.push(r);
    else if (isRecord(r)) {
      if (typeof r.type === 'string') out.push(r.type);
      else if (isRecord(r.action) && typeof r.action.type === 'string') out.push(r.action.type);
      else out.push('?');
    }
  }
  return out;
}

function participantIds(raw: unknown): string[] {
  const out: string[] = [];
  if (Array.isArray(raw)) {
    for (const p of raw) {
      if (typeof p === 'string') out.push(p);
      else if (isRecord(p)) {
        const id = p.playerId ?? p.id;
        if (typeof id === 'string') out.push(id);
      }
    }
  } else if (isRecord(raw)) {
    for (const [k, p] of Object.entries(raw)) {
      const id = isRecord(p) ? p.playerId ?? p.id ?? k : k;
      if (typeof id === 'string') out.push(id);
    }
  }
  return out;
}

function addPairs(ids: Iterable<string>, pairs: Set<string>): void {
  const sorted = Array.from(new Set(Array.from(ids).filter(Boolean))).sort();
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      pairs.add(`${sorted[i]}|${sorted[j]}`);
    }
  }
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' && !Number.isFinite(v)) return '';
  const s = String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildRunReport(
  input: RunReportInput = {},
  lang: RunReportLang = 'ru',
): RunReportResult {
  const L = LABELS[lang] ?? LABELS.ru;
  const none = L.none;
  const world = firstObject(input.worlds);
  const wstat = firstObject(input.worldStatus);

  const events = normalizeEvents(input?.events);
  const decisionsRaw = events.filter((e) => e.kind === 'decision');
  const inputsRaw = events.filter((e) => e.kind === 'input');

  // ── Период прогона: от первого до последнего события ──────────────────
  let startMs: number | null = null;
  let endMs: number | null = null;
  for (const e of events) {
    if (e.tMs === null) continue;
    if (startMs === null || e.tMs < startMs) startMs = e.tMs;
    if (endMs === null || e.tMs > endMs) endMs = e.tMs;
  }
  const durationMs = startMs !== null && endMs !== null ? Math.max(0, endMs - startMs) : null;
  const durationHoursRaw = durationMs !== null ? durationMs / 3600000 : null;
  const period = {
    startUtc: isoOrNull(startMs),
    endUtc: isoOrNull(endMs),
    durationH: durationMs !== null ? round(durationMs / 3600000, 2) : null,
    durationMin: durationMs !== null ? round(durationMs / 60000, 1) : null,
  };

  // ── Решения ───────────────────────────────────────────────────────────
  const nDec = decisionsRaw.length;
  const validActions: Counter = {};
  const rejected: Counter = {};
  const models: Counter = {};
  const latencies: number[] = [];
  let emptyValid = 0;
  let rejectedDecisions = 0;

  for (const e of decisionsRaw) {
    const p = e.payload;
    if (p && typeof p.model === 'string' && p.model) inc(models, p.model);
    if (p && typeof p.latencyMs === 'number' && Number.isFinite(p.latencyMs)) {
      latencies.push(p.latencyMs);
    }
    const v = validTypesOf(p);
    if (!v.length) emptyValid += 1;
    for (const t of v) inc(validActions, t);
    const rej = rejectedTypesOf(p);
    if (rej.length) rejectedDecisions += 1;
    for (const r of rej) inc(rejected, r);
  }
  latencies.sort((a, b) => a - b);

  const fallbackEvents = events.filter((e) => e.kind === 'fallback').length;
  const totalValid = Object.values(validActions).reduce((a, b) => a + b, 0);
  let activeCount = 0;
  for (const [k, v] of Object.entries(validActions)) {
    if (!IDLE_ACTIONS.has(k)) activeCount += v;
  }

  const pctOfDecisions = (x: number): number | null => (nDec ? round((100 * x) / nDec, 2) : null);
  const per100 = (x: number): number | null => pctOfDecisions(x);

  const latencyMs = {
    avg: latencies.length ? round(latencies.reduce((a, b) => a + b, 0) / latencies.length, 1) : null,
    p50: latencies.length ? round(median(latencies) as number, 1) : null,
    p95: latencies.length ? round(percentile(latencies, 0.95) as number, 1) : null,
    max: latencies.length ? latencies[latencies.length - 1] : null,
  };

  const decisions = {
    count: nDec,
    perHour: nDec && durationHoursRaw && durationHoursRaw > 0 ? round(nDec / durationHoursRaw, 1) : null,
    models: sortedObject(models),
    emptyValid,
    emptyValidPct: pctOfDecisions(emptyValid),
    fallbackEvents,
    fallbackPct: pctOfDecisions(fallbackEvents),
    rejectedDecisions,
    rejectedTotal: Object.values(rejected).reduce((a, b) => a + b, 0),
    rejectedTop: sortedObject(rejected, 10),
    latencyMs,
    validActionsTotal: totalValid,
    validTypes: Object.keys(validActions).length,
    diversityEntropy: entropyNorm(validActions),
    activeSharePct: totalValid ? round((100 * activeCount) / totalValid, 1) : null,
  };

  // ── Действия по категориям ────────────────────────────────────────────
  const catCounts: Counter = {};
  for (const cat of CATEGORY_ORDER) catCounts[cat] = 0;
  for (const [action, n] of Object.entries(validActions)) {
    const cat = CAT_OF[action] ?? 'other';
    catCounts[cat] = (catCounts[cat] ?? 0) + n;
  }
  const categories: Record<string, { n: number; per100: number | null; sharePct: number | null }> = {};
  for (const cat of CATEGORY_ORDER) {
    const n = catCounts[cat] ?? 0;
    categories[cat] = {
      n,
      per100: per100(n),
      sharePct: totalValid ? round((100 * n) / totalValid, 1) : null,
    };
  }
  const per100ByAction: Counter = {};
  for (const [k, v] of sortedEntries(validActions)) per100ByAction[k] = per100(v) as number;

  // ── Входы (input-события) ─────────────────────────────────────────────
  const inputNames: Counter = {};
  const inputErrors: Counter = {};
  for (const e of inputsRaw) {
    const p = e.payload;
    if (!p) continue;
    const name = typeof p.name === 'string' ? p.name : '?';
    inc(inputNames, name);
    if (p.ok === false) {
      const err = typeof p.error === 'string' ? p.error.slice(0, 90) : String(p.error ?? '');
      inc(inputErrors, `${name}: ${err}`);
    }
  }
  const inputs = {
    total: inputsRaw.length,
    errors: Object.values(inputErrors).reduce((a, b) => a + b, 0),
    topErrors: sortedObject(inputErrors, 12),
  };

  // ── Социалка ──────────────────────────────────────────────────────────
  const kindCounts: Counter = {};
  for (const e of events) inc(kindCounts, e.kind || '?');

  const messagesInput = Array.isArray(input.messages) ? input.messages : null;
  let messagesCount = 0;
  let conversationsCount = 0;
  const speakers: Counter = {};
  const pairSet = new Set<string>();
  if (messagesInput) {
    messagesCount = messagesInput.length;
    const convIds = new Set<string>();
    const convAuthors = new Map<string, Set<string>>();
    for (const m of messagesInput) {
      if (!isRecord(m)) continue;
      const author = typeof m.author === 'string' ? m.author : '';
      if (author) inc(speakers, author);
      const cid = typeof m.conversationId === 'string' ? m.conversationId : '';
      if (cid) {
        convIds.add(cid);
        if (!convAuthors.has(cid)) convAuthors.set(cid, new Set());
        if (author) convAuthors.get(cid)!.add(author);
      }
    }
    conversationsCount = convIds.size;
    for (const authors of convAuthors.values()) addPairs(authors, pairSet);
  } else {
    for (const c of asArray<Record<string, any>>(world.conversations)) {
      if (!isRecord(c)) continue;
      conversationsCount += 1;
      if (typeof c.numMessages === 'number' && Number.isFinite(c.numMessages)) messagesCount += c.numMessages;
      addPairs(participantIds(c.participants), pairSet);
    }
  }

  const actCount = (type: string): number => validActions[type] ?? 0;
  let tradeActions = 0;
  for (const [k, v] of Object.entries(validActions)) {
    if (TRADE_ACTIONS.has(k)) tradeActions += v;
  }

  const social = {
    messages: messagesCount,
    conversations: conversationsCount,
    pairs: pairSet.size,
    speakers: sortedObject(speakers, 12),
    notesPosted: kindCounts['note_posted'] ?? 0,
    notesRead: kindCounts['note_read'] ?? 0,
    notesRemoved: kindCounts['note_removed'] ?? 0,
    notesOnBoard: asArray(world.notes).length,
    tradesCreated: kindCounts['trade_created'] ?? 0,
    tradesExpired: kindCounts['trade_expired'] ?? 0,
    activeTrades: asArray(world.trades).length,
    tradeActions,
    talkActions: actCount('talk') + actCount('talk_accept') + actCount('talk_decline'),
    talkSent: actCount('talk'),
    talkAccepted: actCount('talk_accept'),
    talkDeclined: actCount('talk_decline'),
    postNoteActions: actCount('post_note'),
    readNoteActions: actCount('read_note'),
    removeNoteActions: actCount('remove_note'),
  };

  // ── Крафт/исследования ────────────────────────────────────────────────
  const discoveriesByRecipe: Counter = {};
  let experimentSuccess = 0;
  for (const e of events) {
    if (e.kind !== 'experiment_success') continue;
    experimentSuccess += 1;
    const recipeId = e.payload && typeof e.payload.recipeId === 'string' ? e.payload.recipeId : '?';
    inc(discoveriesByRecipe, recipeId);
  }

  const players = asArray<Record<string, any>>(world.players);
  let knownRecipesTotal = 0;
  for (const pl of players) {
    if (!isRecord(pl)) continue;
    const kr = asArray<unknown>(pl.knownRecipes).filter((x) => typeof x === 'string').map(String);
    knownRecipesTotal += new Set(kr).size;
  }

  const craft = {
    experimentAttempts: inputNames['experiment'] ?? 0,
    experimentActions: actCount('experiment'),
    experimentSuccess,
    discoveriesByRecipe: sortedObject(discoveriesByRecipe),
    craftActions: actCount('craft'),
    equipActions: actCount('equip'),
    eatActions: actCount('eat'),
    knownRecipesTotal,
  };

  // ── Стройка/ратуша/казна/мельница ─────────────────────────────────────
  const constructions = asArray<Record<string, any>>(world.constructions)
    .filter(isRecord)
    .map((c) => {
      const durationVal = numOrNull(c.durationMs);
      const progressVal = numOrNull(c.progressMs);
      const pct =
        durationVal !== null && durationVal > 0
          ? round((100 * (progressVal ?? 0)) / durationVal, 1)
          : null;
      return {
        id: typeof c.id === 'string' ? c.id : null,
        name: typeof c.name === 'string' ? c.name : null,
        kind: typeof c.kind === 'string' ? c.kind : null,
        status: typeof c.status === 'string' ? c.status : null,
        progressMs: progressVal,
        durationMs: durationVal,
        progressPct: pct,
      };
    });
  const townHall =
    constructions.find((c) => c.id === 'town_hall' || c.kind === 'town_hall') ?? null;
  const construction = {
    townHallPct: townHall?.progressPct ?? null,
    townHallStatus: townHall?.status ?? null,
    constructions,
  };

  const treasuryGold =
    isRecord(world.council) && typeof world.council.gold === 'number' && Number.isFinite(world.council.gold)
      ? world.council.gold
      : null;

  let mill: { flourMilled: number | null; flourInCells: number; seedsInCells: number } | null = null;
  if (isRecord(world.mill)) {
    let flourInCells = 0;
    let seedsInCells = 0;
    const cells = isRecord(world.mill.cells) ? Object.values(world.mill.cells) : [];
    for (const cell of cells) {
      if (!isRecord(cell)) continue;
      if (typeof cell.flour === 'number' && Number.isFinite(cell.flour)) flourInCells += cell.flour;
      if (typeof cell.seeds === 'number' && Number.isFinite(cell.seeds)) seedsInCells += cell.seeds;
    }
    mill = {
      flourMilled: numOrNull(world.mill.totalFlourMilled),
      flourInCells,
      seedsInCells,
    };
  }

  // ── Воспоминания ──────────────────────────────────────────────────────
  const memoriesArr = asArray(input.memories);
  const memoriesByType: Counter = {};
  for (const m of memoriesArr) {
    if (!isRecord(m)) continue;
    const type = isRecord(m.data) && typeof m.data.type === 'string'
      ? m.data.type
      : typeof m.type === 'string'
        ? m.type
        : '';
    if (type) inc(memoriesByType, type);
  }
  const memories = {
    total: memoriesArr.length,
    byType: sortedObject(memoriesByType),
  };

  const humans = players.filter((pl) => isRecord(pl) && Boolean(pl.human)).length;
  const worldInfo = {
    status: typeof wstat.status === 'string' ? wstat.status : null,
    players: players.length,
    agents: asArray(world.agents).length,
    humans,
    locale: typeof world.locale === 'string' ? world.locale : null,
    cityName: typeof world.cityName === 'string' ? world.cityName : null,
  };

  const metrics: Record<string, unknown> = {
    period,
    world: worldInfo,
    decisions,
    validActions: sortedObject(validActions),
    per100ByAction,
    categories,
    social,
    craft,
    construction,
    treasuryGold,
    mill,
    memories,
    inputs,
  };

  // ── CSV (заголовок + строка) ──────────────────────────────────────────
  const topActionEntry = sortedEntries(validActions)[0] ?? null;
  const csvValues: Record<string, unknown> = {
    start_utc: period.startUtc,
    end_utc: period.endUtc,
    duration_h: period.durationH,
    duration_min: period.durationMin,
    decisions: decisions.count,
    decisions_per_hour: decisions.perHour,
    empty_valid: decisions.emptyValid,
    empty_valid_pct: decisions.emptyValidPct,
    fallback_events: decisions.fallbackEvents,
    fallback_pct: decisions.fallbackPct,
    rejected_decisions: decisions.rejectedDecisions,
    rejected_total: decisions.rejectedTotal,
    latency_avg_ms: decisions.latencyMs.avg,
    latency_p50_ms: decisions.latencyMs.p50,
    latency_p95_ms: decisions.latencyMs.p95,
    latency_max_ms: decisions.latencyMs.max,
    valid_types: decisions.validTypes,
    valid_actions_total: decisions.validActionsTotal,
    diversity_entropy: decisions.diversityEntropy,
    active_share_pct: decisions.activeSharePct,
    top_action: topActionEntry ? topActionEntry[0] : null,
    top_action_count: topActionEntry ? topActionEntry[1] : null,
    messages: social.messages,
    conversations: social.conversations,
    pairs: social.pairs,
    notes_posted: social.notesPosted,
    notes_read: social.notesRead,
    notes_removed: social.notesRemoved,
    notes_on_board: social.notesOnBoard,
    trades_created: social.tradesCreated,
    trades_expired: social.tradesExpired,
    active_trades: social.activeTrades,
    talk_sent: social.talkSent,
    talk_accepted: social.talkAccepted,
    talk_declined: social.talkDeclined,
    experiment_attempts: craft.experimentAttempts,
    experiment_actions: craft.experimentActions,
    experiment_success: craft.experimentSuccess,
    craft_actions: craft.craftActions,
    equip_actions: craft.equipActions,
    eat_actions: craft.eatActions,
    known_recipes_total: craft.knownRecipesTotal,
    town_hall_pct: construction.townHallPct,
    council_gold: treasuryGold,
    mill_flour_milled: mill ? mill.flourMilled : null,
    mill_flour_in_cells: mill ? mill.flourInCells : null,
    players: worldInfo.players,
    agents: worldInfo.agents,
    humans: worldInfo.humans,
    world_status: worldInfo.status,
  };
  for (const cat of CATEGORY_ORDER) csvValues[`per100_${cat}`] = categories[cat].per100;

  const csvColumns = Object.keys(csvValues);
  const csv =
    csvColumns.join(',') +
    '\n' +
    csvColumns.map((c) => csvCell(csvValues[c])).join(',') +
    '\n';

  // ── Markdown ──────────────────────────────────────────────────────────
  const lines: string[] = [];
  const v = (x: unknown): string => fmt(x);
  const modelsText = Object.entries(decisions.models)
    .map(([k, n]) => `${k} ×${n}`)
    .join(', ');

  lines.push(`# ${L.title}`, '');
  lines.push(`## ${L.overview}`, '', `| ${L.metric} | ${L.value} |`, '|---|---|');
  lines.push(
    `| ${L.period} | ${mdCell(period.startUtc ?? none)} → ${mdCell(period.endUtc ?? none)} |`,
    `| ${L.duration} | ${v(period.durationH)} ${L.hours} (${v(period.durationMin)} ${L.minutes}) |`,
    `| ${L.worldStatus} | ${mdCell(worldInfo.status ?? none)} |`,
    `| ${L.population} | ${worldInfo.agents} / ${worldInfo.humans} |`,
    `| ${L.models} | ${mdCell(modelsText || none)} |`,
  );

  lines.push('', `## ${L.decisions}`, '', `| ${L.metric} | ${L.value} |`, '|---|---|');
  lines.push(
    `| ${L.decisionsCount} | ${decisions.count} |`,
    `| ${L.decisionsPerHour} | ${v(decisions.perHour)} |`,
    `| ${L.emptyValid} | ${decisions.emptyValid} (${v(decisions.emptyValidPct)} %) |`,
    `| ${L.fallbackEvents} | ${decisions.fallbackEvents} (${v(decisions.fallbackPct)} %) |`,
    `| ${L.rejectedDecisions} | ${decisions.rejectedDecisions} |`,
    `| ${L.rejectedTotal} | ${decisions.rejectedTotal} |`,
    `| ${L.latency} | ${v(latencyMs.avg)} / ${v(latencyMs.p50)} / ${v(latencyMs.p95)} / ${v(latencyMs.max)} |`,
    `| ${L.validTypes} | ${decisions.validTypes} |`,
    `| ${L.validTotal} | ${decisions.validActionsTotal} |`,
    `| ${L.entropy} | ${v(decisions.diversityEntropy)} |`,
    `| ${L.activeShare} | ${v(decisions.activeSharePct)} |`,
  );
  const rejectedTopEntries = Object.entries(decisions.rejectedTop);
  if (rejectedTopEntries.length) {
    lines.push(
      `| ${L.rejectedTop} | ${mdCell(rejectedTopEntries.map(([k, n]) => `${k} ×${n}`).join('; '))} |`,
    );
  }

  lines.push(
    '',
    `## ${L.actions}`,
    '',
    L.categoriesTitle,
    '',
    `| ${L.category} | ${L.n} | ${L.per100} | ${L.share} |`,
    '|---|---:|---:|---:|',
  );
  for (const cat of CATEGORY_ORDER) {
    const c = categories[cat];
    if (!c.n) continue;
    lines.push(
      `| ${mdCell(L[`cat_${cat}`])} | ${c.n} | ${v(c.per100)} | ${v(c.sharePct)} % |`,
    );
  }
  const topActions = sortedEntries(validActions)
    .slice(0, 16)
    .map(([k, n]) => `${k} ${n}`)
    .join(', ');
  lines.push('', `${L.topActions}: ${topActions || none}`, '');

  lines.push('', `## ${L.social}`, '', `| ${L.metric} | ${L.value} |`, '|---|---|');
  lines.push(
    `| ${L.messages} | ${social.messages} / ${social.conversations} / ${social.pairs} |`,
    `| ${L.talk} | ${social.talkSent} / ${social.talkAccepted} / ${social.talkDeclined} |`,
    `| ${L.notes} | ${social.notesPosted} / ${social.notesRead} / ${social.notesRemoved} (${social.notesOnBoard}) |`,
    `| ${L.trades} | ${social.tradesCreated} / ${social.tradesExpired} / ${social.activeTrades} |`,
  );

  lines.push('', `## ${L.craft}`, '', `| ${L.metric} | ${L.value} |`, '|---|---|');
  lines.push(
    `| ${L.experimentAttempts} | ${craft.experimentAttempts} |`,
    `| ${L.discoveries} | ${craft.experimentSuccess} |`,
    `| ${L.craftActions} | ${craft.craftActions} |`,
    `| ${L.experimentActions} | ${craft.experimentActions} |`,
    `| ${L.equipActions} | ${craft.equipActions} |`,
    `| ${L.eatActions} | ${craft.eatActions} |`,
    `| ${L.knownRecipes} | ${craft.knownRecipesTotal} |`,
  );

  lines.push('', `## ${L.world}`, '', `| ${L.metric} | ${L.value} |`, '|---|---|');
  lines.push(
    `| ${L.townHall} | ${v(construction.townHallPct)} % |`,
    `| ${L.treasury} | ${v(treasuryGold)} |`,
    `| ${L.mill} | ${v(mill ? mill.flourMilled : null)} |`,
    `| ${L.memories} | ${memories.total} |`,
  );
  if (construction.constructions.length) {
    lines.push(
      '',
      L.constructionsTitle,
      '',
      `| ${L.object} | ${L.status} | ${L.progress} |`,
      '|---|---|---:|',
    );
    for (const c of construction.constructions) {
      lines.push(
        `| ${mdCell(c.name ?? c.id ?? none)} | ${mdCell(c.status ?? none)} | ${v(c.progressPct)} % |`,
      );
    }
  }

  lines.push('', `## ${L.csv}`, '', '```csv', csv.trim(), '```', '');

  return {
    metrics,
    markdown: lines.join('\n') + '\n',
    csv,
  };
}

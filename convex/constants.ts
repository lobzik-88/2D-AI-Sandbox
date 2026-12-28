import { currentLocale, type Locale } from './i18n';
import { stFor } from './i18n/server';
// 180 с (26.12.2026, аудит): медиана ответа glm-4.5-flash ~13 с, но хвост до 172 с — при 60 с
// 11% решений выбрасывались (у Скарлетт 14:50:48 был точный рецепт молотка, убит таймаутом 60 с).
export const ACTION_TIMEOUT = 180_000; // local LLM: decisions take seconds; bounds a stuck call
// export const ACTION_TIMEOUT = 60_000;// normally fine

export const IDLE_WORLD_TIMEOUT = 5 * 60 * 1000;
export const WORLD_HEARTBEAT_INTERVAL = 60 * 1000;

export const MAX_STEP = 10 * 60 * 1000;
export const TICK = 16;
export const STEP_INTERVAL = 1000;

// 26.12.2026 (фризы): один тик мира ≈7–8 мс CPU, поэтому «догон» пропущенного времени пачкой
// тиков (до 600 = 9.6 с симуляции) занимал секунды CPU и запускал каскад отставания.
// Если движок отстал от стены больше порога — прыгаем часами вперёд без симуляции пропуска
// (как при resume после паузы), а не догоняем.
export const MAX_SIMULATION_LAG_MS = 2500;

export const PATHFINDING_TIMEOUT = 60 * 1000;
export const PATHFINDING_BACKOFF = 1000;
export const CONVERSATION_DISTANCE = 1.3;
export const MIDPOINT_THRESHOLD = 4;
export const TYPING_TIMEOUT = 15 * 1000;
export const COLLISION_THRESHOLD = 0.75;

// How many human players can be in a world at once.
export const MAX_HUMAN_PLAYERS = 8;

// Don't talk to anyone for 15s after having a conversation.
export const CONVERSATION_COOLDOWN = 15000;

// Don't do another activity for 10s after doing one.
export const ACTIVITY_COOLDOWN = 10_000;

// Don't talk to a player within 2 min of talking to them.
export const PLAYER_CONVERSATION_COOLDOWN = 120_000;

// Invite 80% of invites that come from other agents.
export const INVITE_ACCEPT_PROBABILITY = 0.8;

// Wait for 1m for invites to be accepted.
export const INVITE_TIMEOUT = 60000;

// Wait for another player to say something before jumping in.
export const AWKWARD_CONVERSATION_TIMEOUT = 60_000; // more time locally
// export const AWKWARD_CONVERSATION_TIMEOUT = 20_000;

// Leave a conversation after participating too long.
export const MAX_CONVERSATION_DURATION = 10 * 60_000; // more time locally
// export const MAX_CONVERSATION_DURATION = 2 * 60_000;

// Leave a conversation if it has more than 8 messages;
export const MAX_CONVERSATION_MESSAGES = 8;

// Wait for 1s after sending an input to the engine. We can remove this
// once we can await on an input being processed.
export const INPUT_DELAY = 1000;

// How many memories to get from the agent's memory.
// This is over-fetched by 10x so we can prioritize memories by more than relevance.
export const NUM_MEMORIES_TO_SEARCH = 3;

// Wait for at least two seconds before sending another message.
export const MESSAGE_COOLDOWN = 2000;

// Don't run a turn of the agent more than once a second.
export const AGENT_WAKEUP_THRESHOLD = 1000;

// How old we let memories be before we vacuum them
export const VACUUM_MAX_AGE = 2 * 7 * 24 * 60 * 60 * 1000;
export const DELETE_BATCH_SIZE = 64;

export const HUMAN_IDLE_TOO_LONG = 15 * 60 * 1000;

// Требования для активностей: локация (zoneId) или предмет в инвентаре/экипировке.
// Оба поля опциональны. Если оба пусты/отсутствуют — активность доступна везде.
export type ActivityRequirement = {
  zones?: string[];
  items?: string[];
};

export type ActivityEntry = {
  description: string;
  emoji: string;
  duration: number;
  active?: boolean;
  requires?: ActivityRequirement;
};

// Фоллбэк-статусы NPC; записи с active: false — задел под будущие механики
// (художник, отношения, политика, доска объявлений, кузница), в случайный выбор не попадают.
export const ACTIVITIES: ActivityEntry[] = [
  { description: 'читает книгу', emoji: '📖', duration: 60_000, requires: { zones: ['library'] } },
  { description: 'мечтает', emoji: '🤔', duration: 60_000 },
  { description: 'возится в огороде', emoji: '🥕', duration: 60_000, requires: { zones: ['garden'] } },
  { description: 'пишет в дневник', emoji: '📝', duration: 45_000, requires: { items: ['diary'] } },
  { description: 'мастерит', emoji: '🔨', duration: 90_000, requires: { zones: ['craft'] } },
  { description: 'готовит', emoji: '🍳', duration: 60_000, requires: { zones: ['home'] } },
  { description: 'сидит в тишине', emoji: '🧘', duration: 30_000 },
  { description: 'перебирает книги', emoji: '📚', duration: 60_000, requires: { zones: ['library'] } },
  { description: 'читает древние тексты', emoji: '📜', duration: 75_000, requires: { zones: ['library'] } },
  { description: 'месит тесто', emoji: '🍞', duration: 60_000, requires: { zones: ['home'], items: ['flour'] } },
  { description: 'хлопочет у костра', emoji: '🔥', duration: 30_000, requires: { zones: ['campfire'] } },
  { description: 'возится с рассадой', emoji: '🌱', duration: 60_000, requires: { zones: ['garden'], items: ['wheat_seeds'] } },
  { description: 'поливает грядки', emoji: '💧', duration: 45_000, requires: { zones: ['garden'] } },
  { description: 'точит инструмент', emoji: '🔧', duration: 45_000, requires: { items: ['stone_knife_1', 'stone_knife_2', 'hoe_1', 'hoe_2', 'hammer_1', 'hammer_2'] } },
  { description: 'рассказывает истории', emoji: '📖', duration: 60_000 },
  { description: 'оценивает товар', emoji: '🔍', duration: 45_000, requires: { zones: ['shop'] } },
  { description: 'торгуется', emoji: '🤝', duration: 60_000, requires: { zones: ['shop'] } },
  { description: 'пишет картину', emoji: '🖼️', duration: 90_000, active: false },
  { description: 'рисует соседей', emoji: '✏️', duration: 60_000, active: false },
  { description: 'разбирает предложения', emoji: '📋', duration: 60_000, active: false },
  { description: 'пишет объявления', emoji: '📝', duration: 45_000, active: false },
  { description: 'куёт металл', emoji: '⚒️', duration: 90_000, active: false },
];

/** Описание активности на языке мира (ru-источник — ACTIVITIES[i].description). */
export function activityDescription(index: number, lang: Locale = currentLocale()): string {
  return stFor(lang, ACTIVITIES[index]?.description ?? '');
}

export const ENGINE_ACTION_DURATION = 30000;

// Bound the number of pathfinding searches we do per game step.
export const MAX_PATHFINDS_PER_STEP = 16;
// Один «шаг» движка (1 с) дробится до ~62 тиков по 16 мс, а beginStep обнуляет
// общий счётчик один раз: застрявший игрок, перезапрашивающий маршрут каждый тик,
// выедал все 16 поисков и морил остальных голодом («Reached max pathfinds for this
// step», игрок навсегда в needsPath, конвульсии на месте). Не больше 2 поисков на
// игрока за шаг — тогда даже несколько застрявших не блокируют остальных.
export const MAX_PATHFINDS_PER_PLAYER_PER_STEP = 2;

export const DEFAULT_NAME = 'Гриша';

// ── Голод (этап 8, Needs v1: драйвер проактивности NPC) ─────────────────────
// Голод 0–9, старт 8; −1 каждые 4 минуты. Ниже 5 — «голоден» и −10% к скорости
// ходьбы и крафта за каждый пункт ниже 5 (пол 0.5 при 0). Есть можно когда угодно.
export const HUNGER_MAX = 9;
export const HUNGER_START = 8;
// 12 минут на пункт: 8→0 за 96 минут, штраф ниже 5 наступает через ~36 минут.
// 8 минут (64 мин до нуля) + слабая еда (хлеб +3) заставляли NPC есть каждые ~12 минут
// активной игры и упоминать голод в ~47% решений — слишком отвлекало (22.12.2026).
// Плюс еда усилена ×2 (itemTypes.hungerRestore): хлеб +6, пирог +8, яблоко +4, рыба +2.
export const HUNGER_STEP_MS = 720_000;
export const HUNGER_LOW = 5;
export const HUNGER_SPEED_STEP = 0.1;
export const HUNGER_SPEED_FLOOR = 0.5;

// Костёр — тайл (45,11) в data/gentle.js. Готовка на костре (das-113).
export const CAMPFIRE = { x: 45, y: 11, cookRadius: 2, warmRadius: 3, warmMult: 0.8 };

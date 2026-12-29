import { distance } from '../util/geometry';
import { fishingReadyInSec, type FishingSpotsState } from './fishing';
import { ALL_SIGNS, millSignState, millSignText, plotSignText } from '../../data/plotSigns';
import type { WorldMap } from './worldMap';
import type { Player } from './player';
import { getItemType, itemTypeName, itemTypeDescription, EQUIPMENT_SLOTS } from './itemTypes';
import { currentLocale, type Locale } from '../i18n';
import { stFor } from '../i18n/server';
import { zoneName, zoneDescription } from '../../data/zones';
import { shopDisplayName } from './shop';
import type { Zone } from '../../data/zones';
import { buyPrice, canSellToShop, sellPrice } from './shop';
import { TRADE_EXPIRE_MS } from './trading';
import { getRecipe } from './crafting';
import { plotStage, nodeReady, canGather } from './forage';
import { activeBoards, installedBoardIds, BOARD_REACH, BOARD_AWARENESS_RADIUS, activeNotes, isOnBoardActiveTile, isStaticBoardTileBlocked, isTownHallCompleted, type BoardNote } from './board';
import { HUNGER_MAX, HUNGER_START, CAMPFIRE } from '../constants';
import { inCampfireWarmth } from './player';
import {
  landDisplayName,
  landDisplayDescription,
  houseSiteDisplayName,
  type Land,
} from './lands';
import { tallyBallot, type VotingState } from './voting';
import { MILL_CELL_CAPACITY, millCellSummary, type MillState } from './mill';
import { isMillRestored, isNearMill } from './millInputs';
import { houseZonesFromWorld, isInHouseZone, canCookInHouseZone, houseRestMultiplier, HOUSE_COOK_DURATION_MULT, type HouseFeatureId } from './house';
import { appleTreeMax, type AppleTreeState } from './apples';
import type { NewsItem } from './news';
import {
  canContributeToConstruction,
  constructionAcceptedTotals,
  constructionCapacityLeft,
  constructionInteractionTiles,
  constructionProgressRatio,
  constructionToolsStatus,
  isOnConstructionInteraction,
  resourceQuotasForCost,
  CONSTRUCTION_STICK_VALUE,
  CONSTRUCTION_STONE_VALUE,
  type ConstructionSite,
} from './construction';

export const AGENT_VISION_RADIUS = 12;

// ── Внешний вид чужих игроков (решение владельца 25.12.2026) ──────────────────
// NPC видят у других только надетое (одежда + инструменты) и словесное описание
// кошелька. Инвентарь и точная сумма золота чужих игроков в снимок не попадают.

export const GOLD_PURSE_TIERS: { min: number; max?: number; description: string }[] = [
  { min: 0, max: 0, description: 'пустой кошелёк на поясе' },
  { min: 1, max: 49, description: 'тощий кошелёк — в нём едва звенит пара монет' },
  { min: 50, max: 199, description: 'небольшой кошелёк с монетами — на мелкие покупки хватит' },
  { min: 200, max: 499, description: 'увесистый кошель с монетами' },
  { min: 500, max: 999, description: 'тугой кошель — золото заметно оттягивает пояс' },
  { min: 1000, max: 1999, description: 'огромный кошелёк, кажется, там целое состояние' },
  { min: 2000, description: 'кошель аж распирает от золота — такое богатство не спрячешь' },
];

/** Словесное описание кошелька по золоту (0, 1–49, 50–199, 200–499, 500–999, 1000–1999, 2000+). */
export function goldPurseDescription(gold: number | undefined | null, lang: Locale = 'ru'): string {
  const value = Math.max(0, Math.floor(Number.isFinite(Number(gold)) ? Number(gold) : 0));
  const tier =
    GOLD_PURSE_TIERS.find((t) => value >= t.min && (t.max === undefined || value <= t.max)) ??
    GOLD_PURSE_TIERS[GOLD_PURSE_TIERS.length - 1];
  return stFor(lang, tier.description);
}

/** Видимая снаружи экипировка: только надетое (одежда, инструменты в руках). */
export function visibleEquipmentOf(
  equipment: Record<string, string | undefined> | null | undefined,
  lang: Locale = 'ru',
): { slot: string; itemType: string; name: string }[] {
  const out: { slot: string; itemType: string; name: string }[] = [];
  if (!equipment) return out;
  for (const { slot } of EQUIPMENT_SLOTS) {
    const itemType = equipment[slot];
    if (!itemType) continue;
    out.push({ slot, itemType, name: itemTypeName(itemType, lang) });
  }
  return out;
}

export function hungerLabel(value: number, lang: Locale = 'ru'): string {
  if (value >= 7) return stFor(lang, 'сыт');
  if (value >= 5) return stFor(lang, 'нормально');
  if (value >= 1) return stFor(lang, 'голоден');
  return stFor(lang, 'голодный обморок');
}

export interface PerceptionItem {
  id: string;
  type: string;
  name: string;
  emoji: string;
  count: number;
  distance: number;
}

export interface PerceptionAgent {
  id: string;
  name?: string;
  position: { x: number; y: number };
  distance: number;
  activity?: string;
  /** Надетое снаружи: одежда и инструменты (не инвентарь). */
  equipment?: { slot: string; itemType: string; name: string }[];
  /** Словесное описание кошелька по золоту (не точная сумма). */
  goldPurse?: string;
}

export interface PerceptionTrade {
  id: string;
  partnerId: string;
  partnerName?: string;
  myItems: { itemType: string; count: number }[];
  myGold: number;
  partnerItems: { itemType: string; count: number }[];
  partnerGold: number;
  myConfirmed: boolean;
  partnerConfirmed: boolean;
  kind: 'trade' | 'gift';
  // Seconds left before the deal expires (60s to agree + 30s last-call countdown).
  secondsLeft: number;
}

export interface PerceptionPlot {
  id: string;
  x: number;
  y: number;
  stage: 'empty' | 'planted' | 'growing' | 'ripe';
  readyInSec?: number;
  canPlant?: boolean;
  canWater?: boolean;
  canHarvest?: boolean;
  /** Культура на грядке (пшеница по умолчанию). */
  crop?: 'wheat' | 'flax';
  /** Какие семена игрок может посадить на пустой грядке (с учётом владения). */
  plantable?: ('wheat' | 'flax')[];
  /** Личная грядка дома: владелец, имя владельца, своя ли, можно ли украсть урожай. */
  ownerId?: string;
  ownerName?: string;
  isOwn?: boolean;
  canSteal?: boolean;
}

export interface PerceptionNode {
  id: string;
  kind: string;
  x: number;
  y: number;
  ready: boolean;
  backInSec?: number;
  canGather?: boolean;
  neededTool?: string;
  /** Узел уже добывает другой персонаж (pendingWork gather) — выбирай другой узел. */
  busy?: boolean;
}

export interface PerceptionAppleTree {
  id: string;
  x: number;
  y: number;
  /** public — общая яблоня в мире; personal — личная у дома. */
  kind: 'public' | 'personal';
  apples: number;
  maxApples: number;
  ownerId?: string;
  ownerName?: string;
  isOwn?: boolean;
  /** Можно сорвать яблоко (дерево с яблоками и оно общее или твоё). */
  canPick: boolean;
  /** Можно украсть яблоко (чужая личная яблоня с яблоками). */
  canSteal: boolean;
  /** Через сколько секунд вырастет следующее яблоко (если таймер запущен). */
  nextAppleInSec?: number;
}

export interface PerceptionConstruction {
  id: string;
  name: string;
  kind: string;
  status: 'building' | 'completed';
  progressPct: number;
  /** Остаток на складе: что ещё НЕ потрачено стройкой. */
  storage: { sticks: number; stones: number; gold: number };
  /** Всего внесено за всё время (включая уже израсходованное). */
  accepted: { sticks: number; stones: number; gold: number };
  /** Сколько из внесённого уже израсходовано на progressPct. */
  spent: { sticks: number; stones: number; gold: number };
  /** Ценность всего внесённого (золотой эквивалент: палка/камень = 10, золото = 1). */
  acceptedValue: number;
  /** Ценность уже израсходованного (то, что превратилось в progressPct). */
  spentValue: number;
  /** Сколько ценности осталось внести до завершения; закрывается палками/камнями/золотом. */
  remainingValue: number;
  // Публичный журнал вкладов: кто сколько ДАЛ стройке, отсортирован по ценности вклада (лидер сверху).
  contributions: {
    playerId: string;
    name: string;
    sticks: number;
    stones: number;
    gold: number;
    /** Сданные предметы по требованию (молотки/ножи/верёвки): itemType → количество. */
    tools?: Record<string, number>;
    /** Ценность вклада в золотом эквиваленте: палка/камень = 10, золото = 1, предметы по item.value. */
    value: number;
    /** Место в публичном журнале, 1 = лидер. */
    rank: number;
    /** true для собственной строки агента (сравни playerId с self.id). */
    isSelf: boolean;
  }[];
  /** Максимум палок/камней, которые ещё можно внести по квоте (необязательно). */
  canStillContribute: { sticks: number; stones: number };
  canContribute: boolean;
  inReach: boolean;
  /** Предметные требования стройки (владелец, 27.12.2026): что сдать — молотки/ножи/верёвки. */
  toolsRequired?: { label: string; itemTypes: string[]; count: number }[];
  /** Статус предметных требований: label, itemTypes, need, have. Пусто/нет — требований нет. */
  toolsStatus?: { label: string; itemTypes: string[]; need: number; have: number }[];
}

export interface PerceptionLand {
  id: string;
  name?: string;
  description?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  price: number;
  ownerId?: string;
  ownerName?: string;
  isOwn: boolean;
  canBuy: boolean;
  house?: { model: string; price: number; siteId: string; status?: 'building' | 'completed' };
}

export interface PerceptionVoting {
  enabled: boolean;
  ballot?: {
    id: string;
    kind: string;
    question: string;
    round: number;
    options: { id: string; label: string }[];
    counts: { optionId: string; votes: number }[];
    votesTotal: number;
    myVoteOptionId?: string;
    status: 'open' | 'closed';
    winnerOptionId?: string;
    endsAt?: number;
    secondsLeft?: number;
  };
}

export interface AgentPerception {
  self: {
    id: string;
    position: { x: number; y: number };
    zoneId?: string;
    activity?: string;
    inventory: Record<string, number>;
    // Same pockets, but with human-readable names & descriptions (the LLM never sees raw ids alone).
    inventoryInfo: { itemType: string; name: string; description: string; hungerRestore?: number; equipSlot?: string }[];
    // Unfinished crafting capsules in the pockets: recipe, readable name and progress.
    capsules: { recipeId: string; name: string; progressPct: number }[];
    gold: number;
    equipment: { slot: string; itemType: string; name: string; emoji: string; description: string }[];
    // Recipes discovered so far.
    knownRecipes: string[];
    /** Последние составы неудачных experiment («камень 1 + палка 1», до 5; 26.12.2026). */
    failedExperiments?: string[];
    // Last failed action (from Agent.lastActionError), formatted for the LLM.
    lastError?: string;
    // Current auto-walk intent: "иду к X, чтобы выполнить action".
    approach?: { label: string; action: string; x: number; y: number };
    // Голод (0–9): число, максимум и словесная метка («сыт»/«голоден»/…).
    needs?: { hunger: { value: number; max: number; label: string } };
    // Присутствует ли в теплоте костра (warmRadius тайлы).
    warm?: boolean;
    /** Сколько секунд ещё нельзя добывать: персонаж «переводит дух» после камня. */
    gatherCooldownSec?: number;
  };
  map: { width: number; height: number };
  landmarks: {
    id: string;
    name: string;
    kind: string;
    description?: string;
    bounds: { x: number; y: number; width: number; height: number };
    restored?: boolean;
    // Walkable integer tile inside the zone nearest its geometric center (land zones only;
    // absent for water/fishing zones and signposts). Give it to the LLM so it doesn't do bounds arithmetic.
    center?: { x: number; y: number };
    /** Рыбный спот на КД: рыба ушла; readyInSec — через сколько секунд вернётся. */
    fishingOnCooldown?: boolean;
    fishingReadyInSec?: number;
  }[];
  visionRadius: number;
  visible: {
    items: PerceptionItem[];
    agents: PerceptionAgent[];
    plots: PerceptionPlot[];
    nodes: PerceptionNode[];
    appleTrees: PerceptionAppleTree[];
  };
  myTrades: PerceptionTrade[];
  tradeInvites: { id: string; fromId: string; fromName: string; kind: string }[];
  // Incoming conversation invite (answer FIRST with talk_accept / talk_decline).
  conversationInvite?: { playerId: string; name?: string };
  // Мельница: состояние ячеек и флаги доступности (das-169).
  mill?: {
    restored: boolean;
    inReach: boolean;
    myCell: { seeds: number; flour: number; progressMs: number };
    otherCells: { ownerId: string; ownerName: string; flour: number }[];
    totalFlourMilled: number;
    canLoad: boolean;
    canTake: boolean;
    canSteal: boolean;
  };
  // Boards within BOARD_AWARENESS_RADIUS: outside reach — only id/createdAt/isNew
  // and newCount, WITHOUT author or text; author and text appear only at the board (inReach).
  boards?: {
    id: string;
    x: number;
    y: number;
    approach: { x: number; y: number };
    distance: number;
    inReach: boolean;
    newCount: number;
    /** Постоянное объявление на доске (staticText, напр. объявление о стройке ратуши) — видно в радиусе осведомлённости. */
    staticText?: string;
    notes: {
      id: string;
      /** Автор и текст — только у доски (inReach=true). */
      authorId?: string;
      authorName?: string;
      text?: string;
      createdAt: number;
      isNew: boolean;
    }[];
  }[];
  constructions?: PerceptionConstruction[];
  // Земельные участки: доступны всем игрокам, приватный — только владельцу.
  lands?: PerceptionLand[];
  /** Своя зона дома (завершённый дом владельца): признаки и доступность кухни. */
  myHouse?: {
    landId: string;
    siteId: string;
    model?: string;
    features: HouseFeatureId[];
    x: number;
    y: number;
    width: number;
    height: number;
    inZone: boolean;
    canCookHere: boolean;
    cookDurationMult: number;
    restMultiplier: number;
    gardenBeds: number;
  };
  // Городские новости у ратуши (сначала самые свежие); только если они есть.
  news?: NewsItem[];
  // Городское голосование: появляется в снимке только когда voting.enabled=true.
  voting?: PerceptionVoting;
  // Public stall info: what is sold, at what price and how much is left.
  shops: {
    id: string;
    name: string;
    zoneId?: string;
    position: { x: number; y: number };
    inZone?: boolean;
    items: { itemType: string; name: string; emoji: string; buyPrice: number; stock: number; canAfford?: boolean }[];
    // What this shop buys FROM the agent, only for item types the agent actually owns.
    buys?: {
      itemType: string;
      name: string;
      emoji: string;
      sellPrice: number;
      youHave: number;
      canSell: boolean;
    }[];
  }[];
}

export interface WorldItem {
  id: string;
  type: string;
  position: { x: number; y: number };
  count?: number;
}

type PerceptionParams = {
  lang?: Locale;
  map: WorldMap;
  players: Iterable<Player>;
  items: WorldItem[];
  selfId: string;
  names?: Record<string, string>;
  visionRadius?: number;
  trades?: Array<{ id: string; aId: string; bId: string; aOffer: { items: { itemType: string; count: number }[]; gold: number }; bOffer: { items: { itemType: string; count: number }[]; gold: number }; aConfirmed: boolean; bConfirmed: boolean; created?: number; kind?: string }>;
  tradeInvites?: Array<{ id: string; fromId: string; toId: string; kind: string; created: number; acceptedAt?: number }>;
  now?: number;
  plots?: Array<{ id: string; x: number; y: number; plantedAt?: number; readyAt?: number; crop?: 'wheat' | 'flax'; ownerId?: string; landId?: string }>;
  nodes?: Array<{ id: string; kind: string; x: number; y: number; depletedUntil?: number }>;
  appleTrees?: AppleTreeState[];
  lastActionError?: string;
  conversationInvite?: { playerId: string; name?: string };
  notes?: BoardNote[];
  constructions?: ConstructionSite[];
  mill?: MillState;
  lands?: Land[];
  news?: NewsItem[];
  voting?: VotingState;
  fishingSpots?: FishingSpotsState;
  lastBoardReadAt?: number;
  approach?: { label: string; action: string; x: number; y: number };
  shops?: Array<{
    id: string;
    name: string;
    zoneId?: string;
    position: { x: number; y: number };
    stock: { itemType: string; count: number }[];
  }>;
};

export function buildPerception(params: PerceptionParams): AgentPerception {
  const lang: Locale = params.lang ?? currentLocale();
  const { map, players, items, selfId, names, visionRadius, trades, tradeInvites: allInvites, now, plots: worldPlots, nodes: worldNodes } = params;
  const radius = visionRadius ?? AGENT_VISION_RADIUS;

  // Find self player
  let self: Player | undefined;
  for (const p of players) {
    if (p.id === selfId) {
      self = p;
      break;
    }
  }
  if (!self) {
    throw new Error(`Player ${selfId} not found`);
  }

  // Self zone and activity
  const zoneId = map.getZoneAt(self.position.x, self.position.y)?.id;
  const activity = self.activity?.description;

  // Self inventory as Record<string, number>
  const inventory: Record<string, number> = {};
  for (const cell of self.inventory) {
    if (cell != null) {
      inventory[cell.itemType] = (inventory[cell.itemType] || 0) + cell.count;
    }
  }

  const capsules: AgentPerception['self']['capsules'] = [];
  for (const cell of self.inventory) {
    if (cell != null && (cell as any).capsule) {
      const cap = (cell as any).capsule as { recipeId: string; progressMs: number; durationMs: number };
      const rec = getRecipe(cap.recipeId);
      const outInfo = rec ? getItemType(rec.output) : undefined;
      const pct = cap.durationMs > 0 ? Math.round((100 * cap.progressMs) / cap.durationMs) : 0;
      capsules.push({
        recipeId: cap.recipeId,
        name: stFor(lang, 'Заготовка: {name} (готово {pct}%)', { name: rec ? itemTypeName(rec.output, lang) : cap.recipeId, pct }),
        progressPct: pct,
      });
    }
  }

  const inventoryInfo: AgentPerception['self']['inventoryInfo'] = [];
  for (const itemType of Object.keys(inventory)) {
    if (itemType === 'under_crafting') {
      // Capsules are listed individually in self.capsules with recipe + progress.
      continue;
    }
    const info = getItemType(itemType);
    if (info) {
      inventoryInfo.push({
        itemType,
        name: itemTypeName(itemType, lang),
        description: itemTypeDescription(itemType, lang),
        ...(info.hungerRestore && info.hungerRestore > 0 ? { hungerRestore: info.hungerRestore } : {}),
        ...(info.equipSlot ? { equipSlot: info.equipSlot } : {}),
      });
    }
  }

  // Self equipment: only occupied slots, in EQUIPMENT_SLOTS order
  const selfEquipment: AgentPerception['self']['equipment'] = [];
  if (self.equipment) {
    for (const { slot } of EQUIPMENT_SLOTS) {
      const itemType = self.equipment[slot];
      if (itemType != null) {
        const info = getItemType(itemType);
        selfEquipment.push({
          slot,
          itemType,
          name: itemTypeName(itemType, lang),
          emoji: info?.emoji ?? '?',
          description: itemTypeDescription(itemType, lang),
        });
      }
    }
  }

  // Landmarks: all zones are public knowledge + plot signposts (указатели «участок скоро можно будет купить»).
  // На участках, где уже начата стройка дома, столбик и его подсказка убраны.
  // После открытия продажи участков табличка меняется на «Участок «Имя» продаётся, купить можно в ратуше».
  const selfPosition = self.position;
  const builtLandIds = new Set(
    (params.lands ?? []).filter((l: any) => !!l.house).map((l: any) => l.id),
  );
  const landsOpen = (params.lands ?? []).length > 0;
  const landById = new Map((params.lands ?? []).map((l) => [l.id, l]));
  // Табличка у мельницы: в стройке скрыта, после восстановления — текст «Мельница восстановлена…».
  const millSign = millSignState(
    params.constructions,
    isMillRestored({ mill: params.mill, constructions: params.constructions }),
  );
  const plotSignLandmarks: AgentPerception['landmarks'] = ALL_SIGNS.filter(
    (s) => !builtLandIds.has(s.id) && !(s.id === 'mill' && millSign === 'hidden'),
  ).map((s) => {
    const isPlot = s.id !== 'mill';
    const land = landById.get(s.id);
    const label = isPlot ? landDisplayName(land ?? s.id, lang) : '';
    const ownerName = land?.ownerId ? (land.ownerName ?? names?.[land.ownerId]) : undefined;
    const signText = isPlot
      ? plotSignText(label, landsOpen, !!land?.ownerId, ownerName, lang)
      : millSign === 'restored' || millSign === 'abandoned'
        ? millSignText(millSign, lang)
        : s.text;
    const dist = distance(selfPosition, { x: s.x + 0.5, y: s.y + 0.5 });
    return {
      id: `plot_sign_${s.id}`,
      name: isPlot ? stFor(lang, 'Указатель участка «{label}»', { label }) : stFor(lang, 'Указатель у мельницы'),
      kind: 'plot_sign',
      // Метаданные указателя — публичное знание карты; текст таблички — только в радиусе видимости.
      ...(dist <= radius ? { description: stFor(lang, 'Табличка: {text}', { text: signText }) } : {}),
      bounds: { x: s.x, y: s.y, width: 1, height: 1 },
    };
  });
  const walkableTile = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
    if (map.isWaterAt(x, y)) return false;
    for (const layer of map.objectTiles) {
      const col = layer[x];
      if (!col || col[y] !== -1) return false;
    }
    return true;
  };
  // Campfire tile may be blocked by its sprite/object layer; give the LLM a walkable tile to stand on.
  const campfireCenter = (() => {
    for (let r = 0; r <= 3; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = CAMPFIRE.x + dx;
          const y = CAMPFIRE.y + dy;
          if (walkableTile(x, y)) return { x, y };
        }
      }
    }
    return { x: CAMPFIRE.x, y: CAMPFIRE.y };
  })();
  const zoneCenter = (b: { x: number; y: number; width: number; height: number }): { x: number; y: number } | undefined => {
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    let best: { x: number; y: number; d: number } | undefined;
    for (let y = b.y; y < b.y + b.height; y++) {
      for (let x = b.x; x < b.x + b.width; x++) {
        if (!walkableTile(x, y)) continue;
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (!best || d < best.d) best = { x, y, d };
      }
    }
    return best ? { x: best.x, y: best.y } : undefined;
  };
  const constructionsData: PerceptionConstruction[] = (params.constructions ?? []).map((site) => {
    const accepted = constructionAcceptedTotals(site);
    const quotas = resourceQuotasForCost(site.cost);
    // Owner rule: private buildings hide the public contribution journal (das-140).
    const contributions = site.ownerId !== undefined
      ? []
      : [...site.contributions]
          .map((c) => ({
            ...c,
            value:
              c.sticks * CONSTRUCTION_STICK_VALUE +
              c.stones * CONSTRUCTION_STONE_VALUE +
              c.gold +
              Object.entries((c as any).tools ?? {}).reduce(
                (sum, [it, n]) => sum + (getItemType(it)?.value ?? 0) * Number(n ?? 0),
                0,
              ),
          }))
          .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, lang === 'en' ? 'en' : 'ru') || a.playerId.localeCompare(b.playerId))
          .map((c, index) => ({
            playerId: c.playerId,
            name: c.name,
            sticks: c.sticks,
            stones: c.stones,
            gold: c.gold,
            ...((c as any).tools ? { tools: (c as any).tools } : {}),
            value: c.value,
            rank: index + 1,
            isSelf: c.playerId === self!.id,
          }));
    const completed = site.status === 'completed';
    const valueOf = (s: { sticks: number; stones: number; gold: number }) =>
      s.sticks * CONSTRUCTION_STICK_VALUE + s.stones * CONSTRUCTION_STONE_VALUE + s.gold;
    const acceptedValue = valueOf(accepted);
    const storageValue = valueOf(site.storage);
    const spent = {
      sticks: Math.max(0, accepted.sticks - site.storage.sticks),
      stones: Math.max(0, accepted.stones - site.storage.stones),
      gold: Math.max(0, accepted.gold - site.storage.gold),
    };
    return {
      id: site.id,
      name: houseSiteDisplayName(site),
      kind: site.kind,
      status: site.status,
      progressPct: Math.floor(constructionProgressRatio(site) * 100),
      storage: { ...site.storage },
      accepted,
      spent,
      acceptedValue,
      spentValue: Math.max(0, acceptedValue - storageValue),
      remainingValue: completed ? 0 : constructionCapacityLeft(site),
      contributions,
      canStillContribute: completed
        ? { sticks: 0, stones: 0 }
        : {
            sticks: Math.max(0, quotas.sticks - accepted.sticks),
            stones: Math.max(0, quotas.stones - accepted.stones),
          },
      canContribute: !completed && canContributeToConstruction(site, self!.id),
      inReach: isOnConstructionInteraction(self!.position, site),
      ...((site.toolsRequired ?? []).length > 0
        ? {
            toolsRequired: (site.toolsRequired ?? []).map((r) => ({
              label: r.label,
              itemTypes: [...r.itemTypes],
              count: r.count,
            })),
            toolsStatus: constructionToolsStatus(site),
          }
        : {}),
    };
  });
  const townHallDone = isTownHallCompleted(params.constructions);

  // ── Lands ───────────────────────────────────────────────────────────────
  const landsData: PerceptionLand[] = (params.lands ?? []).map((land) => {
    const matchingSite = (params.constructions ?? []).find(
      (c) => land.house && c.id === land.house!.siteId,
    );
    const houseInfo: PerceptionLand['house'] | undefined = land.house
      ? {
          model: land.house.model,
          price: land.house.price,
          siteId: land.house.siteId,
          ...(matchingSite ? { status: matchingSite.status } : {}),
        }
      : undefined;
    const ownerName = land.ownerId
      ? (land.ownerName ?? names?.[land.ownerId] ?? land.ownerId)
      : undefined;
    return {
      id: land.id,
      name: landDisplayName(land),
      description: landDisplayDescription(land),
      x: land.x,
      y: land.y,
      width: land.width,
      height: land.height,
      price: land.price,
      ...(land.ownerId ? { ownerId: land.ownerId, ownerName: ownerName! } : {}),
      isOwn: !!land.ownerId && land.ownerId === self!.id,
      canBuy: !land.ownerId && (self!.gold ?? 0) >= land.price,
      ...(houseInfo ? { house: houseInfo } : {}),
    };
  });

  const constructionLandmarks: AgentPerception['landmarks'] = (params.constructions ?? []).map((site) => {
    const ring = constructionInteractionTiles(site);
    let center: { x: number; y: number } | undefined;
    let bestD = Infinity;
    for (const t of ring) {
      if (isStaticBoardTileBlocked(t.x, t.y, townHallDone) || !walkableTile(t.x, t.y)) continue;
      const d = Math.hypot(t.x + 0.5 - (site.x + site.width / 2), t.y + 0.5 - (site.y + site.height / 2));
      if (d < bestD) { bestD = d; center = t; }
    }
    const data = constructionsData.find((c) => c.id === site.id);
    const pct = data?.progressPct ?? 0;
    const displayName = houseSiteDisplayName(site, lang);
    const contributionRule = site.ownerId
      ? stFor(lang, 'вклад вносит только владелец дома')
      : stFor(lang, 'вклад публичный, лишнее вернётся');
    const toolsMissing = (data?.toolsStatus ?? [])
      .filter((x) => x.have < x.need)
      .map((x) => stFor(lang, '{label} {have} из {need}', { label: stFor(lang, x.label), have: x.have, need: x.need }));
    const toolsNote = toolsMissing.length > 0 ? stFor(lang, ' Нужно сдать предметы: {list} — вкладом items.', { list: toolsMissing.join(', ') }) : '';
    return {
      id: `construction_${site.id}`,
      name: displayName,
      kind: 'construction',
      description:
        site.status === 'completed'
          ? stFor(lang, '{name}: строительство завершено. Вклады больше не принимаются.{extra}', {
              name: displayName,
              extra: site.kind === 'town_hall' ? stFor(lang, ' В ратуше — городская доска новостей (news в снимке).') : '',
            })
          : stFor(lang, 'Стройка «{name}»: {pct}%. Внести палки/камни/золото — действием build_deposit, стоя на одном из тайлов вокруг стройки (юг, запад, восток); {rule}.{tools}', { name: displayName, pct, rule: contributionRule, tools: toolsNote }),
      bounds: { x: site.x, y: site.y, width: site.width, height: site.height },
      ...(center ? { center } : {}),
    };
  });

  const landmarks: AgentPerception['landmarks'] = [
    ...map.zones.map((z) => {
      const spot = z.kind === 'fishing' ? (params.fishingSpots ?? {})[z.id] : undefined;
      const readyInSec = z.kind === 'fishing' ? fishingReadyInSec(spot, now ?? Date.now()) : undefined;
      return {
        id: z.id,
        name: zoneName(z.id, lang),
        kind: z.kind,
        description: zoneDescription(z.id, lang),
        bounds: z.bounds,
        // Water/fishing zones: center would be water (fish from the bank instead) — omit it.
        ...(z.kind === 'water' || z.kind === 'fishing' ? {} : { center: zoneCenter(z.bounds) }),
        ...(readyInSec !== undefined ? { fishingOnCooldown: true, fishingReadyInSec: readyInSec } : {}),
      };
    }),
    ...plotSignLandmarks,
    {
      id: 'campfire',
      name: stFor(lang, 'Костёр'),
      kind: 'campfire',
      description: stFor(lang, 'Костёр: станция для приготовления пирогов; в радиусе 3 тайлов тепло — голод расходуется медленнее'),
      bounds: { x: CAMPFIRE.x, y: CAMPFIRE.y, width: 1, height: 1 },
      center: campfireCenter,
    },
    ...constructionLandmarks,
    ...(params.mill
      ? [
          {
            id: 'mill',
            name: stFor(lang, 'Мельница'),
            kind: 'mill',
            restored: isMillRestored({ mill: params.mill, constructions: params.constructions }),
            description: isMillRestored({ mill: params.mill, constructions: params.constructions })
              ? stFor(lang, 'Мельница восстановлена: 2 семени → 1 мука каждые 5 секунд, ячейка до 20 муки.')
              : stFor(lang, 'Заброшенная мельница: её ещё нужно восстановить общественной стройкой.'),
            bounds: { x: 2, y: 28, width: 6, height: 6 },
            center: { x: 5, y: 35 },
          },
        ]
      : []),
  ];

  // Visible items: within radius, sorted by distance asc
  const visibleItems: PerceptionItem[] = [];
  for (const item of items) {
    const dist = distance(self.position, item.position);
    if (dist <= radius) {
      const itemType = getItemType(item.type);
      let name = itemTypeName(item.type, lang);
      const cap = (item as any).capsule;
      if (item.type === 'under_crafting' && cap) {
        const rec = getRecipe(cap.recipeId);
        const outInfo = rec ? getItemType(rec.output) : undefined;
        const pct = cap.durationMs > 0 ? Math.round((100 * cap.progressMs) / cap.durationMs) : 0;
        name = stFor(lang, 'Заготовка: {name} (готово {pct}%)', { name: rec ? itemTypeName(rec.output, lang) : cap.recipeId, pct });
      }
      visibleItems.push({
        id: item.id,
        type: item.type,
        name,
        emoji: itemType?.emoji ?? '?',
        count: item.count ?? 1,
        distance: Math.round(dist * 100) / 100,
      });
    }
  }
  visibleItems.sort((a, b) => a.distance - b.distance);

  // Visible agents: other players within radius, sorted by distance asc
  const visibleAgents: PerceptionAgent[] = [];
  for (const p of players) {
    if (p.id === selfId) continue;
    const dist = distance(self.position, p.position);
    if (dist <= radius) {
      const eq = visibleEquipmentOf(p.equipment as Record<string, string | undefined> | undefined, lang);
      visibleAgents.push({
        id: p.id,
        name: names?.[p.id],
        position: p.position,
        distance: Math.round(dist * 100) / 100,
        activity: p.activity?.description,
        ...(eq.length > 0 ? { equipment: eq } : {}),
        goldPurse: goldPurseDescription(p.gold, lang),
      });
    }
  }
  visibleAgents.sort((a, b) => a.distance - b.distance);

  // My trades: all trades where self is aId or bId
  const myTrades: AgentPerception['myTrades'] = [];
  if (trades) {
    for (const t of trades) {
      let sideA = false;
      if (t.aId === selfId) {
        sideA = true;
      } else if (t.bId !== selfId) {
        continue;
      }
      const partnerId = sideA ? t.bId : t.aId;
      myTrades.push({
        id: t.id,
        partnerId,
        partnerName: names?.[partnerId],
        myItems: sideA ? t.aOffer.items : t.bOffer.items,
        myGold: sideA ? t.aOffer.gold : t.bOffer.gold,
        partnerItems: sideA ? t.bOffer.items : t.aOffer.items,
        partnerGold: sideA ? t.bOffer.gold : t.aOffer.gold,
        myConfirmed: sideA ? t.aConfirmed : t.bConfirmed,
        partnerConfirmed: sideA ? t.bConfirmed : t.aConfirmed,
        kind: (t.kind ?? 'trade') as 'trade' | 'gift',
        secondsLeft:
          typeof t.created === 'number'
            ? Math.max(0, Math.ceil((t.created + TRADE_EXPIRE_MS - (params.now ?? Date.now())) / 1000))
            : 90,
      });
    }
  }

  // Incoming trade invites (not yet accepted).
  const tradeInvites: AgentPerception['tradeInvites'] = [];
  if (allInvites) {
    for (const inv of allInvites) {
      if (inv.toId !== selfId) continue;
      if (inv.acceptedAt != null) continue;
      tradeInvites.push({
        id: inv.id,
        fromId: inv.fromId,
        fromName: names?.[inv.fromId] ?? inv.fromId,
        kind: inv.kind,
      });
    }
  }

  const shops: AgentPerception['shops'] = [];
  for (const sh of params.shops ?? []) {
    const items: AgentPerception['shops'][number]['items'] = [];
    const buys: NonNullable<AgentPerception['shops'][number]['buys']> = [];
    const shopZoneId = sh.zoneId ?? (sh.id === 'shop:0' ? 'shop' : undefined);
    for (const itemType of Object.keys(inventory).sort()) {
      const count = inventory[itemType] ?? 0;
      if (count <= 0 || itemType === 'under_crafting') continue;
      if (!canSellToShop(itemType, sh.id)) continue;
      const price = sellPrice(itemType, sh.id);
      if (price === undefined) continue;
      const info = getItemType(itemType);
      buys.push({
        itemType,
        name: itemTypeName(itemType, lang),
        emoji: info?.emoji ?? '?',
        sellPrice: price,
        youHave: count,
        canSell: true,
      });
    }
    for (const st of sh.stock) {
      const price = buyPrice(st.itemType, sh.id);
      if (price === undefined) {
        continue;
      }
      const info = getItemType(st.itemType);
      items.push({
        itemType: st.itemType,
        name: itemTypeName(st.itemType, lang),
        emoji: info?.emoji ?? '?',
        buyPrice: price,
        stock: st.count,
        canAfford: (self.gold ?? 0) >= price && st.count > 0,
      });
    }
    shops.push({
      id: sh.id,
      name: shopDisplayName(sh, lang),
      zoneId: shopZoneId,
      position: sh.position,
      inZone: !!shopZoneId && shopZoneId === zoneId,
      items,
      buys,
    });
  }

  // Visible plots: within radius, with stage and precondition flags
  const visiblePlots: PerceptionPlot[] = [];
  const tNow = now ?? Date.now();
  const rightHandItemType = self.equipment?.rightHand;
  for (const p of worldPlots ?? []) {
    const dist = distance(self.position, { x: p.x + 0.5, y: p.y + 0.5 });
    if (dist <= radius) {
      const stage = plotStage(p, tNow);
      const isPrivate = !!p.ownerId;
      const isOwn = isPrivate && p.ownerId === selfId;
      const canUse = !isPrivate || isOwn;
      const plantable: ('wheat' | 'flax')[] = [];
      if (stage === 'empty' && canUse) {
        if ((inventory.wheat_seeds ?? 0) >= 1) plantable.push('wheat');
        if ((inventory.flax_seeds ?? 0) >= 1) plantable.push('flax');
      }
      const plot: PerceptionPlot = {
        id: p.id,
        x: p.x,
        y: p.y,
        stage,
        ...(p.crop ? { crop: p.crop } : {}),
        ...(stage === 'empty' ? { plantable } : {}),
        canPlant: plantable.length > 0,
        canWater: stage === 'planted' && (inventory.water ?? 0) >= 1 && canUse,
        canHarvest: stage === 'ripe' && canUse,
        ...(isPrivate
          ? {
              ownerId: p.ownerId,
              ownerName: names?.[p.ownerId!] ?? p.ownerId,
              isOwn,
              canSteal: stage === 'ripe' && !isOwn,
            }
          : {}),
      };
      if (stage === 'growing' && p.readyAt !== undefined) {
        const readyIn = Math.ceil((p.readyAt - tNow) / 1000);
        if (readyIn > 0) plot.readyInSec = readyIn;
      }
      visiblePlots.push(plot);
    }
  }

  // Visible nodes: within radius, with ready status and gather permissions
  const busyNodeIds = new Set<string>();
  for (const p of players) {
    if (p.id === selfId) continue;
    const pw = (p as any).pendingWork;
    if (pw && pw.kind === 'gather' && typeof pw.targetId === 'string') busyNodeIds.add(pw.targetId);
  }
  const visibleNodes: PerceptionNode[] = [];
  for (const n of worldNodes ?? []) {
    const dist = distance(self.position, { x: n.x + 0.5, y: n.y + 0.5 });
    if (dist <= radius) {
      const ready = nodeReady(n, tNow);
      const recoveryActive =
        typeof self.gatherCooldownUntil === 'number' && self.gatherCooldownUntil > tNow;
      const busy = busyNodeIds.has(n.id);
      const node: PerceptionNode = {
        id: n.id,
        kind: n.kind,
        x: n.x,
        y: n.y,
        ready,
        canGather: canGather(n.kind as any, rightHandItemType) && !recoveryActive && !busy,
        ...(busy ? { busy: true } : {}),
        ...(n.kind === 'rock' ? { neededTool: stFor(lang, 'палка или молоток') } : {}),
      };
      if (!ready && n.depletedUntil !== undefined) {
        const backIn = Math.ceil((n.depletedUntil - tNow) / 1000);
        if (backIn >= 1) node.backInSec = backIn;
      }
      visibleNodes.push(node);
    }
  }

  // Visible apple trees: public tree + personal trees of houses within vision radius.
  const visibleAppleTrees: PerceptionAppleTree[] = [];
  for (const tr of params.appleTrees ?? []) {
    const dist = distance(self.position, { x: tr.x + 0.5, y: tr.y + 0.5 });
    if (dist > radius) continue;
    const isPersonal = !!tr.ownerId;
    const isOwn = isPersonal && tr.ownerId === selfId;
    const maxApples = appleTreeMax(tr);
    const canPick = tr.apples > 0 && (!isPersonal || isOwn);
    const canSteal = tr.apples > 0 && isPersonal && !isOwn;
    const entry: PerceptionAppleTree = {
      id: tr.id,
      x: tr.x,
      y: tr.y,
      kind: isPersonal ? 'personal' : 'public',
      apples: tr.apples,
      maxApples,
      canPick,
      canSteal,
      ...(isPersonal
        ? {
            ownerId: tr.ownerId,
            ownerName: names?.[tr.ownerId!] ?? tr.ownerId,
            isOwn,
          }
        : {}),
    };
    if (tr.nextAppleAt !== undefined && tr.nextAppleAt > tNow && tr.apples < maxApples) {
      entry.nextAppleInSec = Math.ceil((tr.nextAppleAt - tNow) / 1000);
    }
    visibleAppleTrees.push(entry);
  }

  // Last action error formatted for LLM.
  let lastError: string | undefined;
  if (params.lastActionError) {
    try {
      const parsed = JSON.parse(params.lastActionError);
      if (parsed && typeof parsed.message === 'string') {
        const prefix = typeof parsed.action === 'string' && parsed.action ? `${parsed.action}: ` : '';
        const base = prefix && parsed.message.startsWith(prefix)
          ? parsed.message
          : `${prefix}${parsed.message}`;
        let msg = base;
        if (typeof parsed.attempts === 'number' && parsed.attempts >= 3) {
          msg += stFor(lang, ' (не получается {n} раз — смени действие или исправь условия)', { n: parsed.attempts });
        }
        lastError = msg;
      } else {
        lastError = params.lastActionError;
      }
    } catch {
      lastError = params.lastActionError;
    }
  }

  // Мельница: ячейки, прогресс и флаги.
  let millPerception: AgentPerception['mill'];
  if (params.mill) {
    const millState = params.mill;
    const restored = isMillRestored({ mill: millState, constructions: params.constructions });
    const inReach = isNearMill(self.position);
    const my = millState.cells?.[selfId];
    const myCell = {
      seeds: my?.seeds ?? 0,
      flour: my?.flour ?? 0,
      progressMs: my?.progressMs ?? 0,
    };
    const otherCells = Object.entries(millState.cells ?? {})
      .filter(([ownerId, c]) => ownerId !== selfId && (c?.flour ?? 0) > 0)
      .map(([ownerId, c]) => ({
        ownerId,
        ownerName: names?.[ownerId] ?? ownerId,
        flour: c?.flour ?? 0,
      }));
    const summary = millCellSummary(millState, selfId);
    millPerception = {
      restored,
      inReach,
      myCell,
      otherCells,
      totalFlourMilled: millState.totalFlourMilled ?? 0,
      canLoad: restored && inReach && (MILL_CELL_CAPACITY - myCell.flour) > 0 && summary.canLoad,
      canTake: restored && inReach && myCell.flour > 0,
      canSteal: restored && inReach && otherCells.length > 0,
    };
  }

  // Boards with active attributed notes + isNew since last read.
  const lastRead = params.lastBoardReadAt ?? 0;
  const active = activeNotes(params.notes ?? [], tNow);
  const installedIds = installedBoardIds(params.constructions);
  // Статичные доски (объявление о стройке ратуши) тоже попадают в снимок — их постоянный текст
  // (staticText) агент читает, как только доска в радиусе осведомлённости (владелец, 27.12.2026).
  const activeBoardDefs = activeBoards(townHallDone, installedIds);
  const boards: NonNullable<AgentPerception['boards']> = activeBoardDefs
    .map((b) => {
      const d = distance(self!.position, { x: b.x + 0.5, y: b.y + 0.5 });
      if (d > BOARD_AWARENESS_RADIUS) return null;
      const inReach = isOnBoardActiveTile(self!.position, b);
      const mapped = b.staticText ? [] : active.map((n) => ({
        id: n.id,
        // Вне доски автор и текст скрыты; у доски — видны (read_note).
        ...(inReach ? { authorId: n.authorId, authorName: n.authorName, text: n.text } : {}),
        createdAt: n.createdAt,
        isNew: n.createdAt > lastRead,
      }));
      return {
        id: b.id,
        x: b.x,
        y: b.y,
        approach: b.approach,
        distance: Math.round(d * 100) / 100,
        inReach,
        ...(b.staticText ? { staticText: b.staticText } : {}),
        newCount: mapped.filter((n) => n.isNew).length,
        notes: mapped,
      };
    })
    .filter((b): b is NonNullable<typeof b> => b !== null);

  // Голосование: только когда включено; выключенное не попадает в снимок и промпт.
  let votingData: PerceptionVoting | undefined;
  if (params.voting?.enabled) {
    votingData = { enabled: true };
    const b = params.voting.ballot;
    if (b) {
      const counts = tallyBallot(b as any);
      const myVote = b.votes.find((vote) => vote.playerId === selfId);
      votingData.ballot = {
        id: b.id,
        kind: b.kind,
        question: b.question,
        round: b.round ?? 1,
        options: b.options.map((o) => ({ id: o.id, label: o.label })),
        counts: b.options.map((o) => ({ optionId: o.id, votes: counts[o.id] ?? 0 })),
        votesTotal: b.votes.length,
        ...(myVote ? { myVoteOptionId: myVote.optionId } : {}),
        status: b.status,
        ...(b.winnerOptionId ? { winnerOptionId: b.winnerOptionId } : {}),
        ...(typeof b.endsAt === 'number'
          ? { endsAt: b.endsAt, secondsLeft: Math.max(0, Math.ceil((b.endsAt - tNow) / 1000)) }
          : {}),
      };
    }
  }

  // Своя зона дома: завершённый дом владельца + признаки (kitchen/garden/...).
  const houseZones = houseZonesFromWorld({
    lands: params.lands,
    constructions: params.constructions,
  });
  const ownHouse = houseZones.find((z) => z.ownerId === selfId);
  const myHouse = ownHouse
    ? {
        landId: ownHouse.landId,
        siteId: ownHouse.siteId,
        ...(ownHouse.model ? { model: ownHouse.model } : {}),
        features: ownHouse.features,
        x: ownHouse.x,
        y: ownHouse.y,
        width: ownHouse.width,
        height: ownHouse.height,
        inZone: isInHouseZone(ownHouse, self.position),
        canCookHere: isInHouseZone(ownHouse, self.position) && canCookInHouseZone(ownHouse, selfId),
        cookDurationMult: HOUSE_COOK_DURATION_MULT,
        restMultiplier: houseRestMultiplier(ownHouse.features),
        gardenBeds: (params.plots ?? []).filter((p) => p.landId === ownHouse.landId).length,
      }
    : undefined;

  const newsData = [...(params.news ?? [])]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 30);

  return {
    self: {
      id: self.id,
      position: self.position,
      zoneId,
      activity,
      inventory,
      inventoryInfo,
      capsules,
      gold: self.gold,
      equipment: selfEquipment,
      knownRecipes: self.knownRecipes ?? [],
      ...(self.failedExperiments && self.failedExperiments.length > 0
        ? { failedExperiments: self.failedExperiments }
        : {}),
      needs: (() => {
        const h = Math.max(0, Math.min(HUNGER_MAX, (self as any).hunger ?? HUNGER_START));
        return { hunger: { value: h, max: HUNGER_MAX, label: hungerLabel(h, lang) } };
      })(),
      warm: inCampfireWarmth(self.position),
      ...(typeof self.gatherCooldownUntil === 'number' && self.gatherCooldownUntil > tNow
        ? { gatherCooldownSec: Math.ceil((self.gatherCooldownUntil - tNow) / 1000) }
        : {}),
      ...(lastError !== undefined ? { lastError } : {}),
      ...(params.approach ? { approach: params.approach } : {}),
    },
    map: { width: map.width, height: map.height },
    landmarks,
    visionRadius: radius,
    visible: {
      items: visibleItems,
      agents: visibleAgents,
      plots: visiblePlots,
      nodes: visibleNodes,
      appleTrees: visibleAppleTrees,
    },
    myTrades,
    tradeInvites,
    ...(params.conversationInvite ? { conversationInvite: params.conversationInvite } : {}),
    boards,
    ...(millPerception ? { mill: millPerception } : {}),
    constructions: constructionsData,
    ...(landsData.length ? { lands: landsData } : {}),
    ...(myHouse ? { myHouse } : {}),
    ...(newsData.length > 0 ? { news: newsData } : {}),
    ...(votingData ? { voting: votingData } : {}),
    shops,
  };
}

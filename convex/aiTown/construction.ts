import { Infer, v } from 'convex/values';
import { currentLocale, type Locale } from '../i18n';
import { st, stFor } from '../i18n/server';
import { itemTypeName } from './itemTypes';
import { isStaticBoardTileBlocked } from './board';
import { getItemType } from './itemTypes';

/**
 * Строительство общественных и частных зданий: чистые правила без привязки к движку/UI.
 *
 * Экономика (решение владельца 22.12.2026):
 *  - 25% стоимости — палки, 25% — камни, 50% — деньги;
 *  - ресурсами можно закрыть максимум 50% стоимости; деньги добирают остаток (и могут закрыть 100%);
 *  - палки/камни расходуются первыми, деньги — после них;
 *  - база: 30 минут при оплате только деньгами; полный ресурсный набор даёт 22.5 минуты,
 *    один тип ресурсов — 26.25 минуты (линейно по доле стоимости в ресурсах);
 *  - пока склад пуст, таймер стоит; с первым взносом стартует.
 *
 * Как получается линейное ускорение: единица стоимости (1 золото) = 1 единица работы.
 * Деньги дают 1 единицу работы за 1 единицу времени (360 мс/золото при цене 5000),
 * палки/камни (значение 10) — 3600 мс работы за 1800 мс реального времени (в 2 раза быстрее).
 * Полный набор 125+125 ресурсов = 50% стоимости = 7.5 мин, деньги 2500 = 15 мин, итого 22.5 мин.
 * Один тип ресурсов (125 шт.) = 25% = 3.75 мин, деньги 3750 = 22.5 мин, итого 26.25 мин.
 */

export const CONSTRUCTION_BASE_DURATION_MS = 30 * 60 * 1000;
export const CONSTRUCTION_RESOURCE_SHARE = 0.25;
export const CONSTRUCTION_RESOURCE_SPEED = 2;
export const CONSTRUCTION_STICK_VALUE = 10;
export const CONSTRUCTION_STONE_VALUE = 10;

export const CONSTRUCTION_COST_VALUE = 1;
/** 10% золота, внесённого в стройку, возвращается в городскую казну (палки/камни не облагаются). */
export const CONSTRUCTION_GOLD_TAX_RATE = 0.1;
export const TOWN_HALL_ID = 'town_hall';
export const TOWN_HALL_NAME = 'Ратуша';
export const TOWN_HALL_COST = 5000;
/** Предметные требования ратуши (владелец, 27.12.2026): помимо денег/материалов городу нужны три молотка. */
export const TOWN_HALL_TOOLS_REQUIRED: ConstructionToolRequirement[] = [
  { label: 'молоток', itemTypes: ['hammer_1', 'hammer_2'], count: 3 },
];
export const TOWN_HALL_RECT = { x: 52, y: 17, width: 3, height: 2 } as const;
/** Тайлы стройплощадки 3×2: верхний ряд 759 760 761, нижний 805 927 929. */
export const TOWN_HALL_SITE_TILES: readonly (readonly number[])[] = [
  [759, 760, 761],
  [805, 927, 929],
] as const;
/** Стройплощадка частного дома — один набор тайлов 3×2 (как у ратуши), по центру участка 4×4. */
export function houseSiteOrigin(site: { x: number; y: number; width: number; height: number }): {
  x: number;
  y: number;
} {
  const cols = TOWN_HALL_SITE_TILES[0].length;
  const rows = TOWN_HALL_SITE_TILES.length;
  return {
    x: site.x + (site.width - cols) / 2,
    y: site.y + (site.height - rows) / 2,
  };
}

/**
 * Стройпринадлежности у подножья восстанавливаемой мельницы (24.12.2026, выбор владельца):
 * вместо стройплощадки 3×2 поверх мельницы — два пропс-тайла под подошвой, по центру:
 * поддон с досками (760) и инструмент-лопата (927). Для `social_mill` (2,28, 6×6) это
 * тайлы (5,34) и (5,35) — проходимая трава вне контура стройки, дверь мельницы не закрыта.
 */
export const MILL_SITE_PROP_TILE_IDS: readonly number[] = [760, 927];

/** Тайлы-пропсы у подножья мельницы: центр по x, две клетки под нижним краем площадки. */
export function millSitePropPositions(
  site: { x: number; y: number; width: number; height: number },
): { x: number; y: number; tileId: number }[] {
  const footX = site.x + Math.floor(site.width / 2);
  const footY = site.y + site.height;
  return MILL_SITE_PROP_TILE_IDS.map((tileId, i) => ({ x: footX, y: footY + i, tileId }));
}
/** Статичная доска объявлений перед стройкой (по центру южной стороны, 3 тайла шириной). */
export const TOWN_HALL_BOARD_POS = { x: 53, y: 19 } as const;

export const constructionStorageValidator = v.object({
  sticks: v.number(),
  stones: v.number(),
  gold: v.number(),
});
export type ConstructionStorage = Infer<typeof constructionStorageValidator>;

/** Предметное требование стройки: что и сколько нужно сдать помимо денег/палок/камней. */
export const constructionToolRequirementValidator = v.object({
  label: v.string(),
  itemTypes: v.array(v.string()),
  count: v.number(),
});
export type ConstructionToolRequirement = Infer<typeof constructionToolRequirementValidator>;

export const constructionContributionValidator = v.object({
  playerId: v.string(),
  name: v.string(),
  sticks: v.number(),
  stones: v.number(),
  gold: v.number(),
  /** Сданные предметы по требованию (молотки/ножи/верёвки): itemType → количество. */
  tools: v.optional(v.record(v.string(), v.number())),
});
export type ConstructionContribution = Infer<typeof constructionContributionValidator>;

export const constructionSiteValidator = v.object({
  id: v.string(),
  kind: v.string(),
  name: v.string(),
  ownerId: v.optional(v.string()),
  x: v.number(),
  y: v.number(),
  width: v.number(),
  height: v.number(),
  status: v.union(v.literal('building'), v.literal('completed')),
  cost: v.number(),
  durationMs: v.number(),
  storage: constructionStorageValidator,
  contributions: v.array(constructionContributionValidator),
  progressMs: v.number(),
  /** Сколько золота уже перечислено в казну с этой стройки (10% от принятого золота). */
  treasuryTaxGold: v.optional(v.number()),
  lastTickAt: v.optional(v.number()),
  startedAt: v.optional(v.number()),
  completedAt: v.optional(v.number()),
  carryMs: v.optional(v.number()),
  /** Предметы, которые нужно сдать стройке помимо денег/палок/камней (молотки, ножи, верёвки). */
  toolsRequired: v.optional(v.array(constructionToolRequirementValidator)),
  /** Сданные предметы: itemType → количество (все сданные, включая сверх required). */
  toolsDelivered: v.optional(v.record(v.string(), v.number())),
});
export type ConstructionSite = Infer<typeof constructionSiteValidator>;

export interface ConstructionPlayer {
  id: string;
  name?: string;
}

export interface ConstructionOffer {
  sticks?: number;
  stones?: number;
  gold?: number;
}

export interface ConstructionDepositSuccess {
  ok: true;
  accepted: ConstructionStorage;
  returned: ConstructionStorage;
  message: string;
  /** 10% от принятого золота, причитающиеся в казну (начисление по накопительному итогу). */
  tax: number;
}

export interface ConstructionDepositFailure {
  ok: false;
  error: string;
}

export type ConstructionDepositResult = ConstructionDepositSuccess | ConstructionDepositFailure;

export function createTownHallSite(): ConstructionSite {
  return {
    id: TOWN_HALL_ID,
    kind: 'town_hall',
    name: TOWN_HALL_NAME,
    x: TOWN_HALL_RECT.x,
    y: TOWN_HALL_RECT.y,
    width: TOWN_HALL_RECT.width,
    height: TOWN_HALL_RECT.height,
    status: 'building',
    cost: TOWN_HALL_COST,
    durationMs: CONSTRUCTION_BASE_DURATION_MS,
    treasuryTaxGold: 0,
    storage: { sticks: 0, stones: 0, gold: 0 },
    contributions: [],
    progressMs: 0,
    carryMs: 0,
    toolsRequired: TOWN_HALL_TOOLS_REQUIRED.map((r) => ({ ...r, itemTypes: [...r.itemTypes] })),
    toolsDelivered: {},
  };
}

/** Доли ресурсов: 25% стоимости каждого типа / стоимость предмета. Для 5000 — 125 палок и 125 камней. */
export function resourceQuotasForCost(cost: number): { sticks: number; stones: number } {
  return {
    sticks: Math.floor((cost * CONSTRUCTION_RESOURCE_SHARE) / CONSTRUCTION_STICK_VALUE),
    stones: Math.floor((cost * CONSTRUCTION_RESOURCE_SHARE) / CONSTRUCTION_STONE_VALUE),
  };
}

export function constructionAcceptedTotals(site: ConstructionSite): ConstructionStorage {
  const totals: ConstructionStorage = { sticks: 0, stones: 0, gold: 0 };
  for (const c of site.contributions) {
    totals.sticks += c.sticks;
    totals.stones += c.stones;
    totals.gold += c.gold;
  }
  return totals;
}

/** Стоимость единицы предметного требования — минимальная среди допустимых типов
 *  (hammer_1=80, knife_1=40, верёвка=30). Владелец 29.12.2026: требуемый инвентарь
 *  входит в цену стройки и вычитается из доли золота, чтобы не завышать цену. */
export function constructionToolUnitValue(req: ConstructionToolRequirement): number {
  const values = req.itemTypes
    .map((t) => getItemType(t)?.value ?? 0)
    .filter((v) => v > 0);
  return values.length > 0 ? Math.min(...values) : 0;
}

/** Стоимость всех предметных требований стройки (номинал по минимальному тарифу). */
export function constructionToolsValue(site: ConstructionSite): number {
  return (site.toolsRequired ?? []).reduce(
    (sum, req) => sum + constructionToolUnitValue(req) * req.count,
    0,
  );
}

/** Денежно-ресурсная часть цены: цена минус номинал требуемых предметов. */
export function constructionPayableValue(site: ConstructionSite): number {
  return Math.max(0, site.cost - constructionToolsValue(site));
}

/** Сколько ещё стоимости (в золотом эквиваленте) можно внести в склад/стройку.
 *  Предметы из toolsRequired уже зачтены в цену (constructionPayableValue). */
export function constructionCapacityLeft(site: ConstructionSite): number {
  const t = constructionAcceptedTotals(site);
  const acceptedValue =
    t.sticks * CONSTRUCTION_STICK_VALUE + t.stones * CONSTRUCTION_STONE_VALUE + t.gold;
  return Math.max(0, constructionPayableValue(site) - acceptedValue);
}

export function constructionProgressRatio(site: ConstructionSite): number {
  if (site.durationMs <= 0) return 1;
  return Math.max(0, Math.min(1, site.progressMs / site.durationMs));
}

export function constructionPercent(site: ConstructionSite): number {
  return Math.floor(constructionProgressRatio(site) * 100 + 1e-9);
}

/** Статус одного предметного требования: сколько нужно и сколько уже сдано (по всем допустимым типам). */
export interface ConstructionToolStatus {
  label: string;
  itemTypes: string[];
  need: number;
  have: number;
}

/** Статус предметных требований стройки (молотки/ножи/верёвки). Пусто, если требований нет. */
export function constructionToolsStatus(site: ConstructionSite): ConstructionToolStatus[] {
  const delivered = site.toolsDelivered ?? {};
  return (site.toolsRequired ?? []).map((req) => ({
    label: req.label,
    itemTypes: req.itemTypes,
    need: req.count,
    have: req.itemTypes.reduce((n, t) => n + (delivered[t] ?? 0), 0),
  }));
}

/** Все предметные требования сданы (или их нет). */
export function constructionToolsSatisfied(site: ConstructionSite): boolean {
  return constructionToolsStatus(site).every((r) => r.have >= r.need);
}

/** Чего ещё не хватает из предметов: «молоток 1 из 3, нож 0 из 1»; пустая строка — всё сдано. */
export function constructionToolsMissingText(site: ConstructionSite, lang: Locale = currentLocale()): string {
  return constructionToolsStatus(site)
    .filter((r) => r.have < r.need)
    .map((r) => stFor(lang, '{label} {have} из {need}', { label: stFor(lang, r.label), have: r.have, need: r.need }))
    .join(', ');
}

export function isConstructionCompleted(site: ConstructionSite): boolean {
  if (site.status === 'completed') return true;
  return site.progressMs >= site.durationMs && constructionToolsSatisfied(site);
}

/** Частная стройка — только владелец; общественная (`ownerId` не задан) — любой игрок. */
export function canContributeToConstruction(site: ConstructionSite, playerId: string): boolean {
  if (isConstructionCompleted(site)) return false;
  return site.ownerId === undefined || site.ownerId === playerId;
}

/** Занята ли клетка фундаментом/стройплощадкой (блокер для движения). */
export function isConstructionTileBlocked(
  sites: readonly ConstructionSite[] | undefined,
  tileX: number,
  tileY: number,
): boolean {
  if (!sites) return false;
  for (const site of sites) {
    // Мельница (24.12.2026): контур 6×6 не блокируем — корпус ветряка уже имеет свои
    // коллайдеры в objmap, а у подножья только пропсы на траве. Блокировка 6×6 отрезала
    // каменоломню (x0..4, y37..41) от остальной карты — проход снова открыт.
    if (site.kind === 'mill') continue;
    if (
      tileX >= site.x &&
      tileX < site.x + site.width &&
      tileY >= site.y &&
      tileY < site.y + site.height
    ) {
      return true;
    }
  }
  return false;
}

/** Все тайлы вокруг стройки с юга, запада и востока (север закрыт лесом/зданием). */
export function constructionInteractionTiles(
  site: Pick<ConstructionSite, 'x' | 'y' | 'width' | 'height'>,
): { x: number; y: number }[] {
  const tiles: { x: number; y: number }[] = [];
  for (let y = site.y; y <= site.y + site.height; y++) {
    tiles.push({ x: site.x - 1, y });
    tiles.push({ x: site.x + site.width, y });
  }
  for (let x = site.x; x < site.x + site.width; x++) {
    tiles.push({ x, y: site.y + site.height });
  }
  return tiles;
}

/** Ближайший к игроку свободный тайл кольца стройки (не занятый доской, пока она есть). */
export function constructionApproachTile(
  site: Pick<ConstructionSite, 'x' | 'y' | 'width' | 'height'>,
  from: { x: number; y: number },
  townHallCompleted = false,
): { x: number; y: number } {
  const ring = constructionInteractionTiles(site);
  const free = ring.filter((t) => !isStaticBoardTileBlocked(t.x, t.y, townHallCompleted));
  const tiles = free.length > 0 ? free : ring;
  return tiles.reduce((best, t) => {
    const d = (t.x - from.x) ** 2 + (t.y - from.y) ** 2;
    const bestD = (best.x - from.x) ** 2 + (best.y - from.y) ** 2;
    return d < bestD ? t : best;
  });
}

/** Стоит ли игрок на одном из тайлов взаимодействия со стройкой (юг/запад/восток). */
export function isOnConstructionInteraction(
  pos: { x: number; y: number },
  site: Pick<ConstructionSite, 'x' | 'y' | 'width' | 'height'>,
): boolean {
  const tx = Math.floor(pos.x);
  const ty = Math.floor(pos.y);
  return constructionInteractionTiles(site).some((t) => t.x === tx && t.y === ty);
}

/**
 * Достроенная доска или мельница перестаёт быть стройплощадкой: у неё есть
 * собственный функционал (доска — BoardPanel, мельница — MillPanel), и панель
 * стройки с прогрессом и вкладами для неё больше не показывается и не открывается.
 */
export function isCompletedFunctionalSite(site: { kind?: string; status?: string }): boolean {
  return site.status === 'completed' && (site.kind === 'board' || site.kind === 'mill');
}

/** Работа в мс прогресса за один предмет/монету (без множителя скорости). */
export function workMsPerUnit(site: ConstructionSite, value: number): number {
  // Работа считается по оплачиваемой части цены (цена минус номинал предметов):
  // 30 минут при полной оплате деньгами и без ускорения; сданные предметы — оплата, не работа.
  const base = constructionPayableValue(site);
  if (base <= 0) return 0;
  return (value / base) * site.durationMs;
}

function completeConstruction(site: ConstructionSite, now: number): void {
  site.progressMs = site.durationMs;
  site.status = 'completed';
  site.completedAt = now;
  site.carryMs = 0;
}

/**
 * Работы выполнены (progressMs = durationMs); завершаем стройку, только если сданы все
 * предметные требования (молотки/ножи/верёвки). Пока предметов не хватает — стройка стоит
 * на 100% и ждёт (status остаётся building).
 */
function completeIfToolsReady(site: ConstructionSite, now: number): boolean {
  if (site.progressMs < site.durationMs - 1e-6) return false;
  if (site.progressMs > site.durationMs) site.progressMs = site.durationMs;
  if (!constructionToolsSatisfied(site)) return false;
  completeConstruction(site, now);
  return true;
}

/**
 * Продвинуть стройку до момента `now`. Мутирует site.
 * Таймер идёт только пока в складе есть что расходовать: сначала палки, потом камни, потом деньги.
 * Пауза (пустой склад) время не накапливает.
 */
export function tickConstruction(site: ConstructionSite, now: number): void {
  if (site.status === 'completed') return;
  if (site.lastTickAt === undefined) {
    site.lastTickAt = now;
    site.carryMs = 0;
    return;
  }
  let delta = now - site.lastTickAt;
  site.lastTickAt = now;
  if (delta <= 0) return;
  if (site.progressMs >= site.durationMs) {
    // Работы выполнены; стройка закрывается только когда сданы предметные требования.
    if (constructionToolsSatisfied(site)) completeConstruction(site, now);
    return;
  }

  let timeLeft = delta + (site.carryMs ?? 0);
  site.carryMs = 0;

  const phases: Array<{
    key: 'sticks' | 'stones' | 'gold';
    value: number;
    resource: boolean;
  }> = [
    { key: 'sticks', value: CONSTRUCTION_STICK_VALUE, resource: true },
    { key: 'stones', value: CONSTRUCTION_STONE_VALUE, resource: true },
    { key: 'gold', value: 1, resource: false },
  ];

  for (const phase of phases) {
    if (timeLeft <= 0) break;
    let items = site.storage[phase.key];
    if (items <= 0) continue;

    const workPerItem = workMsPerUnit(site, phase.value);
    if (workPerItem <= 0) continue;
    const realPerItem = phase.resource ? workPerItem / CONSTRUCTION_RESOURCE_SPEED : workPerItem;

    if (timeLeft < realPerItem) {
      site.carryMs = timeLeft;
      timeLeft = 0;
      break;
    }

    let maxByProgress = Math.max(
      0,
      Math.floor((site.durationMs - site.progressMs) / workPerItem + 1e-9),
    );
    // Последняя единица склада при дробном остатке прогресса (например, после
    // округления миграции/пересчёта): остаток < workPerItem, но > 0 — доедаем её,
    // иначе стройка залипает на 99% с 1 золотым (29.12.2026).
    if (maxByProgress === 0 && items > 0 && site.progressMs < site.durationMs - 1e-6) {
      maxByProgress = 1;
    }
    const n = Math.min(items, Math.floor(timeLeft / realPerItem), maxByProgress);
    if (n > 0) {
      site.storage[phase.key] = items - n;
      items -= n;
      site.progressMs += n * workPerItem;
      timeLeft -= n * realPerItem;
    }

    if (completeIfToolsReady(site, now)) return;

    if (items > 0) {
      // Закончилось время тика (или упёрлись в прогресс) — остаток переносим на следующий тик.
      site.carryMs = Math.max(0, timeLeft);
      timeLeft = 0;
      break;
    }
  }

  // Если после всех фаз в складе пусто, остаток времени не копим (пауза).
  if (site.storage.sticks <= 0 && site.storage.stones <= 0 && site.storage.gold <= 0) {
    site.carryMs = 0;
  }
  completeIfToolsReady(site, now);
}

export function advanceConstructions(sites: readonly ConstructionSite[] | undefined, now: number): void {
  if (!sites) return;
  for (const site of sites) tickConstruction(site, now);
}

function describeStorage(n: ConstructionStorage, lang: Locale = currentLocale()): string {
  const parts: string[] = [];
  if (n.sticks > 0) parts.push(stFor(lang, 'палок {n}', { n: n.sticks }));
  if (n.stones > 0) parts.push(stFor(lang, 'камней {n}', { n: n.stones }));
  if (n.gold > 0) parts.push(stFor(lang, 'золота {n}', { n: n.gold }));
  return parts.join(', ');
}

const OFFER_LABELS: Record<keyof ConstructionStorage, string> = {
  sticks: 'Палок',
  stones: 'Камней',
  gold: 'Золота',
};

const NOMINAL_LABELS: Record<keyof ConstructionStorage, string> = {
  sticks: 'Палки',
  stones: 'Камни',
  gold: 'Золото',
};

/** «Палок столько нет: просил 105, а у тебя 40 — забрали 40» по каждому нехватившему ресурсу. */
function shortfallMessage(
  requested: ConstructionStorage,
  available: ConstructionStorage,
  accepted: ConstructionStorage,
  lang: Locale = currentLocale(),
): string {
  const parts: string[] = [];
  for (const key of ['sticks', 'stones', 'gold'] as const) {
    if (requested[key] > available[key]) {
      parts.push(
        stFor(lang, '{offer} столько нет: просил {req}, а у тебя {avail} — забрали {acc}', {
          offer: stFor(lang, OFFER_LABELS[key]),
          req: requested[key],
          avail: available[key],
          acc: accepted[key],
        }),
      );
    }
  }
  return parts.join('. ');
}

function depositMessage(
  accepted: ConstructionStorage,
  returned: ConstructionStorage,
  shortfall = '',
  returnNote = '',
  lang: Locale = currentLocale(),
): string {
  let msg = stFor(lang, 'Принято: {what}', { what: describeStorage(accepted, lang) });
  const ret = describeStorage(returned, lang);
  if (ret.length > 0) {
    msg += stFor(lang, '. Возвращено: {ret} — {note}', {
      ret,
      note: returnNote || stFor(lang, 'больше в склад не помещается'),
    });
  }
  if (shortfall) msg = `${shortfall}. ${msg}`;
  return msg;
}

function sanitizeOffer(offer: ConstructionOffer): { ok: true; value: ConstructionStorage } | { ok: false; error: string } {
  const values: ConstructionStorage = {
    sticks: offer.sticks ?? 0,
    stones: offer.stones ?? 0,
    gold: offer.gold ?? 0,
  };
  for (const key of ['sticks', 'stones', 'gold'] as const) {
    const n = values[key];
    if (typeof n !== 'number' || !Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
      return { ok: false, error: st('Некорректное количество вклада') };
    }
  }
  if (values.sticks + values.stones + values.gold <= 0) {
    return { ok: false, error: st('Нечего вносить') };
  }
  return { ok: true, value: values };
}

/**
 * Внести ресурсы/деньги в строительный склад. Лишнее не блокирует транзакцию:
 * принимаем сколько помещается, остальное возвращаем с понятным сообщением.
 * Если передан `available` (что реально есть у игрока) и он просит больше,
 * чем у него есть, — забираем всё, что есть, и пишем об этом в сообщении
 * («Палок столько нет: просил 105, а у тебя 40 — забрали 40»).
 */
export function depositConstruction(
  site: ConstructionSite,
  player: ConstructionPlayer,
  offer: ConstructionOffer,
  now: number,
  available?: ConstructionStorage,
  lang: Locale = currentLocale(),
): ConstructionDepositResult {
  if (isConstructionCompleted(site)) {
    return { ok: false, error: stFor(lang, 'Строительство уже завершено') };
  }
  if (!canContributeToConstruction(site, player.id)) {
    return { ok: false, error: stFor(lang, 'В частную стройку может вносить только владелец') };
  }
  const clean = sanitizeOffer(offer);
  if (!clean.ok) return clean;
  const requested = clean.value;
  const normalize = (n: number | undefined): number =>
    typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  const have: ConstructionStorage = available
    ? { sticks: normalize(available.sticks), stones: normalize(available.stones), gold: normalize(available.gold) }
    : requested;
  const offered: ConstructionStorage = {
    sticks: Math.min(requested.sticks, have.sticks),
    stones: Math.min(requested.stones, have.stones),
    gold: Math.min(requested.gold, have.gold),
  };
  if (offered.sticks + offered.stones + offered.gold <= 0) {
    const missing = (['sticks', 'stones', 'gold'] as const)
      .filter((key) => requested[key] > have[key])
      .map((key) =>
        stFor(lang, '{offer} столько нет (просил {req}, а у тебя {have})', {
          offer: stFor(lang, OFFER_LABELS[key]),
          req: requested[key],
          have: have[key],
        }),
      )
      .join('; ');
    return {
      ok: false,
      error: missing ? stFor(lang, '{missing} — вносить нечего', { missing }) : stFor(lang, 'Нечего вносить'),
    };
  }

  tickConstruction(site, now);
  if (isConstructionCompleted(site)) {
    return { ok: false, error: stFor(lang, 'Строительство уже завершено') };
  }

  const quotas = resourceQuotasForCost(site.cost);
  const acceptedTotals = constructionAcceptedTotals(site);
  let capacity = constructionCapacityLeft(site);

  const accepted: ConstructionStorage = { sticks: 0, stones: 0, gold: 0 };

  const stickQuotaLeft = Math.max(0, quotas.sticks - acceptedTotals.sticks);
  accepted.sticks = Math.min(
    offered.sticks,
    stickQuotaLeft,
    Math.floor(capacity / CONSTRUCTION_STICK_VALUE),
  );
  capacity -= accepted.sticks * CONSTRUCTION_STICK_VALUE;

  const stoneQuotaLeft = Math.max(0, quotas.stones - acceptedTotals.stones);
  accepted.stones = Math.min(
    offered.stones,
    stoneQuotaLeft,
    Math.floor(capacity / CONSTRUCTION_STONE_VALUE),
  );
  capacity -= accepted.stones * CONSTRUCTION_STONE_VALUE;

  accepted.gold = Math.min(offered.gold, capacity);

  const acceptedValue =
    accepted.sticks * CONSTRUCTION_STICK_VALUE +
    accepted.stones * CONSTRUCTION_STONE_VALUE +
    accepted.gold;
  if (acceptedValue <= 0) {
    if (capacity <= 0) {
      const missingTools = constructionToolsMissingText(site, lang);
      if (missingTools) {
        return {
          ok: false,
          error: stFor(
            lang,
            'Стройка обеспечена деньгами и материалами, но ждёт предметы: {tools}. Внеси их вкладом items (build_deposit).',
            { tools: missingTools },
          ),
        };
      }
      return { ok: false, error: stFor(lang, 'Стройка уже полностью обеспечена — вносить больше нечего') };
    }
    // Квота ресурса набрана (например, все 125 палок уже внесены) — говорим прямо об этом и
    // подсказываем, что стройке ещё нужно. Раньше было «не хватает места», и агенты решали
    // «склад полон» и бросали помогать, хотя камни и золото ещё принимаются (26.12.2026).
    const reasons: string[] = [];
    for (const key of ['sticks', 'stones'] as const) {
      if (offered[key] <= 0) continue;
      const total = acceptedTotals[key];
      const quota = quotas[key];
      if (total >= quota) {
        reasons.push(
          stFor(lang, '{nominal} не приняты: квота {offer} уже набрана ({total} из {quota})', {
            nominal: stFor(lang, NOMINAL_LABELS[key]),
            offer: stFor(lang, OFFER_LABELS[key]).toLowerCase(),
            total,
            quota,
          }),
        );
      } else {
        reasons.push(
          stFor(lang, '{nominal} не приняты: больше в склад не помещается', {
            nominal: stFor(lang, NOMINAL_LABELS[key]),
          }),
        );
      }
    }
    const whatLeft: string[] = [];
    const sticksLeft = Math.max(0, quotas.sticks - acceptedTotals.sticks);
    const stonesLeft = Math.max(0, quotas.stones - acceptedTotals.stones);
    if (sticksLeft > 0) whatLeft.push(stFor(lang, 'палки (до {n} шт.)', { n: sticksLeft }));
    if (stonesLeft > 0) whatLeft.push(stFor(lang, 'камни (до {n} шт.)', { n: stonesLeft }));
    if (capacity > 0) whatLeft.push(stFor(lang, 'золото (до {n})', { n: capacity }));
    const head = reasons.length > 0 ? reasons.join('; ') : stFor(lang, 'Вклад не принят');
    return {
      ok: false,
      error: whatLeft.length > 0
        ? stFor(lang, '{head}. Стройке ещё нужно: {what}.', { head, what: whatLeft.join(', ') })
        : `${head}.`,
    };
  }

  const returned: ConstructionStorage = {
    sticks: offered.sticks - accepted.sticks,
    stones: offered.stones - accepted.stones,
    gold: offered.gold - accepted.gold,
  };

  site.storage.sticks += accepted.sticks;
  site.storage.stones += accepted.stones;
  site.storage.gold += accepted.gold;

  const totalGoldAfter = acceptedTotals.gold + accepted.gold;
  const taxDue = Math.floor(totalGoldAfter * CONSTRUCTION_GOLD_TAX_RATE);
  const baselineTax = Math.floor(acceptedTotals.gold * CONSTRUCTION_GOLD_TAX_RATE);
  const taxPaid = site.treasuryTaxGold ?? baselineTax;
  const tax = Math.max(0, taxDue - taxPaid);
  if (tax > 0) site.treasuryTaxGold = taxPaid + tax;

  const existing = site.contributions.find((c) => c.playerId === player.id);
  if (existing) {
    existing.sticks += accepted.sticks;
    existing.stones += accepted.stones;
    existing.gold += accepted.gold;
    if (player.name) existing.name = player.name;
  } else {
    site.contributions.push({
      playerId: player.id,
      name: player.name ?? player.id,
      sticks: accepted.sticks,
      stones: accepted.stones,
      gold: accepted.gold,
    });
  }
  if (site.startedAt === undefined) site.startedAt = now;

  const returnNotes: string[] = [];
  for (const key of ['sticks', 'stones'] as const) {
    if (returned[key] > 0) {
      const total = acceptedTotals[key] + accepted[key];
      if (total >= quotas[key]) {
        returnNotes.push(
          stFor(lang, 'квота {offer} уже набрана ({total} из {quota})', {
            offer: stFor(lang, OFFER_LABELS[key]).toLowerCase(),
            total,
            quota: quotas[key],
          }),
        );
      }
    }
  }
  const returnNote = returnNotes.length > 0 ? returnNotes.join('; ') : '';
  const shortfall = available ? shortfallMessage(requested, have, accepted, lang) : '';
  return {
    ok: true,
    accepted,
    returned,
    message: depositMessage(accepted, returned, shortfall, returnNote, lang),
    tax,
  };
}

// ── Предметные требования стройки (молотки/ножи/верёвки; владелец, 27.12.2026) ──────────

export interface ConstructionToolOfferItem {
  itemType: string;
  count: number;
}

export interface ConstructionToolsDepositSuccess {
  ok: true;
  accepted: { itemType: string; count: number }[];
  message: string;
}

export interface ConstructionToolsDepositFailure {
  ok: false;
  error: string;
}

export type ConstructionToolsDepositResult = ConstructionToolsDepositSuccess | ConstructionToolsDepositFailure;

/**
 * Сдать стройке предметы из `toolsRequired` (молотки/ножи/верёвки).
 * Атомарно: сначала вся валидация, потом мутация. `available` — сколько предметов
 * данного типа реально есть у игрока (по инвентарю); больше, чем нужно стройке, не берём.
 * Если работы уже на 100% и после этого вклада все предметы сданы — стройка завершается.
 */
export function depositConstructionTools(
  site: ConstructionSite,
  player: ConstructionPlayer,
  offered: ConstructionToolOfferItem[],
  now: number,
  available: Record<string, number>,
  lang: Locale = currentLocale(),
): ConstructionToolsDepositResult {
  if (isConstructionCompleted(site)) return { ok: false, error: stFor(lang, 'Строительство уже завершено') };
  if (!canContributeToConstruction(site, player.id)) {
    return { ok: false, error: stFor(lang, 'В частную стройку может вносить только владелец') };
  }
  const reqs = site.toolsRequired ?? [];
  if (reqs.length === 0) {
    return { ok: false, error: stFor(lang, 'Эта стройка не принимает предметы — только палки, камни или золото') };
  }

  const wanted = new Map<string, number>();
  for (const o of offered) {
    const itemType = typeof o?.itemType === 'string' ? o.itemType : '';
    const count = typeof o?.count === 'number' && Number.isFinite(o.count) ? Math.floor(o.count) : 0;
    if (!itemType || count <= 0) continue;
    wanted.set(itemType, (wanted.get(itemType) ?? 0) + count);
  }
  if (wanted.size === 0) {
    return { ok: false, error: stFor(lang, 'Нечего сдавать: укажи items: [{"itemType":"…","count":N}]') };
  }

  const status = constructionToolsStatus(site);
  const remainingByLabel = new Map<string, number>();
  for (const s of status) remainingByLabel.set(s.label, Math.max(0, s.need - s.have));

  for (const [itemType] of wanted) {
    const req = reqs.find((r) => r.itemTypes.includes(itemType));
    if (!req) {
      const labels = reqs.map((r) => stFor(lang, r.label)).join(', ');
      return {
        ok: false,
        error: stFor(lang, 'Стройке нужно другое: {labels} (принимаются: {types})', {
          labels,
          types: reqs.flatMap((r) => r.itemTypes).join(', '),
        }),
      };
    }
  }

  const accepted = new Map<string, number>();
  for (const [itemType, count] of wanted) {
    const req = reqs.find((r) => r.itemTypes.includes(itemType))!;
    const rem = remainingByLabel.get(req.label) ?? 0;
    if (rem <= 0) continue;
    const have = Math.max(0, Math.floor(available[itemType] ?? 0));
    const take = Math.min(count, rem, have);
    if (take > 0) {
      accepted.set(itemType, take);
      remainingByLabel.set(req.label, rem - take);
    }
  }

  const acceptedList = Array.from(accepted.entries()).map(([itemType, count]) => ({ itemType, count }));
  if (acceptedList.length === 0) {
    const full: string[] = [];
    const noStock: string[] = [];
    for (const [itemType] of wanted) {
      const req = reqs.find((r) => r.itemTypes.includes(itemType))!;
      if ((remainingByLabel.get(req.label) ?? 0) <= 0) full.push(stFor(lang, req.label));
      else noStock.push(itemTypeName(itemType, lang));
    }
    const parts: string[] = [];
    if (full.length > 0) parts.push(stFor(lang, '{full} — уже сдано', { full: Array.from(new Set(full)).join(', ') }));
    if (noStock.length > 0) parts.push(stFor(lang, '{nos} нет в инвентаре', { nos: noStock.join(', ') }));
    return {
      ok: false,
      error: stFor(lang, 'Вклад не принят: {parts}', { parts: parts.join('; ') || stFor(lang, 'нечего сдавать') }),
    };
  }

  const delivered = site.toolsDelivered ?? {};
  for (const a of acceptedList) delivered[a.itemType] = (delivered[a.itemType] ?? 0) + a.count;
  site.toolsDelivered = delivered;
  if (site.startedAt === undefined) site.startedAt = now;


  // Журнал вкладов: фиксируем сданные предметы за игроком (для публичного списка).
  const contribution = site.contributions.find((c) => c.playerId === player.id);
  if (contribution) {
    const tools = { ...(contribution.tools ?? {}) };
    for (const a of acceptedList) tools[a.itemType] = (tools[a.itemType] ?? 0) + a.count;
    contribution.tools = tools;
    if (player.name) contribution.name = player.name;
  } else {
    const tools: Record<string, number> = {};
    for (const a of acceptedList) tools[a.itemType] = (tools[a.itemType] ?? 0) + a.count;
    site.contributions.push({
      playerId: player.id,
      name: player.name ?? player.id,
      sticks: 0,
      stones: 0,
      gold: 0,
      tools,
    });
  }

  const finished = completeIfToolsReady(site, now);
  const acceptedText = acceptedList
    .map((a) => `${itemTypeName(a.itemType, lang)} ×${a.count}`)
    .join(', ');
  if (finished) {
    return {
      ok: true,
      accepted: acceptedList,
      message: stFor(lang, 'Сдано: {accepted}. Все предметы на месте — стройка завершена!', { accepted: acceptedText }),
    };
  }
  const left = constructionToolsMissingText(site, lang);
  return {
    ok: true,
    accepted: acceptedList,
    message: stFor(lang, 'Сдано: {accepted}. {left}', {
      accepted: acceptedText,
      left: left ? stFor(lang, 'Стройке ещё нужны: {left}.', { left }) : stFor(lang, 'Предметы собраны полностью.'),
    }),
  };
}

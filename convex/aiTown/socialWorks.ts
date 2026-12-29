import { Infer, v } from 'convex/values';
import {
  CONSTRUCTION_BASE_DURATION_MS,
  ConstructionSite,
  constructionStorageValidator,
  constructionContributionValidator,
  constructionAcceptedTotals,
  constructionCapacityLeft,
  constructionSiteValidator,
  type ConstructionToolRequirement,
} from './construction';
import { st } from '../i18n/server';

// ── Mill restoration site ──────────────────────────────────────────────────

/** Стоимость восстановления сломанной мельницы (владелец, 28.12.2026). */
export const MILL_RESTORE_COST = 500;

/** Инструментальные требования восстановления: один молоток (любого грейда). */
export const MILL_RESTORE_TOOLS: ConstructionToolRequirement[] = [
  { label: 'молоток', itemTypes: ['hammer_1', 'hammer_2'], count: 1 },
];

/** Создать стройплощадку восстановления мельницы. */
export function createMillRestoreSite(now: number): ConstructionSite {
  const id = `mill_restore_${now}`;
  const toolsRequired = MILL_RESTORE_TOOLS.map((r) => ({
    ...r,
    label: st(r.label),
    itemTypes: [...r.itemTypes],
  }));
  return {
    id,
    kind: 'mill',
    name: st('Восстановление мельницы'),
    x: 2,
    y: 28,
    width: 6,
    height: 6,
    status: 'building',
    cost: MILL_RESTORE_COST,
    durationMs: CONSTRUCTION_BASE_DURATION_MS,
    storage: { sticks: 0, stones: 0, gold: 0 },
    contributions: [],
    progressMs: 0,
    treasuryTaxGold: 0,
    toolsRequired,
    toolsDelivered: {},
  };
}

// ── Social work site definitions ──────────────────────────────────────────

/** Общественные стройки: доски объявлений (победа механики boards) + восстановление ветряной мельницы. */
export const SOCIAL_WORKS: ReadonlyArray<{
  id: string;
  kind: 'board' | 'mill';
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  cost: number;
  /** Предметные требования (владелец, 27.12.2026): доски — ножи, мельница — верёвки. */
  toolsRequired?: ConstructionToolRequirement[];
}> = [
  {
    id: 'social_board_west',
    kind: 'board',
    name: 'Доска объявлений (запад)',
    x: 10,
    y: 35,
    width: 1,
    height: 1,
    cost: 500,
    toolsRequired: [{ label: 'нож', itemTypes: ['stone_knife_1', 'stone_knife_2'], count: 1 }],
  },
  {
    id: 'social_board_south',
    kind: 'board',
    name: 'Доска объявлений (юг)',
    x: 52,
    y: 38,
    width: 1,
    height: 1,
    cost: 500,
    toolsRequired: [{ label: 'нож', itemTypes: ['stone_knife_1', 'stone_knife_2'], count: 1 }],
  },
  {
    id: 'social_mill',
    kind: 'mill',
    name: 'Ветряная мельница',
    x: 2,
    y: 28,
    width: 6,
    height: 6,
    cost: 2500,
    toolsRequired: [{ label: 'верёвка', itemTypes: ['rope'], count: 5 }],
  },
];

/** Social work site definitions filtered by mechanic ('boards' or 'mill'). */
export function socialWorkSitesForMechanic(
  mechanic: 'boards',
): ReadonlyArray<{
  id: string;
  kind: 'board';
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  cost: number;
  toolsRequired?: ConstructionToolRequirement[];
}>;
export function socialWorkSitesForMechanic(
  mechanic: 'mill',
): ReadonlyArray<{
  id: string;
  kind: 'mill';
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  cost: number;
  toolsRequired?: ConstructionToolRequirement[];
}>;
export function socialWorkSitesForMechanic(
  mechanic: 'boards' | 'mill',
): ReadonlyArray<
  | { id: string; kind: 'board'; name: string; x: number; y: number; width: number; height: number; cost: number; toolsRequired?: ConstructionToolRequirement[] }
  | { id: string; kind: 'mill'; name: string; x: number; y: number; width: number; height: number; cost: number; toolsRequired?: ConstructionToolRequirement[] }
> {
  if (mechanic === 'boards') {
    return SOCIAL_WORKS.filter((s) => s.kind === 'board');
  }
  if (mechanic === 'mill') {
    return SOCIAL_WORKS.filter((s) => s.kind === 'mill');
  }
  return [];
}

/** Create a ConstructionSite from a social work site definition. */
export function createSocialWorkSite(def: (typeof SOCIAL_WORKS)[number]): ConstructionSite {
  return {
    id: def.id,
    kind: def.kind,
    name: st(def.name),
    x: def.x,
    y: def.y,
    width: def.width,
    height: def.height,
    status: 'building',
    cost: def.cost,
    durationMs: CONSTRUCTION_BASE_DURATION_MS,
    storage: { sticks: 0, stones: 0, gold: 0 },
    contributions: [],
    progressMs: 0,
    treasuryTaxGold: 0,
    toolsRequired: (def.toolsRequired ?? []).map((r) => ({ ...r, label: st(r.label), itemTypes: [...r.itemTypes] })),
    toolsDelivered: {},
  };
}

/** Map a social work site id → board GameId. */
const BOARD_MAP: Record<string, string> = {
  social_board_west: 'board:2',
  social_board_south: 'board:3',
};

/** Return the board id for a social work site, or undefined if not a board site. */
export function boardIdForWorkId(workId: string): string | undefined {
  return BOARD_MAP[workId];
}

// ── Treasury helpers ──────────────────────────────────────────────────────

/** Validate a social work site id. */
const SOCIAL_WORK_ID_SET = new Set(SOCIAL_WORKS.map((s) => s.id));

/** Check if an id belongs to a social work site. */
export function isSocialWorkId(id: string): boolean {
  return SOCIAL_WORK_ID_SET.has(id);
}

/**
 * Compute how much the treasury can pay for a site.
 * Returns min(remaining cost, council gold). Never negative.
 */
export function treasuryGoldToPay(site: ConstructionSite, councilGold: number): number {
  // Цена к оплате золотом — за вычетом номинала требуемых предметов (они входят в цену).
  const remaining = constructionCapacityLeft(site);
  return Math.min(Math.max(0, remaining), Math.max(0, Math.floor(councilGold)));
}

/**
 * Treasury contribution: plain gold-only, no 10% tax.
 * Returns mutated site, gold spent, and remaining council balance.
 * Idempotent at 0 or fully paid.
 */
export function applyTreasuryPayment(
  site: ConstructionSite,
  councilGold: number,
  now: number,
): { site: ConstructionSite; spentGold: number; remainingCouncilGold: number } {
  const remainingCost = constructionCapacityLeft(site);
  if (remainingCost <= 0) {
    return { site, spentGold: 0, remainingCouncilGold: councilGold };
  }

  const toPay = Math.min(remainingCost, Math.max(0, Math.floor(councilGold)));
  if (toPay <= 0) {
    return { site, spentGold: 0, remainingCouncilGold: councilGold };
  }

  const contribution = {
    playerId: 'treasury',
    name: st('Казна'),
    sticks: 0,
    stones: 0,
    gold: toPay,
  } satisfies Infer<typeof constructionContributionValidator>;

  // Direct append — no tax, no quota limits
  const existing = site.contributions.find((c: { playerId: string }) => c.playerId === 'treasury');
  if (existing) {
    existing.gold += toPay;
  } else {
    site.contributions.push(contribution);
  }

  site.storage.gold += toPay;

  if (site.startedAt === undefined) {
    site.startedAt = now;
  }

  return { site, spentGold: toPay, remainingCouncilGold: councilGold - toPay };
}

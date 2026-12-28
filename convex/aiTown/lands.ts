import { Infer, v } from 'convex/values';
import { currentLocale, lookupMessage, t, type Locale } from '../i18n';
import { st, stFor } from '../i18n/server';
import { houseFeatureValidator } from './house';
import {
  CONSTRUCTION_BASE_DURATION_MS,
  CONSTRUCTION_RESOURCE_SPEED,
  CONSTRUCTION_STICK_VALUE,
  CONSTRUCTION_STONE_VALUE,
  resourceQuotasForCost,
  type ConstructionSite,
} from './construction';

// Re-export for tests that import from lands
export { CONSTRUCTION_BASE_DURATION_MS };

// ---------------------------------------------------------------------------
// House model constants
// ---------------------------------------------------------------------------

export const HOUSE_MODEL_IDS = ['cottage', 'cottage_1', 'cottage_2'] as const;
export type HouseModel = (typeof HOUSE_MODEL_IDS)[number];

export const HOUSE_PRICES: Record<HouseModel, number> = {
  cottage: 850,
  'cottage_1': 1500,
  'cottage_2': 2100,
};

/** Дом при полном складе (25/25/50) строится 10 минут; базовая длительность пересчитывается под это. */
export const HOUSE_FULL_STORAGE_DURATION_MS = 10 * 60 * 1000;

export function houseConstructionDurationMs(cost: number): number {
  if (cost <= 0) return HOUSE_FULL_STORAGE_DURATION_MS;
  const quotas = resourceQuotasForCost(cost);
  const resourceValue = quotas.sticks * CONSTRUCTION_STICK_VALUE + quotas.stones * CONSTRUCTION_STONE_VALUE;
  const goldValue = Math.max(0, cost - resourceValue);
  const fullStorageRatio =
    resourceValue / cost / CONSTRUCTION_RESOURCE_SPEED + goldValue / cost;
  return Math.round(HOUSE_FULL_STORAGE_DURATION_MS / fullStorageRatio);
}

export const HOUSE_CONSTRUCTION_DURATION_MS = houseConstructionDurationMs(HOUSE_PRICES.cottage);

// ---------------------------------------------------------------------------
// Validators
// ---------------------------------------------------------------------------

export const houseModelValidator = v.union(
  v.literal('cottage'),
  v.literal('cottage_1'),
  v.literal('cottage_2'),
);

export function houseModelValidatorFn(model: unknown): model is HouseModel {
  return (
    typeof model === 'string' &&
    HOUSE_MODEL_IDS.includes(model as HouseModel)
  );
}

export const houseSiteValidator = v.object({
  model: houseModelValidator,
  price: v.number(),
  siteId: v.string(),
  /** Признаки дома (kitchen/garden сейчас; bed/chest — будущие апгрейды). */
  features: v.optional(v.array(houseFeatureValidator)),
});

export type HouseSiteInfo = Infer<typeof houseSiteValidator>;

export const landValidator = v.object({
  id: v.string(),
  x: v.number(),
  y: v.number(),
  width: v.number(),
  height: v.number(),
  price: v.number(),
  /** Красивое название участка (например, «Северный исток»); в старых land может отсутствовать. */
  name: v.optional(v.string()),
  /** Описание участка для панели ратуши, таблички и восприятия ИИ. */
  description: v.optional(v.string()),
  ownerId: v.optional(v.string()),
  /** Имя владельца участка (для ратуши и восприятия ИИ); в старых land может отсутствовать. */
  ownerName: v.optional(v.string()),
  house: v.optional(houseSiteValidator),
});

export type Land = Infer<typeof landValidator>;

// ---------------------------------------------------------------------------
// Land definitions
// ---------------------------------------------------------------------------

export const LAND_SIZE = 4;

/** Плановые footprint домов (верхний левый тайл, 4×4) — дом стоит внутри зоны своего
 *  участка и может быть смещён относительно land (владелец, 23.12.2026):
 *  p1 x−1, p5 x−1/y−1, p6 x−1, p7 x−1/y+1; p2/p3/p4 без сдвига. */
export const HOUSE_FOOTPRINT_POS: Record<string, { x: number; y: number }> = {
  p1: { x: 39, y: 44 },
  p2: { x: 48, y: 44 },
  p3: { x: 56, y: 40 },
  p4: { x: 26, y: 0 },
  p5: { x: 15, y: 3 },
  p6: { x: 27, y: 20 },
  p7: { x: 3, y: 13 },
};

export function houseFootprintForLand(land: { id: string; x: number; y: number }): { x: number; y: number } {
  return HOUSE_FOOTPRINT_POS[land.id] ?? { x: land.x, y: land.y };
}

export const LAND_DEFS: {
  id: string;
  x: number;
  y: number;
  price: number;
  name: string;
  description: string;
}[] = [
  {
    id: 'p1', x: 40, y: 44, price: 700,
    name: t('ru', 'land.p1.name'),
    description: t('ru', 'land.p1.desc'),
  },
  {
    id: 'p2', x: 48, y: 44, price: 700,
    name: t('ru', 'land.p2.name'),
    description: t('ru', 'land.p2.desc'),
  },
  {
    id: 'p3', x: 56, y: 40, price: 750,
    name: t('ru', 'land.p3.name'),
    description: t('ru', 'land.p3.desc'),
  },
  {
    id: 'p4', x: 26, y: 0, price: 1000,
    name: t('ru', 'land.p4.name'),
    description: t('ru', 'land.p4.desc'),
  },
  {
    id: 'p5', x: 16, y: 4, price: 1000,
    name: t('ru', 'land.p5.name'),
    description: t('ru', 'land.p5.desc'),
  },
  {
    id: 'p6', x: 28, y: 20, price: 850,
    name: t('ru', 'land.p6.name'),
    description: t('ru', 'land.p6.desc'),
  },
  {
    id: 'p7', x: 4, y: 12, price: 900,
    name: t('ru', 'land.p7.name'),
    description: t('ru', 'land.p7.desc'),
  },
];

export function defaultLands(lang: Locale = 'ru'): Land[] {
  return LAND_DEFS.map((def) => ({
    id: def.id,
    x: def.x,
    y: def.y,
    width: LAND_SIZE,
    height: LAND_SIZE,
    price: def.price,
    name: lookupMessage(lang, `land.${def.id}.name`) ?? def.name,
    description: lookupMessage(lang, `land.${def.id}.desc`) ?? def.description,
  }));
}

/** Название участка: из land.name, иначе из LAND_DEFS, иначе id. */
export function landDisplayName(
  landOrId: { id: string; name?: string } | string,
  lang: Locale = 'ru',
): string {
  const id = typeof landOrId === 'string' ? landOrId : landOrId.id;
  const stored = typeof landOrId === 'string' ? undefined : landOrId.name;
  const localized = lookupMessage(lang, `land.${id}.name`);
  const base = lookupMessage('ru', `land.${id}.name`);
  // A custom (non-default) stored name wins; otherwise use the localized one.
  if (stored && stored !== base) return stored;
  return localized ?? stored ?? LAND_DEFS.find((d) => d.id === id)?.name ?? id;
}

/** Описание участка: из land.description, иначе из LAND_DEFS. */
export function landDisplayDescription(
  landOrId: { id: string; description?: string } | string,
  lang: Locale = 'ru',
): string {
  const id = typeof landOrId === 'string' ? landOrId : landOrId.id;
  const stored = typeof landOrId === 'string' ? undefined : landOrId.description;
  const localized = lookupMessage(lang, `land.${id}.desc`);
  const base = lookupMessage('ru', `land.${id}.desc`);
  if (stored && stored !== base) return stored;
  return localized ?? stored ?? LAND_DEFS.find((d) => d.id === id)?.description ?? '';
}

/** Название стройки для UI/ИИ: у дома — «Дом «<название участка>»», а не «Дом p4». */
export function houseSiteDisplayName(
  site: { id: string; kind?: string; name?: string },
  lang: Locale = 'ru',
): string {
  if (site.kind === 'house' && site.id.startsWith('house_')) {
    const name = landDisplayName(site.id.slice('house_'.length), lang);
    return lookupMessage(lang, 'land.houseTitle')?.replace('{name}', name) ?? stFor(lang, 'Дом «{name}»', { name });
  }
  // Названия строек хранятся в мире по-русски (Ратуша, Ветряная мельница, Доска объявлений…):
  // показываем их на языке мира.
  return site.name ? stFor(lang, site.name) : site.id;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function findLand(lands: readonly Land[], landId: string): Land | undefined {
  return lands.find(l => l.id === landId);
}

// ---------------------------------------------------------------------------
// Validators
// ---------------------------------------------------------------------------

export function validateLandPurchase(
  land: Land | undefined,
  landId: string,
  playerGold: number,
): { ok: true; price: number } | { ok: false; error: string } {
  if (!land) {
    return { ok: false, error: st('Участок не найден') };
  }
  if (land.ownerId) {
    return { ok: false, error: st('Участок уже куплен') };
  }
  if (playerGold < land.price) {
    return {
      ok: false,
      error: st('Не хватает золота: нужно {need}, есть {have}', { need: land.price, have: playerGold }),
    };
  }
  return { ok: true, price: land.price };
}

/**
 * Мягкое правило владельца (25.12.2026): второй участок не продаём, пока на всех
 * уже купленных участках игрока нет достроенных домов. Возвращает текст для игрока
 * (или undefined, если покупать второй можно). Используется в движке, humanBuyLand.
 */
export function secondLandPurchaseBlock(
  lands: Land[],
  constructions: { id: string; status: string }[],
  playerId: string,
): string | undefined {
  const owned = lands.filter((l) => l.ownerId === playerId);
  if (owned.length === 0) return undefined;
  for (const land of owned) {
    const label = landDisplayName(land, currentLocale());
    if (!land.house) {
      return st('Сначала постройте дом на участке «{label}» — второй участок пока рано покупать.', { label });
    }
    const site = constructions.find((c) => c.id === land.house!.siteId);
    if (!site || site.status !== 'completed') {
      return st('Дом на участке «{label}» ещё не достроен — второй участок пока рано покупать.', { label });
    }
  }
  return undefined;
}

export function validateHouseBuild(
  land: Land | undefined,
  landId: string,
  playerId: string,
  model?: string,
): { ok: true; model: HouseModel; price: number } | { ok: false; error: string } {
  if (!land) {
    return { ok: false, error: st('Участок не найден') };
  }
  if (land.ownerId !== playerId) {
    return { ok: false, error: st('Участок не твой') };
  }
  if (land.house) {
    return { ok: false, error: st('Дом уже строится или построен') };
  }

  let houseModel: HouseModel;
  if (model !== undefined) {
    if (!houseModelValidatorFn(model)) {
      return { ok: false, error: st('Неизвестная модель дома') };
    }
    houseModel = model;
  } else {
    houseModel = 'cottage';
  }

  return { ok: true, model: houseModel, price: HOUSE_PRICES[houseModel] };
}

export function createHouseSite(
  land: Land,
  model: HouseModel,
  ownerId: string,
): ConstructionSite {
  const pos = houseFootprintForLand(land);
  return {
    id: `house_${land.id}`,
    kind: 'house',
    name: houseSiteDisplayName({ id: `house_${land.id}`, kind: 'house' }),
    ownerId,
    x: pos.x,
    y: pos.y,
    width: land.width,
    height: land.height,
    status: 'building',
    cost: HOUSE_PRICES[model],
    durationMs: houseConstructionDurationMs(HOUSE_PRICES[model]),
    treasuryTaxGold: 0,
    storage: { sticks: 0, stones: 0, gold: 0 },
    contributions: [],
    progressMs: 0,
    carryMs: 0,
  };
}

import { Infer, v } from 'convex/values';
import { CONSTRUCTION_BASE_DURATION_MS, type ConstructionSite } from './construction';

// Re-export for tests that import from lands
export { CONSTRUCTION_BASE_DURATION_MS };

// ---------------------------------------------------------------------------
// House model constants
// ---------------------------------------------------------------------------

export const HOUSE_MODEL_IDS = ['cottage', 'cottage_1', 'cottage_2'] as const;
export type HouseModel = (typeof HOUSE_MODEL_IDS)[number];

export const HOUSE_PRICES: Record<HouseModel, number> = {
  cottage: 2000,
  'cottage_1': 3500,
  'cottage_2': 5000,
};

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
});

export type HouseSiteInfo = Infer<typeof houseSiteValidator>;

export const landValidator = v.object({
  id: v.string(),
  x: v.number(),
  y: v.number(),
  width: v.number(),
  height: v.number(),
  price: v.number(),
  ownerId: v.optional(v.string()),
  house: v.optional(houseSiteValidator),
});

export type Land = Infer<typeof landValidator>;

// ---------------------------------------------------------------------------
// Land definitions
// ---------------------------------------------------------------------------

export const LAND_SIZE = 4;

export const LAND_DEFS: { id: string; x: number; y: number; price: number }[] = [
  { id: 'p1', x: 40, y: 44, price: 1500 },
  { id: 'p2', x: 48, y: 44, price: 1500 },
  { id: 'p3', x: 56, y: 40, price: 1600 },
  { id: 'p4', x: 28, y: 0,  price: 2500 },
  { id: 'p5', x: 16, y: 4,  price: 2500 },
  { id: 'p6', x: 28, y: 20, price: 2100 },
  { id: 'p7', x: 4,  y: 12, price: 2300 },
];

export function defaultLands(): Land[] {
  return LAND_DEFS.map(def => ({
    id: def.id,
    x: def.x,
    y: def.y,
    width: LAND_SIZE,
    height: LAND_SIZE,
    price: def.price,
  }));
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
    return { ok: false, error: 'Участок не найден' };
  }
  if (land.ownerId) {
    return { ok: false, error: 'Участок уже куплен' };
  }
  if (playerGold < land.price) {
    return {
      ok: false,
      error: `Не хватает золота: нужно ${land.price}, есть ${playerGold}`,
    };
  }
  return { ok: true, price: land.price };
}

export function validateHouseBuild(
  land: Land | undefined,
  landId: string,
  playerId: string,
  model?: string,
): { ok: true; model: HouseModel; price: number } | { ok: false; error: string } {
  if (!land) {
    return { ok: false, error: 'Участок не найден' };
  }
  if (land.ownerId !== playerId) {
    return { ok: false, error: 'Участок не твой' };
  }
  if (land.house) {
    return { ok: false, error: 'Дом уже строится или построен' };
  }

  let houseModel: HouseModel;
  if (model !== undefined) {
    if (!houseModelValidatorFn(model)) {
      return { ok: false, error: 'Неизвестная модель дома' };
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
  return {
    id: `house_${land.id}`,
    kind: 'house',
    name: `Дом ${land.id}`,
    ownerId,
    x: land.x,
    y: land.y,
    width: land.width,
    height: land.height,
    status: 'building',
    cost: HOUSE_PRICES[model],
    durationMs: CONSTRUCTION_BASE_DURATION_MS,
    storage: { sticks: 0, stones: 0, gold: 0 },
    contributions: [],
    progressMs: 0,
    carryMs: 0,
  };
}

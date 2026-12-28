import { Inventory, addItemsToInventory, removeItemsFromInventory } from './inventory';
import { getItemType } from './itemTypes';
import { getRecipe } from './crafting';
import { currentLocale, type Locale } from '../i18n';
import { st, stFor } from '../i18n/server';

export const SHOP_STALL = {
  id: 'obj:shop',
  kind: 'shop',
  position: { x: 10, y: 8 },
};

export const SHOP_APPROACH = { x: 10, y: 10 };

export interface ShopStockEntry {
  itemType: string;
  count: number;
}

export interface ShopLot {
  itemType: string;
  buyPrice: number;
}

export interface ShopBuys {
  types: string[]; // exact itemType whitelist
  kinds: string[]; // item kinds (tool, gear, ...)
  capsules: boolean; // buys crafting capsules: price = half of the resulting item value
}

export interface ShopDef {
  id: string;
  zoneId: string;
  objectId: string;
  name: string;
  position: { x: number; y: number };
  // World-pixel rectangle of the building: a click inside opens this shop.
  hitRect: { x1: number; y1: number; x2: number; y2: number };
  // Tile to walk to for trading.
  approach: { x: number; y: number };
  sells: ShopLot[];
  initialStock: Record<string, number>;
  buys: ShopBuys;
}

const hasItem = (id: string) => getItemType(id) !== undefined;

// Economy 20.12.2026 (owner): all world prices ×10; shop sells at item price +10%, buys from player at item price.
// Item price = ITEM_TYPES[].value (already in the new ×10 scale). E.g. палка: цена 10, продажа игроку 11, скупка 10.
export const SHOP_MARKUP_PERCENT = 10;

export function shopLotPrice(itemType: string): number | undefined {
  const info = getItemType(itemType);
  if (!info || info.value <= 0) return undefined;
  return Math.round((info.value * (100 + SHOP_MARKUP_PERCENT)) / 100);
}

function shopLot(itemType: string): ShopLot {
  return { itemType, buyPrice: shopLotPrice(itemType) ?? 0 };
}

function tavernSells(): ShopLot[] {
  const lots: ShopLot[] = [];
  if (hasItem('apple_pie')) lots.push(shopLot('apple_pie'));
  if (hasItem('fish_pie')) lots.push(shopLot('fish_pie'));
  if (hasItem('flour')) lots.push(shopLot('flour'));
  lots.push(shopLot('apple'), shopLot('fish'), shopLot('bread'));
  return lots;
}

function tavernStock(): Record<string, number> {
  const s: Record<string, number> = {};
  if (hasItem('apple_pie')) s.apple_pie = 10;
  if (hasItem('fish_pie')) s.fish_pie = 10;
  if (hasItem('flour')) s.flour = 10;
  s.apple = 10;
  s.fish = 10;
  s.bread = 10;
  return s;
}

const TAVERN_FOODS = ['apple_pie', 'fish_pie', 'flour', 'apple', 'fish', 'bread'].filter(hasItem);

// Owner spec 20.12.2026 (prices updated evening: ×10 scale, shop sells at +10% of item price):
//  - Лавка (weapon_shop): sells sticks/rope/stone/wheat_seeds; buys those + tools + capsules + clothes + gems.
//    Does NOT sell food/tools/clothes anymore.
//  - Таверна (tavern): sells pies (both), apples, flour, fish, bread; buys those + gems + tools + capsules.
export const SHOP_DEFS: ShopDef[] = [
  {
    id: 'shop:0',
    zoneId: 'shop',
    objectId: 'obj:shop',
    name: 'Лавка',
    position: { x: 10, y: 8 },
    hitRect: { x1: 272, y1: 144, x2: 400, y2: 320 },
    approach: { x: SHOP_APPROACH.x, y: SHOP_APPROACH.y },
    sells: [shopLot('stick'), shopLot('stone'), shopLot('rope'), shopLot('wheat_seeds'), shopLot('flax_seeds')],
    initialStock: { stick: 50, stone: 50, rope: 3, wheat_seeds: 50, flax_seeds: 50 },
    buys: { types: ['stick', 'rope', 'stone', 'wheat_seeds', 'flax_seeds', 'gem'], kinds: ['tool', 'gear'], capsules: true },
  },
  {
    id: 'shop:1',
    zoneId: 'tavern',
    objectId: 'obj:tavern',
    name: 'Таверна',
    position: { x: 45, y: 10 },
    hitRect: { x1: 1372, y1: 168, x2: 1540, y2: 288 },
    approach: { x: 45, y: 10 },
    sells: tavernSells(),
    initialStock: tavernStock(),
    buys: { types: [...TAVERN_FOODS, 'gem'], kinds: ['tool'], capsules: true },
  },
];

export function shopDef(shopId: string): ShopDef | undefined {
  return SHOP_DEFS.find((s) => s.id === shopId);
}

/** Название лавки на языке мира (ru-источник — name из SHOP_DEFS). */
export function shopDisplayName(
  shopIdOrShop: string | { id?: string; name?: string },
  lang: Locale = currentLocale(),
): string {
  const id = typeof shopIdOrShop === 'string' ? shopIdOrShop : shopIdOrShop.id;
  const stored = typeof shopIdOrShop === 'string' ? undefined : shopIdOrShop.name;
  const def = id ? shopDef(id) : undefined;
  const src = def?.name ?? stored;
  return src ? stFor(lang, src) : stored ?? id ?? '';
}

export function shopByZone(zoneId: string | undefined): ShopDef | undefined {
  if (!zoneId) return undefined;
  return SHOP_DEFS.find((s) => s.zoneId === zoneId);
}

export function buyPrice(itemType: string, shopId = 'shop:0'): number | undefined {
  const def = shopDef(shopId);
  if (!def) return undefined;
  return def.sells.find((l) => l.itemType === itemType)?.buyPrice;
}

export function canSellToShop(itemType: string, shopId = 'shop:0'): boolean {
  const def = shopDef(shopId);
  if (!def) return false;
  if (itemType === 'under_crafting') return def.buys.capsules;
  if (def.buys.types.includes(itemType)) return true;
  const info = getItemType(itemType);
  return !!info && def.buys.kinds.includes(info.kind);
}

export function sellPrice(itemType: string, shopId = 'shop:0'): number | undefined {
  if (itemType === 'coin' || itemType === 'under_crafting') {
    return undefined; // capsules are priced per recipe via capsuleSellPrice
  }
  if (!canSellToShop(itemType, shopId)) return undefined;
  const info = getItemType(itemType);
  if (!info || info.value <= 0) {
    return undefined;
  }
  return info.value;
}

// Capsule buy price: half of the value of the resulting item, regardless of progress.
export function capsuleSellPrice(recipeId: string): number | undefined {
  const recipe = getRecipe(recipeId);
  if (!recipe) return undefined;
  const info = getItemType(recipe.output);
  if (!info) return undefined;
  return Math.floor(info.value / 2);
}

export function initialShopStock(shopId = 'shop:0'): ShopStockEntry[] {
  const def = shopDef(shopId);
  if (!def) return [];
  return def.sells.map((lot) => ({ itemType: lot.itemType, count: def.initialStock[lot.itemType] ?? 0 }));
}

export function stockOf(stock: ShopStockEntry[], itemType: string): number {
  const entry = stock.find((e) => e.itemType === itemType);
  return entry?.count ?? 0;
}

export interface ExchangeLine {
  itemType: string;
  qty: number; // >0 buy from shop, <0 sell to shop
}

export function exchangeItems(
  inv: Inventory,
  gold: number,
  lines: ExchangeLine[],
  stock: ShopStockEntry[],
  shopId = 'shop:0',
):
  | { ok: true; inventory: Inventory; gold: number; paid: number; earned: number; net: number; tax: number; stock: ShopStockEntry[] }
  | { ok: false; error: string } {
  const def = shopDef(shopId);
  if (!def) {
    return { ok: false, error: st('Лавка не найдена') };
  }

  // 1. Validate all qty are integers before anything else
  for (const line of lines) {
    if (!Number.isInteger(line.qty)) {
      return { ok: false, error: st('Неверное количество') };
    }
  }

  // 2. Deduplicate: merge lines with same itemType (sum qty), discard zeros
  const byType = new Map<string, number>();
  for (const line of lines) {
    byType.set(line.itemType, (byType.get(line.itemType) ?? 0) + line.qty);
  }
  const deduped: ExchangeLine[] = [];
  for (const [itemType, qty] of byType) {
    if (qty !== 0) {
      deduped.push({ itemType, qty });
    }
  }
  if (deduped.length === 0) {
    return { ok: false, error: st('Ничего не выбрано') };
  }

  // 3. Validate buy lines (>0), check stock, compute paid
  const buyLines: ExchangeLine[] = [];
  for (const line of deduped) {
    if (line.qty > 0) {
      const price = buyPrice(line.itemType, shopId);
      if (price === undefined) {
        return { ok: false, error: st('Нет в продаже') };
      }
      if (stockOf(stock, line.itemType) < line.qty) {
        return { ok: false, error: st('В лавке недостаточно товара') };
      }
      buyLines.push({ itemType: line.itemType, qty: line.qty });
    }
  }

  // 4. Validate sell lines (<0), compute earned
  const sellLines: ExchangeLine[] = [];
  let capsuleEarned = 0;
  let capsuleCount = 0;
  const capsuleCellIndices: number[] = [];
  for (const line of deduped) {
    if (line.qty >= 0) continue;
    if (line.itemType === 'under_crafting') {
      if (!def.buys.capsules) {
        return { ok: false, error: st('Не продаётся') };
      }
      const want = -line.qty;
      const cells: { idx: number; recipeId: string }[] = [];
      for (let i = 0; i < inv.length; i++) {
        const c = inv[i];
        if (c != null && c.itemType === 'under_crafting' && c.capsule) {
          cells.push({ idx: i, recipeId: c.capsule.recipeId });
        }
      }
      if (cells.length < want) {
        return { ok: false, error: st('Недостаточно предметов для продажи') };
      }
      for (let k = 0; k < want; k++) {
        const price = capsuleSellPrice(cells[k].recipeId);
        if (price === undefined) {
          return { ok: false, error: st('Заготовку не купят') };
        }
        capsuleEarned += price;
        capsuleCount += 1;
        capsuleCellIndices.push(cells[k].idx);
      }
      continue;
    }
    const unit = sellPrice(line.itemType, shopId);
    if (unit === undefined) {
      return { ok: false, error: st('Не продаётся') };
    }
    let owned = 0;
    for (const cell of inv) {
      if (cell != null && cell.itemType === line.itemType) {
        owned += cell.count;
      }
    }
    if (owned < -line.qty) {
      return { ok: false, error: st('Недостаточно предметов для продажи') };
    }
    sellLines.push({ itemType: line.itemType, qty: line.qty });
  }

  // 5. Compute net = paid - earned; tax = городская казна с покупок (10% = buyPrice − value)
  let paid = 0;
  let tax = 0;
  for (const line of buyLines) {
    const price = buyPrice(line.itemType, shopId)!;
    const base = getItemType(line.itemType)?.value ?? 0;
    paid += line.qty * price;
    tax += line.qty * Math.max(0, price - base);
  }
  let earned = capsuleEarned;
  for (const line of sellLines) {
    earned += -line.qty * sellPrice(line.itemType, shopId)!;
  }
  const net = paid - earned;

  // 6. Gold check
  if (net > gold) {
    return { ok: false, error: st('Недостаточно золота') };
  }

  // 7. Work on a deep copy — sell first, then buy
  let workingInv: Inventory = inv.map((cell) => (cell != null ? { ...cell } : null));
  for (const idx of capsuleCellIndices) {
    workingInv[idx] = null;
  }
  for (const line of sellLines) {
    const remResult = removeItemsFromInventory(workingInv, line.itemType, -line.qty);
    workingInv = remResult.inventory;
  }
  for (const line of buyLines) {
    const addResult = addItemsToInventory(workingInv, line.itemType, line.qty);
    if (addResult.added < line.qty) {
      return { ok: false, error: st('Нет места в инвентаре') };
    }
    workingInv = addResult.inventory;
  }

  // 8. Update stock: copy, decrease for buys, increase for sells (capsules are not resold)
  const workingStock: ShopStockEntry[] = stock.map((e) => ({ ...e }));
  for (const line of buyLines) {
    const entry = workingStock.find((e) => e.itemType === line.itemType);
    if (entry) {
      entry.count -= line.qty;
    }
  }
  for (const line of sellLines) {
    const entry = workingStock.find((e) => e.itemType === line.itemType);
    if (entry) {
      entry.count += -line.qty;
    } else {
      workingStock.push({ itemType: line.itemType, count: -line.qty });
    }
  }
  if (capsuleCount > 0) {
    // capsules are bought for good and not resold; keep a counter for the record
    const entry = workingStock.find((e) => e.itemType === 'under_crafting');
    if (entry) entry.count += capsuleCount;
    else workingStock.push({ itemType: 'under_crafting', count: capsuleCount });
  }

  return {
    ok: true,
    inventory: workingInv,
    gold: gold - net,
    paid,
    earned,
    net,
    tax,
    stock: workingStock,
  };
}

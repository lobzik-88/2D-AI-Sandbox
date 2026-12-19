import { Inventory, addItemsToInventory, removeItemsFromInventory } from './inventory';
import { getItemType } from './itemTypes';
import { point } from '../util/types';

export const SHOP_STALL = {
  id: 'obj:shop',
  kind: 'shop',
  position: { x: 10, y: 8 },
};

export const SHOP_APPROACH = { x: 10, y: 10 };

export function sellPrice(itemType: string): number | undefined {
  if (itemType === 'coin') {
    return undefined;
  }
  const info = getItemType(itemType);
  if (!info || info.value <= 0) {
    return undefined;
  }
  return info.value;
}

export function sellFromInventory(
  inv: Inventory,
  gold: number,
  itemType: string,
  count: number = 1,
):
  | { ok: true; inventory: Inventory; gold: number; gained: number }
  | { ok: false; error: string } {
  // Validate: item must be sellable
  const price = sellPrice(itemType);
  if (price === undefined) {
    return { ok: false, error: 'Нельзя продать' };
  }

  // Validate: count must be a positive integer
  if (!Number.isInteger(count) || count < 1) {
    return { ok: false, error: 'Неверное количество' };
  }

  // Work on a deep copy so the original is never mutated
  const copy: Inventory = inv.map((cell) => (cell != null ? { ...cell } : null));

  // Attempt to remove `count` items
  const result = removeItemsFromInventory(copy, itemType, count);

  if (result.removed < count) {
    // Not enough items — return unchanged copy
    return { ok: false, error: 'Недостаточно предметов' };
  }

  const gained = price * count;

  return {
    ok: true,
    inventory: result.inventory,
    gold: gold + gained,
    gained,
  };
}

export interface ShopStockEntry {
  itemType: string;
  count: number;
}

export interface ShopLot {
  itemType: string;
  buyPrice: number;
}

export const SHOP_ASSORTMENT: ShopLot[] = [
  { itemType: 'seeds', buyPrice: 4 },
  { itemType: 'bread', buyPrice: 6 },
  { itemType: 'pie', buyPrice: 12 },
  { itemType: 'stick', buyPrice: 2 },
  { itemType: 'rope', buyPrice: 6 },
  { itemType: 'hammer_1', buyPrice: 16 },
  { itemType: 'compass', buyPrice: 20 },
  { itemType: 'hat', buyPrice: 10 },
  { itemType: 'outfit', buyPrice: 16 },
  { itemType: 'sandals', buyPrice: 8 },
  { itemType: 'mittens', buyPrice: 8 },
  { itemType: 'stone', buyPrice: 2 },
  { itemType: 'fishing_rod_1', buyPrice: 16 },
  { itemType: 'fishing_rod_2', buyPrice: 32 },
  { itemType: 'hoe_1', buyPrice: 16 },
  { itemType: 'hoe_2', buyPrice: 32 },
  { itemType: 'hammer_2', buyPrice: 32 },
  { itemType: 'stone_knife_1', buyPrice: 8 },
  { itemType: 'stone_knife_2', buyPrice: 16 },
];

export function buyPrice(itemType: string): number | undefined {
  const lot = SHOP_ASSORTMENT.find((l) => l.itemType === itemType);
  if (!lot) {
    return undefined;
  }
  return lot.buyPrice;
}

export const SHOP_INITIAL_STOCK: Record<string, number> = {
  seeds: 5,
  bread: 5,
  pie: 3,
  stick: 5,
  rope: 3,
  hammer_1: 1,
  compass: 2,
  hat: 2,
  outfit: 2,
  sandals: 2,
  mittens: 2,
  stone: 10,
  fishing_rod_1: 1,
  fishing_rod_2: 1,
  hoe_1: 1,
  hoe_2: 1,
  hammer_2: 1,
  stone_knife_1: 1,
  stone_knife_2: 1,
};

export function initialShopStock(): ShopStockEntry[] {
  return SHOP_ASSORTMENT.map((lot) => ({
    itemType: lot.itemType,
    count: SHOP_INITIAL_STOCK[lot.itemType] ?? 0,
  }));
}

export function stockOf(stock: ShopStockEntry[], itemType: string): number {
  const entry = stock.find((e) => e.itemType === itemType);
  return entry?.count ?? 0;
}

export function buyFromGold(
  inv: Inventory,
  gold: number,
  itemType: string,
  count: number = 1,
):
  | { ok: true; inventory: Inventory; gold: number; spent: number }
  | { ok: false; error: string } {
  // Validate: item must be in the shop assortment
  const price = buyPrice(itemType);
  if (price === undefined) {
    return { ok: false, error: 'Нет в продаже' };
  }

  // Validate: count must be a positive integer
  if (!Number.isInteger(count) || count < 1) {
    return { ok: false, error: 'Неверное количество' };
  }

  // Validate: enough gold
  const cost = price * count;
  if (gold < cost) {
    return { ok: false, error: 'Недостаточно золота' };
  }

  // Work on a deep copy so the original is never mutated
  const copy: Inventory = inv.map((cell) => (cell != null ? { ...cell } : null));

  // Attempt to add `count` items
  const result = addItemsToInventory(copy, itemType, count);

  if (result.added < count) {
    // Inventory full — return unchanged copy
    return { ok: false, error: 'Инвентарь полон' };
  }

  return {
    ok: true,
    inventory: result.inventory,
    gold: gold - cost,
    spent: cost,
  };
}

export interface ExchangeLine { itemType: string; qty: number } // >0 buy, <0 sell

export function exchangeItems(
  inv: Inventory,
  gold: number,
  lines: ExchangeLine[],
  stock: ShopStockEntry[],
):
  | { ok: true; inventory: Inventory; gold: number; paid: number; earned: number; net: number; stock: ShopStockEntry[] }
  | { ok: false; error: string } {

  // 1. Validate all qty are integers before anything else
  for (const line of lines) {
    if (!Number.isInteger(line.qty)) {
      return { ok: false, error: 'Неверное количество' };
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
    return { ok: false, error: 'Ничего не выбрано' };
  }

  // 3. Validate buy lines (>0), check stock, compute paid
  const buyLines: ExchangeLine[] = [];
  for (const line of deduped) {
    if (line.qty > 0) {
      const price = buyPrice(line.itemType);
      if (price === undefined) {
        return { ok: false, error: 'Нет в продаже' };
      }
      if (stockOf(stock, line.itemType) < line.qty) {
        return { ok: false, error: 'В лавке недостаточно товара' };
      }
      buyLines.push({ itemType: line.itemType, qty: line.qty });
    }
  }

  // 4. Validate sell lines (<0), compute earned
  const sellLines: ExchangeLine[] = [];
  for (const line of deduped) {
    if (line.qty < 0) {
      const unit = sellPrice(line.itemType);
      if (unit === undefined) {
        return { ok: false, error: 'Не продаётся' };
      }
      // Check owned count across all cells
      let owned = 0;
      for (const cell of inv) {
        if (cell != null && cell.itemType === line.itemType) {
          owned += cell.count;
        }
      }
      if (owned < -line.qty) {
        return { ok: false, error: 'Недостаточно предметов для продажи' };
      }
      sellLines.push({ itemType: line.itemType, qty: line.qty });
    }
  }

  // 5. Compute net = paid - earned
  let paid = 0;
  for (const line of buyLines) {
    paid += line.qty * buyPrice(line.itemType)!;
  }

  let earned = 0;
  for (const line of sellLines) {
    earned += (-line.qty) * sellPrice(line.itemType)!;
  }

  const net = paid - earned;

  // 6. Gold check: need net >= 0 implies gold >= net
  if (net > gold) {
    return { ok: false, error: 'Недостаточно золота' };
  }

  // 7. Work on a deep copy — sell first, then buy
  let workingInv: Inventory = inv.map((cell) => (cell != null ? { ...cell } : null));

  for (const line of sellLines) {
    const remResult = removeItemsFromInventory(workingInv, line.itemType, -line.qty);
    workingInv = remResult.inventory;
  }

  for (const line of buyLines) {
    const addResult = addItemsToInventory(workingInv, line.itemType, line.qty);
    if (addResult.added < line.qty) {
      return { ok: false, error: 'Нет места в инвентаре' };
    }
    workingInv = addResult.inventory;
  }

  // 8. Update stock: copy, decrease for buys, increase for sells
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

  return {
    ok: true,
    inventory: workingInv,
    gold: gold - net,
    paid,
    earned,
    net,
    stock: workingStock,
  };
}

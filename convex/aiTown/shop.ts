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
  { itemType: 'hammer', buyPrice: 16 },
  { itemType: 'compass', buyPrice: 20 },
  { itemType: 'hat', buyPrice: 10 },
  { itemType: 'outfit', buyPrice: 16 },
  { itemType: 'sandals', buyPrice: 8 },
  { itemType: 'mittens', buyPrice: 8 },
];

export function buyPrice(itemType: string): number | undefined {
  const lot = SHOP_ASSORTMENT.find((l) => l.itemType === itemType);
  if (!lot) {
    return undefined;
  }
  return lot.buyPrice;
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

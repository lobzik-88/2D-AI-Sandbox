import { Inventory, removeItemsFromInventory } from './inventory';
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

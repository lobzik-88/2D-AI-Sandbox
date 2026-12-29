import { EquipmentSlot } from './itemTypes';
import { stackLimitFor, getItemType } from './itemTypes';
import { st } from '../i18n/server';

export const INVENTORY_COLS = 6;
export const INVENTORY_ROWS = 6;
export const INVENTORY_SIZE = 36;

export const CAPSULE_ITEM_TYPE = 'under_crafting';

export interface CapsuleData {
  recipeId: string;
  progressMs: number;
  durationMs: number;
  materials: { itemType: string; count: number }[];
}

export interface InventoryCell {
  itemType: string;
  count: number;
  capsule?: CapsuleData; // only for CAPSULE_ITEM_TYPE cells
}

export type Inventory = (InventoryCell | null)[]; // length 36, row-major y * 6 + x

export type Equipment = Partial<Record<EquipmentSlot, string>>; // slot -> itemType

export function emptyInventory(): Inventory {
  return new Array<InventoryCell | null>(INVENTORY_SIZE).fill(null);
}

export function normalizeInventory(value: unknown): Inventory {
  if (!Array.isArray(value)) {
    return emptyInventory();
  }

  const cells: (InventoryCell | null)[] = [];
  for (const cell of value) {
    if (
      cell != null &&
      typeof cell === 'object' &&
      typeof (cell as any).itemType === 'string' &&
      typeof (cell as any).count === 'number' &&
      (cell as any).count > 0
    ) {
      const capsuleField = (cell as any).capsule;
      if (capsuleField != null && typeof capsuleField === 'object') {
        cells.push({ itemType: (cell as any).itemType, count: (cell as any).count, capsule: capsuleField });
      } else {
        cells.push({ itemType: (cell as any).itemType, count: (cell as any).count });
      }
    } else {
      cells.push(null);
    }
  }

  // Truncate to 36
  while (cells.length > INVENTORY_SIZE) {
    cells.pop();
  }

  // Pad to 36
  while (cells.length < INVENTORY_SIZE) {
    cells.push(null);
  }

  return cells as Inventory;
}

export function totalItemCount(inv: Inventory, itemType: string): number {
  let total = 0;
  for (const cell of inv) {
    if (cell != null && cell.itemType === itemType) {
      total += cell.count;
    }
  }
  return total;
}

/** Количество надетых/взятых в руки предметов данного типа (leftHand/rightHand и др. слоты). */
export function equipmentItemCount(
  equipment: Record<string, string | undefined> | null | undefined,
  itemType: string,
): number {
  if (!equipment) return 0;
  let n = 0;
  for (const value of Object.values(equipment)) {
    if (value === itemType) n++;
  }
  return n;
}

/** Снять до count предметов данного типа с экипировки (из рук), не трогая инвентарь. */
export function removeItemFromEquipment(
  equipment: Record<string, string | undefined> | null | undefined,
  itemType: string,
  count: number = 1,
): { equipment: Record<string, string | undefined>; removed: number } {
  const next: Record<string, string | undefined> = { ...(equipment ?? {}) };
  let left = Math.max(0, Math.floor(count));
  let removed = 0;
  for (const slot of Object.keys(next)) {
    if (left <= 0) break;
    if (next[slot] === itemType) {
      delete next[slot];
      left--;
      removed++;
    }
  }
  return { equipment: next, removed };
}

export function canFitItems(inv: Inventory, itemType: string, count: number = 1): boolean {
  const newInv = addItemsToInventory(inv, itemType, count);
  return newInv.added === count;
}

function addItemsRaw(
  inv: Inventory,
  itemType: string,
  count: number,
): { inventory: Inventory; added: number } {
  const result: Inventory = inv.map((cell) => (cell != null ? { ...cell } : null));
  let remaining = count;
  const limit = stackLimitFor(getItemType(itemType));

  // First pass: fill existing cells of the same type
  for (let i = 0; i < result.length && remaining > 0; i++) {
    const cell = result[i];
    // Skip capsule cells — nothing can be added to a capsule
    if (cell?.capsule != null) continue;
    if (cell != null && cell.itemType === itemType) {
      const space = limit - cell.count;
      if (space > 0) {
        const add = Math.min(space, remaining);
        cell.count += add;
        remaining -= add;
      }
    }
  }

  // Second pass: fill empty cells
  for (let i = 0; i < result.length && remaining > 0; i++) {
    if (result[i] == null) {
      const add = Math.min(limit, remaining);
      result[i] = { itemType, count: add };
      remaining -= add;
    }
  }

  return { inventory: result, added: count - remaining };
}

/**
 * Добавить предметы в инвентарь; при нехватке места сначала пробуем дефрагментацию:
 * слить неполные стаки одинаковых предметов (mergeInventoryStacks) и освободить клетки,
 * и только потом считаем, что место закончилось. Так один материал, лежащий двумя
 * неполными стаками, не приводит к ложному «инвентарь полон».
 */
export function addItemsToInventory(
  inv: Inventory,
  itemType: string,
  count: number = 1,
): { inventory: Inventory; added: number } {
  const first = addItemsRaw(inv, itemType, count);
  if (first.added === count) return first;
  const compacted = mergeInventoryStacks(inv);
  const second = addItemsRaw(compacted, itemType, count);
  return second.added > first.added ? second : first;
}

/**
 * Схлопнуть одинаковые стакающиеся предметы в один стак (до stackLimit), сохраняя
 * порядок первых ячеек и не трогая капсулы. Нужно, чтобы старые/крафтовые дубли
 * муки и других стакающихся предметов не лежали «мисками» по одной штуке.
 */
export function mergeInventoryStacks(inv: Inventory): Inventory {
  const result: Inventory = inv.map((cell) => (cell != null ? { ...cell } : null));
  const byType = new Map<string, number[]>();
  for (let i = 0; i < result.length; i++) {
    const cell = result[i];
    if (cell == null || cell.capsule != null) continue;
    const limit = stackLimitFor(getItemType(cell.itemType));
    if (limit <= 1) continue;
    const indices = byType.get(cell.itemType) ?? [];
    indices.push(i);
    byType.set(cell.itemType, indices);
  }
  for (const [itemType, indices] of byType) {
    if (indices.length < 2) continue;
    const limit = stackLimitFor(getItemType(itemType));
    let total = 0;
    for (const i of indices) total += result[i]?.count ?? 0;
    for (const i of indices) {
      if (total <= 0) {
        result[i] = null;
        continue;
      }
      const put = Math.min(limit, total);
      result[i] = { itemType, count: put };
      total -= put;
    }
    // Теоретически недостижимо (ёмкости существующих ячеек хватает), но не теряем предметы.
    for (let i = 0; i < result.length && total > 0; i++) {
      if (result[i] == null) {
        const put = Math.min(limit, total);
        result[i] = { itemType, count: put };
        total -= put;
      }
    }
  }
  return result;
}

export function removeItemsFromInventory(
  inv: Inventory,
  itemType: string,
  count: number = 1,
): { inventory: Inventory; removed: number } {
  const result: Inventory = inv.map((cell) => (cell != null ? { ...cell } : null));
  let toRemove = count;

  // Find all matching indices (skip capsule cells)
  const indices: number[] = [];
  for (let i = 0; i < result.length; i++) {
    if (result[i] != null && result[i]!.itemType === itemType && result[i]!.capsule == null) {
      indices.push(i);
    }
  }

  // Remove from the last matching cell backwards
  for (let k = indices.length - 1; k >= 0 && toRemove > 0; k--) {
    const idx = indices[k];
    const cell = result[idx]!;
    const remove = Math.min(cell.count, toRemove);
    cell.count -= remove;
    toRemove -= remove;
    if (cell.count === 0) {
      result[idx] = null;
    }
  }

  return { inventory: result, removed: count - toRemove };
}

export function removeFromCell(
  inv: Inventory,
  index: number,
  count: number = 1,
): { inventory: Inventory; removed: number } {
  if (index < 0 || index >= INVENTORY_SIZE || inv[index] == null) {
    return { inventory: inv.map((cell) => (cell != null ? { ...cell } : null)), removed: 0 };
  }

  const result: Inventory = inv.map((cell) => (cell != null ? { ...cell } : null));
  const cell = result[index]!;
  const remove = Math.min(cell.count, count);
  cell.count -= remove;
  if (cell.count === 0) {
    result[index] = null;
  }
  return { inventory: result, removed: remove };
}

export function equipFromCell(
  equipment: Equipment,
  inv: Inventory,
  cellIndex: number,
): { ok: true; equipment: Equipment; inventory: Inventory } | { ok: false; error: string } {
  if (cellIndex < 0 || cellIndex >= INVENTORY_SIZE || inv[cellIndex] == null) {
    return { ok: false, error: 'Invalid cell' };
  }

  const cell = inv[cellIndex]!;
  const itemType = getItemType(cell.itemType);
  if (itemType == null || itemType.equipSlot == null) {
    return { ok: false, error: 'Cannot equip this item' };
  }

  let slot = itemType.equipSlot;

  // Hand tools: if primary slot is occupied but the other hand is free, use the free hand.
  if (slot === 'leftHand' || slot === 'rightHand') {
    const other = slot === 'leftHand' ? 'rightHand' : 'leftHand';
    if (equipment[slot] != null && equipment[other] == null) {
      slot = other;
    }
  }

  const newEquipment = { ...equipment };
  const oldItemType = slot in equipment ? (equipment[slot] as string) : null;

  // If slot is occupied, check if old item can fit after removing 1 from the cell
  if (oldItemType != null) {
    const reducedInv = removeFromCell(inv, cellIndex, 1);
    if (!canFitItems(reducedInv.inventory, oldItemType, 1)) {
      return { ok: false, error: st('Не хватает места') };
    }
  }

  // Perform the equip
  const newInv = removeFromCell(inv, cellIndex, 1);

  if (oldItemType != null) {
    const added = addItemsToInventory(newInv.inventory, oldItemType, 1);
    newInv.inventory = added.inventory;
  }

  newEquipment[slot] = cell.itemType;

  return { ok: true, equipment: newEquipment, inventory: newInv.inventory };
}

export function unequipSlot(
  equipment: Equipment,
  inv: Inventory,
  slot: EquipmentSlot,
): { ok: true; equipment: Equipment; inventory: Inventory } | { ok: false; error: string } {
  const equippedItem = equipment[slot];
  if (!equippedItem) {
    return { ok: false, error: 'Slot is empty' };
  }

  const itemType = equippedItem;

  if (!canFitItems(inv, itemType, 1)) {
    return { ok: false, error: st('Инвентарь полон') };
  }

  const newEquipment = { ...equipment };
  delete newEquipment[slot];

  const added = addItemsToInventory(inv, itemType, 1);
  return { ok: true, equipment: newEquipment, inventory: added.inventory };
}

export function findCapsuleCell(inv: Inventory, recipeId?: string): number {
  for (let i = 0; i < inv.length; i++) {
    const cell = inv[i];
    if (cell != null && cell.itemType === CAPSULE_ITEM_TYPE && cell.capsule != null) {
      if (recipeId == null || cell.capsule.recipeId === recipeId) {
        return i;
      }
    }
  }
  return -1;
}

export function placeCapsule(
  inv: Inventory,
  capsule: CapsuleData,
): { inventory: Inventory; cellIndex: number } {
  const result: Inventory = inv.map((cell) => (cell != null ? { ...cell } : null));

  // Find first empty cell
  for (let i = 0; i < result.length; i++) {
    if (result[i] == null) {
      result[i] = { itemType: CAPSULE_ITEM_TYPE, count: 1, capsule };
      return { inventory: result, cellIndex: i };
    }
  }

  return { inventory: result, cellIndex: -1 };
}

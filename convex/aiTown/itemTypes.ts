import { lookupMessage, t, type Locale } from '../i18n';
export type ItemKind = 'food' | 'tool' | 'material' | 'treasure' | 'gear';

export type EquipmentSlot = 'hat' | 'outfit' | 'sandals' | 'leftHand' | 'rightHand' | 'mittens';

export type StatName = 'speed' | 'armor';

export interface ItemType {
  id: string;
  name: string;
  kind: ItemKind;
  emoji: string;
  description: string;
  value: number;
  grade?: number;
  unique?: boolean;
  equipSlot?: EquipmentSlot;
  statModifiers?: Partial<Record<StatName, number>>;
  stackLimit?: number;
  effects?: string[];
  // Сколько голода (0–9) восстанавливает 1 единица съедобного предмета.
  hungerRestore?: number;
}

export const EQUIPMENT_SLOTS: { slot: EquipmentSlot; name: string; emoji: string }[] = [
  { slot: 'hat', name: t('ru', 'slot.hat'), emoji: '🧢' },
  { slot: 'outfit', name: t('ru', 'slot.outfit'), emoji: '👕' },
  { slot: 'sandals', name: t('ru', 'slot.sandals'), emoji: '🩴' },
  { slot: 'leftHand', name: t('ru', 'slot.leftHand'), emoji: '🤚' },
  { slot: 'rightHand', name: t('ru', 'slot.rightHand'), emoji: '✋' },
  { slot: 'mittens', name: t('ru', 'slot.mittens'), emoji: '🧤' },
];

export const DEFAULT_STACK_LIMIT = 10;

export function stackLimitFor(itemType: ItemType | undefined): number {
  if (itemType?.stackLimit != null) return itemType.stackLimit;
  if (itemType?.unique) return 1;
  return DEFAULT_STACK_LIMIT;
}

export const ITEM_TYPES: ItemType[] = [
  { id: 'bread', name: t('ru', 'item.bread.name'), kind: 'food', emoji: '🍞', description: t('ru', 'item.bread.desc'), value: 30, hungerRestore: 6 },
  { id: 'apple', name: t('ru', 'item.apple.name'), kind: 'food', emoji: '🍎', description: t('ru', 'item.apple.desc'), value: 20, hungerRestore: 4 },
  { id: 'apple_pie', name: t('ru', 'item.apple_pie.name'), kind: 'food', emoji: '🥧', description: t('ru', 'item.apple_pie.desc'), value: 60, hungerRestore: 8 },
  { id: 'fish_pie', name: t('ru', 'item.fish_pie.name'), kind: 'food', emoji: '🥧', description: t('ru', 'item.fish_pie.desc'), value: 60, hungerRestore: 8 },
  { id: 'fish', name: t('ru', 'item.fish.name'), kind: 'food', emoji: '🐟', description: t('ru', 'item.fish.desc'), value: 40, hungerRestore: 2 },
  { id: 'wheat_seeds', name: t('ru', 'item.wheat_seeds.name'), kind: 'material', emoji: '🌾', description: t('ru', 'item.wheat_seeds.desc'), value: 20, hungerRestore: 0 },
  { id: 'flax_seeds', name: t('ru', 'item.flax_seeds.name'), kind: 'material', emoji: '🌱', description: t('ru', 'item.flax_seeds.desc'), value: 20, hungerRestore: 0 },
  { id: 'flax', name: t('ru', 'item.flax.name'), kind: 'material', emoji: '🌿', description: t('ru', 'item.flax.desc'), value: 10 },
  { id: 'flour', name: t('ru', 'item.flour.name'), kind: 'food', emoji: '🥣', description: t('ru', 'item.flour.desc'), value: 70, hungerRestore: 2 },
  { id: 'water', name: t('ru', 'item.water.name'), kind: 'material', emoji: '💧', description: t('ru', 'item.water.desc'), value: 0, stackLimit: 10 },
  { id: 'sharpened_stick', name: t('ru', 'item.sharpened_stick.name'), kind: 'tool', emoji: '🗡️', description: t('ru', 'item.sharpened_stick.desc'), value: 30, equipSlot: 'rightHand', stackLimit: 1 },
  { id: 'flower', name: t('ru', 'item.flower.name'), kind: 'material', emoji: '🌸', description: t('ru', 'item.flower.desc'), value: 10 },
  { id: 'book', name: t('ru', 'item.book.name'), kind: 'material', emoji: '📖', description: t('ru', 'item.book.desc'), value: 50 },
  { id: 'compass', name: t('ru', 'item.compass.name'), kind: 'tool', emoji: '🧭', description: t('ru', 'item.compass.desc'), value: 100 },
  { id: 'gem', name: t('ru', 'item.gem.name'), kind: 'treasure', emoji: '💎', description: t('ru', 'item.gem.desc'), value: 500 },
  { id: 'hat', name: t('ru', 'item.hat.name'), kind: 'gear', emoji: '🧢', description: t('ru', 'item.hat.desc'), value: 50, equipSlot: 'hat' },
  { id: 'outfit', name: t('ru', 'item.outfit.name'), kind: 'gear', emoji: '👕', description: t('ru', 'item.outfit.desc'), value: 80, equipSlot: 'outfit' },
  { id: 'sandals', name: t('ru', 'item.sandals.name'), kind: 'gear', emoji: '🩴', description: t('ru', 'item.sandals.desc'), value: 40, equipSlot: 'sandals', statModifiers: { speed: 0.15 } },
  { id: 'mittens', name: t('ru', 'item.mittens.name'), kind: 'gear', emoji: '🧤', description: t('ru', 'item.mittens.desc'), value: 40, equipSlot: 'mittens' },
  { id: 'stick', name: t('ru', 'item.stick.name'), kind: 'material', emoji: '🌿', description: t('ru', 'item.stick.desc'), value: 10, equipSlot: 'rightHand', hungerRestore: -1 },
  { id: 'rope', name: t('ru', 'item.rope.name'), kind: 'material', emoji: '🪢', description: t('ru', 'item.rope.desc'), value: 30 },
  { id: 'coin', name: t('ru', 'item.coin.name'), kind: 'treasure', emoji: '🪙', description: t('ru', 'item.coin.desc'), value: 10, stackLimit: 100 },
  { id: 'hammer_1', name: t('ru', 'item.hammer_1.name'), kind: 'tool', emoji: '🔨', description: t('ru', 'item.hammer_1.desc'), value: 80, grade: 1, equipSlot: 'rightHand' },
  { id: 'hammer_2', name: t('ru', 'item.hammer_2.name'), kind: 'tool', emoji: '🔨', description: t('ru', 'item.hammer_2.desc'), value: 160, grade: 2, equipSlot: 'rightHand' },
  { id: 'stone', name: t('ru', 'item.stone.name'), kind: 'material', emoji: '🪨', description: t('ru', 'item.stone.desc'), value: 10 },
  { id: 'fishing_rod_1', name: t('ru', 'item.fishing_rod_1.name'), kind: 'tool', emoji: '🎣', description: t('ru', 'item.fishing_rod_1.desc'), value: 80, grade: 1, equipSlot: 'rightHand' },
  { id: 'fishing_rod_2', name: t('ru', 'item.fishing_rod_2.name'), kind: 'tool', emoji: '🎣', description: t('ru', 'item.fishing_rod_2.desc'), value: 160, grade: 2, equipSlot: 'rightHand' },
  { id: 'hoe_1', name: t('ru', 'item.hoe_1.name'), kind: 'tool', emoji: '⛏️', description: t('ru', 'item.hoe_1.desc'), value: 80, grade: 1, equipSlot: 'rightHand' },
  { id: 'hoe_2', name: t('ru', 'item.hoe_2.name'), kind: 'tool', emoji: '⛏️', description: t('ru', 'item.hoe_2.desc'), value: 160, grade: 2, equipSlot: 'rightHand' },
  { id: 'stone_knife_1', name: t('ru', 'item.stone_knife_1.name'), kind: 'tool', emoji: '🔪', description: t('ru', 'item.stone_knife_1.desc'), value: 40, grade: 1, equipSlot: 'rightHand' },
  { id: 'stone_knife_2', name: t('ru', 'item.stone_knife_2.name'), kind: 'tool', emoji: '🔪', description: t('ru', 'item.stone_knife_2.desc'), value: 80, grade: 2, equipSlot: 'rightHand' },
  { id: 'under_crafting', name: t('ru', 'item.under_crafting.name'), kind: 'material', emoji: '🛠️', description: t('ru', 'item.under_crafting.desc'), value: 0, stackLimit: 1 },
];

export function getItemType(id: string): ItemType | undefined {
  return ITEM_TYPES.find((item) => item.id === id);
}

/**
 * Съедобное = ненулевой hungerRestore: обычная еда > 0, палка −1 (29.12.2026, владелец:
 * «сберовская нейронка хочет есть палки»). Нули и отсутствие поля — несъедобное.
 */
export function isEdibleItem(itemType: string | undefined): boolean {
  if (!itemType) return false;
  const restore = getItemType(itemType)?.hungerRestore;
  return typeof restore === 'number' && restore !== 0;
}

/** Localized item name; falls back to the base (Russian) catalog then the id. */
export function itemTypeName(itemType: string, lang: Locale = 'ru'): string {
  return lookupMessage(lang, `item.${itemType}.name`) ?? getItemType(itemType)?.name ?? itemType;
}

/** Localized item description. */
export function itemTypeDescription(itemType: string, lang: Locale = 'ru'): string {
  return lookupMessage(lang, `item.${itemType}.desc`) ?? getItemType(itemType)?.description ?? '';
}

/** Localized equipment slot name. */
export function slotName(slot: EquipmentSlot, lang: Locale = 'ru'): string {
  return lookupMessage(lang, `slot.${slot}`) ?? EQUIPMENT_SLOTS.find((s) => s.slot === slot)?.name ?? slot;
}

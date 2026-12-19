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
  unique?: boolean;
  equipSlot?: EquipmentSlot;
  statModifiers?: Partial<Record<StatName, number>>;
  stackLimit?: number;
  effects?: string[];
}

export const EQUIPMENT_SLOTS: { slot: EquipmentSlot; name: string; emoji: string }[] = [
  { slot: 'hat', name: 'Голова', emoji: '🧢' },
  { slot: 'outfit', name: 'Тело', emoji: '👕' },
  { slot: 'sandals', name: 'Ноги', emoji: '🩴' },
  { slot: 'leftHand', name: 'Левая рука', emoji: '🤚' },
  { slot: 'rightHand', name: 'Правая рука', emoji: '✋' },
  { slot: 'mittens', name: 'Кисти', emoji: '🧤' },
];

export const DEFAULT_STACK_LIMIT = 10;

export function stackLimitFor(itemType: ItemType | undefined): number {
  if (itemType?.stackLimit != null) return itemType.stackLimit;
  if (itemType?.unique) return 1;
  return DEFAULT_STACK_LIMIT;
}

export const ITEM_TYPES: ItemType[] = [
  { id: 'bread', name: 'Хлеб', kind: 'food', emoji: '🍞', description: 'Свежий ломоть хлеба', value: 3 },
  { id: 'apple', name: 'Яблоко', kind: 'food', emoji: '🍎', description: 'Красное наливное яблоко', value: 2 },
  { id: 'pie', name: 'Пирог', kind: 'food', emoji: '🥧', description: 'Тёплый домашний пирог', value: 6 },
  { id: 'fish', name: 'Рыба', kind: 'food', emoji: '🐟', description: 'Свежепойманная рыба', value: 4 },
  { id: 'seeds', name: 'Семена', kind: 'material', emoji: '🌱', description: 'Мешочек семян', value: 2 },
  { id: 'flower', name: 'Цветок', kind: 'material', emoji: '🌸', description: 'Полевой цветок', value: 1 },
  { id: 'book', name: 'Книга', kind: 'material', emoji: '📖', description: 'Старая книга в кожаном переплёте', value: 5 },
  { id: 'hammer', name: 'Молоток', kind: 'tool', emoji: '🔨', description: 'Крепкий железный молоток', value: 8 },
  { id: 'compass', name: 'Компас', kind: 'tool', emoji: '🧭', description: 'Латунный компас', value: 10 },
  { id: 'gem', name: 'Самоцвет', kind: 'treasure', emoji: '💎', description: 'Сверкающий самоцвет', value: 20 },
  { id: 'hat', name: 'Кепка', kind: 'gear', emoji: '🧢', description: 'Простая кепка', value: 5, equipSlot: 'hat' },
  { id: 'outfit', name: 'Футболка', kind: 'gear', emoji: '👕', description: 'Простая футболка', value: 8, equipSlot: 'outfit' },
  { id: 'sandals', name: 'Шлёпки', kind: 'gear', emoji: '🩴', description: 'Лёгкие шлёпки', value: 4, equipSlot: 'sandals', statModifiers: { speed: 0.15 } },
  { id: 'mittens', name: 'Перчатки', kind: 'gear', emoji: '🧤', description: 'Простые перчатки', value: 4, equipSlot: 'mittens' },
  { id: 'stick', name: 'Ветка', kind: 'material', emoji: '🌿', description: 'Крепкая ветка', value: 1 },
  { id: 'rope', name: 'Верёвка', kind: 'material', emoji: '🪢', description: 'Кусок верёвки', value: 3 },
  { id: 'coin', name: 'Монетка', kind: 'treasure', emoji: '🪙', description: 'Золотая монетка', value: 1, stackLimit: 100 },
];

export function getItemType(id: string): ItemType | undefined {
  return ITEM_TYPES.find((item) => item.id === id);
}

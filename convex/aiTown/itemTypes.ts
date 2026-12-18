export type ItemKind = 'food' | 'tool' | 'material' | 'treasure' | 'gear';

export type EquipmentSlot = 'hat' | 'outfit' | 'sandals' | 'leftHand' | 'rightHand' | 'mittens';

export type StatName = 'speed';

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
}

export const EQUIPMENT_SLOTS: { slot: EquipmentSlot; name: string; emoji: string }[] = [
  { slot: 'hat', name: 'Шляпа', emoji: '🎩' },
  { slot: 'outfit', name: 'Одежда', emoji: '👕' },
  { slot: 'sandals', name: 'Сандалии', emoji: '🩴' },
  { slot: 'leftHand', name: 'Левая рука', emoji: '🤚' },
  { slot: 'rightHand', name: 'Правая рука', emoji: '✋' },
  { slot: 'mittens', name: 'Варежки', emoji: '🧤' },
];

export const DEFAULT_STACK_LIMIT = 10;

export function stackLimitFor(itemType: ItemType | undefined): number {
  return itemType?.unique ? 1 : DEFAULT_STACK_LIMIT;
}

export const ITEM_TYPES: ItemType[] = [
  { id: 'bread', name: 'Bread', kind: 'food', emoji: '🍞', description: 'A fresh loaf of bread', value: 3 },
  { id: 'apple', name: 'Apple', kind: 'food', emoji: '🍎', description: 'A crisp red apple', value: 2 },
  { id: 'pie', name: 'Pie', kind: 'food', emoji: '🥧', description: 'A warm homemade pie', value: 6 },
  { id: 'fish', name: 'Fish', kind: 'food', emoji: '🐟', description: 'A freshly caught fish', value: 4 },
  { id: 'seeds', name: 'Seeds', kind: 'material', emoji: '🌱', description: 'A small bag of seeds', value: 2 },
  { id: 'flower', name: 'Flower', kind: 'material', emoji: '🌸', description: 'A pretty wildflower', value: 1 },
  { id: 'book', name: 'Book', kind: 'material', emoji: '📖', description: 'An old leather-bound book', value: 5 },
  { id: 'hammer', name: 'Hammer', kind: 'tool', emoji: '🔨', description: 'A sturdy iron hammer', value: 8 },
  { id: 'compass', name: 'Compass', kind: 'tool', emoji: '🧭', description: 'A brass compass', value: 10 },
  { id: 'gem', name: 'Gem', kind: 'treasure', emoji: '💎', description: 'A sparkling gemstone', value: 20 },
  { id: 'hat', name: 'Шляпа', kind: 'gear', emoji: '🎩', description: 'A wide-brimmed hat', value: 5, equipSlot: 'hat' },
  { id: 'outfit', name: 'Одежда', kind: 'gear', emoji: '👕', description: 'A comfortable outfit', value: 8, equipSlot: 'outfit' },
  { id: 'sandals', name: 'Сандалии', kind: 'gear', emoji: '🩴', description: 'Light sandals', value: 4, equipSlot: 'sandals', statModifiers: { speed: 0.15 } },
  { id: 'mittens', name: 'Варежки', kind: 'gear', emoji: '🧤', description: 'Warm mittens', value: 4, equipSlot: 'mittens' },
];

export function getItemType(id: string): ItemType | undefined {
  return ITEM_TYPES.find((item) => item.id === id);
}

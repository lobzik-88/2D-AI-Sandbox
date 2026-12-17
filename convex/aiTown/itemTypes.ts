export type ItemKind = 'food' | 'tool' | 'material' | 'treasure';

export interface ItemType {
  id: string;
  name: string;
  kind: ItemKind;
  emoji: string;
  description: string;
  value: number;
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
];

export function getItemType(id: string): ItemType | undefined {
  return ITEM_TYPES.find((item) => item.id === id);
}

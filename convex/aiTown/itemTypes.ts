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
  { id: 'bread', name: 'Хлеб', kind: 'food', emoji: '🍞', description: 'Свежий ломоть хлеба', value: 30, hungerRestore: 6 },
  { id: 'apple', name: 'Яблоко', kind: 'food', emoji: '🍎', description: 'Красное наливное яблоко', value: 20, hungerRestore: 4 },
  { id: 'apple_pie', name: 'Пирог яблочный', kind: 'food', emoji: '🥧', description: 'Тёплый яблочный пирог', value: 60, hungerRestore: 8 },
  { id: 'fish_pie', name: 'Пирог рыбный', kind: 'food', emoji: '🥧', description: 'Сытный рыбный пирог', value: 60, hungerRestore: 8 },
  { id: 'fish', name: 'Рыба', kind: 'food', emoji: '🐟', description: 'Свежепойманная рыба', value: 40, hungerRestore: 2 },
  { id: 'wheat_seeds', name: 'Семена пшеницы', kind: 'material', emoji: '🌾', description: 'Мешочек семян пшеницы', value: 20, hungerRestore: 0 },
  { id: 'flax_seeds', name: 'Семена льна', kind: 'material', emoji: '🌱', description: 'Мешочек семян льна', value: 20, hungerRestore: 0 },
  { id: 'flax', name: 'Лён', kind: 'material', emoji: '🌿', description: 'Волокно льна: два волокна можно свить в верёвку', value: 10 },
  { id: 'flour', name: 'Мука', kind: 'food', emoji: '🥣', description: 'Молотая мука из семян пшеницы', value: 70, hungerRestore: 2 },
  { id: 'water', name: 'Вода', kind: 'material', emoji: '💧', description: 'Свежая вода', value: 0, stackLimit: 10 },
  { id: 'sharpened_stick', name: 'Заострённая палка', kind: 'tool', emoji: '🗡️', description: 'Заострённая палка: в руке повышает шанс поймать рыбу по сравнению с обычной палкой', value: 30, equipSlot: 'rightHand', stackLimit: 1 },
  { id: 'flower', name: 'Цветок', kind: 'material', emoji: '🌸', description: 'Полевой цветок', value: 10 },
  { id: 'book', name: 'Книга', kind: 'material', emoji: '📖', description: 'Старая книга в кожаном переплёте', value: 50 },
  { id: 'compass', name: 'Компас', kind: 'tool', emoji: '🧭', description: 'Латунный компас', value: 100 },
  { id: 'gem', name: 'Самоцвет', kind: 'treasure', emoji: '💎', description: 'Сверкающий самоцвет', value: 500 },
  { id: 'hat', name: 'Кепка', kind: 'gear', emoji: '🧢', description: 'Простая кепка', value: 50, equipSlot: 'hat' },
  { id: 'outfit', name: 'Футболка', kind: 'gear', emoji: '👕', description: 'Простая футболка', value: 80, equipSlot: 'outfit' },
  { id: 'sandals', name: 'Шлёпки', kind: 'gear', emoji: '🩴', description: 'Лёгкие шлёпки. Кажется, в них по земле идти быстрее, чем босиком', value: 40, equipSlot: 'sandals', statModifiers: { speed: 0.15 } },
  { id: 'mittens', name: 'Перчатки', kind: 'gear', emoji: '🧤', description: 'Простые перчатки', value: 40, equipSlot: 'mittens' },
  { id: 'stick', name: 'Палка', kind: 'material', emoji: '🌿', description: 'Крепкая палка: в руке помогает рыбачить, собирать палки, добывать камень и сажать семена', value: 10, equipSlot: 'rightHand' },
  { id: 'rope', name: 'Верёвка', kind: 'material', emoji: '🪢', description: 'Кусок верёвки', value: 30 },
  { id: 'coin', name: 'Монетка', kind: 'treasure', emoji: '🪙', description: 'Золотая монетка', value: 10, stackLimit: 100 },
  { id: 'hammer_1', name: 'Каменный молоток', kind: 'tool', emoji: '🔨', description: 'Каменный молоток: в руке дробит камень и даёт больше камня, нужен для муки и улучшений', value: 80, grade: 1, equipSlot: 'rightHand' },
  { id: 'hammer_2', name: 'Крепкий каменный молоток', kind: 'tool', emoji: '🔨', description: 'Крепкий каменный молоток: в руке дробит камень лучше, нужен для муки и улучшений', value: 160, grade: 2, equipSlot: 'rightHand' },
  { id: 'stone', name: 'Камень', kind: 'material', emoji: '🪨', description: 'Гладкий камень', value: 10 },
  { id: 'fishing_rod_1', name: 'Удочка 1', kind: 'tool', emoji: '🎣', description: 'Простая удочка: в руке заметно повышает шанс поймать рыбу', value: 80, grade: 1, equipSlot: 'rightHand' },
  { id: 'fishing_rod_2', name: 'Удочка 2', kind: 'tool', emoji: '🎣', description: 'Крепкая удочка: в руке сильно повышает шанс поймать рыбу', value: 160, grade: 2, equipSlot: 'rightHand' },
  { id: 'hoe_1', name: 'Примитивная мотыга', kind: 'tool', emoji: '⛏️', description: 'Примитивная мотыга: в руке ускоряет посадку семян', value: 80, grade: 1, equipSlot: 'rightHand' },
  { id: 'hoe_2', name: 'Крепкая мотыга', kind: 'tool', emoji: '⛏️', description: 'Крепкая мотыга: в руке заметно ускоряет посадку семян', value: 160, grade: 2, equipSlot: 'rightHand' },
  { id: 'stone_knife_1', name: 'Каменный нож', kind: 'tool', emoji: '🔪', description: 'Острый каменный нож: в руке ускоряет сбор палок, нужен для заострённой палки', value: 40, grade: 1, equipSlot: 'rightHand' },
  { id: 'stone_knife_2', name: 'Удобный каменный нож', kind: 'tool', emoji: '🔪', description: 'Удобный каменный нож: в руке ускоряет сбор палок и даёт 3 палки за раз, нужен для заострённой палки', value: 80, grade: 2, equipSlot: 'rightHand' },
  { id: 'under_crafting', name: 'Заготовка', kind: 'material', emoji: '🛠️', description: 'Недоделанный предмет: рецепт, материалы и прогресс внутри', value: 0, stackLimit: 1 },
];

export function getItemType(id: string): ItemType | undefined {
  return ITEM_TYPES.find((item) => item.id === id);
}

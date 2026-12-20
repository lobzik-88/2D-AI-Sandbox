// Named landmark zones on the map (tile coordinates, inclusive bounds).
// No Convex imports — pure data + lookup utility.

export type ZoneKind = 'garden' | 'water' | 'fishing' | 'craft' | 'shop' | 'home';

export interface ZoneBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Zone {
  id: string;
  name: string;
  description: string;
  kind: ZoneKind;
  bounds: ZoneBounds;
}

/**
 * First zone whose rectangular bounds contain (x, y).
 * Bounds are inclusive: x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height.
 */
export function findZoneAt(zones: Zone[], x: number, y: number): Zone | undefined {
  for (const zone of zones) {
    const { x: bx, y: by, width, height } = zone.bounds;
    if (
      x >= bx &&
      x <= bx + width &&
      y >= by &&
      y <= by + height
    ) {
      return zone;
    }
  }
  return undefined;
}

export const ZONES: Zone[] = [
  // Fishing spots (kind 'fishing'): tiny 2x2 shore-side rectangles nested inside a water zone.
  // Listed FIRST so findZoneAt() returns the spot before the surrounding water zone.
  // Each has water tile(s) + the walkable shore tile(s) where the angler stands.
  {
    id: 'fishing_1',
    name: 'Рыбное место — верхний плёс',
    description: 'Омут на верховье реки: тут клюёт рыба. Можно рыбачить и набрать воды.',
    kind: 'fishing',
    bounds: { x: 21, y: 4, width: 1, height: 1 },
  },
  {
    id: 'fishing_2',
    name: 'Рыбное место — тихий омут',
    description: 'Заводь на середине реки: тут клюёт рыба. Можно рыбачить и набрать воды.',
    kind: 'fishing',
    bounds: { x: 28, y: 18, width: 1, height: 1 },
  },
  {
    id: 'fishing_3',
    name: 'Рыбное место — у входа в пруд',
    description: 'Устье реки перед прудом: тут клюёт рыба. Можно рыбачить и набрать воды.',
    kind: 'fishing',
    bounds: { x: 28, y: 29, width: 1, height: 1 },
  },
  {
    id: 'fishing_4',
    name: 'Рыбное место — северный берег пруда',
    description: 'Северный берег пруда: тут клюёт рыба. Можно рыбачить и набрать воды.',
    kind: 'fishing',
    bounds: { x: 31, y: 33, width: 1, height: 1 },
  },
  {
    id: 'fishing_5',
    name: 'Рыбное место — восточный берег пруда',
    description: 'Восточный берег пруда: тут клюёт рыба. Можно рыбачить и набрать воды.',
    kind: 'fishing',
    bounds: { x: 37, y: 34, width: 1, height: 1 },
  },
  {
    id: 'garden',
    name: 'Огород',
    description: 'Небольшой огород, где жители выращивают овощи.',
    kind: 'garden',
    bounds: { x: 12, y: 28, width: 9, height: 8 },
  },
  {
    id: 'pond',
    name: 'Пруд',
    description: 'Тихий пруд: здесь можно набрать воды, а рыбачить — только в рыбных местах у берега.',
    kind: 'water',
    bounds: { x: 27, y: 31, width: 11, height: 8 },
  },
  {
    id: 'river',
    name: 'Река (верховье)',
    description: 'Горная река: здесь можно набрать воды, но рыба клюёт только в рыбных местах.',
    kind: 'water',
    bounds: { x: 20, y: 0, width: 17, height: 27 },
  },
  {
    id: 'river_lower',
    name: 'Река (низовье)',
    description: 'Устье реки перед прудом: вода и рыбные места у берега.',
    kind: 'water',
    bounds: { x: 24, y: 28, width: 8, height: 2 },
  },
  {
    id: 'home',
    name: 'Дом',
    description: 'Главный дом поселения, центр общественной жизни.',
    kind: 'home',
    bounds: { x: 7, y: 14, width: 6, height: 7 },
  },
  {
    id: 'kitchen',
    name: 'Кухня',
    description: 'Общественная кухня, где готовят еду для жителей.',
    kind: 'craft',
    bounds: { x: 44, y: 21, width: 8, height: 7 },
  },
  {
    id: 'workshop',
    name: 'Мастерская',
    description: 'Мастерская для создания инструментов и предметов.',
    kind: 'craft',
    bounds: { x: 10, y: 22, width: 6, height: 5 },
  },
  {
    id: 'shop',
    name: 'Лавка',
    description: 'Лавка в палатке у леса, где жители могут обменяться товарами.',
    kind: 'shop',
    bounds: { x: 8, y: 4, width: 6, height: 7 },
  },
  {
    id: 'tavern',
    name: 'Таверна',
    description: 'Деревенская таверна: здесь продают еду и покупают добычу.',
    kind: 'shop',
    bounds: { x: 42, y: 10, width: 6, height: 2 },
  },
];

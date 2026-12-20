// Named landmark zones on the map (tile coordinates, inclusive bounds).
// No Convex imports — pure data + lookup utility.

export type ZoneKind = 'garden' | 'water' | 'fishing' | 'mining' | 'craft' | 'shop' | 'home';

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
 * First zone whose rectangular bounds contain tile (floor(x), floor(y)).
 * Works for both integer tile coords and fractional world positions (players stand between tile centres).
 * Bounds are inclusive in tiles: bx <= tx <= bx + width, by <= ty <= by + height (width=height=0 → 1 tile).
 */
export function findZoneAt(zones: Zone[], x: number, y: number): Zone | undefined {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  for (const zone of zones) {
    const { x: bx, y: by, width, height } = zone.bounds;
    if (
      tx >= bx &&
      tx <= bx + width &&
      ty >= by &&
      ty <= by + height
    ) {
      return zone;
    }
  }
  return undefined;
}

export const ZONES: Zone[] = [
  // Fishing spots (kind 'fishing'): a single WATER tile nested inside a water zone (bounds w=h=0 = 1 tile).
  // Listed FIRST so findZoneAt() returns the spot before the surrounding water zone.
  // You cannot stand on water: fishing is allowed when the angler stands within 2 tiles of a spot
  // (WorldMap.isNearZoneKind('fishing', x, y, 2)) — the nearest walkable bank is 1-2 tiles away;
  // collecting water works anywhere right at the bank.
  {
    id: 'fishing_1',
    name: 'Рыбное место — верхний плёс',
    description: 'Омут на верховье реки: рыбка плещется здесь. Рыбачить — с берега (до 2 тайлов); воду можно набрать у воды.',
    kind: 'fishing',
    bounds: { x: 22, y: 6, width: 0, height: 0 },
  },
  {
    id: 'fishing_2',
    name: 'Рыбное место — тихий омут',
    description: 'Заводь на середине реки: рыбка плещется здесь. Рыбачить — с берега (до 2 тайлов); воду можно набрать у воды.',
    kind: 'fishing',
    bounds: { x: 28, y: 18, width: 0, height: 0 },
  },
  {
    id: 'fishing_3',
    name: 'Рыбное место — у входа в пруд',
    description: 'Устье реки перед прудом: рыбка плещется здесь. Рыбачить — с берега (до 2 тайлов); воду можно набрать у воды.',
    kind: 'fishing',
    bounds: { x: 28, y: 31, width: 0, height: 0 },
  },
  {
    id: 'fishing_4',
    name: 'Рыбное место — северный берег пруда',
    description: 'Северный берег пруда: рыбка плещется здесь. Рыбачить — с берега (до 2 тайлов); воду можно набрать у воды.',
    kind: 'fishing',
    bounds: { x: 32, y: 35, width: 0, height: 0 },
  },
  {
    id: 'fishing_5',
    name: 'Рыбное место — восточный берег пруда',
    description: 'Восточный берег пруда: рыбка плещется здесь. Рыбачить — с берега (до 2 тайлов); воду можно набрать у воды.',
    kind: 'fishing',
    bounds: { x: 36, y: 35, width: 0, height: 0 },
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
    id: 'mine',
    name: 'Каменоломня',
    description: 'Залежи камня: здесь добывают камень (нужна палка или молоток).',
    kind: 'mining',
    bounds: { x: 0, y: 37, width: 4, height: 4 },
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

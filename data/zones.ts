// Named landmark zones on the map (tile coordinates, inclusive bounds).
// No Convex imports — pure data + lookup utility.

export type ZoneKind = 'garden' | 'water' | 'craft' | 'shop' | 'home';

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
    description: 'Тихий пруд, место для отдыха и рыбалки.',
    kind: 'water',
    bounds: { x: 27, y: 31, width: 10, height: 7 },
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

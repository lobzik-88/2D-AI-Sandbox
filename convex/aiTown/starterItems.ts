// Starter items seeded into a new world.
// Positions are whole tiles, inside the 45x32 map bounds (not on the edge).

export interface StarterItem {
  itemType: string;
  position: { x: number; y: number };
}

export const STARTER_ITEMS: StarterItem[] = [
  { itemType: 'bread', position: { x: 5, y: 5 } },
  { itemType: 'apple', position: { x: 12, y: 8 } },
  { itemType: 'fish', position: { x: 30, y: 6 } },
  { itemType: 'seeds', position: { x: 8, y: 20 } },
  { itemType: 'flower', position: { x: 20, y: 15 } },
  { itemType: 'book', position: { x: 35, y: 25 } },
  { itemType: 'hammer', position: { x: 25, y: 12 } },
  { itemType: 'gem', position: { x: 18, y: 28 } },
];

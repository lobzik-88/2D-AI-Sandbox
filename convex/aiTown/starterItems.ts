// Starter inventory given to human players on join.
// No items on the ground — admin:spawnItems/input stays for tests.

export interface StarterItem {
  itemType: string;
  count: number;
}

export const HUMAN_STARTER_INVENTORY: StarterItem[] = [
  { itemType: 'hat', count: 1 },
  { itemType: 'outfit', count: 1 },
  { itemType: 'sandals', count: 1 },
  { itemType: 'mittens', count: 1 },
  { itemType: 'stick', count: 1 },
  { itemType: 'rope', count: 1 },
  { itemType: 'wheat_seeds', count: 1 },
  { itemType: 'apple', count: 1 },
  { itemType: 'fish', count: 1 },
  { itemType: 'bread', count: 1 },
  { itemType: 'gem', count: 10 },
];

export const HUMAN_STARTER_GOLD = 120;

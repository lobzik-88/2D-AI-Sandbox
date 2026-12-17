import { ITEM_TYPES, getItemType } from './itemTypes';
import { STARTER_ITEMS } from './starterItems';

describe('STARTER_ITEMS', () => {
  it('has exactly 8 entries', () => {
    expect(STARTER_ITEMS).toHaveLength(8);
  });

  it('every itemType exists in ITEM_TYPES', () => {
    for (const item of STARTER_ITEMS) {
      expect(getItemType(item.itemType)).toBeDefined();
    }
  });

  it('all positions are integers', () => {
    for (const item of STARTER_ITEMS) {
      expect(Number.isInteger(item.position.x)).toBe(true);
      expect(Number.isInteger(item.position.y)).toBe(true);
    }
  });

  it('all positions are within map bounds (0..44, 0..31)', () => {
    for (const item of STARTER_ITEMS) {
      expect(item.position.x).toBeGreaterThanOrEqual(0);
      expect(item.position.x).toBeLessThanOrEqual(44);
      expect(item.position.y).toBeGreaterThanOrEqual(0);
      expect(item.position.y).toBeLessThanOrEqual(31);
    }
  });

  it('all positions are unique', () => {
    const keys = STARTER_ITEMS.map((i) => `${i.position.x},${i.position.y}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

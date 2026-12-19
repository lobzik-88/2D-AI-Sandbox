import { ITEM_TYPES, getItemType, stackLimitFor, DEFAULT_STACK_LIMIT } from './itemTypes';
import { World, serializedWorldItem, SerializedWorldItem } from './world';

describe('ITEM_TYPES catalog', () => {
  it('has exactly 17 entries', () => {
    expect(ITEM_TYPES).toHaveLength(17);
  });

  it('has unique ids', () => {
    const ids = ITEM_TYPES.map((t) => t.id);
    const unique = new Set(ids);
    expect(unique.size).toBe(17);
  });

  it('every item has non-empty name, emoji, description and value > 0', () => {
    for (const item of ITEM_TYPES) {
      expect(item.name.length).toBeGreaterThan(0);
      expect(item.emoji.length).toBeGreaterThan(0);
      expect(item.description.length).toBeGreaterThan(0);
      expect(item.value).toBeGreaterThan(0);
    }
  });

  it('every item kind is in the union', () => {
    const validKinds: Set<string> = new Set(['food', 'tool', 'material', 'treasure', 'gear']);
    for (const item of ITEM_TYPES) {
      expect(validKinds.has(item.kind)).toBe(true);
    }
  });

  it('gear items have equipSlot set', () => {
    const gear = ITEM_TYPES.filter((i) => i.kind === 'gear');
    expect(gear).toHaveLength(4);
    for (const item of gear) {
      expect(item.equipSlot).toBeDefined();
    }
  });

  it('non-gear items have no equipSlot', () => {
    const nonGear = ITEM_TYPES.filter((i) => i.kind !== 'gear');
    for (const item of nonGear) {
      expect(item.equipSlot).toBeUndefined();
    }
  });
});

describe('getItemType', () => {
  it('returns the bread item', () => {
    const bread = getItemType('bread');
    expect(bread).toBeDefined();
    expect(bread!.id).toBe('bread');
    expect(bread!.kind).toBe('food');
    expect(bread!.value).toBe(3);
  });

  it('returns undefined for unknown id', () => {
    expect(getItemType('nope')).toBeUndefined();
  });

  it('returns gear item with equipSlot', () => {
    const hat = getItemType('hat');
    expect(hat).toBeDefined();
    expect(hat!.id).toBe('hat');
    expect(hat!.kind).toBe('gear');
    expect(hat!.equipSlot).toBe('hat');
  });

  it('hat is "Кепка" with 🧢 emoji', () => {
    const hat = getItemType('hat');
    expect(hat!.name).toBe('Кепка');
    expect(hat!.emoji).toBe('🧢');
  });

  it('stick, rope, coin are defined', () => {
    expect(getItemType('stick')).toBeDefined();
    expect(getItemType('rope')).toBeDefined();
    expect(getItemType('coin')).toBeDefined();
  });
});

describe('stackLimitFor', () => {
  it('returns DEFAULT_STACK_LIMIT for regular item', () => {
    expect(stackLimitFor(getItemType('bread'))).toBe(DEFAULT_STACK_LIMIT);
  });

  it('returns 1 for unique item', () => {
    const uniqueItem = { ...getItemType('bread')!, unique: true };
    expect(stackLimitFor(uniqueItem as any)).toBe(1);
  });

  it('returns DEFAULT_STACK_LIMIT for undefined', () => {
    expect(stackLimitFor(undefined)).toBe(DEFAULT_STACK_LIMIT);
  });

  it('returns stackLimit when set', () => {
    expect(stackLimitFor(getItemType('coin'))).toBe(100);
  });

  it('returns DEFAULT_STACK_LIMIT when no stackLimit and not unique', () => {
    expect(stackLimitFor(getItemType('stick'))).toBe(DEFAULT_STACK_LIMIT);
  });
});

describe('World items', () => {
  it('empty World has empty items array', () => {
    const world = new World({ nextId: 0, conversations: [], players: [], agents: [] });
    expect(world.items).toEqual([]);
  });

  it('World roundtrip preserves item data', () => {
    const item: SerializedWorldItem = {
      id: 'item-1',
      type: 'bread',
      position: { x: 5, y: 10 },
    };
    const world = new World({
      nextId: 1,
      conversations: [],
      players: [],
      agents: [],
      items: [item],
    });

    expect(world.items).toHaveLength(1);
    expect(world.items[0].id).toBe('item-1');
    expect(world.items[0].type).toBe('bread');
    expect(world.items[0].position).toEqual({ x: 5, y: 10 });

    const serialized = world.serialize();
    expect(serialized.items).toHaveLength(1);
    expect(serialized.items![0].id).toBe('item-1');
    expect(serialized.items![0].type).toBe('bread');
    expect(serialized.items![0].position).toEqual({ x: 5, y: 10 });

    const restored = new World(serialized);
    expect(restored.items).toHaveLength(1);
    expect(restored.items[0].id).toBe('item-1');
    expect(restored.items[0].type).toBe('bread');
    expect(restored.items[0].position).toEqual({ x: 5, y: 10 });
  });

  it('World without items field in serialized data constructs with empty items', () => {
    const serialized: any = { nextId: 0, conversations: [], players: [], agents: [] };
    const world = new World(serialized);
    expect(world.items).toEqual([]);
  });
});

describe('serializedWorldItem schema', () => {
  it('is a valid convex schema object', () => {
    expect(serializedWorldItem.id).toBeDefined();
    expect(serializedWorldItem.type).toBeDefined();
    expect(serializedWorldItem.position).toBeDefined();
  });

  it('schema keys match expected fields', () => {
    const keys = Object.keys(serializedWorldItem);
    expect(keys).toEqual(['id', 'type', 'position', 'count']);
  });

  it('position field is an object validator with x and y', () => {
    expect(serializedWorldItem.position.fields.x).toBeDefined();
    expect(serializedWorldItem.position.fields.y).toBeDefined();
  });
});

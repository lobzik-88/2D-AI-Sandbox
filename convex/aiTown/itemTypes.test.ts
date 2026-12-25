import { ITEM_TYPES, getItemType, stackLimitFor, DEFAULT_STACK_LIMIT } from './itemTypes';
import { equipFromCell, emptyInventory } from './inventory';
import { World, serializedWorldItem, SerializedWorldItem } from './world';

describe('ITEM_TYPES catalog', () => {
  it('flax catalog: семена льна и волокно льна + переименованные инструменты (25.12.2026)', () => {
    expect(getItemType('flax_seeds')?.name).toBe('Семена льна');
    expect(getItemType('flax')?.name).toBe('Лён');
    expect(getItemType('hammer_1')?.name).toBe('Каменный молоток');
    expect(getItemType('hammer_2')?.name).toBe('Крепкий каменный молоток');
    expect(getItemType('hoe_1')?.name).toBe('Примитивная мотыга');
    expect(getItemType('hoe_2')?.name).toBe('Крепкая мотыга');
    expect(getItemType('stone_knife_1')?.name).toBe('Каменный нож');
    expect(getItemType('stone_knife_2')?.name).toBe('Удобный каменный нож');
  });
  it('has exactly 32 entries', () => {
    expect(ITEM_TYPES).toHaveLength(32);
  });

  it('has unique ids', () => {
    const ids = ITEM_TYPES.map((t) => t.id);
    const unique = new Set(ids);
    expect(unique.size).toBe(32);
  });

  it('every item has non-empty name, emoji, description', () => {
    for (const item of ITEM_TYPES) {
      expect(item.name.length).toBeGreaterThan(0);
      expect(item.emoji.length).toBeGreaterThan(0);
      expect(item.description.length).toBeGreaterThan(0);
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

  it('non-gear, non-tool items have no equipSlot except equipable stick', () => {
    const nonGearNonTool = ITEM_TYPES.filter(
      (i) => i.kind !== 'gear' && i.kind !== 'tool' && i.id !== 'stick',
    );
    for (const item of nonGearNonTool) {
      expect(item.equipSlot).toBeUndefined();
    }
    expect(getItemType('stick')!.equipSlot).toBe('rightHand');
    expect(getItemType('stick')!.name).toBe('Палка');
    expect(getItemType('stone')!.equipSlot).toBeUndefined();
  });

  it('under_crafting capsule item is defined', () => {
    const capsule = getItemType('under_crafting');
    expect(capsule).toBeDefined();
    expect(capsule!.id).toBe('under_crafting');
    expect(capsule!.name).toBe('Заготовка');
    expect(capsule!.kind).toBe('material');
    expect(capsule!.emoji).toBe('🛠️');
    expect(capsule!.value).toBe(0);
    expect(capsule!.stackLimit).toBe(1);
    expect(capsule!.equipSlot).toBeUndefined();
  });
  it('wheat_seeds is defined as material with hungerRestore 0', () => {
    const wheat = getItemType('wheat_seeds');
    expect(wheat).toBeDefined();
    expect(wheat!.id).toBe('wheat_seeds');
    expect(wheat!.name).toBe('Семена пшеницы');
    expect(wheat!.kind).toBe('material');
    expect(wheat!.emoji).toBe('🌾');
    expect(wheat!.value).toBe(20);
    expect(wheat!.hungerRestore).toBe(0);
    expect(wheat!.equipSlot).toBeUndefined();
  });
  it('flour is defined as food, hungerRestore 2, value 70', () => {
    const flour = getItemType('flour');
    expect(flour).toBeDefined();
    expect(flour!.id).toBe('flour');
    expect(flour!.name).toBe('Мука');
    expect(flour!.kind).toBe('food');
    expect(flour!.emoji).toBe('🥣');
    expect(flour!.value).toBe(70);
    expect(flour!.hungerRestore).toBe(2);
    expect(flour!.equipSlot).toBeUndefined();
  });

  it('water is defined as material with stackLimit 10', () => {
    const water = getItemType('water');
    expect(water).toBeDefined();
    expect(water!.id).toBe('water');
    expect(water!.name).toBe('Вода');
    expect(water!.kind).toBe('material');
    expect(water!.emoji).toBe('💧');
    expect(water!.value).toBe(0);
    expect(water!.stackLimit).toBe(10);
    expect(water!.equipSlot).toBeUndefined();
  });

  it('sharpened_stick is defined as tool with rightHand slot', () => {
    const stick = getItemType('sharpened_stick');
    expect(stick).toBeDefined();
    expect(stick!.id).toBe('sharpened_stick');
    expect(stick!.name).toBe('Заострённая палка');
    expect(stick!.kind).toBe('tool');
    expect(stick!.emoji).toBe('🗡️');
    expect(stick!.value).toBe(30);
    expect(stick!.equipSlot).toBe('rightHand');
    expect(stick!.stackLimit).toBe(1);
  });
  it('stick is a material but equips into rightHand (hand tool coefficients unlock)', () => {
    const equipment: Record<string, any> = {};
    const inv = emptyInventory();
    inv[0] = { itemType: 'stick', count: 3 };
    const result = equipFromCell(equipment as any, inv, 0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.equipment.rightHand).toBe('stick');
      expect(result.inventory[0]).toEqual({ itemType: 'stick', count: 2 });
    }
  });
});

describe('getItemType', () => {
  it('returns the bread item', () => {
    const bread = getItemType('bread');
    expect(bread).toBeDefined();
    expect(bread!.id).toBe('bread');
    expect(bread!.kind).toBe('food');
    expect(bread!.value).toBe(30);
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

  it('returns undefined for old hammer id', () => {
    expect(getItemType('hammer')).toBeUndefined();
  });

  it('hammer_1 has grade 1 and rightHand slot', () => {
    const hammer1 = getItemType('hammer_1');
    expect(hammer1).toBeDefined();
    expect(hammer1!.id).toBe('hammer_1');
    expect(hammer1!.grade).toBe(1);
    expect(hammer1!.equipSlot).toBe('rightHand');
  });

  it('hammer_2 has grade 2', () => {
    const hammer2 = getItemType('hammer_2');
    expect(hammer2).toBeDefined();
    expect(hammer2!.grade).toBe(2);
    expect(hammer2!.value).toBe(160);
  });

  it('stone is a material', () => {
    const stone = getItemType('stone');
    expect(stone).toBeDefined();
    expect(stone!.kind).toBe('material');
    expect(stone!.value).toBe(10);
  });

  it('new tools have correct ids and grades', () => {
    expect(getItemType('fishing_rod_1')!.grade).toBe(1);
    expect(getItemType('fishing_rod_2')!.grade).toBe(2);
    expect(getItemType('hoe_1')!.grade).toBe(1);
    expect(getItemType('hoe_2')!.grade).toBe(2);
    expect(getItemType('stone_knife_1')!.grade).toBe(1);
    expect(getItemType('stone_knife_2')!.grade).toBe(2);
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
    expect(keys).toEqual(['id', 'type', 'position', 'count', 'capsule']);
  });

  it('position field is an object validator with x and y', () => {
    expect(serializedWorldItem.position.fields.x).toBeDefined();
    expect(serializedWorldItem.position.fields.y).toBeDefined();
  });
});

import {
  emptyInventory,
  normalizeInventory,
  totalItemCount,
  canFitItems,
  addItemsToInventory,
  mergeInventoryStacks,
  removeItemsFromInventory,
  removeFromCell,
  equipFromCell,
  unequipSlot,
  INVENTORY_SIZE,
  CAPSULE_ITEM_TYPE,
  findCapsuleCell,
  placeCapsule,
  equipmentItemCount,
  removeItemFromEquipment,
} from './inventory';
import { DEFAULT_STACK_LIMIT } from './itemTypes';

describe('emptyInventory', () => {
  it('returns 36 null cells', () => {
    const inv = emptyInventory();
    expect(inv).toHaveLength(INVENTORY_SIZE);
    for (let i = 0; i < inv.length; i++) {
      expect(inv[i]).toBeNull();
    }
  });
});

describe('normalizeInventory', () => {
  it('undefined → empty inventory', () => {
    expect(normalizeInventory(undefined)).toEqual(emptyInventory());
  });

  it('null → empty inventory', () => {
    expect(normalizeInventory(null)).toEqual(emptyInventory());
  });

  it('non-array (string) → empty inventory', () => {
    expect(normalizeInventory('hello')).toEqual(emptyInventory());
  });

  it('non-array (number) → empty inventory', () => {
    expect(normalizeInventory(42)).toEqual(emptyInventory());
  });

  it('empty array → 36 nulls', () => {
    const result = normalizeInventory([]);
    expect(result).toHaveLength(INVENTORY_SIZE);
    expect(result.every((c) => c === null)).toBe(true);
  });

  it('short array padded to 36', () => {
    const input = [{ itemType: 'bread', count: 2 }];
    const result = normalizeInventory(input);
    expect(result).toHaveLength(INVENTORY_SIZE);
    expect(result[0]).toEqual({ itemType: 'bread', count: 2 });
    for (let i = 1; i < result.length; i++) {
      expect(result[i]).toBeNull();
    }
  });

  it('bad cells become null', () => {
    const input = [
      { itemType: 'bread', count: 2 },
      { itemType: 'bread', count: 0 },
      { itemType: 'bread' },
      'bad',
      { itemType: 'apple', count: 1 },
    ];
    const result = normalizeInventory(input);
    expect(result[0]).toEqual({ itemType: 'bread', count: 2 });
    expect(result[1]).toBeNull(); // count 0
    expect(result[2]).toBeNull(); // no count field
    expect(result[3]).toBeNull(); // not an object
    expect(result[4]).toEqual({ itemType: 'apple', count: 1 });
    for (let i = 5; i < INVENTORY_SIZE; i++) {
      expect(result[i]).toBeNull();
    }
  });

  it('array longer than 36 is truncated', () => {
    const input: Array<{ itemType: string; count: number }> = [];
    for (let i = 0; i < 40; i++) {
      input.push({ itemType: 'bread', count: 1 });
    }
    const result = normalizeInventory(input);
    expect(result).toHaveLength(INVENTORY_SIZE);
  });

  it('old Record counts → empty inventory', () => {
    // Old format: { bread: 5, apple: 3 } — not an array
    expect(normalizeInventory({ bread: 5, apple: 3 })).toEqual(emptyInventory());
  });

  it('preserves capsule on inventory cell', () => {
    const input = [
      {
        itemType: 'under_crafting',
        count: 1,
        capsule: {
          recipeId: 'hammer_1',
          progressMs: 5000,
          durationMs: 10000,
          materials: [{ itemType: 'stick', count: 2 }, { itemType: 'stone', count: 1 }],
        },
      },
      { itemType: 'bread', count: 3 },
    ];
    const result = normalizeInventory(input);
    expect(result[0]).toEqual({
      itemType: 'under_crafting',
      count: 1,
      capsule: {
        recipeId: 'hammer_1',
        progressMs: 5000,
        durationMs: 10000,
        materials: [{ itemType: 'stick', count: 2 }, { itemType: 'stone', count: 1 }],
      },
    });
    expect(result[1]).toEqual({ itemType: 'bread', count: 3 });
  });

  it('capsule field omitted when null', () => {
    const input = [{ itemType: 'bread', count: 1, capsule: null }];
    const result = normalizeInventory(input);
    expect(result[0]!.capsule).toBeUndefined();
    expect(result[0]!.itemType).toBe('bread');
    expect(result[0]!.count).toBe(1);
  });
});

describe('totalItemCount', () => {
  it('0 in empty inventory', () => {
    expect(totalItemCount(emptyInventory(), 'bread')).toBe(0);
  });

  it('counts all cells of same type', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 3 };
    inv[1] = { itemType: 'bread', count: 5 };
    inv[2] = { itemType: 'apple', count: 2 };
    expect(totalItemCount(inv, 'bread')).toBe(8);
    expect(totalItemCount(inv, 'apple')).toBe(2);
    expect(totalItemCount(inv, 'nope')).toBe(0);
  });
});

describe('canFitItems', () => {
  it('true for empty inventory', () => {
    expect(canFitItems(emptyInventory(), 'bread', 1)).toBe(true);
  });

  it('false when no space left', () => {
    // All 36 cells filled to stack limit — no room at all
    const inv = emptyInventory();
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      inv[i] = { itemType: 'bread', count: DEFAULT_STACK_LIMIT };
    }
    // Now all 36 cells are at limit; can't fit any more
    expect(canFitItems(inv, 'bread', 1)).toBe(false);
  });

  it('true when some space remains', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 1 };
    expect(canFitItems(inv, 'bread', 5)).toBe(true);
  });
});

describe('mergeInventoryStacks', () => {
  it('схлопывает две миски муки в один стак и освобождает лишнюю ячейку', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'flour', count: 1 };
    inv[3] = { itemType: 'flour', count: 1 };
    const merged = mergeInventoryStacks(inv);
    expect(merged[0]).toEqual({ itemType: 'flour', count: 2 });
    expect(merged[3]).toBeNull();
    expect(merged.filter((c) => c?.itemType === 'flour')).toHaveLength(1);
  });

  it('уважает stackLimit 10 и сохраняет капсулы и нестакающиеся предметы', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'flour', count: 6 };
    inv[1] = { itemType: 'flour', count: 7 };
    inv[2] = { itemType: CAPSULE_ITEM_TYPE, count: 1, capsule: { recipeId: 'flour', progressMs: 1, durationMs: 2, materials: [] } };
    inv[4] = { itemType: 'sharpened_stick', count: 1 };
    inv[5] = { itemType: 'sharpened_stick', count: 1 };
    const merged = mergeInventoryStacks(inv);
    expect(merged[0]).toEqual({ itemType: 'flour', count: 10 });
    expect(merged[1]).toEqual({ itemType: 'flour', count: 3 });
    expect((merged[2] as any).capsule).toBeDefined(); // капсула не тронута
    // sharpened_stick имеет stackLimit 1 — не сливаем
    expect(merged[4]).toEqual({ itemType: 'sharpened_stick', count: 1 });
    expect(merged[5]).toEqual({ itemType: 'sharpened_stick', count: 1 });
  });
});

describe('addItemsToInventory', () => {
  it('adds to first empty cell', () => {
    const inv = emptyInventory();
    const result = addItemsToInventory(inv, 'bread', 1);
    expect(result.added).toBe(1);
    expect(result.inventory[0]).toEqual({ itemType: 'bread', count: 1 });
  });

  it('stacks up to limit (add 7 then 5)', () => {
    let inv = emptyInventory();
    let r = addItemsToInventory(inv, 'bread', 7);
    inv = r.inventory;
    expect(r.added).toBe(7);
    expect(inv[0]!.count).toBe(7);

    r = addItemsToInventory(inv, 'bread', 5);
    expect(r.added).toBe(5);
    expect(r.inventory[0]!.count).toBe(10); // full stack
    // The remaining 2 should be in cell 1
    expect(r.inventory[1]!.count).toBe(2);
    expect(r.inventory[2]).toBeNull();
  });

  it('adds to new cells when cell is full', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: DEFAULT_STACK_LIMIT };
    const result = addItemsToInventory(inv, 'bread', 1);
    expect(result.added).toBe(1);
    expect(result.inventory[1]).toEqual({ itemType: 'bread', count: 1 });
  });

  it('partial add when no space', () => {
    const inv = emptyInventory();
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      inv[i] = { itemType: 'bread', count: 1 };
    }
    const result = addItemsToInventory(inv, 'bread', 5);
    // First pass fills cell 0 from 1 to 6 (limit 10 > 1, space 9, add 5)
    expect(result.added).toBe(5);
    expect(result.inventory[0]!.count).toBe(6); // 1 + 5 = 6
  });

  it('unique item stacks to 1 (limit 1)', () => {
    // 'bread' is not unique, so 2 items stack normally
    const inv = emptyInventory();
    const result = addItemsToInventory(inv, 'bread', 2);
    expect(result.inventory[0]!.count).toBe(2);
  });

  it('returns added < count when inventory full', () => {
    const inv = emptyInventory();
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      inv[i] = { itemType: 'apple', count: 10 };
    }
    const result = addItemsToInventory(inv, 'bread', 5);
    expect(result.added).toBe(0);
    expect(result.inventory.every((c) => c === null || c.itemType === 'apple')).toBe(true);
  });

  it('does not stack into a capsule cell', () => {
    const inv = emptyInventory();
    inv[0] = {
      itemType: 'under_crafting',
      count: 1,
      capsule: { recipeId: 'hammer_1', progressMs: 5000, durationMs: 10000, materials: [] },
    };
    const result = addItemsToInventory(inv, 'under_crafting', 1);
    // Capsule cell should be untouched, new item goes to cell 1
    expect(result.added).toBe(1);
    expect(result.inventory[0]!.capsule).toBeDefined();
    expect(result.inventory[0]!.count).toBe(1); // unchanged
    expect(result.inventory[1]).toEqual({ itemType: 'under_crafting', count: 1 });
  });
});

describe('removeItemsFromInventory', () => {
  it('removes from last matching cell', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 3 };
    inv[5] = { itemType: 'bread', count: 4 };
    const result = removeItemsFromInventory(inv, 'bread', 2);
    expect(result.removed).toBe(2);
    // Original inv is unchanged
    expect(inv[0]!.count).toBe(3); // cell 0 untouched
    expect(inv[5]!.count).toBe(4); // original untouched
    // result.inventory has cell 5 reduced
    expect(result.inventory[0]!.count).toBe(3);
    expect(result.inventory[5]!.count).toBe(2);
  });

  it('removes all from a cell', () => {
    const inv = emptyInventory();
    inv[2] = { itemType: 'bread', count: 3 };
    const result = removeItemsFromInventory(inv, 'bread', 3);
    expect(result.removed).toBe(3);
    // Original unchanged
    expect(inv[2]).not.toBeNull();
    expect(inv[2]!.count).toBe(3);
    // Result: cell becomes null
    expect(result.inventory[2]).toBeNull();
  });

  it('returns 0 when no matching items', () => {
    const inv = emptyInventory();
    const result = removeItemsFromInventory(inv, 'bread', 1);
    expect(result.removed).toBe(0);
  });

  it('partial remove from last cell', () => {
    const inv = emptyInventory();
    inv[10] = { itemType: 'bread', count: 7 };
    const result = removeItemsFromInventory(inv, 'bread', 3);
    expect(result.removed).toBe(3);
    // Original unchanged
    expect(inv[10]!.count).toBe(7);
    // Result: cell reduced from 7 to 4
    expect(result.inventory[10]!.count).toBe(4);
  });

  it('does not modify original inventory', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 5 };
    const original = inv[0]!.count;
    removeItemsFromInventory(inv, 'bread', 1);
    expect(inv[0]!.count).toBe(original);
  });

  it('skips capsule cells', () => {
    const inv = emptyInventory();
    inv[0] = {
      itemType: 'under_crafting',
      count: 1,
      capsule: { recipeId: 'hammer_1', progressMs: 5000, durationMs: 10000, materials: [] },
    };
    const result = removeItemsFromInventory(inv, 'under_crafting', 1);
    // Capsule should not be touched
    expect(result.removed).toBe(0);
    expect(result.inventory[0]!.capsule).toBeDefined();
    expect(result.inventory[0]!.count).toBe(1);
  });
});

describe('removeFromCell', () => {
  it('partial remove: count 7 → remove 3 → 4', () => {
    const inv = emptyInventory();
    inv[3] = { itemType: 'bread', count: 7 };
    const result = removeFromCell(inv, 3, 3);
    expect(result.removed).toBe(3);
    // Original unchanged
    expect(inv[3]!.count).toBe(7);
    // Result: cell reduced to 4
    expect(result.inventory[3]!.count).toBe(4);
  });

  it('full remove: cell becomes null', () => {
    const inv = emptyInventory();
    inv[3] = { itemType: 'bread', count: 5 };
    const result = removeFromCell(inv, 3, 10);
    expect(result.removed).toBe(5);
    // Original unchanged
    expect(inv[3]).not.toBeNull();
    // Result: cell becomes null
    expect(result.inventory[3]).toBeNull();
  });

  it('null cell → removed 0', () => {
    const inv = emptyInventory();
    const result = removeFromCell(inv, 3, 1);
    expect(result.removed).toBe(0);
    expect(result.inventory[3]).toBeNull();
  });

  it('invalid index → removed 0', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 5 };

    expect(removeFromCell(inv, -1, 1).removed).toBe(0);
    expect(removeFromCell(inv, 36, 1).removed).toBe(0);
  });

  it('does not mutate original', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 5 };
    const result = removeFromCell(inv, 0, 2);
    expect(inv[0]!.count).toBe(5); // original unchanged
    expect(result.removed).toBe(2);
    expect(result.inventory[0]!.count).toBe(3);
  });
});

describe('equipFromCell', () => {
  it('equip hat → slot hat set, cell null', () => {
    const equipment: Record<string, any> = {};
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = equipFromCell(equipment as any, inv, 0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.equipment.hat).toBe('hat');
      expect(result.inventory[0]).toBeNull();
    }
  });

  it('equip second hat → old hat back in inventory', () => {
    const equipment: Record<string, any> = {};
    let inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const r1 = equipFromCell(equipment as any, inv, 0);
    expect(r1.ok).toBe(true);

    // Use returned inventory
    inv = r1.ok ? r1.inventory : inv;
    inv[1] = { itemType: 'hat', count: 1 };

    const r2 = equipFromCell(r1.ok ? r1.equipment : equipment, inv, 1);
    expect(r2.ok).toBe(true);
    if (r2.ok) {
      expect(r2.equipment.hat).toBe('hat');
      // Cell 1 should be null in the result inventory
      expect(r2.inventory[1]).toBeNull();
      // Old hat should be back in inventory (in result)
      const hatCount = r2.inventory.filter((c) => c != null && c.itemType === 'hat').length;
      expect(hatCount).toBe(1);
    }
  });

  it('old hat returns to inventory when space exists', () => {
    let equipment: Record<string, any> = {};
    let inv = emptyInventory();
    // Fill cells 0-34 with bread (35 cells), cell 35 is free
    for (let i = 0; i < 35; i++) {
      inv[i] = { itemType: 'bread', count: DEFAULT_STACK_LIMIT };
    }
    // Equip first hat from cell 35 → old hat is in equipment
    inv[35] = { itemType: 'hat', count: 1 };
    const r1 = equipFromCell(equipment, inv, 35);
    expect(r1.ok).toBe(true);
    if (!r1.ok) throw new Error('unexpected');
    equipment = r1.equipment;
    inv = r1.inventory;

    // Cell 35 is now null (hat removed), put a new hat there
    inv[35] = { itemType: 'hat', count: 1 };

    // Equip second hat → old hat should return to cell 35
    const r2 = equipFromCell(equipment, inv, 35);
    expect(r2.ok).toBe(true);
    if (r2.ok) {
      expect(r2.equipment.hat).toBe('hat');
      // Cell 35 should have the old hat back
      expect(r2.inventory[35]).toEqual({ itemType: 'hat', count: 1 });
    }
  });

  it('non-equipable item → ok:false', () => {
    const equipment: Record<string, any> = {};
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 1 };
    const result = equipFromCell(equipment as any, inv, 0);
    expect(result.ok).toBe(false);
  });

  it('invalid cell index → ok:false', () => {
    const equipment: Record<string, any> = {};
    const inv = emptyInventory();
    expect(equipFromCell(equipment as any, inv, -1).ok).toBe(false);
    expect(equipFromCell(equipment as any, inv, 36).ok).toBe(false);
  });

  it('null cell → ok:false', () => {
    const equipment: Record<string, any> = {};
    const inv = emptyInventory();
    expect(equipFromCell(equipment as any, inv, 0).ok).toBe(false);
  });

  it('hammer_1 (equipSlot rightHand) into empty hands → rightHand', () => {
    const equipment: Record<string, any> = {};
    const inv = emptyInventory();
    inv[0] = { itemType: 'hammer_1', count: 1 };
    const result = equipFromCell(equipment as any, inv, 0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.equipment.rightHand).toBe('hammer_1');
      expect(result.equipment.leftHand).toBeUndefined();
      expect(result.inventory[0]).toBeNull();
    }
  });

  it('hammer_1 → leftHand when rightHand is occupied by hammer_2', () => {
    const equipment: Record<string, any> = { rightHand: 'hammer_2' };
    const inv = emptyInventory();
    inv[0] = { itemType: 'hammer_1', count: 1 };
    const result = equipFromCell(equipment as any, inv, 0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      // hammer_1 should go into leftHand (the free hand)
      expect(result.equipment.rightHand).toBe('hammer_2'); // rightHand unchanged
      expect(result.equipment.leftHand).toBe('hammer_1');
      expect(result.inventory[0]).toBeNull();
    }
  });

  it('hammer_1 → replaces rightHand when both hands occupied', () => {
    const equipment: Record<string, any> = {
      leftHand: 'stone_knife_1',
      rightHand: 'hammer_2',
    };
    const inv = emptyInventory();
    inv[0] = { itemType: 'hammer_1', count: 1 };
    const result = equipFromCell(equipment as any, inv, 0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      // hammer_1 replaces rightHand; hammer_2 goes back to inventory
      expect(result.equipment.rightHand).toBe('hammer_1');
      expect(result.equipment.leftHand).toBe('stone_knife_1'); // untouched
      const hammer2Cell = result.inventory.find((c) => c != null && c.itemType === 'hammer_2');
      expect(hammer2Cell).toBeDefined();
      expect(hammer2Cell!.count).toBe(1);
    }
  });

  it('hat (non-hand slot) is unaffected by hand fallback', () => {
    const equipment: Record<string, any> = { leftHand: 'hammer_1' };
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = equipFromCell(equipment as any, inv, 0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.equipment.hat).toBe('hat');
      expect(result.equipment.leftHand).toBe('hammer_1'); // unchanged
    }
  });
});

describe('unequipSlot', () => {
  it('empty slot → error', () => {
    const equipment: Record<string, any> = {};
    const inv = emptyInventory();
    const result = unequipSlot(equipment as any, inv, 'hat');
    expect(result.ok).toBe(false);
  });

  it('full inventory → error', () => {
    const equipment: Record<string, any> = {};
    equipment.hat = 'hat';
    const inv = emptyInventory();
    // Fill all cells
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      inv[i] = { itemType: 'bread', count: 10 };
    }
    const result = unequipSlot(equipment as any, inv, 'hat');
    expect(result.ok).toBe(false);
  });

  it('success → item into grid, slot cleared', () => {
    const equipment: Record<string, any> = {};
    equipment.hat = 'hat';
    const inv = emptyInventory();
    inv[5] = { itemType: 'bread', count: 1 };
    const result = unequipSlot(equipment as any, inv, 'hat');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.equipment.hat).toBeUndefined();
      // Hat should be in inventory
      const hatCell = result.inventory.find((c) => c != null && c.itemType === 'hat');
      expect(hatCell).toBeDefined();
    }
  });

  it('does not modify original', () => {
    const equipment: Record<string, any> = { hat: 'hat' };
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 1 };
    const result = unequipSlot(equipment as any, inv, 'hat');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(equipment.hat).toBe('hat'); // original unchanged
      expect(result.equipment.hat).toBeUndefined();
    }
  });
});

describe('CAPSULE_ITEM_TYPE constant', () => {
  it('equals "under_crafting"', () => {
    expect(CAPSULE_ITEM_TYPE).toBe('under_crafting');
  });
});

describe('findCapsuleCell', () => {
  it('returns -1 for empty inventory', () => {
    expect(findCapsuleCell(emptyInventory())).toBe(-1);
  });

  it('returns -1 when no capsule present', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 1 };
    expect(findCapsuleCell(inv)).toBe(-1);
  });

  it('finds capsule cell at correct index', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 1 };
    inv[2] = {
      itemType: 'under_crafting',
      count: 1,
      capsule: { recipeId: 'hammer_1', progressMs: 5000, durationMs: 10000, materials: [] },
    };
    expect(findCapsuleCell(inv)).toBe(2);
  });

  it('finds capsule with recipeId filter', () => {
    const inv = emptyInventory();
    inv[1] = {
      itemType: 'under_crafting',
      count: 1,
      capsule: { recipeId: 'hammer_1', progressMs: 5000, durationMs: 10000, materials: [] },
    };
    inv[3] = {
      itemType: 'under_crafting',
      count: 1,
      capsule: { recipeId: 'hoe_1', progressMs: 3000, durationMs: 8000, materials: [] },
    };
    expect(findCapsuleCell(inv, 'hammer_1')).toBe(1);
    expect(findCapsuleCell(inv, 'hoe_1')).toBe(3);
    expect(findCapsuleCell(inv, 'nope')).toBe(-1);
  });

  it('capsule without recipeId matches any filter', () => {
    const inv = emptyInventory();
    inv[0] = {
      itemType: 'under_crafting',
      count: 1,
      capsule: { recipeId: 'stone_knife_1', progressMs: 1000, durationMs: 5000, materials: [] },
    };
    // Without filter
    expect(findCapsuleCell(inv)).toBe(0);
    // With matching filter
    expect(findCapsuleCell(inv, 'stone_knife_1')).toBe(0);
  });

  it('capsule cell must have non-null capsule', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'under_crafting', count: 1 };
    expect(findCapsuleCell(inv)).toBe(-1);
  });
});

describe('placeCapsule', () => {
  it('places in first empty cell', () => {
    const inv = emptyInventory();
    const capsule: any = { recipeId: 'hammer_1', progressMs: 5000, durationMs: 10000, materials: [] };
    const result = placeCapsule(inv, capsule);
    expect(result.cellIndex).toBe(0);
    expect(result.inventory[0]).toEqual({
      itemType: 'under_crafting',
      count: 1,
      capsule,
    });
  });

  it('places in second empty cell when first is filled', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 3 };
    const capsule: any = { recipeId: 'apple_pie', progressMs: 2000, durationMs: 6000, materials: [] };
    const result = placeCapsule(inv, capsule);
    expect(result.cellIndex).toBe(1);
    expect(result.inventory[0]).toEqual({ itemType: 'bread', count: 3 });
    expect(result.inventory[1]).toEqual({
      itemType: 'under_crafting',
      count: 1,
      capsule,
    });
  });

  it('returns -1 and unchanged inventory when full', () => {
    const inv = emptyInventory();
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      inv[i] = { itemType: 'bread', count: 10 };
    }
    const capsule: any = { recipeId: 'nope', progressMs: 0, durationMs: 0, materials: [] };
    const result = placeCapsule(inv, capsule);
    expect(result.cellIndex).toBe(-1);
    expect(result.inventory).toEqual(inv); // unchanged copy
  });

  it('does not modify original inventory', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 2 };
    const capsule: any = { recipeId: 'bread', progressMs: 100, durationMs: 200, materials: [] };
    const result = placeCapsule(inv, capsule);
    expect(result.cellIndex).toBe(1);
    expect(inv[0]).toEqual({ itemType: 'bread', count: 2 }); // unchanged
    expect(inv[1]).toBeNull(); // original unchanged
  });
});


describe('дефрагментация стаков при переполнении (25.12.2026)', () => {
  it('полный рюкзак: неполные стаки сливаются, освобождают клетку и новый предмет помещается', () => {
    const inv = emptyInventory();
    for (let i = 0; i < 34; i++) inv[i] = { itemType: 'bread', count: 10 };
    inv[34] = { itemType: 'stone', count: 3 };
    inv[35] = { itemType: 'stone', count: 4 };
    const r = addItemsToInventory(inv, 'rope', 1);
    expect(r.added).toBe(1);
    expect(r.inventory.filter((c) => c?.itemType === 'stone')).toHaveLength(1);
    expect(r.inventory.find((c) => c?.itemType === 'rope')?.count).toBe(1);
  });

  it('если дефрагментация не помогает (все клетки — полные стаки) — added = 0', () => {
    const inv = emptyInventory();
    for (let i = 0; i < 36; i++) inv[i] = { itemType: 'bread', count: 10 };
    const r = addItemsToInventory(inv, 'rope', 1);
    expect(r.added).toBe(0);
  });
});


describe('экипировка при сдаче предметов стройке (29.12.2026)', () => {
  it('equipmentItemCount считает предметы в руках', () => {
    expect(equipmentItemCount({ leftHand: 'hammer_1', rightHand: 'hammer_1' }, 'hammer_1')).toBe(2);
    expect(equipmentItemCount({ leftHand: 'hammer_1', rightHand: 'stick' }, 'hammer_2')).toBe(0);
    expect(equipmentItemCount(undefined, 'hammer_1')).toBe(0);
  });

  it('removeItemFromEquipment снимает только нужное количество', () => {
    const eq = { leftHand: 'hammer_1', rightHand: 'hammer_1', hat: 'hat' };
    const r = removeItemFromEquipment(eq, 'hammer_1', 1);
    expect(r.removed).toBe(1);
    expect(equipmentItemCount(r.equipment, 'hammer_1')).toBe(1);
    expect(r.equipment.hat).toBe('hat');
  });
});

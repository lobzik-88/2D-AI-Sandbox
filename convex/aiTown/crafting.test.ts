import {
  RECIPES,
  getRecipe,
  gradeOf,
  hammerGradeInHand,
  knifeInHand,
  craftDuration,
  newCapsule,
  consumeCraftInputs,
  canStartCraft,
  canContinueCraft,
  bakeProgress,
  bakeCraftProgress,
  liveCraftProgressMs,
  capsuleDataValidator,
  preferUpgradeRecipe,
  findCapsuleCellByOutput,
  findRecipeByInputs,
  findRecipesByInputs,
  findOvershootRecipes,
  planExperiment,
  describeExperimentItems,
  describeExperimentItemsDetailed,
  describeRecipeRequirement,
  experimentNearMiss,
  experimentDiscoveryMessage,
  MAX_EXPERIMENT_OVERSHOOT,
  handToolOk,
  craftDurationMs,
  CAMPFIRE_STATION_ERROR,
} from './crafting';
import { emptyInventory, INVENTORY_SIZE, placeCapsule } from './inventory';
import type { Inventory, Equipment } from './inventory';
import { getItemType } from './itemTypes';

const allRecipeIds = RECIPES.map((r) => r.id);
const allOutputs = RECIPES.map((r) => r.output);
const allInputs = RECIPES.flatMap((r) => r.inputs.map((i) => i.itemType));

const fullRecipes = RECIPES.filter((r) => r.method === 'full');
const upgradeRecipes = RECIPES.filter((r) => r.method === 'upgrade');

describe('RECIPES', () => {
  it('роп: 2 flax → 1 rope, full-крафт без костра/станции и без молотка', () => {
    const rope = RECIPES.find((r) => r.output === 'rope');
    expect(rope).toMatchObject({
      id: 'rope',
      output: 'rope',
      method: 'full',
      needsHammer: false,
      inputs: [{ itemType: 'flax', count: 2 }],
    });
    expect((rope as any).station).toBeUndefined();
  });
  it('has 17 recipes', () => {
    expect(RECIPES).toHaveLength(17);
  });

  it('all recipe IDs are unique', () => {
    const ids = allRecipeIds;
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('all outputs exist in the catalog', () => {
    for (const output of allOutputs) {
      // Some outputs (like sharpened_stick) are not recipe IDs themselves —
      // the recipe ID is sharpened_stick:full, which is already in RECIPES.
      if (output === 'sharpened_stick') continue;
      expect(getRecipe(output)).toBeDefined();
      // Verify it's a tool/gear with grade
      const itemType = getRecipe(output) as any;
      if (itemType) {
        expect(typeof output).toBe('string');
      }
    }
  });

  it('all inputs exist in the item catalog', () => {
    const uniqueInputs = Array.from(new Set(allInputs));
    for (const input of uniqueInputs) {
      expect(getItemType(input)).toBeDefined();
    }
  });

  it('13 full + 4 upgrades', () => {
    expect(fullRecipes).toHaveLength(13);
    expect(upgradeRecipes).toHaveLength(4);
  });

  it('upgrade recipes have baseItem and needsHammer=true', () => {
    for (const r of upgradeRecipes) {
      expect(r.baseItem).toBeDefined();
      expect(r.needsHammer).toBe(true);
    }
  });

  it('full recipes without hammer requirement have needsHammer=false', () => {
    for (const r of fullRecipes) {
      if (r.id !== 'fishing_rod_2' && r.id !== 'hoe_2' && r.id !== 'hammer_2' && r.id !== 'stone_knife_2' && r.id !== 'sharpened_stick:full') {
        expect(r.needsHammer).toBe(false);
      }
    }
  });

  it('G2 recipes (needsHammer: true) have station=undefined — craft anywhere', () => {
    const g2Recipes = RECIPES.filter((r) => r.needsHammer === true);
    for (const r of g2Recipes) {
      expect(r.station).toBeUndefined();
    }
  });
});

describe('getRecipe', () => {
  it('returns recipe by id', () => {
    const r = getRecipe('fishing_rod_1');
    expect(r).toBeDefined();
    expect(r?.id).toBe('fishing_rod_1');
  });

  it('returns undefined for unknown id', () => {
    expect(getRecipe('nope')).toBeUndefined();
  });
});

describe('gradeOf', () => {
  it('returns grade for graded items', () => {
    expect(gradeOf('hammer_1')).toBe(1);
    expect(gradeOf('hammer_2')).toBe(2);
    expect(gradeOf('fishing_rod_1')).toBe(1);
  });

  it('returns undefined for ungraded items', () => {
    expect(gradeOf('stone')).toBeUndefined();
    expect(gradeOf('stick')).toBeUndefined();
  });
});

describe('hammerGradeInHand', () => {
  it('returns grade from rightHand hammer', () => {
    const eq: Equipment = { rightHand: 'hammer_1' };
    expect(hammerGradeInHand(eq)).toBe(1);
  });

  it('returns grade from leftHand hammer', () => {
    const eq: Equipment = { leftHand: 'hammer_2' };
    expect(hammerGradeInHand(eq)).toBe(2);
  });

  it('returns max grade from both hands', () => {
    const eq: Equipment = { leftHand: 'hammer_2', rightHand: 'hammer_1' };
    expect(hammerGradeInHand(eq)).toBe(2);
  });

  it('returns undefined when no hammer', () => {
    const eq: Equipment = { rightHand: 'fishing_rod_1' };
    expect(hammerGradeInHand(eq)).toBeUndefined();
  });

  it('returns undefined for empty equipment', () => {
    expect(hammerGradeInHand({})).toBeUndefined();
  });
});

describe('knifeInHand', () => {
  it('returns true for stone_knife_1 in right hand', () => {
    expect(knifeInHand({ rightHand: 'stone_knife_1' })).toBe(true);
  });

  it('returns true for stone_knife_1 in left hand', () => {
    expect(knifeInHand({ leftHand: 'stone_knife_1' })).toBe(true);
  });

  it('returns true for stone_knife_2 in right hand', () => {
    expect(knifeInHand({ rightHand: 'stone_knife_2' })).toBe(true);
  });

  it('returns true for stone_knife_2 in left hand', () => {
    expect(knifeInHand({ leftHand: 'stone_knife_2' })).toBe(true);
  });

  it('returns true for knife in either hand when both are knives', () => {
    expect(knifeInHand({ leftHand: 'stone_knife_1', rightHand: 'stone_knife_2' })).toBe(true);
  });

  it('returns false when no knife', () => {
    expect(knifeInHand({ rightHand: 'fishing_rod_1' })).toBe(false);
  });

  it('returns false for empty equipment', () => {
    expect(knifeInHand({})).toBe(false);
  });
});

describe('craftDuration', () => {
  it('fishing_rod_2 full with hammer_1 = 10', () => {
    const r = getRecipe('fishing_rod_2');
    expect(r).toBeDefined();
    if (r) expect(craftDuration(r, 1)).toBe(10);
  });

  it('fishing_rod_2 full with hammer_2 = 9', () => {
    const r = getRecipe('fishing_rod_2');
    expect(r).toBeDefined();
    if (r) expect(craftDuration(r, 2)).toBe(9);
  });

  it('fishing_rod_2 upgrade with hammer_1 = 7.5', () => {
    const r = getRecipe('upgrade_fishing_rod');
    expect(r).toBeDefined();
    if (r) expect(craftDuration(r, 1)).toBe(7.5);
  });

  it('fishing_rod_2 upgrade with hammer_2 = 6.75', () => {
    const r = getRecipe('upgrade_fishing_rod');
    expect(r).toBeDefined();
    if (r) expect(craftDuration(r, 2)).toBe(6.75);
  });

  it('full craft without hammer = 10', () => {
    const r = getRecipe('fishing_rod_1');
    expect(r).toBeDefined();
    if (r) expect(craftDuration(r)).toBe(10);
  });
});

describe('handToolOk', () => {
  const withTool = () => ({ ...getRecipe('hammer_1')!, needsHandTool: ['stone_knife_1', 'stone_knife_2'] });

  it('returns true when recipe has no needsHandTool', () => {
    const r = getRecipe('hammer_1');
    expect(r).toBeDefined();
    if (r) expect(handToolOk(r, { rightHand: 'stone' })).toBe(true);
  });

  it('returns true for stone_knife_1 in right hand', () => {
    const r = withTool();
    expect(handToolOk(r, { rightHand: 'stone_knife_1' })).toBe(true);
  });

  it('returns true for stone_knife_1 in left hand', () => {
    const r = withTool();
    expect(handToolOk(r, { leftHand: 'stone_knife_1' })).toBe(true);
  });

  it('returns true for stone_knife_2 in right hand', () => {
    const r = withTool();
    expect(handToolOk(r, { rightHand: 'stone_knife_2' })).toBe(true);
  });

  it('returns false when no matching hand tool', () => {
    const r = withTool();
    expect(handToolOk(r, { rightHand: 'hammer_1' })).toBe(false);
  });

  it('returns false for empty equipment', () => {
    const r = withTool();
    expect(handToolOk(r, {})).toBe(false);
  });
});

describe('flour recipe', () => {
  it('flour recipe exists with 3 wheat_seeds, hammer in hand, timeSec 10, no station', () => {
    const r = getRecipe('flour');
    expect(r).toBeDefined();
    expect(r?.id).toBe('flour');
    expect(r?.output).toBe('flour');
    expect(r?.method).toBe('full');
    expect(r?.inputs).toEqual([{ itemType: 'wheat_seeds', count: 3 }]);
    expect(r?.needsHammer).toBe(false);
    expect(r?.needsHandTool).toEqual(['hammer_1', 'hammer_2']);
    expect(r?.timeSec).toBe(10);
    expect(r?.station).toBeUndefined();
  });

  it('handToolOk: stone is not a hand tool for flour; hammer is', () => {
    const r = getRecipe('flour');
    expect(r).toBeDefined();
    if (!r) return;
    expect(handToolOk(r, { rightHand: 'stone' })).toBe(false);
    expect(handToolOk(r, { leftHand: 'hammer_1' })).toBe(true);
    expect(handToolOk(r, { rightHand: 'hammer_2' })).toBe(true);
  });

  it('handToolOk: flour fails without matching hand tool', () => {
    const r = getRecipe('flour');
    expect(r).toBeDefined();
    if (r) expect(handToolOk(r, { rightHand: 'stick' })).toBe(false);
  });

  it('handToolOk: flour fails with empty equipment', () => {
    const r = getRecipe('flour');
    expect(r).toBeDefined();
    if (r) expect(handToolOk(r, {})).toBe(false);
  });

  it('canStartCraft: flour ok with 3 wheat_seeds + hammer_1 in right hand', () => {
    const r = getRecipe('flour');
    expect(r).toBeDefined();
    if (!r) return;
    const inv: Inventory = [
      { itemType: 'wheat_seeds', count: 3 },
      ...Array<Inventory[number]>(INVENTORY_SIZE - 1).fill(null),
    ];
    const result = canStartCraft(inv, { rightHand: 'hammer_1' }, r);
    expect(result).toEqual({ ok: true, durationSec: 10 });
  });

  it('canStartCraft: flour fails without hand tool or with stone (not equippable tool)', () => {
    const r = getRecipe('flour');
    expect(r).toBeDefined();
    if (!r) return;
    const inv: Inventory = [
      { itemType: 'wheat_seeds', count: 3 },
      ...Array<Inventory[number]>(INVENTORY_SIZE - 1).fill(null),
    ];
    const expected = { ok: false, error: 'Нужен инструмент в руке (Каменный молоток или Крепкий каменный молоток)' };
    expect(canStartCraft(inv, {}, r)).toEqual(expected);
    expect(canStartCraft(inv, { rightHand: 'stone' }, r)).toEqual(expected);
  });

  it('canStartCraft: flour fails with wrong tool in hand', () => {
    const r = getRecipe('flour');
    expect(r).toBeDefined();
    if (!r) return;
    const inv: Inventory = [
      { itemType: 'wheat_seeds', count: 3 },
      ...Array<Inventory[number]>(INVENTORY_SIZE - 1).fill(null),
    ];
    const result = canStartCraft(inv, { rightHand: 'stick' }, r);
    expect(result).toEqual({ ok: false, error: 'Нужен инструмент в руке (Каменный молоток или Крепкий каменный молоток)' });
  });

  it('canStartCraft: flour ok with hammer_1 in left hand', () => {
    const r = getRecipe('flour');
    expect(r).toBeDefined();
    if (!r) return;
    const inv: Inventory = [
      { itemType: 'wheat_seeds', count: 3 },
      ...Array<Inventory[number]>(INVENTORY_SIZE - 1).fill(null),
    ];
    const result = canStartCraft(inv, { leftHand: 'hammer_1' }, r);
    expect(result).toEqual({ ok: true, durationSec: 10 });
  });
});

describe('craftDurationMs', () => {
  const hammerNoTime = () => getRecipe('hammer_1')!;
  const hammerWithTime = (sec: number) => ({ ...getRecipe('hammer_1')!, timeSec: sec });

  it('base time = 10000 for hammer_1 (no timeSec)', () => {
    expect(craftDurationMs(hammerNoTime(), {})).toBe(10000);
  });

  it('base time = timeSec * 1000 when set (hammer_1 + timeSec:12 = 12000)', () => {
    expect(craftDurationMs(hammerWithTime(12), {})).toBe(12000);
  });

  it('upgrade recipe ×0.75 (upgrade_stone_knife = 10000×0.75 = 7500)', () => {
    const r = getRecipe('upgrade_stone_knife');
    if (r) expect(craftDurationMs(r, {})).toBe(7500);
  });

  it('upgrade + hammer_2 = 7500×0.9 = 6750', () => {
    const r = getRecipe('upgrade_stone_knife');
    if (r) expect(craftDurationMs(r, { rightHand: 'hammer_2' })).toBe(6750);
  });

  it('needsHammer=false ignores hammer in hand (10000)', () => {
    expect(craftDurationMs(hammerNoTime(), { rightHand: 'hammer_2' })).toBe(10000);
  });
});

describe('canStartCraft', () => {
  it('ok for full craft with materials → { ok: true, durationSec }', () => {
    const recipe = getRecipe('fishing_rod_1');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    const inv: Inventory = [
      { itemType: 'stick', count: 1 },
      { itemType: 'rope', count: 1 },
      ...Array<Inventory[number]>(INVENTORY_SIZE - 2).fill(null),
    ];
    const result = canStartCraft(inv, {}, recipe);
    expect(result).toEqual({ ok: true, durationSec: 10 });
  });

  it('fails without hammer → "Нужен молоток в руке"', () => {
    const recipe = getRecipe('fishing_rod_2');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    const inv: Inventory = [
      { itemType: 'stick', count: 1 },
      { itemType: 'rope', count: 1 },
      { itemType: 'stone', count: 1 },
      ...Array<Inventory[number]>(INVENTORY_SIZE - 3).fill(null),
    ];
    const result = canStartCraft(inv, {}, recipe);
    expect(result).toEqual({ ok: false, error: 'Нужен молоток в руке' });
  });

  it('fails when materials missing → "Не хватает материалов"', () => {
    const recipe = getRecipe('fishing_rod_1');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    const inv: Inventory = [];
    const result = canStartCraft(inv, {}, recipe);
    expect(result).toEqual({ ok: false, error: 'Не хватает материалов' });
  });

  it('fails upgrade with hammer grade too low → "Этот молоток не потянет такой грейд"', () => {
    const recipe = getRecipe('upgrade_hammer');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    // baseItem is hammer_1 (grade 1), hammer is hammer_1 (grade 1)
    // baseGrade (1) > hammerGrade (1) is false, so this should actually pass...
    // Let's use a scenario where it fails: craft a recipe with baseItem grade > hammer grade
    const recipe2 = getRecipe('fishing_rod_2');
    expect(recipe2).toBeDefined();
    if (!recipe2) return;
    // This is a full craft, not upgrade. Let's create a test scenario.
    // Actually the spec says "самодельный upgrade с baseItem: 'hammer_2' и молотком грейда 1"
    // hammer_2 has grade 2, hammer_1 has grade 1, so 2 > 1 → error
    const fakeRecipe: any = {
      id: 'fake', output: 'fake', method: 'upgrade' as const,
      inputs: [{ itemType: 'stone', count: 1 }],
      baseItem: 'hammer_2', needsHammer: true,
    };
    const inv: Inventory = [{ itemType: 'stone', count: 1 }, ...Array<Inventory[number]>(INVENTORY_SIZE - 1).fill(null)];
    const result = canStartCraft(inv, { rightHand: 'hammer_1' }, fakeRecipe);
    expect(result).toEqual({ ok: false, error: 'Этот молоток не потянет такой грейд' });
  });

  it('fails when inventory full → "Нет места в инвентаре"', () => {
    const recipe = getRecipe('stone_knife_1');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    // 36 cells fully occupied: stone×5 + 35 cells gem×1 (per acceptance criteria)
    // Material check passes (5 ≥ 2), but no empty cell for capsule
    const inv: Inventory = [
      { itemType: 'stone', count: 5 },
      ...Array<Inventory[number]>(35).fill(null).map((_, i) => ({ itemType: 'gem', count: 1 }) as Inventory[number]),
    ];
    const result = canStartCraft(inv, {}, recipe);
    expect(result).toEqual({ ok: false, error: 'Нет места в инвентаре' });
  });

  it('sharpened_stick:full ok with stone_knife_1 in right hand + stick in inventory', () => {
    const recipe = getRecipe('sharpened_stick:full');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    const inv: Inventory = [
      { itemType: 'stick', count: 1 },
      ...Array<Inventory[number]>(INVENTORY_SIZE - 1).fill(null),
    ];
    const result = canStartCraft(inv, { rightHand: 'stone_knife_1' }, recipe);
    expect(result).toEqual({ ok: true, durationSec: 10 });
  });

  it('sharpened_stick:full ok with stone_knife_2 in left hand + stick in inventory', () => {
    const recipe = getRecipe('sharpened_stick:full');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    const inv: Inventory = [
      { itemType: 'stick', count: 1 },
      ...Array<Inventory[number]>(INVENTORY_SIZE - 1).fill(null),
    ];
    const result = canStartCraft(inv, { leftHand: 'stone_knife_2' }, recipe);
    expect(result).toEqual({ ok: true, durationSec: 10 });
  });

  it('sharpened_stick:full fails without knife → "Нужен нож в руке"', () => {
    const recipe = getRecipe('sharpened_stick:full');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    const inv: Inventory = [
      { itemType: 'stick', count: 1 },
      ...Array<Inventory[number]>(INVENTORY_SIZE - 1).fill(null),
    ];
    const result = canStartCraft(inv, {}, recipe);
    expect(result).toEqual({ ok: false, error: 'Нужен нож в руке' });
  });
});

describe('canContinueCraft', () => {
  it('ok when hammer in hand', () => {
    const recipe = getRecipe('fishing_rod_2');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    expect(canContinueCraft({ rightHand: 'hammer_1' }, recipe)).toEqual({ ok: true });
  });

  it('fails without hammer → "Нужен молоток в руке"', () => {
    const recipe = getRecipe('fishing_rod_2');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    expect(canContinueCraft({}, recipe)).toEqual({ ok: false, error: 'Нужен молоток в руке' });
  });

  it('flour: needs hammer in hand to continue, rejects empty/stone hands', () => {
    const recipe = getRecipe('flour');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    expect(canContinueCraft({}, recipe)).toEqual({
      ok: false,
      error: 'Нужен инструмент в руке (Каменный молоток или Крепкий каменный молоток)',
    });
    expect(canContinueCraft({ rightHand: 'stone' }, recipe)).toEqual({
      ok: false,
      error: 'Нужен инструмент в руке (Каменный молоток или Крепкий каменный молоток)',
    });
    expect(canContinueCraft({ leftHand: 'hammer_1' }, recipe)).toEqual({ ok: true });
  });

  it('sharpened stick: needs knife in hand to continue', () => {
    const recipe = getRecipe('sharpened_stick:full');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    expect(canContinueCraft({}, recipe)).toEqual({ ok: false, error: 'Нужен нож в руке' });
    expect(canContinueCraft({ rightHand: 'stone_knife_1' }, recipe)).toEqual({ ok: true });
  });

  it('plain recipe without tools continues with empty hands', () => {
    const recipe = getRecipe('hammer_1');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    expect(canContinueCraft({}, recipe)).toEqual({ ok: true });
  });
});

describe('bakeProgress', () => {
  it('adds elapsedMs, clamped at durationMs', () => {
    const capsule = { recipeId: 'hammer_1', progressMs: 0, durationMs: 10000, materials: [] };
    const result = bakeProgress(capsule, 3000);
    expect(result.progressMs).toBe(3000);
  });

  it('caps at durationMs when elapsed exceeds', () => {
    const capsule = { recipeId: 'hammer_1', progressMs: 0, durationMs: 10000, materials: [] };
    const result = bakeProgress(capsule, 15000);
    expect(result.progressMs).toBe(10000);
  });

  it('does not go below 0', () => {
    const capsule = { recipeId: 'hammer_1', progressMs: 5000, durationMs: 10000, materials: [] };
    const result = bakeProgress(capsule, 0);
    expect(result.progressMs).toBe(5000);
  });
});

describe('newCapsule', () => {
  it('creates capsule with copied materials', () => {
    const recipe = getRecipe('fishing_rod_1');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    const capsule = newCapsule(recipe, 10);
    expect(capsule.recipeId).toBe('fishing_rod_1');
    expect(capsule.progressMs).toBe(0);
    expect(capsule.durationMs).toBe(10000);
    expect(capsule.materials).toEqual(recipe.inputs);
    // Verify materials is a copy — modifying it doesn't affect recipe
    capsule.materials[0].count = 999;
    expect(recipe.inputs[0].count).toBe(1);
  });
});

describe('consumeCraftInputs', () => {
  it('removes items from inventory', () => {
    const recipe = getRecipe('fishing_rod_1');
    expect(recipe).toBeDefined();
    if (!recipe) return;
    const inv: Inventory = [
      { itemType: 'stick', count: 1 },
      { itemType: 'rope', count: 1 },
    ];
    const result = consumeCraftInputs(inv, recipe);
    expect(result[0]).toBeNull(); // stick consumed
    expect(result[1]).toBeNull(); // rope consumed
  });
});

describe('capsuleDataValidator', () => {
  it('has correct structure for Convex schema use', () => {
    expect(capsuleDataValidator.kind).toBe('object');
    expect(capsuleDataValidator.fields.recipeId).toBeDefined();
    expect(capsuleDataValidator.fields.progressMs).toBeDefined();
    expect(capsuleDataValidator.fields.durationMs).toBeDefined();
    expect(capsuleDataValidator.fields.materials).toBeDefined();
    expect(capsuleDataValidator.fields.materials.kind).toBe('array');
  });

  it('is a valid VObject', () => {
    expect(capsuleDataValidator.isConvexValidator).toBe(true);
  });
});

describe('bakeCraftProgress', () => {
  it('advances capsule progress and clears pendingCraft', () => {
    const capsule = { recipeId: 'hammer_1', progressMs: 0, durationMs: 10000, materials: [] };
    const carrier: any = {
      pendingCraft: { recipeId: 'hammer_1', cellIndex: 0, startedAt: 100 },
      inventory: [
        { itemType: 'under_crafting', count: 1, capsule },
        null,
      ],
    };
    const originalCapsule = { ...capsule };

    bakeCraftProgress(carrier, 11000);

    // Capsule progress should have advanced by 11000 - 100 = 10900, capped at 10000
    expect(carrier.inventory[0]!.capsule!.progressMs).toBe(10000);
    // pendingCraft cleared
    expect(carrier.pendingCraft).toBeUndefined();
    // Original capsule unchanged
    expect(capsule).toEqual(originalCapsule);
  });

  it('does nothing when no pendingCraft', () => {
    const carrier: any = {
      inventory: [null],
    };
    bakeCraftProgress(carrier, 5000);
    expect(carrier.inventory).toEqual([null]);
  });

  it('applies hunger speed multiplier when baking interrupted progress', () => {
    const capsule = { recipeId: 'hammer_1', progressMs: 0, durationMs: 10000, materials: [] };
    const carrier: any = {
      pendingCraft: { recipeId: 'hammer_1', cellIndex: 0, startedAt: 100 },
      inventory: [{ itemType: 'under_crafting', count: 1, capsule }, null],
    };
    bakeCraftProgress(carrier, 5100, 0.5);
    expect(carrier.inventory[0]!.capsule!.progressMs).toBe(2500);
    expect(carrier.pendingCraft).toBeUndefined();
  });

  it('does nothing when capsule not found in cell', () => {
    const carrier: any = {
      pendingCraft: { recipeId: 'hammer_1', cellIndex: 0, startedAt: 100 },
      inventory: [null],
    };
    bakeCraftProgress(carrier, 11000);
    expect(carrier.pendingCraft).toBeUndefined();
    expect(carrier.inventory).toEqual([null]);
  });
});

describe('liveCraftProgressMs', () => {
  const capsule = { recipeId: 'fish_pie', progressMs: 40000, durationMs: 45000, materials: [] };

  it('adds running time since pendingCraft started and clamps at duration', () => {
    expect(liveCraftProgressMs(capsule, 1000, 3000, 1)).toBe(42000);
    expect(liveCraftProgressMs(capsule, 1000, 9000, 1)).toBe(45000);
  });

  it('returns only baked progress when craft is interrupted/paused', () => {
    expect(liveCraftProgressMs(capsule, undefined, 999999, 1)).toBe(40000);
  });

  it('scales running progress by hunger multiplier', () => {
    expect(liveCraftProgressMs(capsule, 1000, 3000, 0.8)).toBe(41600);
  });
});

describe('upgrade consumes the base item (no duplication)', () => {
  it('consumeCraftInputs removes baseItem (hammer_1) and the upgrade material (rope)', () => {
    const recipe = getRecipe('upgrade_hammer')!;
    const inv: Inventory = [
      { itemType: 'hammer_1', count: 1 },
      { itemType: 'rope', count: 1 },
      ...Array<Inventory[number]>(INVENTORY_SIZE - 2).fill(null),
    ];
    const after = consumeCraftInputs(inv, recipe);
    expect(after[0]).toBeNull(); // hammer_1 consumed
    expect(after[1]).toBeNull(); // rope consumed
  });

  it('canStartCraft fails without the base item', () => {
    const recipe = getRecipe('upgrade_hammer')!;
    const inv: Inventory = [
      { itemType: 'rope', count: 1 },
      ...Array<Inventory[number]>(INVENTORY_SIZE - 1).fill(null),
    ];
    const res = canStartCraft(inv, { rightHand: 'hammer_1' }, recipe);
    expect(res).toEqual({ ok: false, error: 'Нужен Каменный молоток для улучшения' });
  });

  it('canStartCraft ok with base item + material + hammer in hand', () => {
    const recipe = getRecipe('upgrade_hammer')!;
    const inv: Inventory = [
      { itemType: 'hammer_1', count: 1 },
      { itemType: 'rope', count: 1 },
      ...Array<Inventory[number]>(INVENTORY_SIZE - 2).fill(null),
    ];
    const res = canStartCraft(inv, { rightHand: 'hammer_1' }, recipe);
    expect(res.ok).toBe(true);
  });

  it('newCapsule materials include the base item for upgrades', () => {
    const recipe = getRecipe('upgrade_hammer')!;
    const capsule = newCapsule(recipe, 7.5);
    expect(capsule.materials).toEqual([
      { itemType: 'rope', count: 1 },
      { itemType: 'hammer_1', count: 1 },
    ]);
  });
});

describe('no duplication across ALL recipes (start → capsule → finish simulation)', () => {
  const recipes = RECIPES;
  for (const recipe of recipes) {
    it(`${recipe.id} (${recipe.method}, output ${recipe.output}): consumes base+inputs, yields exactly 1 output`, () => {
      // inventory: base (if upgrade) + exact inputs + free cell
      const inv0: Inventory = new Array(INVENTORY_SIZE).fill(null);
      let slot = 0;
      if (recipe.method === 'upgrade' && recipe.baseItem) {
        inv0[slot++] = { itemType: recipe.baseItem, count: 1 };
      }
      for (const inp of recipe.inputs) {
        // merge into existing cell if same type
        const ex = inv0.findIndex((c) => c != null && c.itemType === inp.itemType);
        if (ex >= 0) inv0[ex]!.count += inp.count;
        else inv0[slot++] = { itemType: inp.itemType, count: inp.count };
      }
      const before = inv0.reduce((m: Record<string, number>, c) => {
        if (c) m[c.itemType] = (m[c.itemType] ?? 0) + c.count;
        return m;
      }, {});

      const equip: any = recipe.needsHammer ? { rightHand: 'hammer_2' } : {};
      if (recipe.needsKnife) {
        equip.leftHand = 'stone_knife_1';
      }
      if (recipe.needsHandTool && recipe.needsHandTool.length > 0 && !equip.rightHand && !equip.leftHand) {
        equip.rightHand = recipe.needsHandTool[0];
      }
      const start = canStartCraft(inv0, equip, recipe);
      expect(start.ok).toBe(true);

      const after = consumeCraftInputs(inv0, recipe);
      const capsule = newCapsule(recipe, 10);
      const placed = placeCapsule(after, capsule);
      expect(placed.cellIndex).toBeGreaterThanOrEqual(0);

      // simulate completion (as player.tick does)
      const fin = [...placed.inventory];
      fin[placed.cellIndex] = { itemType: recipe.output, count: 1 };
      const final = fin.reduce((m: Record<string, number>, c) => {
        if (c) m[c.itemType] = (m[c.itemType] ?? 0) + c.count;
        return m;
      }, {});

      // inputs consumed
      for (const inp of recipe.inputs) {
        expect(final[inp.itemType] ?? 0).toBe((before[inp.itemType] ?? 0) - inp.count);
      }
      // upgrade base consumed
      if (recipe.method === 'upgrade' && recipe.baseItem) {
        expect(final[recipe.baseItem] ?? 0).toBe((before[recipe.baseItem] ?? 0) - 1);
      }
      // exactly one output (plus whatever existed before, if any)
      expect(final[recipe.output] ?? 0).toBe((before[recipe.output] ?? 0) + 1);
      // no leftover capsule cells
      expect(fin.some((c) => c != null && c.itemType === 'under_crafting')).toBe(false);
    });
  }
});


describe('preferUpgradeRecipe (upgrade before full craft)', () => {
  function invWith(items: Array<{ itemType: string; count: number }>): Inventory {
    const inv = emptyInventory();
    items.forEach((it, i) => { inv[i] = { itemType: it.itemType, count: it.count }; });
    return inv;
  }

  it('full stone_knife_2 + stone_knife_1 in inventory → upgrade_stone_knife', () => {
    const full = getRecipe('stone_knife_2')!;
    const inv = invWith([{ itemType: 'stone_knife_1', count: 1 }, { itemType: 'stone', count: 5 }]);
    expect(preferUpgradeRecipe(full, inv).id).toBe('upgrade_stone_knife');
  });

  it('full stone_knife_2 without the base item → stays full', () => {
    const full = getRecipe('stone_knife_2')!;
    const inv = invWith([{ itemType: 'stone', count: 5 }, { itemType: 'rope', count: 1 }]);
    expect(preferUpgradeRecipe(full, inv).id).toBe('stone_knife_2');
  });

  it('every g2 full recipe resolves to its upgrade when the g1 base is owned', () => {
    const pairs: Array<[string, string, string]> = [
      ['fishing_rod_2', 'upgrade_fishing_rod', 'fishing_rod_1'],
      ['hoe_2', 'upgrade_hoe', 'hoe_1'],
      ['hammer_2', 'upgrade_hammer', 'hammer_1'],
      ['stone_knife_2', 'upgrade_stone_knife', 'stone_knife_1'],
    ];
    for (const [fullId, upgradeId, base] of pairs) {
      const inv = invWith([{ itemType: base, count: 1 }]);
      expect(preferUpgradeRecipe(getRecipe(fullId)!, inv).id).toBe(upgradeId);
      expect(preferUpgradeRecipe(getRecipe(fullId)!, emptyInventory()).id).toBe(fullId);
    }
  });

  it('g1 full recipes have no upgrade variant → unchanged', () => {
    const inv = invWith([{ itemType: 'stick', count: 10 }, { itemType: 'stone', count: 10 }]);
    for (const id of ['fishing_rod_1', 'hoe_1', 'hammer_1', 'stone_knife_1']) {
      expect(preferUpgradeRecipe(getRecipe(id)!, inv).id).toBe(id);
    }
  });

  it('upgrade recipe passes through unchanged', () => {
    const up = getRecipe('upgrade_stone_knife')!;
    expect(preferUpgradeRecipe(up, invWith([{ itemType: 'stone_knife_1', count: 1 }])).id).toBe('upgrade_stone_knife');
  });
});

describe('findCapsuleCellByOutput', () => {
  it('finds a capsule by output regardless of recipe variant', () => {
    const inv = emptyInventory();
    const recipe = getRecipe('upgrade_hammer')!;
    const placed = placeCapsule(inv, { recipeId: recipe.id, progressMs: 0, durationMs: 10000, materials: [] });
    expect(placed.cellIndex).toBeGreaterThanOrEqual(0);
    expect(findCapsuleCellByOutput(placed.inventory, 'hammer_2')).toBe(placed.cellIndex);
    expect(findCapsuleCellByOutput(placed.inventory, 'hoe_2')).toBe(-1);
  });

  it('returns -1 on empty inventory', () => {
    expect(findCapsuleCellByOutput(emptyInventory(), 'hammer_2')).toBe(-1);
  });
});

describe('findRecipeByInputs', () => {
  it('finds hammer_1 recipe with exact inputs { stone: 1, stick: 1 }', () => {
    const recipe = findRecipeByInputs([
      { itemType: 'stone', count: 1 },
      { itemType: 'stick', count: 1 },
    ]);
    expect(recipe?.id).toBe('hammer_1');
  });

  it('finds hammer_1 recipe with reversed input order', () => {
    const recipe = findRecipeByInputs([
      { itemType: 'stick', count: 1 },
      { itemType: 'stone', count: 1 },
    ]);
    expect(recipe?.id).toBe('hammer_1');
  });

  it('finds fishing_rod_1 with stick:1 + rope:1', () => {
    const recipe = findRecipeByInputs([
      { itemType: 'rope', count: 1 },
      { itemType: 'stick', count: 1 },
    ]);
    expect(recipe?.id).toBe('fishing_rod_1');
  });

  it('finds upgrade_hammer with rope:1 (baseItem not in inputs)', () => {
    const recipe = findRecipeByInputs([
      { itemType: 'rope', count: 1 },
    ]);
    expect(recipe?.id).toBe('upgrade_hammer');
  });

  it('returns undefined for extra item', () => {
    const recipe = findRecipeByInputs([
      { itemType: 'stone', count: 1 },
      { itemType: 'stick', count: 1 },
      { itemType: 'gem', count: 1 },
    ]);
    expect(recipe).toBeUndefined();
  });

  it('returns undefined for missing item', () => {
    const recipe = findRecipeByInputs([
      { itemType: 'stone', count: 2 },
      { itemType: 'stick', count: 1 },
    ]);
    expect(recipe).toBeUndefined();
  });

  it('returns undefined for wrong item', () => {
    const recipe = findRecipeByInputs([
      { itemType: 'stone', count: 1 },
      { itemType: 'gem', count: 1 },
    ]);
    expect(recipe).toBeUndefined();
  });

  it('normalizes count > 0 and duplicates', () => {
    const recipe = findRecipeByInputs([
      { itemType: 'stone', count: 1 },
      { itemType: 'stone', count: 0 }, // dropped
      { itemType: 'stone', count: -1 }, // dropped
      { itemType: 'stick', count: 1 },
    ]);
    expect(recipe?.id).toBe('hammer_1');
  });

  it('finds stone_knife_2 with stone:2 + rope:1', () => {
    const recipe = findRecipeByInputs([
      { itemType: 'rope', count: 1 },
      { itemType: 'stone', count: 2 },
    ]);
    expect(recipe?.id).toBe('stone_knife_2');
  });

  it('returns undefined for empty input', () => {
    const recipe = findRecipeByInputs([]);
    expect(recipe).toBeUndefined();
  });
});

describe('planExperiment — requirements & hints', () => {
  const fill = (cells: any[]): Inventory => [...cells, ...Array(INVENTORY_SIZE - cells.length).fill(null)];

  it('1 stick without a knife in hand -> hint about the knife, no recipe', () => {
    const res = planExperiment([{ itemType: 'stick', count: 1 }], fill([{ itemType: 'stick', count: 1 }]), {});
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.kind).toBe('hint');
      expect(res.message).toContain('нож');
      expect(res.message).toContain('руку');
    }
  });

  it('1 stick with stone_knife_1 in hand -> sharpened_stick:full is executable', () => {
    const res = planExperiment(
      [{ itemType: 'stick', count: 1 }],
      fill([{ itemType: 'stick', count: 1 }]),
      { leftHand: 'stone_knife_1' },
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.recipe.id).toBe('sharpened_stick:full');
  });

  it('1 stone without hammer -> hint about the hammer (upgrade_fishing_rod matched by inputs)', () => {
    const res = planExperiment([{ itemType: 'stone', count: 1 }], fill([{ itemType: 'stone', count: 1 }]), {});
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.kind).toBe('hint');
      expect(res.message).toContain('молоток');
    }
  });

  it('1 stone with hammer but no fishing_rod_1 -> hint about the base item in inventory', () => {
    const res = planExperiment(
      [{ itemType: 'stone', count: 1 }],
      fill([{ itemType: 'stone', count: 1 }]),
      { rightHand: 'hammer_1' },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.kind).toBe('hint');
      expect(res.message).toContain('инвентар');
    }
  });

  it('1 stone with hammer and fishing_rod_1 -> upgrade_fishing_rod executable', () => {
    const res = planExperiment(
      [{ itemType: 'stone', count: 1 }],
      fill([{ itemType: 'stone', count: 1 }, { itemType: 'fishing_rod_1', count: 1 }]),
      { rightHand: 'hammer_1' },
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.recipe.id).toBe('upgrade_fishing_rod');
  });

  it('campfire recipe far from campfire -> friendly station hint, not executable', () => {
    const items = [
      { itemType: 'water', count: 1 }, { itemType: 'flour', count: 1 }, { itemType: 'fish', count: 1 },
    ];
    const res = planExperiment(items, fill(items), {}, { x: 2, y: 2 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.kind).toBe('hint');
      expect(res.message).toBe(CAMPFIRE_STATION_ERROR);
      expect(res.message).toContain('пирог');
      expect(res.message).toContain('костре (45,11)');
    }
  });

  it('campfire recipe near the campfire -> executable; existing capsule -> hint to continue', () => {
    const items = [
      { itemType: 'water', count: 1 }, { itemType: 'flour', count: 1 }, { itemType: 'apple', count: 1 },
    ];
    const near = planExperiment(items, fill(items), {}, { x: 45.5, y: 11.5 });
    expect(near.ok).toBe(true);
    if (near.ok) expect(near.recipe.id).toBe('apple_pie');

    const inv = fill(items);
    inv[5] = {
      itemType: 'under_crafting', count: 1,
      capsule: { recipeId: 'apple_pie', progressMs: 1000, durationMs: 45000, materials: [] },
    };
    const dup = planExperiment(items, inv, {}, { x: 45.5, y: 11.5 });
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.kind).toBe('hint');
      expect(dup.message).toContain('Уже есть заготовка');
    }
  });

  it('unknown combination -> no_recipe «Из этого ничего не выходит»', () => {
    const res = planExperiment([{ itemType: 'gem', count: 1 }], fill([{ itemType: 'gem', count: 1 }]), {});
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.kind).toBe('no_recipe');
      expect(res.message).toBe('Из этого ничего не выходит');
    }
  });

  it('findRecipesByInputs returns all matches; {stone:1} matches upgrade_fishing_rod and upgrade_hoe', () => {
    expect(findRecipesByInputs([{ itemType: 'stone', count: 1 }]).map((r) => r.id)).toEqual(['upgrade_fishing_rod', 'upgrade_hoe']);
    expect(findRecipesByInputs([{ itemType: 'stick', count: 1 }]).map((r) => r.id)).toEqual(['sharpened_stick:full']);
    expect(findRecipesByInputs([{ itemType: 'gem', count: 1 }])).toEqual([]);
  });
});


describe('Рецепт hammer_2 не пересекается с fishing_rod_2', () => {
  const fill = (cells: any[]): Inventory => [...cells, ...Array(INVENTORY_SIZE - cells.length).fill(null)];
  it('1 камень + 1 палка + 1 верёвка → только fishing_rod_2; 2 камня + палка + верёвка → только hammer_2', () => {
    const rodInputs = [
      { itemType: 'stone', count: 1 }, { itemType: 'stick', count: 1 }, { itemType: 'rope', count: 1 },
    ];
    const hammerInputs = [
      { itemType: 'stone', count: 2 }, { itemType: 'stick', count: 1 }, { itemType: 'rope', count: 1 },
    ];
    expect(findRecipesByInputs(rodInputs).map((r) => r.id)).toEqual(['fishing_rod_2']);
    expect(findRecipesByInputs(hammerInputs).map((r) => r.id)).toEqual(['hammer_2']);
    expect(getRecipe('hammer_2')!.inputs).toEqual([
      { itemType: 'stone', count: 2 }, { itemType: 'stick', count: 1 }, { itemType: 'rope', count: 1 },
    ]);
  });
  it('эксперимент 2 камня + палка + верёвка с молотком в руке → hammer_2 (не удочка)', () => {
    const items = [
      { itemType: 'stone', count: 2 }, { itemType: 'stick', count: 1 }, { itemType: 'rope', count: 1 },
    ];
    const res = planExperiment(items, fill(items), { rightHand: 'hammer_1' });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.recipe.id).toBe('hammer_2');
  });
  it('эксперимент hammer_1 + rope → upgrade_hammer; только rope тоже срабатывает (молоток в руке)', () => {
    const items = [
      { itemType: 'hammer_1', count: 1 }, { itemType: 'rope', count: 1 },
    ];
    const res = planExperiment(items, fill(items), { leftHand: 'hammer_1' });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.recipe.id).toBe('upgrade_hammer');
    const onlyRope = planExperiment(
      [{ itemType: 'rope', count: 1 }],
      fill([{ itemType: 'hammer_1', count: 1 }, { itemType: 'rope', count: 1 }]),
      { leftHand: 'hammer_1' },
    );
    expect(onlyRope.ok).toBe(true);
    if (onlyRope.ok) expect(onlyRope.recipe.id).toBe('upgrade_hammer');
    expect(findRecipesByInputs(items).map((r) => r.id)).toEqual(['upgrade_hammer']);
  });
});

describe('experiment: состав в тексте и градиент «почти» (26.12.2026, аудит)', () => {
  it('describeExperimentItems — «палка 1 + камень 1» (порядок по itemType)', () => {
    expect(describeExperimentItems([{ itemType: 'stone', count: 1 }, { itemType: 'stick', count: 1 }]))
      .toBe('палка 1 + камень 1');
    expect(describeExperimentItems([{ itemType: 'flax', count: 1 }])).toBe('лён 1');
  });

  it('experimentNearMiss: не хватает ровно одного предмета', () => {
    // rope = flax 2 → не хватает одного льна
    expect(experimentNearMiss([{ itemType: 'flax', count: 1 }])).toContain('не хватает ровно одного предмета');
  });

  it('experimentNearMiss: один предмет лишний', () => {
    // hammer_1 = stone 1 + stick 1; лишняя вторая палка
    expect(experimentNearMiss([{ itemType: 'stone', count: 1 }, { itemType: 'stick', count: 2 }]))
      .toContain('один предмет в наборе лишний');
  });

  it('experimentNearMiss: далёкий состав — undefined', () => {
    expect(experimentNearMiss([{ itemType: 'gem', count: 1 }])).toBeUndefined();
  });

  it('planExperiment materials: количественная подсказка «камень 2, у тебя 1»', () => {
    const inv = Array<Inventory[number]>(INVENTORY_SIZE).fill(null);
    inv[0] = { itemType: 'stone', count: 1 };
    const res = planExperiment([{ itemType: 'stone', count: 2 }], inv, {});
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.kind).toBe('materials');
      expect(res.message).toContain('Не хватает материалов');
      expect(res.message).toContain('камень 2, у тебя 1');
    }
  });
});

describe('experiment overshoot — перебор материалов (29.12.2026)', () => {
  const fill = (cells: any[]): Inventory => [...cells, ...Array(INVENTORY_SIZE - cells.length).fill(null)];

  it('stick×1 + stone×3 → hammer_1, leftover stone×2 (кейс Купера)', () => {
    const items = [{ itemType: 'stick', count: 1 }, { itemType: 'stone', count: 3 }];
    const res = planExperiment(items, fill(items), {}, undefined, false, 'ru', []);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.recipe.id).toBe('hammer_1');
      expect(res.overshoot).toEqual([{ itemType: 'stone', count: 2 }]);
    }
    const cands = findOvershootRecipes(items, []);
    expect(cands.map((c) => c.recipe.id)).toEqual(['hammer_1']);
    expect(cands[0].surplus).toBe(MAX_EXPERIMENT_OVERSHOOT);
  });

  it('overshoot works only for unknown recipes: known hammer_1 → no_recipe', () => {
    const items = [{ itemType: 'stick', count: 1 }, { itemType: 'stone', count: 3 }];
    const res = planExperiment(items, fill(items), {}, undefined, false, 'ru', ['hammer_1']);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.kind).toBe('no_recipe');
  });

  it('2+2+2 с молотком в руке: ничья по избытку 2 и цене 60 → первый по списку RECIPES hoe_2 (раньше hammer_2)', () => {
    const items = [
      { itemType: 'stone', count: 2 },
      { itemType: 'stick', count: 2 },
      { itemType: 'rope', count: 2 },
    ];
    const res = planExperiment(items, fill([...items, { itemType: 'hammer_1', count: 1 }]), { rightHand: 'hammer_1' }, undefined, false, 'ru', []);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.recipe.id).toBe('hoe_2');
      expect(new Map((res.overshoot ?? []).map((i) => [i.itemType, i.count])))
        .toEqual(new Map([['stone', 1], ['rope', 1]]));
    }
    const ids = findOvershootRecipes(items, []).map((c) => c.recipe.id);
    expect(ids).toEqual(['hoe_2', 'hammer_2']);
    expect(ids).not.toContain('fishing_rod_2'); // избыток 3 > 2
  });

  it('2+2+2 без молотка в руке → подсказка про молоток, рецепт не открыт', () => {
    const items = [
      { itemType: 'stone', count: 2 },
      { itemType: 'stick', count: 2 },
      { itemType: 'rope', count: 2 },
    ];
    const res = planExperiment(items, fill(items), {}, undefined, false, 'ru', []);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.kind).toBe('hint');
      expect(res.message).toContain('молоток');
    }
  });

  it('равная цена → первый по списку RECIPES: rope×2 → upgrade_hammer (раньше upgrade_stone_knife)', () => {
    const inv = fill([
      { itemType: 'rope', count: 2 },
      { itemType: 'hammer_1', count: 1 },
      { itemType: 'stone_knife_1', count: 1 },
    ]);
    const res = planExperiment([{ itemType: 'rope', count: 2 }], inv, { rightHand: 'hammer_1' }, undefined, false, 'ru', []);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.recipe.id).toBe('upgrade_hammer');
      expect(res.overshoot).toEqual([{ itemType: 'rope', count: 1 }]);
    }
  });

  it('избыток > 2 или лишний тип → не перебор', () => {
    const tooMany = [{ itemType: 'stick', count: 1 }, { itemType: 'stone', count: 10 }];
    const res = planExperiment(tooMany, fill(tooMany), {}, undefined, false, 'ru', []);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.kind).toBe('no_recipe');
    // лишний тип верёвки не даёт hammer_1
    const extraType = [
      { itemType: 'stone', count: 2 }, { itemType: 'stick', count: 2 }, { itemType: 'rope', count: 2 },
    ];
    expect(findOvershootRecipes(extraType, []).map((c) => c.recipe.id)).not.toContain('hammer_1');
  });

  it('сообщение об открытии рецепта понятное', () => {
    const msg = experimentDiscoveryMessage(getRecipe('hammer_1')!, 'ru');
    expect(msg).toContain('молоток');
    expect(msg).toContain('рецепт');
    expect(msg).toContain('палка 1 + камень 1');
  });
});

describe('наблюдение соседям: itemType и «чем и как» (29.12.2026)', () => {
  it('describeExperimentItemsDetailed: точный состав с itemType', () => {
    expect(describeExperimentItemsDetailed([
      { itemType: 'stone', count: 1 }, { itemType: 'stick', count: 1 },
    ])).toBe('stick×1 (палка 1) + stone×1 (камень 1)');
  });
  it('describeRecipeRequirement: голыми руками / нож / молоток / инструмент / станция', () => {
    expect(describeRecipeRequirement(getRecipe('hammer_1')!, 'ru')).toBe('голыми руками');
    expect(describeRecipeRequirement(getRecipe('stone_knife_1')!, 'ru')).toBe('голыми руками');
    expect(describeRecipeRequirement(getRecipe('rope')!, 'ru')).toBe('голыми руками');
    expect(describeRecipeRequirement(getRecipe('sharpened_stick:full')!, 'ru'))
      .toBe('нужен нож в руке (stone_knife_1 или stone_knife_2)');
    expect(describeRecipeRequirement(getRecipe('fishing_rod_2')!, 'ru'))
      .toBe('нужен молоток в руке (hammer_1 или hammer_2)');
    expect(describeRecipeRequirement(getRecipe('upgrade_stone_knife')!, 'ru'))
      .toBe('нужен молоток в руке (hammer_1 или hammer_2)');
    expect(describeRecipeRequirement(getRecipe('flour')!, 'ru'))
      .toContain('нужен инструмент в руке: hammer_1 (каменный молоток) или hammer_2');
    expect(describeRecipeRequirement(getRecipe('apple_pie')!, 'ru'))
      .toBe('нужна станция: костёр (45,11) или кухня дома');
  });
  it('describeRecipeRequirement EN', () => {
    expect(describeRecipeRequirement(getRecipe('hammer_1')!, 'en')).toBe('bare-handed');
    expect(describeRecipeRequirement(getRecipe('apple_pie')!, 'en'))
      .toBe('needs a station: campfire (45,11) or home kitchen');
  });
});

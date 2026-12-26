import { v } from 'convex/values';
import { removeItemsFromInventory, placeCapsule, totalItemCount, CAPSULE_ITEM_TYPE } from './inventory';
import type { CapsuleData, Equipment, Inventory } from './inventory';
import { getItemType } from './itemTypes';
import { CAMPFIRE } from '../constants';
import { HOUSE_COOK_DURATION_MULT } from './house';
import { distance } from '../util/geometry';

export interface CraftInput { itemType: string; count: number }

export interface CraftRecipe {
  id: string; output: string; method: 'full' | 'upgrade';
  inputs: CraftInput[]; baseItem?: string; needsHammer: boolean; needsKnife?: boolean;
  station?: 'workshop' | 'campfire'; needsHandTool?: string[]; timeSec?: number;
}

export interface PendingCraft { recipeId: string; cellIndex: number; startedAt: number }

export const BASE_TIME_SEC = 10;

/** Normalize items: drop count ≤ 0, sort by itemType, deduplicate sums. */
function normalizeItems(raw: { itemType: string; count: number }[]): Array<{ itemType: string; count: number }> {
  const map = new Map<string, number>();
  for (const it of raw) {
    if (typeof it.count === 'number' && it.count > 0) {
      map.set(it.itemType, (map.get(it.itemType) ?? 0) + it.count);
    }
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([itemType, count]) => ({ itemType, count }));
}

/** Match *items* against RECIPES as multisets; return ALL matching recipes in RECIPES order.
 * Для upgrade-рецептов эксперимент принимает и «только материал» (baseItem подхватывается из
 * инвентаря), и «инструмент + материал» (например, hammer_1 + rope). */
export function findRecipesByInputs(items: { itemType: string; count: number }[]): CraftRecipe[] {
  const normKey = (raw: { itemType: string; count: number }[]) =>
    normalizeItems(raw).map((i) => `${i.itemType}:${i.count}`).join(',');
  const key = normKey(items);
  return RECIPES.filter((recipe) => {
    if (normKey(recipe.inputs) === key) return true;
    if (recipe.method === 'upgrade' && recipe.baseItem) {
      return normKey([...recipe.inputs, { itemType: recipe.baseItem, count: 1 }]) === key;
    }
    return false;
  });
}

/** Match *items* against RECIPES as multisets; return first match or undefined. */
export function findRecipeByInputs(items: { itemType: string; count: number }[]): CraftRecipe | undefined {
  return findRecipesByInputs(items)[0];
}

/** Human-readable list of hand tools accepted by a recipe. */
export function handToolRequirement(recipe: CraftRecipe): string {
  return (recipe.needsHandTool ?? []).map((id) => getItemType(id)?.name ?? id).join(' или ');
}

export function handToolMissingError(recipe: CraftRecipe): string {
  return `Нужен инструмент в руке (${handToolRequirement(recipe)})`;
}

export const CAMPFIRE_STATION_ERROR = 'Кажется, из этого может получиться пирог, но делать это нужно на костре (45,11)';

/** Station requirement shared by craft, experiment and prechecks.
 * `homeCook` — игрок стоит в зоне своего дома с признаком kitchen: рецепт костра доступен там. */
export function stationBlockingError(
  recipe: CraftRecipe,
  position?: { x: number; y: number },
  homeCook = false,
): string | null {
  if (recipe.station !== 'campfire' || !position) return null;
  const d = distance(position, { x: CAMPFIRE.x + 0.5, y: CAMPFIRE.y + 0.5 });
  if (d <= CAMPFIRE.cookRadius) return null;
  return homeCook ? null : CAMPFIRE_STATION_ERROR;
}

/**
 * Hint for an experiment whose input set matched a recipe but whose requirements are not met:
 * the tool must be in the character's hand (equipped), campfire recipes require standing at
 * the campfire, the upgrade base item must be in the inventory. Returns null when executable.
 * Materials are NOT consumed for a blocked attempt.
 */
export function experimentBlockingHint(
  recipe: CraftRecipe, inv: Inventory, equipment: Equipment, position?: { x: number; y: number },
  homeCook = false,
): string | null {
  const stationErr = stationBlockingError(recipe, position, homeCook);
  if (stationErr) return stationErr;
  if (recipe.needsKnife && !knifeInHand(equipment)) {
    return 'Возьмите в руку нож и попробуйте снова';
  }
  if (recipe.needsHammer && hammerGradeInHand(equipment) == null) {
    return 'Возьмите в руку молоток и попробуйте снова';
  }
  if (recipe.needsHandTool && !handToolOk(recipe, equipment)) {
    return `Возьмите в руку инструмент (${handToolRequirement(recipe)}) и попробуйте снова`;
  }
  if (recipe.method === 'upgrade' && recipe.baseItem != null && totalItemCount(inv, recipe.baseItem) < 1) {
    const nm = getItemType(recipe.baseItem)?.name ?? recipe.baseItem;
    return `Нужно для улучшения: ${nm} (в инвентаре)`;
  }
  return null;
}

export type ExperimentPlan =
  | { ok: true; recipe: CraftRecipe }
  | { ok: false; kind: 'no_recipe' | 'hint' | 'materials'; message: string };

/** Имя предмета в строчном виде для текстов («камень», «палка»). */
function itemDisplayName(itemType: string): string {
  const nm = getItemType(itemType)?.name ?? itemType;
  return nm.charAt(0).toLowerCase() + nm.slice(1);
}

/** «камень 1 + палка 1» — состав попытки для текста ошибки/памяти (26.12.2026, аудит). */
export function describeExperimentItems(items: { itemType: string; count: number }[]): string {
  return normalizeItems(items)
    .map((i) => `${itemDisplayName(i.itemType)} ${i.count}`)
    .join(' + ');
}

/**
 * Структурный «почти»-хинт для несовпавшего состава (26.12.2026, аудит): говорит только
 * «не хватает ровно одного предмета» / «один предмет лишний», не называя рецепт и ингредиент —
 * это информация, а не решение (различия моделей сохраняются).
 */
export function experimentNearMiss(items: { itemType: string; count: number }[]): string | undefined {
  const offered = new Map(normalizeItems(items).map((i) => [i.itemType, i.count] as const));
  for (const recipe of RECIPES) {
    const full =
      recipe.method === 'upgrade' && recipe.baseItem
        ? [...recipe.inputs, { itemType: recipe.baseItem, count: 1 }]
        : recipe.inputs;
    const need = new Map(normalizeItems(full).map((i) => [i.itemType, i.count] as const));
    const types = new Set<string>([...offered.keys(), ...need.keys()]);
    let missing = 0;
    let extra = 0;
    for (const t of types) {
      const have = offered.get(t) ?? 0;
      const want = need.get(t) ?? 0;
      if (have < want) missing += want - have;
      else extra += have - want;
    }
    if (missing + extra === 1) {
      return missing === 1
        ? 'Почти: не хватает ровно одного предмета.'
        : 'Почти: один предмет в наборе лишний.';
    }
  }
  return undefined;
}

/**
 * Resolve what an experiment attempt means for this player:
 *  - pick a matching recipe whose requirements (hand tool / base item) are satisfied;
 *  - if every matching recipe is blocked by a requirement, return a hint (materials untouched);
 *  - "no_recipe" only when the input multiset matches nothing in RECIPES.
 */
export function planExperiment(
  items: { itemType: string; count: number }[], inv: Inventory, equipment: Equipment,
  position?: { x: number; y: number }, homeCook = false,
): ExperimentPlan {
  const matches = findRecipesByInputs(items);
  if (matches.length === 0) {
    return { ok: false, kind: 'no_recipe', message: 'Из этого ничего не выходит' };
  }
  let firstHint: string | null = null;
  for (const recipe of matches) {
    const hint = experimentBlockingHint(recipe, inv, equipment, position, homeCook);
    if (hint != null) {
      if (firstHint == null) firstHint = hint;
      continue;
    }
    if (findCapsuleCellByOutput(inv, recipe.output) >= 0) {
      return { ok: false, kind: 'hint', message: 'Уже есть заготовка этого предмета — продолжи крафт' };
    }
    for (const input of recipe.inputs) {
      const have = totalItemCount(inv, input.itemType);
      if (have < input.count) {
        return {
          ok: false,
          kind: 'materials',
          message: `Не хватает материалов: ${itemDisplayName(input.itemType)} ${input.count}, у тебя ${have}`,
        };
      }
    }
    return { ok: true, recipe };
  }
  return { ok: false, kind: 'hint', message: firstHint ?? 'Возьмите в руку нож или молоток и попробуйте снова' };
}

export const RECIPES: CraftRecipe[] = [
  // Full crafts (g1 — no tool needed)
  { id: 'fishing_rod_1', output: 'fishing_rod_1', method: 'full', inputs: [
    { itemType: 'stick', count: 1 }, { itemType: 'rope', count: 1 },
  ], needsHammer: false },
  { id: 'hoe_1', output: 'hoe_1', method: 'full', inputs: [
    { itemType: 'stick', count: 2 }, { itemType: 'rope', count: 1 },
  ], needsHammer: false },
  { id: 'hammer_1', output: 'hammer_1', method: 'full', inputs: [
    { itemType: 'stone', count: 1 }, { itemType: 'stick', count: 1 },
  ], needsHammer: false },
  { id: 'stone_knife_1', output: 'stone_knife_1', method: 'full', inputs: [
    { itemType: 'stone', count: 2 },
  ], needsHammer: false },
  // Full crafts with hammer (g2 — craft anywhere)
  { id: 'fishing_rod_2', output: 'fishing_rod_2', method: 'full', inputs: [
    { itemType: 'stick', count: 1 }, { itemType: 'rope', count: 1 }, { itemType: 'stone', count: 1 },
  ], needsHammer: true },
  { id: 'hoe_2', output: 'hoe_2', method: 'full', inputs: [
    { itemType: 'stick', count: 2 }, { itemType: 'rope', count: 1 }, { itemType: 'stone', count: 1 },
  ], needsHammer: true },
  { id: 'hammer_2', output: 'hammer_2', method: 'full', inputs: [
    { itemType: 'stone', count: 2 }, { itemType: 'stick', count: 1 }, { itemType: 'rope', count: 1 },
  ], needsHammer: true },
  { id: 'stone_knife_2', output: 'stone_knife_2', method: 'full', inputs: [
    { itemType: 'stone', count: 2 }, { itemType: 'rope', count: 1 },
  ], needsHammer: true },
  { id: 'sharpened_stick:full', output: 'sharpened_stick', method: 'full', inputs: [
    { itemType: 'stick', count: 1 },
  ], needsHammer: false, needsKnife: true },
  // Full craft — without station: 2 волокна льна → 1 верёвка (25.12.2026)
  { id: 'rope', output: 'rope', method: 'full', inputs: [
    { itemType: 'flax', count: 2 },
  ], needsHammer: false },
  // Full crafts — hand tool (no station: anywhere, any hand tool)
  { id: 'flour', output: 'flour', method: 'full', inputs: [
    { itemType: 'wheat_seeds', count: 3 },
  ], needsHammer: false, needsHandTool: ['hammer_1', 'hammer_2'], timeSec: 10 },
  // Full crafts — campfire pies
  { id: 'apple_pie', output: 'apple_pie', method: 'full', inputs: [
    { itemType: 'water', count: 1 }, { itemType: 'flour', count: 1 }, { itemType: 'apple', count: 1 },
  ], needsHammer: false, station: 'campfire', timeSec: 45 },
  { id: 'fish_pie', output: 'fish_pie', method: 'full', inputs: [
    { itemType: 'water', count: 1 }, { itemType: 'flour', count: 1 }, { itemType: 'fish', count: 1 },
  ], needsHammer: false, station: 'campfire', timeSec: 45 },
  // Upgrades
  { id: 'upgrade_fishing_rod', output: 'fishing_rod_2', method: 'upgrade', inputs: [
    { itemType: 'stone', count: 1 },
  ], baseItem: 'fishing_rod_1', needsHammer: true },
  { id: 'upgrade_hoe', output: 'hoe_2', method: 'upgrade', inputs: [
    { itemType: 'stone', count: 1 },
  ], baseItem: 'hoe_1', needsHammer: true },
  { id: 'upgrade_hammer', output: 'hammer_2', method: 'upgrade', inputs: [
    { itemType: 'rope', count: 1 },
  ], baseItem: 'hammer_1', needsHammer: true },
  { id: 'upgrade_stone_knife', output: 'stone_knife_2', method: 'upgrade', inputs: [
    { itemType: 'rope', count: 1 },
  ], baseItem: 'stone_knife_1', needsHammer: true },
];

export const capsuleDataValidator = v.object({
  recipeId: v.string(), progressMs: v.number(), durationMs: v.number(),
  materials: v.array(v.object({ itemType: v.string(), count: v.number() })),
});

export function getRecipe(id: string): CraftRecipe | undefined {
  return RECIPES.find((r) => r.id === id);
}

/**
 * Upgrade-first resolution: when a player starts a FULL craft for an output that also has an
 * UPGRADE recipe (e.g. `stone_knife_2` full vs `upgrade_stone_knife`), and the base item is in
 * the inventory, the upgrade recipe must be used instead — so the old item is consumed and
 * no duplicate g1 item is left behind. Falls back to the requested recipe if there is no base item.
 */
export function preferUpgradeRecipe(recipe: CraftRecipe, inv: Inventory): CraftRecipe {
  if (recipe.method !== 'full') return recipe;
  const upgrade = RECIPES.find(
    (r) =>
      r.method === 'upgrade' &&
      r.output === recipe.output &&
      r.baseItem != null &&
      totalItemCount(inv, r.baseItem) > 0,
  );
  return upgrade ?? recipe;
}

/**
 * Find a capsule cell whose recipe produces `output` (any variant: full or upgrade).
 * Lets `craft` continue an existing capsule even if the caller named the other recipe variant.
 */
export function findCapsuleCellByOutput(inv: Inventory, output: string): number {
  for (let i = 0; i < inv.length; i++) {
    const cell = inv[i];
    if (cell == null || cell.itemType !== CAPSULE_ITEM_TYPE || !cell.capsule) continue;
    const r = getRecipe(cell.capsule.recipeId);
    if (r && r.output === output) return i;
  }
  return -1;
}

export function gradeOf(itemType: string): number | undefined {
  return getItemType(itemType)?.grade;
}

export function hammerGradeInHand(equipment: Equipment): number | undefined {
  let maxGrade: number | undefined;
  const leftHand = equipment['leftHand'];
  if (leftHand?.startsWith('hammer_')) {
    const g = getItemType(leftHand)?.grade;
    if (g != null) maxGrade = g;
  }
  const rightHand = equipment['rightHand'];
  if (rightHand?.startsWith('hammer_')) {
    const g = getItemType(rightHand)?.grade;
    if (g != null) {
      maxGrade = maxGrade == null ? g : Math.max(maxGrade, g);
    }
  }
  return maxGrade;
}

export function knifeInHand(equipment: Equipment): boolean {
  return (equipment['leftHand']?.startsWith('stone_knife_') ?? false)
    || (equipment['rightHand']?.startsWith('stone_knife_') ?? false);
}

export function craftDuration(recipe: CraftRecipe, hammerGrade?: number): number {
  const upgradeFactor = recipe.method === 'upgrade' ? 0.75 : 1;
  const hammerFactor = recipe.needsHammer && hammerGrade != null
    ? 1 - 0.10 * (hammerGrade - 1)
    : 1;
  return BASE_TIME_SEC * upgradeFactor * hammerFactor;
}

// --- helpers for itemInputs ---

/** True if recipe needs no hand tool, or the player has one in either hand. */
export function handToolOk(recipe: CraftRecipe, equipment: Equipment): boolean {
  const tools = recipe.needsHandTool;
  if (!tools || tools.length === 0) return true;
  return tools.includes(equipment.leftHand ?? '') || tools.includes(equipment.rightHand ?? '');
}

/** Duration in ms for a craft, with upgrade and hammer modifiers. */
export function craftDurationMs(
  recipe: CraftRecipe,
  equipment: Equipment,
  opts?: { homeCook?: boolean },
): number {
  const base = (recipe.timeSec ?? BASE_TIME_SEC) * 1000;
  let duration = base;
  if (recipe.method === 'upgrade') {
    duration *= 0.75;
  }
  if (recipe.needsHammer) {
    const grade = hammerGradeInHand(equipment);
    if (grade != null) {
      duration *= 1 - 0.10 * (grade - 1);
    }
  }
  // Готовка в зоне своего дома (признак kitchen) быстрее костра.
  if (opts?.homeCook && recipe.station === 'campfire') {
    duration *= HOUSE_COOK_DURATION_MULT;
  }
  return duration;
}

export function newCapsule(recipe: CraftRecipe, durationSec: number): CapsuleData {
  const durationMs = Math.round(durationSec * 1000);
  const materials = recipe.inputs.map((i) => ({ ...i }));
  // An upgrade consumes the base item as well, so the capsule accounts for it too.
  if (recipe.method === 'upgrade' && recipe.baseItem) {
    materials.push({ itemType: recipe.baseItem, count: 1 });
  }
  return {
    recipeId: recipe.id,
    progressMs: 0,
    durationMs,
    materials,
  };
}

export function consumeCraftInputs(inv: Inventory, recipe: CraftRecipe): Inventory {
  let cur = inv;
  for (const input of recipe.inputs) {
    cur = removeItemsFromInventory(cur, input.itemType, input.count).inventory;
  }
  // Upgrades replace the base item (e.g. hammer_1 → hammer_2): take it out of the inventory,
  // otherwise the old item stays and the upgrade duplicates it.
  if (recipe.method === 'upgrade' && recipe.baseItem) {
    cur = removeItemsFromInventory(cur, recipe.baseItem, 1).inventory;
  }
  return cur;
}

export function canStartCraft(
  inv: Inventory, equipment: Equipment, recipe: CraftRecipe,
): { ok: true; durationSec: number } | { ok: false; error: string } {
  if (recipe.needsHammer && hammerGradeInHand(equipment) == null) {
    return { ok: false, error: 'Нужен молоток в руке' };
  }
  if (recipe.needsKnife && !knifeInHand(equipment)) {
    return { ok: false, error: 'Нужен нож в руке' };
  }
  if (recipe.needsHandTool && !handToolOk(recipe, equipment)) {
    return { ok: false, error: handToolMissingError(recipe) };
  }
  if (recipe.method === 'upgrade' && recipe.baseItem != null) {
    const baseGrade = gradeOf(recipe.baseItem);
    const hammerGrade = hammerGradeInHand(equipment);
    if (baseGrade != null && hammerGrade != null && baseGrade > hammerGrade) {
      return { ok: false, error: 'Этот молоток не потянет такой грейд' };
    }
  }
  if (recipe.method === 'upgrade' && recipe.baseItem != null) {
    if (totalItemCount(inv, recipe.baseItem) < 1) {
      const nm = getItemType(recipe.baseItem)?.name ?? recipe.baseItem;
      return { ok: false, error: `Нужен ${nm} для улучшения` };
    }
  }
  for (const input of recipe.inputs) {
    if (totalItemCount(inv, input.itemType) < input.count) {
      return { ok: false, error: 'Не хватает материалов' };
    }
  }
  const hammerGrade = hammerGradeInHand(equipment);
  const dur = craftDuration(recipe, hammerGrade);
  const after = consumeCraftInputs(inv, recipe);
  const capsule = newCapsule(recipe, dur);
  const placed = placeCapsule(after, capsule);
  if (placed.cellIndex < 0) {
    return { ok: false, error: 'Нет места в инвентаре' };
  }
  return { ok: true, durationSec: dur };
}

export function canContinueCraft(
  equipment: Equipment, recipe: CraftRecipe,
): { ok: true } | { ok: false; error: string } {
  if (recipe.needsHammer && hammerGradeInHand(equipment) == null) {
    return { ok: false, error: 'Нужен молоток в руке' };
  }
  if (recipe.needsKnife && !knifeInHand(equipment)) {
    return { ok: false, error: 'Нужен нож в руке' };
  }
  if (recipe.needsHandTool && !handToolOk(recipe, equipment)) {
    return { ok: false, error: handToolMissingError(recipe) };
  }
  return { ok: true };
}

export function bakeProgress(capsule: CapsuleData, elapsedMs: number): CapsuleData {
  return {
    ...capsule,
    progressMs: Math.min(capsule.durationMs, capsule.progressMs + Math.max(0, elapsedMs)),
  };
}

/**
 * Live progress of a capsule for UI/timers: baked progress plus time elapsed since the
 * active `pendingCraft` started (scaled by hunger slowdown, same as Player.tick).
 * When `pendingStartedAt` is undefined the craft is interrupted/paused and only baked progress counts.
 */
export function liveCraftProgressMs(
  capsule: CapsuleData,
  pendingStartedAt: number | undefined,
  now: number,
  speedMult = 1,
): number {
  const running = pendingStartedAt == null
    ? 0
    : Math.max(0, now - pendingStartedAt) * Math.max(0, speedMult);
  return Math.min(capsule.durationMs, capsule.progressMs + running);
}

export interface CraftCarrier { pendingCraft?: PendingCraft; inventory: Inventory }

export function bakeCraftProgress(carrier: CraftCarrier, now: number, speedMult = 1): void {
  if (carrier.pendingCraft == null) return;
  const pc = carrier.pendingCraft;
  const cell = carrier.inventory[pc.cellIndex];
  if (cell != null && cell.capsule != null) {
    const inv = [...carrier.inventory];
    inv[pc.cellIndex] = { ...cell, capsule: bakeProgress(cell.capsule, (now - pc.startedAt) * Math.max(0, speedMult)) };
    carrier.inventory = inv;
  }
  carrier.pendingCraft = undefined;
}

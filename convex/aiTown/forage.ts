// Foraging mechanics: plot positions, gather nodes, durations, chances, stages.
// Pure functions + constants — no Convex imports.
import { st } from '../i18n/server';

// ── Plot positions (4 garden beds inside the garden zone) ─────────────────────

export const PLOT_POSITIONS = [
  { x: 14, y: 32 },
  { x: 16, y: 32 },
  { x: 18, y: 32 },
  { x: 20, y: 32 },
];

// ── Gather nodes ──────────────────────────────────────────────────────────────

export type NodeKind = 'bush' | 'tree' | 'rock';

export const GATHER_NODES: { kind: NodeKind; x: number; y: number }[] = [
  // Палки (21.12.2026): три дерева в роще x45 (y=36/38/40); тайлы деревьев непроходимы — собирают с соседнего тайла (46,y).
  { kind: 'tree', x: 45, y: 36 },
  { kind: 'tree', x: 45, y: 38 },
  { kind: 'tree', x: 45, y: 40 },
  { kind: 'rock', x: 1, y: 39 },
  { kind: 'rock', x: 2, y: 39 },
];

// Проходимые тайлы-подходы к узлам, которые стоят на непроходимых тайлах (ключ "x,y").
export const GATHER_NODE_APPROACH: Record<string, { x: number; y: number }> = {
  '45,36': { x: 46, y: 36 },
  '45,38': { x: 46, y: 38 },
  '45,40': { x: 46, y: 40 },
};
export function nodeApproach(x: number, y: number): { x: number; y: number } {
  return GATHER_NODE_APPROACH[`${x},${y}`] ?? { x, y };
}

// ── Duration constants (milliseconds) ─────────────────────────────────────────

export const PLANT_MS = 25_000;
export const WATER_PLOT_MS = 5_000;
export const HARVEST_MS = 10_000;
export const STEAL_MS = 5_000;
/** Сбор яблока с яблони — 4 с; кража яблока с чужой личной яблони — 5 с (25.12.2026). */
export const PICK_APPLE_MS = 4_000;
export const STEAL_APPLE_MS = 5_000;
export const GROW_MS = 300_000;
export const FISH_MS = 25_000;
export const GATHER_MS = 25_000;
export const COLLECT_WATER_MS = 5_000;
// 21.12.2026 (владелец): палки и камень восстанавливаются за 10 с.
export const NODE_RESPAWN_MS = 10_000;
export const ROCK_RESPAWN_MS = 10_000;
/** КД персонажа «перевести дух» после добычи камня (25.12.2026); сам камень не исчезает. */
export const GATHER_RECOVERY_MS = 5_000;

export function nodeRespawnMs(nodeKind: NodeKind): number {
  // Камни не уходят на КД (25.12.2026): камень лежит — лупят, пока не переведёшь дух.
  // Ветки/кусты пока сохраняют прежний короткий КД (позже — как у яблони/рыбного места).
  return nodeKind === 'rock' ? 0 : NODE_RESPAWN_MS;
}

export interface RockBonusChances {
  gem: number; // chance to drop a gem on top of the stones
  extraStone: number; // chance to drop one extra (third) stone
}

// Hammer grade bonus rolls at gather completion on rock (each roll is independent):
// hammer_1 (g1): gem 5%, third stone 25%; hammer_2 (g2): gem 10%, third stone 50%;
// stick/hands: no bonus rolls at all.
export function rockBonusChances(handItemType: string | undefined): RockBonusChances {
  if (handItemType === 'hammer_1') return { gem: 0.05, extraStone: 0.25 };
  if (handItemType === 'hammer_2') return { gem: 0.1, extraStone: 0.5 };
  return { gem: 0, extraStone: 0 };
}

// ── Crop types & yield ────────────────────────────────────────────────────────

export type CropType = 'wheat' | 'flax';
export const CROP_TYPES: readonly CropType[] = ['wheat', 'flax'];

/** Урожай пшеницы при сборе: 10 семян пшеницы. */
export const HARVEST_YIELD = 10;
/** Урожай льна при сборе (25.12.2026): 3 семечки льна + 4 волокна льна. */
export const FLAX_SEEDS_YIELD = 3;
export const FLAX_YIELD = 4;

export function cropName(crop: CropType): string {
  return st(crop === 'flax' ? 'лён' : 'пшеницу');
}

export function cropHarvestYields(crop: CropType | undefined): { itemType: string; count: number }[] {
  if (crop === 'flax') {
    return [
      { itemType: 'flax_seeds', count: FLAX_SEEDS_YIELD },
      { itemType: 'flax', count: FLAX_YIELD },
    ];
  }
  return [{ itemType: 'wheat_seeds', count: HARVEST_YIELD }];
}

// ── Work kind ─────────────────────────────────────────────────────────────────

export type WorkKind =
  | 'plant'
  | 'water'
  | 'harvest'
  | 'steal'
  | 'collect_water'
  | 'gather'
  | 'fish'
  | 'pick_apple'
  | 'steal_apple';

// ── Duration lookup ───────────────────────────────────────────────────────────

const BASE_DURATIONS: Record<WorkKind, number> = {
  plant: PLANT_MS,
  water: WATER_PLOT_MS,
  harvest: HARVEST_MS,
  steal: STEAL_MS,
  collect_water: COLLECT_WATER_MS,
  gather: GATHER_MS,
  fish: FISH_MS,
  pick_apple: PICK_APPLE_MS,
  steal_apple: STEAL_APPLE_MS,
};

export function workDurationMs(
  kind: WorkKind,
  handItemType: string | undefined,
  nodeKind?: NodeKind,
): number {
  const base = BASE_DURATIONS[kind];

  if (kind === 'water' || kind === 'harvest' || kind === 'steal' || kind === 'collect_water' || kind === 'pick_apple' || kind === 'steal_apple') {
    return base;
  }

  let mult = 1.0;

  if (kind === 'plant') {
    if (handItemType === 'stick') mult = 0.95;
    else if (handItemType === 'hoe_1') mult = 0.95;
    else if (handItemType === 'hoe_2') mult = 0.90;
    else if (handItemType === 'hammer_1' || handItemType === 'hammer_2') mult = 1.30;
  } else if (kind === 'gather' && nodeKind !== 'rock') {
    // bush or tree
    if (handItemType === 'stick') mult = 0.85;
    else if (handItemType === 'stone_knife_1' || handItemType === 'stone_knife_2') mult = 0.85;
    else if (handItemType === 'hammer_1' || handItemType === 'hammer_2') mult = 1.10;
  } else if (kind === 'fish') {
    if (handItemType === 'fishing_rod_1' || handItemType === 'fishing_rod_2') mult = 0.90;
  }
  // gather on rock: everything × 1.0 → mult stays 1.0

  return Math.round(base * mult);
}

// ── Fish chance ───────────────────────────────────────────────────────────────

export function fishChance(handItemType: string | undefined): number {
  if (handItemType === 'stick') return 0.35;
  if (handItemType === 'sharpened_stick') return 0.50;
  if (handItemType === 'fishing_rod_1') return 0.75;
  if (handItemType === 'fishing_rod_2') return 0.85;
  if (handItemType === 'hammer_1' || handItemType === 'hammer_2') return 0.20;
  // undefined (empty hands) and everything else
  return 0.25;
}

// ── Gather permissions & yield ────────────────────────────────────────────────

export function canGather(
  nodeKind: NodeKind,
  handItemType: string | undefined,
): boolean {
  if (nodeKind === 'rock') {
    return (
      handItemType === 'hammer_1' ||
      handItemType === 'hammer_2' ||
      handItemType === 'stick'
    );
  }
  // bush / tree → always possible
  return true;
}

/** Выбрать лучший инструмент для задачи из обеих рук (right/left), а не только правой. */
export function bestHandTool(
  equipment: { leftHand?: string | null; rightHand?: string | null } | undefined,
  preferred: readonly string[],
): string | undefined {
  const hands = [equipment?.rightHand, equipment?.leftHand].filter(
    (t): t is string => typeof t === 'string' && t.length > 0,
  );
  for (const id of preferred) {
    if (hands.includes(id)) return id;
  }
  return equipment?.rightHand ?? equipment?.leftHand ?? undefined;
}

/** Инструмент для добычи узла из любой руки: для камня — молоток, затем палка. */
export function bestGatherTool(
  equipment: { leftHand?: string | null; rightHand?: string | null } | undefined,
  nodeKind: NodeKind,
): string | undefined {
  return bestHandTool(
    equipment,
    nodeKind === 'rock'
      ? ['hammer_2', 'hammer_1', 'stick']
      : ['stone_knife_2', 'stick', 'stone_knife_1'],
  );
}

const TOOL_HINT_INSTRUMENTAL: Record<string, string> = {
  hammer_1: 'молотком',
  hammer_2: 'молотком',
  fishing_rod_1: 'удочкой',
  fishing_rod_2: 'удочкой',
  hoe_1: 'мотыгой',
  hoe_2: 'мотыгой',
  stone_knife_1: 'ножом',
  stone_knife_2: 'ножом',
  stick: 'палкой',
  sharpened_stick: 'заострённой палкой',
};

function toolFamily(id: string | undefined): string | undefined {
  if (!id) return undefined;
  if (id.startsWith('hammer_')) return 'hammer';
  if (id.startsWith('fishing_rod_')) return 'fishing_rod';
  if (id.startsWith('hoe_')) return 'hoe';
  if (id.startsWith('stone_knife_')) return 'knife';
  if (id === 'stick') return 'stick';
  if (id === 'sharpened_stick') return 'sharpened_stick';
  return 'other';
}

/** Насколько инструмент хорош для работы (больше — лучше); используется только для подсказки. */
function toolScore(kind: 'plant' | 'gather' | 'fish', tool: string | undefined, nodeKind?: NodeKind): number {
  if (kind === 'plant') {
    if (tool === 'hoe_2') return 3;
    if (tool === 'hoe_1' || tool === 'stick') return 2;
    if (tool?.startsWith('hammer_')) return 0;
    return 1;
  }
  if (kind === 'fish') {
    if (tool === 'fishing_rod_2') return 5;
    if (tool === 'fishing_rod_1') return 4;
    if (tool === 'sharpened_stick') return 3;
    if (tool === 'stick') return 2;
    if (tool?.startsWith('hammer_')) return 0;
    return 1;
  }
  // gather
  if (nodeKind === 'rock') {
    if (tool === 'hammer_2') return 3;
    if (tool === 'hammer_1') return 2;
    if (tool === 'stick') return 1;
    return 0;
  }
  // bush / tree: нож 2 даёт 3 палки за раз — он лучше палки и ножа 1
  if (tool === 'stone_knife_2') return 3;
  if (tool === 'stick' || tool === 'stone_knife_1') return 2;
  if (tool?.startsWith('hammer_')) return 0;
  return 1;
}

/**
 * Подсказка после завершения работы: если в кармане/руках есть инструмент лучше того,
 * которым работали, — сказать об этом словами (без цифр грейдов).
 */
export function betterToolHint(
  kind: 'plant' | 'gather' | 'fish',
  usedTool: string | undefined,
  available: readonly (string | null | undefined)[],
  nodeKind?: NodeKind,
): string | undefined {
  const prefs =
    kind === 'plant'
      ? ['hoe_2', 'hoe_1', 'stick']
      : kind === 'fish'
        ? ['fishing_rod_2', 'fishing_rod_1', 'sharpened_stick', 'stick']
        : nodeKind === 'rock'
          ? ['hammer_2', 'hammer_1', 'stick']
          : ['stone_knife_2', 'stick', 'stone_knife_1'];
  const has = new Set(available.filter((t): t is string => typeof t === 'string' && t.length > 0));
  const choice = prefs.find((id) => has.has(id));
  if (!choice) return undefined;
  if (toolScore(kind, choice, nodeKind) <= toolScore(kind, usedTool, nodeKind)) return undefined;
  const label = st(TOOL_HINT_INSTRUMENTAL[choice] ?? 'инструментом');
  const sameFamily =
    usedTool !== undefined &&
    toolFamily(usedTool) === toolFamily(choice) &&
    toolFamily(choice) !== 'stick' &&
    toolFamily(choice) !== 'sharpened_stick';
  return sameFamily
    ? st('💡 Неплохо, но кажется, у Вас в рюкзаке есть инструмент получше.')
    : st('💡 Кажется, с {label} в руках получилось бы лучше.', { label });
}

export function gatherYield(
  nodeKind: NodeKind,
  handItemType: string | undefined,
): number {
  if (nodeKind === 'bush' || nodeKind === 'tree') {
    // Каменный нож 2 (24.12.2026, слово владельца): в руке срезает на 3 палки за раз.
    if (handItemType === 'stone_knife_2') return 3;
    return 2;
  }
  // rock
  if (handItemType === 'hammer_1' || handItemType === 'hammer_2') return 2;
  if (handItemType === 'stick') return 1;
  return 0;
}

// ── Plot stage ────────────────────────────────────────────────────────────────

export interface PlotState {
  plantedAt?: number;
  readyAt?: number;
}

export function plotStage(plot: PlotState, now: number): 'empty' | 'planted' | 'growing' | 'ripe' {
  if (plot.readyAt !== undefined && now >= plot.readyAt) return 'ripe';
  if (plot.readyAt !== undefined) return 'growing';
  if (plot.plantedAt !== undefined) return 'planted';
  return 'empty';
}

// ── Fish messages ─────────────────────────────────────────────────────────────

export const FISH_MESSAGES = {
  hands: {
    first: 'Свежая рыба у Вас в руках, вы счастливы как Горлум',
    ok: ['Рыба бьётся в ладонях — поймал голыми руками!', 'Свежая рыба в руках — Горлум бы одобрил!'],
    fail: 'Рыба выскользнула из рук — только брызги',
  },
  pole: {
    ok: ['Точный удар — рыба на палке!', 'Свежая рыба у вас!'],
    fail: 'Мимо — рыба ушла в сторону',
  },
  rod: {
    ok: ['Поплавок нырнул — рыба на крючке!', 'Свежая рыба у вас!'],
    fail: 'Клевала! Но вы рано подсекли — в следующий раз точно получится',
  },
};

export type FishMessageGroup = 'hands' | 'pole' | 'rod';

export function pickFishMessage(
  group: FishMessageGroup,
  success: boolean,
  firstHandsCatch?: boolean,
): string {
  if (success && group === 'hands' && firstHandsCatch) {
    return st(FISH_MESSAGES.hands.first);
  }
  const msgs = success ? FISH_MESSAGES[group].ok : FISH_MESSAGES[group].fail;
  if (typeof msgs === 'string') return st(msgs);
  return st(msgs[Math.floor(Math.random() * msgs.length)]);
}

// ── Node readiness ────────────────────────────────────────────────────────────

export function nodeReady(
  node: { depletedUntil?: number },
  now: number,
): boolean {
  return !node.depletedUntil || now >= node.depletedUntil;
}

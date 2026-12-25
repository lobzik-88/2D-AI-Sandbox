// Яблони (25.12.2026, владелец):
// - одна публичная яблоня в мире (x20, y28–30; интерактивный тайл (20,29), подход (20,30));
// - у каждого завершённого дома с признаком garden — своя яблоня на участке;
//   третья личная грядка упразднена (PRIVATE_GARDEN_BEDS = 2);
// - баланс (вариант A): публичная — 3 яблока, +1 каждые 60 мин; личная — 2 яблока,
//   +1 каждые 180 мин; таймер накопительный, на полном дереве стоит; кража — 5 с, 1 яблоко.
// Pure functions + constants — без Convex-импортов.

import { houseZonesFromWorld } from './house';

export const PUBLIC_APPLE_TREE_ID = 'apple_tree_public';

/** Интерактивный тайл публичной яблони (крона/коллизия — тайлы 20,28–29). */
export const PUBLIC_APPLE_TREE_POS = { x: 20, y: 29 } as const;

/** Проходимый тайл-подход к публичной яблоне (снизу; dist до (20,29) = 1.0). */
export const PUBLIC_APPLE_TREE_APPROACH = { x: 20, y: 30 } as const;

/** Проходимые соседи публичной яблони — для auto-approach NPC (ближайший свободный). */
export const PUBLIC_APPLE_TREE_APPROACHES: readonly { x: number; y: number }[] = [
  { x: 20, y: 30 },
  { x: 19, y: 29 },
  { x: 21, y: 29 },
  { x: 19, y: 28 },
  { x: 21, y: 28 },
  { x: 20, y: 27 },
];

export const PUBLIC_APPLE_TREE_MAX = 3;
export const PUBLIC_APPLE_REGEN_MS = 60 * 60 * 1000;
export const PUBLIC_APPLE_INITIAL = 3;

export const PRIVATE_APPLE_TREE_MAX = 2;
export const PRIVATE_APPLE_REGEN_MS = 180 * 60 * 1000;
export const PRIVATE_APPLE_INITIAL = 1;

/**
 * Личные яблони участков (владелец, 25.12.2026). Координаты проверены:
 * все 7 лежат в зоне своего дома, на свободных проходимых тайлах, вне footprint дома.
 * Третья грядка дома упразднена; у p1/p4/p5 дерево стоит на бывшем тайле третьей грядки.
 */
export const PRIVATE_APPLE_TREE_LAYOUT: Record<string, { x: number; y: number }> = {
  p1: { x: 44, y: 43 },
  p2: { x: 52, y: 43 },
  p3: { x: 59, y: 39 },
  p4: { x: 30, y: 4 },
  p5: { x: 19, y: 8 },
  p6: { x: 27, y: 24 },
  p7: { x: 3, y: 11 },
};

export interface AppleTreeState {
  id: string;
  x: number;
  y: number;
  apples: number;
  /** Когда вырастет следующее яблоко; undefined — дерево полно или таймер ещё не запущен. */
  nextAppleAt?: number;
  /** Владелец личной яблони (нет — публичная яблоня). */
  ownerId?: string;
  /** Участок дома (для личной яблони). */
  landId?: string;
}

interface AppleTreeWorld {
  lands?: readonly {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    ownerId?: string;
    house?: { model?: string; siteId?: string; features?: readonly string[] };
  }[];
  constructions?: readonly {
    id: string;
    kind?: string;
    ownerId?: string;
    x: number;
    y: number;
    width: number;
    height: number;
    status?: string;
  }[];
  appleTrees?: AppleTreeState[];
}

export function isPublicAppleTree(tree: Pick<AppleTreeState, 'ownerId'>): boolean {
  return !tree.ownerId;
}

export function appleTreeMax(tree: Pick<AppleTreeState, 'ownerId'>): number {
  return isPublicAppleTree(tree) ? PUBLIC_APPLE_TREE_MAX : PRIVATE_APPLE_TREE_MAX;
}

export function appleTreeRegenMs(tree: Pick<AppleTreeState, 'ownerId'>): number {
  return isPublicAppleTree(tree) ? PUBLIC_APPLE_REGEN_MS : PRIVATE_APPLE_REGEN_MS;
}

/** Тайл, куда идти персонажу: личная яблоня проходима (как грядка), публичная — подход снизу. */
export function appleTreeWalkTile(tree: Pick<AppleTreeState, 'x' | 'y' | 'ownerId'>): { x: number; y: number } {
  if (isPublicAppleTree(tree)) return { x: PUBLIC_APPLE_TREE_APPROACH.x, y: PUBLIC_APPLE_TREE_APPROACH.y };
  return { x: tree.x, y: tree.y };
}

export function createPublicAppleTree(): AppleTreeState {
  return {
    id: PUBLIC_APPLE_TREE_ID,
    x: PUBLIC_APPLE_TREE_POS.x,
    y: PUBLIC_APPLE_TREE_POS.y,
    apples: PUBLIC_APPLE_INITIAL,
  };
}

export function privateAppleTreeId(landId: string): string {
  return `apple_tree_${landId}`;
}

/**
 * Идемпотентно добавить публичную яблоню и личные яблони завершённым домам (признак garden).
 * Вызывается при загрузке мира, на тике и в admin-миграции.
 */
export function ensureAppleTrees(world: AppleTreeWorld): number {
  if (!world.appleTrees) world.appleTrees = [];
  const trees = world.appleTrees;
  let added = 0;
  if (!trees.some((t) => t.id === PUBLIC_APPLE_TREE_ID)) {
    trees.push(createPublicAppleTree());
    added += 1;
  }
  for (const zone of houseZonesFromWorld(world)) {
    if (!zone.features.includes('garden')) continue;
    const id = privateAppleTreeId(zone.landId);
    if (trees.some((t) => t.id === id)) continue;
    const slot = PRIVATE_APPLE_TREE_LAYOUT[zone.landId];
    // Fallback для неизвестного участка: бывший тайл третьей грядки (x−1, y+2).
    const land = (world.lands ?? []).find((l) => l.id === zone.landId);
    const x = slot?.x ?? (land ? land.x - 1 : zone.x);
    const y = slot?.y ?? (land ? land.y + 2 : zone.y);
    trees.push({
      id,
      x,
      y,
      apples: PRIVATE_APPLE_INITIAL,
      ownerId: zone.ownerId,
      landId: zone.landId,
    });
    added += 1;
  }
  return added;
}

/**
 * Накопительный таймер: +1 яблоко каждые regenMs, пока дерево не полное.
 * На полном дереве таймер стоит (nextAppleAt = undefined) и запускается после снятия яблока.
 */
export function advanceAppleTrees(trees: readonly AppleTreeState[] | undefined, now: number): void {
  for (const tree of trees ?? []) {
    const max = appleTreeMax(tree);
    if (tree.apples >= max) {
      tree.apples = max;
      tree.nextAppleAt = undefined;
      continue;
    }
    const interval = appleTreeRegenMs(tree);
    if (tree.nextAppleAt === undefined) {
      tree.nextAppleAt = now + interval;
      continue;
    }
    // Догоняем несколько интервалов, если тик был редким/долгим.
    let guard = 0;
    while (tree.apples < max && tree.nextAppleAt <= now && guard < 1000) {
      tree.apples += 1;
      tree.nextAppleAt += interval;
      guard += 1;
    }
    if (tree.apples >= max) {
      tree.apples = max;
      tree.nextAppleAt = undefined;
    }
  }
}

/**
 * Снять одно яблоко с дерева (сбор урожая/кража): уменьшает apples на 1 и,
 * если дерево перестало быть полным, запускает таймер следующего прироста.
 * Вызывать только когда apples > 0.
 */
export function takeAppleFromTree(tree: AppleTreeState, now: number): boolean {
  if (tree.apples <= 0) return false;
  tree.apples -= 1;
  if (tree.apples < appleTreeMax(tree) && tree.nextAppleAt === undefined) {
    tree.nextAppleAt = now + appleTreeRegenMs(tree);
  }
  return true;
}

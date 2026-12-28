import { v } from 'convex/values';
import { inputHandler } from './inputHandler';
import { parseGameId, playerId } from './ids';
import { addItemsToInventory, removeItemsFromInventory, totalItemCount } from './inventory';
import {
  advanceMill,
  breakMill,
  emptyMillState,
  loadSeeds,
  stealFlour,
  takeFlourOwn,
  type MillState,
} from './mill';
import { createNewsItem, appendNews } from './news';
import { st } from '../i18n/server';

// Мельница стоит на ветряке (2..8, 28..34), вывеска «Мельница» — на (5,35).
export const MILL_RECT = { x: 2, y: 28, width: 6, height: 6 } as const;
export const MILL_SIGN_TILE = { x: 5, y: 35 } as const;

/** Ближайшие проходимые тайлы у мельницы (юг/юго-запад/юго-восток от вывески). */
export const MILL_APPROACH_TILES: ReadonlyArray<{ x: number; y: number }> = [
  { x: 5, y: 35 },
  { x: 4, y: 35 },
  { x: 6, y: 35 },
  { x: 5, y: 36 },
  { x: 4, y: 36 },
  { x: 6, y: 36 },
  { x: 5, y: 34 },
  { x: 4, y: 34 },
  { x: 6, y: 34 },
];

/** Ближайший к игроку тайл подхода к мельнице. */
export function millApproachTile(from: { x: number; y: number }): { x: number; y: number } {
  let best = MILL_APPROACH_TILES[0];
  let bestD = Infinity;
  for (const t of MILL_APPROACH_TILES) {
    const d = (t.x - from.x) ** 2 + (t.y - from.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return { x: best.x, y: best.y };
}

/** Рядом с мельницей: ≤ 2.2 тайла до пятна ветряка или до вывески. */
export function isNearMill(pos: { x: number; y: number }): boolean {
  const cx = Math.max(MILL_RECT.x, Math.min(pos.x, MILL_RECT.x + MILL_RECT.width));
  const cy = Math.max(MILL_RECT.y, Math.min(pos.y, MILL_RECT.y + MILL_RECT.height));
  const dRect = Math.hypot(pos.x - cx, pos.y - cy);
  const dSign = Math.hypot(pos.x - (MILL_SIGN_TILE.x + 0.5), pos.y - (MILL_SIGN_TILE.y + 0.5));
  return Math.min(dRect, dSign) <= 2.2;
}

export function isMillRestored(world: any): boolean {
  if (!world) return false;
  if (world.mill?.brokenAt != null) return false;
  if (world.mill?.restoredAt != null) return true;
  return (world.constructions ?? []).some(
    (s: any) => (s.id === 'social_mill' || s.kind === 'mill') && s.status === 'completed',
  );
}

function assertIdle(player: any) {
  if (player.pendingCraft) throw new Error(st('Вы заняты крафтом'));
  if (player.pendingWork) throw new Error(st('Вы заняты'));
}

function playerName(game: any, id: string): string {
  return game.playerDescriptions?.get(id)?.name ?? id;
}

function currentMill(world: any, now: number): MillState {
  return advanceMill(world.mill ?? emptyMillState(), now);
}

function stealFrom(game: any, now: number, player: any, ownerId: string) {
  if (!ownerId || ownerId === player.id) {
    throw new Error('Нельзя украсть у самого себя');
  }
  const mill = currentMill(game.world, now);
  const res = stealFlour(mill, player.id, ownerId);
  if (!res.ok) throw new Error(res.error);
  game.world.mill = res.newState;
  (game as any).logEvent?.(now, player.id, 'flour_stolen', {
    thiefId: player.id,
    ownerId,
    amount: res.amount,
  });
  player.activity = {
    description: st('Крадёт муку у {name}', { name: playerName(game, ownerId) }),
    emoji: '🥣',
    until: now + 4000,
  };
  return { amount: res.amount };
}

export const millInputs = {
  millLoad: inputHandler({
    args: {
      playerId,
      count: v.number(),
      itemType: v.optional(v.union(v.literal('wheat_seeds'), v.literal('stone'))),
    },
    handler: (game: any, now: number, args: { playerId: string; count: number; itemType?: 'wheat_seeds' | 'stone' }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) throw new Error(st('Игрок {id} не найден', { id: args.playerId }));
      assertIdle(player);
      if (game.world.mill?.brokenAt != null) throw new Error(st('Мельница сломана — её нужно восстановить на стройке'));
      if (!isMillRestored(game.world)) throw new Error(st('Мельница ещё не восстановлена'));
      if (!isNearMill(player.position)) throw new Error(st('Слишком далеко от мельницы'));
      if (!Number.isFinite(args.count) || !Number.isInteger(args.count) || args.count <= 0) {
        throw new Error(st('Неверное количество семян'));
      }
      const available = totalItemCount(player.inventory, 'wheat_seeds');
      if (available <= 0) throw new Error(st('Нет семян пшеницы'));
      const offered = Math.min(args.count, available);
      const mill = currentMill(game.world, now);
      const res = loadSeeds(mill.cells[pId], offered, now);
      if (!res.ok) {
        throw new Error(res.error);
      }
      if (res.accepted > 0) {
        player.inventory = removeItemsFromInventory(player.inventory, 'wheat_seeds', res.accepted).inventory;
        mill.cells[pId] = res.cell;
        game.world.mill = mill;
      }
      player.activity = {
        description: st('Загружает семена на мельницу'),
        emoji: '🌾',
        until: now + 4000,
      };
      (game as any).logEvent?.(now, pId, 'mill_load', {
        accepted: res.accepted,
        returned: args.count - res.accepted,
      });
      return { accepted: res.accepted, returned: args.count - res.accepted };
    },
  }),

  millLoadStone: inputHandler({
    args: {
      playerId,
      count: v.number(),
    },
    handler: (game: any, now: number, args: { playerId: string; count: number }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) throw new Error(st('Игрок {id} не найден', { id: args.playerId }));
      assertIdle(player);
      if (game.world.mill?.brokenAt != null) throw new Error(st('Мельница сломана — её нужно восстановить на стройке'));
      if (!isMillRestored(game.world)) throw new Error(st('Мельница ещё не восстановлена'));
      if (!isNearMill(player.position)) throw new Error(st('Слишком далеко от мельницы'));
      if (!Number.isFinite(args.count) || !Number.isInteger(args.count) || args.count <= 0) {
        throw new Error(st('Неверное количество камней'));
      }
      const available = totalItemCount(player.inventory, 'stone');
      if (available <= 0) throw new Error(st('Нет камней'));
      const accepted = Math.min(args.count, available);
      player.inventory = removeItemsFromInventory(player.inventory, 'stone', accepted).inventory;
      const mill = currentMill(game.world, now);
      game.world.mill = breakMill(mill, now, pId);
      player.activity = {
        description: st('Загружает камни в мельницу'),
        emoji: '🪨',
        until: now + 4000,
      };
      const created = createNewsItem({ text: st('Кто-то'), now, id: `news:mill_broken:${now}` });
      if (created.ok) game.world.news = appendNews(game.world.news ?? [], created.item);
      (game as any).logEvent?.(now, pId, 'mill_broken', { stones: accepted });
      return { accepted, returned: args.count - accepted };
    },
  }),

  millTake: inputHandler({
    args: {
      playerId,
      targetOwnerId: v.optional(v.string()),
    },
    handler: (game: any, now: number, args: { playerId: string; targetOwnerId?: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) throw new Error(st('Игрок {id} не найден', { id: args.playerId }));
      assertIdle(player);
      if (game.world.mill?.brokenAt != null) throw new Error(st('Мельница сломана — её нужно восстановить на стройке'));
      if (!isMillRestored(game.world)) throw new Error(st('Мельница ещё не восстановлена'));
      if (!isNearMill(player.position)) throw new Error(st('Слишком далеко от мельницы'));
      if (args.targetOwnerId && args.targetOwnerId !== pId) {
        return stealFrom(game, now, player, args.targetOwnerId);
      }
      const mill = currentMill(game.world, now);
      const res = takeFlourOwn(mill, pId);
      if (!res.ok) throw new Error(res.error);
      const add = addItemsToInventory(player.inventory, 'flour', res.amount);
      if (add.added <= 0) throw new Error(st('Инвентарь полон'));
      player.inventory = add.inventory;
      if (add.added < res.amount) {
        res.newState.cells[pId].flour = res.amount - add.added;
      }
      game.world.mill = res.newState;
      player.activity = {
        description: st('Забирает муку с мельницы'),
        emoji: '🥣',
        until: now + 4000,
      };
      (game as any).logEvent?.(now, pId, 'mill_take', { amount: add.added });
      return { amount: add.added };
    },
  }),

  millSteal: inputHandler({
    args: {
      playerId,
      ownerId: v.string(),
    },
    handler: (game: any, now: number, args: { playerId: string; ownerId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) throw new Error(st('Игрок {id} не найден', { id: args.playerId }));
      assertIdle(player);
      if (game.world.mill?.brokenAt != null) throw new Error(st('Мельница сломана — её нужно восстановить на стройке'));
      if (!isMillRestored(game.world)) throw new Error(st('Мельница ещё не восстановлена'));
      if (!isNearMill(player.position)) throw new Error(st('Слишком далеко от мельницы'));
      return stealFrom(game, now, player, args.ownerId);
    },
  }),
};
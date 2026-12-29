import { safeSlice } from '../util/text';
import { currentLocale } from '../i18n';
import { st, stFor } from '../i18n/server';
import { v } from 'convex/values';
import { getItemType , itemTypeName, isEdibleItem } from './itemTypes';
import { playerId, parseGameId } from './ids';
import { exchangeItems } from './shop';
import { distance } from '../util/geometry';
import { addItemsToInventory, removeItemsFromInventory, equipFromCell, unequipSlot, INVENTORY_SIZE, totalItemCount, equipmentItemCount, removeItemFromEquipment } from './inventory';
import { CAPSULE_ITEM_TYPE, findCapsuleCell, placeCapsule, type CapsuleData } from './inventory';
import { getRecipe, canStartCraft, canContinueCraft, consumeCraftInputs, newCapsule, hammerGradeInHand, bakeCraftProgress, preferUpgradeRecipe, findCapsuleCellByOutput, findRecipeByInputs, planExperiment, describeExperimentItems, experimentNearMiss, experimentDiscoveryMessage, handToolOk, handToolMissingError, craftDurationMs, stationBlockingError } from './crafting';
import { EQUIPMENT_SLOTS } from './itemTypes';
import { enqueueTasks as appendTasks } from './playerQueue';
import type { PlayerTask } from './playerQueue';
import { TRADE_DISTANCE, TRADE_BREAK_DISTANCE, emptyOffer, setTradeOffer as setTradeOfferFn, setTradeConfirmed as setTradeConfirmedFn, isReadyToSettle, settleTrade, pruneTrades, pruneInvites, findInviteBetween } from './trading';
import { plotStage, workDurationMs, canGather, nodeReady, bestGatherTool, bestHandTool, type NodeKind } from './forage';
import { BOARD_MAX_NOTES, nearBoard, installedBoardIds, validateNoteText, addNote, removeNote, activeNotes, type BoardNote } from './board';
import { HUNGER_MAX, HUNGER_START } from '../constants';
import {
  depositConstruction,
  depositConstructionTools,
  isOnConstructionInteraction,
  type ConstructionSite,
} from './construction';
import { isHomeCookingAvailable } from './house';
import { fishingCooldownMessage } from './fishing';

const MAX_PICKUP_DISTANCE = 1.5;

function assertNotCrafting(player: any) {
  if (player.pendingCraft) {
    throw new Error(st(st('Вы заняты крафтом')));
  }
  if (player.pendingWork) {
    throw new Error(st('Вы заняты'));
  }
}

function handTool(player: any): string | undefined {
  return player.equipment?.rightHand ?? player.equipment?.leftHand;
}

function distToTile(player: any, tileX: number, tileY: number): number {
  return distance(player.position, { x: tileX + 0.5, y: tileY + 0.5 });
}

function isPlotOccupied(game: ItemInputsGame, plotId: string): boolean {
  for (const p of game.world.players.values()) {
    if (p.pendingWork?.targetId === plotId) {
      return true;
    }
  }
  return false;
}

function isAppleTreeOccupied(game: ItemInputsGame, treeId: string): boolean {
  for (const p of game.world.players.values()) {
    if (p.pendingWork?.targetId === treeId) {
      return true;
    }
  }
  return false;
}

interface ItemInputsGame {
  scheduleOperation?: (name: string, args: unknown) => void;
  world: {
    players: Map<any, any>;
    agents?: Map<any, any>;
    items: Array<{ id: string; type: string; position: { x: number; y: number }; count?: number; capsule?: any }>;
    objects?: Array<{ id: string; kind: string; position: { x: number; y: number } }>;
    shops?: Array<{ id: string; zoneId?: string; stock: Array<{ itemType: string; count: number }> }>;
    trades?: Array<{ id: string; aId: string; bId: string; aOffer: { items: Array<{ itemType: string; count: number }>; gold: number }; bOffer: { items: Array<{ itemType: string; count: number }>; gold: number }; aConfirmed: boolean; bConfirmed: boolean; created: number }>;
    plots?: Array<{ id: string; x: number; y: number; plantedAt?: number; readyAt?: number; crop?: 'wheat' | 'flax'; ownerId?: string; landId?: string }>;
    appleTrees?: Array<{ id: string; x: number; y: number; apples: number; nextAppleAt?: number; ownerId?: string; landId?: string }>;
    lands?: any[];
    nodes?: Array<{ id: string; kind: string; x: number; y: number; depletedUntil?: number }>;
    fishingSpots?: Record<string, { streak: number; lastCatchAt: number; cooldownUntil?: number }>;
    notes?: BoardNote[];
    constructions?: ConstructionSite[];
  };
  playerDescriptions?: { get(id: any): { name?: string } | undefined };
  worldMap: {
    getZoneAt(x: number, y: number): { kind: string; id?: string } | undefined;
    isWaterNear?(x: number, y: number): boolean;
    isNearZoneKind?(kind: string, x: number, y: number, margin?: number): boolean;
    nearestZoneOfKind?(kind: string, x: number, y: number, margin?: number): { kind: string; id?: string } | undefined;
  };
  allocId: (type: any) => any;
}

const playerTask = v.union(
  v.object({ kind: v.literal('walk_to'), x: v.number(), y: v.number() }),
  v.object({ kind: v.literal('pick_up'), itemId: v.string() }),
  v.object({ kind: v.literal('trade'), objectId: v.string() }),
  v.object({ kind: v.literal('plant_seed'), plotId: v.string(), seedType: v.optional(v.union(v.literal('wheat'), v.literal('flax'))) }),
  v.object({ kind: v.literal('water_plot'), plotId: v.string() }),
  v.object({ kind: v.literal('harvest_plot'), plotId: v.string() }),
  v.object({ kind: v.literal('steal_crop'), plotId: v.string() }),
  v.object({ kind: v.literal('pick_apple'), treeId: v.string() }),
  v.object({ kind: v.literal('steal_apple'), treeId: v.string() }),
  v.object({ kind: v.literal('gather_node'), nodeId: v.string() }),
  v.object({ kind: v.literal('fish') }),
  v.object({ kind: v.literal('collect_water') }),
  v.object({ kind: v.literal('post_note'), text: v.string() }),
  v.object({ kind: v.literal('remove_note'), noteId: v.string() }),
  v.object({ kind: v.literal('mill_load'), count: v.number(), itemType: v.optional(v.union(v.literal('wheat_seeds'), v.literal('stone'))) }),
  v.object({ kind: v.literal('mill_take') }),
  v.object({ kind: v.literal('mill_steal'), ownerId: v.string() }),
);

export const itemInputs = {
  pickUpItem: {
    args: {
      playerId,
      itemId: v.string(),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; itemId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const item = game.world.items.find((i) => i.id === args.itemId);
      if (!item) {
        throw new Error(`Item ${args.itemId} not found in world`);
      }
      if (distance(player.position, item.position) > MAX_PICKUP_DISTANCE) {
        throw new Error('Player too far from item');
      }
      // Coins go to gold wallet, not inventory
      if (item.type === 'coin') {
        player.gold = (player.gold ?? 0) + (item.count ?? 1);
        const idx = game.world.items.findIndex((i) => i.id === args.itemId);
        game.world.items.splice(idx, 1);
        return null;
      }
      // Capsule items — place into inventory preserving capsule data
      if (item.type === CAPSULE_ITEM_TYPE && (item as any).capsule) {
        const placed = placeCapsule(player.inventory, (item as any).capsule as CapsuleData);
        if (placed.cellIndex < 0) throw new Error(st(st('Инвентарь полон')));
        player.inventory = placed.inventory;
        const idx = game.world.items.findIndex((i) => i.id === args.itemId);
        game.world.items.splice(idx, 1);
        return null;
      }
      const count = item.count ?? 1;
      const res = addItemsToInventory(player.inventory, item.type, count);
      if (res.added === 0) {
        throw new Error(st(st('Инвентарь полон')));
      }
      player.inventory = res.inventory;
      if (res.added === count) {
        const idx = game.world.items.findIndex((i) => i.id === args.itemId);
        game.world.items.splice(idx, 1);
      } else {
        item.count = count - res.added;
      }
      return null;
    },
  },

  dropItem: {
    args: {
      playerId,
      itemType: v.string(),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; itemType: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);

      // Candidate tiles: own tile + clockwise ring starting from above
      const px = Math.floor(player.position.x);
      const py = Math.floor(player.position.y);
      const candidates = [
        { x: px, y: py },
        { x: px, y: py - 1 },
        { x: px + 1, y: py - 1 },
        { x: px + 1, y: py },
        { x: px + 1, y: py + 1 },
        { x: px, y: py + 1 },
        { x: px - 1, y: py + 1 },
        { x: px - 1, y: py },
        { x: px - 1, y: py - 1 },
      ];

      // Capsule items — drop without stacking, preserve capsule data
      if (args.itemType === CAPSULE_ITEM_TYPE) {
        const idx = findCapsuleCell(player.inventory);
        if (idx < 0) throw new Error(`Player doesn't have item: ${args.itemType}`);
        let freeTile: { x: number; y: number } | undefined;
        for (const c of candidates) {
          const existing = game.world.items.find(
            (i) => i.position.x === c.x && i.position.y === c.y,
          );
          if (existing === undefined) {
            freeTile = c;
            break;
          }
        }
        if (freeTile === undefined) {
          throw new Error(st(st(st('Нет места, чтобы выбросить предмет'))));
        }
        const cap = player.inventory[idx]!.capsule as CapsuleData;
        const inv = [...player.inventory];
        inv[idx] = null;
        player.inventory = inv;
        game.world.items.push({
          id: game.allocId('items'),
          type: CAPSULE_ITEM_TYPE,
          position: { x: freeTile.x, y: freeTile.y },
          count: 1,
          capsule: cap,
        });
        return null;
      }

      // Scan candidates: same type → stack; different type → skip; none → create new
      let targetItem: typeof game.world.items[0] | null = null;
      for (const c of candidates) {
        const existing = game.world.items.find(
          (i) => i.position.x === c.x && i.position.y === c.y,
        );
        if (existing === undefined) {
          continue;
        }
        if (existing.type === args.itemType) {
          targetItem = existing;
          break;
        }
        // different type on this tile — try next candidate
      }

      // If no matching item found in any candidate tile, create a new one
      let isNew = false;
      if (targetItem === null) {
        // Find first empty tile for a new item (reuse the same candidate order)
        let newItem: typeof game.world.items[0] | null = null;
        for (const c of candidates) {
          const existing = game.world.items.find(
            (i) => i.position.x === c.x && i.position.y === c.y,
          );
          if (existing === undefined) {
            newItem = {
              id: game.allocId('items'),
              type: args.itemType,
              position: { x: c.x, y: c.y },
              count: 1,
            };
            isNew = true;
            break;
          }
        }
        if (newItem === null) {
          throw new Error(st(st(st('Нет места, чтобы выбросить предмет'))));
        }
        game.world.items.push(newItem);
        targetItem = newItem;
      }

      // Remove one unit from inventory (for both new and existing targets)
      const res = removeItemsFromInventory(player.inventory, args.itemType, 1);
      if (res.removed < 1) {
        throw new Error(`Player doesn't have item: ${args.itemType}`);
      }
      player.inventory = res.inventory;

      // Stack into existing target (newly created items already have count: 1)
      if (!isNew) {
        targetItem.count = (targetItem.count ?? 1) + 1;
      }

      return null;
    },
  },

  dropGold: {
    args: {
      playerId,
      amount: v.number(),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; amount: number }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);

      const amount = args.amount;
      if (!Number.isInteger(amount) || amount < 1) {
        throw new Error(st(st(st('Неверное количество'))));
      }
      if ((player.gold ?? 0) < amount) {
        throw new Error(st('Недостаточно золота'));
      }

      // Candidate tiles: own tile + clockwise ring starting from above
      const px = Math.floor(player.position.x);
      const py = Math.floor(player.position.y);
      const candidates = [
        { x: px, y: py },
        { x: px, y: py - 1 },
        { x: px + 1, y: py - 1 },
        { x: px + 1, y: py },
        { x: px + 1, y: py + 1 },
        { x: px, y: py + 1 },
        { x: px - 1, y: py + 1 },
        { x: px - 1, y: py },
        { x: px - 1, y: py - 1 },
      ];

      const COIN_STACK_LIMIT = 100;

      // Build drop plan atomically
      let remaining = amount;
      const plan: Array<{ tileIndex: number; amount: number }> = [];

      for (let i = 0; i < candidates.length && remaining > 0; i++) {
        const existing = game.world.items.find(
          (it) => it.position.x === candidates[i].x && it.position.y === candidates[i].y,
        );
        if (existing === undefined) {
          const add = Math.min(remaining, COIN_STACK_LIMIT);
          plan.push({ tileIndex: i, amount: add });
          remaining -= add;
        } else if (existing.type === 'coin' && (existing.count ?? 0) < COIN_STACK_LIMIT) {
          const space = COIN_STACK_LIMIT - (existing.count ?? 0);
          const add = Math.min(remaining, space);
          plan.push({ tileIndex: i, amount: add });
          remaining -= add;
        }
      }

      if (remaining > 0) {
        throw new Error(st(st('Нет места, чтобы выбросить монеты')));
      }

      // Apply plan
      player.gold -= amount;
      for (const step of plan) {
        const c = candidates[step.tileIndex];
        const existing = game.world.items.find(
          (it) => it.position.x === c.x && it.position.y === c.y,
        );
        if (existing === undefined) {
          game.world.items.push({
            id: game.allocId('items'),
            type: 'coin',
            position: { x: c.x, y: c.y },
            count: step.amount,
          });
        } else {
          existing.count = (existing.count ?? 0) + step.amount;
        }
      }

      return null;
    },
  },

  equipItem: {
    args: {
      playerId,
      cellIndex: v.number(),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; cellIndex: number }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const r = equipFromCell(player.equipment, player.inventory, args.cellIndex);
      if (!r.ok) {
        throw new Error(r.error);
      }
      player.equipment = r.equipment;
      player.inventory = r.inventory;
      return null;
    },
  },

  unequipItem: {
    args: {
      playerId,
      slot: v.string(),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; slot: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      if (!EQUIPMENT_SLOTS.some((s) => s.slot === args.slot)) {
        throw new Error(`Unknown equipment slot: ${args.slot}`);
      }
      const now = _now;
      const r = unequipSlot(player.equipment, player.inventory, args.slot as 'hat');
      if (!r.ok) {
        throw new Error(r.error);
      }
      player.equipment = r.equipment;
      player.inventory = r.inventory;
      if (player.pendingCraft) {
        const recipe = getRecipe(player.pendingCraft.recipeId);
        if (recipe?.needsHammer && hammerGradeInHand(player.equipment) === undefined) {
          bakeCraftProgress(player, now, player.hungerSpeedMult?.() ?? 1);
          player.activity = undefined;
        }
      }
      return null;
    },
  },

  exchange: {
    args: {
      playerId,
      lines: v.array(v.object({ itemType: v.string(), qty: v.number() })),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; lines: Array<{ itemType: string; qty: number }> }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const zone = game.worldMap.getZoneAt(player.position.x, player.position.y);
      if (zone?.kind !== 'shop') {
        throw new Error(st(st(st('Вы не в лавке'))));
      }
      const shop = (game.world.shops ?? []).find(
        (sh) => (sh.zoneId ?? (sh.id === 'shop:0' ? 'shop' : undefined)) === (zone as any).id,
      );
      if (!shop) {
        throw new Error(st('Лавка не найдена'));
      }
      const r = exchangeItems(player.inventory, player.gold, args.lines, shop.stock, shop.id);
      if (!r.ok) {
        throw new Error(r.error);
      }
      player.inventory = r.inventory;
      player.gold = r.gold;
      shop.stock = r.stock;
      // 10% разницы «продажа − покупка» с каждой покупки уходит в городскую казну.
      if (r.tax > 0) {
        const w = game.world as any;
        w.council = w.council ?? { gold: 0 };
        w.council.gold = (w.council.gold ?? 0) + r.tax;
        if ((game as any).logEvent) {
          (game as any).logEvent(now, 'system', 'treasury', {
            source: 'shop_margin',
            shopId: shop.id,
            playerId: player.id,
            amount: r.tax,
            treasuryGold: w.council.gold,
          });
        }
      }
      return null;
    },
  },

  // Admin/test helper: put items straight into a player's pocket (used by admin:grantItems).
  grantItem: {
    args: {
      playerId,
      itemType: v.string(),
      count: v.number(),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; itemType: string; count: number }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      if (getItemType(args.itemType) === undefined) {
        throw new Error(`Unknown item type: ${args.itemType}`);
      }
      if (!Number.isInteger(args.count) || args.count <= 0) {
        throw new Error(st(st(st('Неверное количество'))));
      }
      const r = addItemsToInventory(player.inventory, args.itemType, args.count);
      if (r.added <= 0) {
        throw new Error(st(st(st('Нет места в инвентаре'))));
      }
      player.inventory = r.inventory;
      return null;
    },
  },

  // Admin/test helper: add gold straight into a player's purse (used by admin:grantGold).
  grantGold: {
    args: {
      playerId,
      amount: v.number(),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; amount: number }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      if (!Number.isInteger(args.amount) || args.amount <= 0) {
        throw new Error(st(st(st('Неверное количество'))));
      }
      player.gold = (player.gold ?? 0) + args.amount;
      return null;
    },
  },

  spawnItem: {
    args: {
      itemType: v.string(),
      position: v.object({
        x: v.number(),
        y: v.number(),
      }),
    },
    handler: (_game: ItemInputsGame, _now: number, args: { itemType: string; position: { x: number; y: number } }) => {
      if (getItemType(args.itemType) === undefined) {
        throw new Error(`Unknown item type: ${args.itemType}`);
      }
      _game.world.items.push({
        id: _game.allocId('items'),
        type: args.itemType,
        position: args.position,
        count: 1,
      });
      return null;
    },
  },

  enqueueTasks: {
    args: {
      playerId,
      tasks: v.array(playerTask),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; tasks: PlayerTask[] }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      player.queue = appendTasks(player.queue, args.tasks as PlayerTask[]);
      return null;
    },
  },

  trade: {
    args: {
      playerId,
      objectId: v.string(),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; objectId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const obj = (game.world.objects ?? []).find((o) => o.id === args.objectId);
      if (!obj) {
        throw new Error(`Object not found: ${args.objectId}`);
      }
      if (obj.kind !== 'shop') {
        throw new Error(st(st('Это не лавка')));
      }
      const zone = game.worldMap.getZoneAt(player.position.x, player.position.y);
      if (zone?.kind !== 'shop') {
        throw new Error(st(st(st('Вы не в лавке'))));
      }
      return null;
    },
  },

  openTrade: {
    args: {
      playerId,
      targetId: v.string(),
      kind: v.optional(v.union(v.literal('trade'), v.literal('gift'))),
    },
    handler: (
      game: ItemInputsGame,
      now: number,
      args: { playerId: string; targetId: string; kind?: 'trade' | 'gift' },
    ) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);

      const target = game.world.players.get(parseGameId('players', args.targetId));
      if (!target) {
        throw new Error(st(st('Собеседник не найден')));
      }
      if (args.targetId === player.id) {
        throw new Error(st(st('Нельзя обменяться с собой')));
      }

      const trades = game.world.trades ?? [];
      if (trades.some((t: any) => t.aId === player.id || t.bId === player.id)) {
        throw new Error(st(st('Вы уже в обмене')));
      }
      if (trades.some((t: any) => t.aId === args.targetId || t.bId === args.targetId)) {
        throw new Error(st(st('Собеседник занят обменом')));
      }

      const worldAny = game.world as any;
      const invites: any[] = pruneInvites(worldAny.tradeInvites ?? [], now);
      if (findInviteBetween(invites, player.id, args.targetId)) {
        throw new Error(st(st('Приглашение уже отправлено')));
      }
      if (invites.some((i) => i.fromId === player.id || i.toId === player.id)) {
        throw new Error(st(st('Вы уже в приглашении')));
      }
      if (invites.some((i) => i.fromId === args.targetId || i.toId === args.targetId)) {
        throw new Error(st(st('Собеседник уже приглашён')));
      }
      const invite = {
        id: 'tinv:' + now + ':' + Math.random().toString(36).slice(2, 8),
        fromId: player.id,
        toId: args.targetId,
        kind: args.kind ?? 'trade',
        created: now,
      };
      worldAny.tradeInvites = [...invites, invite];
      (game as any).logEvent?.(now, player.id, 'trade_invited', {
        inviteId: invite.id,
        toId: args.targetId,
        kind: invite.kind,
      });
      return null;
    },
  },

  acceptTradeInvite: {
    args: {
      playerId,
      inviteId: v.string(),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; inviteId: string }) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const worldAny = game.world as any;
      const invites: any[] = pruneInvites(worldAny.tradeInvites ?? [], now);
      const inv = invites.find((i) => i.id === args.inviteId);
      if (!inv) {
        throw new Error(st(st(st('Приглашение не найдено'))));
      }
      if (inv.toId !== player.id) {
        throw new Error(st(st('Это не тебе')));
      }
      if (inv.acceptedAt != null) {
        throw new Error(st(st('Уже принято')));
      }
      worldAny.tradeInvites = invites.map((i) =>
        i.id === args.inviteId ? { ...i, acceptedAt: now } : i,
      );
      (game as any).logEvent?.(now, player.id, 'trade_invite_accepted', { inviteId: args.inviteId });
      return null;
    },
  },

  declineTradeInvite: {
    args: {
      playerId,
      inviteId: v.string(),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; inviteId: string }) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      const worldAny = game.world as any;
      const invites: any[] = pruneInvites(worldAny.tradeInvites ?? [], now);
      const inv = invites.find((i) => i.id === args.inviteId);
      if (!inv) {
        throw new Error(st(st(st('Приглашение не найдено'))));
      }
      if (inv.fromId !== player.id && inv.toId !== player.id) {
        throw new Error(st(st('Это не твоё приглашение')));
      }
      worldAny.tradeInvites = invites.filter((i) => i.id !== args.inviteId);
      (game as any).logEvent?.(now, player.id, 'trade_invite_declined', { inviteId: args.inviteId });
      return null;
    },
  },

  setTradeOffer: {
    args: {
      playerId,
      tradeId: v.string(),
      items: v.array(v.object({ itemType: v.string(), count: v.number() })),
      gold: v.number(),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; tradeId: string; items: Array<{ itemType: string; count: number }>; gold: number }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);

      const trades = game.world.trades ??= [];
      const trade = trades.find((t) => t.id === args.tradeId);
      if (!trade) {
        throw new Error(st(st(st(st('Сделка не найдена')))));
      }
      const side = trade.aId === player.id ? 'a' : trade.bId === player.id ? 'b' : null;
      if (side === null) {
        throw new Error(st(st(st(st('Вы не участник сделки')))));
      }

      const r = setTradeOfferFn(trade, side, { items: args.items, gold: args.gold }, player.inventory, player.gold ?? 0);
      if (!r.ok) {
        throw new Error(r.error);
      }
      const idx = trades.findIndex((t) => t.id === args.tradeId);
      trades[idx] = r.trade;
      return null;
    },
  },

  confirmTrade: {
    args: {
      playerId,
      tradeId: v.string(),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; tradeId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);

      const trades = game.world.trades ??= [];
      const trade = trades.find((t) => t.id === args.tradeId);
      if (!trade) {
        throw new Error(st(st(st(st('Сделка не найдена')))));
      }
      const side = trade.aId === player.id ? 'a' : trade.bId === player.id ? 'b' : null;
      if (side === null) {
        throw new Error(st(st(st(st('Вы не участник сделки')))));
      }

      const isEmptyOffer = (o: { items: Array<{ count: number }>; gold: number } | undefined) =>
        !o || ((o.items?.length ?? 0) === 0 && (o.gold ?? 0) === 0);
      const myOffer = side === 'a' ? trade.aOffer : trade.bOffer;
      const partnerOffer = side === 'a' ? trade.bOffer : trade.aOffer;
      const tradeKind = (trade as any).kind ?? 'trade';
      if (tradeKind === 'trade') {
        // Обмен: только когда на столе оба предложения (и своё, и партнёра).
        if (isEmptyOffer(myOffer) || isEmptyOffer(partnerOffer)) {
          throw new Error(st(st('Обмен (trade): сначала обе стороны кладут свой вклад (trade_offer), потом подтверждай')));
        }
      } else {
        // Подарок: даритель (aId) кладёт предметы; получатель (bId) просто принимает
        // (пустая сторона = ок, его подтверждение ставится автоматически, без ошибок).
        if (side === 'a') {
          if (isEmptyOffer(myOffer)) {
            throw new Error(st(st('Подарок пуст — сначала положи предметы (trade_offer)')));
          }
        }
      }

      const t = setTradeConfirmedFn(trade, side, true);
      // Подарок: получатель авто-подтверждён (приглашение уже принято). setTradeOffer
      // сбрасывает bConfirmed, поэтому для kind='gift' выставляем его прямо перед проверкой.
      const readyTrade = tradeKind === 'gift' ? setTradeConfirmedFn(t, 'b', true) : t;
      if (!isReadyToSettle(readyTrade)) {
        const idx = trades.findIndex((tr) => tr.id === args.tradeId);
        trades[idx] = readyTrade;
        return null;
      }

      const players = game.world.players;
      const a = players.get(readyTrade.aId);
      const b = players.get(readyTrade.bId);
      if (!a || !b) {
        const idx = trades.findIndex((tr) => tr.id === args.tradeId);
        trades.splice(idx, 1);
        throw new Error(st(st('Собеседник ушёл')));
      }

      const r = settleTrade(readyTrade, a.inventory, a.gold ?? 0, b.inventory, b.gold ?? 0);
      if (!r.ok) {
        const idx = trades.findIndex((tr) => tr.id === args.tradeId);
        trades[idx] = { ...readyTrade, aConfirmed: false, bConfirmed: false };
        throw new Error(r.error);
      }
      a.inventory = r.aInv;
      a.gold = r.aGold;
      b.inventory = r.bInv;
      b.gold = r.bGold;
      const idx = trades.findIndex((tr) => tr.id === args.tradeId);
      trades.splice(idx, 1);

      // Подарок: явно передаём получателю-персонажу сообщение «X подарил(а) тебе Y»
      // в память, чтобы LLM обработал это в следующем решении.
      // ВАЖНО: вызываем методом `game.scheduleOperation(...)` — он пишет в `this.pendingOperations`.
      // Раньше функция вынималась в переменную и вызывалась без this → TypeError уже ПОСЛЕ
      // settleTrade (подарок переходил, а память-уведомление не ставилась, input — ok:false).
      if (tradeKind === 'gift' && typeof game.scheduleOperation === 'function') {
        const receiverAgent = game.world.agents
          ? [...game.world.agents.values()].find((ag: any) => ag?.playerId === b.id)
          : undefined;
        if (receiverAgent && !(b as any).human) {
          const giverName =
            game.playerDescriptions?.get(parseGameId('players', readyTrade.aId))?.name ?? st('Сосед');
          const parts = [
            ...(readyTrade.aOffer.items ?? []).map((line) => {
              const nm = getItemType(line.itemType)?.name ?? line.itemType;
              return `${nm}×${line.count}`;
            }),
            ...((readyTrade.aOffer.gold ?? 0) > 0 ? [st(st('{n} золота'), { n: readyTrade.aOffer.gold })] : []),
          ];
          const what = parts.join(', ');
          if (what) {
            game.scheduleOperation('agentRememberGift', {
              agentId: receiverAgent.id,
              playerId: b.id,
              description: st(st(st('🎁 {giver} подарил(а) тебе {what}.')), { giver: giverName, what }),
            });
          }
        }
      }
      return null;
    },
  },

  cancelTrade: {
    args: {
      playerId,
      tradeId: v.string(),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; tradeId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);

      const trades = game.world.trades ??= [];
      const trade = trades.find((t) => t.id === args.tradeId);
      if (!trade) {
        throw new Error(st(st(st(st('Сделка не найдена')))));
      }
      if (trade.aId !== player.id && trade.bId !== player.id) {
        throw new Error(st(st(st(st('Вы не участник сделки')))));
      }
      const idx = trades.findIndex((t) => t.id === args.tradeId);
      trades.splice(idx, 1);
      return null;
    },
  },

  craft: {
    args: {
      playerId,
      recipeId: v.string(),
      cellIndex: v.optional(v.number()),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; recipeId: string; cellIndex?: number }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const requested = getRecipe(args.recipeId);
      if (!requested) {
        throw new Error(st(st('Неизвестный рецепт')));
      }
      // В зоне своего дома с признаком kitchen рецепты костра доступны и быстрее (×0.7).
      const homeCook = isHomeCookingAvailable(game.world as any, player.id, player.position);
      // Upgrade-first: if the requested recipe is a full craft but the player owns the base item
      // of an upgrade recipe with the same output, use the upgrade recipe (it consumes the base).
      let recipe = preferUpgradeRecipe(requested, player.inventory);
      let idx = -1;
      let cap: CapsuleData | undefined;
      if (args.cellIndex != null) {
        const cell = player.inventory[args.cellIndex];
        const cellRecipe = cell?.capsule ? getRecipe(cell.capsule.recipeId) : undefined;
        if (!cell || cell.itemType !== CAPSULE_ITEM_TYPE || !cell.capsule || !cellRecipe || cellRecipe.output !== requested.output) {
          throw new Error(st(st(st('В этой клетке нет заготовки этого рецепта'))));
        }
        idx = args.cellIndex;
        cap = cell.capsule;
        recipe = cellRecipe;
        // Station check: campfire recipes require proximity to the fire.
        const stationErr = stationBlockingError(recipe, player.position, homeCook);
        if (stationErr) {
          throw new Error(stationErr);
        }
        // Hand tool check.
        if (!handToolOk(recipe, player.equipment)) {
          throw new Error(handToolMissingError(recipe));
        }
        const r = canContinueCraft(player.equipment, recipe);
        if (!r.ok) {
          throw new Error(r.error);
        }
      } else {
        // Continue any existing capsule that produces the same output (full or upgrade variant).
        idx = findCapsuleCellByOutput(player.inventory, requested.output);
        if (idx >= 0) {
          const foundCap = player.inventory[idx]!.capsule;
          if (!foundCap) {
            throw new Error(st(st(st('В этой клетке нет заготовки этого рецепта'))));
          }
          cap = foundCap;
          recipe = getRecipe(foundCap.recipeId) ?? recipe;
          // Station check: campfire recipes require proximity to the fire.
          const stationErr = stationBlockingError(recipe, player.position, homeCook);
          if (stationErr) {
            throw new Error(stationErr);
          }
          // Hand tool check.
          if (!handToolOk(recipe, player.equipment)) {
            throw new Error(handToolMissingError(recipe));
          }
          const r = canContinueCraft(player.equipment, recipe);
          if (!r.ok) {
            throw new Error(r.error);
          }
        } else {
          recipe = preferUpgradeRecipe(requested, player.inventory);
          if (!(player.knownRecipes ?? []).includes(recipe.id)) {
            throw new Error(st(st('Рецепт неизвестен — попробуй поэкспериментировать')));
          }
          // Station check: campfire recipes require proximity to the fire.
          const stationErr = stationBlockingError(recipe, player.position, homeCook);
          if (stationErr) {
            throw new Error(stationErr);
          }
          // Hand tool check.
          if (!handToolOk(recipe, player.equipment)) {
            throw new Error(handToolMissingError(recipe));
          }
          const r = canStartCraft(player.inventory, player.equipment, recipe);
          if (!r.ok) {
            throw new Error(r.error);
          }
          const inv = consumeCraftInputs(player.inventory, recipe);
          cap = newCapsule(recipe, craftDurationMs(recipe, player.equipment, { homeCook }) / 1000);
          const placed = placeCapsule(inv, cap);
          if (placed.cellIndex < 0) {
            throw new Error(st(st(st('Нет места в инвентаре'))));
          }
          player.inventory = placed.inventory;
          idx = placed.cellIndex;
        }
      }
      player.pendingCraft = { recipeId: recipe.id, cellIndex: idx, startedAt: now };
      if (!cap) {
        throw new Error(st(st('Неизвестная ошибка')));
      }
      player.activity = {
        description: st(st(st(st('Крафтит: {item}'))), { item: itemTypeName(recipe.output, currentLocale()) }),
        emoji: '🛠️',
        until: now + Math.max(0, cap.durationMs - cap.progressMs) / (player.hungerSpeedMult?.() ?? 1),
      };
      return null;
    },
  },

  experiment: {
    args: {
      playerId,
      items: v.array(v.object({ itemType: v.string(), count: v.number() })),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; items: Array<{ itemType: string; count: number }> }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);

      // Validate items
      if (!args.items || args.items.length === 0) {
        throw new Error(st(st(st('Некорректные материалы'))));
      }
      for (const it of args.items) {
        if (!Number.isInteger(it.count) || it.count <= 0) {
          throw new Error(st(st(st('Некорректные материалы'))));
        }
      }

      // Match inputs to a recipe and check its requirements (hand tool / upgrade base item / materials).
      // If the recipe is right but e.g. the knife is not in hand, don't roll or consume anything —
      // leave a hint in the character's activity so both the human UI (via humanExperiment precheck) and
      // AI agents (next perception self.activity) see what to do.
      const homeCook = isHomeCookingAvailable(game.world as any, player.id, player.position);
      const plan = planExperiment(args.items, player.inventory, player.equipment, player.position, homeCook, currentLocale(), player.knownRecipes ?? []);
      if (!plan.ok) {
        if (plan.kind === 'hint') {
          player.activity = {
            description: plan.message,
            emoji: '💡',
            until: now + 6000,
          };
          (game as any).logEvent?.(now, player.id, 'experiment_hint', {
            items: args.items,
            hint: plan.message,
          });
          return null;
        }
        // Состав попытки — в тексте ошибки (26.12.2026, аудит): так он попадает в lastError и
        // outcome-память («🎯 experiment: … (камень 1 + палка 1)») и дедуп различает попытки.
        const composition = describeExperimentItems(args.items);
        if (plan.kind === 'no_recipe') {
          // Таксономия failedExperiments (27.12.2026, аудит): запоминаем ТОЛЬКО настоящий провал состава
          // (no_recipe / «Почти»), а не «Не хватает материалов: камень 2, у тебя 1» и не «уже крафтишь»/
          // «нет места» — иначе правильный рецепт («камень 2» = нож) попадал в «не повторяй» и саботировался.
          try {
            const prevFailed = player.failedExperiments ?? [];
            player.failedExperiments = [...prevFailed.filter((x: string) => x !== composition), composition].slice(-5);
          } catch {
            /* ignore */
          }
          const near = experimentNearMiss(args.items);
          throw new Error(near ? `${near} (${composition})` : `${plan.message} (${composition})`);
        }
        throw new Error(plan.message);
      }
      const recipe = plan.recipe;

      // Deterministic (21.12.2026, владелец): a correct recipe with satisfied requirements ALWAYS
      // succeeds — no random chance. "Wrong" attempts are rejected earlier with a hint/error and
      // never consume materials.
      // Start the same timed-craft-capsule flow as the normal `craft` handler so the item is not
      // produced instantly and is subject to the same cooldown / movement lock.
      const r = canStartCraft(player.inventory, player.equipment, recipe);
      if (!r.ok) {
        // Absolute blocker (no room) — throw so the caller sees the error;
        // recoverable issues (tool grade too low) show as a hint.
        if (r.error.includes(st(st('Нет места')))) {
          throw new Error(r.error);
        }
        player.activity = {
          description: r.error,
          emoji: '💡',
          until: now + 6000,
        };
        (game as any).logEvent?.(now, player.id, 'experiment_hint', {
          items: args.items,
          hint: r.error,
        });
        return null;
      }

      const wasKnown = (player.knownRecipes ?? []).includes(recipe.id);
      const dur = craftDurationMs(recipe, player.equipment, { homeCook });
      const placed = placeCapsule(consumeCraftInputs(player.inventory, recipe), newCapsule(recipe, dur / 1000));
      if (placed.cellIndex < 0) {
        throw new Error(st(st(st('Нет места в инвентаре'))));
      }
      player.inventory = placed.inventory;
      player.pendingCraft = { recipeId: recipe.id, cellIndex: placed.cellIndex, startedAt: now };
      player.knownRecipes = Array.from(new Set([...(player.knownRecipes ?? []), recipe.id]));
      const discoveryMessage = !wasKnown ? experimentDiscoveryMessage(recipe) : undefined;
      const craftLabel = st(st(st(st('Крафтит: {item}'))), { item: itemTypeName(recipe.output, currentLocale()) });
      player.activity = {
        description: discoveryMessage ? `${craftLabel} — ${discoveryMessage}` : craftLabel,
        emoji: '🛠️',
        until: now + dur / (player.hungerSpeedMult?.() ?? 1),
      };

      (game as any).logEvent?.(now, player.id, 'experiment_success', {
        recipeId: recipe.id,
        items: args.items,
        durationMs: dur,
        discovered: !wasKnown,
        ...(discoveryMessage ? { message: discoveryMessage } : {}),
        ...(plan.overshoot ? { overshoot: plan.overshoot } : {}),
      });

      return null;
    },
  },

  plantSeed: {
    args: {
      playerId,
      plotId: v.string(),
      seedType: v.optional(v.union(v.literal('wheat'), v.literal('flax'))),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; plotId: string; seedType?: 'wheat' | 'flax' }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const plots = game.world.plots ?? [];
      const plot = plots.find((p) => p.id === args.plotId);
      if (!plot) {
        throw new Error(st(st(st(st(st('Грядка не найдена'))))));
      }
      if (plot.ownerId && plot.ownerId !== pId) {
        throw new Error(st(st('Чужая грядка — сажать может только владелец')));
      }
      const d = distToTile(player, plot.x, plot.y);
      if (d > 1.5) {
        throw new Error(st(st(st(st(st(st(st(st('Слишком далеко')))))))));
      }
      if (isPlotOccupied(game, plot.id)) {
        throw new Error(st(st(st(st(st(st(st(st('Занято')))))))));
      }
      const stage = plotStage(plot, now);
      if (stage !== 'empty') {
        throw new Error(st(st('Грядка занята')));
      }
      const hasWheat = player.inventory.some((cell: any) => cell?.itemType === 'wheat_seeds');
      const hasFlax = player.inventory.some((cell: any) => cell?.itemType === 'flax_seeds');
      let crop: 'wheat' | 'flax';
      if (args.seedType) {
        crop = args.seedType;
        if (crop === 'flax' && !hasFlax) throw new Error(st(st('Нет семян льна')));
        if (crop === 'wheat' && !hasWheat) throw new Error(st(st('Нет семян пшеницы')));
      } else if (hasWheat) {
        crop = 'wheat';
      } else if (hasFlax) {
        crop = 'flax';
      } else {
        throw new Error(st(st('Нет семян пшеницы')));
      }
      const seedItem = crop === 'flax' ? 'flax_seeds' : 'wheat_seeds';
      player.inventory = removeItemsFromInventory(player.inventory, seedItem, 1).inventory;
      const tool = bestHandTool(player.equipment, ['hoe_2', 'hoe_1', 'stick']);
      const dur = workDurationMs('plant', tool);
      player.pendingWork = {
        kind: 'plant',
        targetId: plot.id,
        tool,
        crop,
        startedAt: now,
        until: now + dur,
      };
      player.activity = { description: crop === 'flax' ? st(st('Сажает лён')) : st(st('Сажает пшеницу')), emoji: '🌱', until: now + dur };
      return null;
    },
  },

  waterPlot: {
    args: {
      playerId,
      plotId: v.string(),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; plotId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const plots = game.world.plots ?? [];
      const plot = plots.find((p) => p.id === args.plotId);
      if (!plot) {
        throw new Error(st(st(st(st(st('Грядка не найдена'))))));
      }
      if (plot.ownerId && plot.ownerId !== pId) {
        throw new Error(st(st('Чужая грядка — поливать может только владелец')));
      }
      const d = distToTile(player, plot.x, plot.y);
      if (d > 1.5) {
        throw new Error(st(st(st(st(st(st(st(st('Слишком далеко')))))))));
      }
      if (isPlotOccupied(game, plot.id)) {
        throw new Error(st(st(st(st(st(st(st(st('Занято')))))))));
      }
      const stage = plotStage(plot, now);
      if (stage !== 'planted') {
        throw new Error(st(st('Нечего поливать')));
      }
      const hasWater = player.inventory.some((cell: any) => cell?.itemType === 'water');
      if (!hasWater) {
        throw new Error(st(st('Нет воды')));
      }
      player.inventory = removeItemsFromInventory(player.inventory, 'water', 1).inventory;
      const tool = handTool(player);
      const dur = workDurationMs('water', tool);
      player.pendingWork = {
        kind: 'water',
        targetId: plot.id,
        tool,
        startedAt: now,
        until: now + dur,
      };
      player.activity = { description: st(st('Поливает грядку')), emoji: '💧', until: now + dur };
      return null;
    },
  },

  harvestPlot: {
    args: {
      playerId,
      plotId: v.string(),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; plotId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const plots = game.world.plots ?? [];
      const plot = plots.find((p) => p.id === args.plotId);
      if (!plot) {
        throw new Error(st(st(st(st(st('Грядка не найдена'))))));
      }
      if (plot.ownerId && plot.ownerId !== pId) {
        throw new Error(st(st('Чужой урожай — можно только украсть (steal_crop)')));
      }
      const d = distToTile(player, plot.x, plot.y);
      if (d > 1.5) {
        throw new Error(st(st(st(st(st(st(st(st('Слишком далеко')))))))));
      }
      if (isPlotOccupied(game, plot.id)) {
        throw new Error(st(st(st(st(st(st(st(st('Занято')))))))));
      }
      const stage = plotStage(plot, now);
      if (stage !== 'ripe') {
        throw new Error(st(st(st('Урожай ещё не готов'))));
      }
      const tool = handTool(player);
      const dur = workDurationMs('harvest', tool);
      player.pendingWork = {
        kind: 'harvest',
        targetId: plot.id,
        tool,
        startedAt: now,
        until: now + dur,
      };
      player.activity = { description: st(st('Собирает урожай')), emoji: '🌾', until: now + dur };
      return null;
    },
  },

  stealCrop: {
    args: {
      playerId,
      plotId: v.string(),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; plotId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const plots = game.world.plots ?? [];
      const plot = plots.find((p) => p.id === args.plotId);
      if (!plot) {
        throw new Error(st(st(st(st(st('Грядка не найдена'))))));
      }
      if (!plot.ownerId) {
        throw new Error(st(st('Это общая грядка — её не нужно красть')));
      }
      if (plot.ownerId === pId) {
        throw new Error(st(st('Это твоя грядка — собери урожай сам')));
      }
      const d = distToTile(player, plot.x, plot.y);
      if (d > 1.5) {
        throw new Error(st(st(st(st(st(st(st(st('Слишком далеко')))))))));
      }
      if (isPlotOccupied(game, plot.id)) {
        throw new Error(st(st(st(st(st(st(st(st('Занято')))))))));
      }
      const stage = plotStage(plot, now);
      if (stage !== 'ripe') {
        throw new Error(st(st(st('Урожай ещё не готов'))));
      }
      const ownerName =
        game.playerDescriptions?.get(plot.ownerId)?.name ?? plot.ownerId;
      const tool = handTool(player);
      const dur = workDurationMs('steal', tool);
      player.pendingWork = {
        kind: 'steal',
        targetId: plot.id,
        tool,
        startedAt: now,
        until: now + dur,
      };
      // Видимая другим активность — как «Торгуется»/«Рыбачит»/«Крафтит».
      player.activity = {
        description: st(st(st('Крадёт урожай у {name}')), { name: ownerName }),
        emoji: '🥷',
        until: now + dur,
      };
      return null;
    },
  },

  pickApple: {
    args: {
      playerId,
      treeId: v.string(),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; treeId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const tree = (game.world.appleTrees ?? []).find((t) => t.id === args.treeId);
      if (!tree) {
        throw new Error(st(st(st('Яблоня не найдена'))));
      }
      if (tree.ownerId && tree.ownerId !== pId) {
        throw new Error(st(st('Чужая яблоня — сорвать можно только украсть (steal_apple)')));
      }
      const d = distToTile(player, tree.x, tree.y);
      if (d > 1.5) {
        throw new Error(st(st(st(st(st(st(st(st('Слишком далеко')))))))));
      }
      if (isAppleTreeOccupied(game, tree.id)) {
        throw new Error(st(st(st(st(st(st(st(st('Занято')))))))));
      }
      if (tree.apples <= 0) {
        throw new Error(st(st(st('На яблоне нет яблок'))));
      }
      const tool = handTool(player);
      const dur = workDurationMs('pick_apple', tool);
      player.pendingWork = {
        kind: 'pick_apple',
        targetId: tree.id,
        tool,
        startedAt: now,
        until: now + dur,
      };
      player.activity = { description: st(st('Срывает яблоко')), emoji: '🍎', until: now + dur };
      return null;
    },
  },

  stealApple: {
    args: {
      playerId,
      treeId: v.string(),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; treeId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const tree = (game.world.appleTrees ?? []).find((t) => t.id === args.treeId);
      if (!tree) {
        throw new Error(st(st(st('Яблоня не найдена'))));
      }
      if (!tree.ownerId) {
        throw new Error(st(st('Это общая яблоня — сорви яблоко сам (pick_apple)')));
      }
      if (tree.ownerId === pId) {
        throw new Error(st(st('Это твоя яблоня — сорви яблоко сам')));
      }
      const d = distToTile(player, tree.x, tree.y);
      if (d > 1.5) {
        throw new Error(st(st(st(st(st(st(st(st('Слишком далеко')))))))));
      }
      if (isAppleTreeOccupied(game, tree.id)) {
        throw new Error(st(st(st(st(st(st(st(st('Занято')))))))));
      }
      if (tree.apples <= 0) {
        throw new Error(st(st(st('На яблоне нет яблок'))));
      }
      const ownerName =
        game.playerDescriptions?.get(tree.ownerId as any)?.name ?? tree.ownerId;
      const tool = handTool(player);
      const dur = workDurationMs('steal_apple', tool);
      player.pendingWork = {
        kind: 'steal_apple',
        targetId: tree.id,
        tool,
        startedAt: now,
        until: now + dur,
      };
      player.activity = {
        description: st(st(st('Крадёт яблоко у {name}')), { name: ownerName }),
        emoji: '🥷',
        until: now + dur,
      };
      return null;
    },
  },

  collectWater: {
    args: {
      playerId,
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      // Достаточно стоять на берегу вплотную к воде (isWaterNear): тайлы кромки часто вне bounds водных зон.
      const nearWater = game.worldMap.isWaterNear
        ? game.worldMap.isWaterNear(player.position.x, player.position.y)
        : false;
      if (!nearWater) {
        throw new Error(st(st('Нужно быть у воды')));
      }
      const tool = handTool(player);
      const dur = workDurationMs('collect_water', tool);
      player.pendingWork = {
        kind: 'collect_water',
        tool,
        startedAt: now,
        until: now + dur,
      };
      player.activity = { description: st(st('Набирает воду')), emoji: '💧', until: now + dur };
      return null;
    },
  },

  gatherNode: {
    args: {
      playerId,
      nodeId: v.string(),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; nodeId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const cdUntil = (player as any).gatherCooldownUntil;
      if (typeof cdUntil === 'number' && now < cdUntil) {
        throw new Error(st(st(st('Переведите дух: ещё {n} с')), { n: Math.ceil((cdUntil - now) / 1000) }));
      }
      const nodes = game.world.nodes ?? [];
      const node = nodes.find((n) => n.id === args.nodeId);
      if (!node) {
        throw new Error(st(st('Здесь нечего добывать')));
      }
      // Голод ≤1: сбор палок/веток недоступен (слово владельца 26.12.2026) — сначала поешь.
      const hungerBeforeGather =
        typeof player.hunger === 'number' ? player.hunger : HUNGER_START;
      if (hungerBeforeGather <= 1 && node.kind !== 'rock') {
        throw new Error(st(st('Голод 1 — на сбор палок и веток нет сил. Сначала поешь')));
      }
      const d = distToTile(player, node.x, node.y);
      if (d > 1.5) {
        throw new Error(st(st(st(st(st(st(st(st('Слишком далеко')))))))));
      }
      if (node.kind === 'rock') {
        const zone = game.worldMap.getZoneAt(player.position.x, player.position.y);
        if (zone?.kind !== 'mining') {
          throw new Error(st(st('Камень добывают только в каменоломне')));
        }
      }
      const tool = bestGatherTool(player.equipment, node.kind as NodeKind);
      if (!canGather(node.kind as NodeKind, tool)) {
        throw new Error(
          node.kind === 'rock'
            ? st(st('Голыми руками камень не взять — нужна палка или молоток'))
            : st(st('Нечем добывать')),
        );
      }
      if (!nodeReady(node, now)) {
        throw new Error(st(st('Здесь всё уже собрано — подожди')));
      }
      for (const p of game.world.players.values()) {
        if (p.pendingWork?.targetId === args.nodeId) {
          throw new Error(st(st(st(st(st(st(st(st('Занято')))))))));
        }
      }
      const dur = workDurationMs('gather', tool, node.kind as NodeKind);
      player.pendingWork = {
        kind: 'gather',
        targetId: args.nodeId,
        tool,
        startedAt: now,
        until: now + dur,
      };
      player.activity = {
        description: node.kind === 'rock' ? st(st('Добывает камень')) + ' 🪨' : st(st('Собирает палки')) + ' 🌿',
        emoji: node.kind === 'rock' ? '🪨' : '🌿',
        until: now + dur,
      };
      return null;
    },
  },

  fish: {
    args: {
      playerId,
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const here = game.worldMap.getZoneAt(player.position.x, player.position.y);
      let spot: { id?: string; kind: string } | undefined =
        here?.kind === 'fishing' ? here : undefined;
      if (!spot) {
        spot = game.worldMap.nearestZoneOfKind?.('fishing', player.position.x, player.position.y, 2);
      }
      if (!spot?.id) {
        throw new Error(st(st('Рыбачить можно только на рыбном месте')));
      }
      const cooldownMsg = fishingCooldownMessage((game.world.fishingSpots ?? {})[spot.id], now);
      if (cooldownMsg) {
        throw new Error(cooldownMsg);
      }
      const tool = bestHandTool(player.equipment, ['fishing_rod_2', 'fishing_rod_1', 'sharpened_stick', 'stick']);
      const dur = workDurationMs('fish', tool);
      player.pendingWork = {
        kind: 'fish',
        targetId: spot.id,
        tool,
        startedAt: now,
        until: now + dur,
      };
      player.activity = { description: st(st('Рыбачит')) + ' 🎣', emoji: '🎣', until: now + dur };
      return null;
    },
  },

  readNote: {
    args: {
      playerId,
      noteId: v.string(),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; noteId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player: any = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      if (!nearBoard(player.position, undefined, installedBoardIds((game.world as any).constructions))) {
        throw new Error(st(st('Слишком далеко от доски объявлений')));
      }
      const notes: BoardNote[] = activeNotes((game.world as any).notes ?? [], now);
      const note = notes.find((n) => n.id === args.noteId);
      if (!note) {
        throw new Error(st(st(st('Записка не найдена или уже истекла'))));
      }
      const excerpt = note.text.length > 80 ? safeSlice(note.text, 80) + '…' : note.text;
      player.activity = {
        description: st(st(st('читает записку ({author}): {excerpt}')), { author: note.authorName, excerpt }),
        emoji: '📖',
        until: now + 4000,
      };
      if ((game as any).logEvent) {
        (game as any).logEvent(now, player.id, 'note_read', {
          noteId: note.id,
          authorId: note.authorId,
        });
      }
      return null;
    },
  },

  eat: {
    args: {
      playerId,
      itemType: v.optional(v.string()),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; itemType?: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player: any = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const inv: any[] = player.inventory ?? [];
      // Явно выбранный предмет: съедобно всё с ненулевым hungerRestore (включая палку −1).
      // Автоподбор без itemType ест только нормальную еду (> 0), чтобы палка не съедалась случайно.
      const edibleExplicit = (t: string | undefined): boolean => isEdibleItem(t);
      const edibleAuto = (t: string | undefined): boolean =>
        !!t && (getItemType(t)?.hungerRestore ?? 0) > 0;
      let cellIndex = -1;
      if (args.itemType) {
        cellIndex = inv.findIndex((c) => c && c.itemType === args.itemType && edibleExplicit(c.itemType));
        if (cellIndex < 0) {
          throw new Error(st(st(st('Нечего есть: «{item}» нет в карманах или это несъедобно')), { item: args.itemType }));
        }
      } else {
        cellIndex = inv.findIndex((c) => c && edibleAuto(c.itemType));
        if (cellIndex < 0) {
          throw new Error(st(st('Нечего есть: в карманах нет еды')));
        }
      }
      const cell = inv[cellIndex];
      const itemType = cell.itemType as string;
      const restore = getItemType(itemType)?.hungerRestore ?? 0;
      const hungerBefore = Math.max(0, Math.min(HUNGER_MAX, typeof player.hunger === 'number' ? player.hunger : HUNGER_START));
      const nextInv = [...inv];
      if (cell.count <= 1) nextInv[cellIndex] = null;
      else nextInv[cellIndex] = { ...cell, count: cell.count - 1 };
      player.inventory = nextInv;
      const hungerAfter = Math.max(0, Math.min(HUNGER_MAX, hungerBefore + restore));
      player.hunger = hungerAfter;
      const yuckMessage = restore < 0
        ? stFor(currentLocale(), 'Какая гадость! Горькая и совсем не питательная.')
        : undefined;
      if (yuckMessage) {
        player.activity = { description: yuckMessage, emoji: '🤢', until: now + 10_000 };
      }
      if ((game as any).logEvent) {
        (game as any).logEvent(now, player.id, 'ate', {
          itemType, hungerBefore, hungerAfter,
          ...(yuckMessage ? { message: yuckMessage } : {}),
        });
      }
      return null;
    },
  },

  postNote: {
    args: {
      playerId,
      text: v.string(),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; text: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      if (!nearBoard(player.position, undefined, installedBoardIds((game.world as any).constructions))) {
        throw new Error(st(st(st('Слишком далеко — доска не здесь'))));
      }
      const vRes = validateNoteText(args.text);
      if (!vRes.ok) {
        throw new Error(vRes.error);
      }
      const notes = game.world.notes ?? [];
      const active = activeNotes(notes, now);
      if (active.length >= BOARD_MAX_NOTES) {
        throw new Error(st('Доска заполнена — негде повесить'));
      }
      const note: BoardNote = {
        id: 'note:' + now + ':' + Math.random().toString(36).slice(2, 8),
        authorId: player.id,
        authorName: game.playerDescriptions?.get(pId)?.name ?? pId,
        text: args.text.trim(),
        createdAt: now,
      };
      const r = addNote(notes, note, now);
      if (!r.ok) {
        throw new Error(r.error);
      }
      game.world.notes = r.notes;
      if ((game as any).logEvent) {
        (game as any).logEvent(now, player.id, 'note_posted', { noteId: note.id });
      }
      return null;
    },
  },

  // Записка от Создателя (вмешательство владельца, 25.12.2026): без игрока и без
  // проверки близости к доске; в world.notes её кладёт сам движок (иначе saveDiff
  // затрёт прямой патч БД состоянием из памяти).
  creatorNote: {
    args: {
      text: v.string(),
    },
    handler: (game: ItemInputsGame, now: number, args: { text: string }) => {
      const vRes = validateNoteText(args.text);
      if (!vRes.ok) {
        throw new Error(vRes.error);
      }
      const notes = game.world.notes ?? [];
      const note: BoardNote = {
        id: 'note:' + now + ':creator:' + Math.random().toString(36).slice(2, 8),
        authorId: 'creator',
        authorName: st(st('Создатель')),
        text: args.text.trim(),
        createdAt: now,
      };
      const r = addNote(notes, note, now);
      if (!r.ok) {
        throw new Error(r.error);
      }
      game.world.notes = r.notes;
      if ((game as any).logEvent) {
        (game as any).logEvent(now, 'creator', 'note_posted', { noteId: note.id });
      }
      return null;
    },
  },

  removeNote: {
    args: {
      playerId,
      noteId: v.string(),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; noteId: string }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      if (!nearBoard(player.position, undefined, installedBoardIds((game.world as any).constructions))) {
        throw new Error(st(st(st('Слишком далеко — доска не здесь'))));
      }
      const active = activeNotes(game.world.notes ?? [], now);
      if (!active.some((n) => n.id === args.noteId)) {
        throw new Error(st(st(st('Записка не найдена или уже истекла'))));
      }
      game.world.notes = removeNote(game.world.notes ?? [], args.noteId, now);
      if ((game as any).logEvent) {
        (game as any).logEvent(now, player.id, 'note_removed', { noteId: args.noteId });
      }
      return null;
    },
  },

  buildDeposit: {
    args: {
      playerId,
      siteId: v.string(),
      sticks: v.optional(v.number()),
      stones: v.optional(v.number()),
      gold: v.optional(v.number()),
      items: v.optional(v.array(v.object({ itemType: v.string(), count: v.number() }))),
    },
    handler: (game: ItemInputsGame, now: number, args: { playerId: string; siteId: string; sticks?: number; stones?: number; gold?: number; items?: { itemType: string; count: number }[] }) => {
      const pId = parseGameId('players', args.playerId);
      const player: any = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      assertNotCrafting(player);
      const sites = (game.world as any).constructions ?? [];
      const site = sites.find((s: any) => s.id === args.siteId);
      if (!site) {
        throw new Error(st(st('Стройка не найдена')));
      }
      if (!isOnConstructionInteraction(player.position, site)) {
        throw new Error(st(st('Подойди к стройплощадке')));
      }
      const sticks = args.sticks ?? 0;
      const stones = args.stones ?? 0;
      const gold = args.gold ?? 0;
      for (const [label, n] of [[st(st('палок')), sticks], [st(st('камней')), stones], [st(st('золота')), gold]] as const) {
        if (!Number.isInteger(n) || n < 0) {
          throw new Error(st(st(st('Некорректное количество {label}')), { label }));
        }
      }
      const items = args.items ?? [];
      for (const it of items) {
        if (typeof it?.itemType !== 'string' || !it.itemType || !Number.isInteger(it.count) || it.count <= 0) {
          throw new Error(st(st('Некорректный предмет в items')));
        }
      }
      const moneyOffered = sticks + stones + gold > 0;
      if (!moneyOffered && items.length === 0) {
        throw new Error(st('Нечего вносить'));
      }
      // Просит больше, чем есть, — не отказ: заберём всё, что есть, и напишем об этом.
      // depositConstruction сам ограничит вклад наличием (available).
      const name = game.playerDescriptions?.get(pId)?.name ?? player.id;
      let res: Extract<ReturnType<typeof depositConstruction>, { ok: true }> | undefined;
      let lastMessage = '';
      if (moneyOffered) {
        const available = {
          sticks: totalItemCount(player.inventory, 'stick'),
          stones: totalItemCount(player.inventory, 'stone'),
          gold: Math.max(0, Math.floor(player.gold ?? 0)),
        };
        const r = depositConstruction(site, { id: player.id, name }, { sticks, stones, gold }, now, available);
        if (!r.ok) {
          throw new Error(r.error);
        }
        res = r;
        if (res.accepted.sticks > 0) {
          player.inventory = removeItemsFromInventory(player.inventory, 'stick', res.accepted.sticks).inventory;
        }
        if (res.accepted.stones > 0) {
          player.inventory = removeItemsFromInventory(player.inventory, 'stone', res.accepted.stones).inventory;
        }
        if (res.accepted.gold > 0) {
          player.gold = (player.gold ?? 0) - res.accepted.gold;
        }
        lastMessage = res.message;
        if ((game as any).logEvent) {
          (game as any).logEvent(now, player.id, 'build_deposit', {
            siteId: site.id,
            accepted: res.accepted,
            returned: res.returned,
            progressMs: site.progressMs,
            tax: res.tax,
          });
        }
      }
      // Предметные требования стройки (молотки/ножи/верёвки; владелец, 27.12.2026).
      if (items.length > 0) {
        const availableItems: Record<string, number> = {};
        for (const it of items) {
          // Молоток/нож может быть в руке (экипирован) — его тоже можно сдать стройке.
          availableItems[it.itemType] =
            totalItemCount(player.inventory, it.itemType) + equipmentItemCount(player.equipment, it.itemType);
        }
        const tres = depositConstructionTools(site, { id: player.id, name }, items, now, availableItems);
        if (!tres.ok) {
          throw new Error(tres.error);
        }
        for (const a of tres.accepted) {
          // Сначала списываем из инвентаря; остаток — снимаем с рук.
          let left = a.count;
          const fromInv = removeItemsFromInventory(player.inventory, a.itemType, left);
          player.inventory = fromInv.inventory;
          left -= fromInv.removed;
          if (left > 0 && player.equipment) {
            const fromEq = removeItemFromEquipment(player.equipment, a.itemType, left);
            player.equipment = fromEq.equipment as any;
            left -= fromEq.removed;
          }
        }
        lastMessage = lastMessage ? `${lastMessage} ${tres.message}` : tres.message;
        if ((game as any).logEvent) {
          (game as any).logEvent(now, player.id, 'build_deposit_tools', {
            siteId: site.id,
            items: tres.accepted,
            toolsDelivered: site.toolsDelivered ?? {},
            progressMs: site.progressMs,
            status: site.status,
          });
        }
      }
      player.activity = {
        description: lastMessage,
        emoji: '🏗',
        until: now + 6000,
      };
      // 10% принятого в стройку золота возвращается в городскую казну (палки/камни не облагаются).
      if (res && res.tax > 0) {
        const w = game.world as any;
        w.council = w.council ?? { gold: 0 };
        w.council.gold = (w.council.gold ?? 0) + res.tax;
        if ((game as any).logEvent) {
          (game as any).logEvent(now, 'system', 'treasury', {
            source: 'construction_gold_tax',
            siteId: site.id,
            playerId: player.id,
            goldAccepted: res.accepted.gold,
            amount: res.tax,
            treasuryGold: w.council.gold,
          });
        }
      }
      return null;
    },
  },
};

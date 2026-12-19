import { v } from 'convex/values';
import { getItemType } from './itemTypes';
import { playerId, parseGameId } from './ids';
import { sellFromInventory, buyFromGold, exchangeItems } from './shop';
import { distance } from '../util/geometry';
import { addItemsToInventory, removeItemsFromInventory, equipFromCell, unequipSlot, INVENTORY_SIZE } from './inventory';
import { EQUIPMENT_SLOTS } from './itemTypes';
import { enqueueTasks as appendTasks } from './playerQueue';
import type { PlayerTask } from './playerQueue';

const MAX_PICKUP_DISTANCE = 1.5;

const playerTask = v.union(
  v.object({ kind: v.literal('walk_to'), x: v.number(), y: v.number() }),
  v.object({ kind: v.literal('pick_up'), itemId: v.string() }),
  v.object({ kind: v.literal('trade'), objectId: v.string() }),
);

interface ItemInputsGame {
  world: {
    players: Map<any, any>;
    items: Array<{ id: string; type: string; position: { x: number; y: number }; count?: number }>;
    objects?: Array<{ id: string; kind: string; position: { x: number; y: number } }>;
    shops?: Array<{ id: string; stock: Array<{ itemType: string; count: number }> }>;
  };
  worldMap: { getZoneAt(x: number, y: number): { kind: string } | undefined };
  allocId: (type: any) => any;
}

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
      const count = item.count ?? 1;
      const res = addItemsToInventory(player.inventory, item.type, count);
      if (res.added === 0) {
        throw new Error('Инвентарь полон');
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
          throw new Error('Нет места, чтобы выбросить предмет');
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

      const amount = args.amount;
      if (!Number.isInteger(amount) || amount < 1) {
        throw new Error('Неверное количество');
      }
      if ((player.gold ?? 0) < amount) {
        throw new Error('Недостаточно золота');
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
        throw new Error('Нет места, чтобы выбросить монеты');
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
      const r = unequipSlot(player.equipment, player.inventory, args.slot as 'hat');
      if (!r.ok) {
        throw new Error(r.error);
      }
      player.equipment = r.equipment;
      player.inventory = r.inventory;
      return null;
    },
  },

  sellItem: {
    args: {
      playerId,
      itemType: v.string(),
      count: v.optional(v.number()),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; itemType: string; count?: number }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      const zone = game.worldMap.getZoneAt(player.position.x, player.position.y);
      if (zone?.kind !== 'shop') {
        throw new Error('Вы не в лавке');
      }
      const r = sellFromInventory(player.inventory, player.gold, args.itemType, args.count ?? 1);
      if (!r.ok) {
        throw new Error(r.error);
      }
      player.inventory = r.inventory;
      player.gold = r.gold;
      return null;
    },
  },

  buyItem: {
    args: {
      playerId,
      itemType: v.string(),
      count: v.optional(v.number()),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; itemType: string; count?: number }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      const zone = game.worldMap.getZoneAt(player.position.x, player.position.y);
      if (zone?.kind !== 'shop') {
        throw new Error('Вы не в лавке');
      }
      const r = buyFromGold(player.inventory, player.gold, args.itemType, args.count ?? 1);
      if (!r.ok) {
        throw new Error(r.error);
      }
      player.inventory = r.inventory;
      player.gold = r.gold;
      return null;
    },
  },

  exchange: {
    args: {
      playerId,
      lines: v.array(v.object({ itemType: v.string(), qty: v.number() })),
    },
    handler: (game: ItemInputsGame, _now: number, args: { playerId: string; lines: Array<{ itemType: string; qty: number }> }) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      const zone = game.worldMap.getZoneAt(player.position.x, player.position.y);
      if (zone?.kind !== 'shop') {
        throw new Error('Вы не в лавке');
      }
      const shop = game.world.shops?.[0];
      if (!shop) {
        throw new Error('Лавка не найдена');
      }
      const r = exchangeItems(player.inventory, player.gold, args.lines, shop.stock);
      if (!r.ok) {
        throw new Error(r.error);
      }
      player.inventory = r.inventory;
      player.gold = r.gold;
      shop.stock = r.stock;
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
      const obj = (game.world.objects ?? []).find((o) => o.id === args.objectId);
      if (!obj) {
        throw new Error(`Object not found: ${args.objectId}`);
      }
      if (obj.kind !== 'shop') {
        throw new Error('Это не лавка');
      }
      const zone = game.worldMap.getZoneAt(player.position.x, player.position.y);
      if (zone?.kind !== 'shop') {
        throw new Error('Вы не в лавке');
      }
      return null;
    },
  },
};

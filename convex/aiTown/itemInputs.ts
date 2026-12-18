import { v } from 'convex/values';
import { getItemType } from './itemTypes';
import { playerId, parseGameId } from './ids';
import { distance } from '../util/geometry';
import { addItemsToInventory, removeItemsFromInventory, equipFromCell, unequipSlot, INVENTORY_SIZE } from './inventory';
import { EQUIPMENT_SLOTS } from './itemTypes';

const MAX_PICKUP_DISTANCE = 1.5;

interface ItemInputsGame {
  world: {
    players: Map<any, any>;
    items: Array<{ id: string; type: string; position: { x: number; y: number } }>;
  };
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
      const res = addItemsToInventory(player.inventory, item.type, 1);
      if (res.added < 1) {
        throw new Error('Инвентарь полон');
      }
      player.inventory = res.inventory;
      const idx = game.world.items.findIndex((i) => i.id === args.itemId);
      game.world.items.splice(idx, 1);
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
      const res = removeItemsFromInventory(player.inventory, args.itemType, 1);
      if (res.removed < 1) {
        throw new Error(`Player doesn't have item: ${args.itemType}`);
      }
      player.inventory = res.inventory;
      game.world.items.push({
        id: game.allocId('items'),
        type: args.itemType,
        position: {
          x: Math.floor(player.position.x),
          y: Math.floor(player.position.y),
        },
      });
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
      });
      return null;
    },
  },
};

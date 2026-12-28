import { Infer, v } from 'convex/values';
import { inputHandler } from './inputHandler';
import { parseGameId, playerId } from './ids';
import {
  findLand,
  validateLandPurchase,
  validateHouseBuild,
  secondLandPurchaseBlock,
  createHouseSite,
  houseModelValidator,
  HOUSE_MODEL_IDS,
  type HouseModel,
  type Land,
} from './lands';
import { DEFAULT_HOUSE_FEATURES } from './house';
import { isLandsUnlocked } from './mechanics';
import type { Game } from './game';
import { st } from '../i18n/server';

/**
 * Покупка участков земли и строительство частных домов.
 *
 * `buyLand` — списывает золото игрока, добавляет 100% в казну,
 * назначает `ownerId` на участке.
 * `buildHouse` — создаёт стройку частного дома на купленном участке.
 */
export const landInputs = {
  buyLand: inputHandler({
    args: {
      playerId,
      landId: v.string(),
    },
    handler: (
      game: Game,
      now: number,
      args: { playerId: string; landId: string },
    ) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) throw new Error(st('Игрок {id} не найден', { id: args.playerId }));
      if (!isLandsUnlocked(game.world.unlockedMechanics)) {
        throw new Error(st('Участки и частные дома ещё не открыты голосованием'));
      }

      const lands = game.world.lands ?? [];
      game.world.lands = lands;
      const land = findLand(lands, args.landId);

      const chk = validateLandPurchase(land, args.landId, player.gold ?? 0);
      if (!chk.ok) throw new Error(chk.error);
      const secondBlock = secondLandPurchaseBlock(lands, game.world.constructions ?? [], pId);
      if (secondBlock) throw new Error(secondBlock);

      player.gold = (player.gold ?? 0) - chk.price;
      game.world.council = game.world.council ?? { gold: 0 };
      game.world.council.gold += chk.price;
      land!.ownerId = pId;
      player.activity = {
        description: st('Куплен участок {id}', { id: land!.id.toUpperCase() }),
        emoji: '🏞',
        until: now + 8000,
      };
      (game as any).logEvent?.(
        now,
        pId,
        'treasury',
        {
          source: 'land_sale',
          landId: land!.id,
          playerId: pId,
          amount: chk.price,
          treasuryGold: game.world.council.gold,
        },
      );
      return null;
    },
  }),

  buildHouse: inputHandler({
    args: {
      playerId,
      landId: v.string(),
      model: v.optional(v.string()),
    },
    handler: (
      game: Game,
      now: number,
      args: { playerId: string; landId: string; model?: string },
    ) => {
      const pId = parseGameId('players', args.playerId);
      const player = game.world.players.get(pId);
      if (!player) throw new Error(st('Игрок {id} не найден', { id: args.playerId }));
      if (!isLandsUnlocked(game.world.unlockedMechanics)) {
        throw new Error(st('Участки и частные дома ещё не открыты голосованием'));
      }

      const lands = game.world.lands ?? [];
      game.world.lands = lands;
      const land = findLand(lands, args.landId);

      const res = validateHouseBuild(land, args.landId, pId, args.model);
      if (!res.ok) throw new Error(res.error);

      game.world.constructions = game.world.constructions ?? [];
      if (game.world.constructions.some((s) => s.id === `house_${land!.id}`)) {
        throw new Error(st('Дом уже строится или построен'));
      }

      const site = createHouseSite(land!, res.model, pId);
      game.world.constructions.push(site);
      land!.house = {
        model: res.model,
        price: res.price,
        siteId: site.id,
        features: [...DEFAULT_HOUSE_FEATURES],
      };
      player.activity = {
        description: st('Строит дом на участке {id}', { id: land!.id.toUpperCase() }),
        emoji: '🏠',
        until: now + 8000,
      };
      return null;
    },
  }),
};

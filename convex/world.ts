import { ConvexError, v } from 'convex/values';
import { t, worldLang, type Locale } from './i18n';
import { stFor } from './i18n/server';
import { internalMutation, mutation, query, internalAction, internalQuery } from './_generated/server';
import { internal } from './_generated/api';
import { characters } from '../data/characters';
import { insertInput } from './aiTown/insertInput';
import { getRecipe, planExperiment, canStartCraft, canContinueCraft, findCapsuleCellByOutput, handToolOk, handToolMissingError, preferUpgradeRecipe, stationBlockingError } from './aiTown/crafting';
import { INVENTORY_SIZE, totalItemCount, equipmentItemCount } from './aiTown/inventory';
import { DEFAULT_NAME, ENGINE_ACTION_DURATION, WORLD_HEARTBEAT_INTERVAL } from './constants';
import { shouldStopInactiveWorld } from './aiTown/idlePolicy';
import { boardDef, boardsFor, isOnBoardActiveTile, boardApproachTile, isTownHallCompleted, installedBoardIds } from './aiTown/board';
import { depositConstruction, depositConstructionTools, isOnConstructionInteraction, constructionApproachTile, createTownHallSite, type ConstructionSite } from './aiTown/construction';
import {
  defaultLands,
  findLand,
  validateLandPurchase,
  validateHouseBuild,
  type Land,
  secondLandPurchaseBlock,
} from './aiTown/lands';
import { applyVote, validateVoteProposal, type VotingState } from './aiTown/voting';
import { isLandsUnlocked, mechanicsFromVoting, mergeMechanics } from './aiTown/mechanics';
import { isHomeCookingAvailable } from './aiTown/house';
import { appleTreeWalkTile } from './aiTown/apples';
import { FISHING_APPROACH } from '../data/zones';
import { fishingCooldownMessage } from './aiTown/fishing';
import { bestGatherTool, canGather, nodeApproach, nodeReady } from './aiTown/forage';
import { SHOP_APPROACH, SHOP_DEFS, shopDef } from './aiTown/shop';
import { playerId } from './aiTown/ids';
import { SerializedPlayer } from './aiTown/player';
import { kickEngine, startEngine, stopEngine } from './aiTown/main';
import { engineInsertInput } from './engine/abstractGame';
import { extractRecentPlayerLog } from './aiTown/playerRecent';
import { accountLoginFromToken } from './aiTown/account';
import type { PlayerTask } from './aiTown/playerQueue';
import { isMillRestored, millApproachTile } from './aiTown/millInputs';

export const defaultWorldStatus = query({
  handler: async (ctx) => {
    const worldStatus = await ctx.db
      .query('worldStatus')
      .filter((q) => q.eq(q.field('isDefault'), true))
      .first();
    return worldStatus;
  },
});

// Серверное время для клиентских игровых таймеров (24.12.2026): локальные часы игрока
// могут отставать/спешить (прогресс-бар 5-секундной работы показывал «15 с»).
// `nonce` клиент меняет по таймеру (раз в 30 с), чтобы Convex пересчитал запрос, а не отдал кэш.
export const serverNow = query({
  args: { nonce: v.optional(v.number()) },
  handler: async (_ctx, _args) => Date.now(),
});

export const heartbeatWorld = mutation({
  args: {
    worldId: v.id('worlds'),
  },
  handler: async (ctx, args) => {
    const worldStatus = await ctx.db
      .query('worldStatus')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .first();
    if (!worldStatus) {
      throw new Error(`Invalid world ID: ${args.worldId}`);
    }
    const now = Date.now();

    // Skip the update (and then potentially make the transaction readonly)
    // if it's been viewed sufficiently recently..
    if (!worldStatus.lastViewed || worldStatus.lastViewed < now - WORLD_HEARTBEAT_INTERVAL / 2) {
      await ctx.db.patch(worldStatus._id, {
        lastViewed: Math.max(worldStatus.lastViewed ?? now, now),
      });
    }

    // Restart inactive worlds, but leave worlds explicitly stopped by the developer alone.
    if (worldStatus.status === 'stoppedByDeveloper') {
      console.debug(`World ${worldStatus._id} is stopped by developer, not restarting.`);
    }
    if (worldStatus.status === 'inactive') {
      console.log(`Restarting inactive world ${worldStatus._id}...`);
      await ctx.db.patch(worldStatus._id, { status: 'running' });
      await startEngine(ctx, worldStatus.worldId);
    }
  },
});

// legacy, not scheduled: остановка по неактивности отключена (мир работает без
// наблюдателя). Экспорт оставлен, чтобы не ломать _generated/api типы.
export const stopInactiveWorlds = internalMutation({
  handler: async (ctx) => {
    const now = Date.now();
    const worlds = await ctx.db.query('worldStatus').collect();
    for (const worldStatus of worlds) {
      if (!shouldStopInactiveWorld(worldStatus, now)) {
        continue;
      }
      console.log(`Stopping inactive world ${worldStatus._id}`);
      await ctx.db.patch(worldStatus._id, { status: 'inactive' });
      await stopEngine(ctx, worldStatus.worldId);
    }
  },
});

// 26.12.2026 (OCC-шторм): раньше это была одна мутация, которая читала engines у всех
// running-миров. Шаг движка перезаписывает engine каждую секунду, поэтому мутация
// почти каждый запуск падала с OCC («System error executing job ... restart dead worlds»)
// и ретраилась. Теперь: query даёт снимок (OCC не участвует), action решает, а mutation
// вызывается только когда движок действительно мёртв (окно чтения крошечное).
export const worldsForRestartCheck = internalQuery({
  handler: async (ctx) => {
    const worlds = await ctx.db.query('worldStatus').collect();
    const out = [];
    for (const worldStatus of worlds) {
      if (worldStatus.status !== 'running') continue;
      const engine = await ctx.db.get(worldStatus.engineId);
      if (!engine) continue;
      out.push({
        worldId: worldStatus.worldId,
        engineId: worldStatus.engineId,
        currentTime: engine.currentTime ?? 0,
      });
    }
    return out;
  },
});

export const kickDeadWorld = internalMutation({
  args: { worldId: v.id('worlds') },
  handler: async (ctx, args) => {
    const worldStatus = await ctx.db
      .query('worldStatus')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .first();
    if (!worldStatus || worldStatus.status !== 'running') return;
    const engine = await ctx.db.get(worldStatus.engineId);
    if (!engine) return;
    const engineTimeout = Date.now() - ENGINE_ACTION_DURATION * 2;
    if (engine.currentTime && engine.currentTime < engineTimeout) {
      console.warn(`Restarting dead engine ${engine._id}...`);
      await kickEngine(ctx, worldStatus.worldId);
    }
  },
});

export const restartDeadWorlds = internalAction({
  handler: async (ctx) => {
    const now = Date.now();
    // Restart an engine if it hasn't run for 2x its action duration.
    const engineTimeout = now - ENGINE_ACTION_DURATION * 2;
    const engines = await ctx.runQuery(internal.world.worldsForRestartCheck, {});
    for (const e of engines) {
      if (e.currentTime && e.currentTime < engineTimeout) {
        await ctx.runMutation(internal.world.kickDeadWorld, { worldId: e.worldId });
      }
    }
  },
});

export function normalizeHumanName(raw: string, lang: Locale = 'ru'): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 20) {
    throw new ConvexError(stFor(lang, 'Недопустимое имя'));
  }
  // Reject control characters (U+0000–U+001F, U+007F, U+0080–U+009F) and newlines
  if (/[\x00-\x1F\x7F-\x85\x0A\x0D]/.test(trimmed)) {
    throw new ConvexError(stFor(lang, 'Недопустимое имя'));
  }
  return trimmed;
}

export const userStatus = query({
  args: {
    worldId: v.id('worlds'),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return args.token ?? DEFAULT_NAME;
  },
});

export const joinWorld = mutation({
  args: {
    worldId: v.id('worlds'),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // const identity = await ctx.auth.getUserIdentity();
    // if (!identity) {
    //   throw new ConvexError(`Not logged in`);
    // }
    const identity = args.token ?? DEFAULT_NAME;
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) {
      throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    }
    let name = DEFAULT_NAME;
    let profile: any;
    let preferredPlayerId: string | undefined;
    const acctLogin = accountLoginFromToken(identity);
    if (acctLogin) {
      const account = await (ctx.db as any)
        .query('playerAccounts')
        .withIndex('login', (q: any) => q.eq('login', acctLogin))
        .unique();
      if (!account) {
        throw new ConvexError(stFor(lang, 'Аккаунт не найден — войдите заново'));
      }
      if (account.sessionToken !== identity) {
        throw new ConvexError(stFor(lang, 'Сессия устарела — войдите заново'));
      }
      profile = account.profile ?? undefined;
      if (typeof account.name === 'string' && account.name.trim()) name = account.name;
      preferredPlayerId = typeof account.playerId === 'string' ? account.playerId : undefined;
      // На паузе движок не обработает join input: если аккаунт уже владеет персонажем,
      // перепривязываем его human-токен к текущей сессии сразу, чтобы вход работал без resume.
      if (preferredPlayerId) {
        const ws = await ctx.db
          .query('worldStatus')
          .withIndex('worldId', (q: any) => q.eq('worldId', world._id))
          .unique();
        if (ws && ws.status !== 'running') {
          const players = world.players as any[];
          const existing = players.find((p) => p.id === preferredPlayerId);
          if (existing && existing.human !== identity) {
            const updated = players.map((p) =>
              p.id === existing.id ? { ...p, human: identity } : p,
            );
            await ctx.db.patch(world._id, { players: updated } as any);
          }
        }
      }
    }
    return await insertInput(ctx, world._id, 'join', {
      name,
      character: characters[Math.floor(Math.random() * characters.length)].name,
      description: stFor(lang, stFor(lang, '{name} — живой игрок-человек в городке.'), { name }),
      tokenIdentifier: identity,
      ...(profile ? { profile } : {}),
      ...(preferredPlayerId ? { preferredPlayerId } : {}),
    });
  },
});

export const leaveWorld = mutation({
  args: {
    worldId: v.id('worlds'),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // const identity = await ctx.auth.getUserIdentity();
    // if (!identity) {
    //   throw new Error(`Not logged in`);
    // }
    const world = await ctx.db.get(args.worldId);
    if (!world) {
      throw new Error(`Invalid world ID: ${args.worldId}`);
    }
    const identity = args.token ?? DEFAULT_NAME;
    const existingPlayer = world.players.find((p: { human?: string }) => p.human === identity);
    if (!existingPlayer) {
      return;
    }
    await insertInput(ctx, world._id, 'leave', {
      playerId: existingPlayer.id,
    });
  },
});

function latestHumanPlayer(world: { players: { id: any; human?: string }[] }) {
  return [...world.players].reverse().find((p) => p.human !== undefined);
}

export const humanPickUpItem = mutation({
  args: { worldId: v.id('worlds'), itemId: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const item = (world.items ?? []).find((i: { id: string; position: { x: number; y: number } }) => i.id === args.itemId);
    if (!item) return null;
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: Math.floor(item.position.x), y: Math.floor(item.position.y) },
        { kind: 'pick_up', itemId: args.itemId },
      ],
    });
  },
});

export const humanPlantSeed = mutation({
  args: {
    worldId: v.id('worlds'),
    plotId: v.string(),
    seedType: v.optional(v.union(v.literal('wheat'), v.literal('flax'))),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const plot = (world as any).plots?.find((p: any) => p.id === args.plotId);
    if (!plot) throw new ConvexError(stFor(lang, 'Грядка не найдена'));
    if (plot.ownerId && plot.ownerId !== human.id) {
      throw new ConvexError(stFor(lang, 'Чужая грядка — сажать может только владелец'));
    }
    const inv = (human as any).inventory ?? [];
    const hasWheat = inv.some((c: any) => c?.itemType === 'wheat_seeds');
    const hasFlax = inv.some((c: any) => c?.itemType === 'flax_seeds');
    const seedType = args.seedType ?? (hasWheat ? 'wheat' : hasFlax ? 'flax' : undefined);
    if (!seedType) throw new ConvexError(stFor(lang, 'Нет семян пшеницы или льна'));
    if (seedType === 'wheat' && !hasWheat) throw new ConvexError(stFor(lang, 'Нет семян пшеницы'));
    if (seedType === 'flax' && !hasFlax) throw new ConvexError(stFor(lang, 'Нет семян льна'));
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: plot.x, y: plot.y },
        { kind: 'plant_seed', plotId: args.plotId, seedType },
      ],
    });
  },
});

export const humanWaterPlot = mutation({
  args: { worldId: v.id('worlds'), plotId: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const plot = (world as any).plots?.find((p: any) => p.id === args.plotId);
    if (!plot) throw new ConvexError(stFor(lang, 'Грядка не найдена'));
    if (plot.ownerId && plot.ownerId !== human.id) {
      throw new ConvexError(stFor(lang, 'Чужая грядка — поливать может только владелец'));
    }
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: plot.x, y: plot.y },
        { kind: 'water_plot', plotId: args.plotId },
      ],
    });
  },
});

export const humanHarvestPlot = mutation({
  args: { worldId: v.id('worlds'), plotId: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const plot = (world as any).plots?.find((p: any) => p.id === args.plotId);
    if (!plot) throw new ConvexError(stFor(lang, 'Грядка не найдена'));
    if (plot.ownerId && plot.ownerId !== human.id) {
      throw new ConvexError(stFor(lang, 'Чужой урожай — можно только украсть'));
    }
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: plot.x, y: plot.y },
        { kind: 'harvest_plot', plotId: args.plotId },
      ],
    });
  },
});

export const humanStealCrop = mutation({
  args: { worldId: v.id('worlds'), plotId: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const plot = (world as any).plots?.find((p: any) => p.id === args.plotId);
    if (!plot) throw new ConvexError(stFor(lang, 'Грядка не найдена'));
    if (!plot.ownerId) throw new ConvexError(stFor(lang, 'Это общая грядка — её не нужно красть'));
    if (plot.ownerId === human.id) throw new ConvexError(stFor(lang, 'Это твоя грядка — собери урожай сам'));
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: plot.x, y: plot.y },
        { kind: 'steal_crop', plotId: args.plotId },
      ],
    });
  },
});

export const humanPickApple = mutation({
  args: { worldId: v.id('worlds'), treeId: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const tree = ((world as any).appleTrees ?? []).find((t: any) => t.id === args.treeId);
    if (!tree) throw new ConvexError(stFor(lang, 'Яблоня не найдена'));
    if (tree.ownerId && tree.ownerId !== human.id) {
      throw new ConvexError(stFor(lang, 'Чужая яблоня — сорвать можно только украсть'));
    }
    if (tree.apples <= 0) throw new ConvexError(stFor(lang, 'На яблоне нет яблок'));
    const tile = appleTreeWalkTile(tree);
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: tile.x, y: tile.y },
        { kind: 'pick_apple', treeId: args.treeId },
      ],
    });
  },
});

export const humanStealApple = mutation({
  args: { worldId: v.id('worlds'), treeId: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const tree = ((world as any).appleTrees ?? []).find((t: any) => t.id === args.treeId);
    if (!tree) throw new ConvexError(stFor(lang, 'Яблоня не найдена'));
    if (!tree.ownerId) throw new ConvexError(stFor(lang, 'Это общая яблоня — сорви яблоко сам'));
    if (tree.ownerId === human.id) throw new ConvexError(stFor(lang, 'Это твоя яблоня — сорви яблоко сам'));
    if (tree.apples <= 0) throw new ConvexError(stFor(lang, 'На яблоне нет яблок'));
    const tile = appleTreeWalkTile(tree);
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: tile.x, y: tile.y },
        { kind: 'steal_apple', treeId: args.treeId },
      ],
    });
  },
});

export const humanApproachMill = mutation({
  args: { worldId: v.id('worlds'), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const tile = millApproachTile((human as any).position);
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [{ kind: 'walk_to', x: tile.x, y: tile.y }],
    });
  },
});

export const humanMillLoad = mutation({
  args: {
    worldId: v.id('worlds'),
    count: v.number(),
    token: v.optional(v.string()),
    itemType: v.optional(v.union(v.literal('wheat_seeds'), v.literal('stone'))),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    if (world.mill?.brokenAt != null) {
      throw new ConvexError(stFor(lang, 'Мельница сломана — её нужно восстановить на стройке'));
    }
    if (!isMillRestored(world)) throw new ConvexError(stFor(lang, 'Мельница ещё не восстановлена'));
    if (!Number.isInteger(args.count) || args.count <= 0) {
      if (args.itemType === 'stone') {
        throw new ConvexError(stFor(lang, 'Неверное количество камней'));
      }
      throw new ConvexError(stFor(lang, 'Неверное количество семян'));
    }
    if (args.itemType === 'stone') {
      const humanInv = (human as any).inventory ?? [];
      if (totalItemCount(humanInv, 'stone') < args.count) {
        throw new ConvexError(stFor(lang, 'Нет камней'));
      }
    }
    const tile = millApproachTile((human as any).position);
    const taskItem: PlayerTask = {
      kind: 'mill_load',
      count: args.count,
      ...(args.itemType !== undefined ? { itemType: args.itemType } : {}),
    };
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: tile.x, y: tile.y },
        taskItem,
      ],
    });
  },
});

export const humanMillTake = mutation({
  args: { worldId: v.id('worlds'), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    if (!isMillRestored(world)) throw new ConvexError(stFor(lang, 'Мельница ещё не восстановлена'));
    const tile = millApproachTile((human as any).position);
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: tile.x, y: tile.y },
        { kind: 'mill_take' },
      ],
    });
  },
});

export const humanMillSteal = mutation({
  args: { worldId: v.id('worlds'), ownerId: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    if (!isMillRestored(world)) throw new ConvexError(stFor(lang, 'Мельница ещё не восстановлена'));
    if (!args.ownerId) throw new ConvexError(stFor(lang, 'Не указан владелец муки'));
    if (args.ownerId === human.id) throw new ConvexError(stFor(lang, 'Нельзя украсть у самого себя'));
    const tile = millApproachTile((human as any).position);
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: tile.x, y: tile.y },
        { kind: 'mill_steal', ownerId: args.ownerId },
      ],
    });
  },
});

export const humanGatherNode = mutation({
  args: { worldId: v.id('worlds'), nodeId: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const node = (world as any).nodes?.find((n: any) => n.id === args.nodeId);
    if (!node) throw new ConvexError(stFor(lang, 'Здесь нечего добывать'));
    const cdUntil = (human as any).gatherCooldownUntil;
    if (typeof cdUntil === 'number' && cdUntil > Date.now()) {
      throw new ConvexError(stFor(lang, stFor(lang, 'Переведите дух: ещё {n} с'), { n: Math.ceil((cdUntil - Date.now()) / 1000) }));
    }
    const tool = bestGatherTool((human as any).equipment, node.kind);
    if (!canGather(node.kind, tool)) {
      throw new ConvexError(
        node.kind === 'rock'
          ? stFor(lang, 'Голыми руками камень не взять — нужна палка или молоток (в любой руке)')
          : stFor(lang, 'Нечем добывать'),
      );
    }
    if (!nodeReady(node, Date.now())) {
      throw new ConvexError(stFor(lang, 'Здесь всё уже собрано — подожди'));
    }
    const ap = nodeApproach(node.x, node.y);
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: ap.x, y: ap.y },
        { kind: 'gather_node', nodeId: args.nodeId },
      ],
    });
  },
});

export const humanFish = mutation({
  args: { worldId: v.id('worlds'), spotId: v.optional(v.string()), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    // Клик по рыбному месту с карты: сначала дойти до проходимого берега, затем рыбачить.
    // Если спот на КД — сразу сообщаем, не заставляя ждать похода.
    if (args.spotId) {
      const cd = fishingCooldownMessage((world as any).fishingSpots?.[args.spotId], Date.now());
      if (cd) throw new ConvexError(cd);
    }
    const approach = args.spotId ? FISHING_APPROACH[args.spotId] : undefined;
    const tasks: Array<{ kind: 'walk_to'; x: number; y: number } | { kind: 'fish' }> = approach
      ? [{ kind: 'walk_to', x: approach.x, y: approach.y }, { kind: 'fish' }]
      : [{ kind: 'fish' }];
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks,
    });
  },
});

export const humanCollectWater = mutation({
  args: { worldId: v.id('worlds'), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [{ kind: 'collect_water' }],
    });
  },
});

/** Подойти к стройке/ратуше: как у лавки — ставит walk_to к ближайшему свободному тайлу кольца. */
export const humanApproachConstruction = mutation({
  args: {
    worldId: v.id('worlds'),
    siteId: v.optional(v.string()),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const sites = ((world as any).constructions ?? [createTownHallSite()]) as ConstructionSite[];
    const site = args.siteId
      ? sites.find((s) => s.id === args.siteId)
      : sites.find((s) => s.id === 'town_hall') ?? sites[0];
    if (!site) throw new ConvexError(stFor(lang, 'Стройка не найдена'));
    const pos = (human as any).position;
    if (isOnConstructionInteraction(pos, site)) {
      return { ok: true, alreadyThere: true, tile: null };
    }
    const tile = constructionApproachTile(site, pos, site.status === 'completed');
    await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [{ kind: 'walk_to', x: tile.x, y: tile.y }],
    });
    return { ok: true, alreadyThere: false, tile };
  },
});

export const humanBuildDeposit = mutation({
  args: {
    worldId: v.id('worlds'),
    siteId: v.optional(v.string()),
    sticks: v.optional(v.number()),
    stones: v.optional(v.number()),
    gold: v.optional(v.number()),
    items: v.optional(v.array(v.object({ itemType: v.string(), count: v.number() }))),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const sites = ((world as any).constructions ??
      [createTownHallSite()]) as ConstructionSite[];
    const site = args.siteId
      ? sites.find((s) => s.id === args.siteId)
      : sites.find((s) => s.id === 'town_hall') ?? sites[0];
    if (!site) throw new ConvexError(stFor(lang, 'Стройка не найдена'));
    if (!isOnConstructionInteraction((human as any).position, site)) {
      throw new ConvexError(stFor(lang, 'Подойди к стройплощадке'));
    }
    const offered = {
      sticks: args.sticks ?? 0,
      stones: args.stones ?? 0,
      gold: args.gold ?? 0,
    };
    const countItem = (itemType: string): number => {
      let n = 0;
      for (const cell of ((human as any).inventory ?? []) as any[]) {
        if (cell && cell.itemType === itemType) n += cell.count ?? 0;
      }
      return n;
    };
    const available = {
      sticks: countItem('stick'),
      stones: countItem('stone'),
      gold: Math.max(0, Math.floor((human as any).gold ?? 0)),
    };
    // Предметные требования стройки (молотки/ножи/верёвки; владелец, 27.12.2026).
    const items = (args.items ?? []).filter(
      (it) => typeof it?.itemType === 'string' && it.itemType.length > 0 && Number.isInteger(it.count) && it.count > 0,
    );
    const moneyOffered = offered.sticks + offered.stones + offered.gold > 0;
    if (!moneyOffered && items.length === 0) throw new ConvexError(stFor(lang, 'Нечего вносить'));
    // Просит больше, чем есть, — забираем всё, что есть, остальное не трогаем.
    // Проверяем на копии: реальное состояние меняет движок через input buildDeposit.
    const clone = JSON.parse(JSON.stringify(site)) as ConstructionSite;
    let message = '';
    let accepted: { sticks: number; stones: number; gold: number } = { sticks: 0, stones: 0, gold: 0 };
    let returned: { sticks: number; stones: number; gold: number } = { sticks: 0, stones: 0, gold: 0 };
    if (moneyOffered) {
      const res = depositConstruction(
        clone,
        { id: human.id, name: stFor(lang, 'Игрок') },
        offered,
        Date.now(),
        available,
      );
      if (!res.ok) throw new ConvexError(res.error);
      accepted = res.accepted;
      returned = res.returned;
      message = res.message;
      await insertInput(ctx, args.worldId, 'buildDeposit', {
        playerId: human.id,
        siteId: site.id,
        sticks: offered.sticks,
        stones: offered.stones,
        gold: offered.gold,
      });
    }
    let itemsAccepted: { itemType: string; count: number }[] = [];
    if (items.length > 0) {
      const availItems: Record<string, number> = {};
      for (const it of items) {
        // Молоток/нож в руке тоже можно сдать стройке.
        availItems[it.itemType] =
          countItem(it.itemType) + equipmentItemCount((human as any).equipment, it.itemType);
      }
      const tres = depositConstructionTools(clone, { id: human.id, name: stFor(lang, 'Игрок') }, items, Date.now(), availItems);
      if (!tres.ok) throw new ConvexError(tres.error);
      itemsAccepted = tres.accepted;
      message = message ? `${message} ${tres.message}` : tres.message;
      await insertInput(ctx, args.worldId, 'buildDeposit', {
        playerId: human.id,
        siteId: site.id,
        items: itemsAccepted,
      });
    }
    return { ok: true, accepted, returned, message, itemsAccepted };
  },
});

export const humanBuyLand = mutation({
  args: {
    worldId: v.id('worlds'),
    landId: v.string(),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError('Invalid world ID: ' + args.worldId);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const sites = ((world as any).constructions ??
      [createTownHallSite()]) as ConstructionSite[];
    const site = sites.find((s) => s.id === 'town_hall') ?? sites[0];
    if (!site || !isOnConstructionInteraction((human as any).position, site)) {
      throw new ConvexError(stFor(lang, 'Подойди к ратуше'));
    }
    if (site.status !== 'completed') {
      throw new ConvexError(stFor(lang, 'Ратуша ещё не построена'));
    }
    const unlocked = mergeMechanics(
      ((world as any).unlockedMechanics ?? []) as any,
      mechanicsFromVoting((world as any).voting),
    );
    if (!isLandsUnlocked(unlocked)) {
      throw new ConvexError(stFor(lang, 'Участки и частные дома ещё не открыты голосованием'));
    }
    const storedLands = (world as any).lands;
    const lands = (Array.isArray(storedLands) && storedLands.length > 0 ? storedLands : defaultLands()) as Land[];
    const land = findLand(lands, args.landId);
    const chk = validateLandPurchase(land, args.landId, (human as any).gold ?? 0);
    if (!chk.ok) throw new ConvexError(chk.error);
    const secondBlock = secondLandPurchaseBlock(
      lands,
      ((world as any).constructions ?? []) as { id: string; status: string }[],
      human.id,
    );
    if (secondBlock) throw new ConvexError(secondBlock);
    await insertInput(ctx, args.worldId, 'buyLand', {
      playerId: human.id,
      landId: args.landId,
    });
    return { ok: true, price: chk.price };
  },
});

export const humanBuildHouse = mutation({
  args: {
    worldId: v.id('worlds'),
    landId: v.string(),
    model: v.optional(v.string()),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError('Invalid world ID: ' + args.worldId);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const sites = ((world as any).constructions ??
      [createTownHallSite()]) as ConstructionSite[];
    const site = sites.find((s) => s.id === 'town_hall') ?? sites[0];
    if (!site || !isOnConstructionInteraction((human as any).position, site)) {
      throw new ConvexError(stFor(lang, 'Подойди к ратуше'));
    }
    if (site.status !== 'completed') {
      throw new ConvexError(stFor(lang, 'Ратуша ещё не построена'));
    }
    const unlocked = mergeMechanics(
      ((world as any).unlockedMechanics ?? []) as any,
      mechanicsFromVoting((world as any).voting),
    );
    if (!isLandsUnlocked(unlocked)) {
      throw new ConvexError(stFor(lang, 'Участки и частные дома ещё не открыты голосованием'));
    }
    const storedLands = (world as any).lands;
    const lands = (Array.isArray(storedLands) && storedLands.length > 0 ? storedLands : defaultLands()) as Land[];
    const land = findLand(lands, args.landId);
    const chk = validateHouseBuild(land, args.landId, human.id, args.model);
    if (!chk.ok) throw new ConvexError(chk.error);
    await insertInput(ctx, args.worldId, 'buildHouse', {
      playerId: human.id,
      landId: args.landId,
      model: chk.model,
    });
    return { ok: true, model: chk.model, price: chk.price };
  },
});

export const humanVote = mutation({
  args: {
    worldId: v.id('worlds'),
    ballotId: v.string(),
    optionId: v.string(),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const sites = ((world as any).constructions ?? [createTownHallSite()]) as ConstructionSite[];
    const site = sites.find((s) => s.id === 'town_hall') ?? sites[0];
    if (!site || !isOnConstructionInteraction((human as any).position, site)) {
      throw new ConvexError(stFor(lang, 'Подойди к ратуше'));
    }
    const voting: VotingState = (world as any).voting ?? { enabled: false };
    const check = applyVote(voting, human.id, args.ballotId, args.optionId, Date.now());
    if (!check.ok) throw new ConvexError(check.error);
    await insertInput(ctx, args.worldId, 'vote', {
      playerId: human.id,
      ballotId: args.ballotId,
      optionId: args.optionId,
    });
    return { ok: true, optionLabel: check.optionLabel };
  },
});

/** Человек в ратуше сам запускает городское голосование (вопрос, 2–8 вариантов, таймер). */
export const humanStartVote = mutation({
  args: {
    worldId: v.id('worlds'),
    question: v.string(),
    options: v.array(v.string()),
    durationMs: v.optional(v.number()),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const sites = ((world as any).constructions ?? [createTownHallSite()]) as ConstructionSite[];
    const site = sites.find((s) => s.id === 'town_hall') ?? sites[0];
    if (!site || !isOnConstructionInteraction((human as any).position, site)) {
      throw new ConvexError(stFor(lang, 'Подойди к ратуше'));
    }
    if (site.status !== 'completed') throw new ConvexError(stFor(lang, 'Ратуша ещё не построена'));
    const proposal = validateVoteProposal(args.question, args.options, args.durationMs);
    if (!proposal.ok) throw new ConvexError(proposal.error);
    const voting: VotingState = (world as any).voting ?? { enabled: false };
    if (voting.ballot?.status === 'open') {
      throw new ConvexError(stFor(lang, 'Сейчас уже идёт голосование — дождись его завершения'));
    }
    await insertInput(ctx, args.worldId, 'startVote', {
      playerId: human.id,
      question: proposal.question,
      options: proposal.options,
      durationMs: proposal.durationMs,
    });
    return {
      ok: true,
      question: proposal.question,
      options: proposal.options,
      durationMs: proposal.durationMs,
    };
  },
});

/** Подойти к доске объявлений: как у лавки — walk_to к ближайшему активному тайлу доски. */
export const humanApproachBoard = mutation({
  args: {
    worldId: v.id('worlds'),
    boardId: v.optional(v.string()),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const townHallDone = isTownHallCompleted((world as any).constructions);
    const installed = installedBoardIds((world as any).constructions);
    const boards = boardsFor(townHallDone, installed);
    const def = args.boardId
      ? boards.find((b) => b.id === args.boardId)
      : boards[0];
    if (!def) throw new ConvexError(stFor(lang, 'Доска не найдена'));
    const pos = (human as any).position;
    if (isOnBoardActiveTile(pos, def)) {
      return { ok: true, alreadyThere: true, tile: null };
    }
    const tile = boardApproachTile(def, pos);
    await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [{ kind: 'walk_to', x: tile.x, y: tile.y }],
    });
    return { ok: true, alreadyThere: false, tile };
  },
});

export const humanPostNote = mutation({
  args: { worldId: v.id('worlds'), text: v.string(), boardId: v.optional(v.string()), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const installed = installedBoardIds((world as any).constructions);
    const townHallDone = isTownHallCompleted((world as any).constructions);
    if (args.boardId && !boardsFor(townHallDone, installed).some((b) => b.id === args.boardId && !b.staticText)) {
      throw new ConvexError(stFor(lang, 'Доска не найдена'));
    }
    const board = boardDef(args.boardId, installed);
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: board.approach.x, y: board.approach.y },
        { kind: 'post_note', text: args.text },
      ],
    });
  },
});

export const humanRemoveNote = mutation({
  args: { worldId: v.id('worlds'), noteId: v.string(), boardId: v.optional(v.string()), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    const installed = installedBoardIds((world as any).constructions);
    const townHallDone = isTownHallCompleted((world as any).constructions);
    if (args.boardId && !boardsFor(townHallDone, installed).some((b) => b.id === args.boardId && !b.staticText)) {
      throw new ConvexError(stFor(lang, 'Доска не найдена'));
    }
    const board = boardDef(args.boardId, installed);
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: board.approach.x, y: board.approach.y },
        { kind: 'remove_note', noteId: args.noteId },
      ],
    });
  },
});

export const humanTrade = mutation({
  args: { worldId: v.id('worlds'), token: v.optional(v.string()), shopId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    // Walk to the selected shop (default: the first one, Лавка).
    const def = (args.shopId ? shopDef(args.shopId) : undefined) ?? SHOP_DEFS[0];
    const shop = (world.objects ?? []).find((o: { kind: string; id: string }) => o.id === def.objectId);
    if (!shop) return null;
    return await insertInput(ctx, args.worldId, 'enqueueTasks', {
      playerId: human.id,
      tasks: [
        { kind: 'walk_to', x: def.approach.x, y: def.approach.y },
        { kind: 'trade', objectId: shop.id },
      ],
    });
  },
});

export const humanEat = mutation({
  args: { worldId: v.id('worlds'), itemType: v.optional(v.string()), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    return await insertInput(ctx, args.worldId, 'eat', {
      playerId: human.id,
      ...(args.itemType ? { itemType: args.itemType } : {}),
    });
  },
});

export const humanDropItem = mutation({
  args: { worldId: v.id('worlds'), itemType: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : undefined;
    if (!human) {
      const latest = latestHumanPlayer(world);
      if (!latest) throw new ConvexError('No human player in the world');
      return await insertInput(ctx, args.worldId, 'dropItem', { playerId: latest.id, itemType: args.itemType });
    }
    return await insertInput(ctx, args.worldId, 'dropItem', { playerId: human.id, itemType: args.itemType });
  },
});

export const humanDropGold = mutation({
  args: { worldId: v.id('worlds'), amount: v.number(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    return await insertInput(ctx, args.worldId, 'dropGold', { playerId: human.id, amount: args.amount });
  },
});

export const humanEquipItem = mutation({
  args: { worldId: v.id('worlds'), cellIndex: v.number(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : undefined;
    if (!human) {
      const latest = latestHumanPlayer(world);
      if (!latest) throw new ConvexError('No human player in the world');
      return await insertInput(ctx, args.worldId, 'equipItem', { playerId: latest.id, cellIndex: args.cellIndex });
    }
    return await insertInput(ctx, args.worldId, 'equipItem', { playerId: human.id, cellIndex: args.cellIndex });
  },
});

export const humanUnequipItem = mutation({
  args: { worldId: v.id('worlds'), slot: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : undefined;
    if (!human) {
      const latest = latestHumanPlayer(world);
      if (!latest) throw new ConvexError('No human player in the world');
      return await insertInput(ctx, args.worldId, 'unequipItem', { playerId: latest.id, slot: args.slot });
    }
    return await insertInput(ctx, args.worldId, 'unequipItem', { playerId: human.id, slot: args.slot });
  },
});

export const humanExchange = mutation({
  args: {
    worldId: v.id('worlds'),
    lines: v.array(v.object({ itemType: v.string(), qty: v.number() })),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    return await insertInput(ctx, args.worldId, 'exchange', { playerId: human.id, lines: args.lines });
  },
});

export const humanOpenTrade = mutation({
  args: {
    worldId: v.id('worlds'),
    targetId: v.string(),
    kind: v.optional(v.union(v.literal('trade'), v.literal('gift'))),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    return await insertInput(ctx, args.worldId, 'openTrade', { playerId: human.id, targetId: args.targetId, kind: args.kind });
  },
});

export const humanAcceptTradeInvite = mutation({
  args: { worldId: v.id('worlds'), inviteId: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    return await insertInput(ctx, args.worldId, 'acceptTradeInvite', { playerId: human.id, inviteId: args.inviteId });
  },
});

export const humanDeclineTradeInvite = mutation({
  args: { worldId: v.id('worlds'), inviteId: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    return await insertInput(ctx, args.worldId, 'declineTradeInvite', { playerId: human.id, inviteId: args.inviteId });
  },
});

export const humanSetTradeOffer = mutation({
  args: { worldId: v.id('worlds'), tradeId: v.string(), items: v.array(v.object({ itemType: v.string(), count: v.number() })), gold: v.number(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    return await insertInput(ctx, args.worldId, 'setTradeOffer', { playerId: human.id, tradeId: args.tradeId, items: args.items, gold: args.gold });
  },
});

export const humanConfirmTrade = mutation({
  args: { worldId: v.id('worlds'), tradeId: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    return await insertInput(ctx, args.worldId, 'confirmTrade', { playerId: human.id, tradeId: args.tradeId });
  },
});

export const humanCancelTrade = mutation({
  args: { worldId: v.id('worlds'), tradeId: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');
    return await insertInput(ctx, args.worldId, 'cancelTrade', { playerId: human.id, tradeId: args.tradeId });
  },
});

export const humanCraft = mutation({
  args: { worldId: v.id('worlds'), recipeId: v.string(), cellIndex: v.optional(v.number()), token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');

    // Validate recipe exists.
    const recipe = getRecipe(args.recipeId);
    if (!recipe) {
      throw new ConvexError(stFor(lang, 'Неизвестный рецепт'));
    }

    const anyHuman = human as any;
    if (anyHuman.pendingCraft) {
      throw new ConvexError(stFor(lang, 'Вы заняты крафтом'));
    }
    if (anyHuman.pendingWork) {
      throw new ConvexError(stFor(lang, 'Вы заняты'));
    }

    // Resolve the recipe actually used: an existing capsule (by cellIndex or by output, so full/upgrade
    // variants continue each other) or, for a new craft, the upgrade-first variant.
    let effective = recipe;
    let isContinue = false;
    if (args.cellIndex != null) {
      if (args.cellIndex < 0 || args.cellIndex >= INVENTORY_SIZE) {
        throw new ConvexError(stFor(lang, 'Неверный индекс клетки'));
      }
      const inv = anyHuman.inventory ?? [];
      const cellItem = inv[args.cellIndex];
      const cellRecipe = cellItem?.capsule ? getRecipe(cellItem.capsule.recipeId) : undefined;
      if (!cellItem || !cellItem.capsule || !cellRecipe || cellRecipe.output !== recipe.output) {
        throw new ConvexError(stFor(lang, 'В этой клетке нет заготовки этого рецепта'));
      }
      effective = cellRecipe;
      isContinue = true;
    } else {
      const inv = anyHuman.inventory ?? [];
      const idx = findCapsuleCellByOutput(inv, recipe.output);
      if (idx >= 0) {
        const foundCap = inv[idx]?.capsule;
        const foundRecipe = foundCap ? getRecipe(foundCap.recipeId) : undefined;
        if (foundRecipe) {
          effective = foundRecipe;
          isContinue = true;
        }
      } else {
        effective = preferUpgradeRecipe(recipe, inv);
        if (!((anyHuman.knownRecipes ?? []) as string[]).includes(effective.id)) {
          throw new ConvexError(stFor(lang, 'Рецепт неизвестен — попробуй поэкспериментировать'));
        }
      }
    }

    // Station check (same rule as engine): campfire recipes need the player within cookRadius
    // or in the owner's house zone with kitchen (faster).
    const homeCook = isHomeCookingAvailable(world as any, human.id, anyHuman.position);
    const stationErr = stationBlockingError(effective, anyHuman.position, homeCook);
    if (stationErr) {
      throw new ConvexError(stationErr);
    }
    // Tool checks before inserting the input, so the UI shows the reason instead of a silent no-op.
    if (!handToolOk(effective, anyHuman.equipment ?? {})) {
      throw new ConvexError(handToolMissingError(effective));
    }
    const check = isContinue
      ? canContinueCraft(anyHuman.equipment ?? {}, effective)
      : canStartCraft(anyHuman.inventory ?? [], anyHuman.equipment ?? {}, effective);
    if (!check.ok) {
      throw new ConvexError(check.error);
    }

    return await insertInput(ctx, args.worldId, 'craft', { playerId: human.id, recipeId: args.recipeId, cellIndex: args.cellIndex });
  },
});

export const humanExperiment = mutation({
  args: {
    worldId: v.id('worlds'),
    items: v.array(v.object({ itemType: v.string(), count: v.number() })),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) throw new ConvexError(`Invalid world ID: ${args.worldId}`);
    const human = args.token
      ? world.players.find((p) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) throw new ConvexError('No human player in the world');

    // Synchronous precheck so the panel can show the exact hint/error message immediately
    // (engine-side handler errors never reach the UI). The engine handler repeats the same check.
    if (!args.items || args.items.length === 0 || args.items.some((it) => !Number.isInteger(it.count) || it.count <= 0)) {
      throw new ConvexError(stFor(lang, 'Некорректные материалы'));
    }
    const homeCook = isHomeCookingAvailable(world as any, human.id, (human as any).position);
    const plan = planExperiment(args.items, ((human as any).inventory ?? []) as any, ((human as any).equipment ?? {}) as any, (human as any).position, homeCook, lang, ((human as any).knownRecipes ?? []) as string[]);
    if (!plan.ok) {
      throw new ConvexError(plan.message);
    }
    // Re-check requirements (tool grade, base item, inventory space) so the UI shows the
    // message instead of a silent engine-side no-op.
    const r = canStartCraft(((human as any).inventory ?? []) as any, ((human as any).equipment ?? {}) as any, plan.recipe);
    if (!r.ok) {
      throw new ConvexError(r.error);
    }

    return await insertInput(ctx, args.worldId, 'experiment', {
      playerId: human.id,
      items: args.items,
    });
  },
});

export const humanSetName = mutation({
  args: { worldId: v.id('worlds'), token: v.optional(v.string()), name: v.string() },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    const lang = worldLang(world);
    if (!world) {
      throw new ConvexError('Invalid world ID');
    }
    const human = args.token
      ? world.players.find((p: { human?: string }) => p.human === args.token)
      : latestHumanPlayer(world);
    if (!human) {
      throw new ConvexError('No human player in the world');
    }
    const name = normalizeHumanName(args.name, lang);
    const description = stFor(lang, stFor(lang, '{name} — живой игрок-человек в городке.'), { name });
    const descRow = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .filter((q) => q.eq(q.field('playerId'), human.id))
      .first();
    if (descRow) {
      await ctx.db.patch(descRow._id, { name, description });
    } else {
      await ctx.db.insert('playerDescriptions', {
        worldId: args.worldId,
        playerId: human.id,
        name,
        description,
        character: '',
      });
    }
    // Если игрок вошёл по логину — сохраняем имя в аккаунте, оно вернётся при следующем входе.
    const acctLogin = accountLoginFromToken((human as any).human);
    if (acctLogin) {
      const account = await (ctx.db as any)
        .query('playerAccounts')
        .withIndex('login', (q: any) => q.eq('login', acctLogin))
        .unique();
      if (account) {
        await ctx.db.patch(account._id, { name, updatedAt: Date.now() } as any);
      }
    }
    return name;
  },
});

/**
 * Сменить язык мира. Разрешено только при остановленном движке: язык меняют
 * между прогонами, чтобы один прогон шёл целиком на одном языке.
 */

/** Locale of a world ('ru' | 'en') — for actions that cannot read the db directly. */
export const worldLocale = internalQuery({
  args: { worldId: v.id('worlds') },
  handler: async (ctx, args): Promise<'ru' | 'en'> => {
    const world = await ctx.db.get(args.worldId);
    return worldLang(world);
  },
});

export const humanSetLocale = mutation({
  args: { worldId: v.id('worlds'), locale: v.union(v.literal('ru'), v.literal('en')) },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) {
      throw new ConvexError('Invalid world ID');
    }
    const worldStatus = await ctx.db
      .query('worldStatus')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .unique();
    const currentLocale = (world as { locale?: string }).locale === 'en' ? 'en' : 'ru';
    if (worldStatus?.status === 'running') {
      throw new ConvexError(t(currentLocale, 'server.locale.lockedWhileRunning'));
    }
    await ctx.db.patch(args.worldId, { locale: args.locale } as any);
    return args.locale;
  },
});

export const CLIENT_INPUT_NAMES: ReadonlySet<string> = new Set([
  'acceptInvite',
  'leaveConversation',
  'moveTo',
  'rejectInvite',
  'startConversation',
  'startTyping',
]);

/**
 * Throw if *name* is not callable from the browser.
 */
export function assertClientInputName(name: string): void {
  if (!CLIENT_INPUT_NAMES.has(name)) {
    throw new ConvexError(`Input ${name} is not allowed from the client`);
  }
}

export const sendWorldInput = mutation({
  args: {
    engineId: v.id('engines'),
    name: v.string(),
    args: v.any(),
  },
  handler: async (ctx, args) => {
    // const identity = await ctx.auth.getUserIdentity();
    // if (!identity) {
    //   throw new Error(`Not logged in`);
    // }
    assertClientInputName(args.name);
    return await engineInsertInput(ctx, args.engineId, args.name as any, args.args);
  },
});

export const worldState = query({
  args: {
    worldId: v.id('worlds'),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) {
      throw new Error(`Invalid world ID: ${args.worldId}`);
    }
    const worldStatus = await ctx.db
      .query('worldStatus')
      .withIndex('worldId', (q) => q.eq('worldId', world._id))
      .unique();
    if (!worldStatus) {
      throw new Error(`Invalid world status ID: ${world._id}`);
    }
    const engine = await ctx.db.get(worldStatus.engineId);
    if (!engine) {
      throw new Error(`Invalid engine ID: ${worldStatus.engineId}`);
    }
    return { world, engine };
  },
});

export const gameDescriptions = query({
  args: {
    worldId: v.id('worlds'),
  },
  handler: async (ctx, args) => {
    const playerDescriptions = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .collect();
    const agentDescriptions = await ctx.db
      .query('agentDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .collect();
    const worldMap = await ctx.db
      .query('maps')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .first();
    if (!worldMap) {
      throw new Error(`No map for world: ${args.worldId}`);
    }
    return { worldMap, playerDescriptions, agentDescriptions };
  },
});

// Last 5 thoughts/actions for the character panel. Reads the recent decision
// events (the only place where record_thought text is persisted) and projects
// the valid actions of each plan into a compact feed.
export const playerRecent = query({
  args: {
    worldId: v.id('worlds'),
    playerId,
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const events = await ctx.db
      .query('events')
      .withIndex('by_world_time', (q) => q.eq('worldId', args.worldId))
      .order('desc')
      .take(1200);
    const limit = Math.min(Math.max(Math.floor(args.limit ?? 5), 1), 10);
    // Имена игроков для ленты: «говорит с Гриша», а не «говорит с p:51».
    const descriptions = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .collect();
    const names: Record<string, string> = {};
    for (const d of descriptions) names[d.playerId] = d.name;
    const world = await ctx.db.get(args.worldId);
    return extractRecentPlayerLog(events, args.playerId, limit, names, worldLang(world));
  },
});

export const previousConversation = query({
  args: {
    worldId: v.id('worlds'),
    playerId,
  },
  handler: async (ctx, args) => {
    // Walk the player's history in descending order, looking for a nonempty
    // conversation.
    const members = ctx.db
      .query('participatedTogether')
      .withIndex('playerHistory', (q) => q.eq('worldId', args.worldId).eq('player1', args.playerId))
      .order('desc');

    for await (const member of members) {
      const conversation = await ctx.db
        .query('archivedConversations')
        .withIndex('worldId', (q) => q.eq('worldId', args.worldId).eq('id', member.conversationId))
        .unique();
      if (!conversation) {
        throw new Error(`Invalid conversation ID: ${member.conversationId}`);
      }
      if (conversation.numMessages > 0) {
        return conversation;
      }
    }
    return null;
  },
});

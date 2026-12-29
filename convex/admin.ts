import { v } from 'convex/values';
import { mutation } from './_generated/server';
import { internal } from './_generated/api';
import { insertInput } from './aiTown/insertInput';
import * as gentleMap from '../data/gentle';
import { ZONES } from '../data/zones';
import { SHOP_DEFS, initialShopStock } from './aiTown/shop';
import { GATHER_NODES } from './aiTown/forage';
import { ensureAppleTrees } from './aiTown/apples';
import { HOUSE_PRICES, houseConstructionDurationMs, houseFootprintForLand, houseSiteDisplayName } from './aiTown/lands';
import { ensurePrivateGardenPlots } from './aiTown/house';
import { hashAccountPin, profileFromPlayer, validateAccountLogin, validateAccountPin } from './aiTown/account';
import { HUNGER_MAX } from './constants';
import { closeBallot, createBallot, createCityNameBallot, emptyVoting, VOTE_QUESTION_MAX, type VotingState } from './aiTown/voting';
import { appendNews, createNewsItem, mechanicUnlockedNewsText, NEWS_MAX_TEXT } from './aiTown/news';
import { constructionAcceptedTotals, constructionPayableValue, CONSTRUCTION_STICK_VALUE, CONSTRUCTION_STONE_VALUE } from './aiTown/construction';
import { defaultLands } from './aiTown/lands';
import { mechanicsFromVoting, mergeMechanics, inferMechanicFromLabel } from './aiTown/mechanics';
import { Descriptions, DescriptionsEn } from '../data/characters';
import { processBallotResult } from './aiTown/mechanicCycleTick';

// Local sandbox helper: stop the engine and wipe every table except the
// embeddings cache. Run `convex run init` afterwards to build a fresh world.
export const resetWorld = mutation({
  handler: async (ctx) => {
    const ws = await ctx.db.query('worldStatus').first();
    if (ws) {
      const engine = await ctx.db.get(ws.engineId);
      if (engine?.running) {
        await ctx.db.patch(ws.engineId, {
          running: false,
          generationNumber: engine.generationNumber + 1,
        });
      }
    }
    await ctx.runMutation(internal.testing.wipeAllTables, {});
    return 'wipe scheduled; run init next';
  },
});

// One-off helper for the local sandbox: update agent/player descriptions
// in place (the world was created from the original English characters.ts).
export const updateProfiles = mutation({
  args: {
    updates: v.array(
      v.object({
        oldName: v.string(),
        name: v.string(),
        identity: v.string(),
        plan: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const world = await ctx.db.query('worlds').first();
    if (!world) {
      throw new Error('No world');
    }
    const pds = await ctx.db.query('playerDescriptions').collect();
    const ads = await ctx.db.query('agentDescriptions').collect();
    const updated: string[] = [];
    for (const u of args.updates) {
      const pd = pds.find((p) => p.name === u.oldName);
      if (!pd) {
        continue;
      }
      await ctx.db.patch(pd._id, { name: u.name, description: u.identity });
      const player = world.players.find((p) => p.id === pd.playerId);
      const agent = player && world.agents.find((a) => a.playerId === pd.playerId);
      const ad = agent && ads.find((a) => a.agentId === agent.id);
      if (ad) {
        await ctx.db.patch(ad._id, { identity: u.identity, plan: u.plan });
      }
      updated.push(u.name);
    }
    return updated;
  },
});

// Local sandbox helper: spawn ground items through the normal spawnItem
// input (the same path `init` seeds STARTER_ITEMS with). Handy for stacking
// and pick-up tests: `convex run admin:spawnItems '{"items":[...]}'`.
export const spawnItems = mutation({
  args: {
    items: v.array(
      v.object({
        itemType: v.string(),
        position: v.object({ x: v.number(), y: v.number() }),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const ws = await ctx.db.query('worldStatus').first();
    if (!ws) {
      throw new Error('No world');
    }
    for (const item of args.items) {
      await insertInput(ctx, ws.worldId, 'spawnItem', item);
    }
    return `scheduled ${args.items.length} spawnItem inputs`;
  },
});

// Local sandbox helper: give items straight into pockets of the current world.
// `convex run admin:grantItems '{"target":"npcs","itemType":"gem","count":2}'`.
export const grantItems = mutation({
  args: {
    target: v.union(v.literal('npcs'), v.literal('humans')),
    itemType: v.string(),
    count: v.number(),
    // Optional: grant to one concrete player only (e.g. a refund for one NPC).
    playerId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const ws = await ctx.db.query('worldStatus').first();
    if (!ws) {
      throw new Error('No world');
    }
    const world = (await ctx.db.get(ws.worldId)) as any;
    const players: any[] = world?.players ?? [];
    const targets = args.playerId
      ? players.filter((p) => p.id === args.playerId)
      : players.filter((p) => (args.target === 'humans' ? !!p.human : !p.human));
    for (const p of targets) {
      await insertInput(ctx, ws.worldId, 'grantItem', {
        playerId: p.id,
        itemType: args.itemType,
        count: args.count,
      });
    }
    return `scheduled grantItem(${args.itemType} x${args.count}) for ${targets.length} ${args.target}`;
  },
});

// Local sandbox helper: give gold straight into pockets of the current world.
// `convex run admin:grantGold '{"target":"npcs","amount":132}'`.
export const grantGold = mutation({
  args: {
    target: v.union(v.literal('npcs'), v.literal('humans')),
    amount: v.number(),
    playerId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const ws = await ctx.db.query('worldStatus').first();
    if (!ws) {
      throw new Error('No world');
    }
    const world = (await ctx.db.get(ws.worldId)) as any;
    const players: any[] = world?.players ?? [];
    const targets = args.playerId
      ? players.filter((p) => p.id === args.playerId)
      : players.filter((p) => (args.target === 'humans' ? !!p.human : !p.human));
    for (const p of targets) {
      await insertInput(ctx, ws.worldId, 'grantGold', {
        playerId: p.id,
        amount: args.amount,
      });
    }
    return `scheduled grantGold(${args.amount}) for ${targets.length} ${args.target}`;
  },
});

// Local sandbox helper: refresh the default world's map document from data/gentle.js
// (bgTiles/objectTiles/animatedSprites/zones) WITHOUT wiping the world. Run `convex dev --once`
// after editing data/gentle.js, then `convex run admin:refreshMap`; clients pick it up on reload.
export const refreshMap = mutation({
  handler: async (ctx) => {
    const ws = await ctx.db.query('worldStatus').first();
    if (!ws) throw new Error('No default world');
    const maps = await ctx.db
      .query('maps')
      .withIndex('worldId', (q) => q.eq('worldId', ws.worldId))
      .collect();
    if (maps.length === 0) throw new Error('No map document for world');
    for (const m of maps) {
      await ctx.db.patch(m._id, {
        width: gentleMap.mapwidth,
        height: gentleMap.mapheight,
        tileSetUrl: gentleMap.tilesetpath,
        tileSetDimX: gentleMap.tilesetpxw,
        tileSetDimY: gentleMap.tilesetpxh,
        tileDim: gentleMap.tiledim,
        bgTiles: gentleMap.bgtiles as any,
        objectTiles: gentleMap.objmap as any,
        animatedSprites: gentleMap.animatedsprites as any,
        zones: ZONES as any,
      });
    }
    return 'map refreshed';
  },
});

// One-off/idempotent helper (25.12.2026): применить план яблонь к живому миру на паузе:
// убрать пустые третьи личные грядки, добавить публичную и личные яблони завершённым домам.
// Run with engine stopped: testing:stop -> admin:applyAppleTrees -> проверка -> testing:resume.
export const applyAppleTrees = mutation({
  handler: async (ctx) => {
    const world = await pausedWorld(ctx);
    const plots: any[] = [];
    let removedPlots = 0;
    for (const p of (world.plots ?? []) as any[]) {
      const retired = /^garden_p\d+_3$/.test(p.id);
      if (retired && p.plantedAt === undefined && p.readyAt === undefined) {
        removedPlots += 1;
        continue;
      }
      plots.push(p);
    }
    const state: any = {
      lands: world.lands ?? [],
      constructions: world.constructions ?? [],
      appleTrees: [...((world.appleTrees ?? []) as any[])],
    };
    const addedTrees = ensureAppleTrees(state);
    await ctx.db.patch(world._id, { plots, appleTrees: state.appleTrees });
    return `apple trees applied: removedPlots=${removedPlots}, addedTrees=${addedTrees}, totalTrees=${state.appleTrees.length}`;
  },
});

// Подготовка мира к осмотру яблонь (25.12.2026, временный помощник владельца):
// без NPC-«болванчиков» (agents=[] и в players остаются только люди), все 7 участков
// с завершёнными домами (владелец — человек), все постройки completed, яблони/грядки
// достраиваются идемпотентно. Только на паузе: testing:stop -> prepareAppleInspection -> testing:resume.
export const prepareAppleInspection = mutation({
  args: { ownerId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const world = await pausedWorld(ctx);
    const players = [...((world.players ?? []) as any[])];
    const human =
      players.find((p) => p.human && (!args.ownerId || p.id === args.ownerId)) ??
      players.find((p) => p.human) ??
      players.find((p) => p.id === args.ownerId);
    if (!human) throw new Error('В мире нет человека — укажи ownerId существующего игрока');
    const ownerId = args.ownerId ?? human.id;
    const keptPlayers = players.filter((p) => p.id === ownerId || !!p.human);
    const knownOwner = keptPlayers.find((p) => p.id === ownerId);
    if (!knownOwner) throw new Error(`Игрок ${ownerId} не найден среди людей`);

    const existingConstructions = [...((world.constructions ?? []) as any[])];
    const completedHouseSample =
      existingConstructions.find((c) => c.id === 'house_p4' && c.kind === 'house') ??
      existingConstructions.find((c) => c.kind === 'house');
    const now = Date.now();
    const lands = [...((world.lands ?? []) as any[])].map((l) => {
      const model = l.house?.model ?? 'cottage';
      const price = HOUSE_PRICES[model as keyof typeof HOUSE_PRICES] ?? HOUSE_PRICES.cottage;
      return {
        ...l,
        ownerId,
        house: {
          model,
          price,
          siteId: `house_${l.id}`,
          features: l.house?.features ?? ['kitchen', 'garden'],
        },
      };
    });
    const constructions = [...existingConstructions];
    for (const land of lands) {
      const id = `house_${land.id}`;
      const footprint = houseFootprintForLand(land);
      const model = land.house.model;
      const price = HOUSE_PRICES[model as keyof typeof HOUSE_PRICES] ?? HOUSE_PRICES.cottage;
      const durationMs = houseConstructionDurationMs(price);
      const existing = constructions.find((c) => c.id === id);
      if (existing) {
        existing.ownerId = ownerId;
        existing.x = footprint.x;
        existing.y = footprint.y;
        existing.cost = price;
        existing.durationMs = durationMs;
        existing.status = 'completed';
        existing.progressMs = durationMs;
        existing.completedAt = existing.completedAt ?? now;
        existing.lastTickAt = now;
        continue;
      }
      constructions.push({
        ...(completedHouseSample ?? {}),
        id,
        kind: 'house',
        name: houseSiteDisplayName({ id, kind: 'house' }),
        ownerId,
        x: footprint.x,
        y: footprint.y,
        width: 4,
        height: 4,
        status: 'completed',
        cost: price,
        durationMs,
        progressMs: durationMs,
        carryMs: 0,
        storage: { gold: 0, sticks: 0, stones: 0 },
        contributions: [],
        treasuryTaxGold: 0,
        startedAt: now - durationMs,
        completedAt: now,
        lastTickAt: now,
      });
    }
    for (const c of constructions) {
      if (c.status !== 'completed') {
        c.status = 'completed';
        c.progressMs = c.durationMs ?? c.progressMs ?? 0;
        c.storage = { gold: 0, sticks: 0, stones: 0 };
        c.completedAt = c.completedAt ?? now;
        c.lastTickAt = now;
      }
    }
    const state: any = {
      lands,
      constructions,
      plots: [...((world.plots ?? []) as any[])],
      appleTrees: [...((world.appleTrees ?? []) as any[])],
    };
    ensurePrivateGardenPlots(state);
    ensureAppleTrees(state);
    await ctx.db.patch(world._id, {
      players: keptPlayers,
      agents: [],
      conversations: [],
      trades: [],
      tradeInvites: [],
      lands,
      constructions,
      plots: state.plots,
      appleTrees: state.appleTrees,
    });
    return `inspection world: players=${keptPlayers.length}, agents=0, constructions=${constructions.length}, appleTrees=${state.appleTrees.length}, plots=${state.plots.length}`;
  },
});

// One-off/idempotent helper (23.12.2026, обновлён 25.12.2026): apply the current planned
// private-garden layout to live world data. House footprints/zones are code-driven
// (HOUSE_FOOTPRINT_POS / houseZoneRect / PRIVATE_GARDEN_LAYOUT); this only moves existing
// p4 garden plots (with their crops) to the planned cells. 25.12.2026: обе грядки p4
// опущены на 1 тайл вниз — (32,2) и (32,4), чтобы прогресс верхней не уходил за экран.
// Run with engine stopped: admin:applyPlannedLayout.
export const applyPlannedLayout = mutation({
  handler: async (ctx) => {
    const ws = await ctx.db.query('worldStatus').first();
    if (!ws) throw new Error('No default world');
    if (ws.status !== 'stoppedByDeveloper') {
      throw new Error('Stop the world first: convex run testing:stop');
    }
    const world = await ctx.db.get(ws.worldId);
    if (!world) throw new Error('World not found');
    const target: Record<string, { x: number; y: number }> = {
      garden_p4_1: { x: 32, y: 2 },
      garden_p4_2: { x: 32, y: 4 },
    };
    const plots = ((world.plots ?? []) as any[]).map((p) => {
      const t = target[p.id];
      return t ? { ...p, x: t.x, y: t.y } : p;
    });
    await ctx.db.patch(world._id, { plots });
    return `planned layout applied: p4 gardens ${JSON.stringify(target)}`;
  },
});

// One-off helper (23.12.2026): move p4 «Северный исток» 2 tiles left (x28→26) closer
// to the water and move its personal garden beds to x=32, y0..2 (right of the house).
// Run with engine stopped: testing:stop → admin:relocateP4House → admin:refreshMap → testing:resume.
export const relocateP4House = mutation({
  handler: async (ctx) => {
    const ws = await ctx.db.query('worldStatus').first();
    if (!ws) throw new Error('No default world');
    if (ws.status !== 'stoppedByDeveloper') {
      throw new Error('Stop the world first: convex run testing:stop');
    }
    const world = await ctx.db.get(ws.worldId);
    if (!world) throw new Error('World not found');
    const lands = [...((world.lands ?? []) as any[])];
    const p4 = lands.find((l) => l.id === 'p4');
    if (!p4) throw new Error('Land p4 not found');
    p4.x = 26;
    const constructions = [...((world.constructions ?? []) as any[])];
    const site = constructions.find((c) => c.id === 'house_p4');
    if (!site) throw new Error('Construction house_p4 not found');
    site.x = 26;
    const plots = ((world.plots ?? []) as any[]).map((p) => {
      const m = /^garden_p4_([1-3])$/.exec(p.id);
      if (!m) return p;
      return { ...p, x: 32, y: Number(m[1]) - 1 };
    });
    await ctx.db.patch(world._id, { lands, constructions, plots });
    return 'relocated p4: land x=26, house_p4 x=26, garden_p4_1..3 -> x=32 y=0..2';
  },
});

// Local sandbox helper: make sure the default world has every shop from SHOP_DEFS
// (objects + shops with per-shop assortment/zoneId/stock). Keeps existing stock counts.
export const refreshShops = mutation({
  handler: async (ctx) => {
    const ws = await ctx.db.query('worldStatus').first();
    if (!ws) throw new Error('No default world');
    const world = await ctx.db.get(ws.worldId);
    if (!world) throw new Error('World not found');
    const objects = [...((world.objects ?? []) as any[])];
    for (const d of SHOP_DEFS) {
      const ex = objects.find((o) => o.id === d.objectId);
      if (ex) { ex.kind = 'shop'; ex.position = d.position; }
      else objects.push({ id: d.objectId, kind: 'shop', position: d.position });
    }
    const shops = [...((world.shops ?? []) as any[])];
    for (const d of SHOP_DEFS) {
      const ex = shops.find((sh) => sh.id === d.id);
      if (ex) {
        ex.name = d.name; ex.zoneId = d.zoneId; ex.position = d.position;
        // ensure every lot has a stock entry (keep existing counts)
        const stock = [...(ex.stock ?? [])];
        for (const lot of initialShopStock(d.id)) {
          if (!stock.some((e) => e.itemType === lot.itemType)) stock.push(lot);
        }
        ex.stock = stock;
      } else {
        shops.push({ id: d.id, name: d.name, zoneId: d.zoneId, position: d.position, stock: initialShopStock(d.id) });
      }
    }
    const fresh = await ctx.db.get(world._id);
    await ctx.db.patch(world._id, { objects: objects as any, shops: shops as any });
    const after = await ctx.db.get(world._id);
    // @ts-ignore
    const dbg = { before: { objects: (world.objects ?? []).length, shops: (world.shops ?? []).length }, fresh: { objects: (fresh?.objects ?? []).length, shops: (fresh?.shops ?? []).length }, after: { objects: (after?.objects ?? []).length, shops: (after?.shops ?? []).length } };
    return `shops refreshed ${JSON.stringify(dbg)}`;
  },
});

// Local sandbox helper: refill the tavern's food lots (current SHOP_DEFS lots) to `amount` each.
// Run with the engine stopped: testing:stop -> admin:restockTavern -> testing:resume.
// Keeps non-food stock (gems/tools sold by players); drops the stale pre-das-113 `pie` entry.
export const restockTavern = mutation({
  args: { amount: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const amount = args.amount ?? 50;
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new Error('amount must be a positive integer');
    }
    const ws = await ctx.db.query('worldStatus').first();
    if (!ws) throw new Error('No default world');
    const world = await ctx.db.get(ws.worldId);
    if (!world) throw new Error('World not found');
    const shops = [...((world.shops ?? []) as any[])];
    const shop = shops.find((s) => s.id === 'shop:1');
    if (!shop) throw new Error('Tavern not found');
    const food = initialShopStock('shop:1');
    const stock = [...((shop.stock ?? []) as any[])].filter((e) => e.itemType !== 'pie');
    for (const lot of food) {
      const ex = stock.find((e) => e.itemType === lot.itemType);
      if (ex) ex.count = amount;
      else stock.push({ itemType: lot.itemType, count: amount });
    }
    shop.stock = stock;
    await ctx.db.patch(world._id, { shops: shops as any });
    return `tavern restocked: ${food.map((f) => `${f.itemType}=${amount}`).join(', ')}`;
  },
});

// Local sandbox helper: rebuild the world's gather nodes from GATHER_NODES (positions/kinds/count).
// Run with the engine stopped: testing:stop -> refreshNodes -> testing:resume.
export const refreshNodes = mutation({
  args: {},
  handler: async (ctx) => {
    const ws = await ctx.db.query('worldStatus').first();
    if (!ws) throw new Error('No default world');
    const world = await ctx.db.get(ws.worldId);
    if (!world) throw new Error('World not found');
    const nodes = GATHER_NODES.map((n, i) => ({ id: 'node:' + i, kind: n.kind, x: n.x, y: n.y }));
    await ctx.db.patch(world._id, { nodes });
    return `nodes refreshed: ${nodes.map((n: any) => n.id + ':' + n.kind + '@' + n.x + ',' + n.y).join(', ')}`;
  },
});

// Local sandbox helper: move the world's rock gathering nodes to the positions from GATHER_NODES
// (каменоломня). Run with the engine stopped: testing:stop -> refreshMineNodes -> testing:resume.

export const refreshMineNodes = mutation({
  handler: async (ctx) => {
    const ws = await ctx.db.query('worldStatus').first();
    if (!ws) throw new Error('No default world');
    const world = await ctx.db.get(ws.worldId);
    if (!world) throw new Error('World not found');
    const rocks = GATHER_NODES.filter((n) => n.kind === 'rock');
    const nodes = [...((world.nodes ?? []) as any[])];
    const rockNodes = nodes.filter((n) => n.kind === 'rock').sort((a, b) => String(a.id).localeCompare(String(b.id)));
    if (rockNodes.length !== rocks.length) {
      return `rock nodes mismatch: world ${rockNodes.length}, expected ${rocks.length}`;
    }
    rockNodes.forEach((n, i) => { n.x = rocks[i].x; n.y = rocks[i].y; delete n.depletedUntil; });
    await ctx.db.patch(world._id, { nodes });
    return `rock nodes moved: ${rockNodes.map((n: any) => n.id + '@' + n.x + ',' + n.y).join(', ')}`;
  },
});

/**
 * Одноразовая миграция старого игрока (UUID-токен) в логин-аккаунт:
 * сохраняет профиль (инвентарь/экипировку/золото/рецепты), имя и p:id;
 * при первом входе по логину (пока движок на паузе) игрок переподключается на сессию аккаунта.
 */
export const adoptHumanIntoAccount = mutation({
  args: {
    login: v.string(),
    pin: v.string(),
    playerId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const lv = validateAccountLogin(args.login);
    if (!lv.ok) throw new Error(lv.error);
    const pv = validateAccountPin(args.pin);
    if (!pv.ok) throw new Error(pv.error);
    const ws = await ctx.db
      .query('worldStatus')
      .filter((q) => q.eq(q.field('isDefault'), true))
      .unique();
    if (!ws) throw new Error('No default world');
    const world = await ctx.db.get(ws.worldId);
    if (!world) throw new Error('World not found');
    const players = [...(world.players as any[])];
    let player: any = args.playerId
      ? players.find((p) => p.id === args.playerId)
      : [...players].reverse().find((p) => p.human);
    let fromArchive = false;
    if (!player) {
      // Игрок мог уйти/быть архивирован после снятия паузы — берём последний человеческий профиль.
      const archived = (await ctx.db
        .query('archivedPlayers')
        .withIndex('worldId', (q) => q.eq('worldId', world._id))
        .collect()) as any[];
      const humans = archived
        .filter((p) => p.human && (!args.playerId || p.id === args.playerId))
        .sort((a, b) => (b._creationTime ?? 0) - (a._creationTime ?? 0));
      player = humans[0];
      fromArchive = true;
    }
    if (!player) throw new Error('Human player not found (neither in world nor in archive)');
    const profile = profileFromPlayer(player);
    const desc =
      (await ctx.db
        .query('playerDescriptions')
        .withIndex('worldId', (q) => q.eq('worldId', world._id))
        .filter((q) => q.eq(q.field('playerId'), player.id))
        .first()) as any;
    const name = typeof desc?.name === 'string' && desc.name.trim() ? desc.name : undefined;
    const pinHash = await hashAccountPin(lv.login, pv.pin);
    const now = Date.now();
    const account = await (ctx.db as any)
      .query('playerAccounts')
      .withIndex('login', (q: any) => q.eq('login', lv.login))
      .unique();
    const fields = {
      login: lv.login,
      pinHash,
      profile,
      playerId: player.id,
      legacyToken: fromArchive ? undefined : player.human,
      ...(name ? { name } : {}),
      updatedAt: now,
    };
    if (account) {
      await ctx.db.patch(account._id, fields as any);
    } else {
      await ctx.db.insert('playerAccounts' as any, {
        ...fields,
        createdAt: now,
      } as any);
    }
    return {
      login: lv.login,
      playerId: player.id,
      name: name ?? null,
      gold: profile.gold,
      knownRecipes: profile.knownRecipes ?? [],
      inventoryCells: (profile.inventory ?? []).filter(Boolean).length,
    };
  },
});

/**
 * Восстановить в текущего человека профиль из архива (например, p:2082) и вернуть его p:id.
 * Работает через input adoptAccountProfile, чтобы движок применил состояние и синхронизировал аккаунт.
 */
export const restoreArchivedProfileToHuman = mutation({
  args: { login: v.string(), fromPlayerId: v.string() },
  handler: async (ctx, args) => {
    const lv = validateAccountLogin(args.login);
    if (!lv.ok) throw new Error(lv.error);
    const ws = await ctx.db
      .query('worldStatus')
      .filter((q) => q.eq(q.field('isDefault'), true))
      .unique();
    if (!ws) throw new Error('No default world');
    const world = await ctx.db.get(ws.worldId);
    if (!world) throw new Error('World not found');
    const human = (world.players as any[]).find((p) => p.human && String(p.human).startsWith('acct:'));
    if (!human) throw new Error('No logged-in human in world');
    const archived = (await ctx.db
      .query('archivedPlayers')
      .withIndex('worldId', (q) => q.eq('worldId', world._id))
      .collect()) as any[];
    const source = archived.find((p) => p.id === args.fromPlayerId);
    if (!source) throw new Error(`Archived player ${args.fromPlayerId} not found`);
    const profile = profileFromPlayer(source);
    await insertInput(ctx, world._id, 'adoptAccountProfile' as any, {
      playerId: human.id,
      newPlayerId: source.id,
      profile,
    });
    const account = await (ctx.db as any)
      .query('playerAccounts')
      .withIndex('login', (q: any) => q.eq('login', lv.login))
      .unique();
    if (account) {
      await ctx.db.patch(account._id, {
        profile,
        playerId: source.id,
        legacyToken: undefined,
        updatedAt: Date.now(),
      } as any);
    }
    return {
      login: lv.login,
      from: human.id,
      to: source.id,
      gold: profile.gold,
      knownRecipes: profile.knownRecipes ?? [],
      inventoryCells: (profile.inventory ?? []).filter(Boolean).length,
    };
  },
});

/** Снять залипшие мысли/«ждёт» у всех игроков (только на паузе). */
export const clearTransientActivities = mutation({
  handler: async (ctx) => {
    const ws = await ctx.db.query('worldStatus').first();
    if (!ws) throw new Error('No world');
    const engine = await ctx.db.get(ws.engineId);
    if (engine?.running || ws.status === 'running') {
      throw new Error('Сначала поставь мир на паузу');
    }
    const world = await ctx.db.get(ws.worldId);
    if (!world) throw new Error('World not found');
    const cleared: string[] = [];
    const players = (world.players as any[]).map((p) => {
      const emoji = p.activity?.emoji;
      if (emoji === '💭' || emoji === '⏳') {
        cleared.push(p.id);
        return { ...p, activity: undefined };
      }
      return p;
    });
    await ctx.db.patch(world._id, { players });
    return cleared;
  },
});

/** Разово выставить голод всем игрокам (только на паузе, чтобы движок не затёр патч). */
export const setAllHunger = mutation({
  args: { hunger: v.number() },
  handler: async (ctx, args) => {
    const ws = await ctx.db.query('worldStatus').first();
    if (!ws) throw new Error('No world');
    const engine = await ctx.db.get(ws.engineId);
    if (engine?.running || ws.status === 'running') {
      throw new Error('Сначала поставь мир на паузу — иначе движок перезапишет голод');
    }
    const world = await ctx.db.get(ws.worldId);
    if (!world) throw new Error('World not found');
    const hunger = Math.max(0, Math.min(HUNGER_MAX, Math.round(args.hunger)));
    const now = Date.now();
    const players = (world.players as any[]).map((p) => ({
      ...p,
      hunger,
      hungerAcc: 0,
      lastNeedsAt: now,
    }));
    await ctx.db.patch(world._id, { players });
    return players.map((p) => ({ id: p.id, name: p.name ?? null, human: p.human ?? null, hunger }));
  },
});

/** Вспомогательная проверка: мир на паузе, иначе движок перезапишет правку мира. */
async function pausedWorld(ctx: any) {
  const ws = await ctx.db.query('worldStatus').first();
  if (!ws) throw new Error('No world');
  const engine = await ctx.db.get(ws.engineId);
  if (engine?.running || ws.status === 'running') {
    throw new Error('Сначала поставь мир на паузу — иначе движок перезапишет изменения мира');
  }
  const world = await ctx.db.get(ws.worldId);
  if (!world) throw new Error('World not found');
  return world as any;
}

/**
 * Запустить городское голосование (только на паузе; пока в живом мире не вызывалось).
 * `kind: 'city_name'` — выбор названия города из списка вариантов владельца;
 * `kind: 'project'` — выбор объекта для траты казны (механика голоса та же).
 * Варианты приходят строками; id вариантов — o1..oN в порядке списка.
 */
export const startVote = mutation({
  args: {
    kind: v.union(v.literal('city_name'), v.literal('project')),
    question: v.string(),
    options: v.array(v.string()),
    enabled: v.optional(v.boolean()),
    ballotId: v.optional(v.string()),
    durationMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const world = await pausedWorld(ctx);
    const voting: VotingState = world.voting ?? emptyVoting();
    if (voting.ballot?.status === 'open') {
      throw new Error('Уже есть открытое голосование — сначала закрой его (admin:closeVote)');
    }
    const question = args.question.trim();
    if (!question) throw new Error('Пустой вопрос голосования');
    const labels: string[] = [];
    for (const raw of args.options) {
      const label = raw.trim();
      if (!label) throw new Error('Пустой вариант ответа');
      if (label.length > 80) throw new Error('Вариант длиннее 80 символов');
      if (labels.includes(label)) throw new Error(`Вариант повторяется: ${label}`);
      labels.push(label);
    }
    if (labels.length < 2) throw new Error('Нужно хотя бы 2 варианта');
    if (labels.length > 8) throw new Error('Не больше 8 вариантов');
    const now = Date.now();
    const ballot = createBallot({
      id: args.ballotId ?? `ballot_${now}`,
      kind: args.kind,
      question,
      options: labels,
      now,
      durationMs: args.durationMs,
    });
    const nextVoting: VotingState = { enabled: args.enabled ?? true, ballot };
    await ctx.db.patch(world._id, { voting: nextVoting } as any);
    return {
      ok: true,
      enabled: nextVoting.enabled,
      ballotId: ballot.id,
      options: ballot.options,
    };
  },
});

export const startCityNameVote = mutation({
  args: {
    question: v.optional(v.string()),
    enabled: v.optional(v.boolean()),
    durationMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const world = await pausedWorld(ctx);
    const voting: VotingState = world.voting ?? emptyVoting();
    if (voting.ballot?.status === 'open') {
      throw new Error('Уже есть открытое голосование — сначала закрой его (admin:closeVote)');
    }
    const question = (args.question ?? 'Как назвать город?').trim();
    if (!question) throw new Error('Пустой вопрос голосования');
    const now = Date.now();
    const ballot = createCityNameBallot({ now, id: `ballot_${now}`, question, durationMs: args.durationMs });
    const nextVoting: VotingState = { enabled: args.enabled ?? true, ballot };
    await ctx.db.patch(world._id, { voting: nextVoting } as any);
    return {
      ok: true,
      enabled: nextVoting.enabled,
      ballotId: ballot.id,
      options: ballot.options,
    };
  },
});

/** Опубликовать новость у ратуши. Только на паузе (иначе движок перезапишет мир). */
export const postNews = mutation({
  args: {
    text: v.string(),
    author: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const world = await pausedWorld(ctx);
    const now = Date.now();
    const res = createNewsItem({ text: args.text, authorName: args.author, now });
    if (!res.ok) throw new Error(res.error);
    const news = appendNews(((world as any).news ?? []) as any[], res.item);
    await ctx.db.patch(world._id, { news } as any);
    return { ok: true, item: res.item, count: news.length };
  },
});

/** Включить/выключить показ и приём голосов (бюллетень сохраняется). Только на паузе. */
export const setVotingEnabled = mutation({
  args: { enabled: v.boolean() },
  handler: async (ctx, args) => {
    const world = await pausedWorld(ctx);
    const voting: VotingState = world.voting ?? emptyVoting();
    const nextVoting: VotingState = { ...voting, enabled: args.enabled };
    await ctx.db.patch(world._id, { voting: nextVoting } as any);
    return { ok: true, enabled: nextVoting.enabled, ballot: nextVoting.ballot ?? null };
  },
});

/**
 * Перенести дедлайн открытого голосования (только на паузе): абсолютный `endsAt`
 * или относительный `durationMs` от текущего момента. Для плейтеста/правки таймера.
 */
export const setVoteEndsAt = mutation({
  args: { endsAt: v.optional(v.number()), durationMs: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const world = await pausedWorld(ctx);
    const voting: VotingState = world.voting ?? emptyVoting();
    const ballot = voting.ballot;
    if (!ballot || ballot.status !== 'open') throw new Error('Нет открытого голосования');
    const now = Date.now();
    const endsAt =
      args.endsAt ?? (args.durationMs !== undefined ? now + args.durationMs : undefined);
    if (endsAt === undefined || !Number.isFinite(endsAt)) {
      throw new Error('Укажи endsAt или durationMs');
    }
    const nextVoting: VotingState = { ...voting, ballot: { ...ballot, endsAt } };
    await ctx.db.patch(world._id, { voting: nextVoting } as any);
    return { ok: true, ballotId: ballot.id, endsAt, now };
  },
});

/**
 * Сдвинуть момент постройки досок (`mechanicCycle.boardsBuiltAt`, только на паузе):
 * для плейтеста/ускорения триггера этапа `boards` (таймер BOARDS_TRIGGER_DELAY_MS).
 */
export const setBoardsBuiltAt = mutation({
  args: { boardsBuiltAt: v.number() },
  handler: async (ctx, args) => {
    const world = await pausedWorld(ctx);
    if (!Number.isFinite(args.boardsBuiltAt)) throw new Error('boardsBuiltAt должен быть числом (мс)');
    const cycle = world.mechanicCycle ?? { completed: [] };
    const next = { ...cycle, boardsBuiltAt: args.boardsBuiltAt };
    await ctx.db.patch(world._id, { mechanicCycle: next } as any);
    return { ok: true, boardsBuiltAt: args.boardsBuiltAt, active: next.active ?? null, completed: next.completed ?? [] };
  },
});

/** Сменить формулировку вопроса у открытого бюллетеня (только на паузе). */
export const setBallotQuestion = mutation({
  args: { question: v.string() },
  handler: async (ctx, args) => {
    const world = await pausedWorld(ctx);
    const voting: VotingState = world.voting ?? emptyVoting();
    const ballot = voting.ballot;
    if (!ballot || ballot.status !== 'open') throw new Error('Нет открытого голосования');
    const question = args.question.trim();
    if (!question) throw new Error('Пустой вопрос голосования');
    if (question.length > VOTE_QUESTION_MAX) {
      throw new Error(`Вопрос слишком длинный — не больше ${VOTE_QUESTION_MAX} символов`);
    }
    const nextVoting: VotingState = { ...voting, ballot: { ...ballot, question } };
    await ctx.db.patch(world._id, { voting: nextVoting } as any);
    return { ok: true, ballotId: ballot.id, question };
  },
});

/** Исправить текст городской новости по id (только на паузе). */
export const updateNewsText = mutation({
  args: { newsId: v.string(), text: v.string() },
  handler: async (ctx, args) => {
    const world = await pausedWorld(ctx);
    const news = ((world as any).news ?? []) as any[];
    const idx = news.findIndex((n) => n.id === args.newsId);
    if (idx < 0) throw new Error(`Новость не найдена: ${args.newsId}`);
    const text = args.text.trim();
    if (!text) throw new Error('Пустой текст новости');
    if (text.length > NEWS_MAX_TEXT) {
      throw new Error(`Слишком длинная новость — не больше ${NEWS_MAX_TEXT} символов`);
    }
    const nextNews = news.map((n, i) => (i === idx ? { ...n, text } : n));
    await ctx.db.patch(world._id, { news: nextNews } as any);
    return { ok: true, newsId: args.newsId, text };
  },
});

/** Убрать вариант из открытого бюллетеня (и опционально из предыдущего закрытого) на паузе.
 * Заодно проставляет mechanic по названию вариантам, чтобы механика была привязана явно. */
export const removeBallotOption = mutation({
  args: { label: v.string(), alsoPrevious: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const world = await pausedWorld(ctx);
    const voting: VotingState = world.voting ?? emptyVoting();
    const target = args.label.trim().toLowerCase();
    if (!target) throw new Error('Пустая метка варианта');
    const clean = (b: any): { ballot: any; removedOptions: number; removedVotes: number } => {
      if (!b) return { ballot: b, removedOptions: 0, removedVotes: 0 };
      const removed = (b.options ?? []).filter((o: any) => String(o.label ?? '').trim().toLowerCase() === target);
      const kept = (b.options ?? []).filter((o: any) => !removed.some((r: any) => r.id === o.id));
      const removedIds = new Set(removed.map((r: any) => r.id));
      const votes = (b.votes ?? []).filter((vote: any) => !removedIds.has(vote.optionId));
      const options = kept.map((o: any) => {
        const mechanic = inferMechanicFromLabel(o.label);
        return mechanic ? { ...o, mechanic } : o;
      });
      return { ballot: { ...b, options, votes }, removedOptions: removed.length, removedVotes: (b.votes ?? []).length - votes.length };
    };
    const cur = clean(voting.ballot);
    const prev = args.alsoPrevious ? clean(voting.previous) : { ballot: voting.previous, removedOptions: 0, removedVotes: 0 };
    const nextBallot = cur.ballot;
    if (nextBallot && nextBallot.status === 'open' && nextBallot.options.length < 2) {
      throw new Error('В бюллетене должно остаться хотя бы 2 варианта');
    }
    const nextVoting: VotingState = { ...voting, ...(nextBallot ? { ballot: nextBallot } : {}), ...(prev.ballot ? { previous: prev.ballot } : {}) };
    await ctx.db.patch(world._id, { voting: nextVoting } as any);
    return {
      ok: true,
      removedCurrent: cur,
      removedPrevious: prev,
      ballot: nextVoting.ballot ?? null,
      previous: nextVoting.previous ?? null,
    };
  },
});

/**
 * Закрыть голосование и подвести итог. Только на паузе.
 * Победитель — большинство голосов; при равенстве — первый по порядку вариантов.
 * Для city_name победитель сразу становится названием города (`world.cityName`).
 */
export const closeVote = mutation({
  handler: async (ctx) => {
    const world = await pausedWorld(ctx);
    const voting: VotingState = world.voting ?? emptyVoting();
    // Явный лидер = строго больше половины всех жителей (игроков мира).
    const eligible = Math.max(1, ((world.players as any[]) ?? []).length);
    const res = closeBallot(voting, Date.now(), eligible);
    if (!res.ok) throw new Error(res.error);
    const now = Date.now();
    const previousUnlocked = ((world as any).unlockedMechanics ?? []) as any[];
    const unlocked = mergeMechanics(
      previousUnlocked as any,
      mechanicsFromVoting(res.voting),
    );
    const newlyUnlocked = unlocked.filter((m) => !previousUnlocked.includes(m));
    const patch: Record<string, unknown> = {
      voting: res.voting,
      unlockedMechanics: unlocked,
    };
    if (unlocked.includes('lands') && !(((world as any).lands ?? []) as any[]).length) {
      patch.lands = defaultLands();
    }
    if (!res.runoff && newlyUnlocked.length > 0) {
      let news = ((world as any).news ?? []) as any[];
      for (const mech of newlyUnlocked) {
        const text = mechanicUnlockedNewsText(
          mech,
          now,
          res.voting.ballot?.kind === 'project' ? res.winner?.label : undefined,
        );
        if (!text) continue;
        const created = createNewsItem({ text, now, id: `news:mechanic:${mech}:${now}` });
        if (created.ok) news = appendNews(news, created.item);
      }
      patch.news = news;
    }
    const worldForCycle = {
      ...(world as any),
      voting: res.voting,
      mechanicCycle: (world as any).mechanicCycle ?? { completed: [] },
    };
    const cycleRes = processBallotResult(worldForCycle as any, now);
    if (cycleRes.mechanicCycle) {
      patch.mechanicCycle = cycleRes.mechanicCycle;
    }
    let votingForPatch: VotingState = res.voting;
    if (cycleRes.ballot) {
      votingForPatch = {
        enabled: true,
        ballot: cycleRes.ballot,
        ...(res.voting.previous != null ? { previous: res.voting.previous } : {}),
      };
      patch.voting = votingForPatch;
    }
    if (res.runoff) {
      // Автоматический второй тур уже открыт в res.voting.ballot; город ещё не назван.
      await ctx.db.patch(world._id, patch as any);
      return {
        ok: true,
        runoff: true,
        winner: null,
        cityName: world.cityName ?? null,
        ballot: votingForPatch.ballot ?? null,
        previous: votingForPatch.previous ?? null,
        unlockedMechanics: unlocked,
      };
    }
    let cityName: string | undefined;
    if (res.winner && res.voting.ballot?.kind === 'city_name') {
      cityName = res.winner.label;
      patch.cityName = cityName;
    }
    // (авто-закрытие по явке/таймеру делает Game.tick; ручное закрытие — тоже валидно)
    await ctx.db.patch(world._id, patch as any);
    return {
      ok: true,
      runoff: false,
      winner: res.winner ?? null,
      cityName: cityName ?? world.cityName ?? null,
      ballot: votingForPatch.ballot ?? null,
      previous: votingForPatch.previous ?? null,
      unlockedMechanics: unlocked,
    };
  },
});

// Синхронизировать human-токены игроков с актуальными сессиями аккаунтов (только на паузе).
// Помогает после ротации sessionToken у acc. login: старый персонаж возвращается владельцу.
export const syncAccountSessions = mutation({
  args: {},
  handler: async (ctx) => {
    const ws = await ctx.db
      .query('worldStatus')
      .filter((q: any) => q.eq(q.field('isDefault'), true))
      .unique();
    if (!ws) return { ok: false, error: 'нет мира по умолчанию' };
    if (ws.status === 'running') {
      throw new Error('Останови движок (testing:stop) перед syncAccountSessions');
    }
    const world = await ctx.db.get(ws.worldId);
    if (!world) return { ok: false, error: 'мир не найден' };
    const accounts = await ctx.db.query('playerAccounts').collect();
    let changed = 0;
    const players = (world.players as any[]).map((p) => {
      const acct = accounts.find((a: any) => a.playerId === p.id && a.sessionToken);
      if (acct && p.human !== acct.sessionToken) {
        changed += 1;
        return { ...p, human: acct.sessionToken };
      }
      return p;
    });
    if (changed > 0) {
      await ctx.db.patch(world._id, { players } as any);
    }
    return { ok: true, changed };
  },
});


// Одноразовая миграция каста v2 (23.12.2026): меняет души/имена/спрайты 5 NPC
// на утверждённый состав и ставит в очередь создание 6-го — Джерри Бойла.
// Требует остановленного движка; старые воспоминания заменённых NPC стираются,
// чтобы новый характер не тащил память прошлой души.
export const migrateCharacterCastV2 = mutation({
  args: {},
  handler: async (ctx) => {
    const ws = await ctx.db
      .query('worldStatus')
      .filter((q: any) => q.eq(q.field('isDefault'), true))
      .unique();
    if (!ws) throw new Error('нет мира по умолчанию');
    if (ws.status !== 'stoppedByDeveloper') {
      throw new Error('Останови движок (testing:stop) перед migrateCharacterCastV2');
    }
    const world = await ctx.db.get(ws.worldId);
    if (!world) throw new Error('мир не найден');
    const pds = await ctx.db.query('playerDescriptions').collect();
    const ads = await ctx.db.query('agentDescriptions').collect();
    const NPC_INDEX_BY_ID: Record<string, number> = {
      'p:0': 0, // Амели
      'p:2': 1, // Уве
      'p:4': 2, // Скарлетт
      'p:6': 3, // М. Купер
      'p:8': 4, // отец Кэлл
    };
    const OLD_NAME_INDEX: Record<string, number> = {
      'Лаки': 0, 'Боб': 1, 'Стелла': 2, 'Алиса': 3, 'Пит': 4,
    };
    const updated: Array<{ playerId: string; name: string }> = [];
    const replacedIds = new Set<string>();
    let memoriesCleared = 0;
    for (const pd of pds) {
      let idx = NPC_INDEX_BY_ID[pd.playerId as string];
      if (idx === undefined) idx = OLD_NAME_INDEX[pd.name as string];
      if (idx === undefined) continue;
      const desc = Descriptions[idx];
      await ctx.db.patch(pd._id, {
        name: desc.name,
        description: desc.identity,
        character: desc.character,
      });
      const player = (world.players as any[]).find((p) => p.id === pd.playerId);
      const agent = player && (world.agents as any[]).find((a) => a.playerId === pd.playerId);
      const ad = agent && ads.find((a) => a.agentId === agent.id);
      if (ad) {
        await ctx.db.patch(ad._id, { identity: desc.identity, plan: desc.plan });
      }
      replacedIds.add(pd.playerId as string);
      updated.push({ playerId: pd.playerId as string, name: desc.name });
    }
    // Имена авторов в старых записках на доске.
    let notesChanged = false;
    const notes = ((world.notes ?? []) as any[]).map((n) => {
      const idx = NPC_INDEX_BY_ID[n.authorId as string];
      if (idx === undefined) return n;
      const next = { ...n, authorName: Descriptions[idx].name };
      if (next.authorName !== n.authorName) notesChanged = true;
      return next;
    });
    if (notesChanged) {
      await ctx.db.patch(world._id, { notes } as any);
    }
    // Чистим память заменённых NPC (и векторы), чтобы новый характер не тащил старое.
    for (const pid of replacedIds) {
      const mems = await (ctx.db as any)
        .query('memories')
        .withIndex('playerId', (q: any) => q.eq('playerId', pid))
        .collect();
      for (const m of mems) {
        if (m.embeddingId) {
          const emb = await ctx.db.get(m.embeddingId);
          if (emb) await ctx.db.delete(emb._id);
        }
        await ctx.db.delete(m._id);
      }
      memoriesCleared += mems.length;
    }
    // Шестой NPC — Джерри Бойл (Descriptions[5]); создаём через обычный input createAgent.
    const boyleName = Descriptions[5].name;
    const hasBoyle = pds.some((p) => p.name === boyleName);
    let queuedBoyle = false;
    if (!hasBoyle) {
      const pending = await ctx.db
        .query('inputs')
        .withIndex('byInputNumber', (q: any) => q.eq('engineId', ws.engineId))
        .filter((q: any) =>
          q.and(q.eq(q.field('name'), 'createAgent'), q.eq(q.field('returnValue'), undefined)),
        )
        .collect();
      const alreadyQueued = pending.some((i: any) => i.args?.descriptionIndex === 5);
      if (!alreadyQueued) {
        await insertInput(ctx, ws.worldId, 'createAgent', { descriptionIndex: 5 });
        queuedBoyle = true;
      }
    }
    return { updated, queuedBoyle, memoriesCleared };
  },
});

// Переводит каст мира на английский (28.12.2026): для миров с locale === 'en', у которых
// карточки жителей остались русскими (мир создан до появления английского каста), меняет
// playerDescriptions (имя, описание), agentDescriptions (identity, plan), имена авторов
// в записках и вклады в стройки на английские карточки стандартных персонажей.
// Требует остановленного движка.
export const localizeWorldCastEn = mutation({
  args: {},
  handler: async (ctx) => {
    const ws = await ctx.db
      .query('worldStatus')
      .filter((q: any) => q.eq(q.field('isDefault'), true))
      .unique();
    if (!ws) throw new Error('нет мира по умолчанию');
    if (ws.status !== 'stoppedByDeveloper') {
      throw new Error('Останови движок (testing:stop) перед localizeWorldCastEn');
    }
    const world = await ctx.db.get(ws.worldId);
    if (!world) throw new Error('мир не найден');
    if ((world as any).locale !== 'en') return { skipped: true, reason: 'locale is not en' };
    const pds = (await ctx.db.query('playerDescriptions').collect()).filter(
      (p: any) => p.worldId === ws.worldId,
    );
    const ads = (await ctx.db.query('agentDescriptions').collect()).filter(
      (a: any) => a.worldId === ws.worldId,
    );
    const updated: Array<{ playerId: string; name: string }> = [];
    const nameMap: Record<string, string> = {};
    for (const pd of pds) {
      let idx = Descriptions.findIndex((d) => d.identity === pd.description);
      if (idx < 0) idx = Descriptions.findIndex((d) => d.name === pd.name);
      if (idx < 0) continue; // человек-игрок или нестандартный персонаж
      const desc = DescriptionsEn[idx];
      await ctx.db.patch(pd._id, { name: desc.name, description: desc.identity });
      nameMap[pd.name as string] = desc.name;
      const player = ((world as any).players as any[]).find((p) => p.id === pd.playerId);
      const agent = player && ((world as any).agents as any[]).find((a) => a.playerId === pd.playerId);
      const ad = agent && ads.find((a: any) => a.agentId === agent.id);
      if (ad) {
        await ctx.db.patch(ad._id, { identity: desc.identity, plan: desc.plan });
      }
      updated.push({ playerId: pd.playerId as string, name: desc.name });
    }
    // Имена авторов в записках и имена вкладчиков в стройки.
    let notesChanged = false;
    const notes = (((world as any).notes ?? []) as any[]).map((n) => {
      const next = nameMap[n.authorName as string] ? { ...n, authorName: nameMap[n.authorName as string] } : n;
      if (next !== n) notesChanged = true;
      return next;
    });
    const constructions = (((world as any).constructions ?? []) as any[]).map((s) => {
      if (!Array.isArray(s.contributions)) return s;
      let changed = false;
      const contributions = s.contributions.map((c: any) => {
        const en = nameMap[c.name as string];
        if (!en) return c;
        changed = true;
        return { ...c, name: en };
      });
      return changed ? { ...s, contributions } : s;
    });
    const worldPatch: any = {};
    if (notesChanged) worldPatch.notes = notes;
    if (constructions.length) worldPatch.constructions = constructions;
    if (Object.keys(worldPatch).length) await ctx.db.patch(world._id, worldPatch);
    return { ok: true, updated, notesChanged, constructionsTouched: Object.keys(worldPatch).includes('constructions') };
  },
});

// Записка «от Создателя» на доске (вмешательство владельца в живой мир, 25.12.2026):
// её кладёт сам движок через input creatorNote (itemInputs.ts) — прямой патч world.notes
// из мутации затирается saveDiff'ом из памяти движка.
export const postCreatorNote = mutation({
  args: { text: v.string(), worldId: v.optional(v.id('worlds')) },
  handler: async (ctx, args) => {
    const worldId = args.worldId ?? (await ctx.db.query('worlds').first())?._id;
    if (!worldId) throw new Error('Нет мира');
    const world = await ctx.db.get(worldId);
    if (!world) throw new Error('Мир не найден');
    return await insertInput(ctx, worldId, 'creatorNote', { text: args.text });
  },
});


/**
 * Разовый бэкфилл после 29.12.2026 (владелец): молотки/ножи/верёвки входят в цену
 * стройки и вычитаются из золотой/ресурсной части; сданные предметы пишутся в
 * публичный журнал вкладов. События build_deposit_tools до этого фикса уже есть,
 * поэтому восстанавливаем tools в contributions и пересчитываем progressMs под
 * constructionPayableValue. Запускать при остановленном движке (testing:stop).
 */
export const backfillConstructionTools = mutation({
  args: { worldId: v.id('worlds') },
  handler: async (ctx, args) => {
    const world = await ctx.db.get(args.worldId);
    if (!world) throw new Error(`Invalid world ID: ${args.worldId}`);
    const events = await ctx.db
      .query('events')
      .withIndex('by_world_time', (q) => q.eq('worldId', args.worldId))
      .collect();
    const toolsBySite = new Map<string, Map<string, Record<string, number>>>();
    for (const e of events) {
      if (e.kind !== 'build_deposit_tools') continue;
      let payload: any;
      try { payload = JSON.parse(e.payload); } catch { continue; }
      const siteId = payload?.siteId;
      if (!siteId || !Array.isArray(payload.items)) continue;
      let byPlayer = toolsBySite.get(siteId);
      if (!byPlayer) { byPlayer = new Map(); toolsBySite.set(siteId, byPlayer); }
      const tools = byPlayer.get(e.actor) ?? {};
      for (const it of payload.items) {
        if (it && typeof it.itemType === 'string' && Number(it.count) > 0) {
          tools[it.itemType] = (tools[it.itemType] ?? 0) + Math.floor(it.count);
        }
      }
      byPlayer.set(e.actor, tools);
    }
    let updatedSites = 0;
    const constructions = ((world.constructions ?? []) as any[]).map((raw) => {
      const site = JSON.parse(JSON.stringify(raw)) as any;
      const byPlayer = toolsBySite.get(site.id);
      if (byPlayer) {
        for (const [playerId, tools] of byPlayer) {
          const existing = (site.contributions ?? []).find((c: any) => c.playerId === playerId);
          if (existing) {
            existing.tools = { ...tools };
          } else {
            site.contributions = site.contributions ?? [];
            site.contributions.push({
              playerId,
              name: playerId,
              sticks: 0,
              stones: 0,
              gold: 0,
              tools: { ...tools },
            });
          }
        }
      }
      if (site.status === 'building') {
        const t = constructionAcceptedTotals(site);
        const acceptedValue =
          t.sticks * CONSTRUCTION_STICK_VALUE + t.stones * CONSTRUCTION_STONE_VALUE + t.gold;
        const storageValue =
          (site.storage?.sticks ?? 0) * CONSTRUCTION_STICK_VALUE +
          (site.storage?.stones ?? 0) * CONSTRUCTION_STONE_VALUE +
          (site.storage?.gold ?? 0);
        const consumed = Math.max(0, acceptedValue - storageValue);
        const payable = constructionPayableValue(site);
        if (payable > 0 && site.durationMs > 0) {
          const before = site.progressMs ?? 0;
          site.progressMs = Math.min(site.durationMs, Math.round((consumed / payable) * site.durationMs));
          if (site.progressMs !== before) updatedSites++;
        }
      }
      return site;
    });
    await ctx.db.patch(args.worldId, { constructions });
    return {
      ok: true,
      sites: constructions.length,
      updatedSites,
      toolContributors: Array.from(toolsBySite.entries()).map(([siteId, m]) => ({
        siteId,
        players: Array.from(m.keys()),
      })),
    };
  },
});

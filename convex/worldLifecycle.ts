import { ConvexError, v } from 'convex/values';
import { mutation, query, type DatabaseReader, type MutationCtx } from './_generated/server';
import { Descriptions } from '../data/characters';
import { insertInput } from './aiTown/insertInput';
import { startEngine, stopEngine } from './aiTown/main';
import { SHOP_DEFS, initialShopStock } from './aiTown/shop';
import { PLOT_POSITIONS, GATHER_NODES } from './aiTown/forage';
import { createTownHallSite } from './aiTown/construction';
import { emptyCouncil } from './aiTown/council';
import { emptyVoting } from './aiTown/voting';
import { emptyMechanicCycle } from './aiTown/mechanicCycle';
import { emptyMillState } from './aiTown/mill';
import { requireMeatAdmin } from './accounts';
import {
  accountNameKey,
  hashAccountPin,
  newAccountSessionToken,
  validateAccountLogin,
  validateAccountName,
  validateAccountPin,
} from './aiTown/account';
import { worldLang, type Locale } from './i18n';
import { stFor } from './i18n/server';
import type { SerializedWorld } from './aiTown/world';

/**
 * Этап 9.1 (das-173 + das-176): чистый старт мира и вайп.
 *
 * Новый мир создаётся `init` в статусе `awaitingSetup`: движок не запущен,
 * агенты не созданы, мир не тикает. `setupWorld` выбирает язык мира, создаёт
 * первого мясного админа и запускает каст на выбранном языке. `wipeWorld`
 * (только мясной админ) сбрасывает мир в то же чистое состояние.
 */

export function isAwaitingSetup(status: string | undefined | null): boolean {
  return status === 'awaitingSetup';
}

export type SetupState = {
  hasWorld: boolean;
  needsSetup: boolean;
  worldId?: string;
  locale?: 'ru' | 'en';
};

/** Чистое вычисление ответа `setupState` по документам мира (для тестов). */
export function buildSetupState(
  worldStatus: { status: string; worldId: string } | null | undefined,
  world: { locale?: unknown } | null | undefined,
): SetupState {
  if (!worldStatus) {
    return { hasWorld: false, needsSetup: false };
  }
  const locale = world?.locale === 'en' ? 'en' : world?.locale === 'ru' ? 'ru' : undefined;
  return {
    hasWorld: true,
    needsSetup: isAwaitingSetup(worldStatus.status),
    ...(worldStatus.worldId ? { worldId: worldStatus.worldId } : {}),
    ...(locale ? { locale } : {}),
  };
}

/** Чистые поля свежего мира: тот же набор, что создаёт `init` (без locale, пока язык не выбран). */
export function freshWorldDoc(locale?: Locale): SerializedWorld {
  return {
    nextId: 0,
    conversations: [],
    players: [],
    agents: [],
    items: [],
    objects: SHOP_DEFS.map((d) => ({ id: d.objectId, kind: 'shop', position: d.position })),
    shops: SHOP_DEFS.map((d) => ({
      id: d.id,
      name: d.name,
      zoneId: d.zoneId,
      position: d.position,
      stock: initialShopStock(d.id),
    })),
    plots: PLOT_POSITIONS.map((p, i) => ({ id: 'plot:' + i, x: p.x, y: p.y })),
    nodes: GATHER_NODES.map((n, i) => ({ id: 'node:' + i, kind: n.kind, x: n.x, y: n.y })),
    appleTrees: [],
    fishingSpots: {},
    trades: [],
    tradeInvites: [],
    notes: [],
    constructions: [createTownHallSite()],
    council: emptyCouncil(),
    voting: emptyVoting(),
    news: [],
    lands: [],
    unlockedMechanics: [],
    mechanicCycle: emptyMechanicCycle(),
    mill: emptyMillState(),
    cityName: undefined,
    historicalLocations: undefined,
    locale: locale,
  };
}

export type SetupProfile = { name: string; login: string; pin: string };

/** Валидация имени/логина/PIN для первого мясного админа (reuse account.ts). */
export function validateSetupProfile(
  raw: SetupProfile,
  lang: Locale,
): { ok: true; name: string; login: string; pin: string } | { ok: false; error: string } {
  const nv = validateAccountName(raw.name, lang);
  if (!nv.ok) return { ok: false, error: nv.error };
  const lv = validateAccountLogin(raw.login, lang);
  if (!lv.ok) return { ok: false, error: lv.error };
  const pv = validateAccountPin(raw.pin, lang);
  if (!pv.ok) return { ok: false, error: pv.error };
  return { ok: true, name: nv.name, login: lv.login, pin: pv.pin };
}

/** Проверка занятости имени среди аккаунтов и playerDescriptions (как accounts.register). */
export function hasAccountNameConflict(
  accounts: ReadonlyArray<{ name?: unknown }> | null | undefined,
  descriptions: ReadonlyArray<{ name?: unknown }> | null | undefined,
  name: string,
): boolean {
  const key = accountNameKey(name);
  const matches = (row: { name?: unknown } | null | undefined) =>
    typeof row?.name === 'string' && accountNameKey(row.name) === key;
  return (accounts ?? []).some(matches) || (descriptions ?? []).some(matches);
}

async function findDefaultWorldStatus(db: DatabaseReader) {
  return await db
    .query('worldStatus')
    .filter((q) => q.eq(q.field('isDefault'), true))
    .first();
}

async function deleteAll(ctx: MutationCtx, docs: ReadonlyArray<{ _id: any }>): Promise<number> {
  for (const doc of docs) {
    await ctx.db.delete(doc._id);
  }
  return docs.length;
}

/** Состояние мира для экрана первичной настройки (язык + первый мясной админ). */
export const setupState = query({
  args: {},
  handler: async (ctx): Promise<SetupState> => {
    const worldStatus = await findDefaultWorldStatus(ctx.db);
    if (!worldStatus) {
      return buildSetupState(null, null);
    }
    const world = await ctx.db.get(worldStatus.worldId);
    return buildSetupState(worldStatus, world);
  },
});

/**
 * Первичная настройка нового мира: язык мира, первый аккаунт (мясной админ),
 * очередь создания всего каста на выбранном языке и запуск движка.
 * Доступно только пока мир в статусе `awaitingSetup`.
 */
export const setupWorld = mutation({
  args: {
    lang: v.union(v.literal('ru'), v.literal('en')),
    name: v.string(),
    login: v.string(),
    pin: v.string(),
  },
  handler: async (ctx, args) => {
    const lang: Locale = args.lang;
    const worldStatus = await findDefaultWorldStatus(ctx.db);
    if (!worldStatus) {
      throw new ConvexError(stFor(lang, 'Мир не найден — запустите init'));
    }
    if (!isAwaitingSetup(worldStatus.status)) {
      throw new ConvexError(stFor(lang, 'Мир уже настроен'));
    }
    const profile = validateSetupProfile(args, lang);
    if (!profile.ok) throw new ConvexError(profile.error);
    const { login, name, pin } = profile;

    const accounts = (ctx.db as any).query('playerAccounts');
    const existingByLogin = await accounts
      .withIndex('login', (q: any) => q.eq('login', login))
      .unique();
    if (existingByLogin) {
      throw new ConvexError(stFor(lang, 'Логин уже занят'));
    }
    const allAccounts: any[] = await accounts.collect();
    const descriptions: any[] = await (ctx.db as any).query('playerDescriptions').collect();
    if (hasAccountNameConflict(allAccounts, descriptions, name)) {
      throw new ConvexError(stFor(lang, 'Имя уже занято'));
    }

    const now = Date.now();
    const pinHash = await hashAccountPin(login, pin);
    const sessionToken = newAccountSessionToken(login);
    await ctx.db.insert('playerAccounts' as any, {
      login,
      pinHash,
      sessionToken,
      name,
      role: 'meatAdmin',
      createdAt: now,
      updatedAt: now,
    } as any);

    // Сначала язык мира: createAgent ниже возьмёт карточки на этом языке.
    await ctx.db.patch(worldStatus.worldId, { locale: lang } as any);
    for (let i = 0; i < Descriptions.length; i++) {
      await insertInput(ctx, worldStatus.worldId, 'createAgent', {
        descriptionIndex: i,
      });
    }

    await ctx.db.patch(worldStatus._id, {
      status: 'running',
      pausedAt: undefined,
      pauseReason: undefined,
      llmFailures: undefined,
      llmFailuresWindowStart: undefined,
    });
    await startEngine(ctx, worldStatus.worldId);

    return { ok: true as const, token: sessionToken, login, name, role: 'meatAdmin' as const };
  },
});

/**
 * Вайп мира (только мясной админ): остановить движок, сбросить мир в чистое
 * состояние (как после `init`) и удалить все аккаунты, описания, события, память,
 * сообщения, инпуты и архивы. Мир возвращается в `awaitingSetup` и не тикает
 * до следующего `setupWorld`.
 */
export const wipeWorld = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const worldStatus = await findDefaultWorldStatus(ctx.db);
    if (!worldStatus) {
      throw new ConvexError(stFor('ru', 'Мир не найден'));
    }
    const world = await ctx.db.get(worldStatus.worldId);
    const lang = worldLang(world);
    await requireMeatAdmin(ctx, args.token, lang);

    const engine = await ctx.db.get(worldStatus.engineId);
    if (!engine) {
      throw new ConvexError(stFor(lang, 'Движок мира не найден'));
    }

    // Останавливаем движок и отменяем любые запланированные шаги (generationNumber).
    if (engine.running) {
      await stopEngine(ctx, worldStatus.worldId);
    }
    await ctx.db.patch(worldStatus.engineId, {
      running: false,
      generationNumber: engine.generationNumber + 1,
    });
    await ctx.db.patch(worldStatus._id, {
      status: 'awaitingSetup',
      pausedAt: undefined,
      pauseReason: undefined,
      llmFailures: undefined,
      llmFailuresWindowStart: undefined,
    });

    // Мир — в те же чистые поля, что создаёт init (locale не выбран).
    await ctx.db.patch(worldStatus.worldId, freshWorldDoc() as any);

    // Аккаунты.
    const accounts = await ctx.db.query('playerAccounts').collect();
    await deleteAll(ctx, accounts);

    // Описания этого мира.
    await deleteAll(
      ctx,
      await ctx.db
        .query('playerDescriptions')
        .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
        .collect(),
    );
    await deleteAll(
      ctx,
      await ctx.db
        .query('agentDescriptions')
        .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
        .collect(),
    );

    // События и архивы этого мира.
    await deleteAll(
      ctx,
      await ctx.db
        .query('events')
        .withIndex('by_world_time', (q) => q.eq('worldId', worldStatus.worldId))
        .collect(),
    );
    await deleteAll(
      ctx,
      await ctx.db
        .query('archivedPlayers')
        .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
        .collect(),
    );
    await deleteAll(
      ctx,
      await ctx.db
        .query('archivedConversations')
        .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
        .collect(),
    );
    await deleteAll(
      ctx,
      await ctx.db
        .query('archivedAgents')
        .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
        .collect(),
    );
    await deleteAll(
      ctx,
      await ctx.db
        .query('participatedTogether')
        .withIndex('edge', (q) => q.eq('worldId', worldStatus.worldId))
        .collect(),
    );

    // Сообщения этого мира (и старые без worldId — они тоже про этот мир).
    const messages = await ctx.db.query('messages').collect();
    for (const message of messages) {
      if (!message.worldId || message.worldId === worldStatus.worldId) {
        await ctx.db.delete(message._id);
      }
    }

    // Память и её эмбеддинги (у memories нет worldId — мир один).
    const memories = await ctx.db.query('memories').collect();
    for (const memory of memories) {
      if (memory.embeddingId) {
        const embedding = await ctx.db.get(memory.embeddingId);
        if (embedding) await ctx.db.delete(embedding._id);
      }
      await ctx.db.delete(memory._id);
    }
    const remainingEmbeddings = await ctx.db.query('memoryEmbeddings').collect();
    await deleteAll(ctx, remainingEmbeddings);

    // Очередь инпутов этого движка.
    await deleteAll(
      ctx,
      await ctx.db
        .query('inputs')
        .withIndex('byInputNumber', (q) => q.eq('engineId', worldStatus.engineId))
        .collect(),
    );

    return { ok: true as const };
  },
});

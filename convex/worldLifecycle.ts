import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import { TableNames } from './_generated/dataModel';
import { internalMutation, mutation, query, type DatabaseReader, type MutationCtx } from './_generated/server';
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
  resolveAccountRole,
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
    name: v.optional(v.string()),
    login: v.optional(v.string()),
    pin: v.optional(v.string()),
    // Если передан — мир создаёт уже залогиненный мясной админ (после вайпа):
    // аккаунт не пересоздаётся, выбирается только язык и запускается новый мир.
    token: v.optional(v.string()),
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

    const accounts = (ctx.db as any).query('playerAccounts');
    let sessionToken: string;
    let login: string;
    let name: string;

    if (args.token) {
      // Повторный запуск после вайпа: аккаунт мясного админа сохранён.
      const admin = await requireMeatAdmin(ctx, args.token, lang);
      sessionToken = args.token;
      login = admin.login;
      name = admin.login;
    } else {
      // Первичная настройка: новый админ создаётся только если его ещё нет.
      const allAccounts: any[] = await accounts.collect();
      const hasAdmin = allAccounts.some(
        (a: any) => resolveAccountRole(a, allAccounts) === 'meatAdmin',
      );
      if (hasAdmin) {
        throw new ConvexError(
          stFor(lang, 'Мир уже настроен — войдите как мясной админ и выберите язык'),
        );
      }
      const profile = validateSetupProfile(
        {
          name: args.name ?? '',
          login: args.login ?? '',
          pin: args.pin ?? '',
        },
        lang,
      );
      if (!profile.ok) throw new ConvexError(profile.error);
      login = profile.login;
      name = profile.name;
      const pin = profile.pin;

      const existingByLogin = await accounts
        .withIndex('login', (q: any) => q.eq('login', login))
        .unique();
      if (existingByLogin) {
        throw new ConvexError(stFor(lang, 'Логин уже занят'));
      }
      const descriptions: any[] = await (ctx.db as any).query('playerDescriptions').collect();
      if (hasAccountNameConflict(allAccounts, descriptions, name)) {
        throw new ConvexError(stFor(lang, 'Имя уже занято'));
      }

      const now = Date.now();
      const pinHash = await hashAccountPin(login, pin);
      sessionToken = newAccountSessionToken(login);
      await ctx.db.insert('playerAccounts' as any, {
        login,
        pinHash,
        sessionToken,
        name,
        role: 'meatAdmin',
        createdAt: now,
        updatedAt: now,
      } as any);
    }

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
 * Таблицы прогресса мира, которые вайп очищает батчами (см. wipeWorldStep).
 * Аккаунты (playerAccounts) НЕ входят: креды/роль/сессия остаются, сбрасывается только прогресс.
 */
export const WIPE_OLD_TABLES: TableNames[] = [
  'archivedPlayers',
  'archivedConversations',
  'archivedAgents',
  'participatedTogether',
  'messages',
  'events',
  'memories',
  'memoryEmbeddings',
  'inputs',
];

/** Сколько документов читаем/удаляем в одной транзакции (лимит Convex — 4096 чтений). */
export const WIPE_BATCH_SIZE = 150;

/** Что сбрасываем аккаунту при вайпе: прогресс/привязку к персонажу, но не логин/PIN/роль/сессию. */
export function accountWipePatch(now: number): Record<string, unknown> {
  return {
    profile: undefined,
    playerId: undefined,
    legacyToken: undefined,
    updatedAt: now,
  };
}

/**
 * Вайп мира (только мясной админ): остановить движок, сбросить мир в чистое
 * состояние `awaitingSetup`, сохранив аккаунты (мясной админ остаётся залогинен,
 * у всех аккаунтов сбрасывается только прогресс/персонаж). Тяжёлые таблицы
 * чистятся батчами в `wipeWorldStep`; язык нового мира и его запуск — через
 * мастер настройки (`setupWorld`), уже под тем же админом.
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

    if (worldStatus.status === 'awaitingSetup') {
      return { ok: true as const };
    }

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

    const now = Date.now();
    // Мир — в чистые поля без locale: администратор выберет язык в мастере.
    await ctx.db.patch(worldStatus.worldId, freshWorldDoc() as any);
    await ctx.db.patch(worldStatus._id, {
      status: 'awaitingSetup',
      pausedAt: undefined,
      pauseReason: undefined,
      llmFailures: undefined,
      llmFailuresWindowStart: undefined,
    });

    // Описания старого мира — сразу (их единицы), чтобы мастер не смешал их с новыми.
    for (const doc of await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
      .collect()) {
      await ctx.db.delete(doc._id);
    }
    for (const doc of await ctx.db
      .query('agentDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
      .collect()) {
      await ctx.db.delete(doc._id);
    }

    // Аккаунты остаются; сбрасываем только прогресс/персонажа (как у мясных игроков).
    const accounts = await ctx.db.query('playerAccounts').collect();
    for (const account of accounts) {
      await ctx.db.patch(account._id, accountWipePatch(now) as any);
    }

    await ctx.scheduler.runAfter(0, internal.worldLifecycle.wipeWorldStep, {
      worldId: worldStatus.worldId,
      wipeAt: now,
      tableIndex: 0,
      cursor: null,
    });

    return { ok: true as const };
  },
});

/**
 * Батч-очистка старых таблиц вайпа. Каждый вызов читает не больше
 * WIPE_BATCH_SIZE документов — никакого лимита 4096. Мир после чистки остаётся
 * в `awaitingSetup` и ждёт `setupWorld` от залогиненного мясного админа.
 */
export const wipeWorldStep = internalMutation({
  args: {
    worldId: v.id('worlds'),
    wipeAt: v.number(),
    tableIndex: v.number(),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    if (args.tableIndex >= WIPE_OLD_TABLES.length) return;
    const tableName = WIPE_OLD_TABLES[args.tableIndex];
    const page = await ctx.db
      .query(tableName)
      .withIndex('by_creation_time', (q) => q.lt('_creationTime', args.wipeAt))
      .paginate({ cursor: args.cursor, numItems: WIPE_BATCH_SIZE });
    for (const row of page.page) {
      await ctx.db.delete(row._id);
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.worldLifecycle.wipeWorldStep, {
        ...args,
        cursor: page.continueCursor,
      });
    } else if (args.tableIndex + 1 < WIPE_OLD_TABLES.length) {
      await ctx.scheduler.runAfter(0, internal.worldLifecycle.wipeWorldStep, {
        ...args,
        tableIndex: args.tableIndex + 1,
        cursor: null,
      });
    }
  },
});

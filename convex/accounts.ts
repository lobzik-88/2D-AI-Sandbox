import { ConvexError, v } from 'convex/values';
import { mutation, query } from './_generated/server';
import {
  hashAccountPin,
  newAccountSessionToken,
  validateAccountLogin,
  validateAccountPin,
  validateAccountName,
  accountNameKey,
  resolveAccountRole,
  roleForNewAccount,
  type AccountRole,
} from './aiTown/account';
import { insertInput } from './aiTown/insertInput';
import type { Locale } from './i18n';
import { stFor } from './i18n/server';

/**
 * Регистрация нового персонажа: уникальные логин и имя (без учёта регистра),
 * PIN хранится только хешем. playerId назначается при первом join.
 */
export const register = mutation({
  args: { name: v.string(), login: v.string(), pin: v.string(), lang: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const lang: Locale = args.lang === 'en' ? 'en' : 'ru';
    const nv = validateAccountName(args.name, lang);
    if (!nv.ok) throw new ConvexError(nv.error);
    const lv = validateAccountLogin(args.login, lang);
    if (!lv.ok) throw new ConvexError(lv.error);
    const pv = validateAccountPin(args.pin, lang);
    if (!pv.ok) throw new ConvexError(pv.error);
    const login = lv.login;
    const name = nv.name;
    const nameKey = accountNameKey(name);
    const accounts = (ctx.db as any).query('playerAccounts');
    const existingByLogin = await accounts.withIndex('login', (q: any) => q.eq('login', login)).unique();
    if (existingByLogin) throw new ConvexError(stFor(lang, 'Логин уже занят'));
    const allAccounts: any[] = await accounts.collect();
    if (allAccounts.some((a: any) => typeof a.name === 'string' && accountNameKey(a.name) === nameKey)) {
      throw new ConvexError(stFor(lang, 'Имя уже занято'));
    }
    const descriptions: any[] = await (ctx.db as any).query('playerDescriptions').collect();
    if (descriptions.some((d: any) => typeof d.name === 'string' && accountNameKey(d.name) === nameKey)) {
      throw new ConvexError(stFor(lang, 'Имя уже занято'));
    }
    const now = Date.now();
    const pinHash = await hashAccountPin(login, pv.pin);
    const sessionToken = newAccountSessionToken(login);
    const role = roleForNewAccount(allAccounts, login);
    await ctx.db.insert('playerAccounts' as any, {
      login,
      pinHash,
      sessionToken,
      name,
      role,
      createdAt: now,
      updatedAt: now,
    } as any);
    return { ok: true, login, token: sessionToken, created: true, name, role };
  },
});

/**
 * Текущий аккаунт по сессионному токену: логин, имя и роль.
 * Роль вычисляется через resolveAccountRole, чтобы старые аккаунты без поля
 * role получали chronological fallback без миграции.
 */
export const me = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (!args.token) return null;
    const accounts = (ctx.db as any).query('playerAccounts');
    const account = await accounts
      .withIndex('sessionToken', (q: any) => q.eq('sessionToken', args.token))
      .unique();
    if (!account) return null;
    const allAccounts: any[] = await (ctx.db as any).query('playerAccounts').collect();
    const role: AccountRole = resolveAccountRole(account, allAccounts);
    const name =
      typeof account.name === 'string' && account.name.trim() ? account.name : account.login;
    return { login: account.login as string, name, role };
  },
});

/**
 * Гард для действий мясного админа (вайп мира, выгрузки, язык мира).
 * Бросает ConvexError, если токен не принадлежит админу.
 */
export async function requireMeatAdmin(
  ctx: any,
  token: string,
  lang: Locale = 'ru',
): Promise<{ login: string }> {
  if (!token) throw new ConvexError(stFor(lang, 'Нужны права мясного админа'));
  const accounts = (ctx.db as any).query('playerAccounts');
  const account = await accounts
    .withIndex('sessionToken', (q: any) => q.eq('sessionToken', token))
    .unique();
  if (!account) throw new ConvexError(stFor(lang, 'Сессия устарела — войдите заново'));
  const allAccounts: any[] = await (ctx.db as any).query('playerAccounts').collect();
  const role = resolveAccountRole(account, allAccounts);
  if (role !== 'meatAdmin') {
    throw new ConvexError(stFor(lang, 'Нужны права мясного админа'));
  }
  return { login: account.login as string };
}

/**
 * Вход по логину и PIN. Новый логин создаёт аккаунт; повторный — проверяет PIN.
 * Возвращает сессионный токен (acct:<login>:<секрет>), который клиент кладёт в localStorage.
 */
export const login = mutation({
  args: { login: v.string(), pin: v.string(), lang: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const lang: Locale = args.lang === 'en' ? 'en' : 'ru';
    const lv = validateAccountLogin(args.login, lang);
    if (!lv.ok) throw new ConvexError(lv.error);
    const pv = validateAccountPin(args.pin, lang);
    if (!pv.ok) throw new ConvexError(pv.error);
    const login = lv.login;
    const pinHash = await hashAccountPin(login, pv.pin);
    const now = Date.now();

    const accounts = (ctx.db as any).query('playerAccounts');
    const account = await accounts.withIndex('login', (q: any) => q.eq('login', login)).unique();
    if (!account) {
      throw new ConvexError(stFor(lang, 'Аккаунт не найден — создайте персонажа'));
    }

    if (account.pinHash !== pinHash) {
      throw new ConvexError(stFor(lang, 'Неверный логин или PIN'));
    }

    const sessionToken = newAccountSessionToken(login);
    await ctx.db.patch(account._id, { sessionToken, updatedAt: now } as any);

    // Возврат в свой аккаунт: ротация sessionToken не должна оставлять старого
    // персонажа с прежним токеном и плодить дубль при повторном join.
    // На паузе движок не обработает input — патчим игрока прямо в мире; на ходу шлём rekeyHuman.
    let attachedPlayerId: string | undefined;
    const ws = await ctx.db
      .query('worldStatus')
      .filter((q: any) => q.eq(q.field('isDefault'), true))
      .unique();
    if (ws) {
      const world = await ctx.db.get(ws.worldId);
      if (world) {
        const players = world.players as any[];
        const legacy = account.legacyToken
          ? players.find((p) => p.human === account.legacyToken)
          : undefined;
        const target =
          (account.playerId ? players.find((p) => p.id === account.playerId) : undefined) ??
          legacy;
        if (target) {
          if (ws.status !== 'running') {
            const updated = players.map((p) =>
              p.id === target.id ? { ...p, human: sessionToken } : p,
            );
            await ctx.db.patch(world._id, { players: updated } as any);
          } else {
            await insertInput(ctx, ws.worldId, 'rekeyHuman' as any, {
              playerId: target.id,
              token: sessionToken,
            });
          }
          attachedPlayerId = target.id;
          // Старые отложенные join-инпуты этого аккаунта (например, клик «Войти» на паузе)
          // не должны создать дубль или вернуть прежний токен после возобновления.
          const engine = await ctx.db.get(ws.engineId);
          if (engine) {
            const pending = await (ctx.db as any)
              .query('inputs')
              .withIndex('byInputNumber', (q: any) =>
                q.eq('engineId', ws.engineId).gt('number', engine.processedInputNumber ?? 0),
              )
              .collect();
            for (const inp of pending) {
              const inputArgs = inp.args ?? {};
              if (
                inp.name === 'join' &&
                typeof inputArgs.tokenIdentifier === 'string' &&
                inputArgs.tokenIdentifier.startsWith(`acct:${login}:`)
              ) {
                await (ctx.db as any).delete(inp._id);
              }
            }
          }
          await ctx.db.patch(account._id, {
            legacyToken: undefined,
            playerId: target.id,
            updatedAt: now,
          } as any);
        }
      }
    }

    return {
      ok: true,
      login,
      token: sessionToken,
      created: false,
      ...(attachedPlayerId ? { attachedPlayerId } : {}),
    };
  },
});

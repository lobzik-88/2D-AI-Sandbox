import { ConvexError, v } from 'convex/values';
import { mutation } from './_generated/server';
import {
  hashAccountPin,
  newAccountSessionToken,
  validateAccountLogin,
  validateAccountPin,
} from './aiTown/account';
import { insertInput } from './aiTown/insertInput';

/**
 * Вход по логину и PIN. Новый логин создаёт аккаунт; повторный — проверяет PIN.
 * Возвращает сессионный токен (acct:<login>:<секрет>), который клиент кладёт в localStorage.
 */
export const login = mutation({
  args: { login: v.string(), pin: v.string() },
  handler: async (ctx, args) => {
    const lv = validateAccountLogin(args.login);
    if (!lv.ok) throw new ConvexError(lv.error);
    const pv = validateAccountPin(args.pin);
    if (!pv.ok) throw new ConvexError(pv.error);
    const login = lv.login;
    const pinHash = await hashAccountPin(login, pv.pin);
    const now = Date.now();

    const accounts = (ctx.db as any).query('playerAccounts');
    let account = await accounts.withIndex('login', (q: any) => q.eq('login', login)).unique();
    if (!account) {
      const sessionToken = newAccountSessionToken(login);
      await ctx.db.insert('playerAccounts' as any, {
        login,
        pinHash,
        sessionToken,
        createdAt: now,
        updatedAt: now,
      } as any);
      return { ok: true, login, token: sessionToken, created: true };
    }

    if (account.pinHash !== pinHash) {
      throw new ConvexError('Неверный логин или PIN');
    }

    const sessionToken = newAccountSessionToken(login);
    await ctx.db.patch(account._id, { sessionToken, updatedAt: now } as any);

    // Одноразовая миграция старого игрока (p:2082 на UUID-токене):
    // если движок на паузе — патчим токен прямо в мире; если идёт — шлём input rekeyHuman.
    let attachedPlayerId: string | undefined;
    if (account.legacyToken) {
      const ws = await ctx.db
        .query('worldStatus')
        .filter((q: any) => q.eq(q.field('isDefault'), true))
        .unique();
      if (ws) {
        const world = await ctx.db.get(ws.worldId);
        if (world) {
          const legacy = (world.players as any[]).find((p) => p.human === account.legacyToken);
          if (legacy) {
            if (ws.status !== 'running') {
              const players = (world.players as any[]).map((p) =>
                p.id === legacy.id ? { ...p, human: sessionToken } : p,
              );
              await ctx.db.patch(world._id, { players } as any);
            } else {
              await insertInput(ctx, ws.worldId, 'rekeyHuman' as any, {
                playerId: legacy.id,
                token: sessionToken,
              });
            }
            attachedPlayerId = legacy.id;
            await ctx.db.patch(account._id, {
              legacyToken: undefined,
              playerId: legacy.id,
              updatedAt: now,
            } as any);
          }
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

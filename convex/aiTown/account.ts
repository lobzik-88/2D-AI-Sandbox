import { Infer, v } from 'convex/values';
import { capsuleDataValidator } from './crafting';
import { HUNGER_START } from '../constants';
import type { Locale } from '../i18n';
import { stFor } from '../i18n/server';

export const accountInventoryCellValidator = v.union(
  v.object({
    itemType: v.string(),
    count: v.number(),
    capsule: v.optional(capsuleDataValidator),
  }),
  v.null(),
);

export const accountEquipmentValidator = v.object({
  hat: v.optional(v.string()),
  outfit: v.optional(v.string()),
  sandals: v.optional(v.string()),
  leftHand: v.optional(v.string()),
  rightHand: v.optional(v.string()),
  mittens: v.optional(v.string()),
});

export const accountProfileValidator = v.object({
  inventory: v.optional(v.array(accountInventoryCellValidator)),
  equipment: v.optional(accountEquipmentValidator),
  gold: v.optional(v.number()),
  knownRecipes: v.optional(v.array(v.string())),
  hunger: v.optional(v.number()),
});
export type AccountProfile = Infer<typeof accountProfileValidator>;

/** Роль аккаунта: мясной админ (первый аккаунт мира) или обычный мясной пользователь. */
export const accountRoleValidator = v.union(v.literal('meatAdmin'), v.literal('meatUser'));
export type AccountRole = Infer<typeof accountRoleValidator>;

type AccountRoleLike = {
  role?: unknown;
  createdAt?: unknown;
  _creationTime?: unknown;
  login?: unknown;
  _id?: unknown;
};

function accountTimestamp(account: AccountRoleLike): number {
  if (typeof account.createdAt === 'number') return account.createdAt;
  if (typeof account._creationTime === 'number') return account._creationTime;
  return Number.POSITIVE_INFINITY;
}

function compareAccountsChronologically(a: AccountRoleLike, b: AccountRoleLike): number {
  const ta = accountTimestamp(a);
  const tb = accountTimestamp(b);
  if (ta !== tb) return ta < tb ? -1 : 1;
  const ka = `${typeof a.login === 'string' ? a.login : ''}:${typeof a._id === 'string' ? a._id : ''}`;
  const kb = `${typeof b.login === 'string' ? b.login : ''}:${typeof b._id === 'string' ? b._id : ''}`;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

function sameAccount(a: AccountRoleLike, b: AccountRoleLike): boolean {
  if (a === b) return true;
  if (typeof a._id === 'string' && typeof b._id === 'string') return a._id === b._id;
  if (typeof a.login === 'string' && typeof b.login === 'string') return a.login === b.login;
  return false;
}

function isExplicitRole(role: unknown): role is AccountRole {
  return role === 'meatAdmin' || role === 'meatUser';
}

/**
 * Роль нового аккаунта при регистрации: мясной админ достаётся самому первому
 * аккаунту в пустой системе (список может содержать только сам регистрируемый
 * аккаунт — его исключаем). Все последующие — мясные пользователи.
 */
export function roleForNewAccount(existingAccounts: AccountRoleLike[], newLogin?: string): AccountRole {
  const accounts = (Array.isArray(existingAccounts) ? existingAccounts : []).filter(
    (a): a is AccountRoleLike => !!a && !(newLogin && a.login === newLogin),
  );
  if (accounts.length === 0) return 'meatAdmin';
  return 'meatUser';
}

/**
 * Чистое вычисление роли аккаунта.
 * - Явно сохранённая роль всегда главнее.
 * - Старые аккаунты без поля role: если в системе нет явного meatAdmin, то
 *   мясным админом считается самый ранний по createdAt (chronological fallback),
 *   чтобы существующие миры не остались без админа без миграции.
 */
export function resolveAccountRole(account: AccountRoleLike | undefined | null, allAccounts: AccountRoleLike[]): AccountRole {
  if (!account) return 'meatUser';
  if (isExplicitRole(account.role)) return account.role;
  const accounts = (Array.isArray(allAccounts) ? allAccounts : []).filter(
    (a): a is AccountRoleLike => !!a,
  );
  if (accounts.some((a) => a.role === 'meatAdmin')) return 'meatUser';
  const legacy = accounts.filter((a) => !isExplicitRole(a.role));
  const candidates = legacy.some((a) => sameAccount(a, account)) ? legacy : [...legacy, account];
  if (candidates.length === 0) return 'meatUser';
  let earliest = candidates[0];
  for (const candidate of candidates.slice(1)) {
    if (compareAccountsChronologically(candidate, earliest) < 0) earliest = candidate;
  }
  return sameAccount(earliest, account) ? 'meatAdmin' : 'meatUser';
}

export const ACCOUNT_LOGIN_RE = /^[a-z0-9_]{4,16}$/;
export const ACCOUNT_PIN_RE = /^\d{4}$/;
export const ACCOUNT_NAME_MIN = 2;
export const ACCOUNT_NAME_MAX = 24;

export function validateAccountLogin(raw: string, lang: Locale = 'ru'): { ok: true; login: string } | { ok: false; error: string } {
  const login = String(raw ?? '').trim().toLowerCase();
  if (!ACCOUNT_LOGIN_RE.test(login)) {
    return { ok: false, error: stFor(lang, 'Логин: 4–16 символов, латиница/цифры/_') };
  }
  return { ok: true, login };
}

/** Нормализованное имя персонажа: trim, схлопнутые пробелы. */
export function normalizeAccountName(raw: string): string {
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/\s+/g, ' ');
}

/** Ключ сравнения имён без учёта регистра. */
export function accountNameKey(raw: string): string {
  return normalizeAccountName(raw).toLowerCase();
}

/** Имя персонажа: 2–24 символа, кириллица/латиница/цифры/пробел/дефис. */
export function validateAccountName(raw: string, lang: Locale = 'ru'): { ok: true; name: string } | { ok: false; error: string } {
  if (/[\u0000-\u001f\u007f]/.test(String(raw ?? ''))) {
    return { ok: false, error: stFor(lang, 'Имя: недопустимые символы') };
  }
  const name = normalizeAccountName(raw);
  if (name.length < ACCOUNT_NAME_MIN || name.length > ACCOUNT_NAME_MAX) {
    return { ok: false, error: stFor(lang, 'Имя: от 2 до 24 символов') };
  }
  if (!/^[A-Za-zА-Яа-яЁё0-9 -]+$/.test(name)) {
    return { ok: false, error: stFor(lang, 'Имя: только буквы, цифры, пробел и дефис') };
  }
  return { ok: true, name };
}

export function validateAccountPin(raw: string, lang: Locale = 'ru'): { ok: true; pin: string } | { ok: false; error: string } {
  const pin = String(raw ?? '').trim();
  if (!ACCOUNT_PIN_RE.test(pin)) {
    return { ok: false, error: stFor(lang, 'PIN: ровно 4 цифры') };
  }
  return { ok: true, pin };
}

/** SHA-256(login:pin:salt) в hex; не храним PIN открытым текстом. */
export async function hashAccountPin(login: string, pin: string): Promise<string> {
  const bytes = new TextEncoder().encode(`ai-town:${login}:${pin}:v1`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const f = () => 'node:crypto';
  const nodeCrypto = (await import(f())) as typeof import('crypto');
  return nodeCrypto.createHash('sha256').update(bytes).digest('hex');
}

function randomHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return [...arr].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Сессионный токен аккаунта: acct:<login>:<секрет>. */
export function newAccountSessionToken(login: string): string {
  return `acct:${login}:${randomHex(16)}`;
}

export function accountLoginFromToken(token: string | undefined | null): string | undefined {
  if (!token || !token.startsWith('acct:')) return undefined;
  const rest = token.slice(5);
  const idx = rest.indexOf(':');
  if (idx <= 0) return undefined;
  const login = rest.slice(0, idx);
  return ACCOUNT_LOGIN_RE.test(login) ? login : undefined;
}

export function profileFromPlayer(player: any): AccountProfile {
  return {
    inventory: Array.isArray(player?.inventory) ? player.inventory : [],
    equipment: player?.equipment ?? {},
    gold: typeof player?.gold === 'number' ? player.gold : 0,
    knownRecipes: Array.isArray(player?.knownRecipes) ? player.knownRecipes : [],
    hunger: typeof player?.hunger === 'number' ? player.hunger : HUNGER_START,
  };
}

export function accountProfilesEqual(a: any, b: any): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

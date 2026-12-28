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

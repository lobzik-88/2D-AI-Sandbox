import { addItemsToInventory, removeItemsFromInventory, Inventory, totalItemCount } from './inventory';
import { getItemType } from './itemTypes';
import { distance } from '../util/geometry';
import { st } from '../i18n/server';

export interface TradeLine {
  itemType: string;
  count: number;
}

export interface TradeOffer {
  items: TradeLine[];
  gold: number;
}

export interface Trade {
  id: string;
  aId: string;
  bId: string;
  aOffer: TradeOffer;
  bOffer: TradeOffer;
  aConfirmed: boolean;
  bConfirmed: boolean;
  created: number;
  // 'trade' (both sides give something) or 'gift' (aId gives, bId receives deterministically).
  kind?: string;
}

export const TRADE_DISTANCE = 1.5;
export const TRADE_BREAK_DISTANCE = 2.5;
// A deal has 60s to be agreed and then 30s "last call" countdown; after that it expires.
export const TRADE_NEGOTIATION_MS = 60_000;
export const TRADE_LAST_CALL_MS = 30_000;
export const TRADE_EXPIRE_MS = TRADE_NEGOTIATION_MS + TRADE_LAST_CALL_MS;

export function emptyOffer(): TradeOffer {
  return { items: [], gold: 0 };
}

export function normalizeOffer(offer: TradeOffer): TradeOffer {
  const merged = new Map<string, number>();
  for (const line of offer.items) {
    if (!Number.isInteger(line.count) || line.count <= 0) {
      continue;
    }
    const prev = merged.get(line.itemType) ?? 0;
    merged.set(line.itemType, prev + line.count);
  }
  const items = Array.from(merged.entries()).map(([itemType, count]) => ({ itemType, count }));
  return { items, gold: Math.max(0, Math.floor(offer.gold)) };
}

export function validateOffer(
  offer: TradeOffer,
  inventory: Inventory,
  gold: number,
): { ok: true } | { ok: false; error: string } {
  for (const line of offer.items) {
    const have = totalItemCount(inventory, line.itemType);
    if (have < line.count) {
      const info = getItemType(line.itemType);
      const name = info?.name ?? line.itemType;
      return { ok: false, error: st('Не хватает предметов: {name}', { name }) };
    }
  }
  if (offer.gold > gold) {
    return { ok: false, error: st('Недостаточно золота') };
  }
  return { ok: true };
}

export function setTradeOffer(
  trade: Trade,
  side: 'a' | 'b',
  offer: TradeOffer,
  inventory: Inventory,
  gold: number,
): { ok: true; trade: Trade } | { ok: false; error: string } {
  const normalized = normalizeOffer(offer);
  const validation = validateOffer(normalized, inventory, gold);
  if (!validation.ok) {
    return validation;
  }
  const updated = side === 'a' ? { ...trade, aOffer: normalized, aConfirmed: false, bConfirmed: false }
    : { ...trade, bOffer: normalized, aConfirmed: false, bConfirmed: false };
  return { ok: true, trade: updated };
}

export function setTradeConfirmed(trade: Trade, side: 'a' | 'b', confirmed: boolean): Trade {
  if (side === 'a') {
    return { ...trade, aConfirmed: confirmed };
  }
  return { ...trade, bConfirmed: confirmed };
}

export function isReadyToSettle(trade: Trade): boolean {
  return trade.aConfirmed && trade.bConfirmed;
}

export function settleTrade(
  trade: Trade,
  aInv: Inventory,
  aGold: number,
  bInv: Inventory,
  bGold: number,
): { ok: true; aInv: Inventory; aGold: number; bInv: Inventory; bGold: number }
  | { ok: false; error: string } {

  const aOk = validateOffer(trade.aOffer, aInv, aGold);
  if (!aOk.ok) return aOk;
  const bOk = validateOffer(trade.bOffer, bInv, bGold);
  if (!bOk.ok) return bOk;

  let aInvCopy = aInv.map((cell) => (cell != null ? { ...cell } : null));
  let bInvCopy = bInv.map((cell) => (cell != null ? { ...cell } : null));
  let aGoldCopy = aGold;
  let bGoldCopy = bGold;

  // Remove A's items, add B's items
  for (const line of trade.aOffer.items) {
    const r = removeItemsFromInventory(aInvCopy, line.itemType, line.count);
    aInvCopy = r.inventory;
  }
  for (const line of trade.bOffer.items) {
    const r = addItemsToInventory(aInvCopy, line.itemType, line.count);
    if (r.added < line.count) {
      return { ok: false, error: st('Нет места в инвентаре') };
    }
    aInvCopy = r.inventory;
  }

  // Remove B's items, add A's items
  for (const line of trade.bOffer.items) {
    const r = removeItemsFromInventory(bInvCopy, line.itemType, line.count);
    bInvCopy = r.inventory;
  }
  for (const line of trade.aOffer.items) {
    const r = addItemsToInventory(bInvCopy, line.itemType, line.count);
    if (r.added < line.count) {
      return { ok: false, error: st('Нет места в инвентаре') };
    }
    bInvCopy = r.inventory;
  }

  // Gold exchange
  aGoldCopy = aGoldCopy - trade.aOffer.gold + trade.bOffer.gold;
  bGoldCopy = bGoldCopy - trade.bOffer.gold + trade.aOffer.gold;

  return { ok: true, aInv: aInvCopy, aGold: aGoldCopy, bInv: bInvCopy, bGold: bGoldCopy };
}

export function pruneTrades(
  trades: Trade[],
  positions: Map<string, { x: number; y: number }>,
): Trade[] {
  return trades.filter((t) => {
    const aPos = positions.get(t.aId);
    const bPos = positions.get(t.bId);
    if (aPos == null || bPos == null) return false;
    return distance(aPos, bPos) <= TRADE_BREAK_DISTANCE;
  });
}

export type TradeInviteKind = 'trade' | 'gift';

export interface TradeInvite {
  id: string;
  fromId: string;
  toId: string;
  kind: TradeInviteKind;
  created: number;
  acceptedAt?: number;
}

export const TRADE_INVITE_TTL_MS = 300_000;
export const TRADE_INVITE_WALK_TTL_MS = 120_000;

export function pruneInvites(invites: TradeInvite[], now: number): TradeInvite[] {
  return invites.filter((i) =>
    i.acceptedAt != null
      ? now - i.acceptedAt < TRADE_INVITE_WALK_TTL_MS
      : now - i.created < TRADE_INVITE_TTL_MS,
  );
}

export function findInviteBetween(
  invites: TradeInvite[],
  aId: string,
  bId: string,
): TradeInvite | undefined {
  return invites.find(
    (i) => (i.fromId === aId && i.toId === bId) || (i.fromId === bId && i.toId === aId),
  );
}

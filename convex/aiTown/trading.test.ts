import {
  emptyOffer,
  normalizeOffer,
  validateOffer,
  setTradeOffer,
  setTradeConfirmed,
  isReadyToSettle,
  settleTrade,
  pruneTrades,
  emptyOffer as _emptyOffer,
  TradeOffer,
  Trade,
} from './trading';
import { emptyInventory, Inventory, totalItemCount } from './inventory';
import { allocGameId } from './ids';
import { TRADE_BREAK_DISTANCE } from './trading';

/* ---------- normalizeOffer ---------- */

describe('normalizeOffer', () => {
  it('drops zero-count and negative-count lines', () => {
    const input: TradeOffer = {
      items: [
        { itemType: 'stick', count: 0 },
        { itemType: 'stone', count: -1 },
      ],
      gold: 5,
    };
    const result = normalizeOffer(input);
    expect(result.items).toEqual([]);
    expect(result.gold).toBe(5);
  });

  it('drops fractional-count lines', () => {
    const input: TradeOffer = {
      items: [{ itemType: 'stick', count: 1.5 }],
      gold: 0,
    };
    const result = normalizeOffer(input);
    expect(result.items).toEqual([]);
  });

  it('merges duplicate itemTypes (sum)', () => {
    const input: TradeOffer = {
      items: [
        { itemType: 'stick', count: 2 },
        { itemType: 'stick', count: 3 },
      ],
      gold: 0,
    };
    const result = normalizeOffer(input);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toEqual({ itemType: 'stick', count: 5 });
  });

  it('clamps gold to >= 0 and floors', () => {
    expect(normalizeOffer({ items: [], gold: -1.9 }).gold).toBe(0);
    expect(normalizeOffer({ items: [], gold: 2.7 }).gold).toBe(2);
    expect(normalizeOffer({ items: [], gold: 0 }).gold).toBe(0);
  });

  it('keeps valid distinct items', () => {
    const input: TradeOffer = {
      items: [
        { itemType: 'stick', count: 2 },
        { itemType: 'stone', count: 1 },
      ],
      gold: 3,
    };
    const result = normalizeOffer(input);
    expect(result.items).toHaveLength(2);
    expect(result.gold).toBe(3);
  });
});

/* ---------- validateOffer ---------- */

describe('validateOffer', () => {
  it('ok when inventory has enough', () => {
    const inv: Inventory = emptyInventory();
    const cell = { itemType: 'stick', count: 5 };
    inv[0] = cell;
    const result = validateOffer({ items: [{ itemType: 'stick', count: 3 }], gold: 0 }, inv, 10);
    expect(result).toEqual({ ok: true });
  });

  it('error when not enough items — name from getItemType', () => {
    const inv: Inventory = emptyInventory();
    inv[0] = { itemType: 'stick', count: 2 };
    const result = validateOffer({ items: [{ itemType: 'stick', count: 5 }], gold: 0 }, inv, 10);
    expect(result).toEqual({ ok: false, error: 'Не хватает предметов: Палка' });
  });

  it('error when not enough gold', () => {
    const inv: Inventory = emptyInventory();
    const result = validateOffer({ items: [], gold: 10 }, inv, 5);
    expect(result).toEqual({ ok: false, error: 'Недостаточно золота' });
  });
});

/* ---------- setTradeOffer ---------- */

describe('setTradeOffer', () => {
  it('sets offer and resets both confirmed', () => {
    const aId = allocGameId('agents', 1);
    const bId = allocGameId('agents', 2);
    const trade: Trade = {
      id: 't-1', aId, bId,
      aOffer: { items: [], gold: 0 },
      bOffer: { items: [{ itemType: 'stone', count: 1 }], gold: 2 },
      aConfirmed: true,
      bConfirmed: true,
      created: 1000,
    };
    const inv: Inventory = emptyInventory();
    inv[0] = { itemType: 'stick', count: 1 };
    const result = setTradeOffer(trade, 'a', { items: [{ itemType: 'stick', count: 1 }], gold: 0 }, inv, 0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.trade.aOffer.items).toHaveLength(1);
    expect(result.trade.aConfirmed).toBe(false);
    expect(result.trade.bConfirmed).toBe(false);
    // bOffer unchanged
    expect(result.trade.bOffer.items).toHaveLength(1);
    expect(result.trade.bOffer.items[0]?.itemType).toBe('stone');
  });

  it('modifying other side does not affect first side', () => {
    const aId = allocGameId('agents', 1);
    const bId = allocGameId('agents', 2);
    const trade: Trade = {
      id: 't-1', aId, bId,
      aOffer: { items: [{ itemType: 'stick', count: 1 }], gold: 0 },
      bOffer: { items: [], gold: 0 },
      aConfirmed: false, bConfirmed: false, created: 1000,
    };
    const inv: Inventory = emptyInventory();
    inv[0] = { itemType: 'stone', count: 2 };
    const result = setTradeOffer(trade, 'b', { items: [{ itemType: 'stone', count: 2 }], gold: 0 }, inv, 0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.trade.aOffer.items).toHaveLength(1);
    expect(result.trade.aOffer.items[0]?.itemType).toBe('stick');
    expect(result.trade.bOffer.items[0]?.itemType).toBe('stone');
  });

  it('error — trade unchanged', () => {
    const aId = allocGameId('agents', 1);
    const bId = allocGameId('agents', 2);
    const trade: Trade = {
      id: 't-1', aId, bId,
      aOffer: emptyOffer(), bOffer: emptyOffer(),
      aConfirmed: false, bConfirmed: false, created: 1000,
    };
    const inv: Inventory = emptyInventory();
    const result = setTradeOffer(trade, 'a', { items: [{ itemType: 'stick', count: 1 }], gold: 0 }, inv, 0);
    expect(result.ok).toBe(false);
  });
});

/* ---------- setTradeConfirmed / isReadyToSettle ---------- */

describe('setTradeConfirmed / isReadyToSettle', () => {
  it('sets one side confirmed', () => {
    const trade: Trade = {
      id: 't-1', aId: 'a-1', bId: 'a-2',
      aOffer: emptyOffer(), bOffer: emptyOffer(),
      aConfirmed: false, bConfirmed: false, created: 1000,
    };
    const updated = setTradeConfirmed(trade, 'a', true);
    expect(updated.aConfirmed).toBe(true);
    expect(updated.bConfirmed).toBe(false);
    expect(isReadyToSettle(updated)).toBe(false);
  });

  it('both confirmed → ready', () => {
    const trade: Trade = {
      id: 't-1', aId: 'a-1', bId: 'a-2',
      aOffer: emptyOffer(), bOffer: emptyOffer(),
      aConfirmed: true, bConfirmed: true, created: 1000,
    };
    expect(isReadyToSettle(trade)).toBe(true);
  });

  it('re-confirming does nothing unexpected', () => {
    const trade: Trade = {
      id: 't-1', aId: 'a-1', bId: 'a-2',
      aOffer: emptyOffer(), bOffer: emptyOffer(),
      aConfirmed: true, bConfirmed: true, created: 1000,
    };
    const updated = setTradeConfirmed(trade, 'a', true);
    expect(isReadyToSettle(updated)).toBe(true);
  });
});

/* ---------- settleTrade ---------- */

describe('settleTrade', () => {
  it('item ↔ item exchange', () => {
    const aInv: Inventory = emptyInventory();
    aInv[0] = { itemType: 'stick', count: 1 };
    const bInv: Inventory = emptyInventory();
    bInv[0] = { itemType: 'stone', count: 2 };
    const trade: Trade = {
      id: 't-1', aId: 'a-1', bId: 'a-2',
      aOffer: { items: [{ itemType: 'stick', count: 1 }], gold: 0 },
      bOffer: { items: [{ itemType: 'stone', count: 2 }], gold: 0 },
      aConfirmed: true, bConfirmed: true, created: 1000,
    };
    const result = settleTrade(trade, aInv, 10, bInv, 10);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // a gave stick, got stone x2
    expect(totalItemCount(result.aInv, 'stick')).toBe(0);
    expect(totalItemCount(result.aInv, 'stone')).toBe(2);
    // b gave stone x2, got stick
    expect(totalItemCount(result.bInv, 'stone')).toBe(0);
    expect(totalItemCount(result.bInv, 'stick')).toBe(1);
    expect(result.aGold).toBe(10);
    expect(result.bGold).toBe(10);
  });

  it('gift (aOffer empty → items move to b)', () => {
    const aInv: Inventory = emptyInventory();
    aInv[0] = { itemType: 'stick', count: 1 };
    const bInv: Inventory = emptyInventory();
    const trade: Trade = {
      id: 't-1', aId: 'a-1', bId: 'a-2',
      aOffer: { items: [{ itemType: 'stick', count: 1 }], gold: 0 },
      bOffer: { items: [], gold: 0 },
      aConfirmed: true, bConfirmed: true, created: 1000,
    };
    const result = settleTrade(trade, aInv, 10, bInv, 10);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(totalItemCount(result.aInv, 'stick')).toBe(0);
    expect(totalItemCount(result.bInv, 'stick')).toBe(1);
    expect(result.aGold).toBe(10);
    expect(result.bGold).toBe(10);
  });

  it('gold both sides', () => {
    const aInv: Inventory = emptyInventory();
    const bInv: Inventory = emptyInventory();
    const trade: Trade = {
      id: 't-1', aId: 'a-1', bId: 'a-2',
      aOffer: emptyOffer(), bOffer: { items: [], gold: 3 },
      aConfirmed: true, bConfirmed: true, created: 1000,
    };
    const result = settleTrade(trade, aInv, 10, bInv, 5);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // a pays 0, receives 3 → 13; b pays 3, receives 0 → 2
    expect(result.aGold).toBe(13);
    expect(result.bGold).toBe(2);
  });

  it('not enough items → error', () => {
    const aInv: Inventory = emptyInventory();
    aInv[0] = { itemType: 'stick', count: 2 };
    const bInv: Inventory = emptyInventory();
    const trade: Trade = {
      id: 't-1', aId: 'a-1', bId: 'a-2',
      aOffer: { items: [{ itemType: 'stick', count: 3 }], gold: 0 },
      bOffer: emptyOffer(),
      aConfirmed: true, bConfirmed: true, created: 1000,
    };
    const result = settleTrade(trade, aInv, 0, bInv, 0);
    expect(result.ok).toBe(false);
  });

  it('recipient inventory full → "Нет места в инвентаре"', () => {
    const aInv: Inventory = emptyInventory();
    aInv[0] = { itemType: 'stick', count: 1 };
    // b is full: 36 полных клеток (дефрагментация места не освободит)
    const bInv: Inventory = emptyInventory();
    for (let i = 0; i < 36; i++) {
      bInv[i] = { itemType: 'bread', count: 10 };
    }
    // A offers a stick, B offers nothing — b's inventory stays full (no removals)
    const trade: Trade = {
      id: 't-1', aId: 'a-1', bId: 'a-2',
      aOffer: { items: [{ itemType: 'stick', count: 1 }], gold: 0 },
      bOffer: emptyOffer(),
      aConfirmed: true, bConfirmed: true, created: 1000,
    };
    const result = settleTrade(trade, aInv, 0, bInv, 0);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Нет места в инвентаре');
    }
  });

  it('input inventories unchanged on failure', () => {
    const aInv: Inventory = emptyInventory();
    aInv[0] = { itemType: 'stick', count: 1 };
    const bInv: Inventory = emptyInventory();
    // full
    for (let i = 0; i < 36; i++) {
      bInv[i] = { itemType: 'coin', count: 1 };
    }
    const trade: Trade = {
      id: 't-1', aId: 'a-1', bId: 'a-2',
      aOffer: { items: [{ itemType: 'stick', count: 1 }], gold: 0 },
      bOffer: emptyOffer(),
      aConfirmed: true, bConfirmed: true, created: 1000,
    };
    settleTrade(trade, aInv, 0, bInv, 0); // fails
    // original inventories untouched
    expect(totalItemCount(aInv, 'stick')).toBe(1);
    expect(totalItemCount(bInv, 'coin')).toBe(36);
  });
});

/* ---------- pruneTrades ---------- */

describe('pruneTrades', () => {
  it('both nearby → trade stays', () => {
    const aId = allocGameId('agents', 1);
    const bId = allocGameId('agents', 2);
    const trade: Trade = {
      id: 't-1', aId, bId,
      aOffer: emptyOffer(), bOffer: emptyOffer(),
      aConfirmed: true, bConfirmed: true, created: 1000,
    };
    const positions = new Map<string, { x: number; y: number }>([
      [aId, { x: 0, y: 0 }],
      [bId, { x: 1, y: 0 }],
    ]);
    expect(pruneTrades([trade], positions)).toHaveLength(1);
  });

  it('participant left → trade removed', () => {
    const aId = allocGameId('agents', 1);
    const bId = allocGameId('agents', 2);
    const trade: Trade = {
      id: 't-1', aId, bId,
      aOffer: emptyOffer(), bOffer: emptyOffer(),
      aConfirmed: true, bConfirmed: true, created: 1000,
    };
    const positions = new Map<string, { x: number; y: number }>([
      [aId, { x: 0, y: 0 }],
      // bId missing
    ]);
    expect(pruneTrades([trade], positions)).toHaveLength(0);
  });

  it('distance > TRADE_BREAK_DISTANCE → removed', () => {
    const aId = allocGameId('agents', 1);
    const bId = allocGameId('agents', 2);
    const trade: Trade = {
      id: 't-1', aId, bId,
      aOffer: emptyOffer(), bOffer: emptyOffer(),
      aConfirmed: true, bConfirmed: true, created: 1000,
    };
    const positions = new Map<string, { x: number; y: number }>([
      [aId, { x: 0, y: 0 }],
      [bId, { x: TRADE_BREAK_DISTANCE + 0.1, y: 0 }],
    ]);
    expect(pruneTrades([trade], positions)).toHaveLength(0);
  });
});

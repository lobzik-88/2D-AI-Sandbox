import { sellPrice, SHOP_STALL, SHOP_APPROACH, SHOP_ASSORTMENT, buyPrice, exchangeItems, initialShopStock, stockOf, SHOP_INITIAL_STOCK, ShopStockEntry } from './shop';
import { emptyInventory, INVENTORY_SIZE } from './inventory';
import { ZONES, findZoneAt } from '../../data/zones';
import { ITEM_TYPES, getItemType } from './itemTypes';

// Stock fixture mirroring the owner rule: base resources + clothes only.
const AMPLE_STOCK: ShopStockEntry[] = [
  { itemType: 'stick', count: 10 },
  { itemType: 'stone', count: 10 },
  { itemType: 'rope', count: 10 },
  { itemType: 'hat', count: 5 },
  { itemType: 'outfit', count: 5 },
  { itemType: 'sandals', count: 5 },
  { itemType: 'mittens', count: 5 },
];

describe('sellPrice', () => {
  it('bread → 3', () => {
    expect(sellPrice('bread')).toBe(3);
  });

  it('gem → 20', () => {
    expect(sellPrice('gem')).toBe(20);
  });

  it('unknown type → undefined', () => {
    expect(sellPrice('dragon_scale')).toBeUndefined();
  });
});

describe('shop location', () => {
  it('SHOP_APPROACH tile is in the shop zone', () => {
    expect(findZoneAt(ZONES, SHOP_APPROACH.x, SHOP_APPROACH.y)?.id).toBe('shop');
  });

  it('SHOP_STALL position tile is in the shop zone', () => {
    expect(findZoneAt(ZONES, SHOP_STALL.position.x, SHOP_STALL.position.y)?.id).toBe('shop');
  });
});

describe('assortment (owner rule 20.12: base resources + seeds + food + clothes)', () => {
  it('sells exactly base resources, seeds, food and clothes', () => {
    expect(SHOP_ASSORTMENT.map((l) => l.itemType).sort()).toEqual(
      ['apple', 'bread', 'fish', 'hat', 'mittens', 'outfit', 'pie', 'rope', 'sandals', 'seeds', 'stick', 'stone'].sort(),
    );
  });

  it('does NOT sell tools, compass, treasures or misc materials', () => {
    for (const id of ['hammer_1', 'hammer_2', 'hoe_1', 'hoe_2', 'fishing_rod_1', 'fishing_rod_2', 'stone_knife_1', 'stone_knife_2', 'compass', 'flower', 'book', 'gem', 'coin']) {
      expect(buyPrice(id)).toBeUndefined();
    }
  });
});

describe('buyPrice', () => {
  it('stick → 2', () => {
    expect(buyPrice('stick')).toBe(2);
  });

  it('rope → 6', () => {
    expect(buyPrice('rope')).toBe(6);
  });

  it('hat → 10', () => {
    expect(buyPrice('hat')).toBe(10);
  });

  it('seeds → 4', () => {
    expect(buyPrice('seeds')).toBe(4);
  });

  it('stone → 50 (owner rule: pricey stone)', () => {
    expect(buyPrice('stone')).toBe(50);
  });

  it('gem → undefined', () => {
    expect(buyPrice('gem')).toBeUndefined();
  });

  it('coin → undefined', () => {
    expect(buyPrice('coin')).toBeUndefined();
  });

  it('unknown → undefined', () => {
    expect(buyPrice('nope')).toBeUndefined();
  });
});

describe('SHOP_ASSORTMENT price rule', () => {
  it.each(SHOP_ASSORTMENT.filter((l) => l.itemType !== 'stone'))('buyPrice($itemType) === 2 * value', ({ itemType }) => {
    const info = getItemType(itemType);
    expect(info).toBeDefined();
    expect(buyPrice(itemType)).toBe(2 * info!.value);
  });

  it('stone is the single exception: 50 flat', () => {
    expect(buyPrice('stone')).toBe(50);
  });
});

describe('exchangeItems', () => {
  it('buy 2 sticks: gold 20 → 16, paid 4, net 4, inventory has stick×2', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 20, [{ itemType: 'stick', qty: 2 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.gold).toBe(16);
      expect(result.paid).toBe(4);
      expect(result.earned).toBe(0);
      expect(result.net).toBe(4);
      expect(result.inventory[0]).toEqual({ itemType: 'stick', count: 2 });
    }
  });

  it('sell 1 hat: gold 0 → 5, earned 5, net -5, hat removed', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = exchangeItems(inv, 0, [{ itemType: 'hat', qty: -1 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.gold).toBe(5);
      expect(result.paid).toBe(0);
      expect(result.earned).toBe(5);
      expect(result.net).toBe(-5);
      expect(result.inventory[0]).toBeNull();
    }
  });

  it('mixed: buy 1 rope + sell 1 hat → net 1, gold 10→9, rope, no hat', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = exchangeItems(inv, 10, [{ itemType: 'rope', qty: 1 }, { itemType: 'hat', qty: -1 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.gold).toBe(9);
      expect(result.paid).toBe(6);
      expect(result.earned).toBe(5);
      expect(result.net).toBe(1);
      expect(result.inventory[0]).toEqual({ itemType: 'rope', count: 1 });
      expect(result.inventory[1]).toBeNull();
    }
  });

  it('duplicate lines are summed: [{stick,1},{stick,1}] → stick×2', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 20, [{ itemType: 'stick', qty: 1 }, { itemType: 'stick', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.gold).toBe(16);
      expect(result.paid).toBe(4);
      expect(result.inventory[0]).toEqual({ itemType: 'stick', count: 2 });
    }
  });

  it('buy 1 stone costs 50: gold 100 → 50', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 100, [{ itemType: 'stone', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.gold).toBe(50);
      expect(result.paid).toBe(50);
    }
  });

  it('zero-qty lines only → "Ничего не выбрано"', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 10, [{ itemType: 'stone', qty: 0 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Ничего не выбрано');
    }
  });

  it('empty lines array → "Ничего не выбрано"', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 10, [], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Ничего не выбрано');
    }
  });

  it('qty 1.5 → "Неверное количество"', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 10, [{ itemType: 'stick', qty: 1.5 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Неверное количество');
    }
  });

  it('buy unknown type "nope" → "Нет в продаже"', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 10, [{ itemType: 'nope', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Нет в продаже');
    }
  });

  it('buy "gem" → "Нет в продаже"', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 10, [{ itemType: 'gem', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Нет в продаже');
    }
  });

  it('buying a non-sold item ("flower") → "Нет в продаже"', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 20, [{ itemType: 'flower', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Нет в продаже');
    }
  });

  it('sell more than owned → "Недостаточно предметов для продажи"', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = exchangeItems(inv, 10, [{ itemType: 'hat', qty: -3 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Недостаточно предметов для продажи');
    }
  });

  it('insufficient gold: net 6 > gold 3 → "Недостаточно золота"', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 3, [{ itemType: 'rope', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Недостаточно золота');
    }
  });

  it('net < 0 (offset): gold 3, [{sandals,1},{hat,-1}] at inv hat×1 → ok, net 3, gold 0', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = exchangeItems(inv, 3, [{ itemType: 'sandals', qty: 1 }, { itemType: 'hat', qty: -1 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.gold).toBe(0);
      expect(result.net).toBe(3);
      expect(result.inventory[0]).toEqual({ itemType: 'sandals', count: 1 });
      expect(result.inventory[1]).toBeNull();
    }
  });

  it('sell covers part of the purchase: gold 3, sell hat (−5) + buy rope (6) → net 1, gold 2', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = exchangeItems(inv, 3, [{ itemType: 'rope', qty: 1 }, { itemType: 'hat', qty: -1 }], AMPLE_STOCK);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.gold).toBe(2);
      expect(result.net).toBe(1);
    }
  });

  it('full inventory + [{rope,1}] → "Нет места в инвентаре"', () => {
    const inv = emptyInventory();
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      inv[i] = { itemType: 'bread', count: 10 };
    }
    const result = exchangeItems(inv, 100, [{ itemType: 'rope', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Нет места в инвентаре');
    }
  });

  it('full inventory + sell frees a cell → ok', () => {
    const inv = emptyInventory();
    for (let i = 0; i < INVENTORY_SIZE - 1; i++) {
      inv[i] = { itemType: 'bread', count: 10 };
    }
    inv[INVENTORY_SIZE - 1] = { itemType: 'stick', count: 10 };

    const result = exchangeItems(inv, 20, [{ itemType: 'stick', qty: -10 }, { itemType: 'rope', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.inventory[INVENTORY_SIZE - 1]).toEqual({ itemType: 'rope', count: 1 });
    }
  });

  it('error response has only {ok:false, error} — no inventory/gold/stock fields', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 10, [{ itemType: 'nope', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    expect('inventory' in result).toBe(false);
    expect('gold' in result).toBe(false);
    expect('paid' in result).toBe(false);
    expect('earned' in result).toBe(false);
    expect('net' in result).toBe(false);
    expect('stock' in result).toBe(false);
  });

  it('original inv and gold not mutated on error', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const invBefore = JSON.stringify(inv);

    exchangeItems(inv, 10, [{ itemType: 'nope', qty: 1 }], AMPLE_STOCK);

    expect(JSON.stringify(inv)).toBe(invBefore);
  });

  it('original inv and gold not mutated on success', () => {
    const inv = emptyInventory();
    const invBefore = JSON.stringify(inv);

    exchangeItems(inv, 10, [{ itemType: 'stick', qty: 1 }], AMPLE_STOCK);

    expect(JSON.stringify(inv)).toBe(invBefore);
  });

  it('mixed sell + buy in full inventory frees space → ok', () => {
    const inv = emptyInventory();
    for (let i = 0; i < INVENTORY_SIZE - 1; i++) {
      inv[i] = { itemType: 'bread', count: 10 };
    }
    inv[INVENTORY_SIZE - 1] = { itemType: 'hat', count: 1 };

    // Sell hat (frees cell) + buy 1 rope (6); gold 10, earned 5 → net 1 → gold 9
    const result = exchangeItems(inv, 10, [{ itemType: 'hat', qty: -1 }, { itemType: 'rope', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.inventory[INVENTORY_SIZE - 1]).toEqual({ itemType: 'rope', count: 1 });
      expect(result.gold).toBe(9);
    }
  });

  it('qty < 0 for sellable item not owned → "Недостаточно предметов для продажи"', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 10, [{ itemType: 'gem', qty: -1 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Недостаточно предметов для продажи');
    }
  });

  it('qty < 0 for non-sellable (coin) → "Не продаётся"', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 10, [{ itemType: 'coin', qty: -1 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Не продаётся');
    }
  });

  // ── Stock interaction tests ──

  it('buy: stock decreases — buy 3 sticks (stock 10→7)', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'stick', count: 10 }];
    const inv = emptyInventory();
    const result = exchangeItems(inv, 20, [{ itemType: 'stick', qty: 3 }], stock);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.stock).toHaveLength(1);
      expect(result.stock[0].itemType).toBe('stick');
      expect(result.stock[0].count).toBe(7);
    }
  });

  it('buy more than stock → "В лавке недостаточно товара"', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'stick', count: 3 }];
    const inv = emptyInventory();
    const result = exchangeItems(inv, 20, [{ itemType: 'stick', qty: 5 }], stock);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('В лавке недостаточно товара');
    }
    expect(stock[0].count).toBe(3);
  });

  it('successful buy: original stock array not mutated', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'stick', count: 10 }];
    const stockBefore = JSON.stringify(stock);
    const inv = emptyInventory();

    exchangeItems(inv, 20, [{ itemType: 'stick', qty: 2 }], stock);

    expect(JSON.stringify(stock)).toBe(stockBefore);
  });

  it('sell adds missing itemType to stock: sell hat (not in stock) → {hat,1}', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'stick', count: 5 }];
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = exchangeItems(inv, 0, [{ itemType: 'hat', qty: -1 }], stock);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.stock).toHaveLength(2);
      expect(result.stock.find((e) => e.itemType === 'hat')).toEqual({ itemType: 'hat', count: 1 });
    }
  });

  it('mixed buy+sell: stock stick 5→3, hat +1', () => {
    const stock: ShopStockEntry[] = [
      { itemType: 'stick', count: 5 },
      { itemType: 'hat', count: 2 },
    ];
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = exchangeItems(inv, 10, [{ itemType: 'stick', qty: 2 }, { itemType: 'hat', qty: -1 }], stock);

    expect(result.ok).toBe(true);
    if (result.ok) {
      const stick = result.stock.find((e) => e.itemType === 'stick');
      const hat = result.stock.find((e) => e.itemType === 'hat');
      expect(stick?.count).toBe(3);
      expect(hat?.count).toBe(3);
    }
  });

  it('error (insufficient gold): no stock field in result', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'rope', count: 10 }];
    const inv = emptyInventory();
    const result = exchangeItems(inv, 2, [{ itemType: 'rope', qty: 1 }], stock);

    expect(result.ok).toBe(false);
    expect('stock' in result).toBe(false);
  });

  it('error (no space): no stock field in result', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'stick', count: 10 }];
    const inv = emptyInventory();
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      inv[i] = { itemType: 'bread', count: 10 };
    }
    const result = exchangeItems(inv, 100, [{ itemType: 'stick', qty: 1 }], stock);

    expect(result.ok).toBe(false);
    expect('stock' in result).toBe(false);
  });

  it('error (insufficient stock): no stock field in result', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'stick', count: 2 }];
    const inv = emptyInventory();
    const result = exchangeItems(inv, 20, [{ itemType: 'stick', qty: 5 }], stock);

    expect(result.ok).toBe(false);
    expect('stock' in result).toBe(false);
  });
});

describe('initialShopStock', () => {
  it('returns one entry per SHOP_ASSORTMENT in the same order', () => {
    const stock = initialShopStock();
    expect(stock).toHaveLength(SHOP_ASSORTMENT.length);
    SHOP_ASSORTMENT.forEach((lot, i) => {
      expect(stock[i].itemType).toBe(lot.itemType);
    });
  });

  it('count === SHOP_INITIAL_STOCK[itemType] for each entry', () => {
    const stock = initialShopStock();
    stock.forEach((entry) => {
      expect(entry.count).toBe(SHOP_INITIAL_STOCK[entry.itemType]);
    });
  });

  it('all counts are > 0', () => {
    const stock = initialShopStock();
    stock.forEach((entry) => {
      expect(entry.count).toBeGreaterThan(0);
    });
  });

  it('all itemType values exist in ITEM_TYPES', () => {
    const stock = initialShopStock();
    const ids = new Set(ITEM_TYPES.map((t) => t.id));
    stock.forEach((entry) => {
      expect(ids.has(entry.itemType)).toBe(true);
    });
  });

  it('stock is generous: every lot has at least 10 units', () => {
    const stock = initialShopStock();
    stock.forEach((entry) => {
      expect(entry.count).toBeGreaterThanOrEqual(10);
    });
  });
});

describe('stockOf', () => {
  it('returns 0 for absent itemType', () => {
    const stock = initialShopStock();
    expect(stockOf(stock, 'nonexistent')).toBe(0);
  });

  it('returns correct count for present itemType', () => {
    const stock = initialShopStock();
    expect(stockOf(stock, 'stick')).toBe(50);
    expect(stockOf(stock, 'stone')).toBe(50);
    expect(stockOf(stock, 'rope')).toBe(50);
    expect(stockOf(stock, 'seeds')).toBe(50);
    expect(stockOf(stock, 'bread')).toBe(10);
    expect(stockOf(stock, 'hat')).toBe(10);
  });
});

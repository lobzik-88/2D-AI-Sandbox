import { sellPrice, sellFromInventory, SHOP_STALL, SHOP_APPROACH, SHOP_ASSORTMENT, buyPrice, buyFromGold, exchangeItems, initialShopStock, stockOf, SHOP_INITIAL_STOCK, ShopStockEntry } from './shop';
import { emptyInventory } from './inventory';
import { ZONES, findZoneAt } from '../../data/zones';
import { ITEM_TYPES, getItemType } from './itemTypes';

// Stock fixture with ample quantities for existing tests
const AMPLE_STOCK: ShopStockEntry[] = [
  { itemType: 'seeds', count: 10 },
  { itemType: 'bread', count: 10 },
  { itemType: 'pie', count: 10 },
  { itemType: 'stick', count: 10 },
  { itemType: 'rope', count: 10 },
  { itemType: 'hat', count: 5 },
  { itemType: 'stone', count: 10 },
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

describe('sellFromInventory', () => {
  it('sell 1 from stack: count 3 → 2, gold +3', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 3 };
    const result = sellFromInventory(inv, 10, 'bread', 1);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.inventory[0]).toEqual({ itemType: 'bread', count: 2 });
      expect(result.gold).toBe(13);
      expect(result.gained).toBe(3);
    }
  });

  it('sell all 3: cell becomes null, gold +9', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 3 };
    const result = sellFromInventory(inv, 10, 'bread', 3);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.inventory[0]).toBeNull();
      expect(result.gold).toBe(19);
      expect(result.gained).toBe(9);
    }
  });

  it('selling absent item → error, inventory & gold unchanged', () => {
    const inv = emptyInventory();
    const goldBefore = 10;
    const result = sellFromInventory(inv, goldBefore, 'bread', 1);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Недостаточно предметов');
    }
  });

  it('count 0 → error "Неверное количество"', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 5 };
    const result = sellFromInventory(inv, 0, 'bread', 0);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Неверное количество');
    }
  });

  it('count -1 → error "Неверное количество"', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 5 };
    const result = sellFromInventory(inv, 0, 'bread', -1);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Неверное количество');
    }
  });

  it('count 1.5 → error "Неверное количество"', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 5 };
    const result = sellFromInventory(inv, 0, 'bread', 1.5);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Неверное количество');
    }
  });

  it('unknown itemType → error "Нельзя продать"', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 5 };
    const result = sellFromInventory(inv, 0, 'dragon_scale', 1);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Нельзя продать');
    }
  });

  it('input inventory is not mutated', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 5 };
    const originalCount = inv[0]!.count;

    sellFromInventory(inv, 0, 'bread', 2);

    expect(inv[0]!.count).toBe(originalCount);
  });

  it('sell from multi-stack inventory', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 3 };
    inv[1] = { itemType: 'bread', count: 4 };
    const result = sellFromInventory(inv, 0, 'bread', 2);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.gained).toBe(6);
      // removeItemsFromInventory removes from the last matching cell backwards
      expect(result.inventory[1]!.count).toBe(2);
      expect(result.inventory[0]!.count).toBe(3);
    }
  });
});

describe('buyPrice', () => {
  it('seeds → 4', () => {
    expect(buyPrice('seeds')).toBe(4);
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
  it.each(SHOP_ASSORTMENT)('buyPrice($itemType) === 2 * value', ({ itemType, buyPrice: lotPrice }) => {
    const info = getItemType(itemType);
    expect(info).toBeDefined();
    expect(buyPrice(itemType)).toBe(2 * info!.value);
  });
});

describe('buyFromGold', () => {
  it('buy 1 seeds: gold 10 → 6, inventory has 1 seeds', () => {
    const inv = emptyInventory();
    const result = buyFromGold(inv, 10, 'seeds', 1);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.inventory[0]).toEqual({ itemType: 'seeds', count: 1 });
      expect(result.gold).toBe(6);
      expect(result.spent).toBe(4);
    }
  });

  it('buy 2 bread: gold 20 → 8, inventory has 2 bread', () => {
    const inv = emptyInventory();
    const result = buyFromGold(inv, 20, 'bread', 2);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.inventory[0]).toEqual({ itemType: 'bread', count: 2 });
      expect(result.gold).toBe(8);
      expect(result.spent).toBe(12);
    }
  });

  it('buy gem → "Нет в продаже"', () => {
    const inv = emptyInventory();
    const result = buyFromGold(inv, 100, 'gem', 1);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Нет в продаже');
    }
  });

  it('count 0 → "Неверное количество"', () => {
    const inv = emptyInventory();
    const result = buyFromGold(inv, 10, 'seeds', 0);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Неверное количество');
    }
  });

  it('count -1 → "Неверное количество"', () => {
    const inv = emptyInventory();
    const result = buyFromGold(inv, 10, 'seeds', -1);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Неверное количество');
    }
  });

  it('count 1.5 → "Неверное количество"', () => {
    const inv = emptyInventory();
    const result = buyFromGold(inv, 10, 'seeds', 1.5);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Неверное количество');
    }
  });

  it('insufficient gold → "Недостаточно золота"', () => {
    const inv = emptyInventory();
    const result = buyFromGold(inv, 3, 'bread', 1);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Недостаточно золота');
    }
  });

  it('full inventory → "Инвентарь полон", gold unchanged', () => {
    const inv = emptyInventory();
    // Fill all 36 cells with bread
    for (let i = 0; i < 36; i++) {
      inv[i] = { itemType: 'bread', count: 10 };
    }
    const goldBefore = 100;
    const result = buyFromGold(inv, goldBefore, 'seeds', 1);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Инвентарь полон');
    }
  });

  it('input inv and gold not mutated on failure', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 5 };
    const goldBefore = 10;
    const invBefore = JSON.stringify(inv);

    buyFromGold(inv, goldBefore, 'gem', 1);

    expect(JSON.stringify(inv)).toBe(invBefore);
  });

  it('input inv and gold not mutated on success', () => {
    const inv = emptyInventory();
    const goldBefore = 10;
    const invBefore = JSON.stringify(inv);

    const result = buyFromGold(inv, goldBefore, 'seeds', 1);

    if (result.ok) {
      // result has new objects, input unchanged
      expect(JSON.stringify(inv)).toBe(invBefore);
    }
  });

  it('buy from multi-stack inventory: fills existing first', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'seeds', count: 5 };
    const result = buyFromGold(inv, 12, 'seeds', 3);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.inventory[0]!.count).toBe(8);
      expect(result.spent).toBe(12);
    }
  });
});

describe('exchangeItems', () => {
  it('buy 2 seeds: gold 20 → 12, paid 8, net 8, inventory has seeds×2', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 20, [{ itemType: 'seeds', qty: 2 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.gold).toBe(12);
      expect(result.paid).toBe(8);
      expect(result.earned).toBe(0);
      expect(result.net).toBe(8);
      expect(result.inventory[0]).toEqual({ itemType: 'seeds', count: 2 });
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

  it('mixed: buy 2 seeds + sell 1 hat → net 3, gold 10→7, seeds×2, no hat', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = exchangeItems(inv, 10, [{ itemType: 'seeds', qty: 2 }, { itemType: 'hat', qty: -1 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.gold).toBe(7);
      expect(result.paid).toBe(8);
      expect(result.earned).toBe(5);
      expect(result.net).toBe(3);
      expect(result.inventory[0]).toEqual({ itemType: 'seeds', count: 2 });
      expect(result.inventory[1]).toBeNull();
    }
  });

  it('duplicate lines are summed: [{seeds,1},{seeds,1}] → seeds×2', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 20, [{ itemType: 'seeds', qty: 1 }, { itemType: 'seeds', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.gold).toBe(12);
      expect(result.paid).toBe(8);
      expect(result.net).toBe(8);
    }
  });

  it('zero-qty lines only → "Ничего не выбрано"', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 10, [{ itemType: 'seeds', qty: 0 }], AMPLE_STOCK);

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
    const result = exchangeItems(inv, 10, [{ itemType: 'seeds', qty: 1.5 }], AMPLE_STOCK);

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

  it('sell more than owned → "Недостаточно предметов для продажи"', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = exchangeItems(inv, 10, [{ itemType: 'hat', qty: -3 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Недостаточно предметов для продажи');
    }
  });

  it('insufficient gold: net 4 > gold 3 → "Недостаточно золота"', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 3, [{ itemType: 'seeds', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Недостаточно золота');
    }
  });

  it('net < 0 (offset): gold 3, [{seeds,1},{hat,-1}] at inv hat×1 → ok, net -1, gold 4', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = exchangeItems(inv, 3, [{ itemType: 'seeds', qty: 1 }, { itemType: 'hat', qty: -1 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.gold).toBe(4);
      expect(result.net).toBe(-1);
      expect(result.inventory[0]).toEqual({ itemType: 'seeds', count: 1 });
      expect(result.inventory[1]).toBeNull();
    }
  });

  it('full inventory + [{rope,1}] → "Нет места в инвентаре"', () => {
    const inv = emptyInventory();
    for (let i = 0; i < 36; i++) {
      inv[i] = { itemType: 'bread', count: 10 };
    }
    const result = exchangeItems(inv, 100, [{ itemType: 'rope', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Нет места в инвентаре');
    }
  });

  it('full inventory + [{seeds,-10},{pie,1}] sell frees cell → ok', () => {
    const inv = emptyInventory();
    // 36 cells full: 35 bread + 1 seeds(10)
    for (let i = 0; i < 35; i++) {
      inv[i] = { itemType: 'bread', count: 10 };
    }
    inv[35] = { itemType: 'seeds', count: 10 };

    const result = exchangeItems(inv, 20, [{ itemType: 'seeds', qty: -10 }, { itemType: 'pie', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.inventory[35]).toEqual({ itemType: 'pie', count: 1 });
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
  });

  it('original inv and gold not mutated on error', () => {
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const goldBefore = 10;
    const invBefore = JSON.stringify(inv);

    exchangeItems(inv, goldBefore, [{ itemType: 'nope', qty: 1 }], AMPLE_STOCK);

    expect(JSON.stringify(inv)).toBe(invBefore);
  });

  it('original inv and gold not mutated on success', () => {
    const inv = emptyInventory();
    const goldBefore = 10;
    const invBefore = JSON.stringify(inv);

    exchangeItems(inv, goldBefore, [{ itemType: 'seeds', qty: 1 }], AMPLE_STOCK);

    expect(JSON.stringify(inv)).toBe(invBefore);
    expect(goldBefore).toBe(10);
  });

  it('mixed sell + buy in full inventory frees space → ok', () => {
    const inv = emptyInventory();
    // 35 cells full bread, 1 cell with hat×1
    for (let i = 0; i < 35; i++) {
      inv[i] = { itemType: 'bread', count: 10 };
    }
    inv[35] = { itemType: 'hat', count: 1 };

    // Sell hat (frees cell) + buy 1 pie
    const result = exchangeItems(inv, 10, [{ itemType: 'hat', qty: -1 }, { itemType: 'pie', qty: 1 }], AMPLE_STOCK);

    expect(result.ok).toBe(true);
    if (result.ok) {
      // hat cell now has pie
      expect(result.inventory[35]).toEqual({ itemType: 'pie', count: 1 });
      expect(result.gold).toBe(3); // paid 12 (pie), earned 5 (hat), net 7, gold 10-7=3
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

  it('qty < 0 for non-sellable (coin, value=0) → "Не продаётся"', () => {
    const inv = emptyInventory();
    const result = exchangeItems(inv, 10, [{ itemType: 'coin', qty: -1 }], AMPLE_STOCK);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('Не продаётся');
    }
  });

  // ── Stock interaction tests ──

  it('buy: stock decreases — buy 3 seeds (stock 10→7)', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'seeds', count: 10 }];
    const inv = emptyInventory();
    const result = exchangeItems(inv, 20, [{ itemType: 'seeds', qty: 3 }], stock);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.stock).toHaveLength(1);
      expect(result.stock[0].itemType).toBe('seeds');
      expect(result.stock[0].count).toBe(7);
    }
  });

  it('buy more than stock → "В лавке недостаточно товара"', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'seeds', count: 3 }];
    const inv = emptyInventory();
    const result = exchangeItems(inv, 20, [{ itemType: 'seeds', qty: 5 }], stock);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('В лавке недостаточно товара');
    }
  });

  it('successful buy: original stock array not mutated', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'seeds', count: 10 }];
    const stockBefore = JSON.stringify(stock);
    const inv = emptyInventory();

    exchangeItems(inv, 20, [{ itemType: 'seeds', qty: 2 }], stock);

    expect(JSON.stringify(stock)).toBe(stockBefore);
  });

  it('sell adds missing itemType to stock: sell hat (not in stock) → {hat,1}', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'seeds', count: 5 }];
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = exchangeItems(inv, 0, [{ itemType: 'hat', qty: -1 }], stock);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.stock).toHaveLength(2);
      expect(result.stock.find((e) => e.itemType === 'hat')).toEqual({ itemType: 'hat', count: 1 });
    }
  });

  it('mixed buy+sell: stock seeds 5→3, hat +1', () => {
    const stock: ShopStockEntry[] = [
      { itemType: 'seeds', count: 5 },
      { itemType: 'hat', count: 2 },
    ];
    const inv = emptyInventory();
    inv[0] = { itemType: 'hat', count: 1 };
    const result = exchangeItems(inv, 10, [{ itemType: 'seeds', qty: 2 }, { itemType: 'hat', qty: -1 }], stock);

    expect(result.ok).toBe(true);
    if (result.ok) {
      const seeds = result.stock.find((e) => e.itemType === 'seeds');
      const hat = result.stock.find((e) => e.itemType === 'hat');
      expect(seeds?.count).toBe(3);
      expect(hat?.count).toBe(3);
    }
  });

  it('error (insufficient gold): no stock field in result', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'seeds', count: 10 }];
    const inv = emptyInventory();
    const result = exchangeItems(inv, 2, [{ itemType: 'seeds', qty: 1 }], stock);

    expect(result.ok).toBe(false);
    expect('stock' in result).toBe(false);
  });

  it('error (no space): no stock field in result', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'seeds', count: 10 }];
    const inv = emptyInventory();
    for (let i = 0; i < 36; i++) {
      inv[i] = { itemType: 'bread', count: 10 };
    }
    const result = exchangeItems(inv, 100, [{ itemType: 'seeds', qty: 1 }], stock);

    expect(result.ok).toBe(false);
    expect('stock' in result).toBe(false);
  });

  it('error (insufficient stock): no stock field in result', () => {
    const stock: ShopStockEntry[] = [{ itemType: 'seeds', count: 2 }];
    const inv = emptyInventory();
    const result = exchangeItems(inv, 20, [{ itemType: 'seeds', qty: 5 }], stock);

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
});

describe('stockOf', () => {
  it('returns 0 for absent itemType', () => {
    const stock = initialShopStock();
    expect(stockOf(stock, 'nonexistent')).toBe(0);
  });

  it('returns correct count for present itemType', () => {
    const stock = initialShopStock();
    expect(stockOf(stock, 'seeds')).toBe(5);
    expect(stockOf(stock, 'bread')).toBe(5);
    expect(stockOf(stock, 'stone')).toBe(10);
    expect(stockOf(stock, 'hammer_2')).toBe(1);
  });
});

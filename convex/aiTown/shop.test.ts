import {
  sellPrice, buyPrice, exchangeItems, initialShopStock, stockOf, capsuleSellPrice,
  shopDef, shopByZone, SHOP_DEFS, SHOP_STALL, SHOP_APPROACH, ShopStockEntry,
} from './shop';
import { emptyInventory, placeCapsule, INVENTORY_SIZE } from './inventory';
import { ZONES, findZoneAt } from '../../data/zones';
import { getItemType } from './itemTypes';
import { RECIPES, newCapsule } from './crafting';
import { World } from './world';

function invWith(items: Array<{ itemType: string; count: number }>) {
  const inv = emptyInventory();
  let i = 0;
  for (const it of items) {
    inv[i++] = { itemType: it.itemType, count: it.count };
  }
  return inv;
}

function invWithCapsule(recipeId: string, progressMs = 0) {
  const recipe = RECIPES.find((r) => r.id === recipeId)!;
  const cap = newCapsule(recipe, 10);
  cap.progressMs = progressMs;
  return placeCapsule(emptyInventory(), cap);
}

describe('shops: zones and definitions', () => {
  test('two shops: Лавка (zone shop) and Таверна (zone tavern)', () => {
    expect(SHOP_DEFS.map((d) => d.id)).toEqual(['shop:0', 'shop:1']);
    expect(shopDef('shop:0')!.name).toBe('Лавка');
    expect(shopDef('shop:1')!.name).toBe('Таверна');
    expect(shopByZone('shop')!.id).toBe('shop:0');
    expect(shopByZone('tavern')!.id).toBe('shop:1');
    expect(shopByZone('garden')).toBeUndefined();
  });

  test('tavern zone exists (kind shop) and covers the area below the tavern building', () => {
    const t = ZONES.find((z) => z.id === 'tavern');
    expect(t).toBeDefined();
    expect(t!.kind).toBe('shop');
    expect(findZoneAt(ZONES, 45, 11)?.id).toBe('tavern');
    expect(findZoneAt(ZONES, 45, 10)?.id).toBe('tavern');
    // the shop zone is still the weapon_shop around (10,8)
    expect(findZoneAt(ZONES, 10, 9)?.id).toBe('shop');
  });

  test('legacy constants still exported', () => {
    expect(SHOP_STALL.position).toEqual({ x: 10, y: 8 });
    expect(SHOP_APPROACH).toEqual({ x: 10, y: 10 });
  });
});

describe('Лавка (shop:0): sells base resources only; buys base + tools + clothes + gems + capsules', () => {
  test('sells stick/stone/rope/wheat_seeds/flax_seeds: item price +10%', () => {
    expect(shopDef('shop:0')!.sells.map((l) => l.itemType).sort()).toEqual(
      ['flax_seeds', 'rope', 'stick', 'stone', 'wheat_seeds'].sort(),
    );
    expect(buyPrice('stick')).toBe(11);
    expect(buyPrice('stone')).toBe(11);
    expect(buyPrice('rope')).toBe(33);
    expect(buyPrice('wheat_seeds')).toBe(22);
    expect(buyPrice('flax_seeds')).toBe(22);
  });

  test('does NOT sell food, clothes, tools or gems', () => {
    for (const t of ['bread', 'apple', 'apple_pie', 'fish_pie', 'fish', 'hat', 'outfit', 'sandals', 'mittens', 'hammer_1', 'gem', 'coin', 'nope']) {
      expect(buyPrice(t)).toBeUndefined();
    }
  });

  test('buy prices are item value +10% (value is the ×10 price scale)', () => {
    for (const def of SHOP_DEFS) {
      for (const lot of def.sells) {
        const info = getItemType(lot.itemType)!;
        expect(lot.buyPrice).toBe((info.value * 11) / 10);
        expect(buyPrice(lot.itemType, def.id)).toBe(lot.buyPrice);
      }
    }
  });

  test('buys base resources, tools, clothes, gems', () => {
    expect(sellPrice('stick')).toBe(10);
    expect(sellPrice('gem')).toBe(500);
    expect(sellPrice('hammer_1')).toBe(80);
    expect(sellPrice('fishing_rod_2')).toBe(160);
    expect(sellPrice('hat')).toBe(50);
    expect(sellPrice('sandals')).toBe(40);
    expect(sellPrice('flax_seeds')).toBe(20);
  });

  test('does NOT buy food', () => {
    expect(sellPrice('bread')).toBeUndefined();
    expect(sellPrice('apple')).toBeUndefined();
    expect(sellPrice('apple_pie')).toBeUndefined();
    expect(sellPrice('fish')).toBeUndefined();
    expect(sellPrice('coin')).toBeUndefined();
    expect(sellPrice('nope')).toBeUndefined();
  });

  test('initial stock: 50 of each, rope — 3 (владелец, 27.12.2026)', () => {
    const stock = initialShopStock('shop:0');
    expect(stock.map((e) => e.itemType).sort()).toEqual(['flax_seeds', 'rope', 'stick', 'stone', 'wheat_seeds'].sort());
    for (const e of stock) expect(e.count).toBe(e.itemType === 'rope' ? 3 : 50); // верёвок в лавке мало (владелец, 27.12.2026)
    expect(stockOf(stock, 'stick')).toBe(50);
    expect(stockOf(stock, 'rope')).toBe(3);
    expect(stockOf(stock, 'bread')).toBe(0);
  });

  const STOCK: ShopStockEntry[] = initialShopStock('shop:0');

  test('buy sticks: 2 sticks cost 22 gold, stock decreases', () => {
    const r = exchangeItems(emptyInventory(), 50, [{ itemType: 'stick', qty: 2 }], STOCK);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.paid).toBe(22);
    expect(r.net).toBe(22);
    expect(r.gold).toBe(28);
    expect(stockOf(r.stock, 'stick')).toBe(48);
  });

  test('sell a gem +500, sell a hat +50', () => {
    const inv = invWith([{ itemType: 'gem', count: 1 }]);
    const r = exchangeItems(inv, 0, [{ itemType: 'gem', qty: -1 }], STOCK);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.earned).toBe(500);
    expect(r.gold).toBe(500);
    expect(invWith([{ itemType: 'hat', count: 1 }]).some((c) => c?.itemType === 'hat')).toBe(true);
    const r2 = exchangeItems(invWith([{ itemType: 'hat', count: 1 }]), 0, [{ itemType: 'hat', qty: -1 }], STOCK);
    expect(r2.ok && r2.earned).toBe(50);
  });

  test('sell clothes + buy resources in one deal: rope(33) bought, hat(50) sold → net -17', () => {
    const r = exchangeItems(invWith([{ itemType: 'hat', count: 1 }]), 10, [
      { itemType: 'rope', qty: 1 },
      { itemType: 'hat', qty: -1 },
    ], STOCK);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.net).toBe(-17);
    expect(r.gold).toBe(27);
  });

  test('rejects buying food from Лавка', () => {
    const r = exchangeItems(emptyInventory(), 100, [{ itemType: 'bread', qty: 1 }], STOCK);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('Нет в продаже');
  });

  test('rejects selling food to Лавка', () => {
    const r = exchangeItems(invWith([{ itemType: 'bread', count: 1 }]), 0, [{ itemType: 'bread', qty: -1 }], STOCK);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('Не продаётся');
  });

  test('merges duplicate lines; empty lines rejected; non-integer qty rejected', () => {
    const r = exchangeItems(emptyInventory(), 50, [{ itemType: 'stick', qty: 1 }, { itemType: 'stick', qty: 1 }], STOCK);
    expect(r.ok && r.net).toBe(22);
    expect(exchangeItems(emptyInventory(), 10, [], STOCK).ok).toBe(false);
    expect(exchangeItems(emptyInventory(), 10, [{ itemType: 'stick', qty: 1.5 }], STOCK).ok).toBe(false);
  });

  test('not enough gold / not enough stock / sell more than owned', () => {
    const a = exchangeItems(emptyInventory(), 1, [{ itemType: 'stick', qty: 1 }], STOCK);
    expect(!a.ok && a.error).toBe('Недостаточно золота');
    const b = exchangeItems(emptyInventory(), 100, [{ itemType: 'stick', qty: 99 }], STOCK);
    expect(!b.ok && b.error).toBe('В лавке недостаточно товара');
    const c = exchangeItems(invWith([{ itemType: 'gem', count: 1 }]), 0, [{ itemType: 'gem', qty: -2 }], STOCK);
    expect(!c.ok && c.error).toBe('Недостаточно предметов для продажи');
  });

  test('no inventory space for bought items', () => {
    const full = emptyInventory();
    for (let i = 0; i < INVENTORY_SIZE; i++) full[i] = { itemType: 'gem', count: 10 };
    const r = exchangeItems(full, 100, [{ itemType: 'stick', qty: 1 }], STOCK);
    expect(!r.ok && r.error).toBe('Нет места в инвентаре');
  });

  test('does not mutate the input inventory/stock', () => {
    const inv = invWith([{ itemType: 'gem', count: 1 }]);
    const stock = STOCK.map((e) => ({ ...e }));
    exchangeItems(inv, 0, [{ itemType: 'gem', qty: -1 }], stock);
    expect(inv[0]).toEqual({ itemType: 'gem', count: 1 });
    expect(stockOf(stock, 'gem')).toBe(0);
  });
});

describe('Таверна (shop:1): sells food; buys food + gems + tools + capsules', () => {
  const STOCK = initialShopStock('shop:1');
  const T = 'shop:1';

  test('sells apple/fish/bread/apple_pie/fish_pie', () => {
    expect(buyPrice('apple', T)).toBe(22);
    expect(buyPrice('fish', T)).toBe(44);
    expect(buyPrice('bread', T)).toBe(33);
    expect(buyPrice('apple_pie', T)).toBe(66);
    expect(buyPrice('fish_pie', T)).toBe(66);
    expect(initialShopStock(T).length).toBe(shopDef(T)!.sells.length);
    expect(stockOf(STOCK, 'apple')).toBe(10);
  });

  test('does NOT sell base resources, tools, clothes or gems', () => {
    for (const t of ['stick', 'stone', 'rope', 'wheat_seeds', 'hat', 'hammer_1', 'gem']) {
      expect(buyPrice(t, T)).toBeUndefined();
    }
  });

  test('buys food at value, gems and tools too, but not clothes or base resources', () => {
    expect(sellPrice('bread', T)).toBe(30);
    expect(sellPrice('apple', T)).toBe(20);
    expect(sellPrice('fish', T)).toBe(40);
    expect(sellPrice('gem', T)).toBe(500);
    expect(sellPrice('hammer_2', T)).toBe(160);
    expect(sellPrice('hat', T)).toBeUndefined();
    expect(sellPrice('sandals', T)).toBeUndefined();
    expect(sellPrice('stick', T)).toBeUndefined();
    expect(sellPrice('stone', T)).toBeUndefined();
  });

  test('buy bread: costs 33, stock decreases; sell apple: +20', () => {
    const r = exchangeItems(invWith([{ itemType: 'apple', count: 1 }]), 60, [
      { itemType: 'bread', qty: 1 },
      { itemType: 'apple', qty: -1 },
    ], STOCK, T);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.net).toBe(13);
    expect(r.tax).toBe(3);
    expect(r.gold).toBe(47);
    expect(stockOf(r.stock, 'bread')).toBe(9);
    expect(stockOf(r.stock, 'apple')).toBe(11);
  });

  test('tax is 10% shop margin on purchases only (2 sticks → 2; selling → 0)', () => {
    const T0 = 'shop:0';
    const buy = exchangeItems(emptyInventory(), 50, [{ itemType: 'stick', qty: 2 }], initialShopStock(T0), T0);
    expect(buy.ok && buy.tax).toBe(2);
    expect(buy.ok && buy.paid).toBe(22);
    const sell = exchangeItems(invWith([{ itemType: 'rope', count: 1 }]), 0, [{ itemType: 'rope', qty: -1 }], initialShopStock(T0), T0);
    expect(sell.ok && sell.tax).toBe(0);
    const both = exchangeItems(invWith([{ itemType: 'rope', count: 1 }]), 50, [
      { itemType: 'stick', qty: 2 },
      { itemType: 'rope', qty: -1 },
    ], initialShopStock(T0), T0);
    expect(both.ok && both.tax).toBe(2); // продажа в казну не идёт — только покупки
  });

  test('World defaults council gold to 0 for old worlds and serializes it', () => {
    const w = new World({ nextId: 0, conversations: [], players: [], agents: [] } as any);
    expect(w.council).toEqual({ gold: 0 });
    expect(w.serialize().council).toEqual({ gold: 0 });
    const w2 = new World({ nextId: 0, conversations: [], players: [], agents: [], council: { gold: 14 } } as any);
    expect(w2.serialize().council).toEqual({ gold: 14 });
  });

  test('rejects selling clothes to Таверна', () => {
    const r = exchangeItems(invWith([{ itemType: 'hat', count: 1 }]), 100, [{ itemType: 'hat', qty: -1 }], STOCK, T);
    expect(!r.ok && r.error).toBe('Не продаётся');
  });

  test('rejects buying sticks in Таверна', () => {
    const r = exchangeItems(emptyInventory(), 100, [{ itemType: 'stick', qty: 1 }], STOCK, T);
    expect(!r.ok && r.error).toBe('Нет в продаже');
  });
});

describe('Capsules (under_crafting): bought for half of the resulting item value, regardless of progress', () => {
  const STOCK = initialShopStock('shop:0');

  test('capsuleSellPrice = floor(output value / 2)', () => {
    expect(capsuleSellPrice('hammer_1')).toBe(Math.floor(getItemType('hammer_1')!.value / 2));
    expect(capsuleSellPrice('hammer_1')).toBe(40);
    expect(capsuleSellPrice('hammer_2')).toBe(80);
    expect(capsuleSellPrice('fishing_rod_2')).toBe(80);
    expect(capsuleSellPrice('stone_knife_1')).toBe(20);
    expect(capsuleSellPrice('no_such_recipe')).toBeUndefined();
  });

  test('selling a fresh hammer_1 capsule to Лавка pays 40 and removes the capsule', () => {
    const placed = invWithCapsule('hammer_1', 0);
    const r = exchangeItems(placed.inventory, 0, [{ itemType: 'under_crafting', qty: -1 }], STOCK);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.earned).toBe(40);
    expect(r.gold).toBe(40);
    expect(r.inventory[placed.cellIndex]).toBeNull();
  });

  test('price does not depend on progress (0% vs 99%)', () => {
    const a = invWithCapsule('fishing_rod_2', 0);
    const b = invWithCapsule('fishing_rod_2', 9800);
    const ra = exchangeItems(a.inventory, 0, [{ itemType: 'under_crafting', qty: -1 }], STOCK);
    const rb = exchangeItems(b.inventory, 0, [{ itemType: 'under_crafting', qty: -1 }], STOCK);
    expect(ra.ok && ra.earned).toBe(80);
    expect(rb.ok && rb.earned).toBe(80);
  });

  test('mixed capsules sold together sum their half-values; untaken capsules stay', () => {
    let inv = invWithCapsule('hammer_1', 0).inventory; // 40
    const second = placeCapsule(inv, newCapsule(RECIPES.find((r) => r.id === 'hammer_2')!, 10)); // 80
    inv = second.inventory;
    const third = placeCapsule(inv, newCapsule(RECIPES.find((r) => r.id === 'hoe_1')!, 10)); // 40
    inv = third.inventory;
    const r = exchangeItems(inv, 0, [{ itemType: 'under_crafting', qty: -2 }], STOCK);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.earned).toBe(40 + 80);
    expect(r.gold).toBe(120);
    const left = r.inventory.filter((c) => c != null && c.itemType === 'under_crafting');
    expect(left.length).toBe(1);
    expect((left[0] as any).capsule.recipeId).toBe('hoe_1');
  });

  test('selling more capsules than owned is rejected', () => {
    const inv = invWithCapsule('hammer_1', 0).inventory;
    const r = exchangeItems(inv, 0, [{ itemType: 'under_crafting', qty: -2 }], STOCK);
    expect(!r.ok && r.error).toBe('Недостаточно предметов для продажи');
  });

  test('capsules cannot be bought from shops; таверна buys them too', () => {
    const buy = exchangeItems(emptyInventory(), 100, [{ itemType: 'under_crafting', qty: 1 }], STOCK);
    expect(!buy.ok && buy.error).toBe('Нет в продаже');
    const inv = invWithCapsule('hammer_1', 0);
    const r = exchangeItems(inv.inventory, 0, [{ itemType: 'under_crafting', qty: -1 }], initialShopStock('shop:1'), 'shop:1');
    expect(r.ok && r.earned).toBe(40);
  });
});

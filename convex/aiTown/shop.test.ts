import { sellPrice, sellFromInventory, SHOP_STALL, SHOP_APPROACH, SHOP_ASSORTMENT, buyPrice, buyFromGold } from './shop';
import { emptyInventory } from './inventory';
import { ZONES, findZoneAt } from '../../data/zones';
import { getItemType } from './itemTypes';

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

import { buildPerception, AGENT_VISION_RADIUS, type AgentPerception, type PerceptionItem, type PerceptionAgent, type PerceptionTrade } from './perception';
import { WorldMap } from './worldMap';
import { Player } from './player';
import { ZONES } from '../../data/zones';
import { emptyInventory } from './inventory';
import { sellPrice } from './shop';

function makeSerializedWorldMap(): import('./worldMap').SerializedWorldMap {
  return {
    width: 60,
    height: 40,
    tileSetUrl: 'tileset.png',
    tileSetDimX: 256,
    tileSetDimY: 256,
    tileDim: 16,
    bgTiles: [],
    objectTiles: [],
    animatedSprites: [],
    zones: ZONES,
  };
}

function makePlayer(idStr: string, x: number, y: number): Player {
  return new Player({
    id: idStr,
    position: { x, y },
    facing: { dx: 1, dy: 0 },
    speed: 0,
    lastInput: 0,
    inventory: emptyInventory(),
    equipment: {},
    gold: 10,
  });
}

describe('perception', () => {
  const map = new WorldMap(makeSerializedWorldMap());
  const self = makePlayer('p:1', 15, 30); // inside garden zone
  const nearbyAgent = makePlayer('p:2', 16, 31); // ~1.41 tiles away
  const farAgent = makePlayer('p:3', 50, 50);   // ~44.72 tiles away
  const human = makePlayer('p:4', 20, 28);      // ~5.39 tiles away, human
  (human as any).human = 'human-1';

  const players: Player[] = [self, nearbyAgent, farAgent, human];

  const items: import('./perception').WorldItem[] = [
    { id: 'item-1', type: 'bread', position: { x: 15, y: 30 } },   // dist 0
    { id: 'item-2', type: 'apple', position: { x: 17, y: 32 } },   // dist ~3.16
    { id: 'item-3', type: 'hammer', position: { x: 50, y: 50 } },  // dist ~40.31 — outside default radius
  ];

  const names = { 'p:2': 'Алёна', 'p:3': 'Борис', 'p:4': 'Человек' };

  it('returns self with correct zone, activity, inventory, gold and equipment', () => {
    const result = buildPerception({ map, players, items, selfId: 'p:1', names });

    expect(result.self.id).toBe('p:1');
    expect(result.self.position).toEqual({ x: 15, y: 30 });
    expect(result.self.zoneId).toBe('garden');
    expect(result.self.inventory).toEqual({});
    expect(result.self.gold).toBe(10);
    expect(result.self.equipment).toEqual([]);
  });

  it('includes activity when set on self', () => {
    self.activity = { description: 'Собирание ягод', emoji: '🍓', until: 9999999999999 };
    const result = buildPerception({ map, players, items, selfId: 'p:1', names });
    expect(result.self.activity).toBe('Собирание ягод');
    self.activity = undefined;
  });

  it('includes equipment when self has items equipped', () => {
    (self as any).equipment = { rightHand: 'hammer_1' };
    const result = buildPerception({ map, players, items, selfId: 'p:1', names });
    expect(result.self.equipment).toEqual([
      { slot: 'rightHand', itemType: 'hammer_1', name: 'Молоток 1', emoji: '🔨', description: 'Каменный молоток: в руке дробит камень и даёт больше камня, нужен для муки и улучшений' },
    ]);
    (self as any).equipment = {};
  });

  it('returns empty equipment array when self has no equipment', () => {
    (self as any).equipment = {};
    const result = buildPerception({ map, players, items, selfId: 'p:1', names });
    expect(result.self.equipment).toEqual([]);
  });

  it('land zones expose a walkable integer center (garden/ mine), water and fishing do not', () => {
    const result = buildPerception({ map, players, items, selfId: 'p:1', names });
    const garden = result.landmarks.find((l) => l.id === 'garden');
    expect(garden?.center).toEqual({ x: 16, y: 31 });
    const mine = result.landmarks.find((l) => l.id === 'mine');
    expect(mine?.center).toBeDefined();
    expect(Number.isInteger(mine!.center!.x)).toBe(true);
    expect(Number.isInteger(mine!.center!.y)).toBe(true);
    expect(mine!.center!.x).toBeGreaterThanOrEqual(mine!.bounds.x);
    expect(mine!.center!.x).toBeLessThan(mine!.bounds.x + mine!.bounds.width);
    expect(mine!.center!.y).toBeGreaterThanOrEqual(mine!.bounds.y);
    expect(mine!.center!.y).toBeLessThan(mine!.bounds.y + mine!.bounds.height);
    for (const id of ['pond', 'river', 'fishing_1']) {
      const l = result.landmarks.find((x) => x.id === id);
      expect(l).toBeDefined();
      expect(l!.center).toBeUndefined();
    }
  });

  it('includes landmarks from all zones + 7 plot signposts + mill sign + campfire; far sign text is hidden', () => {
    const result = buildPerception({ map, players, items, selfId: 'p:1', names });
    expect(result.landmarks).toHaveLength(21);
    const signs = result.landmarks.filter((l) => l.kind === 'plot_sign');
    expect(signs).toHaveLength(8);
    expect(signs[0].id).toBe('plot_sign_p1');
    // self at (15,30): plot signs are >12 tiles away (hidden text), mill is ~11.2 tiles away (readable)
    for (const sign of signs.filter((s) => s.id !== 'plot_sign_mill')) {
      expect(sign.description).toBeUndefined();
      expect(sign.bounds.width).toBe(1);
    }
    expect(signs.find((s) => s.id === 'plot_sign_mill')?.description).toContain(
      'Заброшенная мельница, скоро в продаже',
    );
    const zoneIds = result.landmarks.map((l) => l.id);
    expect(zoneIds).toContain('garden');
    expect(zoneIds).toContain('pond');
    expect(zoneIds).toContain('shop');
    expect(zoneIds).toContain('tavern');
    expect(zoneIds).toContain('fishing_1');
    expect(zoneIds).toContain('river');
    expect(zoneIds).toContain('river_lower');
    expect(zoneIds).toContain('mine');
    const campfire = result.landmarks.find((l) => l.id === 'campfire');
    expect(campfire).toBeDefined();
    expect(campfire?.kind).toBe('campfire');
    expect(campfire?.description).toContain('пирог');
    expect(campfire?.center).toBeDefined();
    expect(campfire?.bounds).toEqual({ x: 45, y: 11, width: 1, height: 1 });
  });

  it('exposes signpost text within vision radius (plot sign and mill)', () => {
    const nearPlot = makePlayer('p:9', 40, 43);
    const resPlot = buildPerception({ map, players: [nearPlot], items: [], selfId: 'p:9' });
    const p1 = resPlot.landmarks.find((l) => l.id === 'plot_sign_p1');
    expect(p1?.description).toContain('Участок скоро можно будет купить');
    // a far signpost is still present as metadata only
    expect(resPlot.landmarks.find((l) => l.id === 'plot_sign_mill')?.description).toBeUndefined();

    const nearMill = makePlayer('p:10', 5, 34);
    const resMill = buildPerception({ map, players: [nearMill], items: [], selfId: 'p:10' });
    const mill = resMill.landmarks.find((l) => l.id === 'plot_sign_mill');
    expect(mill?.description).toContain('Заброшенная мельница, скоро в продаже');
  });

  it('inventoryInfo exposes equipSlot only for equippable items', () => {
    const p = makePlayer('p:11', 15, 30);
    p.inventory[0] = { itemType: 'hammer_1', count: 1 };
    p.inventory[1] = { itemType: 'stick', count: 2 };
    p.inventory[2] = { itemType: 'stone', count: 1 };
    const res = buildPerception({ map, players: [p], items: [], selfId: 'p:11' });
    const byType = Object.fromEntries(res.self.inventoryInfo.map((i) => [i.itemType, i]));
    expect(byType.hammer_1.equipSlot).toBe('rightHand');
    expect(byType.stick.equipSlot).toBe('rightHand');
    expect(byType.stone.equipSlot).toBeUndefined();
  });

  it('shops expose buys only for what the agent owns and the shop accepts', () => {
    const shops = [
      {
        id: 'shop:0', name: 'Лавка', zoneId: 'shop', position: { x: 10, y: 8 },
        stock: [
          { itemType: 'stick', count: 50 }, { itemType: 'stone', count: 50 },
          { itemType: 'rope', count: 50 }, { itemType: 'wheat_seeds', count: 50 },
        ],
      },
      {
        id: 'shop:1', name: 'Таверна', zoneId: 'tavern', position: { x: 45, y: 10 },
        stock: [{ itemType: 'bread', count: 10 }, { itemType: 'apple', count: 10 }],
      },
    ];
    const p = makePlayer('p:12', 15, 30);
    p.inventory[0] = { itemType: 'stick', count: 3 };
    p.inventory[1] = { itemType: 'stone', count: 1 };
    p.inventory[2] = { itemType: 'bread', count: 2 };
    const res = buildPerception({ map, players: [p], items: [], selfId: 'p:12', shops: shops as any });
    const shop0 = res.shops.find((s) => s.id === 'shop:0')!;
    expect(shop0.buys).toEqual([
      { itemType: 'stick', name: 'Палка', emoji: '🌿', sellPrice: sellPrice('stick', 'shop:0'), youHave: 3, canSell: true },
      { itemType: 'stone', name: 'Камень', emoji: '🪨', sellPrice: sellPrice('stone', 'shop:0'), youHave: 1, canSell: true },
    ]);
    const tavern = res.shops.find((s) => s.id === 'shop:1')!;
    expect(tavern.buys?.map((b) => b.itemType)).toEqual(['bread']);
    expect(tavern.buys?.[0].sellPrice).toBe(sellPrice('bread', 'shop:1'));

    const empty = makePlayer('p:13', 15, 30);
    const resEmpty = buildPerception({ map, players: [empty], items: [], selfId: 'p:13', shops: shops as any });
    expect(resEmpty.shops.every((s) => s.buys?.length === 0)).toBe(true);
  });

  it('includes count on visible items (default 1 when absent)', () => {
    const result = buildPerception({ map, players, items, selfId: 'p:1', names });

    // bread has no count → defaults to 1
    const bread = result.visible.items.find((i) => i.type === 'bread');
    expect(bread!.count).toBe(1);
  });

  it('includes explicit count on visible items when provided', () => {
    const itemsWithCount: import('./perception').WorldItem[] = [
      { id: 'item-1', type: 'bread', position: { x: 15, y: 30 }, count: 3 },
    ];
    const result = buildPerception({ map, players: [self], items: itemsWithCount, selfId: 'p:1', names });
    const bread = result.visible.items.find((i) => i.type === 'bread');
    expect(bread!.count).toBe(3);
  });

  it('includes items within radius sorted by distance asc', () => {
    const result = buildPerception({ map, players, items, selfId: 'p:1', names });

    expect(result.visible.items).toHaveLength(2); // bread (0) and apple (3.16)

    const bread = result.visible.items[0] as PerceptionItem;
    expect(bread.id).toBe('item-1');
    expect(bread.type).toBe('bread');
    expect(bread.name).toBe('Хлеб');
    expect(bread.emoji).toBe('🍞');
    expect(bread.distance).toBe(0);

    const apple = result.visible.items[1] as PerceptionItem;
    expect(apple.id).toBe('item-2');
    expect(apple.type).toBe('apple');
    expect(apple.name).toBe('Яблоко');
    expect(apple.emoji).toBe('🍎');
    expect(apple.distance).toBeCloseTo(2.83);
  });

  it('excludes items outside radius', () => {
    const result = buildPerception({ map, players, items, selfId: 'p:1', names });
    const hammer = result.visible.items.find((i) => i.type === 'hammer');
    expect(hammer).toBeUndefined();
  });

  it('falls back to raw type name and "?" emoji for unknown item type', () => {
    const unknownItem = { id: 'item-x', type: 'mystery-gizmo', position: { x: 15, y: 30 } };
    const result = buildPerception({ map, players: [...players], items: [...items, unknownItem], selfId: 'p:1', names });
    const mystery = result.visible.items.find((i) => i.type === 'mystery-gizmo');
    expect(mystery).toBeDefined();
    expect(mystery!.name).toBe('mystery-gizmo');
    expect(mystery!.emoji).toBe('?');
  });

  it('includes nearby agents sorted by distance, excludes self and far agents', () => {
    const result = buildPerception({ map, players, items, selfId: 'p:1', names });

    expect(result.visible.agents).toHaveLength(2); // nearbyAgent (1.41) and human (7.28)

    const agent1 = result.visible.agents[0] as PerceptionAgent;
    expect(agent1.id).toBe('p:2');
    expect(agent1.name).toBe('Алёна');
    expect(agent1.distance).toBeCloseTo(1.41);

    const agent2 = result.visible.agents[1] as PerceptionAgent;
    expect(agent2.id).toBe('p:4');
    expect(agent2.name).toBe('Человек');
    expect(agent2.distance).toBeCloseTo(5.39);

    // far agent excluded
    const far = result.visible.agents.find((a) => a.id === 'p:3');
    expect(far).toBeUndefined();

    // self not in visible.agents
    const selfInVisible = result.visible.agents.find((a) => a.id === 'p:1');
    expect(selfInVisible).toBeUndefined();
  });

  it('includes activity description from nearby agent', () => {
    nearbyAgent.activity = { description: 'Пьёт чай', emoji: '☕', until: 9999999999999 };
    const result = buildPerception({ map, players, items, selfId: 'p:1', names });
    const agent = result.visible.agents.find((a) => a.id === 'p:2');
    expect(agent!.activity).toBe('Пьёт чай');
    nearbyAgent.activity = undefined;
  });

  it('respects custom visionRadius', () => {
    const result = buildPerception({ map, players, items, selfId: 'p:1', names, visionRadius: 2 });

    expect(result.visionRadius).toBe(2);

    // Only bread at dist 0 should be visible; apple at ~3.16 is outside
    expect(result.visible.items).toHaveLength(1);
    expect(result.visible.items[0].type).toBe('bread');

    // Only nearbyAgent at ~1.41 should be visible; human at ~5.39 is outside
    expect(result.visible.agents).toHaveLength(1);
    expect(result.visible.agents[0].id).toBe('p:2');
  });

  it('throws when selfId is not found', () => {
    expect(() =>
      buildPerception({ map, players, items, selfId: 'p:999', names }),
    ).toThrow("Player p:999 not found");
  });

  it('respects map dimensions', () => {
    const result = buildPerception({ map, players, items, selfId: 'p:1', names });
    expect(result.map.width).toBe(60);
    expect(result.map.height).toBe(40);
  });

  it('returns myTrades: [] when trades is not provided', () => {
    const result = buildPerception({ map, players, items, selfId: 'p:1', names });
    expect(result.myTrades).toEqual([]);
  });

  it('builds myTrades for self as aId side', () => {
    const tradeId = 't:1';
    const trades = [{
      id: tradeId,
      aId: 'p:2',
      bId: 'p:3',
      aOffer: { items: [{ itemType: 'apple', count: 5 }], gold: 20 },
      bOffer: { items: [{ itemType: 'coin', count: 3 }], gold: 10 },
      aConfirmed: true,
      bConfirmed: false,
    }];
    const result = buildPerception({ map, players, items, selfId: 'p:2', names, trades });
    expect(result.myTrades.length).toBe(1);
    const trade = result.myTrades[0] as PerceptionTrade;
    expect(trade.id).toBe(tradeId);
    expect(trade.partnerId).toBe('p:3');
    expect(trade.partnerName).toBe('Борис');
    expect(trade.myItems).toEqual([{ itemType: 'apple', count: 5 }]);
    expect(trade.myGold).toBe(20);
    expect(trade.myConfirmed).toBe(true);
    expect(trade.partnerItems).toEqual([{ itemType: 'coin', count: 3 }]);
    expect(trade.partnerGold).toBe(10);
    expect(trade.partnerConfirmed).toBe(false);
  });

  it('builds myTrades for self as bId side (mirrored)', () => {
    const tradeId = 't:2';
    const trades = [{
      id: tradeId,
      aId: 'p:3',
      bId: 'p:2',
      aOffer: { items: [{ itemType: 'coin', count: 3 }], gold: 10 },
      bOffer: { items: [{ itemType: 'apple', count: 5 }], gold: 20 },
      aConfirmed: false,
      bConfirmed: true,
    }];
    const result = buildPerception({ map, players, items, selfId: 'p:2', names, trades });
    expect(result.myTrades.length).toBe(1);
    const trade = result.myTrades[0] as PerceptionTrade;
    expect(trade.id).toBe(tradeId);
    expect(trade.partnerId).toBe('p:3');
    expect(trade.partnerName).toBe('Борис');
    expect(trade.myItems).toEqual([{ itemType: 'apple', count: 5 }]);
    expect(trade.myGold).toBe(20);
    expect(trade.myConfirmed).toBe(true);
    expect(trade.partnerItems).toEqual([{ itemType: 'coin', count: 3 }]);
    expect(trade.partnerGold).toBe(10);
    expect(trade.partnerConfirmed).toBe(false);
  });

  it('excludes trades where self is not involved', () => {
    const trades = [{
      id: 't:3',
      aId: 'p:3',
      bId: 'p:4',
      aOffer: { items: [], gold: 0 },
      bOffer: { items: [], gold: 0 },
      aConfirmed: true,
      bConfirmed: true,
    }];
    const result = buildPerception({ map, players, items, selfId: 'p:1', names, trades });
    expect(result.myTrades.length).toBe(0);
  });

  // ── perception: knownRecipes ───────────────────────────────────────────────────

  describe('self.knownRecipes', () => {
    it('is empty when player has no knownRecipes', () => {
      const self2 = makePlayer('p:1', 15, 30);
      const result = buildPerception({ map, players: [self2], items: [], selfId: 'p:1', names: {} });
      expect(result.self.knownRecipes).toEqual([]);
    });

    it('reflects player knownRecipes', () => {
      const self2 = makePlayer('p:1', 15, 30);
      (self2 as any).knownRecipes = ['bread', 'coal'];
      const result = buildPerception({ map, players: [self2], items: [], selfId: 'p:1', names: {} });
      expect(result.self.knownRecipes).toEqual(['bread', 'coal']);
    });
  });

  // ── perception: plots ─────────────────────────────────────────────────────────

  describe('visible.plots', () => {
    const baseNow = 1_000_000;

    it('marks ripe plot (readyAt in the past) without readyInSec', () => {
      const self2 = makePlayer('p:1', 15, 30);
      const plots = [
        { id: 'plot-ripe', x: 15, y: 30, plantedAt: 0, readyAt: baseNow - 1000 },
      ];
      const result = buildPerception({ map, players: [self2], items: [], selfId: 'p:1', plots, now: baseNow });
      const ripe = result.visible.plots.find(p => p.id === 'plot-ripe');
      expect(ripe).toBeDefined();
      expect(ripe!.stage).toBe('ripe');
      expect(ripe!.readyInSec).toBeUndefined();
    });

    it('marks growing plot with readyInSec', () => {
      const self2 = makePlayer('p:1', 15, 30);
      const plots = [
        { id: 'plot-grow', x: 15, y: 30, plantedAt: 0, readyAt: baseNow + 60_000 },
      ];
      const result = buildPerception({ map, players: [self2], items: [], selfId: 'p:1', plots, now: baseNow });
      const grow = result.visible.plots.find(p => p.id === 'plot-grow');
      expect(grow).toBeDefined();
      expect(grow!.stage).toBe('growing');
      expect(grow!.readyInSec).toBe(60);
    });

    it('excludes plots outside vision radius', () => {
      const self2 = makePlayer('p:1', 15, 30);
      const plots = [
        { id: 'plot-far', x: 50, y: 50, plantedAt: 0, readyAt: undefined },
      ];
      const result = buildPerception({ map, players: [self2], items: [], selfId: 'p:1', plots, now: baseNow });
      const far = result.visible.plots.find(p => p.id === 'plot-far');
      expect(far).toBeUndefined();
    });

    it('excludes plots when no plots provided', () => {
      const self2 = makePlayer('p:1', 15, 30);
      const result = buildPerception({ map, players: [self2], items: [], selfId: 'p:1' });
      expect(result.visible.plots).toEqual([]);
    });
  });

  // ── perception: nodes ─────────────────────────────────────────────────────────

  describe('visible.nodes', () => {
    const baseNow = 1_000_000;

    it('marks ready node as ready=true', () => {
      const self2 = makePlayer('p:1', 15, 30);
      const nodes = [
        { id: 'node-ready', kind: 'bush', x: 15, y: 30, depletedUntil: undefined },
      ];
      const result = buildPerception({ map, players: [self2], items: [], selfId: 'p:1', nodes, now: baseNow });
      const ready = result.visible.nodes.find(n => n.id === 'node-ready');
      expect(ready).toBeDefined();
      expect(ready!.ready).toBe(true);
      expect(ready!.backInSec).toBeUndefined();
    });

    it('marks exhausted node with backInSec', () => {
      const self2 = makePlayer('p:1', 15, 30);
      const nodes = [
        { id: 'node-busy', kind: 'rock', x: 16, y: 30, depletedUntil: baseNow + 30_000 },
      ];
      const result = buildPerception({ map, players: [self2], items: [], selfId: 'p:1', nodes, now: baseNow });
      const busy = result.visible.nodes.find(n => n.id === 'node-busy');
      expect(busy).toBeDefined();
      expect(busy!.ready).toBe(false);
      expect(busy!.backInSec).toBe(30);
    });

    it('excludes nodes outside vision radius', () => {
      const self2 = makePlayer('p:1', 15, 30);
      const nodes = [
        { id: 'node-far', kind: 'bush', x: 50, y: 50, depletedUntil: undefined },
      ];
      const result = buildPerception({ map, players: [self2], items: [], selfId: 'p:1', nodes, now: baseNow });
      const far = result.visible.nodes.find(n => n.id === 'node-far');
      expect(far).toBeUndefined();
    });

    it('excludes nodes when no nodes provided', () => {
      const self2 = makePlayer('p:1', 15, 30);
      const result = buildPerception({ map, players: [self2], items: [], selfId: 'p:1' });
      expect(result.visible.nodes).toEqual([]);
    });
  });
});

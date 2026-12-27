import { buildPerception, AGENT_VISION_RADIUS, goldPurseDescription, GOLD_PURSE_TIERS, visibleEquipmentOf, type AgentPerception, type PerceptionItem, type PerceptionAgent, type PerceptionTrade } from './perception';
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
      { slot: 'rightHand', itemType: 'hammer_1', name: 'Каменный молоток', emoji: '🔨', description: 'Каменный молоток: в руке дробит камень и даёт больше камня, нужен для муки и улучшений' },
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

  it('marks a fishing spot on cooldown with fishingOnCooldown and fishingReadyInSec', () => {
    const now = 10_000;
    const result = buildPerception({
      map, players, items, selfId: 'p:1', names, now,
      fishingSpots: { fishing_1: { streak: 0, lastCatchAt: 0, cooldownUntil: now + 120_000 } },
    });
    const spot = result.landmarks.find((l) => l.id === 'fishing_1');
    expect(spot?.fishingOnCooldown).toBe(true);
    expect(spot?.fishingReadyInSec).toBe(120);
    const ready = result.landmarks.find((l) => l.id === 'fishing_2');
    expect(ready?.fishingOnCooldown).toBeUndefined();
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
      'Заброшенная мельница: восстановить можно будет после постройки ратуши',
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
    expect(p1?.description).toContain('Участок: продажа откроется после постройки ратуши');
    // a far signpost is still present as metadata only
    expect(resPlot.landmarks.find((l) => l.id === 'plot_sign_mill')?.description).toBeUndefined();

    const nearMill = makePlayer('p:10', 5, 34);
    const resMill = buildPerception({ map, players: [nearMill], items: [], selfId: 'p:10' });
    const mill = resMill.landmarks.find((l) => l.id === 'plot_sign_mill');
    expect(mill?.description).toContain('Заброшенная мельница: восстановить можно будет после постройки ратуши');
  });

  it('mill signpost hidden while mill is under construction; restored text after completion', () => {
    const nearMill = makePlayer('p:10', 5, 34);
    const mkSite = (status: 'building' | 'completed') =>
      [
        {
          id: 'social_mill',
          kind: 'mill',
          name: 'Ветряная мельница',
          x: 2,
          y: 28,
          width: 6,
          height: 6,
          status,
          cost: 2500,
          durationMs: 1800000,
          storage: { sticks: 0, stones: 0, gold: 0 },
          contributions: [],
          progressMs: 0,
          carryMs: 0,
        },
      ] as any;
    const resBuild = buildPerception({
      map,
      players: [nearMill],
      items: [],
      selfId: 'p:10',
      constructions: mkSite('building'),
    });
    expect(resBuild.landmarks.find((l) => l.id === 'plot_sign_mill')).toBeUndefined();
    expect(resBuild.landmarks.filter((l) => l.kind === 'plot_sign')).toHaveLength(7);

    const resDone = buildPerception({
      map,
      players: [nearMill],
      items: [],
      selfId: 'p:10',
      constructions: mkSite('completed'),
    });
    const sign = resDone.landmarks.find((l) => l.id === 'plot_sign_mill');
    expect(sign?.description).toContain('Мельница восстановлена');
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

  // ── perception: lands ────────────────────────────────────────────────────

  describe('visible.lands', () => {
    const self2 = makePlayer('p:1', 15, 30);
    self2.gold = 500;

    it('omits lands when params.lands is absent', () => {
      const result = buildPerception({ map, players: [self2], items: [], selfId: 'p:1' });
      expect(result.lands).toBeUndefined();
    });

    it('omits lands when lands array is empty', () => {
      const result = buildPerception({ map, players: [self2], items: [], selfId: 'p:1', lands: [] });
      expect(result.lands).toBeUndefined();
    });

    it('unowned affordable land: isOwn false, canBuy true, no ownerId', () => {
      const lands = [
        { id: 'p1', x: 40, y: 44, width: 4, height: 4, price: 1500 },
      ];
      const result = buildPerception({ map, players: [self2], items: [], selfId: 'p:1', lands });
      expect(result.lands).toHaveLength(1);
      const land = result.lands![0];
      expect(land.id).toBe('p1');
      expect(land.x).toBe(40);
      expect(land.y).toBe(44);
      expect(land.width).toBe(4);
      expect(land.height).toBe(4);
      expect(land.price).toBe(1500);
      expect(land.ownerId).toBeUndefined();
      expect(land.isOwn).toBe(false);
      expect(land.canBuy).toBe(false); // price 1500 > gold 500
    });

    it('unowned affordable land with enough gold: canBuy true', () => {
      const self3 = makePlayer('p:1', 15, 30);
      self3.gold = 2000;
      const lands = [
        { id: 'p1', x: 40, y: 44, width: 4, height: 4, price: 1500 },
      ];
      const result = buildPerception({ map, players: [self3], items: [], selfId: 'p:1', lands });
      expect(result.lands).toHaveLength(1);
      expect(result.lands![0].canBuy).toBe(true);
      expect(result.lands![0].isOwn).toBe(false);
    });

    it('owned by self: isOwn true, canBuy false, ownerId present', () => {
      const self3 = makePlayer('p:1', 15, 30);
      self3.gold = 500;
      const lands = [
        { id: 'p1', x: 40, y: 44, width: 4, height: 4, price: 1500, ownerId: 'p:1' },
      ];
      const result = buildPerception({ map, players: [self3], items: [], selfId: 'p:1', lands });
      expect(result.lands).toHaveLength(1);
      const land = result.lands![0];
      expect(land.isOwn).toBe(true);
      expect(land.canBuy).toBe(false);
      expect(land.ownerId).toBe('p:1');
    });

    it('owned by other player: isOwn false, canBuy false, ownerId present', () => {
      const self3 = makePlayer('p:1', 15, 30);
      self3.gold = 2000;
      const p2 = makePlayer('p:2', 20, 20);
      const lands = [
        { id: 'p1', x: 40, y: 44, width: 4, height: 4, price: 1500, ownerId: 'p:2' },
      ];
      const result = buildPerception({ map, players: [self3, p2], items: [], selfId: 'p:1', lands });
      expect(result.lands).toHaveLength(1);
      const land = result.lands![0];
      expect(land.isOwn).toBe(false);
      expect(land.canBuy).toBe(false);
      expect(land.ownerId).toBe('p:2');
    });

    it('price > self.gold: canBuy false', () => {
      const self3 = makePlayer('p:1', 15, 30);
      self3.gold = 100;
      const lands = [
        { id: 'p1', x: 40, y: 44, width: 4, height: 4, price: 1500 },
      ];
      const result = buildPerception({ map, players: [self3], items: [], selfId: 'p:1', lands });
      expect(result.lands![0].canBuy).toBe(false);
    });

    it('land.house with matching completed construction: house.status "completed"', () => {
      const self3 = makePlayer('p:1', 15, 30);
      self3.gold = 2000;
      const lands: Array<{ id: string; x: number; y: number; width: number; height: number; price: number; house?: { model: 'cottage' | 'cottage_1' | 'cottage_2'; price: number; siteId: string } }> = [
        {
          id: 'p1', x: 40, y: 44, width: 4, height: 4, price: 1500,
          house: { model: 'cottage', price: 2000, siteId: 'house:p1' },
        },
      ];
      const constructions: Array<{ id: string; kind: string; name: string; ownerId?: string; x: number; y: number; width: number; height: number; status: 'building' | 'completed'; cost: number; durationMs: number; storage: { sticks: number; stones: number; gold: number }; contributions: { playerId: string; name: string; sticks: number; stones: number; gold: number }[]; progressMs: number; carryMs: number }> = [
        {
          id: 'house:p1', kind: 'house', name: 'Дом p1', ownerId: 'p:1',
          x: 40, y: 44, width: 4, height: 4, status: 'completed',
          cost: 2000, durationMs: 60000, storage: { sticks: 0, stones: 0, gold: 0 },
          contributions: [], progressMs: 60000, carryMs: 0,
        },
      ];
      const result = buildPerception({ map, players: [self3], items: [], selfId: 'p:1', lands, constructions });
      expect(result.lands).toHaveLength(1);
      expect(result.lands![0].house).toEqual({
        model: 'cottage',
        price: 2000,
        siteId: 'house:p1',
        status: 'completed',
      });
    });

    it('land.house without matching construction: no status in house', () => {
      const self3 = makePlayer('p:1', 15, 30);
      self3.gold = 2000;
      const lands: Array<{ id: string; x: number; y: number; width: number; height: number; price: number; house?: { model: 'cottage' | 'cottage_1' | 'cottage_2'; price: number; siteId: string } }> = [
        {
          id: 'p1', x: 40, y: 44, width: 4, height: 4, price: 1500,
          house: { model: 'cottage', price: 2000, siteId: 'house:p1' },
        },
      ];
      const result = buildPerception({ map, players: [self3], items: [], selfId: 'p:1', lands });
      expect(result.lands).toHaveLength(1);
      expect(result.lands![0].house).toEqual({
        model: 'cottage',
        price: 2000,
        siteId: 'house:p1',
      });
      expect(result.lands![0].house!.status).toBeUndefined();
    });

    it('multiple lands with mixed states', () => {
      const self3 = makePlayer('p:1', 15, 30);
      self3.gold = 3000;
      const lands = [
        { id: 'p1', x: 40, y: 44, width: 4, height: 4, price: 1500 },
        { id: 'p2', x: 48, y: 44, width: 4, height: 4, price: 1500, ownerId: 'p:1' },
        { id: 'p3', x: 56, y: 40, width: 4, height: 4, price: 5000 },
      ];
      const result = buildPerception({ map, players: [self3], items: [], selfId: 'p:1', lands });
      expect(result.lands).toHaveLength(3);
      expect(result.lands![0].id).toBe('p1');
      expect(result.lands![0].canBuy).toBe(true);
      expect(result.lands![0].isOwn).toBe(false);
      expect(result.lands![1].id).toBe('p2');
      expect(result.lands![1].isOwn).toBe(true);
      expect(result.lands![1].canBuy).toBe(false);
      expect(result.lands![1].ownerId).toBe('p:1');
      expect(result.lands![2].id).toBe('p3');
      expect(result.lands![2].canBuy).toBe(false); // 5000 > 3000
      expect(result.lands![2].isOwn).toBe(false);
    });
  });
});

describe('perception — private garden and thief visibility', () => {
  it('чужая спелая грядка: canHarvest=false, canSteal=true, ownerName виден', () => {
    const map = new WorldMap(makeSerializedWorldMap());
    const self = makePlayer('p:1', 15, 30);
    const owner = makePlayer('p:2', 16, 31);
    const res = buildPerception({
      map,
      players: [self, owner],
      items: [],
      selfId: 'p:1',
      names: { 'p:2': 'Боб' },
      plots: [{ id: 'garden_p1_1', x: 14, y: 32, plantedAt: 0, readyAt: 1, ownerId: 'p:2', landId: 'p1' }],
    });
    const plot = res.visible.plots.find((p) => p.id === 'garden_p1_1')!;
    expect(plot.stage).toBe('ripe');
    expect(plot.ownerId).toBe('p:2');
    expect(plot.ownerName).toBe('Боб');
    expect(plot.isOwn).toBe(false);
    expect(plot.canHarvest).toBe(false);
    expect(plot.canSteal).toBe(true);
  });

  it('своя грядка: isOwn=true, canHarvest=true, canSteal=false', () => {
    const map = new WorldMap(makeSerializedWorldMap());
    const self = makePlayer('p:2', 15, 30);
    const res = buildPerception({
      map,
      players: [self],
      items: [],
      selfId: 'p:2',
      names: { 'p:2': 'Боб' },
      plots: [{ id: 'garden_p1_1', x: 14, y: 32, plantedAt: 0, readyAt: 1, ownerId: 'p:2', landId: 'p1' }],
    });
    const plot = res.visible.plots.find((p) => p.id === 'garden_p1_1')!;
    expect(plot.isOwn).toBe(true);
    expect(plot.canHarvest).toBe(true);
    expect(plot.canSteal).toBe(false);
  });

  it('кража видна соседям как activity ворующего персонажа', () => {
    const map = new WorldMap(makeSerializedWorldMap());
    const self = makePlayer('p:1', 15, 30);
    const thief = makePlayer('p:2', 16, 31);
    thief.activity = { description: 'Крадёт урожай у Боб', emoji: '🥷', until: 9999999999999 };
    const res = buildPerception({ map, players: [self, thief], items: [], selfId: 'p:1', names: { 'p:2': 'Стелла' } });
    const seen = res.visible.agents.find((a) => a.id === 'p:2')!;
    expect(seen.activity).toBe('Крадёт урожай у Боб');
  });
});


describe('perception — яблони (25.12.2026)', () => {
  it('публичная яблоня видна: canPick=true при яблоках, canSteal=false, kind=public', () => {
    const map = new WorldMap(makeSerializedWorldMap());
    const self = makePlayer('p:1', 20, 30);
    const res = buildPerception({
      map,
      players: [self],
      items: [],
      selfId: 'p:1',
      appleTrees: [{ id: 'apple_tree_public', x: 20, y: 29, apples: 3 }],
    });
    expect(res.visible.appleTrees).toHaveLength(1);
    expect(res.visible.appleTrees[0]).toMatchObject({
      id: 'apple_tree_public',
      x: 20,
      y: 29,
      kind: 'public',
      apples: 3,
      maxApples: 3,
      canPick: true,
      canSteal: false,
    });
    expect(res.visible.appleTrees[0].ownerId).toBeUndefined();
  });

  it('чужая личная яблоня: canPick=false, canSteal=true, ownerName и nextAppleInSec', () => {
    const map = new WorldMap(makeSerializedWorldMap());
    const self = makePlayer('p:1', 30, 5);
    const owner = makePlayer('p:2', 31, 5);
    const now = 1_000_000;
    const res = buildPerception({
      map,
      players: [self, owner],
      items: [],
      selfId: 'p:1',
      names: { 'p:2': 'Боб' },
      now,
      appleTrees: [{ id: 'apple_tree_p4', x: 30, y: 4, apples: 1, nextAppleAt: now + 600_000, ownerId: 'p:2', landId: 'p4' }],
    });
    const tree = res.visible.appleTrees.find((t) => t.id === 'apple_tree_p4')!;
    expect(tree).toMatchObject({
      kind: 'personal',
      apples: 1,
      maxApples: 2,
      ownerId: 'p:2',
      ownerName: 'Боб',
      isOwn: false,
      canPick: false,
      canSteal: true,
      nextAppleInSec: 600,
    });
  });

  it('своя личная яблоня: isOwn=true, canPick при яблоках=true, canSteal=false', () => {
    const map = new WorldMap(makeSerializedWorldMap());
    const self = makePlayer('p:2', 30, 5);
    const res = buildPerception({
      map,
      players: [self],
      items: [],
      selfId: 'p:2',
      names: { 'p:2': 'Боб' },
      appleTrees: [{ id: 'apple_tree_p4', x: 30, y: 4, apples: 2, ownerId: 'p:2', landId: 'p4' }],
    });
    const tree = res.visible.appleTrees[0];
    expect(tree.isOwn).toBe(true);
    expect(tree.canPick).toBe(true);
    expect(tree.canSteal).toBe(false);
    // Полное дерево — таймер не показывается
    expect(tree.nextAppleInSec).toBeUndefined();
  });

  it('пустая яблоня и яблоня вне радиуса зрения: без флагов / скрыта', () => {
    const map = new WorldMap(makeSerializedWorldMap());
    const self = makePlayer('p:1', 20, 30);
    const res = buildPerception({
      map,
      players: [self],
      items: [],
      selfId: 'p:1',
      appleTrees: [
        { id: 'apple_tree_public', x: 20, y: 29, apples: 0 },
        { id: 'apple_tree_p4', x: 30, y: 4, apples: 1, ownerId: 'p:2', landId: 'p4' },
      ],
    });
    expect(res.visible.appleTrees).toHaveLength(1);
    expect(res.visible.appleTrees[0].canPick).toBe(false);
    expect(res.visible.appleTrees[0].canSteal).toBe(false);
  });
});

describe('perception — указатель участка убран при стройке дома', () => {
  it('plot_sign_p1 исчезает, если на p1 есть house (стройка/дом); остальные остаются', () => {
    const map = new WorldMap(makeSerializedWorldMap());
    const self = makePlayer('p:1', 15, 30);
    const res = buildPerception({
      map,
      players: [self],
      items: [],
      selfId: 'p:1',
      names: {},
      lands: [{
        id: 'p1', x: 40, y: 44, width: 4, height: 4, price: 700, ownerId: 'p:1',
        house: { model: 'cottage', price: 850, siteId: 'house_p1', features: ['kitchen', 'garden'] },
      }] as any,
    });
    const signIds = res.landmarks.filter((l) => l.kind === 'plot_sign').map((l) => l.id);
    expect(signIds).not.toContain('plot_sign_p1');
    expect(signIds).toContain('plot_sign_p2');
    expect(signIds).toContain('plot_sign_mill');
  });
});


describe('perception — текст табличек участков после открытия продажи', () => {
  const makeLand = (id: string, extra: any = {}) => ({
    id, x: 40, y: 44, width: 4, height: 4, price: 700, ...extra,
  });
  it('свободный участок: «Участок «Имя» продаётся, купить можно в ратуше»', () => {
    const map = new WorldMap(makeSerializedWorldMap());
    const self = makePlayer('p:1', 40, 46); // рядом с указателем p1
    const res = buildPerception({
      map,
      players: [self],
      items: [],
      selfId: 'p:1',
      names: {},
      lands: [makeLand('p1')] as any,
    });
    const sign = res.landmarks.find((l) => l.id === 'plot_sign_p1');
    expect(sign?.name).toBe('Указатель участка «Южный плёс»');
    expect(sign?.description).toBe('Табличка: Участок «Южный плёс» продаётся, купить можно в ратуше');
  });
  it('купленный без дома: «Участок «Имя» уже куплен»', () => {
    const map = new WorldMap(makeSerializedWorldMap());
    const self = makePlayer('p:1', 48, 46);
    const res = buildPerception({
      map,
      players: [self],
      items: [],
      selfId: 'p:1',
      names: {},
      lands: [makeLand('p2', { ownerId: 'p:2' })] as any,
    });
    const sign = res.landmarks.find((l) => l.id === 'plot_sign_p2');
    expect(sign?.description).toBe('Табличка: Участок «Солнечный юг» уже куплен');
  });
});


describe('perception — имя владельца участка (ратуша и ИИ)', () => {
  const makeLand = (id: string, extra: any = {}) => ({
    id, x: 40, y: 44, width: 4, height: 4, price: 700, ...extra,
  });
  it('ownerName из land попадает в lands[] и в текст таблички', () => {
    const map = new WorldMap(makeSerializedWorldMap());
    const self = makePlayer('p:1', 48, 46);
    const res = buildPerception({
      map, players: [self], items: [], selfId: 'p:1', names: {},
      lands: [makeLand('p2', { ownerId: 'p:2', ownerName: 'Боб' })] as any,
    });
    expect(res.lands?.[0].ownerName).toBe('Боб');
    const sign = res.landmarks.find((l) => l.id === 'plot_sign_p2');
    expect(sign?.description).toBe('Табличка: Участок «Солнечный юг» уже куплен: Боб');
  });
  it('если ownerName нет — берётся из names по ownerId', () => {
    const map = new WorldMap(makeSerializedWorldMap());
    const self = makePlayer('p:1', 48, 46);
    const res = buildPerception({
      map, players: [self], items: [], selfId: 'p:1', names: { 'p:2': 'Боб' },
      lands: [makeLand('p2', { ownerId: 'p:2' })] as any,
    });
    expect(res.lands?.[0].ownerName).toBe('Боб');
    const sign = res.landmarks.find((l) => l.id === 'plot_sign_p2');
    expect(sign?.description).toBe('Табличка: Участок «Солнечный юг» уже куплен: Боб');
  });
});

// ---------------------------------------------------------------------------
// das-161: active boards in perception
// ---------------------------------------------------------------------------

describe('perception — active boards gating', () => {
  const map = new WorldMap(makeSerializedWorldMap());
  const selfAtWestBoard = makePlayer('p:1', 10.5, 36.5); // active tile of board:2 (10,35)
  const note = { id: 'n1', authorId: 'p:2', authorName: 'Уве', text: 'Нужны руки на стройку', createdAt: 1000 };
  const site = (id: string, kind: string, x: number, y: number) => ({
    id, kind, name: id, x, y, width: 1, height: 1, status: 'completed' as const,
    cost: 0, durationMs: 0, storage: { sticks: 0, stones: 0, gold: 0 },
    contributions: [], progressMs: 0, carryMs: 0,
  });
  const townHall = site('town_hall', 'town_hall', 40, 20);
  const westDone = site('social_board_west', 'board', 10, 35);
  const southDone = site('social_board_south', 'board', 52, 38);

  const nearBaseBoard = makePlayer('p:1', 12.5, 13.5); // активный тайл board:0 (12,12)
  const nearBoard2NotReach = makePlayer('p:1', 10.5, 33.5); // в радиусе 12 от board:2 (10,35), но не на активном тайле

  test('в радиусе видны только близкие доски; новые доски появляются после работ', () => {
    const atBase = buildPerception({ map, players: [nearBaseBoard], items: [], selfId: 'p:1', constructions: [townHall], notes: [note], now: 2000 });
    expect(atBase.boards?.map((b) => b.id)).toEqual(['board:0']);
    const atBaseAfter = buildPerception({ map, players: [nearBaseBoard], items: [], selfId: 'p:1', constructions: [townHall, westDone, southDone], notes: [note], now: 2000 });
    expect(atBaseAfter.boards?.map((b) => b.id)).toEqual(['board:0']);
    const atWestBefore = buildPerception({ map, players: [selfAtWestBoard], items: [], selfId: 'p:1', constructions: [townHall], notes: [note], now: 2000 });
    expect(atWestBefore.boards).toEqual([]);
    const atWestAfter = buildPerception({ map, players: [selfAtWestBoard], items: [], selfId: 'p:1', constructions: [townHall, westDone, southDone], notes: [note], now: 2000 });
    expect(atWestAfter.boards?.map((b) => b.id)).toEqual(['board:2']);
  });

  test('installed board:2 is in reach and shows author + text; других далеких досок нет', () => {
    const res = buildPerception({ map, players: [selfAtWestBoard], items: [], selfId: 'p:1', constructions: [townHall, westDone], notes: [note], now: 2000 });
    expect(res.boards?.map((b) => b.id)).toEqual(['board:2']);
    const b2 = res.boards?.find((b) => b.id === 'board:2')!;
    expect(b2.inReach).toBe(true);
    expect(b2.notes[0].text).toBe(note.text);
    expect(b2.notes[0].authorName).toBe('Уве');
    expect(b2.notes[0].authorId).toBe('p:2');
  });

  test('в радиусе, но не у доски: видно newCount и id/isNew, без автора и текста', () => {
    const res = buildPerception({ map, players: [nearBoard2NotReach], items: [], selfId: 'p:1', constructions: [townHall, westDone], notes: [note], now: 2000 });
    const b2 = res.boards?.find((b) => b.id === 'board:2')!;
    expect(b2).toBeDefined();
    expect(b2.inReach).toBe(false);
    expect(b2.newCount).toBe(1);
    expect(b2.notes[0]).toMatchObject({ id: 'n1', isNew: true });
    expect(b2.notes[0].authorName).toBeUndefined();
    expect(b2.notes[0].authorId).toBeUndefined();
    expect(b2.notes[0].text).toBeUndefined();
  });

  test('inactive new board has no landmark and no note reach', () => {
    const res = buildPerception({ map, players: [selfAtWestBoard], items: [], selfId: 'p:1', constructions: [townHall], notes: [note], now: 2000 });
    expect(res.landmarks.some((l) => l.id === 'construction_social_board_west')).toBe(false);
    expect(res.boards).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// das-169: mill perception
// ---------------------------------------------------------------------------

describe('perception — mill state', () => {
  const map = new WorldMap(makeSerializedWorldMap());
  const near = makePlayer('p:1', 5.5, 35.5);
  const far = makePlayer('p:1', 30, 30);

  test('mill landmark and snapshot expose own/other cells and flags when near', () => {
    const mill = {
      restoredAt: 1000,
      totalFlourMilled: 4,
      cells: {
        'p:1': { seeds: 4, flour: 2, progressMs: 2500 },
        'p:2': { seeds: 0, flour: 5, progressMs: 0 },
      },
    };
    const res = buildPerception({
      map, players: [near], items: [], selfId: 'p:1', names: { 'p:2': 'Уве' },
      mill, now: 2000,
    });
    const lm = res.landmarks.find((l) => l.id === 'mill');
    expect(lm).toBeDefined();
    expect(lm!.restored).toBe(true);
    expect(res.mill).toEqual({
      restored: true,
      inReach: true,
      myCell: { seeds: 4, flour: 2, progressMs: 2500 },
      otherCells: [{ ownerId: 'p:2', ownerName: 'Уве', flour: 5 }],
      totalFlourMilled: 4,
      canLoad: true,
      canTake: true,
      canSteal: true,
    });
  });

  test('far player sees restored mill but inReach flags false', () => {
    const mill = { restoredAt: 1000, totalFlourMilled: 0, cells: { 'p:1': { seeds: 0, flour: 3, progressMs: 0 } } };
    const res = buildPerception({ map, players: [far], items: [], selfId: 'p:1', mill, now: 2000 });
    expect(res.mill?.restored).toBe(true);
    expect(res.mill?.inReach).toBe(false);
    expect(res.mill?.canLoad).toBe(false);
    expect(res.mill?.canTake).toBe(false);
    expect(res.mill?.canSteal).toBe(false);
  });

  test('no mill param → no mill landmark or snapshot (legacy perception unchanged)', () => {
    const res = buildPerception({ map, players: [near], items: [], selfId: 'p:1' });
    expect(res.mill).toBeUndefined();
    expect(res.landmarks.some((l) => l.id === 'mill')).toBe(false);
  });
});


describe('видимость чужих игроков для NPC (25.12.2026)', () => {
  it('кошелёк: 7 вариантов и точные границы наполненности', () => {
    const d = (g: number) => goldPurseDescription(g);
    expect(GOLD_PURSE_TIERS).toHaveLength(7);
    expect(d(0)).toBe('пустой кошелёк на поясе');
    expect(d(-5)).toBe('пустой кошелёк на поясе');
    expect(d(1)).toContain('тощий кошелёк');
    expect(d(49)).toContain('тощий кошелёк');
    expect(d(50)).toContain('небольшой кошелёк');
    expect(d(199)).toContain('небольшой кошелёк');
    expect(d(200)).toBe('увесистый кошель с монетами');
    expect(d(499)).toBe('увесистый кошель с монетами');
    expect(d(500)).toContain('тугой кошель');
    expect(d(999)).toContain('тугой кошель');
    expect(d(1000)).toBe('огромный кошелёк, кажется, там целое состояние');
    expect(d(1999)).toBe('огромный кошелёк, кажется, там целое состояние');
    expect(d(2000)).toContain('распирает от золота');
    expect(d(99999)).toContain('распирает от золота');
  });

  it('видимая экипировка: только надетое, в порядке слотов; пустые слоты пропущены', () => {
    expect(visibleEquipmentOf(undefined)).toEqual([]);
    expect(visibleEquipmentOf({ hat: 'hat', rightHand: 'hammer_1', leftHand: undefined })).toEqual([
      { slot: 'hat', itemType: 'hat', name: 'Кепка' },
      { slot: 'rightHand', itemType: 'hammer_1', name: 'Каменный молоток' },
    ]);
  });

  it('в снимке чужого игрока: экипировка и goldPurse, но НЕ инвентарь и не точное золото', () => {
    const map = new WorldMap(makeSerializedWorldMap());
    const self = makePlayer('p:1', 10, 10);
    const other = makePlayer('p:2', 11, 10);
    other.equipment = { rightHand: 'hammer_1', hat: 'hat' } as any;
    other.gold = 1234;
    other.inventory = emptyInventory();
    other.inventory[0] = { itemType: 'apple_pie', count: 1 } as any;
    other.inventory[1] = { itemType: 'gem', count: 1 } as any;
    const res = buildPerception({ map, players: [self, other], items: [], selfId: 'p:1', names: { 'p:2': 'Гриша' } });
    const seen = res.visible.agents.find((a) => a.id === 'p:2')!;
    expect(seen.equipment).toEqual([
      { slot: 'hat', itemType: 'hat', name: 'Кепка' },
      { slot: 'rightHand', itemType: 'hammer_1', name: 'Каменный молоток' },
    ]);
    expect(seen.goldPurse).toBe('огромный кошелёк, кажется, там целое состояние');
    const json = JSON.stringify(seen);
    expect(json).not.toContain('inventory');
    expect(json).not.toContain('1234');
    expect(json).not.toContain('apple_pie');
    expect(json).not.toContain('gem');
    expect(json).not.toContain('Пирог');
  });
});

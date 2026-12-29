import { Player, inCampfireWarmth } from './player';
import { CAMPFIRE, HUNGER_STEP_MS } from '../constants';
import { getItemType } from './itemTypes';
import { itemInputs } from './itemInputs';
import { buildPerception } from './perception';
import { WorldMap } from './worldMap';
import { ZONES } from '../../data/zones';
import { emptyInventory } from './inventory';
import { parseAgentActions, validateAgentAction } from './agentActions';
import { parseStoredPlan, serializePlan } from './agentPlan';
import { needsHints, buildSystemPrompt, buildDecisionMessages } from './agentPrompt';
import type { AgentPerception } from './perception';
import { Agent } from './agent';
import { AbstractGame } from '../engine/abstractGame';
import type { Value } from 'convex/values';

function player(over: any = {}): Player {
  return new Player({
    id: 'p:1', lastInput: 0, position: { x: 2, y: 2 }, facing: { dx: 1, dy: 0 }, speed: 0, ...over,
  } as any);
}

describe('hunger model (das-118)', () => {
  it('items declare hungerRestore', () => {
    expect(getItemType('bread')?.hungerRestore).toBe(6);
    expect(getItemType('apple')?.hungerRestore).toBe(4);
    expect(getItemType('fish')?.hungerRestore).toBe(2);
    expect(getItemType('wheat_seeds')?.hungerRestore).toBe(0);
    expect(getItemType('apple_pie')?.hungerRestore).toBe(8);
    expect(getItemType('fish_pie')?.hungerRestore).toBe(8);
    expect(getItemType('flour')?.hungerRestore).toBe(2);
    expect(getItemType('stone')?.hungerRestore).toBeUndefined();
    expect(getItemType('water')?.hungerRestore).toBeUndefined();
    expect(getItemType('stick')?.hungerRestore).toBe(-1);
  });

  it('Player defaults, clamp, serialize roundtrip and hungerSpeedMult', () => {
    const p = player();
    expect(p.hunger).toBe(8);
    expect(p.hungerSpeedMult()).toBe(1);
    p.hunger = 4; expect(p.hungerSpeedMult()).toBeCloseTo(0.9);
    p.hunger = 3; expect(p.hungerSpeedMult()).toBeCloseTo(0.8);
    p.hunger = 2; expect(p.hungerSpeedMult()).toBeCloseTo(0.7);
    p.hunger = 1; expect(p.hungerSpeedMult()).toBeCloseTo(0.6);
    p.hunger = 0; expect(p.hungerSpeedMult()).toBe(0.5);
    p.hunger = 5; expect(p.hungerSpeedMult()).toBe(1);
    const clone = new Player(p.serialize() as any);
    expect(clone.hunger).toBe(5);
    expect(player({ hunger: 99 }).hunger).toBe(9);
    expect(player({ hunger: -5 }).hunger).toBe(0);
  });

  it('hunger decreases by 1 every 720000 ms and floors at 0', () => {
    const p = player({ hunger: 8, hungerAcc: 0, lastNeedsAt: 0 });
    p.tick({} as any, 719_999);
    expect(p.hunger).toBe(8);
    p.tick({} as any, 720_000);
    expect(p.hunger).toBe(7);
    p.tick({} as any, 2_880_000);
    expect(p.hunger).toBe(4);
    p.tick({} as any, 10_000_000);
    expect(p.hunger).toBe(0);
    const p2 = player({ hunger: 8, hungerAcc: 5_000, lastNeedsAt: 0 });
    p2.tick({} as any, 720_000);
    expect(p2.hunger).toBe(7);
    expect(p2.hungerAcc).toBe(5_000);
  });

  it('eat input consumes food and raises hunger with clamp and errors', () => {
    const mk = (cells: any[], hunger = 6) => {
      const p = player({ hunger });
      p.inventory = p.inventory.map((c, i) => (cells[i] ? cells[i] : c));
      const events: any[] = [];
      const game: any = {
        world: { players: new Map([[p.id, p]]), items: [] },
        worldMap: { getZoneAt: () => undefined },
        logEvent: (...args: any[]) => events.push(args),
      };
      return { p, game, events };
    };
    const a = mk([{ itemType: 'bread', count: 1 }], 6);
    itemInputs.eat.handler(a.game, 1000, { playerId: 'p:1', itemType: 'bread' });
    expect(a.p.hunger).toBe(9);
    expect(a.p.inventory[0]).toBeNull();
    expect(a.events[0][2]).toBe('ate');
    expect(a.events[0][3]).toEqual({ itemType: 'bread', hungerBefore: 6, hungerAfter: 9 });

    const b = mk([{ itemType: 'bread', count: 2 }], 8);
    itemInputs.eat.handler(b.game, 1000, { playerId: 'p:1', itemType: 'bread' });
    expect(b.p.hunger).toBe(9);
    expect((b.p.inventory[0] as any).count).toBe(1);

    const c = mk([{ itemType: 'flour', count: 1 }, { itemType: 'stone', count: 1 }], 3);
    itemInputs.eat.handler(c.game, 1000, { playerId: 'p:1' });
    expect(c.p.hunger).toBe(5);
    expect(c.p.inventory[0]).toBeNull();

    const d = mk([{ itemType: 'stone', count: 1 }], 4);
    expect(() => itemInputs.eat.handler(d.game, 1000, { playerId: 'p:1', itemType: 'stone' })).toThrow('Нечего есть');
    expect(() => itemInputs.eat.handler(d.game, 1000, { playerId: 'p:1' })).toThrow('Нечего есть');
    expect(() => itemInputs.eat.handler(d.game, 1000, { playerId: 'p:1', itemType: 'bread' })).toThrow('Нечего есть');
  });

  it('eat stick (29.12.2026): −1 голод с клампом 0, activity «Какая гадость…», событие с message; автоподбор палку не ест', () => {
    const mk = (cells: any[], hunger = 6) => {
      const p = player({ hunger });
      p.inventory = p.inventory.map((c, i) => (cells[i] ? cells[i] : c));
      const events: any[] = [];
      const game: any = {
        world: { players: new Map([[p.id, p]]), items: [] },
        worldMap: { getZoneAt: () => undefined },
        logEvent: (...args: any[]) => events.push(args),
      };
      return { p, game, events };
    };
    const a = mk([{ itemType: 'stick', count: 2 }], 5);
    const now = 1_000_000;
    itemInputs.eat.handler(a.game, now, { playerId: 'p:1', itemType: 'stick' });
    expect(a.p.hunger).toBe(4);
    expect((a.p.inventory[0] as any).count).toBe(1);
    expect(a.p.activity?.emoji).toBe('🤢');
    expect(a.p.activity?.description).toContain('Какая гадость');
    expect(a.p.activity?.until).toBe(now + 10_000);
    expect(a.events[0][2]).toBe('ate');
    expect(a.events[0][3]).toMatchObject({ itemType: 'stick', hungerBefore: 5, hungerAfter: 4 });
    expect(a.events[0][3].message).toContain('Какая гадость');

    // кламп на нуле: голод не уходит в минус
    const b = mk([{ itemType: 'stick', count: 1 }], 0);
    itemInputs.eat.handler(b.game, 1000, { playerId: 'p:1', itemType: 'stick' });
    expect(b.p.hunger).toBe(0);
    expect(b.p.inventory[0]).toBeNull();

    // автоподбор без itemType ест только нормальную еду, палка остаётся
    const c = mk([{ itemType: 'stick', count: 1 }, { itemType: 'bread', count: 1 }], 5);
    itemInputs.eat.handler(c.game, 1000, { playerId: 'p:1' });
    expect(c.p.hunger).toBe(9);
    expect(c.p.inventory[0]).not.toBeNull();
    expect(c.p.inventory[1]).toBeNull();

    // если в карманах только палка, автоподбор говорит «Нечего есть»
    const e = mk([{ itemType: 'stick', count: 1 }], 5);
    expect(() => itemInputs.eat.handler(e.game, 1000, { playerId: 'p:1' })).toThrow('Нечего есть');
  });

  it('perception exposes hunger needs label and hungerRestore in inventoryInfo', () => {
    const map = new WorldMap({
      width: 60, height: 40, tileSetUrl: '', tileSetDimX: 1, tileSetDimY: 1, tileDim: 16,
      bgTiles: [], objectTiles: [], animatedSprites: [], zones: ZONES,
    } as any);
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 2 } as any;
    inv[1] = { itemType: 'stone', count: 1 } as any;
    inv[2] = { itemType: 'stick', count: 1 } as any;
    const p = player({ inventory: inv, hunger: 4 });
    const r = buildPerception({ map, players: [p], items: [], selfId: 'p:1' });
    expect(r.self.needs?.hunger).toEqual({ value: 4, max: 9, label: 'голоден' });
    expect(r.self.inventoryInfo.find((i) => i.itemType === 'bread')?.hungerRestore).toBe(6);
    expect(r.self.inventoryInfo.find((i) => i.itemType === 'stone')?.hungerRestore).toBeUndefined();
    expect(r.self.inventoryInfo.find((i) => i.itemType === 'stick')?.hungerRestore).toBeUndefined();
    p.hunger = 8;
    expect(buildPerception({ map, players: [p], items: [], selfId: 'p:1' }).self.needs?.hunger.label).toBe('сыт');
  });

  it('agent eat action: parse, validate, plan, prompt hints; executes eat input', () => {
    const parsed = parseAgentActions(JSON.stringify([{ type: 'eat', itemType: 'bread' }]));
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([{ type: 'eat', itemType: 'bread' }]);
    expect(parseAgentActions(JSON.stringify([{ type: 'eat', itemType: '' }])).errors.length).toBeGreaterThan(0);

    const base = {
      self: {
        id: 'p:1', position: { x: 2, y: 2 }, zoneId: 'garden', inventory: { bread: 1 },
        inventoryInfo: [{ itemType: 'bread', name: 'Хлеб', description: '', hungerRestore: 6 }],
        capsules: [], equipment: [], gold: 0, knownRecipes: [],
        needs: { hunger: { value: 4, max: 9, label: 'голоден' } },
      },
      map: { width: 60, height: 40 }, landmarks: [], visionRadius: 12,
      visible: { items: [], agents: [], plots: [], nodes: [] },
      myTrades: [], tradeInvites: [], shops: [],
    } as unknown as AgentPerception;
    expect(validateAgentAction({ type: 'eat', itemType: 'bread' }, base)).toBeUndefined();
    expect(validateAgentAction({ type: 'eat', itemType: 'stone' }, base)).toContain('в карманах нет');
    const baseWithStick = {
      ...base,
      self: {
        ...base.self,
        inventoryInfo: [
          ...base.self.inventoryInfo,
          { itemType: 'stick', name: 'Палка', description: 'Крепкая палка' }, // питательность скрыта
        ],
      },
    } as unknown as AgentPerception;
    expect(validateAgentAction({ type: 'eat', itemType: 'stick' }, baseWithStick)).toBeUndefined();
    expect(parseStoredPlan(serializePlan([{ type: 'eat', itemType: 'bread' }]))).toEqual([{ type: 'eat', itemType: 'bread' }]);

    expect(needsHints({ hunger: { value: 9 } })).toEqual([]);
    expect(needsHints({ hunger: { value: 6 } })).toEqual([]);
    expect(needsHints({ hunger: { value: 5 } })[0]).toContain('5/9');
    expect(needsHints({ hunger: { value: 5 } })[0]).toContain('ниже 5');
    expect(needsHints({ hunger: { value: 4 } })[0]).toContain('−10%');
    expect(needsHints({ hunger: { value: 2 } })[0]).toContain('−30%');
    expect(needsHints({ hunger: { value: 2 } })[0]).toContain('без удочки');
    expect(needsHints({ hunger: { value: 0 } })[0]).toContain('голодный обморок');
    expect(needsHints({ hunger: { value: 0 } })[0]).toContain('Не вызывай eat с предметом, которого нет');
    expect(needsHints({ hunger: { value: 8 } })).toEqual([]);

    const prompt = buildSystemPrompt(base);
    expect(prompt).toContain('"type":"eat"');
    expect(prompt).toContain('self.needs');
    expect(prompt).toContain('hungerRestore');
    expect(prompt).not.toContain('у палки hungerRestore');
    const msgs = buildDecisionMessages(base);
    expect(msgs[1].content).toContain('needsHints');
    expect(msgs[1].content).toContain('Ты голоден');
  });

  it('agent plan executes eat via game input', () => {
    class FakeGame extends AbstractGame {
      tickDuration = 16; stepDuration = 1000; maxTicksPerStep = 600; maxInputsPerStep = 32;
      world: any;
      worldMap: any = { getZoneAt: () => undefined, isNearZoneKind: () => false, serialize: () => ({}) };
      inputs: any[] = [];
      constructor() {
        super({ _id: 'eng-0' as any, _creationTime: 0, running: true, generationNumber: 1 } as any);
        this.world = { players: new Map(), conversations: new Map(), agents: new Map(), items: [], plots: [], nodes: [], shops: [], trades: [], tradeInvites: [], notes: [], playerConversation: () => undefined };
      }
      handleInput(_now: number, name: string, args: any): Value { this.inputs.push({ name, args }); return null as any; }
      tick(_now: number) { /* noop */ }
      async saveStep(_ctx: any, _update: any) { /* noop */ }
    }
    const game = new FakeGame();
    const p = player({ position: { x: 2, y: 2 } });
    game.world.players.set(p.id, p);
    const agent = new Agent({ id: 'a:1' as any, playerId: 'p:1', plan: JSON.stringify([{ type: 'eat', itemType: 'bread' }]) } as any);
    agent.tick(game as any, 1000);
    expect(game.inputs).toEqual([{ name: 'eat', args: { playerId: 'p:1', itemType: 'bread' } }]);
  });
});

describe('campfire warmth (das-114)', () => {
  it('inCampfireWarmth: inside warmRadius, boundary and outside', () => {
    expect(inCampfireWarmth({ x: CAMPFIRE.x, y: CAMPFIRE.y })).toBe(true);
    expect(inCampfireWarmth({ x: CAMPFIRE.x + CAMPFIRE.warmRadius, y: CAMPFIRE.y })).toBe(true);
    expect(inCampfireWarmth({ x: CAMPFIRE.x + CAMPFIRE.warmRadius + 1, y: CAMPFIRE.y })).toBe(false);
    expect(inCampfireWarmth({ x: CAMPFIRE.x - CAMPFIRE.warmRadius - 1, y: CAMPFIRE.y })).toBe(false);
  });

  it('hunger drains slower in warmth: step = HUNGER_STEP_MS / warmMult (900 s), outside 720 s', () => {
    const warmStep = HUNGER_STEP_MS / CAMPFIRE.warmMult;
    expect(warmStep).toBe(900_000);
    const warm = player({ hunger: 8, hungerAcc: 0, lastNeedsAt: 0, position: { x: CAMPFIRE.x, y: CAMPFIRE.y } });
    warm.tick({} as any, warmStep - 1);
    expect(warm.hunger).toBe(8);
    warm.tick({} as any, warmStep);
    expect(warm.hunger).toBe(7);

    const cool = player({ hunger: 8, hungerAcc: 0, lastNeedsAt: 0, position: { x: 0, y: 0 } });
    cool.tick({} as any, HUNGER_STEP_MS - 1);
    expect(cool.hunger).toBe(8);
    cool.tick({} as any, HUNGER_STEP_MS);
    expect(cool.hunger).toBe(7);
  });

  it('perception self.warm reflects campfire warmth', () => {
    const map = new WorldMap({
      width: 60, height: 40, tileSetUrl: '', tileSetDimX: 1, tileSetDimY: 1, tileDim: 16,
      bgTiles: [], objectTiles: [], animatedSprites: [], zones: ZONES,
    } as any);
    const near = player({ position: { x: CAMPFIRE.x, y: CAMPFIRE.y } });
    expect(buildPerception({ map, players: [near], items: [], selfId: 'p:1' }).self.warm).toBe(true);
    const far = player({ position: { x: 0, y: 0 } });
    expect(buildPerception({ map, players: [far], items: [], selfId: 'p:1' }).self.warm).toBe(false);
  });

  it('needsHints adds the campfire line only when warm', () => {
    expect(needsHints({ hunger: { value: 8 } }, true).some((h) => h.includes('у костра'))).toBe(true);
    expect(needsHints({ hunger: { value: 8 } }, false).some((h) => h.includes('у костра'))).toBe(false);
    expect(needsHints({ hunger: { value: 8 } }).some((h) => h.includes('у костра'))).toBe(false);
  });
});

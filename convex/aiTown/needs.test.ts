import { Player, inCampfireWarmth } from './player';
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
import {
  CAMPFIRE,
  HUNGER_STEP_MS,
  STAMINA_STEP_MS,
  REST_HUNGER_MULT,
  REST_STAMINA_MULT,
} from '../constants';

function player(over: any = {}): Player {
  return new Player({
    id: 'p:1', lastInput: 0, position: { x: 2, y: 2 }, facing: { dx: 1, dy: 0 }, speed: 0, ...over,
  } as any);
}

describe('hunger model (das-118)', () => {
  it('items declare hungerRestore', () => {
    expect(getItemType('bread')?.hungerRestore).toBe(3);
    expect(getItemType('apple')?.hungerRestore).toBe(2);
    expect(getItemType('fish')?.hungerRestore).toBe(1);
    expect(getItemType('wheat_seeds')?.hungerRestore).toBe(0);
    expect(getItemType('apple_pie')?.hungerRestore).toBe(4);
    expect(getItemType('stone')?.hungerRestore).toBeUndefined();
    expect(getItemType('water')?.hungerRestore).toBeUndefined();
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

  it('hunger decreases by 1 every HUNGER_STEP_MS ms and floors at 0', () => {
    const p = new Player({
      id: 'p:1', lastInput: 0, position: { x: 2, y: 2 }, facing: { dx: 1, dy: 0 }, speed: 0,
      hunger: 8, hungerAcc: 0, lastNeedsAt: 0,
    } as any);
    // lastNeedsAt=0, now=HUNGER_STEP_MS-1 => needsDt=239999 < step, no drop
    p.tick({} as any, HUNGER_STEP_MS - 1);
    expect(p.hunger).toBe(8);
    // now=HUNGER_STEP_MS => needsDt=1 < step, no drop
    p.tick({} as any, HUNGER_STEP_MS);
    expect(p.hunger).toBe(8);
    // now=2*HUNGER_STEP_MS => needsDt=240000 >= step, drop to 7
    p.tick({} as any, 2 * HUNGER_STEP_MS);
    expect(p.hunger).toBe(7);
    // now=3*HUNGER_STEP_MS => needsDt=240000, drop to 6
    p.tick({} as any, 3 * HUNGER_STEP_MS);
    expect(p.hunger).toBe(6);
    // now=4*HUNGER_STEP_MS => needsDt=240000, drop to 5
    p.tick({} as any, 4 * HUNGER_STEP_MS);
    expect(p.hunger).toBe(5);
    // now=5*HUNGER_STEP_MS => needsDt=240000, drop to 4
    p.tick({} as any, 5 * HUNGER_STEP_MS);
    expect(p.hunger).toBe(4);
    // now=large => drops to 0
    p.tick({} as any, 10_000_000);
    expect(p.hunger).toBe(0);
    const p2 = new Player({
      id: 'p:2', lastInput: 0, position: { x: 2, y: 2 }, facing: { dx: 1, dy: 0 }, speed: 0,
      hunger: 8, hungerAcc: 5_000, lastNeedsAt: 0,
    } as any);
    p2.tick({} as any, HUNGER_STEP_MS);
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
    expect(c.p.hunger).toBe(4);
    expect(c.p.inventory[0]).toBeNull();

    const d = mk([{ itemType: 'stone', count: 1 }], 4);
    expect(() => itemInputs.eat.handler(d.game, 1000, { playerId: 'p:1', itemType: 'stone' })).toThrow('Нечего есть');
    expect(() => itemInputs.eat.handler(d.game, 1000, { playerId: 'p:1' })).toThrow('Нечего есть');
    expect(() => itemInputs.eat.handler(d.game, 1000, { playerId: 'p:1', itemType: 'bread' })).toThrow('Нечего есть');
  });

  it('perception exposes hunger needs label and hungerRestore in inventoryInfo', () => {
    const map = new WorldMap({
      width: 60, height: 40, tileSetUrl: '', tileSetDimX: 1, tileSetDimY: 1, tileDim: 16,
      bgTiles: [], objectTiles: [], animatedSprites: [], zones: ZONES,
    } as any);
    const inv = emptyInventory();
    inv[0] = { itemType: 'bread', count: 2 } as any;
    inv[1] = { itemType: 'stone', count: 1 } as any;
    const p = player({ inventory: inv, hunger: 4 });
    const r = buildPerception({ map, players: [p], items: [], selfId: 'p:1' });
    expect(r.self.needs?.hunger).toEqual({ value: 4, max: 9, label: 'голоден' });
    expect(r.self.inventoryInfo.find((i) => i.itemType === 'bread')?.hungerRestore).toBe(3);
    expect(r.self.inventoryInfo.find((i) => i.itemType === 'stone')?.hungerRestore).toBeUndefined();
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
        inventoryInfo: [{ itemType: 'bread', name: 'Хлеб', description: '', hungerRestore: 3 }],
        capsules: [], equipment: [], gold: 0, knownRecipes: [],
        needs: { hunger: { value: 4, max: 9, label: 'голоден' } },
      },
      map: { width: 60, height: 40 }, landmarks: [], visionRadius: 12,
      visible: { items: [], agents: [], plots: [], nodes: [] },
      myTrades: [], tradeInvites: [], shops: [],
    } as unknown as AgentPerception;
    expect(validateAgentAction({ type: 'eat', itemType: 'bread' }, base)).toBeUndefined();
    expect(validateAgentAction({ type: 'eat', itemType: 'stone' }, base)).toContain('в карманах нет');
    expect(parseStoredPlan(serializePlan([{ type: 'eat', itemType: 'bread' }]))).toEqual([{ type: 'eat', itemType: 'bread' }]);

    expect(needsHints({ hunger: { value: 6 } })[0]).toContain('начинаешь чувствовать голод');
    expect(needsHints({ hunger: { value: 5 } })[0]).toContain('Голод подбирается');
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

describe('inCampfireWarmth (das-114)', () => {
  it('returns true at campfire position', () => {
    expect(inCampfireWarmth({ x: CAMPFIRE.x, y: CAMPFIRE.y })).toBe(true);
  });

  it('returns true at warmRadius boundary (distance === radius)', () => {
    expect(inCampfireWarmth({ x: CAMPFIRE.x + CAMPFIRE.warmRadius, y: CAMPFIRE.y })).toBe(true);
  });

  it('returns false just outside warmRadius', () => {
    expect(inCampfireWarmth({ x: CAMPFIRE.x + CAMPFIRE.warmRadius + 1, y: CAMPFIRE.y })).toBe(false);
  });

  it('returns false on the opposite side', () => {
    expect(inCampfireWarmth({ x: CAMPFIRE.x - CAMPFIRE.warmRadius - 1, y: CAMPFIRE.y })).toBe(false);
  });
});

describe('Player.tick — warmth and stamina (das-114)', () => {
  it('hunger depletes slower in warmth: effective step = HUNGER_STEP_MS / warmMult', () => {
    const p = new Player({
      id: 'p:3',
      hunger: 8,
      hungerAcc: 0,
      position: { x: CAMPFIRE.x, y: CAMPFIRE.y },
      lastInput: 0, facing: { dx: 1, dy: 0 }, speed: 0,
      lastNeedsAt: 0,
    } as any);
    const warmTime = HUNGER_STEP_MS / CAMPFIRE.warmMult; // 240_000 / 0.8 = 300_000
    const coolTime = HUNGER_STEP_MS; // 240_000

    // Tick in warmth — hunger drops 1 after warmTime
    p.tick({} as any, warmTime);
    expect(p.hunger).toBe(7);

    // Tick in cool — hunger drops 1 after coolTime
    const p2 = new Player({
      id: 'p:4',
      hunger: 8,
      hungerAcc: 0,
      position: { x: 0, y: 0 },
      lastInput: 0, facing: { dx: 1, dy: 0 }, speed: 0,
      lastNeedsAt: 0,
    } as any);
    p2.tick({} as any, coolTime);
    expect(p2.hunger).toBe(7);
  });

  it('stamina depletes slower in warmth: effective step = STAMINA_STEP_MS / warmMult', () => {
    const p = new Player({
      id: 'p:5',
      stamina: 50,
      staminaAcc: 0,
      position: { x: CAMPFIRE.x, y: CAMPFIRE.y },
      lastInput: 0, facing: { dx: 1, dy: 0 }, speed: 0,
      lastNeedsAt: 0,
    } as any);
    const warmTime = STAMINA_STEP_MS / CAMPFIRE.warmMult; // 180_000 / 0.8 = 225_000

    p.tick({} as any, warmTime);
    expect(p.stamina).toBe(49);
  });

  it('rest + warmth: hunger step = HUNGER_STEP_MS * REST_HUNGER_MULT / warmMult', () => {
    // Expected: 240_000 * 4 / 0.8 = 1_200_000
    const p = new Player({
      id: 'p:6',
      hunger: 8,
      hungerAcc: 0,
      position: { x: CAMPFIRE.x, y: CAMPFIRE.y },
      lastInput: 0, facing: { dx: 1, dy: 0 }, speed: 0,
      lastNeedsAt: 0,
    } as any);
    p.isResting = true;
    const restWarmStep = (HUNGER_STEP_MS * REST_HUNGER_MULT) / CAMPFIRE.warmMult;

    p.tick({} as any, restWarmStep);
    expect(p.hunger).toBe(7);
  });

  it('stamina starts at 100', () => {
    const p = new Player({ id: 'p:7', lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0 });
    expect(p.stamina).toBe(100);
  });

  it('stamina depletes at STAMINA_STEP_MS outside warmth', () => {
    const p = new Player({ id: 'p:8', stamina: 100, staminaAcc: 0, lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0 });
    p.tick({} as any, STAMINA_STEP_MS);
    expect(p.stamina).toBe(99);
  });

  it('stamina does not accumulate when at 0', () => {
    const p = new Player({ id: 'p:9', stamina: 0, staminaAcc: 500_000, lastInput: 0, position: { x: 0, y: 0 }, facing: { dx: 1, dy: 0 }, speed: 0 });
    p.tick({} as any, 1_000);
    expect(p.stamina).toBe(0);
    expect(p.staminaAcc).toBe(0);
  });
});

describe('needsHints — campfire warm hint (das-114)', () => {
  it('includes campfire hint when warm is true', () => {
    const hints = needsHints({ hunger: { value: 7 } }, true);
    expect(hints.some((h) => h.includes('у костра'))).toBe(true);
  });

  it('does not include campfire hint when warm is false', () => {
    const hints = needsHints({ hunger: { value: 7 } }, false);
    expect(hints.some((h) => h.includes('у костра'))).toBe(false);
  });

  it('does not include campfire hint when warm is undefined', () => {
    const hints = needsHints({ hunger: { value: 7 } });
    expect(hints.some((h) => h.includes('у костра'))).toBe(false);
  });
});

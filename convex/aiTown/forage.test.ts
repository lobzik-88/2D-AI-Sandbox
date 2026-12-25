import {
  PLOT_POSITIONS,
  GATHER_NODES,
  nodeApproach,
  PLANT_MS,
  WATER_PLOT_MS,
  HARVEST_MS,
  GROW_MS,
  FISH_MS,
  GATHER_MS,
  COLLECT_WATER_MS,
  HARVEST_YIELD,
  NODE_RESPAWN_MS,
  ROCK_RESPAWN_MS,
  nodeRespawnMs,
  rockBonusChances,
  workDurationMs,
  fishChance,
  canGather,
  gatherYield,
  bestHandTool,
  betterToolHint,
  bestGatherTool,
  plotStage,
  nodeReady,
  PlotState,
  NodeKind,
  WorkKind,
  FISH_MESSAGES,
  pickFishMessage,
  GATHER_RECOVERY_MS,
  cropHarvestYields,
} from './forage';
import { ZONES, findZoneAt } from '../../data/zones';
import { objmap } from '../../data/gentle.js';

// ── Map helper (same pattern as zones.test.ts) ────────────────────────────────

function isBlocked(x: number, y: number): boolean {
  return objmap.some((layer) => layer[x][y] !== -1);
}

const MAP_WIDTH = objmap[0]?.length ?? 0;
const MAP_HEIGHT = objmap[0]?.[0]?.length ?? 0;

// ── Constants ─────────────────────────────────────────────────────────────────

describe('constants', () => {
  it('PLOT_POSITIONS has 4 entries', () => {
    expect(PLOT_POSITIONS).toHaveLength(4);
  });

  it('GATHER_NODES has 5 entries: 3 trees at x45 (36/38/40) + 2 rocks', () => {
    expect(GATHER_NODES).toHaveLength(5);
    const counts: Record<NodeKind, number> = { bush: 0, tree: 0, rock: 0 };
    for (const n of GATHER_NODES) counts[n.kind]++;
    expect(counts).toEqual({ bush: 0, tree: 3, rock: 2 });
    expect(GATHER_NODES.filter((n) => n.kind === 'tree').map((n) => `${n.x},${n.y}`)).toEqual(['45,36', '45,38', '45,40']);
  });

  it('duration constants have expected values', () => {
    expect(PLANT_MS).toBe(25_000);
    expect(WATER_PLOT_MS).toBe(5_000);
    expect(HARVEST_MS).toBe(10_000);
    expect(GROW_MS).toBe(300_000);
    expect(FISH_MS).toBe(25_000);
    expect(GATHER_MS).toBe(25_000);
    expect(COLLECT_WATER_MS).toBe(5_000);
    expect(NODE_RESPAWN_MS).toBe(10_000);
  });

  it('HARVEST_YIELD is 10', () => {
    expect(HARVEST_YIELD).toBe(10);
  });
});

// ── PLOT_POSITIONS inside garden zone, not blocked ────────────────────────────

describe('PLOT_POSITIONS location', () => {
  it('all plots are inside the garden zone', () => {
    for (const p of PLOT_POSITIONS) {
      const zone = findZoneAt(ZONES, p.x, p.y);
      expect(zone?.id).toBe('garden');
    }
  });

  it('all plots are on walkable tiles', () => {
    for (const p of PLOT_POSITIONS) {
      expect(isBlocked(p.x, p.y)).toBe(false);
    }
  });
});

// ── GATHER_NODES inside map bounds, not blocked ───────────────────────────────

describe('GATHER_NODES location', () => {
  it('all nodes are within map bounds', () => {
    for (const n of GATHER_NODES) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.x).toBeLessThan(MAP_WIDTH);
      expect(n.y).toBeLessThan(MAP_HEIGHT);
    }
  });

  it('every node is reachable: its tile is walkable or it has a walkable adjacent approach tile', () => {
    for (const n of GATHER_NODES) {
      if (isBlocked(n.x, n.y)) {
        const ap = nodeApproach(n.x, n.y);
        expect(isBlocked(ap.x, ap.y)).toBe(false);
        expect(Math.abs(ap.x - n.x) + Math.abs(ap.y - n.y)).toBe(1);
      }
    }
  });
});

// ── workDurationMs ────────────────────────────────────────────────────────────

describe('workDurationMs', () => {
  it.each`
    kind            | handItemType     | nodeKind   | expected
    ${'plant'}      | ${undefined}     | ${undefined} | ${25000}
    ${'plant'}      | ${'stick'}       | ${undefined} | ${23750}
    ${'plant'}      | ${'hoe_1'}       | ${undefined} | ${23750}
    ${'plant'}      | ${'hoe_2'}       | ${undefined} | ${22500}
    ${'plant'}      | ${'hammer_1'}    | ${undefined} | ${32500}
    ${'water'}      | ${undefined}     | ${undefined} | ${5000}
    ${'harvest'}    | ${'stick'}       | ${undefined} | ${10000}
    ${'collect_water'} | ${undefined} | ${undefined} | ${5000}
  `(
    '$kind with $handItemType → $expected',
    ({ kind, handItemType, expected }) => {
      expect(workDurationMs(kind as WorkKind, handItemType)).toBe(expected);
    },
  );

  it('fish with fishing_rod_1 → 22500', () => {
    expect(workDurationMs('fish', 'fishing_rod_1')).toBe(22500);
  });

  it('fish with hands → 25000', () => {
    expect(workDurationMs('fish', undefined)).toBe(25000);
  });

  it('gather bush with stick → 21250', () => {
    expect(workDurationMs('gather', 'stick', 'bush')).toBe(21250);
  });

  it('gather bush with stone_knife_1 → 21250', () => {
    expect(workDurationMs('gather', 'stone_knife_1', 'bush')).toBe(21250);
  });

  it('gather bush with hammer_1 → 27500', () => {
    expect(workDurationMs('gather', 'hammer_1', 'bush')).toBe(27500);
  });

  it('gather tree with stick → 21250', () => {
    expect(workDurationMs('gather', 'stick', 'tree')).toBe(21250);
  });

  it('gather rock with stick → 25000', () => {
    expect(workDurationMs('gather', 'stick', 'rock')).toBe(25000);
  });

  it('gather rock with hammer_1 → 25000', () => {
    expect(workDurationMs('gather', 'hammer_1', 'rock')).toBe(25000);
  });

  it('gather rock with hands → 25000', () => {
    expect(workDurationMs('gather', undefined, 'rock')).toBe(25000);
  });
});

// ── fishChance ────────────────────────────────────────────────────────────────

describe('fishChance', () => {
  it.each`
    handItemType          | expected
    ${undefined}          | ${0.25}
    ${'stick'}            | ${0.35}
    ${'sharpened_stick'}  | ${0.50}
    ${'fishing_rod_1'}    | ${0.75}
    ${'fishing_rod_2'}    | ${0.85}
    ${'hammer_1'}         | ${0.20}
    ${'hammer_2'}         | ${0.20}
    ${'sword'}            | ${0.25}
  `('$handItemType → $expected', ({ handItemType, expected }) => {
    expect(fishChance(handItemType as any)).toBe(expected);
  });
});

// ── canGather ─────────────────────────────────────────────────────────────────

describe('canGather', () => {
  it.each`
    nodeKind | handItemType   | expected
    ${'bush'} | ${undefined}  | ${true}
    ${'bush'} | ${'stick'}    | ${true}
    ${'bush'} | ${'hammer_1'} | ${true}
    ${'tree'} | ${undefined}  | ${true}
    ${'tree'} | ${'stick'}    | ${true}
    ${'rock'} | ${undefined}  | ${false}
    ${'rock'} | ${'hammer_1'} | ${true}
    ${'rock'} | ${'hammer_2'} | ${true}
    ${'rock'} | ${'stick'}    | ${true}
    ${'rock'} | ${'sword'}    | ${false}
  `(
    '$nodeKind + $handItemType → $expected',
    ({ nodeKind, handItemType, expected }) => {
      expect(canGather(nodeKind as NodeKind, handItemType as any)).toBe(expected);
    },
  );
});

// ── gatherYield ───────────────────────────────────────────────────────────────

describe('gatherYield', () => {
  it.each`
    nodeKind | handItemType   | expected
    ${'bush'} | ${undefined}  | ${2}
    ${'bush'} | ${'stick'}    | ${2}
    ${'bush'} | ${'hammer_1'} | ${2}
    ${'bush'} | ${'stone_knife_1'} | ${2}
    ${'bush'} | ${'stone_knife_2'} | ${3}
    ${'tree'} | ${undefined}  | ${2}
    ${'tree'} | ${'stick'}    | ${2}
    ${'tree'} | ${'stone_knife_2'} | ${3}
    ${'rock'} | ${undefined}  | ${0}
    ${'rock'} | ${'stick'}    | ${1}
    ${'rock'} | ${'hammer_1'} | ${2}
    ${'rock'} | ${'hammer_2'} | ${2}
  `(
    '$nodeKind + $handItemType → $expected',
    ({ nodeKind, handItemType, expected }) => {
      expect(gatherYield(nodeKind as NodeKind, handItemType as any)).toBe(expected);
    },
  );
});

// ── plotStage ─────────────────────────────────────────────────────────────────

describe('plotStage', () => {
  it('empty plot → empty', () => {
    expect(plotStage({}, 0)).toBe('empty');
  });

  it('plantedAt only, before ready → planted', () => {
    expect(plotStage({ plantedAt: 100 }, 200)).toBe('planted');
  });

  it('plantedAt + readyAt, now before ready → growing', () => {
    expect(plotStage({ plantedAt: 100, readyAt: 500 }, 200)).toBe('growing');
  });

  it('readyAt, now >= readyAt → ripe', () => {
    expect(plotStage({ plantedAt: 100, readyAt: 500 }, 500)).toBe('ripe');
  });

  it('readyAt, now >= readyAt (past) → ripe', () => {
    expect(plotStage({ plantedAt: 100, readyAt: 500 }, 1000)).toBe('ripe');
  });

  it('ripe plot, now before readyAt → growing', () => {
    // Edge case: readyAt exists but now is before it
    expect(plotStage({ readyAt: 500 }, 400)).toBe('growing');
  });
});

// ── nodeReady ─────────────────────────────────────────────────────────────────

describe('nodeReady', () => {
  it('no depletedUntil → ready', () => {
    expect(nodeReady({}, 0)).toBe(true);
  });

  it('depletedUntil in the past → ready', () => {
    expect(nodeReady({ depletedUntil: 100 }, 200)).toBe(true);
  });

  it('depletedUntil == now → ready', () => {
    expect(nodeReady({ depletedUntil: 200 }, 200)).toBe(true);
  });

  it('depletedUntil in the future → not ready', () => {
    expect(nodeReady({ depletedUntil: 200 }, 100)).toBe(false);
  });
});

// ── serializedPlot / serializedNode schemas ────────────────────────────────────

import {
  serializedPlot,
  serializedNode,
  SerializedPlot,
  SerializedNode,
} from './world';
import { ObjectType } from 'convex/values';

describe('serializedPlot schema', () => {
  it('has required fields id, x, y', () => {
    const obj: SerializedPlot = { id: 'plot:0', x: 14, y: 32 };
    expect(obj.id).toBe('plot:0');
    expect(obj.x).toBe(14);
    expect(obj.y).toBe(32);
  });

  it('allows optional plantedAt and readyAt', () => {
    const obj: SerializedPlot = {
      id: 'plot:1', x: 16, y: 32,
      plantedAt: Date.now(),
      readyAt: Date.now() + 120_000,
    };
    expect(obj.plantedAt).toBeDefined();
    expect(obj.readyAt).toBeDefined();
  });

  it('allows neither optional field', () => {
    const obj: SerializedPlot = { id: 'plot:2', x: 18, y: 32 };
    expect(obj.plantedAt).toBeUndefined();
    expect(obj.readyAt).toBeUndefined();
  });
});

describe('serializedNode schema', () => {
  it('has required fields id, kind, x, y', () => {
    const obj: SerializedNode = { id: 'node:0', kind: 'bush', x: 23, y: 30 };
    expect(obj.id).toBe('node:0');
    expect(obj.kind).toBe('bush');
    expect(obj.x).toBe(23);
    expect(obj.y).toBe(30);
  });

  it('allows optional depletedUntil', () => {
    const obj: SerializedNode = {
      id: 'node:1', kind: 'tree', x: 22, y: 36,
      depletedUntil: Date.now() + 180_000,
    };
    expect(obj.depletedUntil).toBeDefined();
  });

  it('allows no depletedUntil', () => {
    const obj: SerializedNode = { id: 'node:2', kind: 'rock', x: 24, y: 34 };
    expect(obj.depletedUntil).toBeUndefined();
  });
});

// ── World serialization round-trip (plots + nodes) ────────────────────────────

import { World, serializedWorld, SerializedWorld } from './world';

describe('World serialization (plots + nodes)', () => {
  it('round-trips plots and nodes through serialize()', () => {
    const plots: SerializedPlot[] = [
      { id: 'plot:0', x: 14, y: 32 },
      { id: 'plot:1', x: 16, y: 32, plantedAt: 100, readyAt: 500 },
    ];
    const nodes: SerializedNode[] = [
      { id: 'node:0', kind: 'bush', x: 23, y: 30 },
      { id: 'node:1', kind: 'tree', x: 22, y: 36, depletedUntil: 999 },
    ];
    const input = {
      nextId: 42,
      conversations: [],
      players: [],
      agents: [],
      plots,
      nodes,
    } as SerializedWorld;
    const world = new World(input);
    expect(world.plots).toEqual(plots);
    expect(world.nodes).toEqual(nodes);
    const serialized = world.serialize();
    expect(serialized.plots).toEqual(plots);
    expect(serialized.nodes).toEqual(nodes);
  });

  it('defaults plots and nodes to empty arrays', () => {
    const input = {
      nextId: 1,
      conversations: [],
      players: [],
      agents: [],
    } as SerializedWorld;
    const world = new World(input);
    expect(world.plots).toEqual([]);
    expect(world.nodes).toEqual([]);
  });
});

// ── pickFishMessage ────────────────────────────────────────────────────────────

describe('pickFishMessage', () => {
  it('hands + first success → Горлум', () => {
    const msg = pickFishMessage('hands', true, true);
    expect(msg).toBe('Свежая рыба у Вас в руках, вы счастливы как Горлум');
  });

  it('hands + success (not first) → ok message', () => {
    const msg = pickFishMessage('hands', true, false);
    expect(FISH_MESSAGES.hands.ok).toContain(msg);
  });

  it('hands + fail → fail message', () => {
    const msg = pickFishMessage('hands', false);
    expect(msg).toBe(FISH_MESSAGES.hands.fail);
  });

  it('pole + success → ok message', () => {
    const msg = pickFishMessage('pole', true);
    expect(FISH_MESSAGES.pole.ok).toContain(msg);
  });

  it('pole + fail → fail message', () => {
    const msg = pickFishMessage('pole', false);
    expect(msg).toBe(FISH_MESSAGES.pole.fail);
  });

  it('rod + success → ok message', () => {
    const msg = pickFishMessage('rod', true);
    expect(FISH_MESSAGES.rod.ok).toContain(msg);
  });

  it('rod + fail → fail message', () => {
    const msg = pickFishMessage('rod', false);
    expect(msg).toBe(FISH_MESSAGES.rod.fail);
  });

  it('all messages are non-empty strings in Russian', () => {
    const msgs = [
      pickFishMessage('hands', true, true),
      pickFishMessage('hands', true, false),
      pickFishMessage('hands', false),
      pickFishMessage('pole', true),
      pickFishMessage('pole', false),
      pickFishMessage('rod', true),
      pickFishMessage('rod', false),
    ];
    for (const msg of msgs) {
      expect(msg).toBeTruthy();
      expect(typeof msg).toBe('string');
      expect(msg.length).toBeGreaterThan(0);
    }
  });
});


describe('rock respawn & bonus chances', () => {
  it('камни без КД (0), ветки/кусты пока 10 с; КД персонажа 5 с', () => {
    expect(ROCK_RESPAWN_MS).toBe(10_000);
    expect(nodeRespawnMs('rock')).toBe(0);
    expect(nodeRespawnMs('bush')).toBe(10_000);
    expect(nodeRespawnMs('tree')).toBe(10_000);
    expect(GATHER_RECOVERY_MS).toBe(5_000);
  });

  it('hammer_1: gem 5%, extra stone 25%', () => {
    expect(rockBonusChances('hammer_1')).toEqual({ gem: 0.05, extraStone: 0.25 });
  });

  it('hammer_2: gem 10%, extra stone 50%', () => {
    expect(rockBonusChances('hammer_2')).toEqual({ gem: 0.1, extraStone: 0.5 });
  });

  it('stick / sharpened_stick / hands / undefined: no bonuses', () => {
    for (const t of ['stick', 'sharpened_stick', 'hoe_1', undefined]) {
      expect(rockBonusChances(t)).toEqual({ gem: 0, extraStone: 0 });
    }
  });
});


describe('bestHandTool / bestGatherTool — инструмент из любой руки', () => {
  it('камень: молоток в левой руке выбирается, даже если в правой мотыга', () => {
    expect(bestGatherTool({ rightHand: 'hoe_1', leftHand: 'hammer_1' }, 'rock')).toBe('hammer_1');
  });
  it('камень: hammer_2 приоритетнее hammer_1 и stick', () => {
    expect(bestGatherTool({ rightHand: 'stick', leftHand: 'hammer_2' }, 'rock')).toBe('hammer_2');
    expect(bestGatherTool({ rightHand: 'hammer_1', leftHand: 'hammer_2' }, 'rock')).toBe('hammer_2');
  });
  it('дерево/куст: нож/палка из левой руки предпочтительнее молотка в правой; нож 2 (3 палки) — лучше палки', () => {
    expect(bestGatherTool({ rightHand: 'hammer_1', leftHand: 'stick' }, 'tree')).toBe('stick');
    expect(bestGatherTool({ rightHand: 'hammer_1', leftHand: 'stone_knife_2' }, 'bush')).toBe('stone_knife_2');
    expect(bestGatherTool({ rightHand: 'stick', leftHand: 'stone_knife_2' }, 'tree')).toBe('stone_knife_2');
  });
  it('если подходящего инструмента нет — возвращает надетое (для ошибки) / undefined', () => {
    expect(bestGatherTool({ rightHand: 'hoe_1', leftHand: 'fishing_rod_1' }, 'rock')).toBe('hoe_1');
    expect(bestHandTool({}, ['stick'])).toBeUndefined();
  });
});


describe('betterToolHint — подсказка про лучший инструмент', () => {
  it('камень: работал палкой, в кармане молоток → про молоток; молоток 2 лучше молотка 1', () => {
    expect(betterToolHint('gather', 'stick', ['hammer_1'], 'rock')).toContain('с молотком в руках');
    expect(betterToolHint('gather', 'hammer_1', ['hammer_2'], 'rock')).toContain('инструмент получше');
    expect(betterToolHint('gather', 'hammer_2', ['hammer_1'], 'rock')).toBeUndefined();
  });
  it('дерево: работал молотком/руками, в кармане палка или нож → подсказка; нож 2 (3 палки) лучше палки и ножа 1', () => {
    expect(betterToolHint('gather', 'hammer_1', ['stick'], 'tree')).toContain('с палкой в руках');
    expect(betterToolHint('gather', undefined, ['stone_knife_1'], 'bush')).toContain('с ножом в руках');
    expect(betterToolHint('gather', 'stick', ['stone_knife_2'], 'tree')).toContain('с ножом в руках');
    expect(betterToolHint('gather', 'stone_knife_1', ['stone_knife_2'], 'tree')).toContain('инструмент получше');
    expect(betterToolHint('gather', 'stone_knife_2', ['stick'], 'tree')).toBeUndefined();
  });
  it('рыбалка: пустые руки + удочка → про удочку; палка + заострённая → про заострённую', () => {
    expect(betterToolHint('fish', undefined, ['fishing_rod_1'])).toContain('с удочкой в руках');
    expect(betterToolHint('fish', 'stick', ['sharpened_stick'])).toContain('с заострённой палкой в руках');
    expect(betterToolHint('fish', 'fishing_rod_1', ['fishing_rod_2'])).toContain('инструмент получше');
    expect(betterToolHint('fish', 'fishing_rod_2', ['fishing_rod_1'])).toBeUndefined();
  });
  it('посадка: молотком + мотыга → про мотыгу; мотыга 2 лучше мотыги 1', () => {
    expect(betterToolHint('plant', 'hammer_1', ['hoe_2'])).toContain('с мотыгой в руках');
    expect(betterToolHint('plant', 'hoe_1', ['hoe_2'])).toContain('инструмент получше');
    expect(betterToolHint('plant', 'hoe_2', ['hoe_1'])).toBeUndefined();
  });
  it('нет лучшего инструмента → undefined', () => {
    expect(betterToolHint('gather', 'hammer_2', [], 'rock')).toBeUndefined();
    expect(betterToolHint('gather', 'stick', ['hammer_1'], 'tree')).toBeUndefined();
  });
});


describe('cropHarvestYields (25.12.2026)', () => {
  it('пшеница → 10 семян; лён → 3 семечки льна + 4 волокна льна; старая грядка без crop = пшеница', () => {
    expect(cropHarvestYields(undefined)).toEqual([{ itemType: 'wheat_seeds', count: 10 }]);
    expect(cropHarvestYields('wheat')).toEqual([{ itemType: 'wheat_seeds', count: 10 }]);
    expect(cropHarvestYields('flax')).toEqual([
      { itemType: 'flax_seeds', count: 3 },
      { itemType: 'flax', count: 4 },
    ]);
  });
});

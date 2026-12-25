import { effectiveGameNow, shiftWorldTimestampsOnResume } from './resume';
import { GROW_MS, plotStage } from './forage';
import { emptyMillState, advanceMill, MILL_FLOUR_DURATION_MS } from './mill';
import { World } from './world';

describe('shiftWorldTimestampsOnResume', () => {
  it('returns null for zero/negative gap or missing world', () => {
    expect(shiftWorldTimestampsOnResume(null, 1000)).toBeNull();
    expect(shiftWorldTimestampsOnResume({ players: [] }, 0)).toBeNull();
    expect(shiftWorldTimestampsOnResume({ players: [] }, -5)).toBeNull();
  });

  it('shifts hunger, craft, work, idle and activity timestamps by the pause gap', () => {
    const world = {
      players: [
        {
          id: 'p:1',
          lastNeedsAt: 1000,
          lastInput: 500,
          hungerAcc: 123,
          activity: { description: 'ждёт', until: 2000 },
          pendingCraft: { recipeId: 'x', cellIndex: 0, startedAt: 1500 },
          pendingWork: { kind: 'fish', startedAt: 1600, until: 2600 },
          pathfinding: { destination: { x: 1, y: 1 }, started: 1700, state: { kind: 'moving', path: [[1, 1, 0, 1, 1800], [2, 2, 0, 1, 1900]] } },
        },
      ],
      agents: [{ id: 'a:1', lastConversation: 100, lastBoardReadAt: 200, inProgressOperation: { name: 'x', operationId: 'o:1', started: 300 } }],
      constructions: [{ id: 'town_hall', lastTickAt: 400, startedAt: 350 }],
      plots: [{ id: 'plot:0', plantedAt: 100, readyAt: 200 }],
      nodes: [{ id: 'node:0', depletedUntil: 300 }],
      notes: [{ id: 'note:1', createdAt: 250 }],
      trades: [{ id: 'trade:1', created: 500 }],
      tradeInvites: [{ id: 'inv:1', created: 600, acceptedAt: 700 }],
      fishingSpots: { fishing_1: { streak: 1, lastCatchAt: 800, cooldownUntil: 900 } },
    };
    const GAP = 3_600_000;
    const patch: any = shiftWorldTimestampsOnResume(world, GAP);
    expect(patch).not.toBeNull();
    const p = patch.players[0];
    expect(p.lastNeedsAt).toBe(1000 + GAP);
    expect(p.lastInput).toBe(500 + GAP);
    expect(p.hungerAcc).toBe(123);
    expect(p.activity.until).toBe(2000 + GAP);
    expect(p.pendingCraft.startedAt).toBe(1500 + GAP);
    expect(p.pendingWork.startedAt).toBe(1600 + GAP);
    expect(p.pendingWork.until).toBe(2600 + GAP);
    expect(p.pathfinding.started).toBe(1700 + GAP);
    expect(p.pathfinding.state.path[0][4]).toBe(1800 + GAP);
    expect(p.pathfinding.state.path[1][4]).toBe(1900 + GAP);
    expect(patch.agents[0].lastConversation).toBe(100 + GAP);
    expect(patch.agents[0].lastBoardReadAt).toBe(200 + GAP);
    expect(patch.agents[0].inProgressOperation.started).toBe(300 + GAP);
    expect(patch.constructions[0].lastTickAt).toBe(400 + GAP);
    expect(patch.constructions[0].startedAt).toBe(350 + GAP);
    expect(patch.plots[0].readyAt).toBe(200 + GAP);
    expect(patch.nodes[0].depletedUntil).toBe(300 + GAP);
    expect(patch.notes[0].createdAt).toBe(250 + GAP);
    expect(patch.trades[0].created).toBe(500 + GAP);
    expect(patch.tradeInvites[0].acceptedAt).toBe(700 + GAP);
    expect(patch.fishingSpots.fishing_1.lastCatchAt).toBe(800 + GAP);
    expect(patch.fishingSpots.fishing_1.cooldownUntil).toBe(900 + GAP);
    expect(patch.fishingSpots.fishing_1.streak).toBe(1);
    // оригинал не мутирован
    expect(world.players[0].lastNeedsAt).toBe(1000);
  });

  it('clears transient thought/wait activities on resume, keeps working ones', () => {
    const world = {
      players: [
        { id: 'p:1', activity: { description: 'Голоден (3/9). Нужно поесть…', emoji: '💭', until: 1000 } },
        { id: 'p:2', activity: { description: 'ждёт', emoji: '⏳', until: 2000 } },
        { id: 'p:3', activity: { description: 'читает записку', emoji: '📖', until: 3000 } },
      ],
    };
    const patch: any = shiftWorldTimestampsOnResume(world, 10_000);
    expect(patch.players[0].activity).toBeUndefined();
    expect(patch.players[1].activity).toBeUndefined();
    expect(patch.players[2].activity).toEqual({ description: 'читает записку', emoji: '📖', until: 13_000 });
  });

  it('does not add optional groups that are absent', () => {
    const patch: any = shiftWorldTimestampsOnResume({ players: [{ id: 'p:1', lastNeedsAt: 10 }] }, 100);
    expect(Object.keys(patch)).toEqual(['players']);
  });

  it('hunger on resume is preserved: shift then Player.tick sees ~0 dt', () => {
    // Иллюстрация: lastNeedsAt=1000, пауза 2 часа, now=1000+2h; после сдвига dt ≈ 0.
    const GAP = 2 * 60 * 60 * 1000;
    const world: any = { players: [{ id: 'p:1', lastNeedsAt: 1000, lastInput: 1000 }] };
    const patch: any = shiftWorldTimestampsOnResume(world, GAP);
    const now = 1000 + GAP;
    expect(now - patch.players[0].lastNeedsAt).toBe(0);
  });
});


describe('пауза и рост растений', () => {
  it('сдвиг таймстампов на паузу сохраняет стадию и остаток роста (нет тиков на паузе)', () => {
    const plantedAt = 1_000;
    const readyAt = plantedAt + GROW_MS;
    const pauseAt = plantedAt + 120_000; // 2 минуты роста к моменту паузы
    const gap = 3_600_000; // час паузы
    const before = plotStage({ plantedAt, readyAt }, pauseAt);
    const patch: any = shiftWorldTimestampsOnResume(
      { plots: [{ id: 'garden_p4_1', plantedAt, readyAt }] },
      gap,
    );
    const shifted = patch.plots[0];
    const after = plotStage({ plantedAt: shifted.plantedAt, readyAt: shifted.readyAt }, pauseAt + gap);
    expect(before).toBe('growing');
    expect(after).toBe('growing');
    expect(shifted.plantedAt).toBe(plantedAt + gap);
    expect(shifted.readyAt).toBe(readyAt + gap);
    expect(shifted.readyAt - (pauseAt + gap)).toBe(readyAt - pauseAt);
    // Без сдвига (старое поведение) та же грядка на паузе стала бы ripe — это и было бы абьюзом.
    expect(plotStage({ plantedAt, readyAt }, pauseAt + gap)).toBe('ripe');
  });

  it('яблони: nextAppleAt сдвигается на паузу — на паузе яблоки не растут', () => {
    const next = 5_000_000;
    const gap = 3_600_000;
    const patch: any = shiftWorldTimestampsOnResume(
      { appleTrees: [{ id: 'apple_tree_public', x: 20, y: 29, apples: 2, nextAppleAt: next }] },
      gap,
    );
    expect(patch.appleTrees[0].nextAppleAt).toBe(next + gap);
    // Полное дерево без таймера не получает лишних полей
    const fullPatch: any = shiftWorldTimestampsOnResume(
      { appleTrees: [{ id: 'apple_tree_public', x: 20, y: 29, apples: 3 }] },
      gap,
    );
    expect(fullPatch.appleTrees[0].nextAppleAt).toBeUndefined();
  });

  it('effectiveGameNow: running → системное время; paused/inactive → pausedAt (заморозка UI)', () => {
    expect(effectiveGameNow('running', 1000, 5000)).toBe(5000);
    expect(effectiveGameNow('stoppedByDeveloper', 1000, 5000)).toBe(1000);
    expect(effectiveGameNow('inactive', 1000, 5000)).toBe(1000);
    expect(effectiveGameNow('stoppedByDeveloper', undefined, 5000)).toBe(5000);
  });
});

describe('mill resume pause', () => {
  it('fresh world has empty mill', () => {
    const state = emptyMillState();
    expect(state.cells).toEqual({});
    expect(state.totalFlourMilled).toBe(0);
  });

  it('mill cell with seeds + startedAt shifts by gap and produces no flour across a long pause', () => {
    // Ячейка с 4 семенами (2 муки), startedAt=0, progressMs=0.
    // Пауза 1 час. Сдвиг: startedAt=3600000, progressMs=0.
    // Теперь = pausedAt + gap = 0 + 3600000 = 3600000.
    // advanceMill: elapsed = 3600000 - 3600000 = 0, progressMs=0 — не тикает.
    const GAP = 3_600_000; // 1 час
    const pausedAt = 0;

    const world: any = {
      players: [{ id: 'p:1' }],
      mill: {
        cells: {
          'p:1': { seeds: 4, flour: 0, progressMs: 0, startedAt: 0 },
        },
        totalFlourMilled: 0,
      },
    };

    const patch: any = shiftWorldTimestampsOnResume(world, GAP);
    expect(patch).not.toBeNull();
    expect(patch.mill.cells['p:1'].startedAt).toBe(0 + GAP);
    expect(patch.mill.cells['p:1'].progressMs).toBe(0);
    expect(patch.mill.totalFlourMilled).toBe(0);
    expect(patch.mill.restoredAt).toBeUndefined();

    // Проверка: advanceMill на resume не производит муку.
    const now = pausedAt + GAP;
    const result = advanceMill(patch.mill, now);
    expect(result.cells['p:1'].flour).toBe(0);
    expect(result.totalFlourMilled).toBe(0);
    expect(result.cells['p:1'].seeds).toBe(4);
  });

  it('does not shift flour/seeds/restoredAt in mill patch', () => {
    const world: any = {
      players: [{ id: 'p:1' }],
      mill: {
        cells: {
          'p:1': { seeds: 10, flour: 3, progressMs: 2000, startedAt: 5000 },
        },
        totalFlourMilled: 42,
        restoredAt: 1000,
      },
    };
    const GAP = 7200000; // 2 часа
    const patch: any = shiftWorldTimestampsOnResume(world, GAP);

    expect(patch.mill.cells['p:1'].seeds).toBe(10);
    expect(patch.mill.cells['p:1'].flour).toBe(3);
    expect(patch.mill.cells['p:1'].progressMs).toBe(2000);
    expect(patch.mill.cells['p:1'].startedAt).toBe(5000 + GAP);
    expect(patch.mill.totalFlourMilled).toBe(42);
    expect(patch.mill.restoredAt).toBe(1000);
  });

  it('mill absent in world → patch has no mill key', () => {
    const world: any = { players: [{ id: 'p:1' }] };
    const patch: any = shiftWorldTimestampsOnResume(world, 100);
    expect(patch.mill).toBeUndefined();
  });

  it('mill with empty cells → patch has no mill key', () => {
    const world: any = { players: [{ id: 'p:1' }], mill: { cells: {}, totalFlourMilled: 5 } };
    const patch: any = shiftWorldTimestampsOnResume(world, 100);
    expect(patch.mill).toBeUndefined();
  });

  it('serialize roundtrip preserves mill state', () => {
    const initial = {
      nextId: 42,
      conversations: [],
      players: [{ id: 'p:1', name: 'Ivan', x: 10, y: 20, sprite: 'man', direction: 0, needs: { food: 5, water: 3 } }],
      agents: [],
      items: [],
      objects: [],
      shops: [],
      plots: [],
      nodes: [],
      trades: [],
      tradeInvites: [],
      notes: [],
      constructions: [],
      council: {},
      voting: {},
      news: [],
      lands: [],
      unlockedMechanics: [],
      mechanicCycle: {},
      mill: {
        cells: {
          'p:1': { seeds: 4, flour: 1, progressMs: 3000, startedAt: 100000 },
        },
        totalFlourMilled: 7,
        restoredAt: 50000,
      },
    };
    const world = new World(initial as any);
    expect(world.mill.cells['p:1'].seeds).toBe(4);
    expect(world.mill.cells['p:1'].flour).toBe(1);
    expect(world.mill.cells['p:1'].progressMs).toBe(3000);
    expect(world.mill.cells['p:1'].startedAt).toBe(100000);
    expect(world.mill.totalFlourMilled).toBe(7);
    expect(world.mill.restoredAt).toBe(50000);

    const serialized = world.serialize();
    expect(serialized.mill).toEqual({
      cells: { 'p:1': { seeds: 4, flour: 1, progressMs: 3000, startedAt: 100000 } },
      totalFlourMilled: 7,
      restoredAt: 50000,
    });

    // Re-construct from serialized → should roundtrip faithfully
    const restored = new World(serialized as any);
    expect(restored.mill.totalFlourMilled).toBe(7);
    expect(restored.mill.cells['p:1'].seeds).toBe(4);
    expect(restored.mill.cells['p:1'].flour).toBe(1);
    expect(restored.mill.cells['p:1'].progressMs).toBe(3000);
    expect(restored.mill.cells['p:1'].startedAt).toBe(100000);
    expect(restored.mill.restoredAt).toBe(50000);
  });

  it('old world without mill field → lazy-init empty mill', () => {
    const oldWorld: any = {
      nextId: 1,
      conversations: [],
      players: [],
      agents: [],
      items: [],
      objects: [],
      shops: [],
      plots: [],
      nodes: [],
      trades: [],
      tradeInvites: [],
      notes: [],
      constructions: [],
      council: {},
      voting: {},
      news: [],
      lands: [],
      unlockedMechanics: [],
      mechanicCycle: {},
      // mill field absent — old world
    };
    const world = new World(oldWorld);
    expect(world.mill).toEqual(emptyMillState());
    expect(world.mill.cells).toEqual({});
    expect(world.mill.totalFlourMilled).toBe(0);
  });
});

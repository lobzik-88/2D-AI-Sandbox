import { buildPerception } from './perception';
import { WorldMap } from './worldMap';
import { Player } from './player';
import { emptyInventory } from './inventory';
import { ZONES } from '../../data/zones';

function makeMap() {
  return new WorldMap({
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
  } as any);
}

function makePlayer(
  id: string,
  x: number,
  y: number,
  inv: Record<string, number> = {},
  equipment: Record<string, string> = {},
  gold = 0,
): Player {
  const inventory = emptyInventory();
  let idx = 0;
  for (const [itemType, count] of Object.entries(inv)) {
    inventory[idx++] = { itemType, count } as any;
  }
  return new Player({
    id,
    position: { x, y },
    facing: { dx: 1, dy: 0 },
    speed: 0,
    lastInput: 0,
    inventory,
    equipment: equipment as any,
    gold,
  } as any);
}

describe('perception affordance flags, lastError, boards, invite, approach', () => {
  const map = makeMap();
  const now = 100_000;

  it('plots: canPlant / canWater / canHarvest flags follow inventory and stage', () => {
    const empty = makePlayer('p:1', 15, 30, { wheat_seeds: 1 });
    const r1 = buildPerception({
      map,
      players: [empty],
      items: [],
      selfId: 'p:1',
      now,
      plots: [{ id: 'plot:0', x: 14, y: 32 }],
    });
    expect(r1.visible.plots[0].canPlant).toBe(true);
    expect(r1.visible.plots[0].canWater).toBe(false);
    expect(r1.visible.plots[0].canHarvest).toBe(false);

    const noSeeds = makePlayer('p:2', 15, 30, {});
    const r2 = buildPerception({
      map,
      players: [noSeeds],
      items: [],
      selfId: 'p:2',
      now,
      plots: [{ id: 'plot:0', x: 14, y: 32 }],
    });
    expect(r2.visible.plots[0].canPlant).toBe(false);

    const planted = makePlayer('p:3', 15, 30, { water: 1 });
    const r3 = buildPerception({
      map,
      players: [planted],
      items: [],
      selfId: 'p:3',
      now,
      plots: [{ id: 'plot:0', x: 14, y: 32, plantedAt: now - 1000 }],
    });
    expect(r3.visible.plots[0].canWater).toBe(true);

    const noWater = makePlayer('p:4', 15, 30, {});
    const r4 = buildPerception({
      map,
      players: [noWater],
      items: [],
      selfId: 'p:4',
      now,
      plots: [{ id: 'plot:0', x: 14, y: 32, plantedAt: now - 1000 }],
    });
    expect(r4.visible.plots[0].canWater).toBe(false);

    const ripePlayer = makePlayer('p:5', 15, 30, {});
    const r5 = buildPerception({
      map,
      players: [ripePlayer],
      items: [],
      selfId: 'p:5',
      now,
      plots: [{ id: 'plot:0', x: 14, y: 32, plantedAt: now - 400_000, readyAt: now - 1000 }],
    });
    expect(r5.visible.plots[0].canHarvest).toBe(true);
  });

  it('nodes: rock needs stick/hammer, tree is gather-able bare-handed', () => {
    const player = makePlayer('p:1', 15, 30, {}, { rightHand: 'hammer_1' });
    const r = buildPerception({
      map,
      players: [player],
      items: [],
      selfId: 'p:1',
      now,
      nodes: [
        { id: 'node:0', kind: 'rock', x: 16, y: 30 },
        { id: 'node:1', kind: 'tree', x: 14, y: 30 },
      ],
    });
    const rock = r.visible.nodes.find((n) => n.id === 'node:0')!;
    expect(rock.canGather).toBe(true);
    expect(rock.neededTool).toBe('палка или молоток');
    const tree = r.visible.nodes.find((n) => n.id === 'node:1')!;
    expect(tree.canGather).toBe(true);
    expect(tree.neededTool).toBeUndefined();

    const bare = makePlayer('p:2', 15, 30, {}, {});
    const r2 = buildPerception({
      map,
      players: [bare],
      items: [],
      selfId: 'p:2',
      now,
      nodes: [
        { id: 'node:0', kind: 'rock', x: 16, y: 30 },
        { id: 'node:1', kind: 'tree', x: 14, y: 30 },
      ],
    });
    expect(r2.visible.nodes.find((n) => n.id === 'node:0')!.canGather).toBe(false);
    expect(r2.visible.nodes.find((n) => n.id === 'node:1')!.canGather).toBe(true);
  });

  it('nodes: узел, который уже добывает другой, помечен busy и canGather=false', () => {
    const me = makePlayer('p:1', 15, 30, {}, { rightHand: 'hammer_1' });
    const other = makePlayer('p:2', 16, 30, {}, { rightHand: 'hammer_1' });
    other.pendingWork = { kind: 'gather', targetId: 'node:0', startedAt: now, until: now + 25_000 };
    const r = buildPerception({
      map,
      players: [me, other],
      items: [],
      selfId: 'p:1',
      now,
      nodes: [
        { id: 'node:0', kind: 'rock', x: 16, y: 30 },
        { id: 'node:1', kind: 'rock', x: 17, y: 30 },
      ],
    });
    const busy = r.visible.nodes.find((n) => n.id === 'node:0')!;
    expect(busy.busy).toBe(true);
    expect(busy.canGather).toBe(false);
    const free = r.visible.nodes.find((n) => n.id === 'node:1')!;
    expect(free.busy).toBeUndefined();
    expect(free.canGather).toBe(true);
  });

  it('shops: inZone and canAfford flags', () => {
    const inShop = makePlayer('p:1', 10, 8, {}, {}, 100);
    const r = buildPerception({
      map,
      players: [inShop],
      items: [],
      selfId: 'p:1',
      now,
      shops: [
        {
          id: 'shop:0',
          name: 'Лавка',
          zoneId: 'shop',
          position: { x: 10, y: 8 },
          stock: [{ itemType: 'stick', count: 5 }],
        },
      ],
    });
    expect(r.shops[0].inZone).toBe(true);
    expect(r.shops[0].items[0].canAfford).toBe(true);

    const poor = makePlayer('p:2', 10, 8, {}, {}, 0);
    const r2 = buildPerception({
      map,
      players: [poor],
      items: [],
      selfId: 'p:2',
      now,
      shops: [
        {
          id: 'shop:0',
          name: 'Лавка',
          zoneId: 'shop',
          position: { x: 10, y: 8 },
          stock: [{ itemType: 'stick', count: 5 }],
        },
      ],
    });
    expect(r2.shops[0].items[0].canAfford).toBe(false);

    const garden = makePlayer('p:3', 15, 30, {}, {}, 100);
    const r3 = buildPerception({
      map,
      players: [garden],
      items: [],
      selfId: 'p:3',
      now,
      shops: [
        {
          id: 'shop:0',
          name: 'Лавка',
          zoneId: 'shop',
          position: { x: 10, y: 8 },
          stock: [{ itemType: 'stick', count: 5 }],
        },
      ],
    });
    expect(r3.shops[0].inZone).toBe(false);
  });

  it('lastError formatted once, escalation at attempts >= 3, raw passthrough', () => {
    const p = makePlayer('p:1', 15, 30);
    const base = { map, players: [p], items: [], selfId: 'p:1', now };
    const r1 = buildPerception({
      ...base,
      lastActionError: JSON.stringify({ action: 'water_plot', message: 'water_plot: Нет воды', attempts: 0 }),
    });
    expect(r1.self.lastError).toBe('water_plot: Нет воды');
    const r2 = buildPerception({
      ...base,
      lastActionError: JSON.stringify({ action: 'water_plot', message: 'water_plot: Нет воды', attempts: 3 }),
    });
    expect(r2.self.lastError).toContain('water_plot: Нет воды (не получается 3 раз');
    const r3 = buildPerception({ ...base, lastActionError: 'raw error' });
    expect(r3.self.lastError).toBe('raw error');
    const r4 = buildPerception(base);
    expect(r4.self.lastError).toBeUndefined();
  });

  it('boards within awareness radius carry notes; at the board author/text, outside reach no author; invite/approach pass through', () => {
    const p = makePlayer('p:1', 12, 13);
    const r = buildPerception({
      map,
      players: [p],
      items: [],
      selfId: 'p:1',
      now: 100_000,
      lastBoardReadAt: 50_000,
      notes: [
        { id: 'n:old', authorId: 'p:2', authorName: 'Боб', text: 'Old', createdAt: 10_000 },
        { id: 'n:new', authorId: 'p:3', authorName: 'Стелла', text: 'New', createdAt: 70_000 },
      ],
      conversationInvite: { playerId: 'p:2', name: 'Боб' },
      approach: { label: 'грядка', action: 'water_plot', x: 14, y: 32 },
    });
    expect(r.boards).toHaveLength(1);
    expect(r.boards![0].inReach).toBe(true);
    expect(r.boards![0].notes.find((n) => n.id === 'n:old')!.isNew).toBe(false);
    expect(r.boards![0].notes.find((n) => n.id === 'n:new')!.isNew).toBe(true);
    expect(r.boards![0].notes.find((n) => n.id === 'n:new')!.authorId).toBe('p:3');
    expect(r.conversationInvite).toEqual({ playerId: 'p:2', name: 'Боб' });
    expect(r.self.approach).toEqual({ label: 'грядка', action: 'water_plot', x: 14, y: 32 });

    // Вдали текст записки скрыт, но метаданные и newCount видны — подход к доске настоящий.
    const far = makePlayer('p:9', 2, 10); // в радиусе 12 от board:0, но не у доски
    const rf = buildPerception({
      map,
      players: [far],
      items: [],
      selfId: 'p:9',
      now: 100_000,
      lastBoardReadAt: 50_000,
      notes: [
        { id: 'n:old', authorId: 'p:2', authorName: 'Боб', text: 'Old', createdAt: 10_000 },
        { id: 'n:new', authorId: 'p:3', authorName: 'Стелла', text: 'New', createdAt: 70_000 },
      ],
    });
    expect(rf.boards![0].inReach).toBe(false);
    expect(rf.boards![0].newCount).toBe(1);
    expect(rf.boards![0].notes.find((n) => n.id === 'n:new')!.text).toBeUndefined();
    expect(rf.boards![0].notes.find((n) => n.id === 'n:new')!.authorName).toBeUndefined();
    const tooFar = makePlayer('p:8', 2, 2);
    const rtf = buildPerception({
      map, players: [tooFar], items: [], selfId: 'p:8', now: 100_000, lastBoardReadAt: 50_000,
      notes: [{ id: 'n:new', authorId: 'p:3', authorName: 'Стелла', text: 'New', createdAt: 70_000 }],
    });
    expect(rtf.boards).toEqual([]);
    expect(r.boards![0].notes.find((n) => n.id === 'n:new')!.text).toBe('New');
    expect(r.boards![0].newCount).toBe(1);
  });
});

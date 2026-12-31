import { chooseTargetShop, approachForAction } from './agentApproach';
import { Player } from './player';
import { FISHING_APPROACH } from '../../data/zones';

function playerAt(x: number, y: number): Player {
  return new Player({
    id: 'p:1',
    position: { x, y },
    facing: { dx: 1, dy: 0 },
    speed: 0,
    lastInput: 0,
  } as any);
}

describe('agentApproach', () => {
  it('chooseTargetShop picks a shop that can serve all lines and prefers current zone', () => {
    expect(chooseTargetShop([{ itemType: 'stick', qty: 2 }])?.id).toBe('shop:0');
    expect(chooseTargetShop([{ itemType: 'bread', qty: 1 }])?.id).toBe('shop:1');
    expect(chooseTargetShop([{ itemType: 'stick', qty: 1 }, { itemType: 'bread', qty: 1 }])).toBeUndefined();
    expect(chooseTargetShop([{ itemType: 'stick', qty: 1 }], {
      stocks: { 'shop:0': { stick: 1 } },
    })?.id).toBe('shop:0');
    expect(chooseTargetShop([{ itemType: 'stick', qty: 2 }], {
      stocks: { 'shop:0': { stick: 1 } },
    })).toBeUndefined();
  });

  it('public apple tree approach stays within pick_apple range (grid-point distance)', () => {
    const game = {
      worldMap: { getZoneAt: () => undefined },
      world: { players: new Map(), appleTrees: [{ id: 'apple_tree_public', x: 20, y: 29, apples: 3 }] },
    } as any;
    const p = playerAt(10, 29);
    expect(
      approachForAction(game, p, { type: 'pick_apple', treeId: 'apple_tree_public' }),
    ).toEqual({ x: 20, y: 30 });
  });

  it('shop approach is target approach when outside its zone, undefined inside', () => {
    const game = {
      worldMap: { getZoneAt: () => ({ id: 'garden', kind: 'garden' }) },
      world: { shops: [] },
    };
    const p = playerAt(2, 2);
    expect(approachForAction(game as any, p, { type: 'shop', lines: [{ itemType: 'stick', qty: 1 }] }))
      .toEqual({ x: 10, y: 10 });
    game.worldMap.getZoneAt = () => ({ id: 'shop', kind: 'shop' });
    expect(approachForAction(game as any, p, { type: 'shop', lines: [{ itemType: 'stick', qty: 1 }] }))
      .toBeUndefined();
  });

  it('plots and nodes approach tile/approach when far, undefined when in reach', () => {
    const game = {
      worldMap: { getZoneAt: () => undefined },
      world: {
        plots: [{ id: 'plot:0', x: 14, y: 32 }],
        nodes: [{ id: 'node:0', kind: 'tree', x: 45, y: 36 }],
      },
    };
    const far = playerAt(2, 2);
    expect(approachForAction(game as any, far, { type: 'plant_seed', plotId: 'plot:0' }))
      .toEqual({ x: 14, y: 32 });
    expect(approachForAction(game as any, far, { type: 'gather_node', nodeId: 'node:0' }))
      .toEqual({ x: 46, y: 36 });
    const near = playerAt(14, 32);
    expect(approachForAction(game as any, near, { type: 'plant_seed', plotId: 'plot:0' }))
      .toBeUndefined();
    const nearNode = playerAt(46, 36);
    expect(approachForAction(game as any, nearNode, { type: 'gather_node', nodeId: 'node:0' }))
      .toBeUndefined();
  });

  it('gather_node rock: выбирает ближайший свободный тайл вместо занятого камня', () => {
    const miner = new Player({
      id: 'p:2',
      position: { x: 1, y: 39 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      lastInput: 0,
    } as any);
    const game = {
      worldMap: { getZoneAt: () => undefined, objectTiles: [] },
      world: {
        nodes: [
          { id: 'node:3', kind: 'rock', x: 1, y: 39 },
          { id: 'node:4', kind: 'rock', x: 2, y: 39 },
        ],
        players: new Map([['p:2', miner]]),
      },
    };
    const far = playerAt(0, 35);
    // 29.12.2026: кандидаты включают диагонали (они в радиусе 1.5); ближайший свободный — диагональный.
    expect(approachForAction(game as any, far, { type: 'gather_node', nodeId: 'node:3' }))
      .toEqual({ x: 0, y: 38 });
    expect(approachForAction(game as any, far, { type: 'gather_node', nodeId: 'node:4' }))
      .toEqual({ x: 1, y: 38 });
  });

  it('gather_node tree: штатный подход занят человеком → свободный диагональный тайл (46,37), с него уже в радиусе', () => {
    const blocker = new Player({
      id: 'p:2',
      position: { x: 46, y: 36 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      lastInput: 0,
    } as any);
    const blockedLayer: any = [];
    blockedLayer[45] = [];
    blockedLayer[45][36] = 1; // тайл дерева непроходим
    const game = {
      worldMap: { getZoneAt: () => undefined, objectTiles: [blockedLayer] },
      world: {
        nodes: [{ id: 'node:0', kind: 'tree', x: 45, y: 36 }],
        players: new Map([['p:2', blocker]]),
      },
    };
    const far = new Player({
      id: 'p:1',
      position: { x: 48, y: 38 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      lastInput: 0,
    } as any);
    expect(approachForAction(game as any, far, { type: 'gather_node', nodeId: 'node:0' }))
      .toEqual({ x: 46, y: 37 });
    // Стоя на диагонали (√2 ≈ 1.414 ≤ 1.5), NPC уже может добывать — подход не нужен.
    const diag = new Player({
      id: 'p:1',
      position: { x: 46, y: 37 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      lastInput: 0,
    } as any);
    expect(approachForAction(game as any, diag, { type: 'gather_node', nodeId: 'node:0' }))
      .toBeUndefined();
  });

  it('fish approaches nearest fishing approach only when not near a fishing spot', () => {
    const game = {
      worldMap: {
        getZoneAt: () => undefined,
        isNearZoneKind: () => false,
      },
      world: {},
    };
    const p = playerAt(2, 2);
    const ap = approachForAction(game as any, p, { type: 'fish' });
    const expected = Object.values(FISHING_APPROACH)[0];
    expect(ap).toBeDefined();
    expect(Object.values(FISHING_APPROACH)).toContainEqual(ap);
    game.worldMap.isNearZoneKind = () => true;
    expect(approachForAction(game as any, p, { type: 'fish' })).toBeUndefined();
    expect(expected).toBeDefined();
  });
});

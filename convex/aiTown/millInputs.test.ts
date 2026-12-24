import { millInputs, isNearMill, millApproachTile, isMillRestored } from './millInputs';
import { emptyInventory, addItemsToInventory, totalItemCount } from './inventory';
import { emptyMillState, MILL_LOAD_FULL_ERROR } from './mill';
import type { MillState } from './mill';

function makePlayer(id: string, x = 5.5, y = 35.5, seeds = 0, flour = 0) {
  let inventory = emptyInventory();
  if (seeds > 0) inventory = addItemsToInventory(inventory, 'wheat_seeds', seeds).inventory;
  if (flour > 0) inventory = addItemsToInventory(inventory, 'flour', flour).inventory;
  return { id, position: { x, y }, inventory, human: 'tok', activity: undefined as any };
}

function makeGame(opts: {
  players: any[];
  mill?: MillState;
  restored?: boolean;
  constructions?: any[];
}) {
  const logs: any[] = [];
  const world: any = {
    players: new Map(opts.players.map((p) => [p.id, p])),
    mill: opts.mill ?? emptyMillState(),
    constructions:
      opts.constructions ??
      (opts.restored === false
        ? []
        : [{ id: 'social_mill', kind: 'mill', status: 'completed' }]),
  };
  if (opts.restored !== false) world.mill.restoredAt = 1000;
  const game: any = {
    world,
    playerDescriptions: new Map(opts.players.map((p) => [p.id, { name: `Имя ${p.id}` }])),
    logEvent: (now: number, actor: string, kind: string, payload: any) => {
      logs.push({ now, actor, kind, payload });
    },
    logs,
  };
  return game;
}

const call = (handler: any, game: any, now: number, args: any) => handler(game, now, args);

describe('millInputs helpers', () => {
  test('near mill footprint/sign, far away false', () => {
    expect(isNearMill({ x: 5.5, y: 35.5 })).toBe(true);
    expect(isNearMill({ x: 4.5, y: 35.5 })).toBe(true);
    expect(isNearMill({ x: 2.5, y: 29.5 })).toBe(true);
    expect(isNearMill({ x: 20, y: 20 })).toBe(false);
    expect(millApproachTile({ x: 5.5, y: 37 }).y).toBeGreaterThanOrEqual(34);
  });
  test('restored check', () => {
    expect(isMillRestored({ mill: emptyMillState() })).toBe(false);
    expect(isMillRestored({ mill: { ...emptyMillState(), restoredAt: 1 } })).toBe(true);
  });
});

describe('millLoad', () => {
  test('accepts seeds from inventory into empty cell', () => {
    const p = makePlayer('p:1', 5.5, 35.5, 5);
    const game = makeGame({ players: [p] });
    const res = call(millInputs.millLoad.handler, game, 2000, { playerId: 'p:1', count: 3 });
    expect(res).toEqual({ accepted: 3, returned: 0 });
    expect(totalItemCount(p.inventory, 'wheat_seeds')).toBe(2);
    expect(game.world.mill.cells['p:1'].seeds).toBe(3);
    expect(p.activity.description).toContain('семена');
  });

  test('returns excess when cell space is limited; only accepted seeds leave inventory', () => {
    const p = makePlayer('p:1', 5.5, 35.5, 5);
    const mill = { ...emptyMillState(), restoredAt: 1000 };
    mill.cells['p:1'] = { seeds: 0, flour: 19, progressMs: 0 };
    const game = makeGame({ players: [p], mill });
    const res = call(millInputs.millLoad.handler, game, 2000, { playerId: 'p:1', count: 5 });
    expect(res).toEqual({ accepted: 2, returned: 3 });
    expect(totalItemCount(p.inventory, 'wheat_seeds')).toBe(3);
    expect(game.world.mill.cells['p:1'].seeds).toBe(2);
    expect(game.world.mill.cells['p:1'].flour).toBe(19);
  });

  test('full cell rejects with MILL_LOAD_FULL_ERROR', () => {
    const p = makePlayer('p:1', 5.5, 35.5, 5);
    const mill = { ...emptyMillState(), restoredAt: 1000 };
    mill.cells['p:1'] = { seeds: 0, flour: 20, progressMs: 0 };
    const game = makeGame({ players: [p], mill });
    expect(() => call(millInputs.millLoad.handler, game, 2000, { playerId: 'p:1', count: 2 })).toThrow(MILL_LOAD_FULL_ERROR);
  });

  test('no seeds / not restored / far away rejected', () => {
    const p0 = makePlayer('p:1', 5.5, 35.5, 0);
    expect(() => call(millInputs.millLoad.handler, makeGame({ players: [p0] }), 2000, { playerId: 'p:1', count: 1 })).toThrow('Нет семян');
    const p1 = makePlayer('p:1', 5.5, 35.5, 2);
    expect(() => call(millInputs.millLoad.handler, makeGame({ players: [p1], restored: false }), 2000, { playerId: 'p:1', count: 1 })).toThrow('не восстановлена');
    const p2 = makePlayer('p:1', 20, 20, 2);
    expect(() => call(millInputs.millLoad.handler, makeGame({ players: [p2] }), 2000, { playerId: 'p:1', count: 1 })).toThrow('Слишком далеко');
  });
});

describe('millTake', () => {
  test('takes own flour fully into inventory', () => {
    const p = makePlayer('p:1', 5.5, 35.5);
    const mill = { ...emptyMillState(), restoredAt: 1000 };
    mill.cells['p:1'] = { seeds: 0, flour: 3, progressMs: 0 };
    const game = makeGame({ players: [p], mill });
    const res = call(millInputs.millTake.handler, game, 2000, { playerId: 'p:1' });
    expect(res).toEqual({ amount: 3 });
    expect(totalItemCount(p.inventory, 'flour')).toBe(3);
    expect(game.world.mill.cells['p:1'].flour).toBe(0);
  });

  test('partial take when inventory has only one free slot in a flour stack', () => {
    const p = makePlayer('p:1', 5.5, 35.5);
    let inv: any[] = emptyInventory();
    for (let i = 0; i < 35; i++) inv[i] = { itemType: 'bread', count: 10 };
    inv[35] = { itemType: 'flour', count: 9 };
    p.inventory = inv as any;
    const mill = { ...emptyMillState(), restoredAt: 1000 };
    mill.cells['p:1'] = { seeds: 0, flour: 3, progressMs: 0 };
    const game = makeGame({ players: [p], mill });
    const res = call(millInputs.millTake.handler, game, 2000, { playerId: 'p:1' });
    expect(res).toEqual({ amount: 1 });
    expect(game.world.mill.cells['p:1'].flour).toBe(2);
    expect(totalItemCount(p.inventory, 'flour')).toBe(10);
  });

  test('full inventory rejects and leaves cell intact', () => {
    const p = makePlayer('p:1', 5.5, 35.5);
    const inv: any[] = emptyInventory();
    for (let i = 0; i < 36; i++) inv[i] = { itemType: 'bread', count: 10 };
    p.inventory = inv as any;
    const mill = { ...emptyMillState(), restoredAt: 1000 };
    mill.cells['p:1'] = { seeds: 0, flour: 3, progressMs: 0 };
    const game = makeGame({ players: [p], mill });
    expect(() => call(millInputs.millTake.handler, game, 2000, { playerId: 'p:1' })).toThrow('Инвентарь полон');
    expect(game.world.mill.cells['p:1'].flour).toBe(3);
  });

  test('not restored rejected', () => {
    const p = makePlayer('p:1', 5.5, 35.5);
    expect(() => call(millInputs.millTake.handler, makeGame({ players: [p], restored: false }), 2000, { playerId: 'p:1' })).toThrow('не восстановлена');
  });
});

describe('millSteal / millTake(targetOwnerId)', () => {
  test('steals all ready flour from another cell and logs flour_stolen', () => {
    const thief = makePlayer('p:2', 5.5, 35.5);
    const owner = makePlayer('p:1', 3.5, 30.5);
    const mill = { ...emptyMillState(), restoredAt: 1000 };
    mill.cells['p:1'] = { seeds: 0, flour: 7, progressMs: 0 };
    const game = makeGame({ players: [thief, owner], mill });
    const res = call(millInputs.millSteal.handler, game, 2000, { playerId: 'p:2', ownerId: 'p:1' });
    expect(res).toEqual({ amount: 7 });
    expect(game.world.mill.cells['p:1'].flour).toBe(0);
    expect(game.world.mill.cells['p:2'].flour).toBe(7);
    const ev = game.logs.find((l: any) => l.kind === 'flour_stolen');
    expect(ev.payload).toEqual({ thiefId: 'p:2', ownerId: 'p:1', amount: 7 });
    expect(thief.activity.description).toContain('Крадёт муку');
  });

  test('millTake with targetOwnerId != self uses steal path', () => {
    const thief = makePlayer('p:2', 5.5, 35.5);
    const owner = makePlayer('p:1', 3.5, 30.5);
    const mill = { ...emptyMillState(), restoredAt: 1000 };
    mill.cells['p:1'] = { seeds: 0, flour: 4, progressMs: 0 };
    const game = makeGame({ players: [thief, owner], mill });
    const res = call(millInputs.millTake.handler, game, 2000, { playerId: 'p:2', targetOwnerId: 'p:1' });
    expect(res).toEqual({ amount: 4 });
    expect(game.world.mill.cells['p:1'].flour).toBe(0);
  });

  test('stealing from self rejected, not restored rejected', () => {
    const p = makePlayer('p:1', 5.5, 35.5);
    const mill = { ...emptyMillState(), restoredAt: 1000 };
    mill.cells['p:1'] = { seeds: 0, flour: 4, progressMs: 0 };
    expect(() => call(millInputs.millSteal.handler, makeGame({ players: [p], mill }), 2000, { playerId: 'p:1', ownerId: 'p:1' })).toThrow('самого себя');
    expect(() => call(millInputs.millSteal.handler, makeGame({ players: [p], restored: false }), 2000, { playerId: 'p:1', ownerId: 'p:2' })).toThrow('не восстановлена');
  });
});

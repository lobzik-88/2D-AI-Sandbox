import { findFreeAdjacentTile } from './movement';

function fakeGame(partnerPos: { x: number; y: number }) {
  return {
    world: {
      players: new Map([['p:18', { id: 'p:18', position: partnerPos }]]),
      objects: [],
      constructions: [],
    },
    worldMap: { width: 100, height: 100, objectTiles: [] },
  } as any;
}

describe('trade meeting tile', () => {
  it('rejects an adjacent tile whose grid point is inside the partner collision radius', () => {
    // Гриша stands at x=46.7536: tile center (47.5, 30.5) is far enough, but
    // pathfinding grid point (47, 30) is only 0.246 away and is blocked.
    const game = fakeGame({ x: 46.7536, y: 30 });
    expect(findFreeAdjacentTile(game, 0, { x: 46.7536, y: 30 }, 'p:10' as any)).toEqual({ x: 45, y: 30 });
  });

  it('keeps the diagonal free when the partner is centered on the edge', () => {
    const game = fakeGame({ x: 46.5, y: 30 });
    expect(findFreeAdjacentTile(game, 0, { x: 46.5, y: 30 }, 'p:10' as any)).toEqual({ x: 45, y: 30 });
  });
});

import { blockedWithPositions } from './movement';
import { WorldMap } from './worldMap';
import { Point } from '../util/types';

const map = { width: 64, height: 48, objectTiles: [] } as any as WorldMap;

describe('blockedWithPositions — solid objects', () => {
  it('returns world blocked when position lands on a solid object tile', () => {
    const solidPoints: Point[] = [{ x: 56, y: 24 }];
    expect(blockedWithPositions({ x: 56.4, y: 24.2 }, [], map, solidPoints)).toBe('world blocked');
  });

  it('returns null when no solid objects block the position', () => {
    const solidPoints: Point[] = [];
    expect(blockedWithPositions({ x: 56.4, y: 24.2 }, [], map, solidPoints)).toBeNull();
  });

  it('returns null when position is in an adjacent tile', () => {
    const solidPoints: Point[] = [{ x: 56, y: 24 }];
    expect(blockedWithPositions({ x: 57, y: 24 }, [], map, solidPoints)).toBeNull();
  });
});

import {
  DEFAULT_GROUND_TILE,
  createBlankMapData,
  countTilesOutside,
  isCellBlocked,
  paintTile,
  pickTileAt,
  resizeMapData,
} from './mapEditorUtils';

describe('map editor helpers', () => {
  it('creates a 10x10 draft with the four real game layers', () => {
    const m = createBlankMapData();
    expect(m.width).toBe(10);
    expect(m.height).toBe(10);
    expect(m.bgTiles).toHaveLength(2);
    expect(m.objectTiles).toHaveLength(2);
    expect(m.bgTiles[0][0][0]).toBe(DEFAULT_GROUND_TILE);
    expect(m.objectTiles[0][9][9]).toBe(-1);
    expect(m.animatedSprites).toEqual([]);
  });

  it('paints, blocks only on object layers, and picks the topmost tile', () => {
    let m = createBlankMapData(4, 4);
    m = paintTile(m, 0, 1, 2, 10);
    expect(m.bgTiles[0][1][2]).toBe(10);
    expect(isCellBlocked(m, 1, 2)).toBe(false);
    m = paintTile(m, 2, 1, 2, 458);
    expect(m.objectTiles[0][1][2]).toBe(458);
    expect(isCellBlocked(m, 1, 2)).toBe(true);
    expect(pickTileAt(m, 1, 2)).toEqual({ layerIndex: 2, tile: 458 });
    m = paintTile(m, 2, 1, 2, -1);
    expect(pickTileAt(m, 1, 2)).toEqual({ layerIndex: 0, tile: 10 });
    // no-op returns the same object
    expect(paintTile(m, 0, 1, 2, 10)).toBe(m);
  });

  it('enlarges preserving tiles and fills new ground with grass', () => {
    let m = createBlankMapData(4, 4);
    m = paintTile(m, 0, 2, 1, 15);
    m = paintTile(m, 2, 1, 3, 458);
    const big = resizeMapData(m, 8, 6);
    expect(big.width).toBe(8);
    expect(big.height).toBe(6);
    expect(big.bgTiles[0][2][1]).toBe(15);
    expect(big.objectTiles[0][1][3]).toBe(458);
    expect(big.bgTiles[0][7][5]).toBe(DEFAULT_GROUND_TILE);
    expect(big.objectTiles[0][7][5]).toBe(-1);
  });

  it('shrinks preserving the overlap and counts cropped tiles', () => {
    let m = createBlankMapData(6, 6);
    m = paintTile(m, 0, 5, 4, 12);
    m = paintTile(m, 2, 1, 1, 458);
    expect(countTilesOutside(m, 5, 5)).toBe(1);
    const small = resizeMapData(m, 5, 5);
    expect(small.width).toBe(5);
    expect(small.height).toBe(5);
    expect(small.bgTiles[0][4][4]).toBe(DEFAULT_GROUND_TILE);
    expect(small.objectTiles[0][1][1]).toBe(458);
  });
});

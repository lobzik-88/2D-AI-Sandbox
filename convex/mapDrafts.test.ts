import { validateDraftMap, DRAFT_TILE_COUNT } from './mapDrafts';

function blankLayer(w: number, h: number, fill = -1) {
  return Array.from({ length: w }, () => Array.from({ length: h }, () => fill));
}

describe('mapDrafts validation', () => {
  it('accepts a valid blank 10x10 draft with 2+2 layers', () => {
    expect(
      validateDraftMap({
        width: 10,
        height: 10,
        bgTiles: [blankLayer(10, 10, 271), blankLayer(10, 10)],
        objectTiles: [blankLayer(10, 10), blankLayer(10, 10)],
      }),
    ).toBeNull();
  });

  it('rejects out-of-range sizes and wrong layer counts', () => {
    const bg = [blankLayer(10, 10, 271), blankLayer(10, 10)];
    const obj = [blankLayer(10, 10), blankLayer(10, 10)];
    expect(validateDraftMap({ width: 1, height: 10, bgTiles: bg, objectTiles: obj })).toContain('width');
    expect(validateDraftMap({ width: 97, height: 10, bgTiles: bg, objectTiles: obj })).toContain('width');
    expect(validateDraftMap({ width: 10, height: 10, bgTiles: [bg[0]], objectTiles: obj })).toContain('bgTiles');
    expect(validateDraftMap({ width: 10, height: 10, bgTiles: bg, objectTiles: [obj[0]] })).toContain('objectTiles');
  });

  it('rejects wrong dimensions and bad tile ids', () => {
    const bg = [blankLayer(10, 10, 271), blankLayer(10, 10)];
    const obj = [blankLayer(10, 10), blankLayer(10, 10)];
    obj[0][3][4] = DRAFT_TILE_COUNT;
    expect(validateDraftMap({ width: 10, height: 10, bgTiles: bg, objectTiles: obj })).toContain('out of range');
    bg[0] = blankLayer(9, 10, 271);
    obj[0][3][4] = -1;
    expect(validateDraftMap({ width: 10, height: 10, bgTiles: bg, objectTiles: obj })).toContain('width');
  });
});

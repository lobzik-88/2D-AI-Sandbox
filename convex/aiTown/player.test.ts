import { Player, serializedPlayer } from './player';

describe('Player default state', () => {
  it('has empty inventory and zero gold', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    expect(p.inventory).toEqual({});
    expect(p.gold).toBe(0);
  });

  it('serialize() keeps defaults', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    const s = p.serialize();
    expect(s.inventory).toEqual({});
    expect(s.gold).toBe(0);
  });
});

describe('Player roundtrip with inventory and gold', () => {
  it('preserves inventory and gold through serialize/unserialize', () => {
    const s = {
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      inventory: { bread: 2, gem: 1 },
      gold: 7,
    };
    const p = new Player(s);
    expect(p.inventory).toEqual({ bread: 2, gem: 1 });
    expect(p.gold).toBe(7);

    const s2 = p.serialize();
    expect(s2.inventory).toEqual({ bread: 2, gem: 1 });
    expect(s2.gold).toBe(7);

    const p2 = new Player(s2);
    expect(p2.inventory).toEqual({ bread: 2, gem: 1 });
    expect(p2.gold).toBe(7);
  });
});

describe('Player.addItem', () => {
  it('adds a new item type', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    p.addItem('bread');
    expect(p.inventory).toEqual({ bread: 1 });
  });

  it('increments an existing item type', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    p.addItem('bread', 2);
    p.addItem('bread');
    expect(p.inventory).toEqual({ bread: 3 });
  });

  it('adds different item types independently', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    p.addItem('bread', 2);
    p.addItem('gem', 1);
    expect(p.inventory).toEqual({ bread: 2, gem: 1 });
  });

  it('throws RangeError for count 0', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    expect(() => p.addItem('bread', 0)).toThrow(RangeError);
  });

  it('throws RangeError for negative count', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    expect(() => p.addItem('bread', -1)).toThrow(RangeError);
  });

  it('throws RangeError for non-integer count (1.5)', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    expect(() => p.addItem('bread', 1.5)).toThrow(RangeError);
  });
});

describe('Player.removeItem', () => {
  it('subtracts from existing count', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    p.addItem('bread', 3);
    const result = p.removeItem('bread', 1);
    expect(result).toBe(true);
    expect(p.inventory).toEqual({ bread: 2 });
  });

  it('deletes the key when count equals current', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    p.addItem('bread', 1);
    const result = p.removeItem('bread', 1);
    expect(result).toBe(true);
    expect('bread' in p.inventory).toBe(false);
    expect(p.inventory).toEqual({});
  });

  it('returns false when not enough items and leaves inventory unchanged', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    p.addItem('bread', 1);
    const result = p.removeItem('bread', 5);
    expect(result).toBe(false);
    expect(p.inventory).toEqual({ bread: 1 });
  });

  it('returns false for unknown item type', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    const result = p.removeItem('unknown');
    expect(result).toBe(false);
  });

  it('removes the last one via addItem then removeItem', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    p.addItem('bread');
    p.addItem('gem', 2);
    p.removeItem('bread', 1);
    expect('bread' in p.inventory).toBe(false);
    expect(p.inventory).toEqual({ gem: 2 });
  });

  it('throws RangeError for count 0', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    expect(() => p.removeItem('bread', 0)).toThrow(RangeError);
  });

  it('throws RangeError for negative count', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    expect(() => p.removeItem('bread', -1)).toThrow(RangeError);
  });

  it('throws RangeError for non-integer count (1.5)', () => {
    const p = new Player({
      id: 'p:1',
      lastInput: 0,
      position: { x: 0, y: 0 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
    });
    expect(() => p.removeItem('bread', 1.5)).toThrow(RangeError);
  });
});

describe('serializedPlayer schema', () => {
  it('includes inventory and gold fields', () => {
    const keys = Object.keys(serializedPlayer);
    expect(keys).toContain('inventory');
    expect(keys).toContain('gold');
  });
});

import { World } from './world';

describe('world locale', () => {
  test('worlds created before the locale field default to Russian', () => {
    const world = new World({ nextId: 0, conversations: [], players: [], agents: [] } as any);
    expect(world.locale).toBe('ru');
    expect(world.serialize().locale).toBe('ru');
  });

  test('an explicit locale survives serialization', () => {
    const world = new World({
      nextId: 0,
      conversations: [],
      players: [],
      agents: [],
      locale: 'en',
    } as any);
    expect(world.locale).toBe('en');
    const restored = new World(world.serialize() as any);
    expect(restored.locale).toBe('en');
  });
});

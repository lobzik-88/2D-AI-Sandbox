import {
  PlayerTask,
  MAX_QUEUE_LENGTH,
  isValidTask,
  parsePlayerQueue,
  serializePlayerQueue,
  enqueueTasks,
  dropFirst,
} from './playerQueue';

describe('isValidTask', () => {
  it('accepts walk_to with numeric x,y', () => {
    const task: PlayerTask = { kind: 'walk_to', x: 5, y: 10 };
    expect(isValidTask(task)).toBe(true);
  });

  it('accepts walk_to with negative coordinates', () => {
    const task: PlayerTask = { kind: 'walk_to', x: -3, y: 0 };
    expect(isValidTask(task)).toBe(true);
  });

  it('accepts pick_up with non-empty itemId', () => {
    const task: PlayerTask = { kind: 'pick_up', itemId: 'item-1' };
    expect(isValidTask(task)).toBe(true);
  });

  it('accepts trade with non-empty objectId', () => {
    const task: PlayerTask = { kind: 'trade', objectId: 'npc-shop' };
    expect(isValidTask(task)).toBe(true);
  });

  it('rejects null', () => {
    expect(isValidTask(null)).toBe(false);
  });

  it('rejects non-object', () => {
    expect(isValidTask('walk_to')).toBe(false);
    expect(isValidTask(42)).toBe(false);
    expect(isValidTask(true)).toBe(false);
  });

  it('rejects unknown kind', () => {
    expect(isValidTask({ kind: 'run_away', x: 1, y: 2 })).toBe(false);
  });

  it('rejects walk_to with string x,y', () => {
    expect(isValidTask({ kind: 'walk_to', x: '5', y: 10 })).toBe(false);
    expect(isValidTask({ kind: 'walk_to', x: 5, y: '10' })).toBe(false);
    expect(isValidTask({ kind: 'walk_to', x: 'a', y: 'b' })).toBe(false);
  });

  it('rejects walk_to with NaN coordinates', () => {
    expect(isValidTask({ kind: 'walk_to', x: NaN, y: 0 })).toBe(false);
    expect(isValidTask({ kind: 'walk_to', x: 0, y: Infinity })).toBe(false);
  });

  it('rejects pick_up with empty itemId', () => {
    expect(isValidTask({ kind: 'pick_up', itemId: '' })).toBe(false);
  });

  it('rejects trade with empty objectId', () => {
    expect(isValidTask({ kind: 'trade', objectId: '' })).toBe(false);
  });

  it('rejects missing kind', () => {
    expect(isValidTask({ x: 5, y: 10 })).toBe(false);
  });

  it('accepts tasks with extra fields', () => {
    expect(isValidTask({ kind: 'walk_to', x: 5, y: 10, priority: 1 })).toBe(true);
    expect(isValidTask({ kind: 'pick_up', itemId: 'item-1', source: 'auto' })).toBe(true);
  });

  it('accepts plant_seed with non-empty plotId', () => {
    expect(isValidTask({ kind: 'plant_seed', plotId: 'plot-1' })).toBe(true);
  });

  it('rejects plant_seed with empty plotId', () => {
    expect(isValidTask({ kind: 'plant_seed', plotId: '' })).toBe(false);
  });

  it('accepts water_plot with non-empty plotId', () => {
    expect(isValidTask({ kind: 'water_plot', plotId: 'plot-2' })).toBe(true);
  });

  it('rejects water_plot with empty plotId', () => {
    expect(isValidTask({ kind: 'water_plot', plotId: '' })).toBe(false);
  });

  it('accepts harvest_plot with non-empty plotId', () => {
    expect(isValidTask({ kind: 'harvest_plot', plotId: 'plot-3' })).toBe(true);
  });

  it('rejects harvest_plot with empty plotId', () => {
    expect(isValidTask({ kind: 'harvest_plot', plotId: '' })).toBe(false);
  });

  it('accepts gather_node with non-empty nodeId', () => {
    expect(isValidTask({ kind: 'gather_node', nodeId: 'node-1' })).toBe(true);
  });

  it('rejects gather_node with empty nodeId', () => {
    expect(isValidTask({ kind: 'gather_node', nodeId: '' })).toBe(false);
  });

  it('accepts fish (no args)', () => {
    expect(isValidTask({ kind: 'fish' })).toBe(true);
  });

  it('accepts collect_water (no args)', () => {
    expect(isValidTask({ kind: 'collect_water' })).toBe(true);
  });

  it('accepts mill_load without itemType', () => {
    expect(isValidTask({ kind: 'mill_load', count: 5 })).toBe(true);
  });

  it('accepts mill_load with itemType=wheat_seeds', () => {
    expect(isValidTask({ kind: 'mill_load', count: 3, itemType: 'wheat_seeds' })).toBe(true);
  });

  it('accepts mill_load with itemType=stone', () => {
    expect(isValidTask({ kind: 'mill_load', count: 2, itemType: 'stone' })).toBe(true);
  });

  it('rejects mill_load with invalid itemType=copper', () => {
    expect(isValidTask({ kind: 'mill_load', count: 1, itemType: 'copper' })).toBe(false);
  });

  it('rejects mill_load with zero count', () => {
    expect(isValidTask({ kind: 'mill_load', count: 0 })).toBe(false);
  });

  it('rejects mill_load with negative count', () => {
    expect(isValidTask({ kind: 'mill_load', count: -1 })).toBe(false);
  });
});

describe('parsePlayerQueue', () => {
  it('returns [] for undefined', () => {
    expect(parsePlayerQueue(undefined)).toEqual([]);
  });

  it('returns [] for empty string', () => {
    expect(parsePlayerQueue('')).toEqual([]);
  });

  it('returns [] for bit-rotten JSON', () => {
    expect(parsePlayerQueue('{bad json}')).toEqual([]);
    expect(parsePlayerQueue('not json')).toEqual([]);
  });

  it('returns [] for non-array JSON', () => {
    expect(parsePlayerQueue('"walk_to"')).toEqual([]);
    expect(parsePlayerQueue('{"kind":"walk_to","x":1,"y":2}')).toEqual([]);
    expect(parsePlayerQueue('42')).toEqual([]);
  });

  it('parses a valid array', () => {
    const json = JSON.stringify([
      { kind: 'walk_to', x: 3, y: 4 },
      { kind: 'pick_up', itemId: 'item-2' },
    ]);
    const result = parsePlayerQueue(json);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ kind: 'walk_to', x: 3, y: 4 });
    expect(result[1]).toEqual({ kind: 'pick_up', itemId: 'item-2' });
  });

  it('skips invalid items in array', () => {
    const json = JSON.stringify([
      { kind: 'walk_to', x: 1, y: 2 },
      { kind: 'unknown', x: 1, y: 2 },
      { kind: 'pick_up', itemId: '' },
      { kind: 'trade', objectId: 'ok' },
    ]);
    const result = parsePlayerQueue(json);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ kind: 'walk_to', x: 1, y: 2 });
    expect(result[1]).toEqual({ kind: 'trade', objectId: 'ok' });
  });

  it('preserves order', () => {
    const tasks: PlayerTask[] = [
      { kind: 'trade', objectId: 'a' },
      { kind: 'walk_to', x: 1, y: 2 },
      { kind: 'pick_up', itemId: 'b' },
    ];
    const result = parsePlayerQueue(JSON.stringify(tasks));
    expect(result).toEqual(tasks);
  });

  it('returns [] for an empty array', () => {
    expect(parsePlayerQueue('[]')).toEqual([]);
  });
});

describe('serializePlayerQueue', () => {
  it('returns undefined for empty array', () => {
    expect(serializePlayerQueue([])).toBeUndefined();
  });

  it('returns JSON string for non-empty array', () => {
    const queue: PlayerTask[] = [
      { kind: 'walk_to', x: 5, y: 10 },
      { kind: 'pick_up', itemId: 'item-1' },
    ];
    const result = serializePlayerQueue(queue);
    expect(result).toBeDefined();
    expect(result).toBe(JSON.stringify(queue));
  });

  it('roundtrip: serialize then parse returns original', () => {
    const queue: PlayerTask[] = [
      { kind: 'walk_to', x: 1, y: 2 },
      { kind: 'pick_up', itemId: 'item-5' },
      { kind: 'trade', objectId: 'shop-1' },
    ];
    const serialized = serializePlayerQueue(queue);
    const parsed = parsePlayerQueue(serialized);
    expect(parsed).toEqual(queue);
  });

  it('single item roundtrip', () => {
    const queue: PlayerTask[] = [{ kind: 'trade', objectId: 'npc-1' }];
    const serialized = serializePlayerQueue(queue);
    const parsed = parsePlayerQueue(serialized);
    expect(parsed).toEqual(queue);
  });

  it('roundtrip: mill_load with itemType=stone', () => {
    const queue: PlayerTask[] = [{ kind: 'mill_load', count: 3, itemType: 'stone' }];
    const serialized = serializePlayerQueue(queue);
    const parsed = parsePlayerQueue(serialized);
    expect(parsed).toEqual(queue);
  });

  it('roundtrip: mill_load without itemType', () => {
    const queue: PlayerTask[] = [{ kind: 'mill_load', count: 5 }];
    const serialized = serializePlayerQueue(queue);
    const parsed = parsePlayerQueue(serialized);
    expect(parsed).toEqual(queue);
  });
});

describe('enqueueTasks', () => {
  it('returns new array', () => {
    const q: PlayerTask[] = [{ kind: 'walk_to', x: 1, y: 1 }];
    const result = enqueueTasks(q, [{ kind: 'pick_up', itemId: 'item-1' }]);
    expect(result).not.toBe(q);
  });

  it('appends valid tasks', () => {
    const q: PlayerTask[] = [{ kind: 'walk_to', x: 1, y: 1 }];
    const newTasks: PlayerTask[] = [
      { kind: 'pick_up', itemId: 'item-1' },
      { kind: 'trade', objectId: 'shop-1' },
    ];
    const result = enqueueTasks(q, newTasks);
    expect(result).toHaveLength(3);
    expect(result[0]).toEqual(q[0]);
    expect(result[1]).toEqual(newTasks[0]);
    expect(result[2]).toEqual(newTasks[1]);
  });

  it('skips invalid tasks', () => {
    const q: PlayerTask[] = [];
    const bad: unknown[] = [
      null,
      'not a task',
      { kind: 'unknown', x: 1, y: 2 },
      { kind: 'pick_up', itemId: '' },
    ];
    const result = enqueueTasks(q, bad as PlayerTask[]);
    expect(result).toHaveLength(0);
  });

  it('respects MAX_QUEUE_LENGTH', () => {
    const q: PlayerTask[] = Array(MAX_QUEUE_LENGTH - 1)
      .fill(null)
      .map((_, i) => ({ kind: 'walk_to', x: i, y: i }));
    expect(q).toHaveLength(MAX_QUEUE_LENGTH - 1);

    const added: PlayerTask[] = [
      { kind: 'pick_up', itemId: 'a' },
      { kind: 'trade', objectId: 'b' },
      { kind: 'walk_to', x: 1, y: 2 },
    ];
    const result = enqueueTasks(q, added);
    expect(result).toHaveLength(MAX_QUEUE_LENGTH);
    expect(result[MAX_QUEUE_LENGTH - 1]).toEqual(added[0]);
  });

  it('empty queue + tasks works', () => {
    const q: PlayerTask[] = [];
    const added: PlayerTask[] = [
      { kind: 'walk_to', x: 5, y: 10 },
    ];
    const result = enqueueTasks(q, added);
    expect(result).toEqual(added);
  });

  it('queue already at max drops all new', () => {
    const q: PlayerTask[] = Array(MAX_QUEUE_LENGTH)
      .fill(null)
      .map((_, i) => ({ kind: 'walk_to', x: i, y: i }));
    const added: PlayerTask[] = [
      { kind: 'pick_up', itemId: 'x' },
    ];
    const result = enqueueTasks(q, added);
    expect(result).toHaveLength(MAX_QUEUE_LENGTH);
  });

  it('queue at max, enqueue more than max', () => {
    const q: PlayerTask[] = Array(MAX_QUEUE_LENGTH - 1)
      .fill(null)
      .map((_, i) => ({ kind: 'walk_to', x: i, y: i }));
    const added: PlayerTask[] = Array(10)
      .fill(null)
      .map((_, i) => ({ kind: 'pick_up', itemId: `item-${i}` }));
    const result = enqueueTasks(q, added);
    expect(result).toHaveLength(MAX_QUEUE_LENGTH);
    expect(result[MAX_QUEUE_LENGTH - 1]).toEqual(added[0]);
  });
});

describe('dropFirst', () => {
  it('returns [] for empty array', () => {
    const q: PlayerTask[] = [];
    expect(dropFirst(q)).toEqual([]);
  });

  it('removes first element', () => {
    const q: PlayerTask[] = [
      { kind: 'walk_to', x: 1, y: 1 },
      { kind: 'pick_up', itemId: 'a' },
      { kind: 'trade', objectId: 'b' },
    ];
    const result = dropFirst(q);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual(q[1]);
    expect(result[1]).toEqual(q[2]);
  });

  it('returns [] for single-element array', () => {
    const q: PlayerTask[] = [{ kind: 'walk_to', x: 0, y: 0 }];
    expect(dropFirst(q)).toEqual([]);
  });

  it('returns new array', () => {
    const q: PlayerTask[] = [
      { kind: 'walk_to', x: 1, y: 1 },
      { kind: 'pick_up', itemId: 'a' },
    ];
    const result = dropFirst(q);
    expect(result).not.toBe(q);
  });
});

describe('MAX_QUEUE_LENGTH', () => {
  it('equals 16', () => {
    expect(MAX_QUEUE_LENGTH).toBe(16);
  });
});

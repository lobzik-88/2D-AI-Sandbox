import { World } from './world';
import { emptyMechanicCycle, MECHANIC_STAGE_POOL } from './mechanicCycle';

// --- Helper: minimal serialized world with defaults for required fields ---
function minimalSerialized(overrides: Partial<any> = {}): any {
  return {
    nextId: 0,
    conversations: [],
    players: [],
    agents: [],
    items: [],
    objects: [],
    shops: [],
    plots: [],
    nodes: [],
    trades: [],
    tradeInvites: [],
    notes: [],
    constructions: [{ id: 'townhall', kind: 'townhall', name: 'Ратуша', ownerId: null, x: 0, y: 0, width: 1, height: 1, status: 'active', cost: 0, durationMs: 0, treasuryTaxGold: 0, storage: { sticks: 0, stones: 0, gold: 0 }, contributions: [], progressMs: 0, carryMs: 0 }],
    council: { treasury: { sticks: 0, stones: 0, gold: 0, items: [] }, requests: [] },
    voting: { enabled: false },
    news: [],
    lands: [],
    unlockedMechanics: [],
    ...overrides,
  };
}

// --- Fresh world, no unlockedMechanics ---

test('fresh world without unlockedMechanics gets empty mechanicCycle', () => {
  const w = new World(minimalSerialized());
  expect(w.mechanicCycle).toEqual(emptyMechanicCycle());
});

test('fresh world serialize roundtrip preserves empty cycle', () => {
  const w = new World(minimalSerialized());
  const serialized = w.serialize();
  expect(serialized.mechanicCycle).toEqual(emptyMechanicCycle());
});

// --- Live migration: unlockedMechanics contains lands ---

test('live world with unlockedMechanics=[lands] migrates to active=lands', () => {
  const w = new World(
    minimalSerialized({
      unlockedMechanics: ['lands'],
    }),
  );
  expect(w.mechanicCycle.active).toBe('lands');
  expect(w.mechanicCycle.completed).toEqual([]);
  expect(w.mechanicCycle.boardsBuiltAt).toBeUndefined();
});

test('live world with unlockedMechanics=[lands] serializes active=lands', () => {
  const w = new World(
    minimalSerialized({
      unlockedMechanics: ['lands'],
    }),
  );
  const serialized = w.serialize();
  expect(serialized.mechanicCycle).toEqual({ active: 'lands', completed: [] });
});

// --- Existing mechanicCycle preserved ---

test('stored mechanicCycle is preserved as-is (no migration)', () => {
  const storedCycle = {
    active: 'boards' as const,
    completed: ['mill'] as string[],
    boardsBuiltAt: 5000,
  };
  const w = new World(
    minimalSerialized({
      unlockedMechanics: ['lands', 'boards', 'mill'],
      mechanicCycle: storedCycle,
    }),
  );
  expect(w.mechanicCycle).toEqual(storedCycle);
});

test('boardsBuiltAt preserved through migration path', () => {
  const storedCycle = {
    active: 'lands' as const,
    completed: ['boards', 'mill'] as string[],
    boardsBuiltAt: 12345,
  };
  const w = new World(
    minimalSerialized({
      unlockedMechanics: ['boards', 'mill', 'lands'],
      mechanicCycle: storedCycle,
    }),
  );
  expect(w.mechanicCycle.active).toBe('lands');
  expect(w.mechanicCycle.completed).toEqual(['boards', 'mill']);
  expect(w.mechanicCycle.boardsBuiltAt).toBe(12345);
});

test('serialize roundtrip with stored mechanicCycle', () => {
  const storedCycle = {
    active: 'mill' as const,
    completed: ['boards'] as string[],
    boardsBuiltAt: 9999,
  };
  const w = new World(
    minimalSerialized({
      unlockedMechanics: ['boards', 'mill'],
      mechanicCycle: storedCycle,
    }),
  );
  const serialized = w.serialize();
  expect(serialized.mechanicCycle).toEqual(storedCycle);
});

// --- MECHANIC_STAGE_POOL order respected ---

test('initialMechanicCycle picks first pool member in order', () => {
  const w = new World(
    minimalSerialized({
      unlockedMechanics: ['public_house', 'boards', 'mill', 'lands'],
    }),
  );
  // MECHANIC_STAGE_POOL = ['boards', 'mill', 'lands'] → boards is first
  expect(w.mechanicCycle.active).toBe('boards');
  expect(w.mechanicCycle.completed).toEqual([]);
});

test('only lands in pool → active=lands', () => {
  const w = new World(
    minimalSerialized({
      unlockedMechanics: ['public_house', 'lands'],
    }),
  );
  expect(w.mechanicCycle.active).toBe('lands');
});

// --- Other world fields untouched ---

test('mechanicCycle addition does not affect other fields', () => {
  const w = new World(minimalSerialized());
  expect(w.unlockedMechanics).toEqual([]);
  expect(w.voting).toEqual({ enabled: false });
  expect(w.council).toEqual({ treasury: { sticks: 0, stones: 0, gold: 0, items: [] }, requests: [] });
  expect(w.lands).toEqual([]);
  expect(w.news).toEqual([]);
});

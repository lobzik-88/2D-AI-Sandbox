import {
  MECHANIC_IDS,
  MECHANIC_LABELS,
  mechanicIdValidator,
  inferMechanicFromLabel,
  mechanicForOption,
  mechanicsFromBallot,
  mechanicsFromVoting,
  mergeMechanics,
  isMechanicUnlocked,
  isLandsUnlocked,
  type MechanicOptionLike,
  type MechanicId,
} from './mechanics';

// --- MECHANIC_IDS ---

test('MECHANIC_IDS contains exactly four ids in order', () => {
  expect(MECHANIC_IDS).toEqual(['lands', 'boards', 'mill', 'public_house']);
});

test('MECHANIC_LABELS maps all ids', () => {
  expect(Object.keys(MECHANIC_LABELS)).toHaveLength(4);
  expect(MECHANIC_LABELS.lands).toBe('Участки под частные дома');
  expect(MECHANIC_LABELS.boards).toBe('Доски объявлений');
  expect(MECHANIC_LABELS.mill).toBe('Восстановление мельницы');
  expect(MECHANIC_LABELS.public_house).toBe('Публичный дом');
});

// --- mechanicIdValidator ---

test('mechanicIdValidator is a union of the four literals (type-level check)', () => {
  // Runtime: convex/values validators are used at API boundaries, not tested with .validate().
  // Type-level correctness is ensured by tsc.
  expect(MECHANIC_IDS).toHaveLength(4);
});

// --- inferMechanicFromLabel ---

test('инференс: "Участки под частные дома" → lands', () => {
  expect(inferMechanicFromLabel('Участки под частные дома')).toBe('lands');
});

test('инференс: "Участки" → lands', () => {
  expect(inferMechanicFromLabel('Участки')).toBe('lands');
});

test('инференс: "Частные дома" → lands', () => {
  expect(inferMechanicFromLabel('Частные дома')).toBe('lands');
});

test('инференс: "Частные домовладения" → lands', () => {
  expect(inferMechanicFromLabel('Частные домовладения')).toBe('lands');
});

test('инференс: "Доски объявлений" → boards', () => {
  expect(inferMechanicFromLabel('Доски объявлений')).toBe('boards');
});

test('инференс: "Восстановить мельницу" → mill', () => {
  expect(inferMechanicFromLabel('Восстановить мельницу')).toBe('mill');
});

test('инференс: "Публичный дом" → public_house', () => {
  expect(inferMechanicFromLabel('Публичный дом')).toBe('public_house');
});

test('инференс: случайные слова → undefined', () => {
  expect(inferMechanicFromLabel('Тихий городок')).toBeUndefined();
  expect(inferMechanicFromLabel('Тестовый город')).toBeUndefined();
  expect(inferMechanicFromLabel('Сталелитейка')).toBeUndefined();
});

test('инференс: регистронезависимо', () => {
  expect(inferMechanicFromLabel('участки')).toBe('lands');
  expect(inferMechanicFromLabel('ДОСКИ ОБЪЯВЛЕНИЙ')).toBe('boards');
  expect(inferMechanicFromLabel('мельниц')).toBe('mill');
});

// --- mechanicForOption ---

test('explicit mechanic overrides label', () => {
  const opt: MechanicOptionLike = { label: 'Тестовый город', mechanic: 'mill' };
  expect(mechanicForOption(opt)).toBe('mill');
});

test('invalid explicit mechanic falls back to label', () => {
  const opt: MechanicOptionLike = { label: 'Участки под частные дома', mechanic: 'unknown' };
  expect(mechanicForOption(opt)).toBe('lands');
});

test('no explicit mechanic — fallback to label', () => {
  const opt: MechanicOptionLike = { label: 'Доски объявлений' };
  expect(mechanicForOption(opt)).toBe('boards');
});

// --- mechanicsFromBallot ---

test('closed project with winner → extracts one mechanic', () => {
  const ballot = {
    kind: 'project',
    status: 'closed',
    winnerOptionId: 'o3',
    options: [
      { id: 'o1', label: 'Доски объявлений' },
      { id: 'o2', label: 'Восстановить мельницу' },
      { id: 'o3', label: 'Участки под частные дома' },
      { id: 'o4', label: 'Публичный дом' },
    ],
  };
  expect(mechanicsFromBallot(ballot)).toEqual(['lands']);
});

test('open ballot → empty', () => {
  const ballot = {
    kind: 'project',
    status: 'open',
    winnerOptionId: undefined,
    options: [{ id: 'o1', label: 'Доски' }],
  };
  expect(mechanicsFromBallot(ballot)).toEqual([]);
});

test('city_name closed → empty (not project)', () => {
  const ballot = {
    kind: 'city_name',
    status: 'closed',
    winnerOptionId: 'o1',
    options: [{ id: 'o1', label: 'Тестовый город' }],
  };
  expect(mechanicsFromBallot(ballot)).toEqual([]);
});

test('null ballot → empty', () => {
  expect(mechanicsFromBallot(null)).toEqual([]);
  expect(mechanicsFromBallot(undefined)).toEqual([]);
});

test('winnerOptionId not matching any option → empty', () => {
  const ballot = {
    kind: 'project',
    status: 'closed',
    winnerOptionId: 'o99',
    options: [{ id: 'o1', label: 'Участки' }],
  };
  expect(mechanicsFromBallot(ballot)).toEqual([]);
});

// --- mechanicsFromVoting ---

test('previous closed + current open → includes previous mechanic', () => {
  const prevBallot = {
    kind: 'project',
    status: 'closed',
    winnerOptionId: 'o4',
    options: [
      { id: 'o1', label: 'Доски' },
      { id: 'o4', label: 'Публичный дом' },
    ],
  };
  const curBallot = {
    kind: 'project',
    status: 'open',
    winnerOptionId: undefined,
    options: [{ id: 'o1', label: 'Участки' }],
  };
  const voting = { ballot: curBallot, previous: prevBallot };
  expect(mechanicsFromVoting(voting)).toEqual(['public_house']);
});

test('both closed → both mechanics, ordered by MECHANIC_IDS', () => {
  const prevBallot = {
    kind: 'project',
    status: 'closed',
    winnerOptionId: 'o1',
    options: [{ id: 'o1', label: 'Доски объявлений' }],
  };
  const curBallot = {
    kind: 'project',
    status: 'closed',
    winnerOptionId: 'o4',
    options: [{ id: 'o4', label: 'Публичный дом' }],
  };
  const voting = { ballot: curBallot, previous: prevBallot };
  expect(mechanicsFromVoting(voting)).toEqual(['boards', 'public_house']);
});

test('null/undefined voting → empty', () => {
  expect(mechanicsFromVoting(null)).toEqual([]);
  expect(mechanicsFromVoting(undefined)).toEqual([]);
});

// --- mergeMechanics ---

test('merge dedupes and keeps valid ids in order', () => {
  const current: string[] = ['lands', 'boards'];
  const added: MechanicId[] = ['mill', 'lands'];
  expect(mergeMechanics(current, added)).toEqual(['lands', 'boards', 'mill']);
});

test('merge ignores invalid ids', () => {
  const current = ['lands', 'unknown'];
  const added = ['boards'] as (string | MechanicId)[];
  expect(mergeMechanics(current, added as MechanicId[])).toEqual(['lands', 'boards']);
});

test('merge with undefined current', () => {
  expect(mergeMechanics(undefined, ['mill', 'public_house'] as const)).toEqual([
    'mill',
    'public_house',
  ]);
});

// --- isMechanicUnlocked / isLandsUnlocked ---

test('isMechanicUnlocked returns true for present id', () => {
  expect(isMechanicUnlocked(['lands', 'boards'], 'lands')).toBe(true);
});

test('isMechanicUnlocked returns false for absent id', () => {
  expect(isMechanicUnlocked(['boards'], 'lands')).toBe(false);
});

test('isMechanicUnlocked returns false for undefined list', () => {
  expect(isMechanicUnlocked(undefined, 'mill')).toBe(false);
});

test('isLandsUnlocked alias works', () => {
  expect(isLandsUnlocked(['lands'])).toBe(true);
  expect(isLandsUnlocked(['boards'])).toBe(false);
  expect(isLandsUnlocked(undefined)).toBe(false);
});

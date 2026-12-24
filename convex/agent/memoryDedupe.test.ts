import {
  isDuplicateObservation,
  normalizeMemoryDescription,
  pickPromptMemories,
  THOUGHT_DEDUPE_WINDOW_MS,
  SIGHTING_DEDUPE_WINDOW_MS,
  OUTCOME_DEDUPE_WINDOW_MS,
} from './memory';

describe('memory dedupe helpers', () => {
  const now = 1_000_000_000;
  const row = (description: string, kind: any, ageMs: number, type = 'observation') => ({
    description,
    data: type === 'observation' ? { type: 'observation', kind } : { type },
    _creationTime: now - ageMs,
  });

  it('normalizes case, spaces and trailing punctuation', () => {
    expect(normalizeMemoryDescription('  Hello   WORLD!! ')).toBe('hello world');
  });

  it('dedupe windows: thought 15m, sighting 5m, outcome 60m', () => {
    expect(isDuplicateObservation(
      [row('Goal: рыба', 'thought', THOUGHT_DEDUPE_WINDOW_MS - 1000)],
      { description: 'goal:  рыба.', data: { type: 'observation', kind: 'thought' } },
      now,
    )).toBe(true);
    expect(isDuplicateObservation(
      [row('Goal: рыба', 'thought', THOUGHT_DEDUPE_WINDOW_MS + 1000)],
      { description: 'goal:  рыба.', data: { type: 'observation', kind: 'thought' } },
      now,
    )).toBe(false);
    expect(isDuplicateObservation(
      [row('Вижу камень', 'sighting', SIGHTING_DEDUPE_WINDOW_MS - 1000)],
      { description: 'Вижу камень', data: { type: 'observation', kind: 'sighting' } },
      now,
    )).toBe(true);
    expect(isDuplicateObservation(
      [row('🎯 experiment: ничего', 'outcome', OUTCOME_DEDUPE_WINDOW_MS - 1000)],
      { description: '🎯 experiment: ничего', data: { type: 'observation', kind: 'outcome' } },
      now,
    )).toBe(true);
    expect(isDuplicateObservation(
      [row('🎯 experiment: ничего', 'outcome', OUTCOME_DEDUPE_WINDOW_MS + 1000)],
      { description: '🎯 experiment: ничего', data: { type: 'observation', kind: 'outcome' } },
      now,
    )).toBe(false);
  });

  it('gift observations are never deduped (two identical gifts = two memories)', () => {
    expect(isDuplicateObservation(
      [row('🎁 Гриша подарил(а) тебе Хлеб×1.', 'gift', 1000)],
      { description: '🎁 Гриша подарил(а) тебе Хлеб×1.', data: { type: 'observation', kind: 'gift' } },
      now,
    )).toBe(false);
  });

  it('conversation/reflection rows never dedupe observations', () => {
    expect(isDuplicateObservation(
      [row('same text', undefined, 1000, 'conversation')],
      { description: 'same text', data: { type: 'observation', kind: 'thought' } },
      now,
    )).toBe(false);
  });
});

describe('pickPromptMemories importance decay', () => {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  it('fresh beats older with equal importance and accepts outcome kind', () => {
    const result = pickPromptMemories(
      [
        { description: 'old', kind: 'thought', importance: 3, _creationTime: now - 2 * day },
        { description: 'new', kind: 'outcome', importance: 3, _creationTime: now - 1000 },
      ],
      2,
      now,
    );
    expect(result).toEqual(['new', 'old']);
    expect(pickPromptMemories([{ description: 'o', kind: 'outcome', _creationTime: now }], 2, now)).toEqual(['o']);
  });
  it('importance can outweigh moderate age; missing importance acts as 3', () => {
    const result = pickPromptMemories(
      [
        { description: 'important old', kind: 'thought', importance: 9, _creationTime: now - day },
        { description: 'plain fresh', kind: 'thought', _creationTime: now - 1000 },
      ],
      2,
      now,
    );
    expect(result[0]).toBe('important old');
  });
});

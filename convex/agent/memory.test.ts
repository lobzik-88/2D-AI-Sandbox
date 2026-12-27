import { pickPromptMemories } from './memory';

describe('pickPromptMemories', () => {
  const now = Date.now();
  const h1 = now - 60 * 60 * 1000;   // 1 h ago
  const h3 = now - 3 * 60 * 60 * 1000; // 3 h ago
  const h25 = now - 25 * 60 * 60 * 1000; // 25 h ago

  const e = (desc: string, kind?: string, offsetMs = 0) => ({
    description: desc,
    kind: kind as 'sighting' | 'thought' | 'conversation' | undefined,
    _creationTime: now - offsetMs,
  });

  // ── Deduplication ────────────────────────────────────────────────────────

  it('5 identical sighting descriptions → 1 row', () => {
    const entries = Array.from({ length: 5 }, () =>
      e('Вижу рядом Самоцвет (gem)', 'sighting'),
    );
    expect(pickPromptMemories(entries, 5, now)).toHaveLength(1);
    expect(pickPromptMemories(entries, 5, now)[0]).toBe('Вижу рядом Самоцвет (gem)');
  });

  // ── Limit + forced conversation ──────────────────────────────────────────

  it('forced conversation in selection, limit respected, sighting ≤ 2', () => {
    const entries = [
      e('Свежая находка 1', 'sighting', 1000),
      e('Свежая находка 2', 'sighting', 2000),
      e('Свежая находка 3', 'sighting', 3000),
      e('Мысль', 'thought', 4000),
      e('Итог беседы', 'conversation', 5000), // most recent
    ];
    const result = pickPromptMemories(entries, 5, now);
    // forced conv at end; up to 2 sightings; thought; total ≤ 5
    expect(result.length).toBeLessThanOrEqual(5);
    expect(result).toContain('Итог беседы');
    expect(result.filter((d) => d.startsWith('Свежая находка')).length).toBeLessThanOrEqual(2);
  });

  // ── Forced fresh craft observation (🎉) ──────────────────────────────────

  it('свежее craft-наблюдение «🎉 …» форсится в промпт (≤2 ч), даже если вытеснено свежими мыслями', () => {
    const entries = [
      e('Мысль 1', 'thought', 1000),
      e('Мысль 2', 'thought', 2000),
      e('Мысль 3', 'thought', 3000),
      e('Мысль 4', 'thought', 4000),
      e('Мысль 5', 'thought', 4500),
      e('🎉 М. Купер сложил(а) палка 1 + камень 1 — получился каменный молоток.', 'thought', 5000),
    ];
    const result = pickPromptMemories(entries, 5, now);
    expect(result).toContain('🎉 М. Купер сложил(а) палка 1 + камень 1 — получился каменный молоток.');
    expect(result.length).toBeLessThanOrEqual(5);
  });

  it('старое craft-наблюдение (>2 ч) не форсится', () => {
    const entries = [
      e('Мысль 1', 'thought', 1000),
      e('Мысль 2', 'thought', 2000),
      e('Мысль 3', 'thought', 3000),
      e('Мысль 4', 'thought', 4000),
      e('Мысль 5', 'thought', 4500),
      e('🎉 Старое открытие', 'thought', 3 * 60 * 60 * 1000),
    ];
    const result = pickPromptMemories(entries, 5, now);
    expect(result).not.toContain('🎉 Старое открытие');
  });

  // ── Stale conversation not forced ────────────────────────────────────────

  it('conversation >24h old is not forced', () => {
    const entries = [
      e('Вчера видел кувшин', 'sighting', 1000),
      e('Вчера подумал', 'thought', 2000),
      e('Итог беседы (старый)', 'conversation', h25),
    ];
    const result = pickPromptMemories(entries, 5, now);
    // stale convo is not *forced* (no special slot), but can still fill normally
    // it appears last (oldest), and limit/sighting caps are respected
    const convIdx = result.indexOf('Итог беседы (старый)');
    if (convIdx !== -1) {
      // must be the last entry (not forced into a slot ahead of fresher ones)
      expect(convIdx).toBe(result.length - 1);
    }
    expect(result.filter((d) => d.startsWith('Вчера'))).toHaveLength(2);
  });

  // ── Thought dedup ────────────────────────────────────────────────────────

  it('duplicate thoughts collapse to 1 row; other types preserved', () => {
    const entries = [
      e('Мысль X', 'thought', 1000),
      e('Мысль X', 'thought', 2000),
      e('Мысль X', 'thought', 3000),
      e('Свежая находка', 'sighting', 4000),
      e('Другая мысль', 'thought', 5000),
    ];
    const result = pickPromptMemories(entries, 5, now);
    const thoughtX = result.filter((d) => d === 'Мысль X');
    expect(thoughtX).toHaveLength(1);
    // 1 thoughtX + 1 sighting + 1 другая_мысль = 3
    expect(result).toHaveLength(3);
  });

  // ── Empty input ──────────────────────────────────────────────────────────

  it('empty input → empty result', () => {
    expect(pickPromptMemories([], 5, now)).toEqual([]);
  });
});

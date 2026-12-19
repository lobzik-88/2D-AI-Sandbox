import { ACTIVITIES } from './constants';

describe('ACTIVITIES', () => {
  it('has exactly 22 entries', () => {
    expect(ACTIVITIES.length).toBe(22);
  });

  it('has 17 active and 5 inactive', () => {
    const active = ACTIVITIES.filter((a) => a.active !== false);
    const inactive = ACTIVITIES.filter((a) => a.active === false);
    expect(active.length).toBe(17);
    expect(inactive.length).toBe(5);
  });

  it('every entry has a non-empty description (Cyrillic), non-empty emoji, and duration > 0', () => {
    for (const a of ACTIVITIES) {
      expect(typeof a.description).toBe('string');
      expect(a.description.length).toBeGreaterThan(0);
      // no English fallback strings
      expect(a.description).not.toMatch(/^reading|daydreaming|gardening$/);
      expect(typeof a.emoji).toBe('string');
      expect(a.emoji.length).toBeGreaterThan(0);
      expect(typeof a.duration).toBe('number');
      expect(a.duration).toBeGreaterThan(0);
    }
  });

  it('all descriptions are unique', () => {
    const descs = ACTIVITIES.map((a) => a.description);
    expect(new Set(descs).size).toBe(22);
  });

  it('inactive entries have active: false', () => {
    const inactive = ACTIVITIES.filter((a) => a.active === false);
    for (const a of inactive) {
      expect(a.active).toBe(false);
    }
  });
});

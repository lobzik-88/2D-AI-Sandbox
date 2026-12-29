import { describe, expect, it } from '@jest/globals';
import {
  accountWipePatch,
  buildSetupState,
  freshWorldDoc,
  hasAccountNameConflict,
  isAwaitingSetup,
  validateSetupProfile,
  WIPE_BATCH_SIZE,
  WIPE_OLD_TABLES,
} from './worldLifecycle';
import { SHOP_DEFS } from './aiTown/shop';
import { PLOT_POSITIONS, GATHER_NODES } from './aiTown/forage';

describe('isAwaitingSetup', () => {
  it('matches only the awaitingSetup status', () => {
    expect(isAwaitingSetup('awaitingSetup')).toBe(true);
    expect(isAwaitingSetup('running')).toBe(false);
    expect(isAwaitingSetup('stoppedByDeveloper')).toBe(false);
    expect(isAwaitingSetup('inactive')).toBe(false);
    expect(isAwaitingSetup(undefined)).toBe(false);
  });
});

describe('buildSetupState', () => {
  it('reports no world when there is no default worldStatus', () => {
    expect(buildSetupState(null, null)).toEqual({ hasWorld: false, needsSetup: false });
  });

  it('asks for setup only while the world is awaitingSetup', () => {
    const state = buildSetupState({ status: 'awaitingSetup', worldId: 'w1' }, {});
    expect(state).toEqual({ hasWorld: true, needsSetup: true, worldId: 'w1' });
  });

  it('does not ask for setup for legacy running/stopped worlds and exposes their locale', () => {
    expect(
      buildSetupState({ status: 'running', worldId: 'w1' }, { locale: 'en' }),
    ).toEqual({ hasWorld: true, needsSetup: false, worldId: 'w1', locale: 'en' });
    expect(
      buildSetupState({ status: 'stoppedByDeveloper', worldId: 'w1' }, { locale: 'ru' }),
    ).toEqual({ hasWorld: true, needsSetup: false, worldId: 'w1', locale: 'ru' });
    expect(buildSetupState({ status: 'inactive', worldId: 'w1' }, {})).toEqual({
      hasWorld: true,
      needsSetup: false,
      worldId: 'w1',
    });
  });
});

describe('freshWorldDoc', () => {
  it('returns an empty world with the initial town hall and world content, without a locale', () => {
    const doc = freshWorldDoc();
    expect(doc.nextId).toBe(0);
    expect(doc.players).toEqual([]);
    expect(doc.agents).toEqual([]);
    expect(doc.conversations).toEqual([]);
    expect(doc.trades).toEqual([]);
    expect(doc.tradeInvites).toEqual([]);
    expect(doc.notes).toEqual([]);
    expect(doc.news).toEqual([]);
    expect(doc.lands).toEqual([]);
    expect(doc.unlockedMechanics).toEqual([]);
    expect(doc.items).toEqual([]);
    expect(doc.appleTrees).toEqual([]);
    expect(doc.fishingSpots).toEqual({});
    expect(doc.cityName).toBeUndefined();
    expect(doc.locale).toBeUndefined();
    expect(doc.objects).toHaveLength(SHOP_DEFS.length);
    expect(doc.shops).toHaveLength(SHOP_DEFS.length);
    expect(doc.plots).toHaveLength(PLOT_POSITIONS.length);
    expect(doc.nodes).toHaveLength(GATHER_NODES.length);
    expect(doc.constructions).toHaveLength(1);
    expect(doc.constructions?.[0].id).toBe('town_hall');
    expect(doc.constructions?.[0].status).toBe('building');
  });

  it('builds independent documents and accepts a chosen locale', () => {
    const a = freshWorldDoc();
    const b = freshWorldDoc('en');
    expect(a).not.toBe(b);
    expect(a.constructions).not.toBe(b.constructions);
    expect(a.objects).not.toBe(b.objects);
    expect(b.locale).toBe('en');
    expect(freshWorldDoc('ru').locale).toBe('ru');
  });
});

describe('validateSetupProfile', () => {
  it('normalizes valid input and returns errors for invalid fields', () => {
    const ok = validateSetupProfile(
      { name: '  Иван  Петров ', login: '  LBZK ', pin: '1488' },
      'ru',
    );
    expect(ok).toEqual({ ok: true, name: 'Иван Петров', login: 'lbzk', pin: '1488' });

    expect(validateSetupProfile({ name: 'A', login: 'lbzk', pin: '1488' }, 'ru').ok).toBe(false);
    expect(validateSetupProfile({ name: 'Иван', login: 'ab', pin: '1488' }, 'ru').ok).toBe(false);
    expect(validateSetupProfile({ name: 'Иван', login: 'lbzk', pin: '12ab' }, 'ru').ok).toBe(false);
    const en = validateSetupProfile({ name: 'John', login: 'bad login', pin: '1234' }, 'en');
    expect(en.ok).toBe(false);
  });
});

describe('hasAccountNameConflict', () => {
  it('detects name collisions case-insensitively across accounts and player descriptions', () => {
    expect(hasAccountNameConflict([{ name: 'Иван' }], [], 'иван')).toBe(true);
    expect(hasAccountNameConflict([], [{ name: 'John' }], '  JOHN ')).toBe(true);
    expect(hasAccountNameConflict([{ name: 'Пётр' }], [{ name: 'John' }], 'Иван')).toBe(false);
    expect(hasAccountNameConflict(null, undefined, 'Иван')).toBe(false);
  });
});

describe('wipeWorld helpers', () => {
  it('resets character progress but keeps account credentials, role and session', () => {
    const patch = accountWipePatch(123456);
    expect(patch).toEqual({
      profile: undefined,
      playerId: undefined,
      legacyToken: undefined,
      updatedAt: 123456,
    });
    expect(patch.login).toBeUndefined();
    expect(patch.pinHash).toBeUndefined();
    expect(patch.role).toBeUndefined();
    expect(patch.sessionToken).toBeUndefined();
  });

  it('cleans progress tables in bounded batches and never deletes accounts', () => {
    expect(WIPE_OLD_TABLES).not.toContain('playerAccounts');
    expect(WIPE_OLD_TABLES).not.toContain('worlds');
    expect(WIPE_OLD_TABLES).not.toContain('worldStatus');
    for (const table of ['events', 'messages', 'memories', 'memoryEmbeddings', 'inputs', 'playerDescriptions', 'agentDescriptions']) {
      expect(WIPE_OLD_TABLES).toContain(table);
    }
    expect(WIPE_BATCH_SIZE).toBeLessThan(4096);
  });

  it('fresh world mill is unrestored (no restoredAt leak before town hall)', () => {
    const doc = freshWorldDoc('ru');
    expect(doc.mill).toEqual({ cells: {}, totalFlourMilled: 0 });
    expect(doc.mill?.restoredAt).toBeUndefined();
    expect(doc.constructions?.map((s) => s.id)).toEqual(['town_hall']);
  });
});

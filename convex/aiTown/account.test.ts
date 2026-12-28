import {
  accountLoginFromToken,
  accountProfilesEqual,
  hashAccountPin,
  newAccountSessionToken,
  profileFromPlayer,
  validateAccountLogin,
  validateAccountPin,
  validateAccountName,
  accountNameKey,
  resolveAccountRole,
  roleForNewAccount,
  type AccountProfile,
} from './account';
import { Player } from './player';
import { characters } from '../../data/characters';

describe('account validation and tokens', () => {
  it('login: 4–16 chars latin/digits/underscore, normalized lowercase', () => {
    expect(validateAccountLogin('lbzk')).toEqual({ ok: true, login: 'lbzk' });
    expect(validateAccountLogin('  LBZK ')).toEqual({ ok: true, login: 'lbzk' });
    expect(validateAccountLogin('abc').ok).toBe(false);
    expect(validateAccountLogin('a'.repeat(17)).ok).toBe(false);
    expect(validateAccountLogin('гриша').ok).toBe(false);
    expect(validateAccountLogin('bad log').ok).toBe(false);
  });

  it('pin: exactly 4 digits', () => {
    expect(validateAccountPin('1488')).toEqual({ ok: true, pin: '1488' });
    expect(validateAccountPin('123').ok).toBe(false);
    expect(validateAccountPin('12345').ok).toBe(false);
    expect(validateAccountPin('12ab').ok).toBe(false);
  });

  it('session token roundtrip and parsing', () => {
    const token = newAccountSessionToken('lbzk');
    expect(token).toMatch(/^acct:lbzk:[0-9a-f]{32}$/);
    expect(accountLoginFromToken(token)).toBe('lbzk');
    expect(accountLoginFromToken('acct:lbzk')).toBeUndefined();
    expect(accountLoginFromToken('9b739f53-fb59-46e6-b84e-61f03cdd0658')).toBeUndefined();
    expect(accountLoginFromToken('acct:ab:secret')).toBeUndefined();
  });

  it('pin hash is deterministic, differs by login/pin, and does not contain the pin', async () => {
    const h1 = await hashAccountPin('lbzk', '1488');
    const h2 = await hashAccountPin('lbzk', '1488');
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
    expect(h1).not.toContain('1488');
    expect(await hashAccountPin('lbzk', '1489')).not.toBe(h1);
    expect(await hashAccountPin('other', '1488')).not.toBe(h1);
  });
});

describe('profile persistence and Player.join restore', () => {
  const profile: AccountProfile = {
    inventory: [{ itemType: 'stick', count: 5 }, { itemType: 'apple_pie', count: 1 }],
    equipment: { rightHand: 'hammer_1', hat: 'hat' },
    gold: 2114,
    knownRecipes: ['hammer_1', 'fish_pie'],
    hunger: 6,
  };

  it('profileFromPlayer + equality', () => {
    const p = { inventory: profile.inventory, equipment: profile.equipment, gold: 2114, knownRecipes: profile.knownRecipes, hunger: 6 };
    expect(profileFromPlayer(p)).toEqual(profile);
    expect(accountProfilesEqual(profileFromPlayer(p), profile)).toBe(true);
    expect(accountProfilesEqual(profile, { ...profile, gold: 1 })).toBe(false);
  });

  it('restores inventory, equipment, gold, recipes, hunger and reuses previous p:id', () => {
    const players = new Map<string, any>();
    const game: any = {
      world: { players, conversations: new Map(), objects: [] },
      worldMap: { width: 64, height: 48, objectTiles: [], widthPx: 64, heightPx: 48 },
      allocId: () => 'p:9999',
      playerDescriptions: new Map(),
    };
    Player.join(game, 1000, 'Гриша', characters[0].name, 'Гриша — живой игрок', 'acct:lbzk:secret', profile, 'p:2082');
    expect(players.has('p:2082')).toBe(true);
    const restored = players.get('p:2082')!;
    expect(restored.gold).toBe(2114);
    expect(restored.knownRecipes).toEqual(['hammer_1', 'fish_pie']);
    expect(restored.hunger).toBe(6);
    expect(restored.equipment.rightHand).toBe('hammer_1');
    expect(restored.inventory.filter((c: any) => c?.itemType === 'stick')[0].count).toBe(5);
    expect(restored.human).toBe('acct:lbzk:secret');
  });

  it('new account without profile gets the starter kit (not restored as empty)', () => {
    const players = new Map<string, any>();
    const game: any = {
      world: { players, conversations: new Map(), objects: [] },
      worldMap: { width: 64, height: 48, objectTiles: [], widthPx: 64, heightPx: 48 },
      allocId: () => 'p:50',
      playerDescriptions: new Map(),
    };
    Player.join(game, 1000, 'Новичок', characters[0].name, 'Новичок — живой игрок', 'acct:newbie:secret');
    const p = players.get('p:50')!;
    expect(p.gold).toBeGreaterThan(0);
    expect(p.inventory.some((c: any) => c != null)).toBe(true);
  });

  it('falls back to a fresh p:id when preferred id is already occupied', () => {
    const players = new Map<string, any>();
    players.set('p:2082', { id: 'p:2082', position: { x: 0, y: 0 } });
    const game: any = {
      world: { players, conversations: new Map(), objects: [] },
      worldMap: { width: 64, height: 48, objectTiles: [], widthPx: 64, heightPx: 48 },
      allocId: () => 'p:7777',
      playerDescriptions: new Map(),
    };
    Player.join(game, 1000, 'Гриша', characters[0].name, 'Гриша — живой игрок', 'acct:lbzk:secret', profile, 'p:2082');
    expect(players.has('p:7777')).toBe(true);
  });
});

describe('character name validation (das-170)', () => {
  it('normalizes whitespace and accepts Cyrillic/Latin/digits/hyphen', () => {
    expect(validateAccountName('  Иван   Петров ')).toEqual({ ok: true, name: 'Иван Петров' });
    expect(validateAccountName('Mary-Jane 2')).toEqual({ ok: true, name: 'Mary-Jane 2' });
    expect(validateAccountName('Я')).toEqual({ ok: false, error: 'Имя: от 2 до 24 символов' });
    expect(validateAccountName('a'.repeat(25)).ok).toBe(false);
    expect(validateAccountName('Иван!').ok).toBe(false);
    expect(validateAccountName('Иван\u0000Петров').ok).toBe(false);
  });
  it('case-insensitive key', () => {
    expect(accountNameKey('  Иван   Петров ')).toBe(accountNameKey('иван петров'));
    expect(accountNameKey('Alice')).toBe('alice');
  });
});

describe('account roles (das-172)', () => {
  it('first registered account becomes meatAdmin, all others meatUser', () => {
    expect(roleForNewAccount([])).toBe('meatAdmin');
    expect(roleForNewAccount([], 'first')).toBe('meatAdmin');
    expect(roleForNewAccount([{ login: 'first', role: 'meatAdmin', createdAt: 1 }], 'second')).toBe('meatUser');
    expect(roleForNewAccount([{ login: 'legacy', createdAt: 1 }], 'second')).toBe('meatUser');
    expect(roleForNewAccount([{ login: 'second', createdAt: 2 }], 'second')).toBe('meatAdmin');
  });

  it('explicit role always wins', () => {
    const admin = { login: 'boss', role: 'meatAdmin', createdAt: 100 };
    const user = { login: 'worker', role: 'meatUser', createdAt: 1 };
    expect(resolveAccountRole(user, [user, admin])).toBe('meatUser');
    expect(resolveAccountRole(admin, [user, admin])).toBe('meatAdmin');
  });

  it('legacy accounts without role fall back to the earliest createdAt as meatAdmin', () => {
    const late = { login: 'late', createdAt: 300 };
    const early = { login: 'early', createdAt: 100 };
    const middle = { login: 'middle', createdAt: 200 };
    const all = [late, early, middle];
    expect(resolveAccountRole(early, all)).toBe('meatAdmin');
    expect(resolveAccountRole(late, all)).toBe('meatUser');
    expect(resolveAccountRole(middle, all)).toBe('meatUser');
  });

  it('explicit meatAdmin suppresses legacy fallback for old accounts', () => {
    const legacy = { login: 'legacy', createdAt: 1 };
    const admin = { login: 'boss', role: 'meatAdmin', createdAt: 50 };
    expect(resolveAccountRole(legacy, [legacy, admin])).toBe('meatUser');
    expect(resolveAccountRole(admin, [legacy, admin])).toBe('meatAdmin');
  });

  it('missing account resolves to meatUser', () => {
    expect(resolveAccountRole(null, [])).toBe('meatUser');
    expect(resolveAccountRole(undefined, [{ login: 'a', createdAt: 1 }])).toBe('meatUser');
  });

  it('tie on createdAt breaks deterministically by login/id', () => {
    const a = { login: 'alpha', createdAt: 10 };
    const b = { login: 'beta', createdAt: 10 };
    expect(resolveAccountRole(a, [b, a])).toBe('meatAdmin');
    expect(resolveAccountRole(b, [b, a])).toBe('meatUser');
  });
});

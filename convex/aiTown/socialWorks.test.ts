import {
  SOCIAL_WORKS,
  socialWorkSitesForMechanic,
  createSocialWorkSite,
  boardIdForWorkId,
  isSocialWorkId,
  treasuryGoldToPay,
  applyTreasuryPayment,
  MILL_RESTORE_COST,
  MILL_RESTORE_TOOLS,
  createMillRestoreSite,
} from './socialWorks';
import {
  CONSTRUCTION_BASE_DURATION_MS,
  constructionCapacityLeft,
  constructionAcceptedTotals,
  depositConstruction,
  depositConstructionTools,
  constructionToolsSatisfied,
} from './construction';

// ── Definitions ───────────────────────────────────────────────────────────

describe('social works definitions', () => {
  it('has 3 sites: 2 boards + 1 mill', () => {
    expect(SOCIAL_WORKS).toHaveLength(3);
    expect(SOCIAL_WORKS.map((s) => s.kind)).toEqual(['board', 'board', 'mill']);
  });

  it('west board is at (10,35), cost 500', () => {
    const west = SOCIAL_WORKS[0];
    expect(west.id).toBe('social_board_west');
    expect(west.kind).toBe('board');
    expect(west.x).toBe(10);
    expect(west.y).toBe(35);
    expect(west.width).toBe(1);
    expect(west.height).toBe(1);
    expect(west.cost).toBe(500);
  });

  it('south board is at (52,38), cost 500', () => {
    const south = SOCIAL_WORKS[1];
    expect(south.id).toBe('social_board_south');
    expect(south.kind).toBe('board');
    expect(south.x).toBe(52);
    expect(south.y).toBe(38);
    expect(south.width).toBe(1);
    expect(south.height).toBe(1);
    expect(south.cost).toBe(500);
  });

  it('mill is at (2,28), cost 2500, 6×6', () => {
    const mill = SOCIAL_WORKS[2];
    expect(mill.id).toBe('social_mill');
    expect(mill.kind).toBe('mill');
    expect(mill.x).toBe(2);
    expect(mill.y).toBe(28);
    expect(mill.width).toBe(6);
    expect(mill.height).toBe(6);
    expect(mill.cost).toBe(2500);
  });
});

// ── Filter by mechanic ────────────────────────────────────────────────────

describe('socialWorkSitesForMechanic', () => {
  it('boards returns 2 sites', () => {
    const boards = socialWorkSitesForMechanic('boards');
    expect(boards).toHaveLength(2);
    expect(boards.every((s) => s.kind === 'board')).toBe(true);
  });

  it('mill returns 1 site', () => {
    const mills = socialWorkSitesForMechanic('mill');
    expect(mills).toHaveLength(1);
    expect(mills[0].kind).toBe('mill');
  });

  it('unknown mechanic returns empty', () => {
    // @ts-expect-error intentionally passing invalid mechanic
    expect(socialWorkSitesForMechanic('' as string)).toEqual([]);
  });
});

// ── createSocialWorkSite ──────────────────────────────────────────────────

describe('createSocialWorkSite', () => {
  it('produces a valid ConstructionSite from west board', () => {
    const def = SOCIAL_WORKS[0];
    const site = createSocialWorkSite(def);
    expect(site.id).toBe('social_board_west');
    expect(site.kind).toBe('board');
    expect(site.name).toBe('Доска объявлений (запад)');
    expect(site.x).toBe(10);
    expect(site.y).toBe(35);
    expect(site.width).toBe(1);
    expect(site.height).toBe(1);
    expect(site.status).toBe('building');
    expect(site.cost).toBe(500);
    expect(site.durationMs).toBe(CONSTRUCTION_BASE_DURATION_MS);
    expect(site.storage).toEqual({ sticks: 0, stones: 0, gold: 0 });
    expect(site.contributions).toEqual([]);
    expect(site.progressMs).toBe(0);
  });

  it('produces a valid ConstructionSite from mill', () => {
    const def = SOCIAL_WORKS[2];
    const site = createSocialWorkSite(def);
    expect(site.id).toBe('social_mill');
    expect(site.kind).toBe('mill');
    expect(site.width).toBe(6);
    expect(site.height).toBe(6);
    expect(site.cost).toBe(2500);
  });
});

// ── boardIdForWorkId ──────────────────────────────────────────────────────

describe('boardIdForWorkId', () => {
  it('social_board_west -> board:2', () => {
    expect(boardIdForWorkId('social_board_west')).toBe('board:2');
  });

  it('social_board_south -> board:3', () => {
    expect(boardIdForWorkId('social_board_south')).toBe('board:3');
  });

  it('mill id returns undefined', () => {
    expect(boardIdForWorkId('social_mill')).toBeUndefined();
  });

  it('unknown id returns undefined', () => {
    expect(boardIdForWorkId('nonexistent')).toBeUndefined();
  });
});

// ── isSocialWorkId ────────────────────────────────────────────────────────

describe('isSocialWorkId', () => {
  it('true for all social work ids', () => {
    expect(isSocialWorkId('social_board_west')).toBe(true);
    expect(isSocialWorkId('social_board_south')).toBe(true);
    expect(isSocialWorkId('social_mill')).toBe(true);
  });

  it('false for non-social-work ids', () => {
    expect(isSocialWorkId('town_hall')).toBe(false);
    expect(isSocialWorkId('house:1')).toBe(false);
    expect(isSocialWorkId('unknown')).toBe(false);
  });
});

// ── treasuryGoldToPay ─────────────────────────────────────────────────────

describe('treasuryGoldToPay', () => {
  it('returns payable cost when council has enough (500 - 40 knife credit = 460)', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[0]); // cost 500, knife 40
    expect(treasuryGoldToPay(site, 1000)).toBe(460);
  });

  it('returns council gold when insufficient', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[0]); // cost 500
    expect(treasuryGoldToPay(site, 200)).toBe(200);
  });

  it('returns 0 when site already fully paid', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[0]);
    // Pretend already paid by adding a contribution directly
    site.contributions.push({ playerId: 'treasury', name: 'Казна', sticks: 0, stones: 0, gold: 460 });
    expect(treasuryGoldToPay(site, 1000)).toBe(0);
  });

  it('returns 0 when council gold is 0', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[0]);
    expect(treasuryGoldToPay(site, 0)).toBe(0);
  });
});

// ── applyTreasuryPayment ──────────────────────────────────────────────────

describe('applyTreasuryPayment', () => {
  it('partial payment: adds contribution, reduces council, no tax', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[0]); // cost 500
    const result = applyTreasuryPayment(site, 300, 1000);
    expect(result.spentGold).toBe(300);
    expect(result.remainingCouncilGold).toBe(0);
    expect(result.site.storage.gold).toBe(300);
    expect(result.site.contributions).toHaveLength(1);
    const c = result.site.contributions[0];
    expect(c.playerId).toBe('treasury');
    expect(c.name).toBe('Казна');
    expect(c.gold).toBe(300);
    expect(c.sticks).toBe(0);
    expect(c.stones).toBe(0);
    expect(result.site.startedAt).toBe(1000);
    // capacity left should be 160 (payable 460 - 300)
    expect(constructionCapacityLeft(site)).toBe(160);
  });

  it('full payment: site fully funded (pays payable 460, keeps 40 in treasury)', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[0]); // cost 500, knife 40
    const result = applyTreasuryPayment(site, 500, 1000);
    expect(result.spentGold).toBe(460);
    expect(result.remainingCouncilGold).toBe(40);
    expect(result.site.storage.gold).toBe(460);
    expect(constructionCapacityLeft(site)).toBe(0);
  });

  it('idempotent: second call with 0 remaining spends nothing', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[0]); // cost 500
    applyTreasuryPayment(site, 500, 1000);
    const result2 = applyTreasuryPayment(site, 500, 2000);
    expect(result2.spentGold).toBe(0);
    expect(result2.remainingCouncilGold).toBe(500);
    expect(result2.site.contributions).toHaveLength(1);
  });

  it('idempotent: treasury contribution not duplicated', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[0]);
    const result1 = applyTreasuryPayment(site, 200, 1000);
    const result2 = applyTreasuryPayment(site, 200, result1.remainingCouncilGold);
    expect(result1.site.contributions).toHaveLength(1);
    expect(result2.site.contributions).toHaveLength(1); // same contribution, not duplicated
    expect(result2.site.storage.gold).toBe(400);
  });

  it('mill partial treasury: 1350 remaining after partial player deposit (2500 - 5 ropes 150)', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[2]); // cost 2500, ropes 150
    // First, a player deposits some gold
    depositConstruction(site, { id: 'p:1', name: 'Игрок' }, { gold: 1000 }, 500);
    expect(constructionCapacityLeft(site)).toBe(1350);
    // Treasury pays the remaining 1350
    const result = applyTreasuryPayment(site, 5000, 1000);
    expect(result.spentGold).toBe(1350);
    expect(result.remainingCouncilGold).toBe(3650);
    expect(result.site.storage.gold).toBe(2350);
    expect(constructionCapacityLeft(site)).toBe(0);
  });

  it('no sticks or stones in treasury contribution', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[0]);
    const result = applyTreasuryPayment(site, 100, 200);
    expect(result.site.contributions[0].sticks).toBe(0);
    expect(result.site.contributions[0].stones).toBe(0);
  });
});

// ── Capacity never exceeded ───────────────────────────────────────────────

describe('construction capacity not exceeded by treasury', () => {
  it('total capacity stays valid after treasury payment', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[0]); // cost 500
    // First treasury pays 300
    applyTreasuryPayment(site, 300, 1000);
    // Capacity should be 160 (payable 460 - 300)
    expect(constructionCapacityLeft(site)).toBe(160);
    // Second treasury pays 160 more (capped by capacity)
    const result2 = applyTreasuryPayment(site, 200, 700);
    expect(result2.spentGold).toBe(160);
    expect(constructionCapacityLeft(site)).toBe(0);
  });

  it('treasury overpay does not exceed capacity', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[0]);
    applyTreasuryPayment(site, 1000, 1000); // request more than payable
    expect(constructionCapacityLeft(site)).toBe(0);
    expect(site.storage.gold).toBe(460); // capped at payable (500 - 40 knife)
  });
});

// ── No tax on treasury ────────────────────────────────────────────────────

describe('treasury no tax', () => {
  it('treasury contributions do not trigger tax', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[0]);
    applyTreasuryPayment(site, 500, 1000);
    // treasuryTaxGold should remain 0 (no 10% tax)
    expect(site.treasuryTaxGold).toBe(0);
  });
});

// ── Construction site fields valid ────────────────────────────────────────

describe('construction site fields valid', () => {
  it('all sites have startedAt after treasury payment', () => {
    const site = createSocialWorkSite(SOCIAL_WORKS[0]);
    applyTreasuryPayment(site, 100, 1000);
    expect(site.startedAt).toBe(1000);
  });

  it('durationMs equals BASE constant for all sites', () => {
    for (const def of SOCIAL_WORKS) {
      const site = createSocialWorkSite(def);
      expect(site.durationMs).toBe(CONSTRUCTION_BASE_DURATION_MS);
    }
  });

  it('status is building initially', () => {
    for (const def of SOCIAL_WORKS) {
      const site = createSocialWorkSite(def);
      expect(site.status).toBe('building');
    }
  });
});

// ── Mill restoration site ──────────────────────────────────────────────────

describe('MILL_RESTORE_COST', () => {
  it('equals 500', () => {
    expect(MILL_RESTORE_COST).toBe(500);
  });
});

describe('MILL_RESTORE_TOOLS', () => {
  it('requires one hammer (hammer_1 or hammer_2)', () => {
    expect(MILL_RESTORE_TOOLS).toEqual([
      { label: 'молоток', itemTypes: ['hammer_1', 'hammer_2'], count: 1 },
    ]);
  });
});

describe('createMillRestoreSite', () => {
  it('returns a valid ConstructionSite', () => {
    const now = 1_700_000;
    const site = createMillRestoreSite(now);
    expect(site.id).toBe('mill_restore_1700000');
    expect(site.kind).toBe('mill');
    expect(site.name).toBe('Восстановление мельницы');
    expect(site.x).toBe(2);
    expect(site.y).toBe(28);
    expect(site.width).toBe(6);
    expect(site.height).toBe(6);
    expect(site.status).toBe('building');
    expect(site.cost).toBe(500);
    expect(site.durationMs).toBe(CONSTRUCTION_BASE_DURATION_MS);
    expect(site.storage).toEqual({ sticks: 0, stones: 0, gold: 0 });
    expect(site.contributions).toEqual([]);
    expect(site.progressMs).toBe(0);
    expect(site.treasuryTaxGold).toBe(0);
  });

  it('id differs for different now values', () => {
    const s1 = createMillRestoreSite(100);
    const s2 = createMillRestoreSite(200);
    expect(s1.id).not.toBe(s2.id);
    expect(s1.id.startsWith('mill_restore_')).toBe(true);
    expect(s2.id.startsWith('mill_restore_')).toBe(true);
  });

  it('hammer_1 satisfies the tool requirement', () => {
    const site = createMillRestoreSite(100);
    const result = depositConstructionTools(
      site,
      { id: 'p:1' },
      [{ itemType: 'hammer_1', count: 1 }],
      200,
      { hammer_1: 1 },
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(constructionToolsSatisfied(site)).toBe(true);
    }
  });

  it('hammer_2 satisfies the tool requirement', () => {
    const site = createMillRestoreSite(300);
    const result = depositConstructionTools(
      site,
      { id: 'p:2' },
      [{ itemType: 'hammer_2', count: 1 }],
      400,
      { hammer_2: 1 },
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(constructionToolsSatisfied(site)).toBe(true);
    }
  });

  it('empty tools do not satisfy the requirement', () => {
    const site = createMillRestoreSite(500);
    const result = depositConstructionTools(
      site,
      { id: 'p:3' },
      [],
      600,
      {},
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('Нечего сдавать');
    }
  });

  it('does not mutate existing exports', () => {
    const beforeLength = SOCIAL_WORKS.length;
    const beforeMillCost = SOCIAL_WORKS.find((s) => s.id === 'social_mill')!.cost;
    createMillRestoreSite(700);
    expect(SOCIAL_WORKS.length).toBe(beforeLength);
    expect(SOCIAL_WORKS.find((s) => s.id === 'social_mill')!.cost).toBe(beforeMillCost);
    expect(MILL_RESTORE_COST).toBe(500);
  });
});

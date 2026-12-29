import {
  createSocialWorkSite,
  applyTreasuryPayment,
  createMillRestoreSite,
  socialWorkSitesForMechanic,
} from './socialWorks';
import { emptyMechanicCycle } from './mechanicCycle';
import { emptyMillState, repairMill, type MillState } from './mill';
import { millRestoredNewsText, createNewsItem, appendNews } from './news';

// ── Pure helpers extracted from Game.tick ──────────────────────────────────

function addSocialWorkSitesForUnlocked(game: {
  world: {
    constructions: { id: string; kind: string; status: string }[];
    unlockedMechanics: string[];
    mill: { restoredAt?: number; brokenAt?: number; brokenBy?: string };
    mechanicCycle: { boardsBuiltAt?: number };
    news: any[];
    council: { gold: number };
  };
  logEvent: (t: number, actor: string, kind: string, payload: any) => void;
}, now: number): void {
  // Sites for 'boards'
  if (game.world.unlockedMechanics.includes('boards')) {
    const sitesDef = socialWorkSitesForMechanic('boards');
    const existingIds = new Set(game.world.constructions.map((s) => s.id));
    for (const def of sitesDef) {
      if (!existingIds.has(def.id)) {
        game.world.constructions.push(createSocialWorkSite(def));
      }
    }
  }
  // Sites for 'mill'
  if (game.world.unlockedMechanics.includes('mill')) {
    const sitesDef = socialWorkSitesForMechanic('mill');
    const existingIds = new Set(game.world.constructions.map((s) => s.id));
    for (const def of sitesDef) {
      if (!existingIds.has(def.id)) {
        game.world.constructions.push(createSocialWorkSite(def));
      }
    }
  }

  // Treasury funding for incomplete social work sites
  for (const site of game.world.constructions) {
    if (site.status !== 'building') continue;
    if (site.kind !== 'board' && site.kind !== 'mill') continue;
    const result = applyTreasuryPayment(
      site as any,
      game.world.council.gold,
      now,
    );
    if (result.spentGold > 0) {
      game.world.council.gold = result.remainingCouncilGold;
      game.logEvent(now, 'treasury', 'treasury_social_work', {
        siteId: site.id,
        amount: result.spentGold,
      });
    }
  }

  // Completion hooks
  // --- boards ---
  const socialBoardSites = game.world.constructions.filter(
    (s) => s.kind === 'board' && (s.id === 'social_board_west' || s.id === 'social_board_south'),
  );
  const allBoardsComplete =
    socialBoardSites.length === 2 &&
    socialBoardSites.every((s) => s.status === 'completed');
  if (
    allBoardsComplete &&
    game.world.mechanicCycle.boardsBuiltAt === undefined
  ) {
    game.world.mechanicCycle.boardsBuiltAt = now;
    game.logEvent(now, 'system', 'social_work_completed', { kind: 'boards' });
  }

  // --- mill ---
  const millSite = game.world.constructions.find(
    (s) => s.id === 'social_mill',
  );
  if (millSite && millSite.status === 'completed' && game.world.mill.restoredAt === undefined) {
    game.world.mill.restoredAt = now;
    game.logEvent(now, 'system', 'social_work_completed', { kind: 'mill' });
  }

  // --- mill restoration from mill_restore_* site ---
  if (game.world.mill?.brokenAt != null) {
    const brokenAt = game.world.mill.brokenAt;
    // Check if a restore site already exists for this break
    const existingRestore = game.world.constructions.find(
      (s) =>
        s.id.startsWith('mill_restore_') &&
        s.kind === 'mill' &&
        s.status === 'building',
    );
    if (!existingRestore) {
      game.world.constructions.push(createMillRestoreSite(now));
    }

    // Check for a completed restore site with suffix >= brokenAt
    const completedRestore = game.world.constructions.find(
      (s) =>
        s.id.startsWith('mill_restore_') &&
        s.kind === 'mill' &&
        s.status === 'completed' &&
        parseInt(s.id.slice('mill_restore_'.length), 10) >= brokenAt,
    );
    if (completedRestore) {
      game.world.mill = repairMill(
        game.world.mill as unknown as MillState,
        now,
      );
      const created = createNewsItem({
        text: millRestoredNewsText((completedRestore as any).contributions, now),
        now,
        id: `news:mill_restored:${now}`,
      });
      if (created.ok) {
        game.world.news = appendNews(game.world.news ?? [], created.item);
        game.logEvent(now, 'system', 'social_work_completed', {
          kind: 'mill',
          siteId: completedRestore.id,
        });
      }
    }
  }
}

// ── Fake Game for tick testing ────────────────────────────────────────────

function makeGame(
  unlockedMechanics: string[] = [],
  councilGold = 0,
  constructions: any[] = [],
) {
  const logEvents: any[] = [];
  const world = {
    constructions: [...constructions],
    council: { gold: councilGold },
    unlockedMechanics,
    mechanicCycle: emptyMechanicCycle(),
    news: [],
    mill: emptyMillState(),
    players: new Map(),
  };
  return {
    world,
    logEvents,
    logEvent: (t: number, actor: string, kind: string, payload: any) =>
      logEvents.push({ t, actor, kind, payload }),
  };
}

describe('socialWorks tick: site creation, treasury funding, completion hooks', () => {
  const NOW = 1_000_000;
  const TICK = 60 * 1000; // 60 s

  // ── Site creation ───────────────────────────────────────────────────────

  it('creates social work sites for unlocked mechanics, idempotently', () => {
    const game = makeGame(['boards']);
    addSocialWorkSitesForUnlocked(game, NOW);

    expect(game.world.constructions).toHaveLength(2);
    expect(game.world.constructions.map((s) => s.id)).toEqual([
      'social_board_west',
      'social_board_south',
    ]);

    // Tick again — should not add duplicates
    addSocialWorkSitesForUnlocked(game, NOW + TICK);
    expect(game.world.constructions).toHaveLength(2);
  });

  it('does not create sites for locked mechanics', () => {
    const game = makeGame([]);
    addSocialWorkSitesForUnlocked(game, NOW);
    expect(game.world.constructions).toHaveLength(0);
  });

  it('creates mill site when mill mechanic is unlocked', () => {
    const game = makeGame(['mill']);
    addSocialWorkSitesForUnlocked(game, NOW);
    expect(game.world.constructions).toHaveLength(1);
    expect(game.world.constructions[0].id).toBe('social_mill');
  });

  it('creates both boards and mill sites when both are unlocked', () => {
    const game = makeGame(['boards', 'mill']);
    addSocialWorkSitesForUnlocked(game, NOW);
    expect(game.world.constructions).toHaveLength(3);
  });

  // ── Treasury funding ────────────────────────────────────────────────────

  it('treasury pays nothing when gold is 0', () => {
    const game = makeGame(['boards'], 0);
    addSocialWorkSitesForUnlocked(game, NOW);
    addSocialWorkSitesForUnlocked(game, NOW + TICK);

    expect(game.world.constructions[0].storage.gold).toBe(0);
    expect(game.world.constructions[0].status).toBe('building');
    expect(game.logEvents).toHaveLength(0);
  });

  it('treasury pays partial, then top-up covers the rest', () => {
    const game = makeGame(['boards'], 150);
    addSocialWorkSitesForUnlocked(game, NOW);
    // First tick — pays 150
    addSocialWorkSitesForUnlocked(game, NOW + TICK);

    const west = game.world.constructions[0];
    expect(game.world.council.gold).toBe(0);
    expect(west.storage.gold).toBe(150);

    // Top up treasury
    game.world.council.gold = 200;
    // Second tick — pays 200 more (limited by treasury); board payable is 460 (500 - 40 knife)
    addSocialWorkSitesForUnlocked(game, NOW + 2 * TICK);
    expect(game.world.council.gold).toBe(0);
    expect(west.storage.gold).toBe(350);

    // Top up more
    game.world.council.gold = 200;
    // Third tick — west takes its remaining 110, the second board gets 90
    addSocialWorkSitesForUnlocked(game, NOW + 3 * TICK);
    expect(west.storage.gold).toBe(460);
    expect(game.world.constructions[1].storage.gold).toBe(90);
    expect(game.world.council.gold).toBe(0);
  });

  it('no negative council gold', () => {
    const game = makeGame(['boards'], 10);
    addSocialWorkSitesForUnlocked(game, NOW);
    addSocialWorkSitesForUnlocked(game, NOW + TICK);
    expect(game.world.council.gold).toBe(0);
    expect(game.world.council.gold).toBeGreaterThanOrEqual(0);
  });

  it('no treasury events when nothing is paid', () => {
    const game = makeGame(['boards'], 0);
    addSocialWorkSitesForUnlocked(game, NOW);
    addSocialWorkSitesForUnlocked(game, NOW + TICK);
    expect(
      game.logEvents.filter((e) => e.kind === 'treasury_social_work'),
    ).toHaveLength(0);
  });

  // ── Completion hooks — boards ──────────────────────────────────────────

  it('sets boardsBuiltAt only when both board sites are completed', () => {
    const board1 = createSocialWorkSite({
      id: 'social_board_west',
      kind: 'board',
      name: 'Доска объявлений (запад)',
      x: 10, y: 35, width: 1, height: 1, cost: 500,
    });
    board1.contributions = [{ playerId: 'treasury', name: 'Казна', sticks: 0, stones: 0, gold: 500 }];
    board1.storage.gold = 500;
    board1.status = 'completed';
    board1.progressMs = board1.durationMs;

    const board2 = createSocialWorkSite({
      id: 'social_board_south',
      kind: 'board',
      name: 'Доска объявлений (юг)',
      x: 52, y: 38, width: 1, height: 1, cost: 500,
    });
    // board2 still building
    board2.status = 'building';

    const game = makeGame(['boards'], 0, [board1, board2]);
    addSocialWorkSitesForUnlocked(game, NOW);

    expect(game.world.mechanicCycle.boardsBuiltAt).toBeUndefined();
  });

  it('sets boardsBuiltAt and logs completion when both board sites are done', () => {
    const makeDoneBoard = (id: string, name: string) => {
      const b = createSocialWorkSite({
        id, kind: 'board', name, x: 0, y: 0, width: 1, height: 1, cost: 500,
      });
      b.contributions = [{ playerId: 'treasury', name: 'Казна', sticks: 0, stones: 0, gold: 500 }];
      b.storage.gold = 500;
      b.status = 'completed';
      b.progressMs = b.durationMs;
      return b;
    };

    const game = makeGame(
      ['boards'],
      0,
      [makeDoneBoard('social_board_west', 'Доска объявлений (запад)'), makeDoneBoard('social_board_south', 'Доска объявлений (юг)')],
    );
    addSocialWorkSitesForUnlocked(game, NOW);

    expect(game.world.mechanicCycle.boardsBuiltAt).toBe(NOW);
    expect(
      game.logEvents.filter(
        (e) => e.kind === 'social_work_completed' && e.payload.kind === 'boards',
      ),
    ).toHaveLength(1);
  });

  it('boardsBuiltAt set only once (idempotent)', () => {
    const makeDoneBoard = (id: string, name: string) => {
      const b = createSocialWorkSite({
        id, kind: 'board', name, x: 0, y: 0, width: 1, height: 1, cost: 500,
      });
      b.contributions = [{ playerId: 'treasury', name: 'Казна', sticks: 0, stones: 0, gold: 500 }];
      b.storage.gold = 500;
      b.status = 'completed';
      b.progressMs = b.durationMs;
      return b;
    };

    const game = makeGame(
      ['boards'],
      0,
      [makeDoneBoard('social_board_west', 'Доска объявлений (запад)'), makeDoneBoard('social_board_south', 'Доска объявлений (юг)')],
    );
    addSocialWorkSitesForUnlocked(game, NOW);
    expect(game.world.mechanicCycle.boardsBuiltAt).toBe(NOW);

    // Tick again — should not change
    addSocialWorkSitesForUnlocked(game, NOW + TICK);
    expect(game.world.mechanicCycle.boardsBuiltAt).toBe(NOW);
    expect(
      game.logEvents.filter(
        (e) => e.kind === 'social_work_completed' && e.payload.kind === 'boards',
      ),
    ).toHaveLength(1); // only one event
  });

  // ── Completion hooks — mill ────────────────────────────────────────────

  it('mill restoredAt set when mill site is completed', () => {
    const millSite = createSocialWorkSite({
      id: 'social_mill',
      kind: 'mill',
      name: 'Ветряная мельница',
      x: 2, y: 28, width: 6, height: 6, cost: 2500,
    });
    millSite.contributions = [{ playerId: 'treasury', name: 'Казна', sticks: 0, stones: 0, gold: 2500 }];
    millSite.storage.gold = 2500;
    millSite.status = 'completed';
    millSite.progressMs = millSite.durationMs;

    const game = makeGame(['mill'], 0, [millSite]);
    addSocialWorkSitesForUnlocked(game, NOW);

    expect(game.world.mill.restoredAt).toBe(NOW);
    expect(
      game.logEvents.filter(
        (e) => e.kind === 'social_work_completed' && e.payload.kind === 'mill',
      ),
    ).toHaveLength(1);
  });

  it('mill restoredAt set only once (idempotent)', () => {
    const millSite = createSocialWorkSite({
      id: 'social_mill',
      kind: 'mill',
      name: 'Ветряная мельница',
      x: 2, y: 28, width: 6, height: 6, cost: 2500,
    });
    millSite.contributions = [{ playerId: 'treasury', name: 'Казна', sticks: 0, stones: 0, gold: 2500 }];
    millSite.storage.gold = 2500;
    millSite.status = 'completed';
    millSite.progressMs = millSite.durationMs;

    const game = makeGame(['mill'], 0, [millSite]);
    addSocialWorkSitesForUnlocked(game, NOW);
    expect(game.world.mill.restoredAt).toBe(NOW);

    // Tick again — should not change
    addSocialWorkSitesForUnlocked(game, NOW + TICK);
    expect(game.world.mill.restoredAt).toBe(NOW);
    expect(
      game.logEvents.filter(
        (e) => e.kind === 'social_work_completed' && e.payload.kind === 'mill',
      ),
    ).toHaveLength(1);
  });

  it('mill not restored when still building', () => {
    const millSite = createSocialWorkSite({
      id: 'social_mill',
      kind: 'mill',
      name: 'Ветряная мельница',
      x: 2, y: 28, width: 6, height: 6, cost: 2500,
    });
    // still building, no contributions

    const game = makeGame(['mill'], 100, [millSite]);
    addSocialWorkSitesForUnlocked(game, NOW);

    expect(game.world.mill.restoredAt).toBeUndefined();
    expect(
      game.logEvents.filter(
        (e) => e.kind === 'social_work_completed' && e.payload.kind === 'mill',
      ),
    ).toHaveLength(0);
  });

  // ── Mill restoration sites ──────────────────────────────────────────────

  it('broken mill without restore site gets exactly one restore site with cost 500', () => {
    const brokenAtValue = 500_000;
    const game = makeGame(['mill'], 100, []);
    game.world.mill = { ...game.world.mill, brokenAt: brokenAtValue, brokenBy: 'player_1' };

    addSocialWorkSitesForUnlocked(game, NOW);

    // social_mill + mill_restore_${NOW}
    expect(game.world.constructions).toHaveLength(2);
    const restoreSite = game.world.constructions.find(
      (s) => s.id.startsWith('mill_restore_'),
    );
    expect(restoreSite).toBeDefined();
    expect(restoreSite!.id).toBe(`mill_restore_${NOW}`);
    expect(restoreSite!.cost).toBe(500);
    expect(restoreSite!.status).toBe('building');

    // Second call — idempotent, no duplicate
    addSocialWorkSitesForUnlocked(game, NOW + TICK);
    expect(game.world.constructions.filter((s) => s.id.startsWith('mill_restore_'))).toHaveLength(1);
  });

  it('completed restore site clears brokenAt and adds restoration news/event', () => {
    const brokenAtValue = 500_000;
    const restoreSite = createMillRestoreSite(NOW);
    restoreSite.contributions = [{ playerId: 'treasury', name: 'Казна', sticks: 0, stones: 0, gold: 500 }];
    restoreSite.storage.gold = 500;
    restoreSite.status = 'completed';
    restoreSite.progressMs = restoreSite.durationMs;

    const game = makeGame(['mill'], 100, [restoreSite]);
    game.world.mill = { ...game.world.mill, brokenAt: brokenAtValue, brokenBy: 'player_1' };

    addSocialWorkSitesForUnlocked(game, NOW);

    expect(game.world.mill.brokenAt).toBeUndefined();
    expect(game.world.mill.brokenBy).toBeUndefined();
    expect(game.world.mill.restoredAt).toBe(NOW);

    const newsEvents = game.logEvents.filter(
      (e) => e.kind === 'social_work_completed' && e.payload.kind === 'mill',
    );
    expect(newsEvents).toHaveLength(1);
    expect(newsEvents[0].payload.siteId).toBe(`mill_restore_${NOW}`);
    expect(game.world.news).toHaveLength(1);
  });

  it('old completed restore site (suffix < brokenAt) does not repair newer break', () => {
    const brokenAtValue = 1001;
    const oldRestoreSite = createMillRestoreSite(1000);
    oldRestoreSite.contributions = [{ playerId: 'treasury', name: 'Казна', sticks: 0, stones: 0, gold: 500 }];
    oldRestoreSite.storage.gold = 500;
    oldRestoreSite.status = 'completed';
    oldRestoreSite.progressMs = oldRestoreSite.durationMs;

    const game = makeGame(['mill'], 100, [oldRestoreSite]);
    game.world.mill = { ...game.world.mill, brokenAt: brokenAtValue, brokenBy: 'player_1' };

    addSocialWorkSitesForUnlocked(game, NOW);

    expect(game.world.mill.brokenAt).toBe(brokenAtValue);
    expect(game.world.mill.restoredAt).toBeUndefined();
    expect(
      game.logEvents.filter(
        (e) => e.kind === 'social_work_completed' && e.payload.kind === 'mill',
      ),
    ).toHaveLength(0);
  });

  it('new restore site created after old completed one can repair newer break', () => {
    const brokenAtValue = 2001;
    const oldRestoreSite = createMillRestoreSite(1000);
    oldRestoreSite.contributions = [{ playerId: 'treasury', name: 'Казна', sticks: 0, stones: 0, gold: 500 }];
    oldRestoreSite.storage.gold = 500;
    oldRestoreSite.status = 'completed';
    oldRestoreSite.progressMs = oldRestoreSite.durationMs;

    const newRestoreSite = createMillRestoreSite(NOW);
    newRestoreSite.contributions = [{ playerId: 'treasury', name: 'Казна', sticks: 0, stones: 0, gold: 500 }];
    newRestoreSite.storage.gold = 500;
    newRestoreSite.status = 'completed';
    newRestoreSite.progressMs = newRestoreSite.durationMs;

    const game = makeGame(['mill'], 100, [oldRestoreSite, newRestoreSite]);
    game.world.mill = { ...game.world.mill, brokenAt: brokenAtValue, brokenBy: 'player_1' };

    addSocialWorkSitesForUnlocked(game, NOW);

    expect(game.world.mill.brokenAt).toBeUndefined();
    expect(game.world.mill.restoredAt).toBe(NOW);
    expect(game.world.news).toHaveLength(1);
  });
});

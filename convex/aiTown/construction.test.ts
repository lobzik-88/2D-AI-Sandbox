import {
  CONSTRUCTION_BASE_DURATION_MS,
  houseSiteOrigin,
  MILL_SITE_PROP_TILE_IDS,
  millSitePropPositions,
  TOWN_HALL_BOARD_POS,
  TOWN_HALL_COST,
  TOWN_HALL_RECT,
  TOWN_HALL_SITE_TILES,
  advanceConstructions,
  canContributeToConstruction,
  constructionAcceptedTotals,
  constructionApproachTile,
  constructionCapacityLeft,
  constructionInteractionTiles,
  constructionPercent,
  constructionProgressRatio,
  createTownHallSite,
  depositConstruction,
  depositConstructionTools,
  isCompletedFunctionalSite,
  isConstructionTileBlocked,
  resourceQuotasForCost,
  tickConstruction,
} from './construction';
import { objmap } from '../../data/gentle.js';

const MIN = 60 * 1000;

/** Сдать предметные требования ратуши (3 молотка; владелец, 27.12.2026) — иначе стройка не завершится. */
function deliverTownHallTools(site: ReturnType<typeof createTownHallSite>, now: number) {
  const r = depositConstructionTools(site, { id: 'p:1' }, [{ itemType: 'hammer_1', count: 3 }], now, { hammer_1: 3 });
  expect(r.ok).toBe(true);
}

describe('town hall constants and placement', () => {
  it('has 5000 cost, 3×2 rect at X52-54 Y17-18, and 6 site tiles', () => {
    expect(TOWN_HALL_COST).toBe(5000);
    expect(TOWN_HALL_RECT).toEqual({ x: 52, y: 17, width: 3, height: 2 });
    expect(TOWN_HALL_SITE_TILES.flat()).toEqual([759, 760, 761, 805, 927, 929]);
    expect(TOWN_HALL_BOARD_POS).toEqual({ x: 53, y: 19 });
    // Один набор стройплощадки 3×2 по центру участка дома 4×4.
    expect(houseSiteOrigin({ x: 40, y: 44, width: 4, height: 4 })).toEqual({ x: 40.5, y: 45 });
  });

  it('mill site props at the foot: (5,34) pallet + (5,35) shovel, walkable tiles, not a 3×2 site', () => {
    // social_mill: x=2, y=28, 6×6 → пропсы под подошвой по центру (D5/D6, выбор владельца).
    expect(MILL_SITE_PROP_TILE_IDS).toEqual([760, 927]);
    const props = millSitePropPositions({ x: 2, y: 28, width: 6, height: 6 });
    expect(props).toEqual([
      { x: 5, y: 34, tileId: 760 },
      { x: 5, y: 35, tileId: 927 },
    ]);
    for (const p of props) {
      expect(p.y).toBeGreaterThanOrEqual(28 + 6); // вне контура стройки (под подошвой)
      expect(objmap.every((layer: any) => layer[p.x][p.y] === -1)).toBe(true); // проходимая трава
    }
  });

  it('mill site does not block its 6×6 footprint: quarry (mine) stays reachable from the garden', () => {
    // 24.12.2026: соцстройка мельницы блокировала весь контур 6×6 → отрезала каменоломню.
    const sites = [
      { id: 'social_mill', kind: 'mill', x: 2, y: 28, width: 6, height: 6 },
    ] as any[];
    expect(isConstructionTileBlocked(sites, 5, 29)).toBe(false);
    expect(isConstructionTileBlocked(sites, 4, 30)).toBe(false);
    // Дом/ратуша по-прежнему блокируют свой контур.
    expect(
      isConstructionTileBlocked(
        [{ id: 'h1', kind: 'house', x: 40, y: 44, width: 4, height: 4 }] as any[],
        41,
        45,
      ),
    ).toBe(true);

    // BFS по карте (objmap + контуры строек): огород (16,31) → проходимые тайлы у нод камня (1,39)/(2,39).
    const W = 64;
    const H = 48;
    const walk = (x: number, y: number) =>
      !objmap.some((layer: any) => layer[x][y] !== -1) && !isConstructionTileBlocked(sites, x, y);
    const seen = new Set<number>([31 * W + 16]);
    const stack: [number, number][] = [[16, 31]];
    while (stack.length) {
      const [x, y] = stack.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const key = ny * W + nx;
        if (seen.has(key) || !walk(nx, ny)) continue;
        seen.add(key);
        stack.push([nx, ny]);
      }
    }
    for (const [x, y] of [[0, 39], [1, 40], [2, 40], [3, 39]] as const) {
      expect(seen.has(y * W + x)).toBe(true);
    }
  });

  it('quotas are 125 sticks and 125 stones (25% + 25%)', () => {
    expect(resourceQuotasForCost(5000)).toEqual({ sticks: 125, stones: 125 });
  });

  it('town hall is public: anyone can contribute', () => {
    const site = createTownHallSite();
    expect(site.ownerId).toBeUndefined();
    expect(canContributeToConstruction(site, 'p:1')).toBe(true);
    expect(canContributeToConstruction(site, 'p:2')).toBe(true);
  });

  it('private construction only owner can contribute', () => {
    const site = createTownHallSite();
    site.ownerId = 'p:1';
    expect(canContributeToConstruction(site, 'p:1')).toBe(true);
    expect(canContributeToConstruction(site, 'p:2')).toBe(false);
    const res = depositConstruction(site, { id: 'p:2', name: 'Чужой' }, { gold: 10 }, 1000);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('владелец');
  });

  it('blocks all 6 footprint tiles and nothing outside', () => {
    const site = createTownHallSite();
    const sites = [site];
    for (let x = 52; x <= 54; x++) {
      for (let y = 17; y <= 18; y++) expect(isConstructionTileBlocked(sites, x, y)).toBe(true);
    }
    expect(isConstructionTileBlocked(sites, 51, 17)).toBe(false);
    expect(isConstructionTileBlocked(sites, 55, 18)).toBe(false);
    expect(isConstructionTileBlocked(sites, 53, 16)).toBe(false);
    expect(isConstructionTileBlocked(sites, 53, 19)).toBe(false);
  });

  it('interaction tiles are all 9 tiles around south, west and east (no north)', () => {
    const tiles = constructionInteractionTiles(createTownHallSite());
    expect(tiles).toHaveLength(9);
    const keys = new Set(tiles.map((t) => `${t.x},${t.y}`));
    for (const k of [
      '51,17', '51,18', '51,19',
      '55,17', '55,18', '55,19',
      '52,19', '53,19', '54,19',
    ]) expect(keys.has(k)).toBe(true);
    expect(keys.has('53,16')).toBe(false);
    expect(keys.has('52,16')).toBe(false);
  });
});

describe('depositConstruction — partial acceptance and ledger', () => {
  it('accepts full mixed package 125 sticks + 125 stones + 2260 gold (3 hammers credit 240)', () => {
    const site = createTownHallSite();
    const res = depositConstruction(
      site,
      { id: 'p:1', name: 'Гриша' },
      { sticks: 125, stones: 125, gold: 2500 },
      1_000,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      // 2500 gold offered; 240 is covered by the 3 required hammers, so only 2260 accepted.
      expect(res.accepted).toEqual({ sticks: 125, stones: 125, gold: 2260 });
      expect(res.returned).toEqual({ sticks: 0, stones: 0, gold: 240 });
      expect(res.message).toContain('Принято');
    }
    expect(site.storage).toEqual({ sticks: 125, stones: 125, gold: 2260 });
    expect(constructionCapacityLeft(site)).toBe(0);
    expect(site.startedAt).toBe(1_000);
  });

  it('allows money-only 4760 gold (5000 minus 240 for required hammers)', () => {
    const site = createTownHallSite();
    const res = depositConstruction(site, { id: 'p:1' }, { gold: 5000 }, 1_000);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.returned.gold).toBe(240);
    expect(site.storage.gold).toBe(4760);
    expect(constructionCapacityLeft(site)).toBe(0);
  });

  it('clamps a request above available stock and explains the shortfall', () => {
    const site = createTownHallSite();
    const res = depositConstruction(
      site,
      { id: 'p:2', name: 'Боб' },
      { sticks: 105 },
      1_000,
      { sticks: 40, stones: 0, gold: 0 },
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.accepted).toEqual({ sticks: 40, stones: 0, gold: 0 });
      expect(res.returned).toEqual({ sticks: 0, stones: 0, gold: 0 });
      expect(res.message).toContain('Палок столько нет: просил 105, а у тебя 40 — забрали 40');
      expect(res.message).toContain('Принято: палок 40');
    }
    expect(site.storage.sticks).toBe(40);
    expect(site.contributions[0]).toMatchObject({ playerId: 'p:2', sticks: 40 });
  });

  it('accepts only what fits and returns the rest: 10 left, 12 offered → 10 accepted, 2 returned', () => {
    const site = createTownHallSite();
    // Закрываем всё, кроме 10 золота (2260 максимум: 240 зачтено за 3 молотка).
    expect(depositConstruction(site, { id: 'p:1', name: 'A' }, { sticks: 125, stones: 125, gold: 2250 }, 1_000).ok).toBe(true);
    expect(constructionCapacityLeft(site)).toBe(10);
    const res = depositConstruction(site, { id: 'p:2', name: 'Боб' }, { gold: 12 }, 2_000);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.accepted).toEqual({ sticks: 0, stones: 0, gold: 10 });
      expect(res.returned).toEqual({ sticks: 0, stones: 0, gold: 2 });
      expect(res.message).toMatch(/Принято: золота 10/);
      expect(res.message).toMatch(/Возвращено: золота 2/);
    }
    expect(site.storage.gold).toBe(2260);
    expect(constructionCapacityLeft(site)).toBe(0);
  });

  it('returns extra sticks beyond quota (125 max) without blocking accepted part', () => {
    const site = createTownHallSite();
    const res = depositConstruction(site, { id: 'p:1' }, { sticks: 130 }, 1_000);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.accepted.sticks).toBe(125);
      expect(res.returned.sticks).toBe(5);
      expect(res.message).toContain('палок 5');
    }
    expect(site.storage.sticks).toBe(125);
    expect(constructionCapacityLeft(site)).toBe(3510);
  });

  it('rejects when storage is already full with a clear error', () => {
    const site = createTownHallSite();
    expect(depositConstruction(site, { id: 'p:1' }, { gold: 5000 }, 1_000).ok).toBe(true);
    const res = depositConstruction(site, { id: 'p:2' }, { gold: 1 }, 1_000);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('ждёт предметы');
    expect(site.storage.gold).toBe(4760);
  });

  it('validates bad/empty offers', () => {
    const site = createTownHallSite();
    expect(depositConstruction(site, { id: 'p:1' }, {}, 1_000).ok).toBe(false);
    expect(depositConstruction(site, { id: 'p:1' }, { sticks: -1 }, 1_000).ok).toBe(false);
    expect(depositConstruction(site, { id: 'p:1' }, { gold: 1.5 }, 1_000).ok).toBe(false);
  });

  it('tracks cumulative public contributions by player (accepted only)', () => {
    const site = createTownHallSite();
    depositConstruction(site, { id: 'p:1', name: 'Алиса' }, { sticks: 10, gold: 100 }, 1_000);
    depositConstruction(site, { id: 'p:2', name: 'Боб' }, { stones: 4, gold: 50 }, 2_000);
    depositConstruction(site, { id: 'p:1', name: 'Алиса' }, { sticks: 5 }, 3_000);
    expect(site.contributions).toEqual([
      { playerId: 'p:1', name: 'Алиса', sticks: 15, stones: 0, gold: 100 },
      { playerId: 'p:2', name: 'Боб', sticks: 0, stones: 4, gold: 50 },
    ]);
    expect(constructionAcceptedTotals(site)).toEqual({ sticks: 15, stones: 4, gold: 150 });
  });
});

describe('tickConstruction — 30 min money, 22.5 min full resources, 26.25 min one resource', () => {
  const NOW = 10_000_000;

  it('does nothing with empty storage and pauses without accumulating time', () => {
    const site = createTownHallSite();
    tickConstruction(site, NOW);
    tickConstruction(site, NOW + 60 * MIN);
    expect(site.progressMs).toBe(0);
    depositConstruction(site, { id: 'p:1' }, { gold: 100 }, NOW + 60 * MIN);
    // Депозит не должен получить прогресс за час простоя.
    tickConstruction(site, NOW + 60 * MIN + 1_000);
    expect(site.progressMs).toBeLessThan(1000);
    expect(site.progressMs).toBeGreaterThan(0);
  });

  it('money-only 5000 finishes in exactly 30 minutes; 15 minutes = 50%', () => {
    const site = createTownHallSite();
    deliverTownHallTools(site, NOW);
    depositConstruction(site, { id: 'p:1' }, { gold: 5000 }, NOW);
    tickConstruction(site, NOW + 15 * MIN);
    expect(constructionProgressRatio(site)).toBeCloseTo(0.5, 3);
    expect(site.status).toBe('building');
    tickConstruction(site, NOW + 30 * MIN + 1000);
    expect(site.progressMs).toBe(CONSTRUCTION_BASE_DURATION_MS);
    expect(constructionPercent(site)).toBe(100);
    expect(site.status).toBe('completed');
    expect(site.completedAt).toBe(NOW + 30 * MIN + 1000);
    expect(site.storage.gold).toBe(0);
  });

  it('resources only: 125+125 fill 2500/4760 of payable cost, then stop without money', () => {
    const site = createTownHallSite();
    depositConstruction(site, { id: 'p:1' }, { sticks: 125, stones: 125 }, NOW);
    const resourceTime = (2500 / 4760) * 15 * MIN;
    tickConstruction(site, NOW + resourceTime + 2000);
    expect(constructionProgressRatio(site)).toBeCloseTo(2500 / 4760, 6);
    expect(site.storage).toEqual({ sticks: 0, stones: 0, gold: 0 });
    tickConstruction(site, NOW + 60 * MIN);
    expect(constructionProgressRatio(site)).toBeCloseTo(2500 / 4760, 6);
    expect(site.status).toBe('building');
  });

  it('full package finishes in ~22.12 min: resources 2500 + gold 2260 over payable 4760', () => {
    const site = createTownHallSite();
    deliverTownHallTools(site, NOW);
    depositConstruction(site, { id: 'p:1' }, { sticks: 125, stones: 125, gold: 2500 }, NOW);
    const resourceTime = (2500 / 4760) * 15 * MIN;
    const totalTime = ((2500 / 2) + 2260) / 4760 * 30 * MIN;
    tickConstruction(site, NOW + resourceTime + 2000);
    expect(constructionProgressRatio(site)).toBeCloseTo(2500 / 4760, 2);
    expect(site.storage.sticks).toBe(0);
    expect(site.storage.stones).toBe(0);
    expect(site.storage.gold).toBeGreaterThanOrEqual(2250);
    expect(site.storage.gold).toBeLessThanOrEqual(2260);
    tickConstruction(site, NOW + totalTime + 2000);
    expect(constructionPercent(site)).toBe(100);
    expect(site.status).toBe('completed');
    expect(Math.abs((site.completedAt! - NOW) - totalTime)).toBeLessThan(3000);
    expect(site.storage.gold).toBe(0);
  });

  it('one resource type: 125 sticks + 3510 gold finishes in ~26.06 min', () => {
    const site = createTownHallSite();
    deliverTownHallTools(site, NOW);
    // Сначала палки (1250), затем деньги: 1250 + 3510 = 4760.
    depositConstruction(site, { id: 'p:1' }, { sticks: 125, gold: 3750 }, NOW);
    const stickTime = (1250 / 4760) * 15 * MIN;
    const totalTime = ((1250 / 2) + 3510) / 4760 * 30 * MIN;
    tickConstruction(site, NOW + stickTime + 2000);
    expect(constructionProgressRatio(site)).toBeCloseTo(1250 / 4760, 2);
    tickConstruction(site, NOW + totalTime + 2000);
    expect(site.progressMs).toBe(CONSTRUCTION_BASE_DURATION_MS);
    expect(site.status).toBe('completed');
    expect(Math.abs((site.completedAt! - NOW) - totalTime)).toBeLessThan(3000);
  });

  it('не залипает на 99% с 1 золотым: последний золотой доедается при дробном остатке прогресса', () => {
    const site = createTownHallSite();
    deliverTownHallTools(site, NOW);
    site.storage = { sticks: 0, stones: 0, gold: 1 };
    site.progressMs = site.durationMs - 100; // меньше стоимости одного золотого (378 мс)
    site.lastTickAt = NOW;
    site.carryMs = 0;
    tickConstruction(site, NOW + 1000);
    expect(site.status).toBe('completed');
    expect(site.progressMs).toBe(site.durationMs);
    expect(site.storage.gold).toBe(0);
  });

  it('money deposited first starts the timer, later resources preempt remaining money', () => {
    const site = createTownHallSite();
    depositConstruction(site, { id: 'p:1' }, { gold: 500 }, NOW);
    tickConstruction(site, NOW + 3 * MIN);
    // 3 минуты из 30 = 10% прогресса; 500 золота ещё не всё израсходовано (остаток 24).
    expect(constructionProgressRatio(site)).toBeCloseTo(0.1, 3);
    expect(site.storage.gold).toBe(25);
    const res = depositConstruction(site, { id: 'p:2' }, { sticks: 125, stones: 125 }, NOW + 3 * MIN);
    expect(res.ok).toBe(true);
    // Ресурсы (2× быстрее) добавляют 50% за 7.5 мин.
    tickConstruction(site, NOW + 3 * MIN + 7.5 * MIN);
    expect(constructionProgressRatio(site)).toBeCloseTo(0.6, 3);
    expect(site.storage.gold).toBe(25);
    // Дорабатываем остаток ресурсов (0.378 мин) и 24 золота (0.151 мин): всего 3000/4760.
    const totalTime = (3 * MIN) + ((2500 / 2) + 25) / 4760 * 30 * MIN;
    tickConstruction(site, NOW + totalTime + 2000);
    expect(constructionProgressRatio(site)).toBeCloseTo(3000 / 4760, 3);
    expect(site.storage.gold).toBe(0);
  });

  it('advanceConstructions ticks all sites and handles sub-tick carry without losing time', () => {
    const site = createTownHallSite();
    deliverTownHallTools(site, NOW);
    depositConstruction(site, { id: 'p:1' }, { gold: 5000 }, NOW);
    // 16-мс тики: через 30 минут должно быть 100% без дрейфа.
    for (let t = NOW + 16; t <= NOW + 30 * MIN; t += 16) tickConstruction(site, t);
    tickConstruction(site, NOW + 30 * MIN + 1000);
    expect(site.status).toBe('completed');
    expect(site.progressMs).toBe(CONSTRUCTION_BASE_DURATION_MS);

    const s2 = createTownHallSite();
    depositConstruction(s2, { id: 'p:1' }, { gold: 5000 }, NOW);
    advanceConstructions([s2], NOW + 1_000);
    expect(s2.progressMs).toBeGreaterThan(0);
  });

  it('paused gap does not add progress after storage ran out', () => {
    const site = createTownHallSite();
    depositConstruction(site, { id: 'p:1' }, { gold: 100 }, NOW); // 100 золота = 36 000 мс = 2%
    tickConstruction(site, NOW + 36_000);
    expect(constructionProgressRatio(site)).toBeCloseTo(0.02, 2);
    tickConstruction(site, NOW + 10 * MIN);
    expect(constructionProgressRatio(site)).toBeCloseTo(0.02, 2);
    depositConstruction(site, { id: 'p:1' }, { gold: 100 }, NOW + 10 * MIN);
    tickConstruction(site, NOW + 10 * MIN + 36_000);
    expect(constructionProgressRatio(site)).toBeCloseTo(0.04, 2);
  });

  it('completed site rejects further deposits and ticks', () => {
    const site = createTownHallSite();
    deliverTownHallTools(site, NOW);
    depositConstruction(site, { id: 'p:1' }, { gold: 5000 }, NOW);
    tickConstruction(site, NOW + 30 * MIN + 1000);
    expect(site.status).toBe('completed');
    const res = depositConstruction(site, { id: 'p:1' }, { gold: 1 }, NOW + 31 * MIN);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('завершено');
    tickConstruction(site, NOW + 40 * MIN);
    expect(site.completedAt).toBe(NOW + 30 * MIN + 1000);
  });
});

describe('constructionApproachTile', () => {
  it('ведёт к ближайшему свободному тайлу кольца и обходит доску, пока она есть', () => {
    const site = createTownHallSite();
    // Пока стройка идёт, доска (53,19) занята — даже если она ближе всего.
    const nearBoard = constructionApproachTile(site, { x: 53, y: 20 }, false);
    expect(nearBoard).not.toEqual({ x: 53, y: 19 });
    expect(constructionInteractionTiles(site)).toContainEqual(nearBoard);
    // После завершения доски нет — (53,19) свободен и выбирается как ближайший.
    expect(constructionApproachTile(site, { x: 53, y: 20 }, true)).toEqual({ x: 53, y: 19 });
    // Дом в другом месте: доска ратуши не влияет.
    const house = { ...site, x: 10, y: 10, width: 2, height: 2 };
    expect(constructionApproachTile(house, { x: 10, y: 13 })).toEqual({ x: 10, y: 12 });
  });
});

describe('isCompletedFunctionalSite: достроенные доска/мельница — уже не стройка', () => {
  it('building доска/мельница — стройка (false), completed — функциональный объект (true)', () => {
    expect(isCompletedFunctionalSite({ kind: 'board', status: 'building' })).toBe(false);
    expect(isCompletedFunctionalSite({ kind: 'board', status: 'completed' })).toBe(true);
    expect(isCompletedFunctionalSite({ kind: 'mill', status: 'building' })).toBe(false);
    expect(isCompletedFunctionalSite({ kind: 'mill', status: 'completed' })).toBe(true);
  });
  it('ратуша и дом остаются интерактивной панелью после завершения (false)', () => {
    expect(isCompletedFunctionalSite({ kind: 'town_hall', status: 'completed' })).toBe(false);
    expect(isCompletedFunctionalSite({ kind: 'house', status: 'completed' })).toBe(false);
    expect(isCompletedFunctionalSite({ kind: 'house', status: 'building' })).toBe(false);
  });
});

describe('depositConstruction: понятное сообщение при исчерпанной квоте (26.12.2026)', () => {
  it('палки не приняты из-за квоты — сообщение говорит про квоту и что ещё нужно стройке', () => {
    const site = createTownHallSite();
    expect(depositConstruction(site, { id: 'p:1' }, { sticks: 125 }, 1_000).ok).toBe(true);
    const res = depositConstruction(site, { id: 'p:2' }, { sticks: 10 }, 2_000);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('Палки не приняты: квота палок уже набрана (125 из 125)');
      expect(res.error).toContain('Стройке ещё нужно: камни (до 125 шт.), золото (до 3510)');
      expect(res.error).not.toContain('не хватает места');
    }
    expect(site.storage.sticks).toBe(125);
  });

  it('палки не приняты, но камни из той же заявки приняты — возврат с пояснением про квоту', () => {
    const site = createTownHallSite();
    expect(depositConstruction(site, { id: 'p:1' }, { sticks: 125 }, 1_000).ok).toBe(true);
    const res = depositConstruction(site, { id: 'p:2' }, { sticks: 5, stones: 3 }, 2_000);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.accepted).toEqual({ sticks: 0, stones: 3, gold: 0 });
      expect(res.returned).toEqual({ sticks: 5, stones: 0, gold: 0 });
      expect(res.message).toMatch(/Возвращено: палок 5 — квота палок уже набрана \(125 из 125\)/);
    }
  });
});

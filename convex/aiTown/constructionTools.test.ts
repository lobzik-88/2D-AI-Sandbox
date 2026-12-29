import { Player } from './player';
import {
  createTownHallSite,
  depositConstruction,
  depositConstructionTools,
  tickConstruction,
  constructionToolsStatus,
  constructionToolsSatisfied,
  constructionToolsMissingText,
  isConstructionCompleted,
  constructionCapacityLeft,
  constructionPayableValue,
  constructionToolsValue,
} from './construction';
import { SOCIAL_WORKS, createSocialWorkSite, socialWorkSitesForMechanic } from './socialWorks';
import { buildPerception } from './perception';
import { WorldMap } from './worldMap';
import { validateAgentActions } from './agentActions';
import { buildSystemPrompt } from './agentPrompt';

const MIN = 60 * 1000;
const NOW = 1_000_000;

const map = new WorldMap({
  width: 64, height: 48, tileSetUrl: 't.png', tileSetDimX: 1440, tileSetDimY: 1024, tileDim: 32,
  bgTiles: [], objectTiles: [], animatedSprites: [], zones: [],
});

describe('предметные требования стройки (владелец, 27.12.2026): молотки/ножи/верёвки', () => {
  it('ратуше нужно 3 молотка (hammer_1 или hammer_2)', () => {
    const site = createTownHallSite();
    expect(site.toolsRequired).toEqual([{ label: 'молоток', itemTypes: ['hammer_1', 'hammer_2'], count: 3 }]);
    expect(site.toolsDelivered).toEqual({});
    expect(constructionToolsStatus(site)).toEqual([
      { label: 'молоток', itemTypes: ['hammer_1', 'hammer_2'], need: 3, have: 0 },
    ]);
    expect(constructionToolsSatisfied(site)).toBe(false);
    expect(constructionToolsMissingText(site)).toBe('молоток 0 из 3');
  });

  it('ратуша на 100% без молотков НЕ завершается; после сдачи молотков — завершается', () => {
    const site = createTownHallSite();
    depositConstruction(site, { id: 'p:1' }, { gold: 5000 }, NOW);
    tickConstruction(site, NOW + 30 * MIN + 1000);
    expect(site.progressMs).toBe(site.durationMs);
    expect(site.status).toBe('building'); // ждёт предметы
    expect(isConstructionCompleted(site)).toBe(false);

    // два молотка сданы — ещё не всё
    const r1 = depositConstructionTools(site, { id: 'p:2' }, [{ itemType: 'hammer_1', count: 2 }], NOW + 31 * MIN, { hammer_1: 2 });
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.accepted).toEqual([{ itemType: 'hammer_1', count: 2 }]);
      expect(r1.message).toContain('Стройке ещё нужны: молоток 2 из 3');
    }
    expect(site.status).toBe('building');

    // третий (второго грейда — тоже молоток) — стройка завершается
    const r2 = depositConstructionTools(site, { id: 'p:3' }, [{ itemType: 'hammer_2', count: 1 }], NOW + 32 * MIN, { hammer_2: 1 });
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.message).toContain('стройка завершена');
    expect(site.status).toBe('completed');
    expect(site.completedAt).toBe(NOW + 32 * MIN);
    expect(constructionToolsMissingText(site)).toBe('');
    // повторно — уже нельзя
    const r3 = depositConstructionTools(site, { id: 'p:4' }, [{ itemType: 'hammer_1', count: 1 }], NOW + 33 * MIN, { hammer_1: 1 });
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.error).toContain('завершено');
  });

  it('стройка, обеспеченная деньгами, но без предметов, отвергает лишние деньги и говорит чего ждёт', () => {
    const site = createTownHallSite();
    depositConstruction(site, { id: 'p:1' }, { gold: 5000 }, NOW);
    const res = depositConstruction(site, { id: 'p:2' }, { gold: 1 }, NOW);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('ждёт предметы: молоток 0 из 3');
  });

  it('не тот предмет — отказ; больше, чем нужно, не берём; нет в инвентаре — отказ', () => {
    const site = createTownHallSite();
    const wrong = depositConstructionTools(site, { id: 'p:1' }, [{ itemType: 'rope', count: 1 }], NOW, { rope: 1 });
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error).toContain('нужно другое');

    const over = depositConstructionTools(site, { id: 'p:1' }, [{ itemType: 'hammer_1', count: 5 }], NOW, { hammer_1: 5 });
    expect(over.ok).toBe(true);
    if (over.ok) expect(over.accepted).toEqual([{ itemType: 'hammer_1', count: 3 }]);
    expect(constructionToolsSatisfied(site)).toBe(true);

    const empty = depositConstructionTools(createTownHallSite(), { id: 'p:1' }, [{ itemType: 'hammer_1', count: 1 }], NOW, {});
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain('нет в инвентаре');
  });

  it('требуемые предметы входят в цену и вычитаются из золотой/ресурсной части', () => {
    const hall = createTownHallSite();
    expect(constructionToolsValue(hall)).toBe(240); // 3 × hammer_1(80)
    expect(constructionPayableValue(hall)).toBe(4760);
    expect(constructionCapacityLeft(hall)).toBe(4760);

    const board = createSocialWorkSite(SOCIAL_WORKS[0]);
    expect(constructionToolsValue(board)).toBe(40); // knife_1(40)
    expect(constructionPayableValue(board)).toBe(460);

    const mill = createSocialWorkSite(SOCIAL_WORKS[2]);
    expect(constructionToolsValue(mill)).toBe(150); // 5 × rope(30)
    expect(constructionPayableValue(mill)).toBe(2350);
  });

  it('журнал вкладов хранит сданные предметы за игроком', () => {
    const site = createTownHallSite();
    depositConstructionTools(site, { id: 'p:6', name: 'М. Купер' }, [{ itemType: 'hammer_1', count: 2 }], NOW, { hammer_1: 2 });
    const contrib = site.contributions.find((c) => c.playerId === 'p:6');
    expect(contrib).toMatchObject({ name: 'М. Купер', sticks: 0, stones: 0, gold: 0, tools: { hammer_1: 2 } });
  });

  it('общественные стройки: доскам нужен нож (1), мельнице — 5 верёвок', () => {
    const boards = socialWorkSitesForMechanic('boards');
    expect(boards.length).toBe(2);
    for (const b of boards) expect(b.toolsRequired).toEqual([{ label: 'нож', itemTypes: ['stone_knife_1', 'stone_knife_2'], count: 1 }]);
    const mill = socialWorkSitesForMechanic('mill')[0];
    expect(mill.toolsRequired).toEqual([{ label: 'верёвка', itemTypes: ['rope'], count: 5 }]);

    const boardSite = createSocialWorkSite(boards[0]);
    expect(boardSite.toolsDelivered).toEqual({});
    const okKnife = depositConstructionTools(boardSite, { id: 'p:1' }, [{ itemType: 'stone_knife_1', count: 1 }], NOW, { stone_knife_1: 1 });
    expect(okKnife.ok).toBe(true);
    expect(constructionToolsSatisfied(boardSite)).toBe(true);

    const millSite = createSocialWorkSite(mill);
    const r = depositConstructionTools(millSite, { id: 'p:1' }, [{ itemType: 'rope', count: 3 }], NOW, { rope: 3 });
    expect(r.ok).toBe(true);
    expect(constructionToolsMissingText(millSite)).toBe('верёвка 3 из 5');

    // у стройки без требований (старые/частные) предметы не принимаются
    const plain: any = { ...createTownHallSite() };
    delete plain.toolsRequired;
    delete plain.toolsDelivered;
    const noReq = depositConstructionTools(plain, { id: 'p:1' }, [{ itemType: 'hammer_1', count: 1 }], NOW, { hammer_1: 1 });
    expect(noReq.ok).toBe(false);
    if (!noReq.ok) expect(noReq.error).toContain('не принимает предметы');
    expect(SOCIAL_WORKS.length).toBe(3);
  });

  it('снимок и промпт сообщают про toolsStatus; build_deposit c items валидируется', () => {
    const site = createTownHallSite();
    const self = new Player({ id: 'p:1', lastInput: 0, position: { x: 52.5, y: 19.5 }, facing: { dx: 1, dy: 0 }, speed: 0, gold: 0 });
    self.inventory[0] = { itemType: 'hammer_1', count: 1 };
    const r = buildPerception({ map, players: [self], items: [], selfId: 'p:1', constructions: [site] });
    const c = r.constructions![0];
    expect(c.toolsStatus).toEqual([{ label: 'молоток', itemTypes: ['hammer_1', 'hammer_2'], need: 3, have: 0 }]);
    const lm = r.landmarks.find((l) => l.kind === 'construction');
    expect(lm?.description).toContain('Нужно сдать предметы: молоток 0 из 3');
    const prompt = buildSystemPrompt(r);
    expect(prompt).toContain('toolsStatus');
    expect(prompt).toContain('"items"');

    const ok = validateAgentActions([{ type: 'build_deposit', siteId: 'town_hall', items: [{ itemType: 'hammer_1', count: 1 }] }] as any, r);
    expect(ok.valid).toHaveLength(1);
    expect(ok.rejected).toHaveLength(0);

    const wrong = validateAgentActions([{ type: 'build_deposit', siteId: 'town_hall', items: [{ itemType: 'rope', count: 1 }] }] as any, r);
    expect(wrong.valid).toHaveLength(0);
  });
  it('объявление о стройке (статичная доска у ратуши) видно агентам в boards[].staticText', () => {
    const site = createTownHallSite();
    const self = new Player({ id: 'p:1', lastInput: 0, position: { x: 52.5, y: 19.5 }, facing: { dx: 1, dy: 0 }, speed: 0, gold: 0 });
    const r = buildPerception({ map, players: [self], items: [], selfId: 'p:1', constructions: [site] });
    const th = (r.boards ?? []).find((b) => b.id === 'board:town_hall');
    expect(th).toBeDefined();
    expect(th?.staticText).toContain('После завершения строительства');
    expect(th?.staticText).toContain('земельный участок');
    expect(th?.notes).toEqual([]);
    const prompt = buildSystemPrompt(r);
    expect(prompt).toContain('staticText');
  });
});

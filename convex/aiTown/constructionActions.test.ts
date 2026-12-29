import { Player } from './player';
import { itemInputs } from './itemInputs';
import { createTownHallSite, depositConstruction, tickConstruction, constructionPercent, type ConstructionSite } from './construction';
import { buildPerception } from './perception';
import { WorldMap } from './worldMap';
import { parseAgentActions, validateAgentActions } from './agentActions';
import { buildSystemPrompt } from './agentPrompt';
import { approachForAction } from './agentApproach';
import { ALL_BOARDS, STATIC_BOARDS, boardActiveTiles, boardAtOrActiveTile, boardsFor, isOnBoardActiveTile, isStaticBoardTileBlocked, isTownHallCompleted, CONSTRUCTION_BOARD_TEXT } from './board';

const buildDeposit = (itemInputs as any).buildDeposit;

function makeGame(playerPos = { x: 52.5, y: 19.5 }, site?: ConstructionSite) {
  const player = new Player({
    id: 'p:1',
    lastInput: 0,
    position: playerPos,
    facing: { dx: 1, dy: 0 },
    speed: 0,
    gold: 100,
  });
  player.inventory[0] = { itemType: 'stick', count: 3 };
  player.inventory[1] = { itemType: 'stone', count: 2 };
  const s = site ?? createTownHallSite();
  const players = new Map([[player.id, player]]);
  const logEvents: any[] = [];
  return {
    world: {
      players,
      items: [],
      objects: [],
      shops: [],
      trades: [],
      plots: [],
      nodes: [],
      notes: [],
      constructions: [s],
    },
    worldMap: { getZoneAt: () => undefined },
    allocId: () => 'i:99',
    playerDescriptions: new Map([['p:1', { name: 'Гриша' }]]),
    logEvent: (t: number, actor: string, kind: string, payload: any) => logEvents.push({ t, actor, kind, payload }),
    logEvents,
    _site: s,
    _player: player,
  };
}

describe('itemInputs.buildDeposit', () => {
  it('accepts a contribution from a ring tile, deducts only accepted items and logs the event', () => {
    const game = makeGame();
    const site = game._site;
    const res = buildDeposit.handler(game, 10000, { playerId: 'p:1', siteId: 'town_hall', sticks: 3, stones: 2, gold: 100 });
    expect(res).toBeNull();
    expect(site.storage).toEqual({ sticks: 3, stones: 2, gold: 100 });
    expect(game._player.inventory.filter((c: any) => c?.itemType === 'stick')).toHaveLength(0);
    expect(game._player.inventory.filter((c: any) => c?.itemType === 'stone')).toHaveLength(0);
    expect(game._player.gold).toBe(0);
    expect(site.contributions[0]).toMatchObject({ playerId: 'p:1', name: 'Гриша', sticks: 3, stones: 2, gold: 100 });
    expect(game._player.activity?.emoji).toBe('🏗');
    expect(game.logEvents[0].kind).toBe('build_deposit');
    // 10% золота вклада уходит в казну (100 золота → 10).
    expect((game.world as any).council.gold).toBe(10);
    expect(game.logEvents[1].kind).toBe('treasury');
    expect(game.logEvents[1].payload.source).toBe('construction_gold_tax');
    expect(game.logEvents[1].payload.amount).toBe(10);
  });

  it('сдаёт молоток из рук (экипированный), пишет вклад в журнал и снимает из руки', () => {
    const game = makeGame();
    const site = game._site;
    game._player.equipment = { rightHand: 'hammer_1' };
    const res = buildDeposit.handler(game, 10000, {
      playerId: 'p:1',
      siteId: 'town_hall',
      items: [{ itemType: 'hammer_1', count: 1 }],
    });
    expect(res).toBeNull();
    expect(site.toolsDelivered).toEqual({ hammer_1: 1 });
    expect(game._player.equipment.rightHand).toBeUndefined();
    const contrib = site.contributions.find((c) => c.playerId === 'p:1');
    expect(contrib?.tools).toEqual({ hammer_1: 1 });
    expect(game.logEvents.some((e) => e.kind === 'build_deposit_tools')).toBe(true);
  });

  it('10% только с золота, накопительно; палки/камни не облагаются', () => {
    const game = makeGame();
    const site = game._site;
    game._player.gold = 1000;
    // 100 золота → 10 в казну
    buildDeposit.handler(game, 10000, { playerId: 'p:1', siteId: 'town_hall', gold: 100 });
    expect((game.world as any).council.gold).toBe(10);
    // ещё 50 → всего 150, 10% = 15, доплата 5
    buildDeposit.handler(game, 11000, { playerId: 'p:1', siteId: 'town_hall', gold: 50 });
    expect((game.world as any).council.gold).toBe(15);
    // только палки/камни — казна не растёт
    buildDeposit.handler(game, 12000, { playerId: 'p:1', siteId: 'town_hall', sticks: 3, stones: 2 });
    expect((game.world as any).council.gold).toBe(15);
  });

  it('returns excess instead of deducting it: fills to quota and keeps the rest in the pocket', () => {
    const game = makeGame();
    const site = game._site;
    // Заполняем склад так, чтобы до конца осталось 10 золота (палки и камни уже внесены).
    depositConstruction(site, { id: 'p:2' }, { sticks: 125, stones: 125, gold: 2250 }, 1000);
    expect(site.storage.gold).toBe(2250);
    game._player.gold = 12;
    const res = buildDeposit.handler(game, 2000, { playerId: 'p:1', siteId: 'town_hall', sticks: 3, stones: 2, gold: 12 });
    expect(res).toBeNull();
    // Принято только 10 золота, 2 остались в кошельке; палки/камни не приняты (квоты уже полны) и остались в кармане.
    expect(game._player.gold).toBe(2);
    expect(game._player.inventory.filter((c: any) => c?.itemType === 'stick')[0]?.count).toBe(3);
    expect(game._player.inventory.filter((c: any) => c?.itemType === 'stone')[0]?.count).toBe(2);
    expect(site.storage.gold).toBe(2260);
    expect(game._player.activity?.description).toContain('Принято: золота 10');
    expect(game._player.activity?.description).toContain('Возвращено: палок 3, камней 2, золота 2');
  });

  it('throws when player is not on the ring or offers nothing; clamps a request above stock and reports it', () => {
    const gameFar = makeGame({ x: 5.5, y: 5.5 });
    expect(() => buildDeposit.handler(gameFar, 1000, { playerId: 'p:1', siteId: 'town_hall', sticks: 1 }))
      .toThrow('Подойди к стройплощадке');
    const game = makeGame();
    expect(() => buildDeposit.handler(game, 1000, { playerId: 'p:1', siteId: 'town_hall' }))
      .toThrow('Нечего вносить');
    // «Хочет отдать 105, когда у него 40»: забираем 40 и пишем, что столько нет.
    expect(buildDeposit.handler(game, 1000, { playerId: 'p:1', siteId: 'town_hall', sticks: 5 })).toBeNull();
    expect(game._site.storage.sticks).toBe(3);
    expect(game._player.activity?.description).toContain('Палок столько нет: просил 5, а у тебя 3 — забрали 3');
    expect(game._player.activity?.description).toContain('Принято: палок 3');

    const game2 = makeGame();
    expect(buildDeposit.handler(game2, 1000, { playerId: 'p:1', siteId: 'town_hall', gold: 101 })).toBeNull();
    expect(game2._player.gold).toBe(0);
    expect(game2._player.activity?.description).toContain('Золота столько нет: просил 101, а у тебя 100 — забрали 100');
    expect(game2._player.activity?.description).toContain('Принято: золота 100');
  });

  it('rejects private site for non-owner and forbids completed sites', () => {
    const site = createTownHallSite();
    site.ownerId = 'p:2';
    const game = makeGame({ x: 52.5, y: 19.5 }, site);
    expect(() => buildDeposit.handler(game, 1000, { playerId: 'p:1', siteId: 'town_hall', sticks: 1 }))
      .toThrow('владелец');

    const done = createTownHallSite();
    done.status = 'completed';
    done.progressMs = done.durationMs;
    const g2 = makeGame({ x: 52.5, y: 19.5 }, done);
    expect(() => buildDeposit.handler(g2, 1000, { playerId: 'p:1', siteId: 'town_hall', sticks: 1 }))
      .toThrow('завершено');
  });
});

describe('boards: 5 active tiles + static town hall board', () => {
  it('every board has exactly the 5 active tiles: left, right and three below', () => {
    for (const b of ALL_BOARDS) {
      const tiles = boardActiveTiles(b);
      expect(tiles).toHaveLength(5);
      expect(tiles).toEqual([
        { x: b.x - 1, y: b.y }, { x: b.x + 1, y: b.y },
        { x: b.x - 1, y: b.y + 1 }, { x: b.x, y: b.y + 1 }, { x: b.x + 1, y: b.y + 1 },
      ]);
      for (const t of tiles) {
        expect(boardAtOrActiveTile(t.x, t.y)?.board.id).toBe(b.id);
        expect(boardAtOrActiveTile(t.x, t.y)?.kind).toBe('active');
      }
      expect(isOnBoardActiveTile({ x: b.x + 0.5, y: b.y + 0.5 }, b)).toBe(false);
      expect(isOnBoardActiveTile({ x: b.x + 0.5, y: b.y + 1.5 }, b)).toBe(true);
    }
  });

  it('static board is at (53,19) in front of the site, read-only, not in interactive BOARD_POSITIONS', () => {
    expect(STATIC_BOARDS).toHaveLength(1);
    const b = STATIC_BOARDS[0];
    expect(b.x).toBe(53);
    expect(b.y).toBe(19);
    expect(b.staticText).toBe(CONSTRUCTION_BOARD_TEXT);
    expect(boardAtOrActiveTile(53, 19)).toEqual({ board: b, kind: 'board' });
    expect(isStaticBoardTileBlocked(53, 19)).toBe(true);
    expect(isStaticBoardTileBlocked(52, 19)).toBe(false);
    // После постройки ратуши доска у стройки исчезает: клетка свободна, кликов/досок нет.
    expect(isTownHallCompleted([{ id: 'town_hall', status: 'completed' }])).toBe(true);
    expect(boardsFor(true).map((x) => x.id)).toEqual(['board:0', 'board:1']);
    expect(boardAtOrActiveTile(53, 19, true)).toBeUndefined();
    expect(boardAtOrActiveTile(53, 20, true)).toBeUndefined();
    expect(isStaticBoardTileBlocked(53, 19, true)).toBe(false);
    expect(b.staticText).toContain('городской ратуши');
    expect(b.staticText).toContain('купить земельный участок');
  });
});

describe('perception + AI: construction site data and build_deposit', () => {
  const map = new WorldMap({
    width: 64, height: 48, tileSetUrl: 't.png', tileSetDimX: 1440, tileSetDimY: 1024, tileDim: 32,
    bgTiles: [], objectTiles: [], animatedSprites: [], zones: [],
  });

  it('exposes constructions[] and a construction landmark with a walkable center', () => {
    const self = new Player({ id: 'p:1', lastInput: 0, position: { x: 52.5, y: 19.5 }, facing: { dx: 1, dy: 0 }, speed: 0, gold: 0 });
    const site = createTownHallSite();
    const r = buildPerception({ map, players: [self], items: [], selfId: 'p:1', constructions: [site] });
    expect(r.constructions).toHaveLength(1);
    expect(r.constructions![0]).toMatchObject({ id: 'town_hall', status: 'building', progressPct: 0, canContribute: true, inReach: true });
    expect(r.constructions![0].remainingValue).toBe(4760);
    expect(r.constructions![0].canStillContribute).toEqual({ sticks: 125, stones: 125 });
    expect(r.constructions![0].spent).toEqual({ sticks: 0, stones: 0, gold: 0 });
    expect(r.constructions![0].spentValue).toBe(0);
    expect(r.constructions![0].contributions).toEqual([]);
    const lm = r.landmarks.find((l) => l.kind === 'construction');
    expect(lm?.id).toBe('construction_town_hall');
    expect(lm?.bounds).toEqual({ x: 52, y: 17, width: 3, height: 2 });
    expect(lm?.center).toEqual({ x: 52, y: 19 });
    expect(lm?.description).toContain('build_deposit');
  });

  it('contributions are a public ranked journal (leader first, values, isSelf)', () => {
    const self = new Player({ id: 'p:8', lastInput: 0, position: { x: 52.5, y: 19.5 }, facing: { dx: 1, dy: 0 }, speed: 0, gold: 0 });
    const site = createTownHallSite();
    depositConstruction(site, { id: 'p:1', name: 'Гриша' }, { gold: 1000 }, 1000);
    depositConstruction(site, { id: 'p:2', name: 'Боб' }, { stones: 16 }, 1000);
    depositConstruction(site, { id: 'p:8', name: 'Пит' }, { sticks: 14, stones: 5 }, 1000);
    const r = buildPerception({ map, players: [self], items: [], selfId: 'p:8', constructions: [site] });
    expect(r.constructions![0].contributions).toEqual([
      { playerId: 'p:1', name: 'Гриша', sticks: 0, stones: 0, gold: 1000, value: 1000, rank: 1, isSelf: false },
      { playerId: 'p:8', name: 'Пит', sticks: 14, stones: 5, gold: 0, value: 190, rank: 2, isSelf: true },
      { playerId: 'p:2', name: 'Боб', sticks: 0, stones: 16, gold: 0, value: 160, rank: 3, isSelf: false },
    ]);
  });

  it('Гриша 1000 золота — вклад, а не «пожирание»: spent/spentValue показывают, куда ушло золото', () => {
    const site = createTownHallSite();
    depositConstruction(site, { id: 'p:1', name: 'Гриша' }, { gold: 1000 }, 1000);
    tickConstruction(site, 1000);
    tickConstruction(site, 1000 + 378_200); // 1000 золота = 21% от payable 4760
    const self = new Player({ id: 'p:10', lastInput: 0, position: { x: 2.5, y: 39.5 }, facing: { dx: 1, dy: 0 }, speed: 0, gold: 27 });
    const r = buildPerception({ map, players: [self], items: [], selfId: 'p:10', constructions: [site] });
    const c = r.constructions![0];
    expect(c.progressPct).toBe(21);
    expect(c.accepted).toEqual({ sticks: 0, stones: 0, gold: 1000 });
    expect(c.storage).toEqual({ sticks: 0, stones: 0, gold: 0 });
    expect(c.spent).toEqual({ sticks: 0, stones: 0, gold: 1000 });
    expect(c.spentValue).toBe(1000);
    expect(c.remainingValue).toBe(3760);
    expect(c.contributions![0]).toMatchObject({ name: 'Гриша', gold: 1000, rank: 1, value: 1000 });
    const prompt = buildSystemPrompt(r);
    expect(prompt).toContain('кто сколько ДАЛ стройке');
    expect(prompt).toContain('storage=0 при progress>0 — это нормально');
    expect(prompt).toContain('remainingValue');
    expect(prompt).toContain('canStillContribute');
    expect(prompt).not.toContain('need {sticks, stones, gold}');
  });

  it('завершённая стройка закрыта для вкладов: need=0, canContribute=false, в промпте нет build_deposit', () => {
    const site = createTownHallSite();
    site.status = 'completed';
    site.progressMs = site.durationMs;
    const self = new Player({ id: 'p:1', lastInput: 0, position: { x: 52.5, y: 19.5 }, facing: { dx: 1, dy: 0 }, speed: 0, gold: 0 });
    const r = buildPerception({ map, players: [self], items: [], selfId: 'p:1', constructions: [site] });
    expect(r.constructions![0].status).toBe('completed');
    expect(r.constructions![0].remainingValue).toBe(0);
    expect(r.constructions![0].canStillContribute).toEqual({ sticks: 0, stones: 0 });
    expect(r.constructions![0].canContribute).toBe(false);
    const prompt = buildSystemPrompt(r);
    expect(prompt).not.toContain('"type":"build_deposit"');
    expect(prompt).not.toContain('сразу выбирай build_deposit');
    expect(prompt).toContain('вклады не принимаются');
    const lm = r.landmarks.find((l) => l.kind === 'construction');
    expect(lm?.description).toContain('Вклады больше не принимаются.');
    expect(lm?.description).toContain('В ратуше — городская доска новостей');
    expect(validateAgentActions([{ type: 'build_deposit', stones: 1 }] as any, r).valid).toHaveLength(0);

    // Будущий частный дом: ратуша уже завершена, но активная стройка дома выбирается по siteId/статусу.
    const house: any = {
      ...createTownHallSite(),
      id: 'house_p1',
      kind: 'house',
      name: 'Дом Гриши',
      ownerId: 'p:1',
      x: 10,
      y: 10,
    };
    self.inventory[0] = { itemType: 'stone', count: 1 };
    const r2 = buildPerception({ map, players: [self], items: [], selfId: 'p:1', constructions: [site, house] });
    expect(r2.constructions).toHaveLength(2);
    expect(r2.constructions![1]).toMatchObject({ id: 'house_p1', status: 'building', canContribute: true });
    const prompt2 = buildSystemPrompt(r2);
    expect(prompt2).toContain('"type":"build_deposit"');
    expect(prompt2).toContain('siteId');
    expect(validateAgentActions([{ type: 'build_deposit', siteId: 'house_p1', stones: 1 }] as any, r2).valid).toHaveLength(1);
    expect(validateAgentActions([{ type: 'build_deposit', siteId: 'town_hall', stones: 1 }] as any, r2).valid).toHaveLength(0);
    // Без siteId действие должно само выбрать активный дом, а не завершённую ратушу.
    const auto = validateAgentActions([{ type: 'build_deposit', stones: 1 }] as any, r2);
    expect(auto.valid).toHaveLength(1);
    expect(auto.rejected).toHaveLength(0);
  });

  it('private house hides contributions journal; public town hall keeps it', () => {
    const self = new Player({ id: 'p:1', lastInput: 0, position: { x: 52.5, y: 19.5 }, facing: { dx: 1, dy: 0 }, speed: 0, gold: 100 });
    self.inventory[0] = { itemType: 'stone', count: 1 };

    const site = createTownHallSite();
    // One contribution from p:1 to the public town hall.
    depositConstruction(site, { id: 'p:1' }, { sticks: 3, stones: 2, gold: 10 }, 1000);

    // Private house with its own contribution.
    const house: any = {
      ...createTownHallSite(),
      id: 'house_p1',
      kind: 'house',
      name: 'Дом Гриши',
      ownerId: 'p:1',
      x: 10,
      y: 10,
    };
    depositConstruction(house, { id: 'p:1' }, { sticks: 5, stones: 3, gold: 20 }, 1000);

    const r = buildPerception({ map, players: [self], items: [], selfId: 'p:1', constructions: [site, house] });
    expect(r.constructions).toHaveLength(2);

    const [townHall, privateHouse] = r.constructions!;

    // Public town hall: sorted journal is present.
    expect(townHall.contributions).toHaveLength(1);
    expect(townHall.contributions[0]).toMatchObject({ playerId: 'p:1', rank: 1 });
    expect(townHall.contributions[0].value).toBeGreaterThan(0);
    expect(townHall.contributions[0].isSelf).toBe(true);

    // Private house: contributions journal is empty.
    expect(privateHouse.contributions).toEqual([]);

    // Private house still has storage and accepted totals intact.
    expect(privateHouse.storage).toEqual({ sticks: 5, stones: 3, gold: 20 });
    expect(privateHouse.accepted).toEqual({ sticks: 5, stones: 3, gold: 20 });
    expect(privateHouse.status).toBe('building');
    expect(privateHouse.canContribute).toBe(true);
  });

  it('парсер и валидатор build_deposit (активная стройка)', () => {
    const parsed = parseAgentActions(JSON.stringify({ actions: [{ type: 'build_deposit', sticks: 1, gold: 10 }] }));
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([{ type: 'build_deposit', sticks: 1, gold: 10 }]);
    const bad = parseAgentActions(JSON.stringify({ actions: [{ type: 'build_deposit' }] }));
    expect(bad.actions).toHaveLength(0);

    const self = new Player({ id: 'p:1', lastInput: 0, position: { x: 52.5, y: 19.5 }, facing: { dx: 1, dy: 0 }, speed: 0, gold: 100 });
    self.inventory[0] = { itemType: 'stick', count: 2 };
    const site = createTownHallSite();
    const perception = buildPerception({ map, players: [self], items: [], selfId: 'p:1', constructions: [site] });
    const ok = validateAgentActions([{ type: 'build_deposit', sticks: 2, gold: 1000 }] as any, perception);
    expect(ok.valid).toHaveLength(1); // просит больше золота, чем есть, но палки есть — движок заберёт сколько есть
    const ok2 = validateAgentActions([{ type: 'build_deposit', sticks: 2, gold: 50 }] as any, perception);
    expect(ok2.valid).toHaveLength(1);
    const asksMore = validateAgentActions([{ type: 'build_deposit', sticks: 3 }] as any, perception);
    expect(asksMore.valid).toHaveLength(1); // 3 при 2 в кармане — заберём 2 и напишем об этом
    const nothing = validateAgentActions([{ type: 'build_deposit', stones: 1 }] as any, perception);
    expect(nothing.valid).toHaveLength(0); // камней 0 — вносить нечего
    expect(nothing.rejected[0].reason).toContain('в наличии палок 2, камней 0, золота 100');

    const prompt = buildSystemPrompt(perception);
    expect(prompt).toContain('"type":"build_deposit"');
    expect(prompt).toContain('Стройка (constructions[])');
    expect(prompt).toContain('сразу выбирай build_deposit');
    expect(prompt).toContain('публичный журнал вкладов');
    expect(prompt).not.toContain('соревновательный');
    expect(prompt).not.toContain('догоняй');
  });

  it('approachForAction walks to a walkable ring tile, not to the board tile', () => {
    const player = new Player({ id: 'p:1', lastInput: 0, position: { x: 60.5, y: 20.5 }, facing: { dx: 1, dy: 0 }, speed: 0, gold: 0 });
    const site = createTownHallSite();
    const game: any = { world: { constructions: [site], players: new Map([['p:1', player]]), objects: [] }, worldMap: map };
    const ap = approachForAction(game, player, { type: 'build_deposit', sticks: 1 } as any);
    expect(ap).toBeDefined();
    expect(`${ap!.x},${ap!.y}`).not.toBe('53,19');
    expect(ap!.x === 55 || ap!.x === 54 || ap!.x === 52 || ap!.x === 53).toBe(true);
    // Стоя на кольце — подход не нужен.
    player.position = { x: 52.5, y: 19.5 };
    expect(approachForAction(game, player, { type: 'build_deposit', sticks: 1 } as any)).toBeUndefined();
  });

  it('progress displayed in perception matches core after deposits/ticks', () => {
    const self = new Player({ id: 'p:1', lastInput: 0, position: { x: 52.5, y: 19.5 }, facing: { dx: 1, dy: 0 }, speed: 0, gold: 0 });
    const site = createTownHallSite();
    depositConstruction(site, { id: 'p:1' }, { gold: 5000 }, 1000);
    tickConstruction(site, 1000 + 15 * 60 * 1000 + 1000);
    const r = buildPerception({ map, players: [self], items: [], selfId: 'p:1', constructions: [site] });
    expect(r.constructions![0].progressPct).toBe(50);
    expect(constructionPercent(site)).toBe(50);
  });
});

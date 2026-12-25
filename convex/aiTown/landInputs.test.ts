import { landInputs } from './landInputs';
import { defaultLands } from './lands';

describe('landInputs', () => {
  function fakeWorld(player: any, lands: any[], constructions: any[] = [], council: any = { gold: 0 }): any {
    return {
      players: new Map([['p:1', player]]),
      lands,
      constructions,
      council,
      unlockedMechanics: ['lands'],
    } as any;
  }

  function fakeGame(
    player: any,
    lands: any[],
    constructions: any[] = [],
    council: any = { gold: 0 },
  ): any {
    return { world: fakeWorld(player, lands, constructions, council) } as any;
  }

  // ---------- buyLand ----------

  test('buyLand покупает участок, списывает золото, начисляет в казну, ставит activity', () => {
    const lands = defaultLands();
    const player = { id: 'p:1', inventory: [], gold: 2000, activity: undefined } as any;
    const game = fakeGame(player, lands);
    const now = 10000;
    const p1 = lands.find((l) => l.id === 'p1')!;

    const result = landInputs.buyLand.handler(game, now, { playerId: 'p:1', landId: 'p1' });
    expect(result).toBeNull();

    expect(player.gold).toBe(1300);
    expect(game.world.council.gold).toBe(700);
    expect(p1.ownerId).toBe('p:1');
    expect(player.activity).toMatchObject({
      description: 'Куплен участок P1',
      emoji: '🏞',
      until: 18000,
    });
  });

  test('buyLand с logEvent вызывает logEvent при покупке', () => {
    const lands = defaultLands();
    const player = { id: 'p:1', inventory: [], gold: 2000, activity: undefined } as any;
    const eventLogs: any[] = [];
    const game: any = {
      world: fakeWorld(player, lands),
      logEvent: (at: number, pid: string, kind: string, payload: any) => {
        eventLogs.push({ at, pid, kind, payload });
      },
    };
    const now = 10000;
    const p1 = lands.find((l) => l.id === 'p1')!;

    landInputs.buyLand.handler(game, now, { playerId: 'p:1', landId: 'p1' });

    expect(eventLogs).toHaveLength(1);
    const e = eventLogs[0];
    expect(e.kind).toBe('treasury');
    expect(e.pid).toBe('p:1');
    expect(e.payload.source).toBe('land_sale');
    expect(e.payload.landId).toBe('p1');
    expect(e.payload.playerId).toBe('p:1');
    expect(e.payload.amount).toBe(700);
    expect(e.payload.treasuryGold).toBe(700);
  });

  test('buyLand отклоняет: недостаточно золота', () => {
    const lands = defaultLands();
    const player = { id: 'p:1', inventory: [], gold: 500, activity: undefined } as any;
    const game = fakeGame(player, lands);
    expect(() =>
      landInputs.buyLand.handler(game, 10000, { playerId: 'p:1', landId: 'p1' }),
    ).toThrow('Не хватает золота');
  });

  test('buyLand отклоняет: участок уже куплен', () => {
    const lands = defaultLands();
    const player = { id: 'p:1', inventory: [], gold: 2000, activity: undefined } as any;
    const p1 = lands.find((l) => l.id === 'p1')!;
    p1.ownerId = 'p:1';
    const game = fakeGame(player, lands);
    expect(() =>
      landInputs.buyLand.handler(game, 10000, { playerId: 'p:1', landId: 'p1' }),
    ).toThrow('Участок уже куплен');
  });

  test('buyLand не мутирует state при ошибке', () => {
    const lands = defaultLands();
    const player = { id: 'p:1', inventory: [], gold: 100, activity: undefined } as any;
    const p1 = lands.find((l) => l.id === 'p1')!;
    const game = fakeGame(player, lands);

    let threw = false;
    try {
      landInputs.buyLand.handler(game, 10000, { playerId: 'p:1', landId: 'p1' });
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);
    expect(player.gold).toBe(100); // unchanged
    expect(p1.ownerId).toBeUndefined(); // unchanged
  });

  test('buyLand отклоняет: игрок не найден', () => {
    const lands = defaultLands();
    const game = fakeGame({ id: 'p:1' }, lands);
    expect(() =>
      landInputs.buyLand.handler(game, 10000, { playerId: 'p:2', landId: 'p1' }),
    ).toThrow('не найден');
  });

  test('buyLand и buildHouse отклоняют, пока lands не открыт голосованием', () => {
    const lands = defaultLands();
    const player = { id: 'p:1', inventory: [], gold: 5000, activity: undefined } as any;
    const game = fakeGame(player, lands);
    game.world.unlockedMechanics = [];
    expect(() =>
      landInputs.buyLand.handler(game, 10000, { playerId: 'p:1', landId: 'p1' }),
    ).toThrow('не открыты голосованием');
    expect(() =>
      landInputs.buildHouse.handler(game, 10000, { playerId: 'p:1', landId: 'p1' }),
    ).toThrow('не открыты голосованием');
    expect(player.gold).toBe(5000);
  });

  // ---------- buildHouse ----------

  test('buildHouse на своём участке создаёт стройку', () => {
    const lands = defaultLands();
    const p1 = lands.find((l) => l.id === 'p1')!;
    p1.ownerId = 'p:1';
    const player = { id: 'p:1', inventory: [], gold: 2000, activity: undefined } as any;
    const game = fakeGame(player, lands);
    const now = 10000;

    const result = landInputs.buildHouse.handler(game, now, {
      playerId: 'p:1',
      landId: 'p1',
    });
    expect(result).toBeNull();

    expect(game.world.constructions).toHaveLength(1);
    const site = game.world.constructions[0];
    expect(site.id).toBe('house_p1');
    expect(site.kind).toBe('house');
    expect(site.ownerId).toBe('p:1');
    expect(site.cost).toBe(850);
    expect(site.x).toBe(39);
    expect(site.y).toBe(44);
    expect(site.width).toBe(4);
    expect(site.height).toBe(4);

    expect(p1.house).toMatchObject({
      model: 'cottage',
      price: 850,
      siteId: 'house_p1',
    });

    expect(player.activity).toMatchObject({
      description: 'Строит дом на участке P1',
      emoji: '🏠',
    });
  });

  test('buildHouse отклоняет: участок не свой', () => {
    const lands = defaultLands();
    const player = { id: 'p:1', inventory: [], gold: 2000, activity: undefined } as any;
    const game = fakeGame(player, lands);
    expect(() =>
      landInputs.buildHouse.handler(game, 10000, { playerId: 'p:1', landId: 'p1' }),
    ).toThrow('Участок не твой');
  });

  test('buildHouse отклоняет: участок не куплен', () => {
    const lands = defaultLands();
    const player = { id: 'p:1', inventory: [], gold: 2000, activity: undefined } as any;
    const game = fakeGame(player, lands);
    // validateHouseBuild проверяет ownerId === playerId → "Участок не твой"
    // когда ownerId не задан
    expect(() =>
      landInputs.buildHouse.handler(game, 10000, { playerId: 'p:1', landId: 'p1' }),
    ).toThrow('Участок не твой');
  });

  test('buildHouse отклоняет: дом уже строится или построен', () => {
    const lands = defaultLands();
    const p1 = lands.find((l) => l.id === 'p1')!;
    p1.ownerId = 'p:1';
    const player = { id: 'p:1', inventory: [], gold: 2000, activity: undefined } as any;
    const game = fakeGame(player, lands, [
      { id: 'house_p1', kind: 'house', ownerId: 'p:1', cost: 2000, x: 40, y: 44, width: 4, height: 4 },
    ]);
    expect(() =>
      landInputs.buildHouse.handler(game, 10000, { playerId: 'p:1', landId: 'p1' }),
    ).toThrow('Дом уже строится или построен');
  });

  test('buildHouse отклоняет: неизвестная модель дома', () => {
    const lands = defaultLands();
    const p1 = lands.find((l) => l.id === 'p1')!;
    p1.ownerId = 'p:1';
    const player = { id: 'p:1', inventory: [], gold: 2000, activity: undefined } as any;
    const game = fakeGame(player, lands);
    expect(() =>
      landInputs.buildHouse.handler(game, 10000, {
        playerId: 'p:1',
        landId: 'p1',
        model: 'unknown_model',
      }),
    ).toThrow('Неизвестная модель дома');
  });

  test('buildHouse с моделью cottage_2', () => {
    const lands = defaultLands();
    const p2 = lands.find((l) => l.id === 'p2')!;
    p2.ownerId = 'p:1';
    const player = { id: 'p:1', inventory: [], gold: 5000, activity: undefined } as any;
    const game = fakeGame(player, lands);
    const now = 10000;

    landInputs.buildHouse.handler(game, now, {
      playerId: 'p:1',
      landId: 'p2',
      model: 'cottage_2',
    });

    expect(game.world.constructions).toHaveLength(1);
    const site = game.world.constructions[0];
    expect(site.cost).toBe(2100);
    expect(p2.house).toMatchObject({
      model: 'cottage_2',
      price: 2100,
      siteId: 'house_p2',
    });
  });

  test('buildHouse инициализирует constructions если пусто', () => {
    const lands = defaultLands();
    const p1 = lands.find((l) => l.id === 'p1')!;
    p1.ownerId = 'p:1';
    const player = { id: 'p:1', inventory: [], gold: 2000, activity: undefined } as any;
    const game = fakeGame(player, lands, [], { gold: 0 });
    // Убедимся, что constructions не пустой массив
    game.world.constructions = [];

    landInputs.buildHouse.handler(game, 10000, { playerId: 'p:1', landId: 'p1' });

    expect(game.world.constructions).toHaveLength(1);
    expect(game.world.constructions[0].id).toBe('house_p1');
  });

  test('buildHouse отклоняет: игрок не найден', () => {
    const lands = defaultLands();
    const game = fakeGame({ id: 'p:1' }, lands);
    expect(() =>
      landInputs.buildHouse.handler(game, 10000, { playerId: 'p:99', landId: 'p1' }),
    ).toThrow('не найден');
  });

  test('buildHouse отклоняет: landId не найден', () => {
    const lands = defaultLands();
    const p1 = lands.find((l) => l.id === 'p1')!;
    p1.ownerId = 'p:1';
    const player = { id: 'p:1', inventory: [], gold: 2000, activity: undefined } as any;
    const game = fakeGame(player, lands);
    expect(() =>
      landInputs.buildHouse.handler(game, 10000, { playerId: 'p:1', landId: 'nope' }),
    ).toThrow('Участок не найден');
  });
});


describe('второй участок только после достроенного дома (25.12.2026)', () => {
  const makeGame = (player: any, lands: any[], constructions: any[] = []) =>
    ({
      world: {
        players: new Map([['p:1', player]]),
        lands,
        constructions,
        council: { gold: 0 },
        unlockedMechanics: ['lands'],
      },
    }) as any;

  test('без дома на первом участке второй не продаётся; после стройки — можно', () => {
    const lands = defaultLands();
    const player = { id: 'p:1', inventory: [], gold: 5000, activity: undefined } as any;
    const constructions: any[] = [];
    const game = makeGame(player, lands, constructions);
    landInputs.buyLand.handler(game, 10_000, { playerId: 'p:1', landId: 'p1' });
    expect(lands.find((l) => l.id === 'p1')!.ownerId).toBe('p:1');

    // Второй участок без дома на первом — мягкий отказ
    expect(() =>
      landInputs.buyLand.handler(game, 11_000, { playerId: 'p:1', landId: 'p2' }),
    ).toThrow('Сначала постройте дом на участке «Южный плёс» — второй участок пока рано покупать.');
    expect(lands.find((l) => l.id === 'p2')!.ownerId).toBeUndefined();
    const goldAfterFirst = player.gold;

    // Дом строится — второй всё ещё нельзя
    landInputs.buildHouse.handler(game, 12_000, { playerId: 'p:1', landId: 'p1' });
    expect(() =>
      landInputs.buyLand.handler(game, 13_000, { playerId: 'p:1', landId: 'p2' }),
    ).toThrow('Дом на участке «Южный плёс» ещё не достроен — второй участок пока рано покупать.');
    expect(player.gold).toBe(goldAfterFirst);

    // Дом достроен — второй участок покупается
    constructions[0].status = 'completed';
    landInputs.buyLand.handler(game, 14_000, { playerId: 'p:1', landId: 'p2' });
    expect(lands.find((l) => l.id === 'p2')!.ownerId).toBe('p:1');
  });

  test('другой игрок может купить второй участок, даже если у первого игрока дом не достроен', () => {
    const lands = defaultLands();
    const p1 = { id: 'p:1', inventory: [], gold: 5000, activity: undefined } as any;
    const p2 = { id: 'p:2', inventory: [], gold: 5000, activity: undefined } as any;
    const constructions: any[] = [];
    const world: any = {
      players: new Map([['p:1', p1], ['p:2', p2]]),
      lands, constructions, council: { gold: 0 }, unlockedMechanics: ['lands'],
    };
    const game: any = { world };
    landInputs.buyLand.handler(game, 10_000, { playerId: 'p:1', landId: 'p1' });
    expect(() => landInputs.buyLand.handler(game, 11_000, { playerId: 'p:2', landId: 'p2' })).not.toThrow();
    expect(lands.find((l) => l.id === 'p2')!.ownerId).toBe('p:2');
  });
});

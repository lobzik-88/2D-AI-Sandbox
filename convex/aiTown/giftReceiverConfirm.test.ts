import { Player } from './player';
import { itemInputs } from './itemInputs';
import { emptyInventory } from './inventory';

function makeGame() {
  const a = new Player({ id: 'p:1', lastInput: 0, position: { x: 2, y: 2 }, facing: { dx: 1, dy: 0 }, speed: 0, gold: 0 } as any);
  const b = new Player({ id: 'p:2', lastInput: 0, position: { x: 2, y: 2 }, facing: { dx: 1, dy: 0 }, speed: 0, gold: 0 } as any);
  const players = new Map<any, Player>([[a.id, a], [b.id, b]]);
  const ops: Array<{ name: string; args: any }> = [];
  const agents = new Map<any, any>([['a:1', { id: 'a:1', playerId: 'p:2' }]]);
  const playerDescriptions = new Map<any, any>([
    ['p:1', { name: 'Гриша' }],
    ['p:2', { name: 'Джерри Бойл' }],
  ]);
  const game: any = {
    world: { players, agents, items: [], trades: [] },
    worldMap: { getZoneAt: () => undefined },
    playerDescriptions,
    pendingOperations: ops,
    // Метод как у настоящего Game: пишет в this.pendingOperations. Если вызвать его
    // отвязанным от game (старый баг), здесь будет TypeError, как в проде.
    scheduleOperation(this: any, name: string, args: unknown) {
      this.pendingOperations.push({ name, args });
    },
    allocId: () => 'i:1',
  };
  return { game, a, b, ops };
}

const { confirmTrade, setTradeOffer } = itemInputs;

describe('R2D-16a gift receiver confirm + explicit trade confirm lock', () => {
  it('gift receiver confirm with empty giver offer does not throw and marks bConfirmed', () => {
    const { game, a, b } = makeGame();
    game.world.trades = [{
      id: 't:1', aId: a.id, bId: b.id,
      aOffer: { items: [], gold: 0 }, bOffer: { items: [], gold: 0 },
      aConfirmed: false, bConfirmed: false, created: 0, kind: 'gift',
    }];
    expect(() => confirmTrade.handler(game, 1000, { playerId: 'p:2', tradeId: 't:1' })).not.toThrow();
    expect(game.world.trades[0].bConfirmed).toBe(true);
    expect(game.world.trades).toHaveLength(1);
  });

  it('gift flow settles on giver confirm after offer; receiver gets item', () => {
    const { game, a, b } = makeGame();
    a.inventory[0] = { itemType: 'bread', count: 1 } as any;
    game.world.trades = [{
      id: 't:1', aId: a.id, bId: b.id,
      aOffer: { items: [], gold: 0 }, bOffer: { items: [], gold: 0 },
      aConfirmed: false, bConfirmed: false, created: 0, kind: 'gift',
    }];
    confirmTrade.handler(game, 1000, { playerId: 'p:2', tradeId: 't:1' });
    setTradeOffer.handler(game, 1100, { playerId: 'p:1', tradeId: 't:1', items: [{ itemType: 'bread', count: 1 }], gold: 0 });
    confirmTrade.handler(game, 1200, { playerId: 'p:1', tradeId: 't:1' });
    expect(game.world.trades).toHaveLength(0);
    const total = b.inventory.reduce((n, c) => n + (c?.itemType === 'bread' ? c.count : 0), 0);
    expect(total).toBe(1);
  });

  it('gift giver confirm alone settles after offer (receiver auto-confirmed, even human)', () => {
    const { game, a, b } = makeGame();
    (b as any).human = true;
    a.inventory[0] = { itemType: 'bread', count: 1 } as any;
    game.world.trades = [{
      id: 't:3', aId: a.id, bId: b.id,
      aOffer: { items: [], gold: 0 }, bOffer: { items: [], gold: 0 },
      aConfirmed: false, bConfirmed: false, created: 0, kind: 'gift',
    }];
    setTradeOffer.handler(game, 1000, { playerId: 'p:1', tradeId: 't:3', items: [{ itemType: 'bread', count: 1 }], gold: 0 });
    // setTradeOffer сбрасывает bConfirmed — confirmTrade дарителя обязан выставить его сам.
    expect(game.world.trades[0].bConfirmed).toBe(false);
    expect(() => confirmTrade.handler(game, 1100, { playerId: 'p:1', tradeId: 't:3' })).not.toThrow();
    expect(game.world.trades).toHaveLength(0);
    const total = b.inventory.reduce((n, c) => n + (c?.itemType === 'bread' ? c.count : 0), 0);
    expect(total).toBe(1);
  });

  it('gift settles and sends receiver NPC an explicit LLM memory message with giver and items', () => {
    const { game, a, b, ops } = makeGame();
    a.inventory[0] = { itemType: 'bread', count: 1 } as any;
    a.gold = 10;
    game.world.trades = [{
      id: 't:4', aId: a.id, bId: b.id,
      aOffer: { items: [], gold: 0 }, bOffer: { items: [], gold: 0 },
      aConfirmed: false, bConfirmed: false, created: 0, kind: 'gift',
    }];
    setTradeOffer.handler(game, 1000, { playerId: 'p:1', tradeId: 't:4', items: [{ itemType: 'bread', count: 1 }], gold: 5 });
    confirmTrade.handler(game, 1100, { playerId: 'p:1', tradeId: 't:4' });
    expect(game.world.trades).toHaveLength(0);
    expect(ops).toEqual([{
      name: 'agentRememberGift',
      args: {
        agentId: 'a:1',
        playerId: 'p:2',
        description: '🎁 Гриша подарил(а) тебе Хлеб×1, 5 золота.',
      },
    }]);
    expect(b.gold).toBe(5);
  });

  it('kind trade still refuses receiver confirm when own side is empty', () => {
    const { game, a, b } = makeGame();
    a.inventory[0] = { itemType: 'bread', count: 1 } as any;
    game.world.trades = [{
      id: 't:2', aId: a.id, bId: b.id,
      aOffer: { items: [{ itemType: 'bread', count: 1 }], gold: 0 },
      bOffer: { items: [], gold: 0 },
      aConfirmed: false, bConfirmed: false, created: 0, kind: 'trade',
    }];
    expect(() => confirmTrade.handler(game, 1000, { playerId: 'p:2', tradeId: 't:2' })).toThrow('Обмен (trade)');
  });
});

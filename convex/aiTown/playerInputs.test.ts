import { Player } from './player';
import { playerInputs } from './player';
import { parseGameId } from './ids';

interface MiniGame {
  world: {
    players: Map<any, Player>;
    items: unknown[];
  };
  worldMap: { getZoneAt(_x: number, _y: number): { kind: string } | undefined };
  allocId: (type: string) => string;
}

function makeGame(playerOverrides: Partial<Player> = {}): MiniGame {
  const player = new Player(
    parseGameId('players', 'player:0'),
    { x: 14.5, y: 33.5 },
    [null, null, null],
    0,
    {},
    { leftHand: undefined, rightHand: undefined, head: undefined, body: undefined, feet: undefined },
    {},
    playerOverrides,
  );
  return {
    world: {
      players: new Map([[parseGameId('players', 'player:0'), player]]),
      items: [],
    },
    worldMap: { getZoneAt: () => undefined },
    allocId: () => 'node:99',
  };
}

describe('moveTo guard with pendingWork', () => {
  it('throws "Вы заняты" when player has pendingWork', () => {
    const game = makeGame({
      pendingWork: {
        kind: 'gather',
        targetId: 'node:0',
        tool: undefined,
        startedAt: Date.now(),
        until: Date.now() + 5000,
      },
    });
    const now = Date.now();
    expect(() =>
      playerInputs.moveTo.handler(game, now, {
        playerId: 'player:0',
        destination: { x: 15, y: 33 },
      }),
    ).toThrow('Вы заняты');
  });
});

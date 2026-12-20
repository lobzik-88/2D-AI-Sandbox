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
  const player = new Player({
    id: parseGameId('players', 'player:0'),
    lastInput: 0,
    position: { x: 14.5, y: 33.5 },
    facing: { dx: 1, dy: 0 },
    speed: 0,
    inventory: [null, null, null],
    equipment: {
      hat: undefined,
      outfit: undefined,
      sandals: undefined,
      leftHand: undefined,
      rightHand: undefined,
      mittens: undefined,
    },
    gold: 0,
    queue: [],
    ...playerOverrides,
  });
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
    } as unknown as Partial<Player>);
    const now = Date.now();
    expect(() =>
      (playerInputs.moveTo.handler as any)(game, now, {
        playerId: 'player:0',
        destination: { x: 15, y: 33 },
      }),
    ).toThrow('Вы заняты');
  });
});

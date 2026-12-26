import { Agent } from './agent';
import { Conversation } from './conversation';
import { Player } from './player';
import { agentInputs } from './agentInputs';
import { agentSendMessage } from './agentOperations';

// ---------------------------------------------------------------------------
// «Поздние» ответы после ACTION_TIMEOUT: разговор не должен терять счёт
// сообщений и лента не должна получать дубли от протухших операций.
// 26.12.2026: разговор Скарлетт↔Бойл (12 сообщений при numMessages=4) тянулся
// до 10-минутного дедлайна, потому что agentFinishSendingMessage при
// несовпадении operationId выходил до finishSendingMessage.
// ---------------------------------------------------------------------------

class MiniGame {
  world: {
    players: Map<any, Player>;
    agents: Map<any, Agent>;
    conversations: Map<any, Conversation>;
  };

  constructor() {
    this.world = {
      players: new Map(),
      agents: new Map(),
      conversations: new Map(),
    };
  }
}

function makeAgent(game: MiniGame, id = 'a:1', playerId = 'p:1', operationId?: string, started = 1000) {
  const agent = new Agent({
    id: id as any,
    playerId: playerId as any,
    ...(operationId
      ? { inProgressOperation: { name: 'agentGenerateMessage', operationId, started } }
      : {}),
  });
  game.world.agents.set(agent.id, agent);
  return agent;
}

function makeConversation(game: MiniGame, id = 'c:1') {
  for (const [pid, x] of [
    ['p:1', 5],
    ['p:2', 6],
  ] as const) {
    game.world.players.set(
      pid,
      new Player({
        id: pid as any,
        lastInput: 0,
        position: { x, y: 5 },
        facing: { dx: 1, dy: 0 },
        speed: 0,
      } as any),
    );
  }
  const conv = new Conversation({
    id: id as any,
    created: 0,
    creator: 'p:1' as any,
    numMessages: 0,
    participants: [
      { playerId: 'p:1' as any, invited: 0, status: { kind: 'participating' as const, started: 0 } },
      { playerId: 'p:2' as any, invited: 0, status: { kind: 'participating' as const, started: 0 } },
    ],
  });
  game.world.conversations.set(conv.id, conv);
  return conv;
}

describe('agentFinishSendingMessage: поздний ответ после таймаута операции', () => {
  it('учитывает сообщение (numMessages++, lastMessage), даже если operationId уже не текущий', () => {
    const game = new MiniGame();
    const conv = makeConversation(game);
    // Агент уже начал новую операцию — старая ответила позже.
    const agent = makeAgent(game, 'a:1', 'p:1', 'o:new', 2000);
    agent.inProgressOperation = { name: 'agentDoSomething', operationId: 'o:new', started: 2000 } as any;

    agentInputs.agentFinishSendingMessage.handler(game as any, 5000, {
      agentId: agent.id as any,
      conversationId: conv.id as any,
      timestamp: 4500,
      operationId: 'o:old',
      leaveConversation: false,
    });

    expect(conv.numMessages).toBe(1);
    expect(conv.lastMessage).toEqual({ author: 'p:1', timestamp: 4500 });
    // Чужую (новую) операцию не трогаем.
    expect(agent.inProgressOperation?.operationId).toBe('o:new');
  });

  it('при совпадении operationId закрывает операцию и учитывает сообщение', () => {
    const game = new MiniGame();
    const conv = makeConversation(game);
    const agent = makeAgent(game, 'a:1', 'p:1', 'o:cur', 1000);

    agentInputs.agentFinishSendingMessage.handler(game as any, 5000, {
      agentId: agent.id as any,
      conversationId: conv.id as any,
      timestamp: 4500,
      operationId: 'o:cur',
      leaveConversation: false,
    });

    expect(conv.numMessages).toBe(1);
    expect(agent.inProgressOperation).toBeUndefined();
  });

  it('без inProgressOperation (операция уже истекла) сообщение всё равно считается', () => {
    const game = new MiniGame();
    const conv = makeConversation(game);
    const agent = makeAgent(game, 'a:1', 'p:1'); // без операции

    agentInputs.agentFinishSendingMessage.handler(game as any, 5000, {
      agentId: agent.id as any,
      conversationId: conv.id as any,
      timestamp: 4500,
      operationId: 'o:old',
      leaveConversation: false,
    });

    expect(conv.numMessages).toBe(1);
  });
});

describe('agentSendMessage: протухший ответ не пишется в messages', () => {
  const WORLD_ID = 'w:1';
  const AGENT_ID = 'a:1';

  function makeCtx(world: any) {
    const inserted: Array<{ table: string; doc: any }> = [];
    const ctx = {
      db: {
        get: async (id: string) => {
          if (id === WORLD_ID) return world;
          if (id === 'e:1') return { processedInputNumber: 0 };
          return null;
        },
        query: (table: string) => {
          if (table === 'worldStatus') {
            return {
              withIndex: () => ({
                unique: async () => ({ _id: 'ws:1', worldId: WORLD_ID, engineId: 'e:1' }),
              }),
            };
          }
          if (table === 'inputs') {
            return {
              withIndex: () => ({
                order: () => ({ first: async () => null }),
              }),
            };
          }
          throw new Error(`unexpected table ${table}`);
        },
        insert: async (table: string, doc: any) => {
          inserted.push({ table, doc });
          return `${table}:new`;
        },
      },
    };
    return { ctx, inserted };
  }

  function worldWith(agent: any) {
    return {
      _id: WORLD_ID,
      agents: [agent],
      conversations: [{ id: 'c:1' }],
    };
  }

  function args(operationId: string) {
    return {
      worldId: WORLD_ID as any,
      conversationId: 'c:1' as any,
      agentId: AGENT_ID as any,
      playerId: 'p:1' as any,
      text: 'Поздний ответ',
      messageUuid: 'uuid-1',
      leaveConversation: false,
      operationId,
    };
  }

  const handler = (agentSendMessage as any)._handler as (
    ctx: any,
    a: any,
  ) => Promise<void>;

  it('пишет message и finish-input, если операция агента ещё текущая', async () => {
    const world = worldWith({
      id: AGENT_ID,
      inProgressOperation: { name: 'agentGenerateMessage', operationId: 'o:cur', started: 1000 },
    });
    const { ctx, inserted } = makeCtx(world);
    await handler(ctx, args('o:cur'));
    expect(inserted.map((i) => i.table)).toEqual(['messages', 'inputs']);
    expect(inserted[1].doc.name).toBe('agentFinishSendingMessage');
  });

  it('отбрасывает сообщение от протухшей операции (operationId не совпал)', async () => {
    const world = worldWith({
      id: AGENT_ID,
      inProgressOperation: { name: 'agentDoSomething', operationId: 'o:new', started: 2000 },
    });
    const { ctx, inserted } = makeCtx(world);
    await handler(ctx, args('o:old'));
    expect(inserted).toEqual([]);
  });

  it('отбрасывает сообщение, если операция уже истекла (inProgressOperation нет)', async () => {
    const world = worldWith({ id: AGENT_ID });
    const { ctx, inserted } = makeCtx(world);
    await handler(ctx, args('o:old'));
    expect(inserted).toEqual([]);
  });
});

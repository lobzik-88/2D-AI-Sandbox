import { itemInputs } from './itemInputs';
import { Player } from './player';
import { parseAgentActions, validateAgentAction } from './agentActions';
import { parseStoredPlan, serializePlan } from './agentPlan';
import { buildSystemPrompt } from './agentPrompt';
import type { AgentPerception } from './perception';
import { boardApproachTile, boardDef, isOnBoardActiveTile } from './board';

function nearPlayer(over: any = {}): Player {
  return new Player({
    id: 'p:1', lastInput: 0, position: { x: 12, y: 13 }, facing: { dx: 1, dy: 0 }, speed: 0, ...over,
  } as any);
}

describe('boardApproachTile', () => {
  it('выбирает ближайший активный тайл доски (подход как у лавки)', () => {
    const board = boardDef('board:0');
    const tile = boardApproachTile(board, { x: 8, y: 20 });
    expect(tile).toEqual({ x: 11, y: 13 });
    expect(isOnBoardActiveTile({ x: tile.x, y: tile.y }, board)).toBe(true);
    // Сбоку — ближайший боковой активный тайл, а не сама клетка доски.
    const side = boardApproachTile(board, { x: 5, y: 12 });
    expect(side).toEqual({ x: 11, y: 12 });
  });
});

describe('read_note: настоящий подход к доске и словарь доски', () => {
  it('parse/validate/plan: read_note, post_note, remove_note — три слова доски', () => {
    const parsed = parseAgentActions(
      JSON.stringify([
        { type: 'read_note', noteId: 'n:1' },
        { type: 'post_note', text: 'Совет' },
        { type: 'remove_note', noteId: 'n:1' },
      ]),
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions.map((a) => a.type)).toEqual(['read_note', 'post_note', 'remove_note']);
    expect(parseAgentActions(JSON.stringify([{ type: 'read_note', noteId: '' }])).errors.length).toBeGreaterThan(0);
    expect(parseStoredPlan(serializePlan([{ type: 'read_note', noteId: 'n:1' }]))).toEqual([
      { type: 'read_note', noteId: 'n:1' },
    ]);

    const base = {
      self: {
        id: 'p:1', position: { x: 2, y: 2 }, zoneId: 'garden', inventory: {}, inventoryInfo: [],
        capsules: [], equipment: [], gold: 0, knownRecipes: [], needs: { hunger: { value: 8, max: 9, label: 'сыт' } },
      },
      map: { width: 60, height: 40 }, landmarks: [], visionRadius: 12,
      visible: { items: [], agents: [], plots: [], nodes: [] },
      myTrades: [], tradeInvites: [], shops: [],
      boards: [{ id: 'board:0', x: 12, y: 12, approach: { x: 12, y: 13 }, distance: 15, inReach: false, newCount: 1,
        notes: [{ id: 'n:1', authorId: 'p:2', authorName: 'Боб', createdAt: 1, isNew: true }] }],
    } as unknown as AgentPerception;
    expect(validateAgentAction({ type: 'read_note', noteId: 'n:1' }, base)).toBeUndefined();
    expect(validateAgentAction({ type: 'read_note', noteId: 'n:404' }, base)).toContain('unknown noteId');
    expect(validateAgentAction({ type: 'post_note', text: 'Совет' }, base)).toBeUndefined();
    expect(validateAgentAction({ type: 'remove_note', noteId: 'n:404' }, base)).toContain('unknown noteId');

    const prompt = buildSystemPrompt(base);
    expect(prompt).toContain('"type":"read_note"');
    expect(prompt).toContain('inReach=true');
    expect(prompt).toContain('Не выдумывай других действий для доски');
    expect(prompt).toContain('доска объявлений для любых коротких сообщений');
    expect(prompt).toContain('повод не обязан быть рецептом');
  });

  it('input readNote: требует близость к доске, пишет activity/event и не читает чужое имя', () => {
    const p = nearPlayer();
    const events: any[] = [];
    const game: any = {
      world: {
        players: new Map([[p.id, p]]),
        items: [],
        notes: [{ id: 'n:1', authorId: 'p:2', authorName: 'Боб', text: 'Совет про грядки', createdAt: 500 }],
      },
      worldMap: { getZoneAt: () => undefined },
      logEvent: (...args: any[]) => events.push(args),
    };
    itemInputs.readNote.handler(game, 1000, { playerId: 'p:1', noteId: 'n:1' });
    expect(p.activity?.description).toContain('читает записку');
    expect(p.activity?.description).toContain('Совет про грядки');
    expect(events[0][2]).toBe('note_read');
    expect(events[0][3]).toMatchObject({ noteId: 'n:1', authorId: 'p:2' });

    expect(() => itemInputs.readNote.handler(game, 1000, { playerId: 'p:1', noteId: 'n:404' })).toThrow('не найдена');

    const far = nearPlayer({ position: { x: 2, y: 2 } });
    const gameFar: any = { ...game, world: { ...game.world, players: new Map([[far.id, far]]) } };
    expect(() => itemInputs.readNote.handler(gameFar, 1000, { playerId: 'p:1', noteId: 'n:1' })).toThrow('Слишком далеко');
  });
});

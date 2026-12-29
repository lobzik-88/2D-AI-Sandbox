import { objmap } from '../../data/gentle.js';
import {
  BOARD_POSITIONS,
  NEW_BOARD_POSITIONS,
  BOARD_POS,
  activeBoards,
  installedBoardIds,
  boardAtOrActiveTile,
  boardAtTile,
  allBoardDef,
  boardDef,
  boardActiveTiles,
  isInstalledBoardTileBlocked,
  boardApproachTile,
  BOARD_AWARENESS_RADIUS,
  nearBoard,
  BOARD_MAX_NOTES,
  NOTE_MAX_WORDS,
  NOTE_MAX_WORD_CHARS,
  NOTE_TTL_MS,
  countWords,
  validateNoteText,
  activeNotes,
  addNote,
  removeNote,
} from './board';

// ---------------------------------------------------------------------------
// BOARD_POS vs map tiles — board must be on a free tile (objmap)
// ---------------------------------------------------------------------------

const mapWidth = objmap[0].length;
const mapHeight = objmap[0][0].length;

function isBlocked(x: number, y: number): boolean {
  return objmap.some((layer) => layer[x][y] !== -1);
}

describe('BOARD_POSITIONS vs map tiles', () => {
  test('boards are at (12,12) and (43,13); BOARD_POS is the first board', () => {
    expect(BOARD_POSITIONS.map((b) => [b.x, b.y])).toEqual([[12, 12], [43, 13]]);
    expect(BOARD_POS).toEqual({ x: 12, y: 12 });
  });

  test('every board is within map bounds', () => {
    for (const b of BOARD_POSITIONS) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x).toBeLessThan(mapWidth);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeLessThan(mapHeight);
    }
  });

  test('every board has a walkable adjacent approach tile within reach of the board', () => {
    for (const b of BOARD_POSITIONS) {
      expect(isBlocked(b.approach.x, b.approach.y)).toBe(false);
      expect(Math.abs(b.approach.x - b.x) + Math.abs(b.approach.y - b.y)).toBe(1);
      const approach = { x: b.approach.x + 0.5, y: b.approach.y + 0.5 };
      expect(nearBoard(approach)).toBe(true);
    }
  });

  test('nearBoard: active tiles true, board centre itself false (blocked), far tile false', () => {
    // 5 активных тайлов: слева/справа и три снизу
    for (const b of BOARD_POSITIONS) {
      for (const [dx, dy] of [[-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
        expect(nearBoard({ x: b.x + dx + 0.5, y: b.y + dy + 0.5 })).toBe(true);
      }
      expect(nearBoard({ x: b.x + 0.5, y: b.y + 0.5 })).toBe(false);
      expect(nearBoard({ x: b.x + 0.5, y: b.y - 0.5 })).toBe(false);
    }
    expect(nearBoard({ x: 0.5, y: 0.5 })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// countWords
// ---------------------------------------------------------------------------

describe('countWords', () => {
  test('empty string → 0', () => {
    expect(countWords('')).toBe(0);
  });

  test('whitespace only → 0', () => {
    expect(countWords('   \n\t  ')).toBe(0);
  });

  test('one word → 1', () => {
    expect(countWords('hello')).toBe(1);
  });

  test('multiple words → correct count', () => {
    expect(countWords('one two three four five')).toBe(5);
  });

  test('extra whitespace between words ignored', () => {
    expect(countWords('a   b\t\nc')).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// validateNoteText
// ---------------------------------------------------------------------------

describe('validateNoteText', () => {
  test('empty string → "Пустая записка"', () => {
    expect(validateNoteText('')).toEqual({ ok: false, error: 'Пустая записка' });
  });

  test('whitespace only → "Пустая записка"', () => {
    expect(validateNoteText('   ')).toEqual({ ok: false, error: 'Пустая записка' });
  });

  test('valid short text → ok', () => {
    expect(validateNoteText('Привет, как дела?')).toEqual({ ok: true });
  });

  test('exactly 50 words → ok', () => {
    const text = Array(NOTE_MAX_WORDS).fill('word').join(' ');
    expect(validateNoteText(text)).toEqual({ ok: true });
  });

  test('51 words → "Слишком длинно"', () => {
    const text = Array(NOTE_MAX_WORDS + 1).fill('word').join(' ');
    expect(validateNoteText(text)).toEqual({
      ok: false,
      error: 'Слишком длинно — не больше 50 слов',
    });
  });

  test('exactly 75 chars word → ok', () => {
    expect(validateNoteText('а'.repeat(NOTE_MAX_WORD_CHARS))).toEqual({ ok: true });
  });

  test('76 chars word → "Слишком длинное слово — не больше 75 символов"', () => {
    expect(validateNoteText('а'.repeat(NOTE_MAX_WORD_CHARS + 1))).toEqual({
      ok: false,
      error: 'Слишком длинное слово — не больше 75 символов',
    });
  });

  test('50 words of 75 chars each (max note ≈ 3.8K chars) → ok', () => {
    const text = Array(NOTE_MAX_WORDS).fill('я'.repeat(NOTE_MAX_WORD_CHARS)).join(' ');
    expect(validateNoteText(text)).toEqual({ ok: true });
  });

  test('long word hidden among short ones is still rejected', () => {
    const text = `коротко ${'x'.repeat(76)} ещё`;
    expect(validateNoteText(text)).toEqual({
      ok: false,
      error: 'Слишком длинное слово — не больше 75 символов',
    });
  });
});

// ---------------------------------------------------------------------------
// activeNotes
// ---------------------------------------------------------------------------

describe('activeNotes', () => {
  const now = 100_000;

  test('fresh note is active', () => {
    const note = {
      id: 'n1',
      authorId: 'u1',
      authorName: 'Alice',
      text: 'hello',
      createdAt: now,
    };
    expect(activeNotes([note], now)).toEqual([note]);
  });

  test('old note (≥ TTL) is excluded', () => {
    const old = {
      id: 'n-old',
      authorId: 'u1',
      authorName: 'Bob',
      text: 'old',
      createdAt: now - NOTE_TTL_MS - 1,
    };
    const fresh = {
      id: 'n-fresh',
      authorId: 'u2',
      authorName: 'Carol',
      text: 'new',
      createdAt: now - 100,
    };
    const result = activeNotes([old, fresh], now);
    expect(result).toEqual([fresh]);
  });

  test('exactly at TTL boundary → excluded (< not ≤)', () => {
    const note = {
      id: 'n-bound',
      authorId: 'u1',
      authorName: 'Dave',
      text: 'border',
      createdAt: now - NOTE_TTL_MS,
    };
    expect(activeNotes([note], now)).toEqual([]);
  });

  test('TTL записки — 10 минут (26.12.2026, слово владельца: было 24 ч), 9 минут жива, 11 — нет', () => {
    expect(NOTE_TTL_MS).toBe(10 * 60 * 1000);
    const mk = (ageMs: number) => ({
      id: 'n-ttl',
      authorId: 'u1',
      authorName: 'Eve',
      text: 'ttl',
      createdAt: now - ageMs,
    });
    expect(activeNotes([mk(9 * 60 * 1000)], now)).toHaveLength(1);
    expect(activeNotes([mk(11 * 60 * 1000)], now)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// addNote
// ---------------------------------------------------------------------------

describe('addNote', () => {
  const now = 100_000;

  test('empty board → ok with note appended', () => {
    const note = {
      id: 'n1',
      authorId: 'u1',
      authorName: 'Alice',
      text: 'hello',
      createdAt: now,
    };
    expect(addNote([], note, now)).toEqual({ ok: true, notes: [note] });
  });

  test('12 active notes → "Доска заполчена"', () => {
    const notes: any[] = [];
    for (let i = 0; i < BOARD_MAX_NOTES; i++) {
      notes.push({
        id: `n${i}`,
        authorId: 'u1',
        authorName: 'User',
        text: `note ${i}`,
        createdAt: now,
      });
    }
    const newNote = {
      id: 'n13',
      authorId: 'u2',
      authorName: 'Other',
      text: 'extra',
      createdAt: now,
    };
    expect(addNote(notes, newNote, now)).toEqual({
      ok: false,
      error: 'Доска заполнена — негде повесить',
    });
  });

  test('13 total but 1 expired → only 12 active → ok', () => {
    const notes: any[] = [];
    // 11 fresh notes
    for (let i = 0; i < 11; i++) {
      notes.push({
        id: `n${i}`,
        authorId: 'u1',
        authorName: 'User',
        text: `note ${i}`,
        createdAt: now,
      });
    }
    // 1 expired
    notes.push({
      id: 'n-expired',
      authorId: 'u3',
      authorName: 'Old',
      text: 'expired',
      createdAt: now - NOTE_TTL_MS - 1,
    });

    const newNote = {
      id: 'n12',
      authorId: 'u2',
      authorName: 'New',
      text: 'fresh',
      createdAt: now,
    };
    const result = addNote(notes, newNote, now);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.notes).toHaveLength(12);
      // expired should not be present
      expect(result.notes.find((n) => n.id === 'n-expired')).toBeUndefined();
      expect(result.notes.find((n) => n.id === 'n12')).toBeDefined();
    }
  });
});

// ---------------------------------------------------------------------------
// removeNote
// ---------------------------------------------------------------------------

describe('removeNote', () => {
  const now = 100_000;

  test('removes existing note by id', () => {
    const notes = [
      { id: 'n1', authorId: 'u1', authorName: 'A', text: 'x', createdAt: now },
      { id: 'n2', authorId: 'u2', authorName: 'B', text: 'y', createdAt: now },
    ];
    expect(removeNote(notes, 'n1', now)).toEqual([
      { id: 'n2', authorId: 'u2', authorName: 'B', text: 'y', createdAt: now },
    ]);
  });

  test('no-op on non-existent id (still returns active list)', () => {
    const notes = [
      { id: 'n1', authorId: 'u1', authorName: 'A', text: 'x', createdAt: now },
    ];
    expect(removeNote(notes, 'nonexistent', now)).toEqual(notes);
  });

  test('expired notes already excluded; remove has no effect on them', () => {
    const notes = [
      {
        id: 'n-expired',
        authorId: 'u3',
        authorName: 'Old',
        text: 'old',
        createdAt: now - NOTE_TTL_MS - 1,
      },
    ];
    expect(removeNote(notes, 'n-expired', now)).toEqual([]);
  });
});


// ---------------------------------------------------------------------------
// das-160: new boards (board:2 / board:3) gated by completed social works
// ---------------------------------------------------------------------------

describe('boards registry: new social-work boards', () => {
  const completed = (id: string) => ({ id, status: 'completed' });

  test('NEW_BOARD_POSITIONS has board:2 at (10,35) and board:3 at (52,38)', () => {
    expect(NEW_BOARD_POSITIONS.map((b) => [b.id, b.x, b.y])).toEqual([
      ['board:2', 10, 35],
      ['board:3', 52, 38],
    ]);
    expect(BOARD_POSITIONS.map((b) => b.id)).toEqual(['board:0', 'board:1']);
  });

  test('default world has only 2 active boards; static board only before town hall', () => {
    expect(activeBoards(false).map((b) => b.id)).toEqual(['board:0', 'board:1', 'board:town_hall']);
    expect(activeBoards(true).map((b) => b.id)).toEqual(['board:0', 'board:1']);
  });

  test('installedBoardIds maps completed social work sites only', () => {
    expect(installedBoardIds([completed('social_board_west'), { id: 'social_board_south', status: 'building' }])).toEqual(['board:2']);
    expect(installedBoardIds([completed('social_board_west'), completed('social_board_south')])).toEqual(['board:2', 'board:3']);
  });

  test('completed board works add 4 active boards and 5 active tiles each', () => {
    const boards = activeBoards(true, ['board:2', 'board:3']);
    expect(boards.map((b) => b.id)).toEqual(['board:0', 'board:1', 'board:2', 'board:3']);
    for (const b of NEW_BOARD_POSITIONS) {
      expect(boardActiveTiles(b)).toHaveLength(5);
      expect(activeBoards(true, ['board:2', 'board:3']).some((x) => x.id === b.id)).toBe(true);
    }
  });

  test('lookup helpers respect installed list', () => {
    expect(boardAtOrActiveTile(10, 36, true, [])).toBeUndefined();
    expect(boardAtOrActiveTile(10, 36, true, ['board:2'])?.board.id).toBe('board:2');
    expect(boardAtOrActiveTile(10, 35, true, ['board:2'])?.kind).toBe('board');
    // 29.12.2026: ховер/клик только по самому тайлу доски; активные тайлы — обычная земля
    expect(boardAtTile(10, 35, true, ['board:2'])?.id).toBe('board:2');
    expect(boardAtTile(10, 36, true, ['board:2'])).toBeUndefined();
    expect(boardAtTile(11, 35, true, ['board:2'])).toBeUndefined();
    expect(boardAtTile(12, 12)?.id).toBe('board:0');
    expect(boardAtTile(12, 13)).toBeUndefined();
    expect(allBoardDef('board:2', true, ['board:2']).id).toBe('board:2');
    expect(allBoardDef('board:2', true, []).id).toBe('board:0');
    expect(boardDef('board:3', ['board:3']).id).toBe('board:3');
    expect(boardDef('board:3', []).id).toBe('board:0');
  });

  test('boards share one notes channel (no per-board channel field)', () => {
    const all = activeBoards(true, ['board:2', 'board:3']);
    for (const b of all) expect('channel' in b).toBe(false);
  });
});


describe('das-162: installed board tiles and approach', () => {
  const west = [{ id: 'social_board_west', status: 'completed' }];
  const south = [{ id: 'social_board_south', status: 'completed' }];

  test('base board tiles are always blocked; active tiles stay free', () => {
    expect(isInstalledBoardTileBlocked(12, 12, [])).toBe(true);
    expect(isInstalledBoardTileBlocked(43, 13, [])).toBe(true);
    expect(isInstalledBoardTileBlocked(12, 13, [])).toBe(false);
    expect(isInstalledBoardTileBlocked(42, 13, [])).toBe(false);
  });

  test('new board tile is blocked only after its social work completes', () => {
    expect(isInstalledBoardTileBlocked(10, 35, [])).toBe(false);
    expect(isInstalledBoardTileBlocked(10, 35, [{ id: 'social_board_west', status: 'building' }])).toBe(false);
    expect(isInstalledBoardTileBlocked(10, 35, west)).toBe(true);
    expect(isInstalledBoardTileBlocked(52, 38, west)).toBe(false);
    expect(isInstalledBoardTileBlocked(52, 38, south)).toBe(true);
    expect(isInstalledBoardTileBlocked(10, 36, west)).toBe(false);
  });

  test('approach for board:2 picks an active tile next to installed board', () => {
    const b2 = NEW_BOARD_POSITIONS.find((b) => b.id === 'board:2')!;
    const tile = boardApproachTile(b2, { x: 10.5, y: 37.5 });
    expect(boardActiveTiles(b2)).toContainEqual(tile);
    expect(isInstalledBoardTileBlocked(tile.x, tile.y, west)).toBe(false);
  });
});


describe('радиус видимости доски для NPC (25.12.2026)', () => {
  test('BOARD_AWARENESS_RADIUS = 12 тайлов (меньше 1/4 карты 64×48)', () => {
    expect(BOARD_AWARENESS_RADIUS).toBe(12);
    expect(BOARD_AWARENESS_RADIUS * 4).toBeLessThan(64);
    expect(Math.PI * BOARD_AWARENESS_RADIUS * BOARD_AWARENESS_RADIUS).toBeLessThan((64 * 48) / 4);
  });
});

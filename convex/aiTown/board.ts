import { objmap, bgtiles } from '../../data/gentle.js';
import { boardIdForWorkId } from './socialWorks';
import { currentLocale, type Locale } from '../i18n';
import { st, stFor } from '../i18n/server';

// Две доски объявлений — это уже нарисованные на карте спрайты (тайлы 844 в bg-слое, objmap-коллайдер 367):
// (12,12) южнее лавки (перенесена с (8,12) 23.12.2026, чтобы не стоять в зоне дома p7) и (43,13) южнее таверны.
// Тайл доски непроходим, подходить надо на соседний approach-тайл.
export interface BoardDef {
  id: string;
  x: number;
  y: number;
  approach: { x: number; y: number };
  /** Статичный текст (доска у стройки): только чтение, без записок. */
  staticText?: string;
}
export const BOARD_POSITIONS: BoardDef[] = [
  { id: 'board:0', x: 12, y: 12, approach: { x: 12, y: 13 } },
  { id: 'board:1', x: 43, y: 13, approach: { x: 43, y: 14 } },
];

/**
 * Две новые доски (das-160) устанавливаются после завершения общественных
 * строек: social_board_west -> board:2, social_board_south -> board:3.
 * В BOARD_POSITIONS не входят намеренно: базовые доски всегда активны,
 * новые должны появиться только после постройки.
 */
export const NEW_BOARD_POSITIONS: BoardDef[] = [
  { id: 'board:2', x: 10, y: 35, approach: { x: 10, y: 36 } },
  { id: 'board:3', x: 52, y: 38, approach: { x: 52, y: 39 } },
];

/** Текст на доске у стройки (на языке мира). */
export function constructionBoardText(lang: Locale = currentLocale()): string {
  return stFor(lang, 
    'Строительство городской ратуши на пожертвования горожан. После завершения строительства ' +
      'в ратуше можно будет купить земельный участок, почитать новости и проголосовать за законы ' +
      'и решения города.',
  );
}

export const CONSTRUCTION_BOARD_TEXT =
  'Строительство городской ратуши на пожертвования горожан. После завершения строительства ' +
  'в ратуше можно будет купить земельный участок, почитать новости и проголосовать за законы ' +
  'и решения города.';

/** Статичная доска 844 перед стройкой ратуши: середина южной стороны (53,19). */
export const STATIC_BOARDS: BoardDef[] = [
  {
    id: 'board:town_hall',
    x: 53,
    y: 19,
    approach: { x: 53, y: 20 },
    staticText: CONSTRUCTION_BOARD_TEXT,
  },
];

export const ALL_BOARDS: BoardDef[] = [...BOARD_POSITIONS, ...STATIC_BOARDS];

/** Доска-определение заблокирована как тайл (статную доску у стройки считает isStaticBoardTileBlocked). */
export function isBoardDefBlocked(board: Pick<BoardDef, 'staticText'>): boolean {
  return !board.staticText;
}

/** Id установленных новых досок по завершённым общественным стройкам. */
export function installedBoardIds(
  constructions: readonly { id?: string; status?: string }[] | undefined,
): string[] {
  const out: string[] = [];
  for (const site of constructions ?? []) {
    if (site.status !== 'completed' || !site.id) continue;
    const boardId = boardIdForWorkId(site.id);
    if (boardId && !out.includes(boardId)) out.push(boardId);
  }
  return out;
}

/** Активные доски: базовые + установленные новые + статичная у стройки, пока ратуша не готова. */
export function activeBoards(
  townHallCompleted: boolean,
  installedIds: readonly string[] = [],
): BoardDef[] {
  const installed = new Set(installedIds);
  const boards = [
    ...BOARD_POSITIONS,
    ...NEW_BOARD_POSITIONS.filter((b) => installed.has(b.id)),
  ];
  return townHallCompleted ? boards : [...boards, ...STATIC_BOARDS];
}

/** Доски для мира: статичная доска у стройки существует только пока ратуша строится. */
export function boardsFor(
  townHallCompleted: boolean,
  installedIds: readonly string[] = [],
): BoardDef[] {
  return activeBoards(townHallCompleted, installedIds);
}

/** Тайл установленной доски непроходим: базовые всегда, новые — только после постройки. */
export function isInstalledBoardTileBlocked(
  tileX: number,
  tileY: number,
  constructions: readonly { id?: string; status?: string }[] | undefined,
  baseInstalledIds?: readonly string[],
): boolean {
  const ids = new Set([
    ...(baseInstalledIds ?? installedBoardIds(constructions)),
    ...installedBoardIds(constructions),
  ]);
  const boards = [
    ...BOARD_POSITIONS,
    ...NEW_BOARD_POSITIONS.filter((b) => ids.has(b.id)),
  ];
  return boards.some((b) => b.x === tileX && b.y === tileY);
}

export function isTownHallCompleted(
  constructions: readonly { id?: string; kind?: string; status?: string }[] | undefined,
): boolean {
  return (constructions ?? []).some(
    (s) => (s.id === 'town_hall' || s.kind === 'town_hall') && s.status === 'completed',
  );
}

/**
 * Пять активных тайлов доски (владелец, 22.12):
 *   222  — задняя сторона (стройка/стена)
 *   010  — 1 сама доска
 *   000  — 5 активных: слева, справа и три снизу
 * С этих тайлов можно читать/писать (и открывать доску человеку).
 */
export function boardActiveTiles(board: Pick<BoardDef, 'x' | 'y'>): { x: number; y: number }[] {
  return [
    { x: board.x - 1, y: board.y },
    { x: board.x + 1, y: board.y },
    { x: board.x - 1, y: board.y + 1 },
    { x: board.x, y: board.y + 1 },
    { x: board.x + 1, y: board.y + 1 },
  ];
}

export function isOnBoardActiveTile(
  pos: { x: number; y: number },
  board: Pick<BoardDef, 'x' | 'y'>,
): boolean {
  const tx = Math.floor(pos.x);
  const ty = Math.floor(pos.y);
  return boardActiveTiles(board).some((t) => t.x === tx && t.y === ty);
}

/** Ближайший к игроку активный тайл доски (с него читают/пишут объявления). */
export function boardApproachTile(
  board: Pick<BoardDef, 'x' | 'y'>,
  from: { x: number; y: number },
): { x: number; y: number } {
  const tiles = boardActiveTiles(board);
  return tiles.reduce((best, t) => {
    const d = (t.x - from.x) ** 2 + (t.y - from.y) ** 2;
    const bestD = (best.x - from.x) ** 2 + (best.y - from.y) ** 2;
    return d < bestD ? t : best;
  });
}

/** Найти доску по кликнутой клетке: сама доска (kind='board') или активный тайл (kind='active'). */
export function boardAtOrActiveTile(
  tileX: number,
  tileY: number,
  townHallCompleted = false,
  installedIds: readonly string[] = [],
): { board: BoardDef; kind: 'board' | 'active' } | undefined {
  for (const board of boardsFor(townHallCompleted, installedIds)) {
    if (board.x === tileX && board.y === tileY) return { board, kind: 'board' };
    if (boardActiveTiles(board).some((t) => t.x === tileX && t.y === tileY)) {
      return { board, kind: 'active' };
    }
  }
  return undefined;
}

/**
 * Только сам тайл доски (29.12.2026, владелец): ховер/клик-шорткат издалека
 * срабатывают только на непроходимом тайле доски; 5 активных тайлов вокруг —
 * обычная земля, клик по ним = идти туда.
 */
export function boardAtTile(
  tileX: number,
  tileY: number,
  townHallCompleted = false,
  installedIds: readonly string[] = [],
): BoardDef | undefined {
  return boardsFor(townHallCompleted, installedIds).find(
    (board) => board.x === tileX && board.y === tileY,
  );
}

export function allBoardDef(
  boardId: string | undefined,
  townHallCompleted = false,
  installedIds: readonly string[] = [],
): BoardDef {
  const boards = boardsFor(townHallCompleted, installedIds);
  return boards.find((b) => b.id === boardId) ?? boards[0];
}

/** Статичная доска у стройки непроходима, пока ратуша строится; после постройки клетка свободна. */
export function isStaticBoardTileBlocked(
  tileX: number,
  tileY: number,
  townHallCompleted = false,
): boolean {
  if (townHallCompleted) return false;
  return STATIC_BOARDS.some((b) => b.x === tileX && b.y === tileY);
}
// Радиус оставлен для совместимости со старыми вызовами; взаимодействие теперь по активным тайлам.
export const BOARD_REACH = 1.5;
export function nearBoard(
  pos: { x: number; y: number },
  boardId?: string,
  installedIds: readonly string[] = [],
): boolean {
  const installed = new Set(installedIds);
  const boards = [
    ...BOARD_POSITIONS,
    ...NEW_BOARD_POSITIONS.filter((b) => installed.has(b.id)),
  ].filter((b) => !boardId || b.id === boardId);
  return boards.some((b) => isOnBoardActiveTile(pos, b));
}
export function boardDef(boardId: string | undefined, installedIds: readonly string[] = []): BoardDef {
  const installed = new Set(installedIds);
  const boards = [
    ...BOARD_POSITIONS,
    ...NEW_BOARD_POSITIONS.filter((b) => installed.has(b.id)),
  ];
  return boards.find((b) => b.id === boardId) ?? BOARD_POSITIONS[0];
}
export const BOARD_POS = { x: BOARD_POSITIONS[0].x, y: BOARD_POSITIONS[0].y }; // legacy alias: первая доска (12,12)
/** Радиус, с которого NPC видит доску и что на ней есть новые записки (без автора/текста).
 *  12 тайлов ≈ 15% площади карты (меньше 1/4 карты); вне радиуса доски в снимке нет. */
export const BOARD_AWARENESS_RADIUS = 12;
export const BOARD_MAX_NOTES = 12;
export const NOTE_MAX_WORDS = 50;
/**
 * Лимит длины одного слова записки в символах (24.12.2026, аудит досок + слово владельца):
 * без него «одно слово» из 10k символов проходило проверку слов. 50 слов × 75 = до ~3,8К
 * символов на записку, на все 12 активных — ~45–54К; сервер такое переживёт даже при спаме.
 */
export const NOTE_MAX_WORD_CHARS = 75;
/** Срок жизни записки на доске: 10 минут (26.12.2026, слово владельца; было 24 ч — доска
 *  превращалась в вечный спам: Амели держала 11 из 12 слотов дублями про мельницу). */
export const NOTE_TTL_MS = 10 * 60 * 1000;

export interface BoardNote {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt: number;
}

/** A tile is blocked when any object layer has a non-–1 value at [x][y]. */
function isBlocked(x: number, y: number): boolean {
  return objmap.some((layer) => layer[x][y] !== -1);
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (trimmed.length === 0) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function validateNoteText(text: string): { ok: true } | { ok: false; error: string } {
  const trimmed = text.trim();
  if (trimmed.length === 0) return { ok: false, error: st('Пустая записка') };
  if (countWords(text) > NOTE_MAX_WORDS) return { ok: false, error: st('Слишком длинно — не больше 50 слов') };
  const overlong = trimmed.split(/\s+/).some((w) => w.length > NOTE_MAX_WORD_CHARS);
  if (overlong) {
    return { ok: false, error: st('Слишком длинное слово — не больше {max} символов', { max: NOTE_MAX_WORD_CHARS }) };
  }
  return { ok: true };
}

export function activeNotes(notes: BoardNote[], now: number): BoardNote[] {
  return notes.filter((n) => now - n.createdAt < NOTE_TTL_MS);
}

export function addNote(
  notes: BoardNote[],
  note: BoardNote,
  now: number,
): { ok: true; notes: BoardNote[] } | { ok: false; error: string } {
  const active = activeNotes(notes, now);
  if (active.length >= BOARD_MAX_NOTES) {
    return { ok: false, error: st('Доска заполнена — негде повесить') };
  }
  return { ok: true, notes: [...active, note] };
}

export function removeNote(notes: BoardNote[], noteId: string, now: number): BoardNote[] {
  return activeNotes(notes, now).filter((n) => n.id !== noteId);
}

import { objmap, bgtiles } from '../../data/gentle.js';

// Две доски объявлений — это уже нарисованные на карте спрайты (тайлы 844 в bg-слое, objmap-коллайдер 367):
// (8,12) южнее лавки и (43,13) южнее таверны. Тайл доски непроходим, подходить надо на соседний approach-тайл.
export interface BoardDef {
  id: string;
  x: number;
  y: number;
  approach: { x: number; y: number };
}
export const BOARD_POSITIONS: BoardDef[] = [
  { id: 'board:0', x: 8, y: 12, approach: { x: 8, y: 13 } },
  { id: 'board:1', x: 43, y: 13, approach: { x: 43, y: 14 } },
];
// Радиус, в котором игрок может повесить/убрать объявление (от центра тайла доски).
export const BOARD_REACH = 1.5;
export function nearBoard(pos: { x: number; y: number }): boolean {
  return BOARD_POSITIONS.some((b) => Math.hypot(pos.x - (b.x + 0.5), pos.y - (b.y + 0.5)) <= BOARD_REACH);
}
export function boardDef(boardId: string | undefined): BoardDef {
  return BOARD_POSITIONS.find((b) => b.id === boardId) ?? BOARD_POSITIONS[0];
}
export const BOARD_POS = { x: BOARD_POSITIONS[0].x, y: BOARD_POSITIONS[0].y }; // legacy alias: первая доска (8,12)
export const BOARD_MAX_NOTES = 12;
export const NOTE_MAX_WORDS = 50;
export const NOTE_TTL_MS = 24 * 60 * 60 * 1000;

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
  if (trimmed.length === 0) return { ok: false, error: 'Пустая записка' };
  if (countWords(text) > NOTE_MAX_WORDS) return { ok: false, error: 'Слишком длинно — не больше 50 слов' };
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
    return { ok: false, error: 'Доска заполнена — негде повесить' };
  }
  return { ok: true, notes: [...active, note] };
}

export function removeNote(notes: BoardNote[], noteId: string, now: number): BoardNote[] {
  return activeNotes(notes, now).filter((n) => n.id !== noteId);
}

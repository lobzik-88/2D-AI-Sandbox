import { useState, useEffect, useCallback, useRef } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import { getPlayerToken } from '../playerToken';
import { BoardNote, countWords, NOTE_MAX_WORD_CHARS, NOTE_TTL_MS } from '../../convex/aiTown/board';
import ExpandFromCenter from './ExpandFromCenter.tsx';
import { toastOnError } from '../toasts.ts';
import { serverNow } from '../serverClock.ts';
import { t } from '../../convex/i18n';
import { useLocale } from '../locale';

// ------------------------------------------------------------------
// Styles
// ------------------------------------------------------------------
const PANEL_CLASS =
  'relative bg-brown-800 text-brown-100 border border-brown-900 rounded-lg p-4 font-body';
const BTN_CLASS =
  'font-display tracking-wide text-base sm:text-lg leading-none py-2 px-4 '
  + 'text-center rounded-none bg-brown-700 border border-brown-900 hover:bg-brown-600 text-white cursor-pointer';

// ------------------------------------------------------------------
// BoardPanel
// ------------------------------------------------------------------
export default function BoardPanel({
  worldId,
  boardId,
  notes,
  open,
  onClose,
  staticText,
  title,
  inReach = true,
  onWalkingToBoard,
}: {
  worldId: Id<'worlds'>;
  boardId: string;
  notes: BoardNote[];
  open: boolean;
  onClose: () => void;
  /** Если задан — статичная доска (только чтение, без записок). */
  staticText?: string;
  title?: string;
  /** Стоит ли человек на активном тайле доски; издалека — предпросмотр с кнопкой. */
  inReach?: boolean;
  onWalkingToBoard?: (boardId: string) => void;
}) {
  const lang = useLocale();
  const [approachBusy, setApproachBusy] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Backdrop closes on click, but ignore the click that immediately follows opening
  // (the pointerup that opened the board must not close it).
  const openedAtRef = useRef(0);
  useEffect(() => {
    if (open) openedAtRef.current = Date.now();
  }, [open]);
  const postNote = useMutation(api.world.humanPostNote);
  const removeNote = useMutation(api.world.humanRemoveNote);
  const approachBoard = useMutation(api.world.humanApproachBoard);

  const wordCount = useCallback(() => countWords(text), [text]);
  const maxWordLen = text
    .trim()
    .split(/\s+/)
    .reduce((max, w) => Math.max(max, w.length), 0);
  const postEnabled = wordCount() > 0 && wordCount() <= 50 && maxWordLen <= NOTE_MAX_WORD_CHARS;

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;

  const readOnly = staticText != null;

  // Предпросмотр как у лавки/ратуши: издалека — пустое меню и кнопка «Читать объявления».
  if (!inReach) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
        onClick={(e) => {
          if (e.target === e.currentTarget && Date.now() - openedAtRef.current > 250) onClose();
        }}
      >
        <div onClick={(e) => e.stopPropagation()}>
          <ExpandFromCenter open={open} className="w-[420px] max-w-[95vw]">
            <div className={PANEL_CLASS}>
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-2xl tracking-wider">
                  {readOnly ? title ?? t(lang, 'ui.board.readOnlyTitle') : t(lang, 'ui.board.title')}
                </h2>
                <button
                  className="text-brown-300 hover:text-brown-100 cursor-pointer"
                  onClick={onClose}
                >
                  ✕
                </button>
              </div>
              <div className="text-center text-brown-300 py-4">
                {t(lang, 'ui.board.approachHint')}
              </div>
              <div className="flex justify-center">
                <button
                  className={`${BTN_CLASS} bg-amber-600 hover:bg-amber-500 border-amber-800 text-white ${approachBusy ? 'opacity-60' : ''}`}
                  disabled={approachBusy}
                  onClick={async () => {
                    setError(null);
                    setApproachBusy(true);
                    try {
                      await approachBoard({ worldId, boardId, token: getPlayerToken() });
                      onWalkingToBoard?.(boardId);
                    } catch (err: unknown) {
                      setError(err instanceof Error ? err.message : t(lang, 'ui.board.approachFailed'));
                    } finally {
                      setApproachBusy(false);
                    }
                  }}
                >
                  {approachBusy ? t(lang, 'ui.common.walking') : t(lang, 'ui.board.read')}
                </button>
              </div>
              {error && (
                <div className="mt-2 text-sm text-amber-400 text-center">{error}</div>
              )}
            </div>
          </ExpandFromCenter>
        </div>
      </div>
    );
  }
  const handlePost = async () => {
    setError(null);
    await toastOnError(
      postNote({ worldId, text, boardId, token: getPlayerToken() }),
    );
    setText('');
  };

  const handleRemove = async (noteId: string) => {
    setError(null);
    await toastOnError(removeNote({ worldId, noteId, boardId, token: getPlayerToken() }));
  };

  const formatTimeAgo = (createdAt: number): string => {
    const diffMs = serverNow() - createdAt;
    const hours = Math.floor(diffMs / (60 * 60 * 1000));
    if (hours < 1) return t(lang, 'ui.board.time.justNow');
    if (hours < 24) return t(lang, 'ui.board.time.hoursAgo', { n: hours });
    return t(lang, 'ui.board.time.overDay');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={(e) => {
        if (e.target === e.currentTarget && Date.now() - openedAtRef.current > 250) onClose();
      }}
    >
      <div onClick={(e) => e.stopPropagation()}>
        <ExpandFromCenter open={open} className="w-[500px] max-w-[95vw]">
          <div className={PANEL_CLASS}>
            {/* Header */}
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-2xl tracking-wider">
                {readOnly ? title ?? t(lang, 'ui.board.readOnlyTitle') : t(lang, 'ui.board.titlePlural')}
              </h2>
              <button
                className="text-brown-300 hover:text-brown-100 cursor-pointer"
                onClick={onClose}
              >
                ✕
              </button>
            </div>

            {readOnly ? (
              <p className="text-sm whitespace-pre-wrap break-words leading-relaxed py-2">
                {staticText}
              </p>
            ) : (
              <>
            {/* Notes list */}
            <div className="mb-3 max-h-[300px] overflow-y-auto">
              {notes.length === 0 && (
                <p className="text-sm text-brown-300 py-2">{t(lang, 'ui.board.empty')}</p>
              )}
              {notes.map((note) => (
                <div
                  key={note.id}
                  className="flex items-start gap-2 mb-2 rounded border border-brown-700 bg-brown-700 p-2"
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-brown-300 flex items-center gap-2">
                      <span className="font-semibold">{note.authorName}</span>
                      <span>·</span>
                      <span>{formatTimeAgo(note.createdAt)}</span>
                    </div>
                    <p className="text-sm mt-0.5 whitespace-pre-wrap break-words">
                      {note.text}
                    </p>
                  </div>
                  <button
                    className={`${BTN_CLASS} bg-red-700 hover:bg-red-600 border-red-900 text-sm py-1 px-2 shrink-0`}
                    onClick={() => handleRemove(note.id)}
                  >
                    {t(lang, 'ui.board.remove')}
                  </button>
                </div>
              ))}
            </div>

            {/* Post form */}
            <div className="flex flex-col gap-2">
              <textarea
                className="w-full bg-brown-900 border border-brown-700 text-brown-100 p-2 text-sm rounded outline-none resize-none"
                rows={3}
                placeholder={t(lang, 'ui.board.placeholder')}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    handlePost();
                  }
                }}
              />
              <div className="flex items-center justify-between">
                <span className={`text-xs ${maxWordLen > NOTE_MAX_WORD_CHARS ? 'text-amber-400' : 'text-brown-300'}`}>{t(lang, 'ui.board.counter', { words: wordCount(), maxLen: maxWordLen, maxWord: NOTE_MAX_WORD_CHARS })}</span>
                <button
                  className={`${BTN_CLASS} ${!postEnabled ? 'opacity-50 cursor-not-allowed' : ''}`}
                  disabled={!postEnabled}
                  onClick={handlePost}
                >
                  {t(lang, 'ui.board.post')}
                </button>
              </div>
              {error && <p className="text-xs text-amber-400">{error}</p>}
            </div>
              </>
            )}
          </div>
        </ExpandFromCenter>
      </div>
    </div>
  );
}

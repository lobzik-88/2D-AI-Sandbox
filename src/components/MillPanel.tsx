import { useEffect, useRef, useState } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import { getPlayerToken } from '../playerToken';
import ExpandFromCenter from './ExpandFromCenter.tsx';
import type { ServerGame } from '../hooks/serverGame.ts';
import {
  MILL_CELL_CAPACITY,
  MILL_FLOUR_DURATION_MS,
  MILL_SEEDS_PER_FLOUR,
} from '../../convex/aiTown/mill.ts';
import { isMillRestored, isNearMill } from '../../convex/aiTown/millInputs.ts';
import { t } from '../../convex/i18n';
import { useLocale } from '../locale';

const PANEL_CLASS =
  'relative bg-brown-800 text-brown-100 border border-brown-900 rounded-lg p-4 font-body max-h-[90vh] overflow-y-auto';
const BTN_CLASS =
  'font-display tracking-wide text-base sm:text-lg leading-none py-2 px-4 '
  + 'text-center rounded-none bg-brown-700 border border-brown-900 hover:bg-brown-600 text-white cursor-pointer';

function countItem(human: any, itemType: string): number {
  let n = 0;
  for (const cell of (human?.inventory ?? []) as any[]) {
    if (cell && cell.itemType === itemType) n += cell.count ?? 0;
  }
  return n;
}

export default function MillPanel({
  worldId,
  game,
  open,
  onClose,
  now,
}: {
  worldId: Id<'worlds'>;
  game: ServerGame;
  open: boolean;
  onClose: () => void;
  now: number;
}) {
  const lang = useLocale();
  const millLoad = useMutation(api.world.humanMillLoad);
  const millTake = useMutation(api.world.humanMillTake);
  const millSteal = useMutation(api.world.humanMillSteal);
  const millApproach = useMutation(api.world.humanApproachMill);
  const [loadKind, setLoadKind] = useState<'seeds' | 'stone'>('seeds');
  const [seedCount, setSeedCount] = useState('1');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const openedAtRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    openedAtRef.current = Date.now();
    setMessage(null);
    setError(null);
    setBusy(null);
    setLoadKind('seeds');
    setSeedCount('1');
  }, [open]);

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

  const token = getPlayerToken();
  const human = [...game.world.players.values()].find((p) => p.human === token);
  const mill: any = (game.world as any).mill ?? { cells: {}, totalFlourMilled: 0 };
  const restored = isMillRestored(game.world);
  const myId = human?.id;
  const myCell = myId ? mill.cells?.[myId] ?? { seeds: 0, flour: 0, progressMs: 0 } : { seeds: 0, flour: 0, progressMs: 0 };
  const inReach = human ? isNearMill(human.position) : false;
  const seedsInBag = countItem(human, 'wheat_seeds');
  const stonesInBag = countItem(human, 'stone');
  const brokenAt = (game.world as any).mill?.brokenAt ?? null;
  const otherCells = Object.entries(mill.cells ?? {})
    .filter(([ownerId, cell]: [string, any]) => ownerId !== myId && (cell?.flour ?? 0) > 0)
    .map(([ownerId, cell]: [string, any]) => ({
      ownerId,
      flour: cell.flour as number,
      ownerName: game.playerDescriptions.get(ownerId as any)?.name ?? ownerId,
    }));
  const progressPct = Math.max(0, Math.min(100, ((myCell.progressMs ?? 0) / MILL_FLOUR_DURATION_MS) * 100));
  const nextSeconds = Math.max(0, Math.ceil((MILL_FLOUR_DURATION_MS - (myCell.progressMs ?? 0)) / 1000));

  const run = async (key: string, fn: () => Promise<unknown>, okMessage?: string) => {
    setBusy(key);
    setError(null);
    setMessage(null);
    try {
      await fn();
      if (okMessage) setMessage(okMessage);
    } catch (e: any) {
      setError(e?.data ?? e?.message ?? t(lang, 'ui.mill.error'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={(e) => {
        if (e.target === e.currentTarget && Date.now() - openedAtRef.current > 250) onClose();
      }}
    >
      <div onClick={(e) => e.stopPropagation()}>
        <ExpandFromCenter open={open} className="w-[560px] max-w-[95vw]">
          <div className={PANEL_CLASS}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-2xl tracking-wider">{t(lang, 'ui.game.tip.mill')}</h2>
              <button className="text-brown-300 hover:text-brown-100 cursor-pointer" onClick={onClose}>
                ✕
              </button>
            </div>

            {(brokenAt != null) && (
              <div className="mb-3 rounded border border-amber-700 bg-brown-700 p-3 text-sm text-amber-200">
                {t(lang, 'ui.mill.broken')}
              </div>
            )}

            {restored && brokenAt == null && !inReach && (
              <div className="mb-3 rounded border border-brown-700 bg-brown-700 p-3 text-sm">
                <div className="text-brown-300 mb-2">{t(lang, 'ui.mill.approachHint')}</div>
                <button
                  className={`${BTN_CLASS} bg-amber-600 hover:bg-amber-500 border-amber-800 text-white text-sm py-1 px-3 ${busy ? 'opacity-50' : ''}`}
                  disabled={!!busy}
                  onClick={() => run('approach', () => millApproach({ worldId, token }), t(lang, 'ui.mill.walking'))}
                >
                  {busy === 'approach' ? t(lang, 'ui.common.walking') : t(lang, 'ui.mill.approach')}
                </button>
              </div>
            )}

            <div className="mb-3 rounded border border-amber-700 bg-brown-700 p-3">
              <div className="flex items-center justify-between text-sm mb-1">
                <span>{t(lang, 'ui.mill.myCell', { seeds: myCell.seeds, flour: myCell.flour, cap: MILL_CELL_CAPACITY })}</span>
                <span className="text-xs text-brown-300">{t(lang, 'ui.mill.rate', { n: MILL_SEEDS_PER_FLOUR, sec: MILL_FLOUR_DURATION_MS / 1000 })}</span>
              </div>
              <div className="h-3 w-full bg-brown-900 border border-brown-700 rounded overflow-hidden">
                <div className="h-full bg-amber-500 transition-all duration-500" style={{ width: `${progressPct}%` }} />
              </div>
              <div className="text-xs text-brown-300 mt-1">
                {myCell.seeds < MILL_SEEDS_PER_FLOUR
                  ? t(lang, 'ui.mill.noSeeds')
                  : myCell.flour >= MILL_CELL_CAPACITY
                    ? t(lang, 'ui.mill.full')
                    : t(lang, 'ui.mill.nextFlour', { sec: nextSeconds, total: mill.totalFlourMilled ?? 0 })}
              </div>
            </div>

            <div className="mb-3">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs text-brown-300">{t(lang, 'ui.mill.loadKind')}</span>
                <button
                  className={`${BTN_CLASS} text-sm py-1 px-3 ${loadKind === 'seeds' ? 'bg-amber-600 hover:bg-amber-500' : ''}`}
                  onClick={() => { setLoadKind('seeds'); setSeedCount('1'); }}
                >
                  {t(lang, 'ui.mill.seeds')}
                </button>
                <button
                  className={`${BTN_CLASS} text-sm py-1 px-3 ${loadKind === 'stone' ? 'bg-amber-600 hover:bg-amber-500' : ''}`}
                  onClick={() => { setLoadKind('stone'); setSeedCount('1'); }}
                >
                  {t(lang, 'ui.mill.stones')}
                </button>
              </div>
              <div className="flex items-center gap-2 mb-2">
                <label className="text-xs text-brown-300">
                  {t(lang, loadKind === 'seeds' ? 'ui.mill.seedsInBag' : 'ui.mill.stonesInBag', loadKind === 'seeds' ? { seeds: seedsInBag } : { stones: stonesInBag })}
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, loadKind === 'seeds' ? seedsInBag : stonesInBag)}
                    value={seedCount}
                    onChange={(e) => setSeedCount(e.target.value)}
                    className="ml-2 w-20 bg-brown-900 border border-brown-700 text-brown-100 p-1 text-sm rounded outline-none"
                  />
                </label>
                <button
                  className={`${BTN_CLASS} text-sm py-1 px-3 ${!restored || !inReach || !human || (loadKind === 'seeds' ? seedsInBag : stonesInBag) <= 0 || !!busy ? 'opacity-50' : ''}`}
                  disabled={!restored || !inReach || !human || (loadKind === 'seeds' ? seedsInBag : stonesInBag) <= 0 || !!busy}
                  onClick={() => {
                    const n = Number(seedCount);
                    if (!Number.isInteger(n) || n <= 0) {
                      setError(t(lang, loadKind === 'seeds' ? 'ui.mill.invalidCount' : 'ui.mill.invalidStoneCount'));
                      return;
                    }
                    const count = Math.min(n, loadKind === 'seeds' ? seedsInBag : stonesInBag);
                    run('load', () => millLoad({ worldId, token, count, ...(loadKind === 'stone' ? { itemType: 'stone' } : {}) }), loadKind === 'seeds' ? t(lang, 'ui.mill.loaded', { n: count }) : t(lang, 'ui.mill.loadedStones', { n: count }));
                  }}
                >
                  {busy === 'load' ? t(lang, 'ui.mill.loading') : (loadKind === 'seeds' ? t(lang, 'ui.mill.load') : t(lang, 'ui.mill.loadStones'))}
                </button>
              </div>
              <button
                className={`${BTN_CLASS} text-sm py-1 px-3 ${!restored || !inReach || myCell.flour <= 0 || !!busy ? 'opacity-50' : ''}`}
                disabled={!restored || !inReach || myCell.flour <= 0 || !!busy}
                onClick={() => run('take', () => millTake({ worldId, token }), t(lang, 'ui.mill.taken'))}
              >
                {busy === 'take' ? t(lang, 'ui.mill.taking') : t(lang, 'ui.mill.take', { n: myCell.flour })}
              </button>
            </div>

            <div className="border-t border-brown-700 pt-3">
              <div className="text-sm font-semibold mb-2">{t(lang, 'ui.mill.others')}</div>
              {otherCells.length === 0 ? (
                <div className="text-xs text-brown-300">{t(lang, 'ui.mill.noOthers')}</div>
              ) : (
                <div className="space-y-1">
                  {otherCells.map((c) => (
                    <div key={c.ownerId} className="flex items-center justify-between rounded border border-brown-800 bg-brown-800 p-2 text-sm">
                      <span>{t(lang, 'ui.mill.otherCell', { name: c.ownerName, n: c.flour })}</span>
                      <button
                        className={`${BTN_CLASS} text-xs py-1 px-2 ${!restored || !inReach || !!busy ? 'opacity-50' : ''}`}
                        disabled={!restored || !inReach || !!busy}
                        onClick={() => run(`steal:${c.ownerId}`, () => millSteal({ worldId, token, ownerId: c.ownerId }), t(lang, 'ui.mill.stolen', { n: c.flour }))}
                      >
                        {busy === `steal:${c.ownerId}` ? t(lang, 'ui.mill.stealing') : t(lang, 'ui.mill.steal')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {(message || error) && (
              <div className={`mt-2 text-xs ${error ? 'text-amber-400' : 'text-emerald-400'}`}>
                {error ?? message}
              </div>
            )}
          </div>
        </ExpandFromCenter>
      </div>
    </div>
  );
}

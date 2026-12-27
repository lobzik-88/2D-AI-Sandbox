import { useEffect, useState } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import { getPlayerToken } from '../playerToken';
import ExpandFromCenter from './ExpandFromCenter.tsx';
import type { ServerGame } from '../hooks/serverGame.ts';
import {
  canContributeToConstruction,
  constructionAcceptedTotals,
  constructionCapacityLeft,
  constructionPercent,
  isOnConstructionInteraction,
  resourceQuotasForCost,
  CONSTRUCTION_STICK_VALUE,
  CONSTRUCTION_STONE_VALUE,
  constructionToolsStatus,
  isCompletedFunctionalSite,
} from '../../convex/aiTown/construction.ts';
import { getItemType } from '../../convex/aiTown/itemTypes.ts';
import { tallyBallot } from '../../convex/aiTown/voting.ts';
import {
  HOUSE_PRICES,
  HOUSE_MODEL_IDS,
  landDisplayName,
  landDisplayDescription,
  houseSiteDisplayName,
} from '../../convex/aiTown/lands.ts';
import { serverNow } from '../serverClock.ts';

const PANEL_CLASS =
  'relative bg-brown-800 text-brown-100 border border-brown-900 rounded-lg p-4 font-body max-h-[90vh] overflow-y-auto';
const BTN_CLASS =
  'font-display tracking-wide text-base sm:text-lg leading-none py-2 px-4 '
  + 'text-center rounded-none bg-brown-700 border border-brown-900 hover:bg-brown-600 text-white cursor-pointer';

/** Красочное описание того, что даёт частный дом (показывается в ратуше и в панели дома). */
function HousePerks({ title = '🏡 Что даёт свой дом' }: { title?: string }) {
  return (
    <div className="mb-3 rounded border border-amber-700 bg-brown-700 p-3 text-xs space-y-1.5">
      <div className="font-display text-base text-amber-200">{title}</div>
      <div>
        🔥 <span className="font-semibold">Уют домашнего очага:</span> в своём доме есть кухня —
        пироги и другие блюда с костра готовятся здесь без костра, примерно в 1,4 раза быстрее,
        чем на костре, и, конечно, по-домашнему вкуснее.
      </div>
      <div>
        🥕 <span className="font-semibold">Свой огород и яблоня:</span> две личные грядки и
        яблоня у дома. Сажать, поливать, собирать урожай и яблоки можете только вы — но соседи
        могут попробовать стащить спелый урожай или яблоко, так что приглядывайте за своими
        грядками и деревом!
      </div>
      <div>
        🏠 <span className="font-semibold">Свой уголок на карте:</span> дом и участок — ваша
        собственность, а внутри работает ваша домашняя зона с кухней и огородом.
      </div>
    </div>
  );
}

function formatVoteRemaining(sec: number): string {
  if (sec >= 3600) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return `${h} ч ${m} мин`;
  }
  if (sec >= 60) return `${Math.floor(sec / 60)} мин ${sec % 60} с`;
  return `${sec} с`;
}

export default function ConstructionPanel({
  worldId,
  game,
  siteId,
  open,
  onClose,
  onWalkingToConstruction,
}: {
  worldId: Id<'worlds'>;
  game: ServerGame;
  siteId: string | null;
  open: boolean;
  onClose: () => void;
  onWalkingToConstruction?: (siteId: string) => void;
}) {
  const deposit = useMutation(api.world.humanBuildDeposit);
  const castVote = useMutation(api.world.humanVote);
  const startVote = useMutation(api.world.humanStartVote);
  const approachConstruction = useMutation(api.world.humanApproachConstruction);
  const [approachBusy, setApproachBusy] = useState(false);
  const [showVoteForm, setShowVoteForm] = useState(false);
  const [voteQuestion, setVoteQuestion] = useState('');
  const [voteOptions, setVoteOptions] = useState<string[]>(['', '']);
  const [voteHours, setVoteHours] = useState('24');
  const [startVoteError, setStartVoteError] = useState<string | null>(null);
  const [startVoteBusy, setStartVoteBusy] = useState(false);
  const [sticks, setSticks] = useState('');
  const [stones, setStones] = useState('');
  const [gold, setGold] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [voteMessage, setVoteMessage] = useState<string | null>(null);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [voteBusy, setVoteBusy] = useState(false);
  const buyLand = useMutation(api.world.humanBuyLand);
  const buildHouse = useMutation(api.world.humanBuildHouse);
  const [landBusy, setLandBusy] = useState<string | null>(null);
  const [landError, setLandError] = useState<string | null>(null);
  const [buildBusy, setBuildBusy] = useState<string | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [houseModel, setHouseModel] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setMessage(null);
    setError(null);
    setVoteMessage(null);
    setVoteError(null);
    setShowVoteForm(false);
    setStartVoteError(null);
    setLandError(null);
    setLandBusy(null);
    setBuildError(null);
    setBuildBusy(null);
  }, [open, siteId]);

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

  const site = (game.world.constructions ?? []).find((s) => s.id === siteId);
  if (!site) return null;
  // Достроенная доска/мельница — больше не стройка: работают через BoardPanel / MillPanel.
  if (isCompletedFunctionalSite(site)) return null;
  const isTownHall = site.kind === 'town_hall';
  const isHouse = site.kind === 'house';
  const siteIcon =
    isTownHall ? '🏛' : isHouse ? '🏠' : site.kind === 'board' ? '📌' : site.kind === 'mill' ? '🌾' : '🏗';
  const houseBuildLabel = isHouse ? 'Строить свой дом' : 'Внести вклад';
  const treasuryGold = game.world.council?.gold ?? 0;
  const cityName = game.world.cityName;
  const voting = game.world.voting;
  const news = game.world.news ?? [];
  const lands = game.world.lands ?? [];

  const token = getPlayerToken();
  const human = [...game.world.players.values()].find((p) => p.human === token);
  const playerName = (id?: string): string =>
    id ? (game.playerDescriptions.get(id as any)?.name ?? id) : '';
  const inReach = human ? isOnConstructionInteraction(human.position, site) : false;
  const completed = site.status === 'completed';
  const isBuilding = site.status === 'building';

  // Предпросмотр как у лавки: издалека — пустое меню и кнопка, которая ведёт персонажа к зданию.
  if (!inReach) {
    const title = completed
      ? `${siteIcon} ${houseSiteDisplayName(site)}`
      : `🏗 Стройка: ${houseSiteDisplayName(site)}`;
    const actionLabel =
      isTownHall && completed ? 'Узнать новости' : isBuilding ? houseBuildLabel : 'Подойти';
    const hint =
      isTownHall && completed
        ? 'Подойди к ратуше и нажми «Узнать новости»'
        : isBuilding
          ? `Подойди к стройплощадке и нажми «${houseBuildLabel}»`
          : 'Подойди к зданию и нажми «Подойти»';
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
        onClick={onClose}
      >
        <div onClick={(e) => e.stopPropagation()}>
          <ExpandFromCenter open={open} className="w-[420px] max-w-[95vw]">
            <div className={PANEL_CLASS}>
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-2xl tracking-wider">{title}</h2>
                <button
                  className="text-brown-300 hover:text-brown-100 cursor-pointer"
                  onClick={onClose}
                >
                  ✕
                </button>
              </div>
              <div className="text-center text-brown-300 py-4">{hint}</div>
              <div className="flex justify-center">
                <button
                  className={`${BTN_CLASS} bg-amber-600 hover:bg-amber-500 border-amber-800 text-white ${approachBusy ? 'opacity-60' : ''}`}
                  disabled={approachBusy}
                  onClick={async () => {
                    setError(null);
                    setApproachBusy(true);
                    try {
                      await approachConstruction({
                        worldId,
                        token: getPlayerToken(),
                        siteId: site.id,
                      });
                      onWalkingToConstruction?.(site.id);
                    } catch (err: unknown) {
                      setError(err instanceof Error ? err.message : 'Не получается подойти');
                    } finally {
                      setApproachBusy(false);
                    }
                  }}
                >
                  {approachBusy ? 'Иду…' : actionLabel}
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

  const countItem = (itemType: string): number => {
    let n = 0;
    for (const cell of ((human as any)?.inventory ?? []) as any[]) {
      if (cell && cell.itemType === itemType) n += cell.count ?? 0;
    }
    return n;
  };
  const haveSticks = countItem('stick');
  const haveStones = countItem('stone');
  const haveGold = human?.gold ?? 0;

  const canContribute = human ? canContributeToConstruction(site, human.id) : false;
  const pct = completed ? 100 : Math.min(99, constructionPercent(site));
  const accepted = constructionAcceptedTotals(site);
  const quotas = resourceQuotasForCost(site.cost);
  const needSticks = Math.max(0, quotas.sticks - accepted.sticks);
  const needStones = Math.max(0, quotas.stones - accepted.stones);
  const needGold = constructionCapacityLeft(site);
  const paidValue = Math.max(0, site.cost - needGold);
  // Предметные требования стройки (владелец, 27.12.2026): молотки/ножи/верёвки.
  const toolsStatus = constructionToolsStatus(site);
  const toolsMissing = toolsStatus.filter((t) => t.have < t.need);
  const totals = site.contributions.reduce(
    (acc, c) => ({
      sticks: acc.sticks + c.sticks,
      stones: acc.stones + c.stones,
      gold: acc.gold + c.gold,
    }),
    { sticks: 0, stones: 0, gold: 0 },
  );

  const submit = async () => {
    setError(null);
    setMessage(null);
    const nSticks = Number(sticks || 0);
    const nStones = Number(stones || 0);
    const nGold = Number(gold || 0);
    if (![nSticks, nStones, nGold].every((n) => Number.isInteger(n) && n >= 0)) {
      setError('Введите целые неотрицательные числа');
      return;
    }
    if (nSticks + nStones + nGold <= 0) {
      setError('Внесите хотя бы один предмет или монеты');
      return;
    }
    setBusy(true);
    try {
      const res: any = await deposit({
        worldId,
        siteId: site.id,
        sticks: nSticks,
        stones: nStones,
        gold: nGold,
        token,
      });
      if (res?.message) {
        setMessage(res.message);
      }
      setSticks('');
      setStones('');
      setGold('');
    } catch (e: any) {
      setError(e?.data ?? e?.message ?? 'Не удалось внести вклад');
    } finally {
      setBusy(false);
    }
  };

  const submitTool = async (itemType: string) => {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const res: any = await deposit({
        worldId,
        siteId: site.id,
        items: [{ itemType, count: 1 }],
        token,
      });
      if (res?.message) setMessage(res.message);
    } catch (e: any) {
      setError(e?.data ?? e?.message ?? 'Не удалось сдать предмет');
    } finally {
      setBusy(false);
    }
  };

  const castBallot = async (ballotId: string, optionId: string) => {
    if (voteBusy) return;
    setVoteError(null);
    setVoteMessage(null);
    setVoteBusy(true);
    try {
      const res: any = await castVote({ worldId, ballotId, optionId, token });
      if (res?.optionLabel) setVoteMessage(`Голос засчитан: ${res.optionLabel}`);
    } catch (e: any) {
      setVoteError(e?.data ?? e?.message ?? 'Не удалось проголосовать');
    } finally {
      setVoteBusy(false);
    }
  };

  const submitNewVote = async () => {
    setStartVoteError(null);
    const options = voteOptions.map((s) => s.trim()).filter(Boolean);
    if (options.length < 2) {
      setStartVoteError('Нужно минимум 2 непустых варианта — каждый в своём поле');
      return;
    }
    if (options.length > 8) {
      setStartVoteError('Слишком много вариантов — не больше 8');
      return;
    }
    const hours = Number(voteHours);
    if (!Number.isFinite(hours) || hours < 0.02 || hours > 168) {
      setStartVoteError('Таймер — от 1 минуты до 168 часов');
      return;
    }
    setStartVoteBusy(true);
    try {
      await startVote({
        worldId,
        token: getPlayerToken(),
        question: voteQuestion,
        options,
        durationMs: Math.round(hours * 60 * 60 * 1000),
      });
      setShowVoteForm(false);
      setVoteQuestion('');
      setVoteOptions(['', '']);
      setVoteHours('24');
    } catch (e: any) {
      setStartVoteError(e?.data ?? e?.message ?? 'Не удалось запустить голосование');
    } finally {
      setStartVoteBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div onClick={(e) => e.stopPropagation()}>
        <ExpandFromCenter open={open} className="w-[560px] max-w-[95vw]">
          <div className={PANEL_CLASS}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-2xl tracking-wider">
                {completed
                  ? `${siteIcon} ${houseSiteDisplayName(site)}`
                  : `🏗 Стройка: ${houseSiteDisplayName(site)}`}
              </h2>
              <button
                className="text-brown-300 hover:text-brown-100 cursor-pointer"
                onClick={onClose}
              >
                ✕
              </button>
            </div>

            {/* Что даёт частный дом: видно и в ратуше, и в панели своего дома */}
            {isHouse && (
              <HousePerks
                title={completed ? '🏡 Ваш дом — что у вас есть' : '🏡 Что будет, когда дом достроится'}
              />
            )}

            {/* «О городе»: только в ратуше (казна, название, новости, голосование) */}
            {isTownHall && (
            <div className="mb-3 rounded border border-amber-700 bg-brown-700 p-3">
              <div className="mb-2">
                <div className="text-xs uppercase tracking-wider text-brown-300">🏛 О городе</div>
                <div className="text-sm text-brown-200">Город: {cityName ?? 'название ещё не выбрано'}</div>
              </div>
              <div className="flex items-center justify-between">
                <div className="text-xs text-brown-300">
                  Казна города <span className="opacity-80">(10% с покупок и золота строек · деньги за участки)</span>
                </div>
                <div className="font-display text-2xl text-amber-300 whitespace-nowrap">🪙 {treasuryGold}</div>
              </div>
            </div>
            )}

            {/* Участки: только в построенной ратуше и после открытия голосованием */}
            {isTownHall && completed && lands.length > 0 && (
              <div className="mb-3 rounded border border-brown-700 bg-brown-700 p-3">
                <div className="font-display text-base mb-2">🏞 Участки</div>
                <HousePerks title="🏡 Что вы получите вместе с домом" />
                {lands.length === 0 ? (
                  <div className="text-xs text-brown-300">Нет доступных участков.</div>
                ) : (
                  <div className="space-y-2">
                    {lands.map((l) => {
                      const owned = l.ownerId === human?.id;
                      const canAfford = (human?.gold ?? 0) >= l.price;
                      const selectedModel = (houseModel[l.id] ?? 'cottage') as 'cottage' | 'cottage_1' | 'cottage_2';
                      return (
                        <div key={l.id} className="flex items-center justify-between rounded border border-brown-800 bg-brown-800 p-2">
                          <div className="text-sm">
                            <div>
                              <span className="font-semibold">🏞 {landDisplayName(l)}</span>
                              {' · '}{l.price} 🪙
                              {' · '}
                              {owned ? (
                                <span>
                                  <span className="text-emerald-400">ваш</span>
                                  {l.house && (
                                    <>
                                      {' · '}🏠 {l.house.model}
                                    </>
                                  )}
                                </span>
                              ) : l.ownerId ? (
                                <span className="text-amber-400">
                                  куплен: {(l as any).ownerName ?? playerName(l.ownerId)}
                                </span>
                              ) : (
                                <span className="text-brown-300">свободен</span>
                              )}
                            </div>
                            <div className="text-[11px] text-brown-300 mt-0.5">
                              {landDisplayDescription(l)}
                            </div>
                          </div>
                          {!l.ownerId && (
                            <button
                              type="button"
                              disabled={landBusy === l.id || !canAfford}
                              className={`${BTN_CLASS} text-xs py-1 px-2 ${!canAfford ? 'opacity-50' : ''} ${landBusy === l.id ? 'opacity-50' : ''}`}
                              onClick={async () => {
                                setLandError(null);
                                setLandBusy(l.id);
                                try {
                                  await buyLand({ worldId, landId: l.id, token: getPlayerToken() });
                                } catch (e: any) {
                                  setLandError(e?.data ?? e?.message ?? 'Не удалось купить');
                                } finally {
                                  setLandBusy(null);
                                }
                              }}
                            >
                              {landBusy === l.id ? 'Покупаю…' : !canAfford ? 'Не хватает золота' : `Купить за ${l.price} 🪙`}
                            </button>
                          )}
                          {owned && !l.house && (
                            <div className="flex items-center gap-1">
                              <select
                                className="bg-brown-900 border border-brown-700 text-brown-100 text-xs py-1 px-2 rounded outline-none"
                                value={selectedModel}
                                onChange={(e) =>
                                  setHouseModel((prev) => ({ ...prev, [l.id]: e.target.value }))
                                }
                              >
                                {HOUSE_MODEL_IDS.map((m) => (
                                  <option key={m} value={m}>
                                    {m} — {HOUSE_PRICES[m]} 🪙
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={buildBusy === l.id}
                                className={`${BTN_CLASS} text-xs py-1 px-2 ${buildBusy === l.id ? 'opacity-50' : ''}`}
                                onClick={async () => {
                                  setBuildError(null);
                                  setBuildBusy(l.id);
                                  try {
                                    await buildHouse({
                                      worldId,
                                      landId: l.id,
                                      model: selectedModel,
                                      token: getPlayerToken(),
                                    });
                                  } catch (e: any) {
                                    setBuildError(e?.data ?? e?.message ?? 'Не удалось начать стройку');
                                  } finally {
                                    setBuildBusy(null);
                                  }
                                }}
                              >
                                {buildBusy === l.id ? 'Строю…' : `Построить дом`}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {(landError || buildError) && (
                  <div className="mt-2 text-xs text-red-400">
                    {landError ?? buildError}
                  </div>
                )}
              </div>
            )}

            {/* Городские новости у ратуши (постятся владельцем через Hermes) */}
            {isTownHall && news.length > 0 && (
              <div className="mb-3 rounded border border-brown-700 bg-brown-700 p-3">
                <div className="font-display text-base mb-2">📰 Новости города</div>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {[...news]
                    .sort((a, b) => b.createdAt - a.createdAt)
                    .map((n) => (
                      <div key={n.id} className="rounded border border-brown-800 bg-brown-800 p-2">
                        <div className="text-sm whitespace-pre-wrap">{n.text}</div>
                        <div className="mt-1 text-[11px] text-brown-300">
                          {n.authorName} ·{' '}
                          {new Date(n.createdAt).toLocaleString('ru-RU', {
                            timeZone: 'Europe/Moscow',
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Голосование: только в ратуше и когда включено владельцем */}
            {isTownHall && voting?.enabled && voting.ballot && (() => {
              const ballot = voting.ballot;
              const counts = tallyBallot(ballot as any);
              const previous = voting.previous;
              const previousCounts = previous ? tallyBallot(previous as any) : undefined;
              const round = ballot.round ?? 1;
              const secLeft =
                typeof ballot.endsAt === 'number'
                  ? Math.max(0, Math.ceil((ballot.endsAt - serverNow()) / 1000))
                  : undefined;
              const myOption = human
                ? ballot.votes.find((v) => v.playerId === human.id)?.optionId
                : undefined;
              const winner = ballot.winnerOptionId
                ? ballot.options.find((o) => o.id === ballot.winnerOptionId)
                : undefined;
              return (
                <div className="mb-3 rounded border border-brown-700 bg-brown-700 p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <div className="font-display text-base">🗳 {ballot.question}</div>
                    <div className="text-xs text-brown-300">
                      {ballot.status === 'open'
                        ? `голосование идёт${round >= 2 ? ' · 2-й тур' : ''}`
                        : 'закрыто'}
                      {ballot.status === 'open' && secLeft !== undefined
                        ? ` · ⏱ ${secLeft > 0 ? formatVoteRemaining(secLeft) : 'время вышло'}`
                        : ''}
                    </div>
                  </div>
                  {round >= 2 && previous && previousCounts && (
                    <div className="mb-2 text-xs text-brown-300">
                      1-й тур: {previous.options.map((o) => `${o.label} — ${previousCounts[o.id] ?? 0}`).join(' · ')}
                    </div>
                  )}
                  <div className="space-y-1">
                    {ballot.options.map((o) => {
                      const n = counts[o.id] ?? 0;
                      const mine = myOption === o.id;
                      return (
                        <button
                          key={o.id}
                          type="button"
                          disabled={ballot.status !== 'open' || voteBusy}
                          onClick={() => castBallot(ballot.id, o.id)}
                          className={
                            'w-full flex items-center justify-between rounded border px-3 py-2 text-sm '
                            + (mine
                              ? 'border-amber-400 bg-brown-800 text-amber-200'
                              : 'border-brown-900 bg-brown-800 hover:bg-brown-600 text-white')
                            + (ballot.status !== 'open' ? ' opacity-70 cursor-default' : ' cursor-pointer')
                          }
                        >
                          <span>{mine ? '✓ ' : ''}{o.label}</span>
                          <span className="text-xs opacity-80">{n} голос(ов)</span>
                        </button>
                      );
                    })}
                  </div>
                  {ballot.status === 'closed' && winner && (
                    <div className="mt-2 text-xs text-amber-300">
                      Итог: {winner.label} ({counts[winner.id] ?? 0} голос(ов))
                    </div>
                  )}
                  {voteError && <div className="mt-2 text-xs text-red-400">{voteError}</div>}
                  {voteMessage && <div className="mt-2 text-xs text-green-400">{voteMessage}</div>}
                  {ballot.status === 'open' && (
                    <div className="mt-2 text-xs text-brown-300">
                      Один голос на жителя; до закрытия можно передумать — выбери другой вариант.
                      {round >= 2 ? ' Идёт второй тур: в бюллетене только финалисты.' : ''}
                      {' '}Закроется само, когда проголосуют все жители или истечёт таймер.
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Запуск нового голосования человеком из ратуши */}
            {isTownHall && completed && voting?.ballot?.status !== 'open' && (
              <div className="mb-3 rounded border border-brown-700 bg-brown-700 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="font-display text-base">🗳 Городское голосование</div>
                  {!showVoteForm && (
                    <button
                      type="button"
                      className={`${BTN_CLASS} bg-amber-600 hover:bg-amber-500 border-amber-800 text-white text-sm py-1 px-2`}
                      onClick={() => {
                        setShowVoteForm(true);
                        setStartVoteError(null);
                      }}
                    >
                      Инициировать голосование
                    </button>
                  )}
                </div>
                {!showVoteForm ? (
                  <div className="text-xs text-brown-300">
                    Запусти голосование жителей: вопрос, 2–8 вариантов и таймер. Горожане увидят
                    бюллетень в снимке и начнут голосовать; закроется само, когда проголосуют все
                    или истечёт время.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    <input
                      type="text"
                      maxLength={200}
                      className="w-full bg-brown-900 border border-brown-700 text-brown-100 p-2 text-sm rounded outline-none"
                      placeholder="Вопрос (например: Что построить из казны?)"
                      value={voteQuestion}
                      onChange={(e) => setVoteQuestion(e.target.value)}
                    />
                    <div className="text-xs text-brown-300">
                      Каждый вариант — отдельное поле. Пробелы внутри варианта допустимы:
                      «Сталелитейный завод» — это один вариант, а не два.
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {voteOptions.map((val, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <span className="text-xs text-brown-300 w-20 shrink-0">Вариант {i + 1}</span>
                          <input
                            type="text"
                            maxLength={80}
                            className="flex-1 min-w-0 bg-brown-900 border border-brown-700 text-brown-100 p-2 text-sm rounded outline-none"
                            placeholder={
                              i === 0
                                ? 'Например: Сталелитейный завод'
                                : i === 1
                                  ? 'Например: Библиотека'
                                  : `Вариант ${i + 1}`
                            }
                            value={val}
                            onChange={(e) =>
                              setVoteOptions((prev) =>
                                prev.map((v, idx) => (idx === i ? e.target.value : v)),
                              )
                            }
                          />
                          {voteOptions.length > 2 && (
                            <button
                              type="button"
                              title="Убрать вариант"
                              className="text-brown-300 hover:text-red-300 px-1 cursor-pointer"
                              onClick={() =>
                                setVoteOptions((prev) => prev.filter((_, idx) => idx !== i))
                              }
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-brown-300">
                        Заполнено вариантов: {voteOptions.filter((v) => v.trim()).length} (от 2 до 8)
                      </span>
                      <button
                        type="button"
                        className={`${BTN_CLASS} text-xs py-1 px-2 ${voteOptions.length >= 8 ? 'opacity-40 cursor-not-allowed' : ''}`}
                        disabled={voteOptions.length >= 8}
                        onClick={() =>
                          setVoteOptions((prev) => (prev.length < 8 ? [...prev, ''] : prev))
                        }
                      >
                        + Добавить вариант
                      </button>
                    </div>
                    <label className="text-xs text-brown-300 flex items-center gap-2">
                      Таймер, часов:
                      <input
                        type="number"
                        min={0.02}
                        max={168}
                        step={1}
                        className="w-20 bg-brown-900 border border-brown-700 text-brown-100 p-1 text-sm rounded outline-none"
                        value={voteHours}
                        onChange={(e) => setVoteHours(e.target.value)}
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={`${BTN_CLASS} bg-amber-600 hover:bg-amber-500 border-amber-800 text-white text-sm py-1 px-2 ${startVoteBusy ? 'opacity-60' : ''}`}
                        disabled={startVoteBusy}
                        onClick={submitNewVote}
                      >
                        {startVoteBusy ? 'Запускаю…' : 'Запустить голосование'}
                      </button>
                      <button
                        type="button"
                        className={`${BTN_CLASS} text-sm py-1 px-2`}
                        disabled={startVoteBusy}
                        onClick={() => {
                          setShowVoteForm(false);
                          setStartVoteError(null);
                        }}
                      >
                        Отмена
                      </button>
                    </div>
                    {startVoteError && (
                      <div className="text-xs text-red-400">{startVoteError}</div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Блоки строительства (прогресс, остаток, склад) — только пока стройка идёт;
                у достроенной ратуши/дома их нет (остаются функция города / perks дома). */}
            {!completed && (
            <>
            {/* Progress */}
            <div className="mb-3">
              <div className="flex items-center justify-between text-sm mb-1">
                <span>{completed ? 'Строительство завершено' : 'Идёт строительство'}</span>
                <span className="font-semibold">{pct}%</span>
              </div>
              <div className="h-3 w-full bg-brown-900 border border-brown-700 rounded overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all duration-500"
                  style={{ width: `${pct}%` }}
                />
              </div>
              {!completed && (
                <p className="text-xs text-brown-300 mt-1">
                  Стройка идёт сама, пока на складе есть материалы или деньги. Сначала расходуются
                  палки и камни, затем золото. С ресурсами быстрее до 25%.
                </p>
              )}
            </div>

            {/* Всего нужно для стройки (особенно важно для дома) */}
            {!completed && (
              <div className="mb-3 rounded border border-amber-700 bg-brown-700 p-3 text-xs">
                <div className="font-semibold text-sm mb-1">
                  {isHouse ? '🏠 Чтобы построить дом' : '🏗 Чтобы завершить стройку'}
                </div>
                <div>
                  Цена: <span className="font-semibold">{site.cost} 🪙</span>. Лимиты по квоте:{' '}
                  <span className="font-semibold">до 🪵 {quotas.sticks} палок</span> и{' '}
                  <span className="font-semibold">до 🪨 {quotas.stones} камней</span> (каждый предмет
                  закрывает 10 🪙 стоимости); всё остальное можно внести золотом — вплоть до полной
                  оплаты {site.cost} 🪙.
                </div>
                <div className="text-brown-300 mt-1">
                  Внесено по стоимости: {paidValue} / {site.cost} 🪙; осталось {needGold} 🪙
                  (золотом или ресурсами).
                </div>
                {toolsStatus.length > 0 && (
                  <div className="text-amber-200 mt-1">
                    ⚒ Предметы (без них стройка не завершится):{' '}
                    {toolsStatus.map((t) => `${t.label} ${Math.min(t.have, t.need)} из ${t.need}`).join(', ')}
                  </div>
                )}
              </div>
            )}

            {/* Need / remaining */}
            <div className="grid grid-cols-3 gap-2 mb-3 text-xs">
              <div className="rounded border border-brown-700 bg-brown-700 p-2">
                <div className="text-brown-300">Осталось палок</div>
                <div className="text-base font-semibold">🪵 {needSticks}</div>
              </div>
              <div className="rounded border border-brown-700 bg-brown-700 p-2">
                <div className="text-brown-300">Осталось камней</div>
                <div className="text-base font-semibold">🪨 {needStones}</div>
              </div>
              <div className="rounded border border-brown-700 bg-brown-700 p-2">
                <div className="text-brown-300">Осталось по стоимости (золотом или ресурсами)</div>
                <div className="text-base font-semibold">🪙 {needGold}</div>
              </div>
            </div>

            {/* Storage */}
            <div className="text-xs mb-3 text-brown-300">
              На складе (ещё не потрачено): палок {site.storage.sticks} · камней {site.storage.stones} · золота{' '}
              {site.storage.gold}. Всего внесено за всё время: палок {totals.sticks} · камней {totals.stones} ·
              золота {totals.gold}.
              <div className="mt-1 opacity-80">
                Внесённое стройка сама расходует на прогресс, поэтому склад может быть пуст, хотя
                вклады уже дали построенное.
              </div>
            </div>
            </>
            )}

            {/* Contribution form */}
            {!completed && (
              <div className="mb-3 border-t border-brown-700 pt-3">
                {!canContribute && (
                  <p className="text-xs text-amber-400">
                    В частную стройку может вносить только владелец.
                  </p>
                )}
                {canContribute && (
                  <>
                    <div className="grid grid-cols-3 gap-2 mb-2">
                      <label className="text-xs">
                        <span className="block mb-1">
                          Палки (всего нужно {quotas.sticks}, в кармане: {haveSticks})
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={Math.max(0, Math.min(haveSticks, needSticks))}
                          value={sticks}
                          onChange={(e) => setSticks(e.target.value)}
                          placeholder="0"
                          className="w-full bg-brown-900 border border-brown-700 text-brown-100 p-2 rounded outline-none"
                        />
                      </label>
                      <label className="text-xs">
                        <span className="block mb-1">
                          Камни (всего нужно {quotas.stones}, в кармане: {haveStones})
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={Math.max(0, Math.min(haveStones, needStones))}
                          value={stones}
                          onChange={(e) => setStones(e.target.value)}
                          placeholder="0"
                          className="w-full bg-brown-900 border border-brown-700 text-brown-100 p-2 rounded outline-none"
                        />
                      </label>
                      <label className="text-xs">
                        <span className="block mb-1">
                          Золото (осталось {needGold}, в кошельке: {haveGold})
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={Math.max(0, Math.min(haveGold, needGold))}
                          value={gold}
                          onChange={(e) => setGold(e.target.value)}
                          placeholder="0"
                          className="w-full bg-brown-900 border border-brown-700 text-brown-100 p-2 rounded outline-none"
                        />
                      </label>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-brown-300">
                        {site.ownerId
                          ? isHouse
                            ? 'Вы строите свой дом: вносите палки, камни или золото. Лишнее вернётся в карман с сообщением.'
                            : 'Вклад вносит только владелец дома. Лишнее вернётся в карман с сообщением.'
                          : 'Вклад публичный. Лишнее вернётся в карман с сообщением.'}
                      </span>
                      <button
                        className={`${BTN_CLASS} ${busy ? 'opacity-50 cursor-not-allowed' : ''}`}
                        disabled={busy || needSticks + needStones + needGold <= 0}
                        onClick={submit}
                      >
                        {houseBuildLabel}
                      </button>
                    </div>
                    {toolsMissing.length > 0 && (
                      <div className="mt-3 rounded border border-amber-700 bg-brown-700 p-2 text-xs">
                        <div className="font-semibold mb-1">⚒ Стройке нужны предметы:</div>
                        {toolsMissing.map((t) => {
                          const pick = t.itemTypes.find((it) => countItem(it) > 0);
                          return (
                            <div key={t.label} className="flex items-center justify-between gap-2 mb-1">
                              <span>
                                {t.label}: сдано {t.have} из {t.need}
                              </span>
                              {pick ? (
                                <button
                                  className={`${BTN_CLASS} ${busy ? 'opacity-50 cursor-not-allowed' : ''}`}
                                  disabled={busy}
                                  onClick={() => submitTool(pick)}
                                >
                                  Сдать: {getItemType(pick)?.name ?? pick}
                                </button>
                              ) : (
                                <span className="text-brown-300">
                                  нет в инвентаре ({t.itemTypes.map((it) => getItemType(it)?.name ?? it).join(' / ')})
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
                {message && <p className="text-xs text-emerald-400 mt-2">{message}</p>}
                {error && <p className="text-xs text-amber-400 mt-2">{error}</p>}
              </div>
            )}

            {/* Public ledger — только пока стройка идёт (после завершения вклады не показываем) */}
            {!completed && site.ownerId === undefined && (
            <div className="border-t border-brown-700 pt-3">
              <div className="text-sm font-semibold mb-2">Публичный журнал вкладов</div>
              <div className="max-h-[180px] overflow-y-auto">
                {site.contributions.length === 0 && (
                  <p className="text-xs text-brown-300">Пока никто не вносил вклад.</p>
                )}
                {[...site.contributions]
                  .map((c) => ({
                    ...c,
                    value: c.sticks * CONSTRUCTION_STICK_VALUE + c.stones * CONSTRUCTION_STONE_VALUE + c.gold,
                  }))
                  .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'ru') || a.playerId.localeCompare(b.playerId))
                  .map((c, index) => (
                  <div
                    key={c.playerId}
                    className="flex items-center justify-between text-xs py-1 border-b border-brown-700 last:border-0"
                  >
                    <span className="font-semibold">
                      {index + 1}. {c.name}
                    </span>
                    <span className="text-brown-300">
                      {c.sticks > 0 && <>палки {c.sticks} </>}
                      {c.stones > 0 && <>камни {c.stones} </>}
                      {c.gold > 0 && <>золото {c.gold}</>}
                      {c.sticks === 0 && c.stones === 0 && c.gold === 0 && '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            )}
          </div>
        </ExpandFromCenter>
      </div>
    </div>
  );
}

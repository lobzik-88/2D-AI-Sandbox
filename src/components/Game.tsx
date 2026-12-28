import { useEffect, useRef, useState } from 'react';
import PixiGame from './PixiGame.tsx';

import { useElementSize } from 'usehooks-ts';
import { Stage } from '@pixi/react';
import { ConvexProvider, useConvex, useQuery, useMutation } from 'convex/react';
import PlayerDetails from './PlayerDetails.tsx';
import InventoryPanel from './InventoryPanel.tsx';
import { api } from '../../convex/_generated/api';
import { useWorldHeartbeat } from '../hooks/useWorldHeartbeat.ts';
import { useHistoricalTime } from '../hooks/useHistoricalTime.ts';
import { DebugTimeManager } from './DebugTimeManager.tsx';
import { GameId } from '../../convex/aiTown/ids.ts';
import { useServerGame } from '../hooks/serverGame.ts';
import ShopPopup from './ShopPopup.tsx';
import BoardPanel from './BoardPanel.tsx';
import ConstructionPanel from './ConstructionPanel.tsx';
import MillPanel from './MillPanel.tsx';
import { NOTE_TTL_MS, boardsFor, allBoardDef, installedBoardIds, isOnBoardActiveTile, isTownHallCompleted, type BoardNote , constructionBoardText } from '../../convex/aiTown/board';
import { constructionPercent, isOnConstructionInteraction, isCompletedFunctionalSite } from '../../convex/aiTown/construction';
import { isMillRestored, isNearMill } from '../../convex/aiTown/millInputs.ts';
import TradeWindow from './TradeWindow.tsx';
import { getPlayerToken } from '../playerToken.ts';
import { toastOnError } from '../toasts.ts';
import { toast } from 'react-toastify';
import { plotStage, nodeReady } from '../../convex/aiTown/forage.ts';
import { ZONES, findZoneAt } from '../../data/zones.ts';
import { shopByZone } from '../../convex/aiTown/shop.ts';
import { houseSiteDisplayName } from '../../convex/aiTown/lands.ts';
import { effectiveGameNow } from '../../convex/aiTown/resume.ts';
import { clockOffsetMs } from '../../convex/aiTown/serverClock.ts';
import { serverNow, setServerClockOffset } from '../serverClock.ts';
import { t } from '../../convex/i18n';
import { useLocale } from '../locale';

export const SHOW_DEBUG_UI = !!import.meta.env.VITE_SHOW_DEBUG_UI;

type GroundItem = { id: string; type: string; position: { x: number; y: number } };

export default function Game() {
  const lang = useLocale();
  const convex = useConvex();
  const [selectedElement, setSelectedElement] = useState<{
    kind: 'player';
    id: GameId<'players'>;
  }>();
  const [selectedGroundItem, setSelectedGroundItem] = useState<GroundItem | null>(null);
  const [shopId, setShopId] = useState<string | null>(null);
  const [pendingShopId, setPendingShopId] = useState<string | null>(null);
  const shopOpen = shopId !== null;
  const [boardId, setBoardId] = useState<string | null>(null);
  const [pendingBoardId, setPendingBoardId] = useState<string | null>(null);
  const boardOpen = boardId !== null;
  const [constructionSiteId, setConstructionSiteId] = useState<string | null>(null);
  const [pendingConstructionSiteId, setPendingConstructionSiteId] = useState<string | null>(null);
  const constructionOpen = constructionSiteId !== null;
  const [millOpen, setMillOpen] = useState(false);
  const [gameWrapperRef, { width, height }] = useElementSize();

  const worldStatus = useQuery(api.world.defaultWorldStatus);
  const worldId = worldStatus?.worldId;
  const engineId = worldStatus?.engineId;

  // Поправка часов клиента по серверу (24.12.2026): если локальные часы отстают,
  // таймеры работ/крафтов показывали «15 с» на 5-секундной работе. Раз в 30 с
  // сверяемся с сервером; поправку читают serverNow() в компонентах таймеров.
  const [clockNonce, setClockNonce] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setClockNonce(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const serverTimeSample = useQuery(api.world.serverNow, { nonce: clockNonce });
  useEffect(() => {
    if (serverTimeSample !== undefined) {
      setServerClockOffset(clockOffsetMs(serverTimeSample, Date.now()));
    }
  }, [serverTimeSample]);

  const game = useServerGame(worldId);
  // Единые игровые часы: на паузе замирают на последнем тике движка (pausedAt),
  // чтобы рост растений/прогресс-бары не тикали во время паузы. Время — серверное.
  const gameNow = effectiveGameNow(worldStatus?.status, worldStatus?.pausedAt, serverNow());

  // Context action for the human ("🤝 Взаимодействовать"): what can be done right where the character stands.
  const humanToken = useQuery(api.world.userStatus, worldId ? { worldId, token: getPlayerToken() } : 'skip');
  const mPlantSeed = useMutation(api.world.humanPlantSeed);
  const mWaterPlot = useMutation(api.world.humanWaterPlot);
  const mHarvestPlot = useMutation(api.world.humanHarvestPlot);
  const mStealCrop = useMutation(api.world.humanStealCrop);
  const mPickApple = useMutation(api.world.humanPickApple);
  const mStealApple = useMutation(api.world.humanStealApple);
  const mGatherNode = useMutation(api.world.humanGatherNode);
  const mFish = useMutation(api.world.humanFish);
  const mCollectWater = useMutation(api.world.humanCollectWater);

  // Send a periodic heartbeat to our world to keep it alive.
  useWorldHeartbeat();

  const worldState = useQuery(api.world.worldState, worldId ? { worldId } : 'skip');
  const { historicalTime, timeManager } = useHistoricalTime(worldState?.engine);

  const scrollViewRef = useRef<HTMLDivElement>(null);
  // Одно уведомление «занят» на текущую работу для нижних кнопок; повторные клики не шлём.
  const busyNoticeUntilRef = useRef<number | null>(null);

  // Reopen the shop popup when the human arrives at the shop they queued a trade walk to.
  useEffect(() => {
    if (!pendingShopId || !game) return;
    const h = [...game.world.players.values()].find((p) => p.human === (humanToken ?? null));
    if (!h) {
      setPendingShopId(null);
      return;
    }
    const zone = findZoneAt(ZONES, Math.floor(h.position.x), Math.floor(h.position.y));
    if (zone?.kind === 'shop' && shopByZone(zone.id)?.id === pendingShopId) {
      setShopId(pendingShopId);
      setPendingShopId(null);
    }
  }, [pendingShopId, game, humanToken]);

  // Reopen the board panel once the human reaches the active tile of the board they walked to.
  useEffect(() => {
    if (!pendingBoardId || !game) return;
    const h = [...game.world.players.values()].find((p) => p.human === (humanToken ?? null));
    if (!h) {
      setPendingBoardId(null);
      return;
    }
    const def = allBoardDef(
      pendingBoardId,
      isTownHallCompleted(game.world.constructions),
      installedBoardIds(game.world.constructions),
    );
    if (isOnBoardActiveTile(h.position, def)) {
      setBoardId(pendingBoardId);
      setPendingBoardId(null);
    }
  }, [pendingBoardId, game, humanToken]);

  // Reopen the construction panel once the human reaches the ring tile they walked to.
  useEffect(() => {
    if (!pendingConstructionSiteId || !game) return;
    const h = [...game.world.players.values()].find((p) => p.human === (humanToken ?? null));
    if (!h) {
      setPendingConstructionSiteId(null);
      return;
    }
    const site = (game.world.constructions ?? []).find((s) => s.id === pendingConstructionSiteId);
    if (site && isOnConstructionInteraction(h.position, site)) {
      setConstructionSiteId(pendingConstructionSiteId);
      setPendingConstructionSiteId(null);
    }
  }, [pendingConstructionSiteId, game, humanToken]);

  const handleShopClick = (id: string) => {
    setShopId(id);
  };

  const handleBoardClick = (id: string) => {
    setBoardId(id);
  };

  if (!worldId || !engineId || !game) {
    return null;
  }

  // What the character can interact with right now: fishing spot > plot/node in reach > water at the bank.
  let interaction: { label: string; run: () => Promise<unknown> } | null = null;
  let extraInteraction: { label: string; run: () => Promise<unknown> } | null = null;
  const human = [...game.world.players.values()].find((p) => p.human === (humanToken ?? null));
  if (human) {
    const px = human.position.x;
    const py = human.position.y;
    const now = gameNow;
    const wm = game.worldMap;
    // 1) Fishing spot in reach (same Chebyshev margin 2 as the server's fish input).
    let fishSpot: { id: string; d: number } | undefined;
    for (const z of wm.zones) {
      if (z.kind !== 'fishing') continue;
      const b = z.bounds;
      if (px < b.x - 2 || px > b.x + b.width + 2 || py < b.y - 2 || py > b.y + b.height + 2) continue;
      const d = Math.hypot(px - (b.x + b.width / 2), py - (b.y + b.height / 2));
      if (!fishSpot || d < fishSpot.d) fishSpot = { id: z.id, d };
    }
    if (fishSpot) {
      const spotId = fishSpot.id;
      interaction = { label: t(lang, 'ui.game.act.fish'), run: () => mFish({ worldId, spotId }) };
    }
    // 2) Nearest plot / apple tree / node within reach (server checks distToTile <= 1.5).
    if (!interaction) {
      type Act = { label: string; run: () => Promise<unknown> };
      let best: { d: number; primary: Act; extra?: Act } | null = null;
      const countItem = (type: string): number =>
        (human.inventory ?? []).reduce(
          (sum, c) => sum + (c && c.itemType === type ? c.count : 0),
          0,
        );
      for (const pl of game.world.plots ?? []) {
        const d = Math.hypot(px - (pl.x + 0.5), py - (pl.y + 0.5));
        if (d > 1.5 || (best && d >= best.d)) continue;
        const stage = plotStage(pl, now);
        const isPrivate = !!pl.ownerId;
        const isOwn = isPrivate && pl.ownerId === human.id;
        if (isPrivate && !isOwn) {
          if (stage === 'ripe') {
            const ownerName = game.playerDescriptions.get(pl.ownerId as any)?.name ?? pl.ownerId;
            best = { d, primary: { label: t(lang, 'ui.game.act.stealCrop', { owner: ownerName ?? '' }), run: () => mStealCrop({ worldId, plotId: pl.id }) } };
          }
          continue;
        }
        if (stage === 'empty') {
          const choices: { label: string; seedType: 'wheat' | 'flax' }[] = [];
          if (countItem('wheat_seeds') > 0) choices.push({ label: t(lang, 'ui.game.seed.wheat'), seedType: 'wheat' });
          if (countItem('flax_seeds') > 0) choices.push({ label: t(lang, 'ui.game.seed.flax'), seedType: 'flax' });
          if (choices.length === 0) continue;
          const mk = (c: { label: string; seedType: 'wheat' | 'flax' }): Act => ({
            label: t(lang, 'ui.game.act.prefix', { label: c.label }),
            run: () => mPlantSeed({ worldId, plotId: pl.id, seedType: c.seedType }),
          });
          best = { d, primary: mk(choices[0]), ...(choices[1] ? { extra: mk(choices[1]) } : {}) };
        } else if (stage === 'planted') {
          best = { d, primary: { label: t(lang, 'ui.game.act.water'), run: () => mWaterPlot({ worldId, plotId: pl.id }) } };
        } else if (stage === 'ripe') {
          best = { d, primary: { label: t(lang, 'ui.game.act.harvest'), run: () => mHarvestPlot({ worldId, plotId: pl.id }) } };
        }
      }
      for (const tr of game.world.appleTrees ?? []) {
        const d = Math.hypot(px - (tr.x + 0.5), py - (tr.y + 0.5));
        if (d > 1.5 || (best && d >= best.d)) continue;
        if (tr.apples <= 0) continue;
        const isForeign = !!tr.ownerId && tr.ownerId !== human.id;
        if (isForeign) {
          const ownerName = game.playerDescriptions.get(tr.ownerId as any)?.name ?? tr.ownerId;
          best = { d, primary: { label: t(lang, 'ui.game.act.stealApple', { owner: ownerName ?? '' }), run: () => mStealApple({ worldId, treeId: tr.id }) } };
        } else {
          best = { d, primary: { label: t(lang, 'ui.game.act.pickApple'), run: () => mPickApple({ worldId, treeId: tr.id }) } };
        }
      }
      const recoveryUntil = (human as any).gatherCooldownUntil ?? 0;
      if (now < recoveryUntil) {
        // Персонаж переводит дух после добычи камня — кнопку добычи не показываем.
      } else {
        for (const nd of game.world.nodes ?? []) {
          const d = Math.hypot(px - (nd.x + 0.5), py - (nd.y + 0.5));
          if (d > 1.5 || (best && d >= best.d)) continue;
          if (!nodeReady(nd, now)) continue;
          best = { d, primary: { label: t(lang, 'ui.game.act.gather'), run: () => mGatherNode({ worldId, nodeId: nd.id }) } };
        }
      }
      if (best) {
        interaction = best.primary;
        extraInteraction = best.extra ?? null;
      }
    }
    // 3) Construction site: can contribute from the ring tiles (south/west/east).
    if (!interaction) {
      for (const site of game.world.constructions ?? []) {
        // Достроенная доска/мельница — больше не стройка: у них свой функционал (BoardPanel / MillPanel).
        if (isCompletedFunctionalSite(site)) continue;
        if (!isOnConstructionInteraction(human.position, site)) continue;
        if (site.status === 'building') {
          interaction = {
            label: t(lang, 'ui.game.act.site', { action: site.kind === 'house' ? t(lang, 'ui.game.site.buildHouse') : t(lang, 'ui.game.site.contribute'), name: houseSiteDisplayName(site, lang), percent: Math.min(99, constructionPercent(site)) }),
            run: async () => {
              setConstructionSiteId(site.id);
            },
          };
        } else {
          interaction = {
            label: site.kind === 'town_hall' ? t(lang, 'ui.game.act.townHall', { name: houseSiteDisplayName(site, lang) }) : t(lang, 'ui.game.act.building', { name: houseSiteDisplayName(site, lang) }),
            run: async () => {
              setConstructionSiteId(site.id);
            },
          };
        }
        break;
      }
    }
    // 3b) Восстановленная мельница: рядом с ней — кнопка «Мельница» (открывает MillPanel).
    if (!interaction && isMillRestored(game.world) && isNearMill(human.position)) {
      interaction = {
        label: t(lang, 'ui.game.act.mill'),
        run: async () => {
          setMillOpen(true);
        },
      };
    }
    // 4) Static / interactive board active tiles: read-only board opens here too.
    if (!interaction) {
      const activeBoardDefs = boardsFor(
        isTownHallCompleted(game.world.constructions),
        installedBoardIds(game.world.constructions),
      );
      const b = activeBoardDefs.find((board) => isOnBoardActiveTile(human.position, board));
      if (b) {
        interaction = {
          label: b.staticText ? t(lang, 'ui.game.act.readNotice') : t(lang, 'ui.game.act.board'),
          run: async () => {
            setBoardId(b.id);
          },
        };
      }
    }
    // 5) Water at the bank: collect water (any shore tile next to water, even outside the water zone bounds).
    if (!interaction && wm.isWaterNear(px, py)) {
      interaction = { label: t(lang, 'ui.game.act.collectWater'), run: () => mCollectWater({ worldId }) };
    }
  }
  return (
    <>
      {SHOW_DEBUG_UI && <DebugTimeManager timeManager={timeManager} width={200} height={100} />}
      <div className="mx-auto w-full max-w grid grid-rows-[240px_1fr] lg:grid-rows-[1fr] lg:grid-cols-[1fr_auto] lg:grow max-w-[1684px] min-h-[480px] game-frame">
        {/* Game area */}
        <div className="relative overflow-hidden bg-brown-900" ref={gameWrapperRef}>
          <div className="absolute inset-0">
            <div className="container">
              <Stage width={width} height={height} options={{ backgroundColor: 0x7ab5ff }}>
                {/* Re-propagate context because contexts are not shared between renderers.
https://github.com/michalochman/react-pixi-fiber/issues/145#issuecomment-531549215 */}
                <ConvexProvider client={convex}>
                  <PixiGame
                    game={game}
                    worldId={worldId}
                    engineId={engineId}
                    width={width}
                    height={height}
                    historicalTime={historicalTime}
                    now={gameNow}
                    setSelectedElement={setSelectedElement}
                    onGroundItemClick={setSelectedGroundItem}
                    onShopClick={handleShopClick}
                    onBoardClick={handleBoardClick}
                    onConstructionClick={(id) => setConstructionSiteId(id)}
                    onMillClick={() => setMillOpen(true)}
                  />
                </ConvexProvider>
              </Stage>
            </div>
          </div>
          {/* Context action button: appears when the character stands next to something interactive (water, fishing spot, plot, node). */}
          {(interaction || extraInteraction) && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex gap-2 items-center">
              {[interaction, extraInteraction].filter(Boolean).map((act, i) => (
                <button
                  key={i}
                  className="px-4 py-2 rounded bg-brown-700 hover:bg-brown-600 text-white border border-brown-900 text-sm shadow-lg cursor-pointer whitespace-nowrap"
                  onClick={() => {
                    const work = (human as any)?.pendingWork;
                    if (work && work.until > gameNow) {
                      if (busyNoticeUntilRef.current !== work.until) {
                        busyNoticeUntilRef.current = work.until;
                        const sec = Math.max(1, Math.ceil((work.until - gameNow) / 1000));
                        toast.info(t(lang, 'ui.game.act.busy', { sec }), {
                          autoClose: Math.min(Math.max(sec * 1000, 1500), 10000),
                        });
                      }
                      return;
                    }
                    busyNoticeUntilRef.current = null;
                    void toastOnError(act!.run()).catch(() => {});
                  }}
                >
                  {act!.label}
                </button>
              ))}
            </div>
          )}
          {/* Overlay for ground-item selection — rendered on top of the canvas */}
          {selectedGroundItem && (
            <button
              className="absolute top-2 right-2 z-40 bg-brown-800 text-brown-100 px-3 py-1 rounded border border-brown-600 text-sm"
              onClick={() => setSelectedGroundItem(null)}
            >
              ✕
            </button>
          )}
        </div>
        {/* ShopPopup overlay (das-36) */}
        {worldId && (
          <ShopPopup
            worldId={worldId}
            game={game}
            open={shopOpen}
            shopId={shopId ?? 'shop:0'}
            onClose={() => setShopId(null)}
            onWalkingToShop={setPendingShopId}
          />
        )}
        {/* Board panel overlay (DOM — must live outside <Stage>, like ShopPopup) */}
        {worldId && (() => {
          const def = allBoardDef(
            boardId ?? 'board:0',
            isTownHallCompleted(game.world.constructions),
            installedBoardIds(game.world.constructions),
          );
          const h = [...game.world.players.values()].find((p) => p.human === (humanToken ?? null));
          const inReach = h ? isOnBoardActiveTile(h.position, def) : false;
          return (
            <BoardPanel
              worldId={worldId}
              boardId={def.id}
              notes={((game.world.notes ?? []) as BoardNote[]).filter((n) => gameNow - n.createdAt < NOTE_TTL_MS)}
              open={boardOpen}
              onClose={() => setBoardId(null)}
              staticText={def.staticText ? constructionBoardText(lang) : undefined}
              title={def.staticText ? t(lang, 'ui.game.board.townHallSite') : undefined}
              inReach={inReach}
              onWalkingToBoard={setPendingBoardId}
            />
          );
        })()}
        {/* Mill panel (DOM overlay) */}
        {worldId && (
          <MillPanel
            worldId={worldId}
            game={game}
            open={millOpen}
            onClose={() => setMillOpen(false)}
            now={gameNow}
          />
        )}
        {/* Construction contribution panel (DOM overlay) */}
        {worldId && (
          <ConstructionPanel
            worldId={worldId}
            game={game}
            siteId={constructionSiteId}
            open={constructionOpen}
            onClose={() => setConstructionSiteId(null)}
            onWalkingToConstruction={setPendingConstructionSiteId}
          />
        )}
        <div
          className="flex flex-col overflow-y-auto shrink-0 px-4 py-6 sm:px-6 lg:w-96 xl:pr-6 border-t-8 sm:border-t-0 sm:border-l-8 border-brown-900  bg-brown-800 text-brown-100"
          ref={scrollViewRef}
        >
          <InventoryPanel
            worldId={worldId}
            game={game}
            selectedGroundItem={selectedGroundItem}
            onCloseGroundItem={() => setSelectedGroundItem(null)}
          />
          <TradeWindow worldId={worldId} game={game} />
          <PlayerDetails
            worldId={worldId}
            engineId={engineId}
            game={game}
            playerId={selectedElement?.id}
            setSelectedElement={setSelectedElement}
            scrollViewRef={scrollViewRef}
          />
        </div>
      </div>
    </>
  );
}

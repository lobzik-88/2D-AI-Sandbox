import * as PIXI from 'pixi.js';
import { useApp } from '@pixi/react';
import { Player, SelectElement } from './Player.tsx';
import { WorldItem } from './WorldItem.tsx';
import { useEffect, useRef, useState } from 'react';
import { PixiStaticMap, PixiOverheadSprites } from './PixiStaticMap.tsx';
import PixiViewport from './PixiViewport.tsx';
import { Viewport } from 'pixi-viewport';
import { Id } from '../../convex/_generated/dataModel';
import { useQuery, useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api.js';
import { SerializedWorldItem } from '../../convex/aiTown/world.ts';
import { useSendInput } from '../hooks/sendInput.ts';
import { toastOnError } from '../toasts.ts';
import { toast } from 'react-toastify';
import { DebugPath } from './DebugPath.tsx';
import { PositionIndicator } from './PositionIndicator.tsx';
import { SHOW_DEBUG_UI } from './Game.tsx';
import { Container, Text, Graphics } from '@pixi/react';
import { Graphics as PixiGraphics } from 'pixi.js';
import { TextStyle } from 'pixi.js';
import { ServerGame } from '../hooks/serverGame.ts';
import { getPlayerToken } from '../playerToken';
import { SHOP_DEFS } from '../../convex/aiTown/shop';
import { findZoneAt, ZONES } from '../../data/zones.ts';
import { ForageLayer } from './ForageLayer.tsx';
import { AppleTreeLayer } from './AppleTreeLayer.tsx';
import { CAMPFIRE } from '../../convex/constants.ts';
import { activeBoards, boardAtOrActiveTile, installedBoardIds, isTownHallCompleted } from '../../convex/aiTown/board';
import { constructionPercent } from '../../convex/aiTown/construction';
import { isCompletedFunctionalSite } from '../../convex/aiTown/construction';
import { ConstructionLayer } from './ConstructionLayer.tsx';
import { ALL_SIGNS, millSignState, plotSignText } from '../../data/plotSigns.ts';
import { landDisplayName, houseSiteDisplayName } from '../../convex/aiTown/lands.ts';
import { t as tr } from '../../convex/i18n';
import { useLocale } from '../locale';
type HoverTip = { x: number; y: number; text: string };

export const PixiGame = (props: {
  worldId: Id<'worlds'>;
  engineId: Id<'engines'>;
  game: ServerGame;
  historicalTime: number | undefined;
  /** Игровые часы клиента: на паузе = pausedAt, чтобы таймеры не тикали. */
  now?: number;
  width: number;
  height: number;
  setSelectedElement: SelectElement;
  onGroundItemClick?: (item: { id: string; type: string; position: { x: number; y: number } }) => void;
  onShopClick?: (shopId: string) => void;
  onBoardClick?: (boardId: string) => void;
  onConstructionClick?: (siteId: string) => void;
  onMillClick?: () => void;
}) => {
  // PIXI setup.
  const lang = useLocale();
  const pixiApp = useApp();
  const viewportRef = useRef<Viewport | undefined>();

  const humanTokenIdentifier = useQuery(api.world.userStatus, { worldId: props.worldId, token: getPlayerToken() }) ?? null;
  const humanPlayerId = [...props.game.world.players.values()].find(
    (p) => p.human === humanTokenIdentifier,
  )?.id;
  const millRestored =
    (props.game.world.constructions ?? []).some(
      (s: any) => (s.id === 'social_mill' || s.kind === 'mill') && s.status === 'completed',
    ) || (props.game.world as any).mill?.restoredAt != null;
  // Табличка у мельницы: пока идёт восстановление — скрыта (не «скоро в продаже»).
  const millSign = millSignState(props.game.world.constructions as any, millRestored);

  const moveTo = useSendInput(props.engineId, 'moveTo');

  // Interaction for clicking on the world to navigate.
  const dragStart = useRef<{ screenX: number; screenY: number } | null>(null);
  // Одно уведомление «персонаж занят» на текущую работу: пока идёт pendingWork,
  // повторные клики по карте молча игнорируем и не дёргаем сервер.
  const busyNoticeUntilRef = useRef<number | null>(null);
  const onMapPointerDown = (e: any) => {
    // https://pixijs.download/dev/docs/PIXI.FederatedPointerEvent.html
    dragStart.current = { screenX: e.screenX, screenY: e.screenY };
  };

  const [lastDestination, setLastDestination] = useState<{
    x: number;
    y: number;
    t: number;
  } | null>(null);

  // Hover tooltip (world px + text) for signposts, garden plots, nodes, fishing spots and water.
  const [hoverTip, setHoverTip] = useState<HoverTip | null>(null);

  const onMapPointerUp = async (e: any) => {
    if (dragStart.current) {
      const { screenX, screenY } = dragStart.current;
      dragStart.current = null;
      const [dx, dy] = [screenX - e.screenX, screenY - e.screenY];
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 10) {
        console.log(`Skipping navigation on drag event (${dist}px)`);
        return;
      }
    }
    if (!humanPlayerId) {
      return;
    }
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }
    const gameSpacePx = viewport.toWorld(e.screenX, e.screenY);
    const tileDim = props.game.worldMap.tileDim;
    const gameSpaceTiles = {
      x: gameSpacePx.x / tileDim,
      y: gameSpacePx.y / tileDim,
    };
    const roundedTiles = {
      x: Math.floor(gameSpaceTiles.x),
      y: Math.floor(gameSpaceTiles.y),
    };
    // Мельница: восстановленный ветряк (2..8, 27..34) или вывеска (4..6, 35) открывают панель.
    const onMillFootprint =
      roundedTiles.x >= 2 && roundedTiles.x <= 8 && roundedTiles.y >= 27 && roundedTiles.y <= 34;
    const onMillSign =
      roundedTiles.x >= 4 && roundedTiles.x <= 6 && roundedTiles.y === 35;
    if ((millRestored && onMillFootprint) || onMillSign) {
      props.onMillClick?.();
      return;
    }
    // Boards: click on the board tile or one of its 5 active tiles. The board opens when the
    // character stands on one of those active tiles (same check as the server-side note actions).
    const townHallDone = isTownHallCompleted(props.game.world.constructions);
    const installedBoards = installedBoardIds(props.game.world.constructions);
    const boardHit = boardAtOrActiveTile(roundedTiles.x, roundedTiles.y, townHallDone, installedBoards);
    if (boardHit) {
      // Клик по доске/её активному тайлу открывает предпросмотр (как у лавки и ратуши):
      // издалека — кнопка «Читать объявления», она ведёт персонажа к доске.
      props.onBoardClick?.(boardHit.board.id);
      return;
    }
    // Construction site footprint: клик открывает панель-предпросмотр (как у лавки) из любого места.
    // В самой панели — кнопка «Узнать новости» / «Внести вклад», она ведёт персонажа к кольцу стройки.
    const site = (props.game.world.constructions ?? []).find(
      (s) =>
        !isCompletedFunctionalSite(s) &&
        roundedTiles.x >= s.x &&
        roundedTiles.x < s.x + s.width &&
        roundedTiles.y >= s.y &&
        roundedTiles.y < s.y + s.height,
    );
    if (site) {
      props.onConstructionClick?.(site.id);
      return;
    }
    // Персонаж занят непрерываемой работой (рыбалка, добыча, грядка…):
    // moveTo всё равно отвергнется «Вы заняты», поэтому не отправляем запрос
    // и показываем одно уведомление на текущую работу — длительность по остатку.
    const clickNow = props.now ?? Date.now();
    const me = humanPlayerId ? props.game.world.players.get(humanPlayerId) : undefined;
    const work = me?.pendingWork;
    if (work && work.until > clickNow) {
      if (busyNoticeUntilRef.current !== work.until) {
        busyNoticeUntilRef.current = work.until;
        const sec = Math.max(1, Math.ceil((work.until - clickNow) / 1000));
        toast.info(tr(lang, 'ui.game.act.busy', { sec }), {
          autoClose: Math.min(Math.max(sec * 1000, 1500), 10000),
        });
      }
      return;
    }
    busyNoticeUntilRef.current = null;
    setLastDestination({ t: Date.now(), ...gameSpaceTiles });
    console.log(`Moving to ${JSON.stringify(roundedTiles)}`);
    await toastOnError(moveTo({ playerId: humanPlayerId, destination: roundedTiles }));
  };
  const { width, height, tileDim } = props.game.worldMap;
  const players = [...props.game.world.players.values()];
  const worldLands = props.game.world.lands ?? [];
  const hiddenSignIds = [
    ...worldLands.filter((l: any) => !!l.house).map((l: any) => l.id),
    ...(millSign === 'hidden' ? ['mill'] : []),
  ];
  const hiddenSignKey = hiddenSignIds.join(',');
  const landsKey = worldLands.map((l: any) => `${l.id}:${l.ownerId ?? ''}`).join('|');
  const townHallDoneNow = isTownHallCompleted(props.game.world.constructions);
  const installedBoardIdsNow = installedBoardIds(props.game.world.constructions);
  const activeBoardsNow = activeBoards(townHallDoneNow, installedBoardIdsNow);
  const boardKey = activeBoardsNow.map((b) => b.id).join('|');


  // Zoom on the user's avatar when it is created (only once per human player: re-renders must not re-center the camera)
  const zoomedForHumanRef = useRef<string | null>(null);
  useEffect(() => {
    if (!viewportRef.current || humanPlayerId === undefined) return;
    if (zoomedForHumanRef.current === humanPlayerId) return;
    zoomedForHumanRef.current = humanPlayerId;

    const humanPlayer = props.game.world.players.get(humanPlayerId)!;
    viewportRef.current.animate({
      position: new PIXI.Point(humanPlayer.position.x * tileDim, humanPlayer.position.y * tileDim),
      scale: 1.5,
    });
  }, [humanPlayerId]);

  // Native canvas listener: shops (hitRect), garden plots, forage nodes, fishing spots and water.
  // PIXI hit-testing inside the viewport proved flaky, so everything clickable is resolved in world px here.
  useEffect(() => {
    const view: HTMLCanvasElement | undefined = (pixiApp as any)?.view ?? (pixiApp as any)?.canvas;
    if (!view) return;
    const t = props.game.worldMap.tileDim;
    const toWorld = (clientX: number, clientY: number): { x: number; y: number } | null => {
      const viewport = viewportRef.current;
      if (!viewport) return null;
      const rect = view.getBoundingClientRect();
      return viewport.toWorld(clientX - rect.left, clientY - rect.top) as { x: number; y: number };
    };
    const hitShop = (wp: { x: number; y: number }) =>
      SHOP_DEFS.find(
        (d) => wp.x >= d.hitRect.x1 && wp.x <= d.hitRect.x2 && wp.y >= d.hitRect.y1 && wp.y <= d.hitRect.y2,
      );
    const hitBoard = (wp: { x: number; y: number }) => {
      const tx = Math.floor(wp.x / t);
      const ty = Math.floor(wp.y / t);
      return boardAtOrActiveTile(
        tx,
        ty,
        isTownHallCompleted(props.game.world.constructions),
        installedBoardIds(props.game.world.constructions),
      );
    };
    const hiddenSigns = new Set(hiddenSignKey ? hiddenSignKey.split(',') : []);
    const landsNow = props.game.world.lands ?? [];
    const landsOpen = landsNow.length > 0;
    const landMap = new Map(landsNow.map((l: any) => [l.id, l]));
    const hitSign = (wp: { x: number; y: number }) => {
      const sp = props.game.worldMap.animatedSprites.find(
        (sp) =>
          sp.sheet === 'signpost.json' &&
          wp.x >= sp.x - 8 &&
          wp.x <= sp.x + sp.w + 8 &&
          wp.y >= sp.y &&
          wp.y <= sp.y + sp.h + 4,
      );
      if (!sp) return undefined;
      const def = ALL_SIGNS.find((s) => Math.abs(s.x * t + 8 - sp.x) < 1 && Math.abs(s.y * t - sp.y) < 1);
      if (def && hiddenSigns.has(def.id)) return undefined;
      return sp;
    };
    const tipAt = (wp: { x: number; y: number }): { pointer: boolean; tip: HoverTip | null } => {
      const sp = hitSign(wp);
      if (sp) {
        const def = ALL_SIGNS.find((s) => Math.abs(s.x * t + 8 - sp.x) < 1 && Math.abs(s.y * t - sp.y) < 1);
        let text = tr(lang, 'sign.plot.before');
        if (def && def.id === 'mill') {
          text = millRestored ? tr(lang, 'sign.mill.restored') : tr(lang, 'sign.mill.abandoned');
        } else if (def) {
          const land = landMap.get(def.id);
          const ownerName = land?.ownerId
            ? ((land as any).ownerName ??
              props.game.playerDescriptions.get(land.ownerId as any)?.name)
            : undefined;
          text = plotSignText(landDisplayName(land ?? def.id, lang), landsOpen, !!land?.ownerId, ownerName, lang);
        }
        return { pointer: true, tip: { x: sp.x + sp.w / 2, y: sp.y - 4, text } };
      }
      if (hitShop(wp)) return { pointer: true, tip: null };
      if (millRestored) {
        const mtx = Math.floor(wp.x / t);
        const mty = Math.floor(wp.y / t);
        if (mtx >= 2 && mtx <= 8 && mty >= 27 && mty <= 34) {
          return { pointer: true, tip: { x: 5.5 * t, y: 35 * t - 4, text: tr(lang, 'ui.game.tip.mill') } };
        }
      }
      const boardHit = hitBoard(wp);
      if (boardHit) {
        return {
          pointer: true,
          tip: {
            x: boardHit.board.x * t + t / 2,
            y: boardHit.board.y * t - 4,
            text: boardHit.board.staticText ? tr(lang, 'ui.game.board.townHallSite') : tr(lang, 'ui.game.act.board'),
          },
        };
      }
      const hoverSite = (props.game.world.constructions ?? []).find((s) => {
        const tx = wp.x / t;
        const ty = wp.y / t;
        return tx >= s.x && tx < s.x + s.width && ty >= s.y && ty < s.y + s.height;
      });
      if (hoverSite) {
        // У стройки уже есть статичный прогресс-бар над площадкой — второй (hover-тултип)
        // не показываем, чтобы не дублировать его.
        return { pointer: true, tip: null };
      }
      return { pointer: false, tip: null };
    };

    const handler = (e: PointerEvent) => {
      const wp = toWorld(e.clientX, e.clientY);
      if (!wp) return;
      const shop = hitShop(wp);
      if (shop) {
        props.onShopClick?.(shop.id);
        return;
      }
    };
    const moveHandler = (e: PointerEvent) => {
      const wp = toWorld(e.clientX, e.clientY);
      if (!wp) {
        setHoverTip((prev) => (prev === null ? prev : null));
        return;
      }
      const { pointer, tip } = tipAt(wp);
      setHoverTip((prev) => {
        if (tip === null) return prev === null ? prev : null;
        if (prev && prev.x === tip.x && prev.y === tip.y && prev.text === tip.text) return prev;
        return tip;
      });
      view.style.cursor = pointer ? 'pointer' : '';
    };
    const leaveHandler = () => {
      setHoverTip((prev) => (prev === null ? prev : null));
      view.style.cursor = '';
    };
    view.addEventListener('pointerdown', handler);
    view.addEventListener('pointermove', moveHandler);
    view.addEventListener('pointerleave', leaveHandler);
    return () => {
      view.removeEventListener('pointerdown', handler);
      view.removeEventListener('pointermove', moveHandler);
      view.removeEventListener('pointerleave', leaveHandler);
      view.style.cursor = '';
    };
  }, [pixiApp, props.game.world.objects, props.game.worldMap, props.onShopClick, tileDim, hiddenSignKey, landsKey, boardKey, millRestored, lang]);

  return (
    <>
      <PixiViewport
        app={pixiApp}
        screenWidth={props.width}
        screenHeight={props.height}
        worldWidth={width * tileDim}
        worldHeight={height * tileDim}
        viewportRef={viewportRef}
      >
      <PixiStaticMap
        key={`map:${hiddenSignKey}:${millRestored ? 1 : 0}`}
        map={props.game.worldMap}
        hiddenSignIds={hiddenSignIds}
        millRestored={millRestored}
        onpointerup={onMapPointerUp}
        onpointerdown={onMapPointerDown}
      />
      {/* Construction site/props/belltower and the static board in front of it. */}
      <ConstructionLayer
        sites={props.game.world.constructions ?? []}
        lands={props.game.world.lands ?? []}
        boards={activeBoardsNow}
      />
      {/* Campfire warm glow — between ground and items, below characters. */}
      {/* eventMode="none" is required: interactive={false} in Pixi v7 becomes eventMode="auto",
          which is still hit-tested inside the interactive viewport and swallows board/tavern clicks. */}
      <Graphics
        draw={(g: PixiGraphics) => {
          const cx = CAMPFIRE.x * tileDim + tileDim / 2;
          const cy = CAMPFIRE.y * tileDim + tileDim / 2;
          const radius = CAMPFIRE.warmRadius * tileDim;
          g.clear();
          g.beginFill(0xffb347, 0.15);
          g.drawCircle(cx, cy, radius);
          g.endFill();
          g.beginFill(0xffc76a, 0.25);
          g.drawCircle(cx, cy, radius * 0.5);
          g.endFill();
        }}
        eventMode="none"
      />
      {/* Ground items render under the characters: they lie on the floor. */}
      {[...(props.game.world.items ?? [])].map((item: SerializedWorldItem) => (
        <WorldItem key={item.id} item={item} tileDim={tileDim} onClick={props.onGroundItemClick} />
      ))}
      {/* Construction progress bars over the 3×2 site. */}
      {(props.game.world.constructions ?? []).map((s) =>
        s.status === 'building' ? (
          <Container key={`build-${s.id}`} eventMode="none">
            <Graphics
              draw={(g: PixiGraphics) => {
                const bw = s.width * tileDim - 12;
                const bx = s.x * tileDim + 6;
                const by = s.y * tileDim - 10;
                const pct = Math.max(0, Math.min(0.99, constructionPercent(s) / 100));
                g.clear();
                g.beginFill(0x1a1205, 0.85);
                g.drawRect(bx, by, bw, 7);
                g.endFill();
                g.beginFill(0xf0b429, 1);
                g.drawRect(bx + 1, by + 1, Math.max(0, (bw - 2) * pct), 5);
                g.endFill();
              }}
              eventMode="none"
            />
            <Text
              text={`🏗 ${houseSiteDisplayName(s, lang)}: ${Math.min(99, constructionPercent(s))}%`}
              x={(s.x + s.width / 2) * tileDim}
              y={s.y * tileDim - 14}
              anchor={[0.5, 1]}
              eventMode="none"
              style={new TextStyle({ fontSize: 10, fill: 0xffffff, stroke: 0x1a1205, strokeThickness: 3, fontFamily: 'sans-serif' })}
            />
          </Container>
        ) : null,
      )}
      {/* Garden plots & forage nodes markers (emoji + progress bars); clicks are resolved natively in world px. */}
      <ForageLayer
        game={props.game}
        tileDim={tileDim}
        now={props.now}
        player={humanPlayerId ? props.game.world.players.get(humanPlayerId) : undefined}
      />
      {/* Fishing spots: a small fish marker over every 1-tile fishing zone (ripples animation stays on the water). */}
      {props.game.worldMap.zones
        .filter((z) => z.kind === 'fishing')
        .map((z) => (
          <Text
            key={`fish-spot-${z.id}`}
            text="🐟"
            x={(z.bounds.x + z.bounds.width / 2) * tileDim}
            y={(z.bounds.y + z.bounds.height / 2) * tileDim - 10}
            anchor={0.5}
            eventMode="none"
            style={new TextStyle({ fontSize: 14 })}
          />
        ))}
      {/* Shop buildings (лавка/таверна) are handled by the native canvas listener below:
          SHOP_DEFS[].hitRect — no PIXI hit-area layer here. */}
      {players.map(
        (p) =>
          // Only show the path for the human player in non-debug mode.
          (SHOW_DEBUG_UI || p.id === humanPlayerId) && (
            <DebugPath key={`path-${p.id}`} player={p} tileDim={tileDim} now={props.historicalTime} />
          ),
      )}
      {lastDestination && <PositionIndicator destination={lastDestination} tileDim={tileDim} />}
      {players.map((p) => (
        <Player
          key={`player-${p.id}`}
          game={props.game}
          player={p}
          isViewer={p.id === humanPlayerId}
          onClick={props.setSelectedElement}
          historicalTime={props.historicalTime}
        />
      ))}
      {/* Hover tooltip for signposts / plots / nodes / fishing spots / water. */}
      {hoverTip && (
        <Text
          text={hoverTip.text}
          x={hoverTip.x}
          y={hoverTip.y}
          anchor={[0.5, 1]}
          eventMode="none"
          style={
            new TextStyle({
              fontSize: 10,
              fill: 0xffffff,
              stroke: 0x1a1205,
              strokeThickness: 4,
              align: 'center',
              fontFamily: 'sans-serif',
              wordWrap: true,
              wordWrapWidth: 140,
            })
          }
        />
      )}
      {/* Apple trees — above characters: tree crown overlaps the hero, while the tile stays walkable. */}
      <AppleTreeLayer trees={props.game.world.appleTrees ?? []} />
      {/* Big buildings (map sprites with layer >= 3) — above characters, so walking behind a house is occluded. */}
      <PixiOverheadSprites key={`overhead:${millRestored ? 1 : 0}`} map={props.game.worldMap} millRestored={millRestored} />
    </PixiViewport>
    </>
  );
};
export default PixiGame;

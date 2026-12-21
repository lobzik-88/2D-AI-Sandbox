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
import { Container } from '@pixi/react';
import { Text } from '@pixi/react';
import { TextStyle } from 'pixi.js';
import { ServerGame } from '../hooks/serverGame.ts';
import { getPlayerToken } from '../playerToken';
import { SHOP_DEFS } from '../../convex/aiTown/shop';
import { findZoneAt, ZONES } from '../../data/zones.ts';
import { ForageLayer } from './ForageLayer.tsx';
import { BOARD_POSITIONS, BOARD_REACH } from '../../convex/aiTown/board';
import { PLOT_SIGN_TEXT } from '../../data/plotSigns.ts';
import { plotStage, nodeReady } from '../../convex/aiTown/forage.ts';

type HoverTip = { x: number; y: number; text: string };
const NODE_TITLE: Record<string, string> = { bush: 'Куст', tree: 'Дерево', rock: 'Камень' };
function fmtLeft(ms: number): string {
  return `${Math.max(1, Math.ceil(ms / 1000))} с`;
}

export const PixiGame = (props: {
  worldId: Id<'worlds'>;
  engineId: Id<'engines'>;
  game: ServerGame;
  historicalTime: number | undefined;
  width: number;
  height: number;
  setSelectedElement: SelectElement;
  onGroundItemClick?: (item: { id: string; type: string; position: { x: number; y: number } }) => void;
  onShopClick?: (shopId: string) => void;
  onBoardClick?: (boardId: string) => void;
}) => {
  // PIXI setup.
  const pixiApp = useApp();
  const viewportRef = useRef<Viewport | undefined>();

  const humanTokenIdentifier = useQuery(api.world.userStatus, { worldId: props.worldId, token: getPlayerToken() }) ?? null;
  const humanPlayerId = [...props.game.world.players.values()].find(
    (p) => p.human === humanTokenIdentifier,
  )?.id;

  const moveTo = useSendInput(props.engineId, 'moveTo');
  const mPlantSeed = useMutation(api.world.humanPlantSeed);
  const mWaterPlot = useMutation(api.world.humanWaterPlot);
  const mHarvestPlot = useMutation(api.world.humanHarvestPlot);
  const mGatherNode = useMutation(api.world.humanGatherNode);

  // Interaction for clicking on the world to navigate.
  const dragStart = useRef<{ screenX: number; screenY: number } | null>(null);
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
  // Set when a click was consumed by a gathering target / board: the map must not treat it as a walk command.
  const skipMapClickRef = useRef(false);

  // Context-menu state for plots and nodes.
  interface MenuPos { screenX: number; screenY: number }
  const [plotMenu, setPlotMenu] = useState<{ id: string; pos: MenuPos } | null>(null);
  const [nodeMenu, setNodeMenu] = useState<{ id: string; pos: MenuPos } | null>(null);

  const closeMenus = () => { setPlotMenu(null); setNodeMenu(null); };

  // Plot / node click handlers — position the context menu near the object.
  const handlePlotClick = (plotId: string, worldX: number, worldY: number) => {
    const vp = viewportRef.current;
    if (!vp) return;
    const screen = vp.toScreen(worldX, worldY);
    setPlotMenu({ id: plotId, pos: { screenX: screen.x, screenY: screen.y + 18 } });
  };

  const handleNodeClick = (nodeId: string, worldX: number, worldY: number) => {
    const vp = viewportRef.current;
    if (!vp) return;
    const screen = vp.toScreen(worldX, worldY);
    setNodeMenu({ id: nodeId, pos: { screenX: screen.x, screenY: screen.y + 18 } });
  };

  // Plot action handler.
  const handlePlotAction = async (plotId: string, action: 'plant' | 'water' | 'harvest') => {
    if (!humanPlayerId) return;
    closeMenus();
    const fn = action === 'plant'
      ? mPlantSeed
      : action === 'water'
        ? mWaterPlot
        : mHarvestPlot;
    await toastOnError(fn({ worldId: props.worldId, plotId }));
  };

  // Node action handler.
  const handleNodeAction = async (nodeId: string) => {
    if (!humanPlayerId) return;
    closeMenus();
    await toastOnError(mGatherNode({ worldId: props.worldId, nodeId }));
  };

  const onMapPointerUp = async (e: any) => {
    closeMenus();
    if (skipMapClickRef.current) {
      // Click was consumed by a shop-less target (gathering / board): do not walk there.
      skipMapClickRef.current = false;
      return;
    }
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
    // Boards are baked map sprites: a click on the board tile is not a walk command. The board opens
    // only when the character stands next to it (same reach as the server-side postNote/removeNote check).
    const board = BOARD_POSITIONS.find((b) => b.x === roundedTiles.x && b.y === roundedTiles.y);
    if (board) {
      const me = props.game.world.players.get(humanPlayerId);
      const dist = me ? Math.hypot(me.position.x - (board.x + 0.5), me.position.y - (board.y + 0.5)) : Infinity;
      if (dist > BOARD_REACH) {
        toast.error('Слишком далеко — подойди к доске');
        return;
      }
      // BoardPanel lives in Game.tsx (DOM tree): a DOM component cannot be rendered inside <Stage>.
      props.onBoardClick?.(board.id);
      return;
    }
    setLastDestination({ t: Date.now(), ...gameSpaceTiles });
    console.log(`Moving to ${JSON.stringify(roundedTiles)}`);
    await toastOnError(moveTo({ playerId: humanPlayerId, destination: roundedTiles }));
  };
  const { width, height, tileDim } = props.game.worldMap;
  const players = [...props.game.world.players.values()];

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
    const hitBoard = (wp: { x: number; y: number }) =>
      BOARD_POSITIONS.find(
        (b) => wp.x >= b.x * t && wp.x <= (b.x + 1) * t && wp.y >= b.y * t && wp.y <= (b.y + 1) * t,
      );
    const hitSign = (wp: { x: number; y: number }) =>
      props.game.worldMap.animatedSprites.find(
        (sp) =>
          sp.sheet === 'signpost.json' &&
          wp.x >= sp.x - 8 &&
          wp.x <= sp.x + sp.w + 8 &&
          wp.y >= sp.y &&
          wp.y <= sp.y + sp.h + 4,
      );
    const hitPlot = (wp: { x: number; y: number }) =>
      (props.game.world.plots ?? []).find(
        (pl) => Math.abs(wp.x - (pl.x + 0.5) * t) <= t * 0.55 && Math.abs(wp.y - (pl.y + 0.5) * t) <= t * 0.55,
      );
    const hitNode = (wp: { x: number; y: number }) =>
      (props.game.world.nodes ?? []).find(
        (n) => Math.abs(wp.x - (n.x + 0.5) * t) <= t * 0.55 && Math.abs(wp.y - (n.y + 0.5) * t) <= t * 0.55,
      );
    const tipAt = (wp: { x: number; y: number }): { pointer: boolean; tip: HoverTip | null } => {
      const sp = hitSign(wp);
      if (sp) {
        return { pointer: true, tip: { x: sp.x + sp.w / 2, y: sp.y - 4, text: PLOT_SIGN_TEXT } };
      }
      if (hitShop(wp) || hitBoard(wp)) return { pointer: true, tip: null };
      const pl = hitPlot(wp);
      if (pl) {
        const now = Date.now();
        const stage = plotStage(pl, now);
        let text = 'Грядка (пусто): клик — посадить семена';
        if (stage === 'planted') text = 'Грядка: клик — полить';
        else if (stage === 'ripe') text = 'Грядка: клик — собрать урожай';
        else if (stage === 'growing' && pl.readyAt) text = `Грядка: растёт, осталось ${fmtLeft(pl.readyAt - now)}`;
        return { pointer: true, tip: { x: (pl.x + 0.5) * t, y: (pl.y + 0.5) * t - t * 0.6, text } };
      }
      const nd = hitNode(wp);
      if (nd) {
        const now = Date.now();
        const title = NODE_TITLE[nd.kind] ?? 'Узел';
        const text = nodeReady(nd, now)
          ? `${title}: клик — собрать`
          : `${title}: истощено, вернётся через ${fmtLeft((nd.depletedUntil ?? now) - now)}`;
        return { pointer: true, tip: { x: (nd.x + 0.5) * t, y: (nd.y + 0.5) * t - t * 0.6, text } };
      }
      return { pointer: false, tip: null };
    };

    const handler = (e: PointerEvent) => {
      skipMapClickRef.current = false;
      const wp = toWorld(e.clientX, e.clientY);
      if (!wp) return;
      const shop = hitShop(wp);
      if (shop) {
        props.onShopClick?.(shop.id);
        return;
      }
      const pl = hitPlot(wp);
      if (pl) {
        skipMapClickRef.current = true;
        const stage = plotStage(pl, Date.now());
        if (stage === 'empty') void handlePlotAction(pl.id, 'plant');
        else if (stage === 'planted') void handlePlotAction(pl.id, 'water');
        else if (stage === 'ripe') void handlePlotAction(pl.id, 'harvest');
        else toast.info('Грядка растёт — подожди урожай');
        return;
      }
      const nd = hitNode(wp);
      if (nd) {
        skipMapClickRef.current = true;
        void handleNodeAction(nd.id);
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
  }, [pixiApp, props.game.world.objects, props.game.worldMap, props.onShopClick, tileDim]);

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
        map={props.game.worldMap}
        onpointerup={onMapPointerUp}
        onpointerdown={onMapPointerDown}
      />
      {/* Ground items render under the characters: they lie on the floor. */}
      {[...(props.game.world.items ?? [])].map((item: SerializedWorldItem) => (
        <WorldItem key={item.id} item={item} tileDim={tileDim} onClick={props.onGroundItemClick} />
      ))}
      {/* Garden plots & forage nodes markers (emoji + progress bars); clicks are resolved natively in world px. */}
      <ForageLayer
        game={props.game}
        tileDim={tileDim}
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
      {/* Big buildings (map sprites with layer >= 3) — above characters, so walking behind a house is occluded. */}
      <PixiOverheadSprites map={props.game.worldMap} />
    </PixiViewport>
    </>
  );
};
export default PixiGame;

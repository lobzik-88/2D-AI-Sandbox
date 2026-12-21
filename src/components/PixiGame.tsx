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
import BoardPanel from './BoardPanel.tsx';
import { BOARD_POSITIONS, NOTE_TTL_MS, type BoardNote } from '../../convex/aiTown/board';
import { PLOT_SIGN_TEXT } from '../../data/plotSigns.ts';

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
  const mFish = useMutation(api.world.humanFish);
  const mCollectWater = useMutation(api.world.humanCollectWater);
  const mPostNote = useMutation(api.world.humanPostNote);
  const mRemoveNote = useMutation(api.world.humanRemoveNote);

  // Interaction for clicking on the world to navigate.
  const dragStart = useRef<{ screenX: number; screenY: number } | null>(null);
  // Set when a click landed on a board: the map must not treat that click as a walk command.
  const skipMapClickRef = useRef(false);
  const onMapPointerDown = (e: any) => {
    // https://pixijs.download/dev/docs/PIXI.FederatedPointerEvent.html
    dragStart.current = { screenX: e.screenX, screenY: e.screenY };
  };

  const [lastDestination, setLastDestination] = useState<{
    x: number;
    y: number;
    t: number;
  } | null>(null);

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

  // Board panel state.
  const [boardOpen, setBoardOpen] = useState(false);
  const [boardId, setBoardId] = useState('board:0');
  // Hovered plot signpost (world px of the sprite's top-left) — shows a tooltip for the human player.
  const [signHover, setSignHover] = useState<{ x: number; y: number } | null>(null);
  const activeNotes: BoardNote[] = (
    props.game.world.notes ?? []
  ).filter((n) => Date.now() - n.createdAt < NOTE_TTL_MS);

  const handleBoardClick = (id: string) => {
    setBoardId(id);
    setBoardOpen(true);
  };

  const handleBoardPost = async (text: string) => {
    if (!humanPlayerId) return;
    await toastOnError(
      mPostNote({ worldId: props.worldId, text, boardId, token: getPlayerToken() }),
    );
  };

  const handleBoardRemove = async (noteId: string) => {
    if (!humanPlayerId) return;
    await toastOnError(
      mRemoveNote({ worldId: props.worldId, noteId, boardId, token: getPlayerToken() }),
    );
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
      // Click was consumed by a board (see native canvas listener below).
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
    setLastDestination({ t: Date.now(), ...gameSpaceTiles });
    const roundedTiles = {
      x: Math.floor(gameSpaceTiles.x),
      y: Math.floor(gameSpaceTiles.y),
    };
    console.log(`Moving to ${JSON.stringify(roundedTiles)}`);
    await toastOnError(moveTo({ playerId: humanPlayerId, destination: roundedTiles }));
  };
  const { width, height, tileDim } = props.game.worldMap;
  const players = [...props.game.world.players.values()];

  // Zoom on the user's avatar when it is created
  useEffect(() => {
    if (!viewportRef.current || humanPlayerId === undefined) return;

    const humanPlayer = props.game.world.players.get(humanPlayerId)!;
    viewportRef.current.animate({
      position: new PIXI.Point(humanPlayer.position.x * tileDim, humanPlayer.position.y * tileDim),
      scale: 1.5,
    });
  }, [humanPlayerId]);

  // Shop & board clicks: native canvas listener (PIXI hit-testing inside the viewport proved flaky).
  // Shops use SHOP_DEFS[].hitRect; boards are the baked map sprites at BOARD_POSITIONS (one tile each).
  useEffect(() => {
    const view: HTMLCanvasElement | undefined = (pixiApp as any)?.view ?? (pixiApp as any)?.canvas;
    if (!view) return;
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
      const t = props.game.worldMap.tileDim;
      return BOARD_POSITIONS.find(
        (b) => wp.x >= b.x * t && wp.x <= (b.x + 1) * t && wp.y >= b.y * t && wp.y <= (b.y + 1) * t,
      );
    };
    // Signpost sprites: 16×32 in the top-left tile of every plot; hover area is a bit wider than the sprite.
    const hitSign = (wp: { x: number; y: number }) =>
      props.game.worldMap.animatedSprites.find(
        (sp) =>
          sp.sheet === 'signpost.json' &&
          wp.x >= sp.x - 8 &&
          wp.x <= sp.x + sp.w + 8 &&
          wp.y >= sp.y &&
          wp.y <= sp.y + sp.h + 4,
      );
    const handler = (e: PointerEvent) => {
      skipMapClickRef.current = false;
      const wp = toWorld(e.clientX, e.clientY);
      if (!wp) return;
      const shop = hitShop(wp);
      if (shop) {
        props.onShopClick?.(shop.id);
        return;
      }
      const board = hitBoard(wp);
      if (board) {
        skipMapClickRef.current = true;
        handleBoardClick(board.id);
      }
    };
    const moveHandler = (e: PointerEvent) => {
      const wp = toWorld(e.clientX, e.clientY);
      const sign = wp ? hitSign(wp) : undefined;
      if (sign) {
        setSignHover((prev) => (prev && prev.x === sign.x && prev.y === sign.y ? prev : { x: sign.x, y: sign.y }));
        view.style.cursor = 'pointer';
        return;
      }
      setSignHover((prev) => (prev === null ? prev : null));
      view.style.cursor = wp && (hitShop(wp) || hitBoard(wp)) ? 'pointer' : '';
    };
    const leaveHandler = () => {
      setSignHover((prev) => (prev === null ? prev : null));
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
      {/* Plot signpost tooltip: shown only while the human hovers a signpost sprite (AI players get the hint via landmarks). */}
      {signHover && (
        <Text
          text={PLOT_SIGN_TEXT}
          x={signHover.x + 8}
          y={signHover.y - 4}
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
              wordWrapWidth: 110,
            })
          }
        />
      )}
      {/* Big buildings (map sprites with layer >= 3) — above characters, so walking behind a house is occluded. */}
      <PixiOverheadSprites map={props.game.worldMap} />
    </PixiViewport>
      {/* Board panel overlay */}
      <BoardPanel
        worldId={props.worldId}
        boardId={boardId}
        notes={activeNotes}
        open={boardOpen}
        onClose={() => setBoardOpen(false)}
      />
    </>
  );
};
export default PixiGame;

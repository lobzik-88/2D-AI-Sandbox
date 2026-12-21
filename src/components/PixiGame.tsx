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
import { BOARD_POS, NOTE_TTL_MS, type BoardNote } from '../../convex/aiTown/board';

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
  const activeNotes: BoardNote[] = (
    props.game.world.notes ?? []
  ).filter((n) => Date.now() - n.createdAt < NOTE_TTL_MS);

  const handleBoardClick = () => {
    setBoardOpen(true);
  };

  const handleBoardPost = async (text: string) => {
    if (!humanPlayerId) return;
    await toastOnError(
      mPostNote({ worldId: props.worldId, text, token: getPlayerToken() }),
    );
  };

  const handleBoardRemove = async (noteId: string) => {
    if (!humanPlayerId) return;
    await toastOnError(
      mRemoveNote({ worldId: props.worldId, noteId, token: getPlayerToken() }),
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

  // Shop buildings click: native canvas listener (PIXI hit-testing inside the viewport proved flaky).
  // Each shop def carries a world-px hitRect of its building (weapon_shop / tavern).
  useEffect(() => {
    const view: HTMLCanvasElement | undefined = (pixiApp as any)?.view ?? (pixiApp as any)?.canvas;
    if (!view) return;
    const handler = (e: PointerEvent) => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const rect = view.getBoundingClientRect();
      const wp = viewport.toWorld(e.clientX - rect.left, e.clientY - rect.top) as { x: number; y: number };
      for (const d of SHOP_DEFS) {
        const r = d.hitRect;
        if (wp.x >= r.x1 && wp.x <= r.x2 && wp.y >= r.y1 && wp.y <= r.y2) {
          props.onShopClick?.(d.id);
          return;
        }
      }
    };
    // Hover: show the pointer (hand) cursor over shop buildings, like the old PIXI layer did.
    const hitShop = (e: PointerEvent): boolean => {
      const viewport = viewportRef.current;
      if (!viewport) return false;
      const rect = view.getBoundingClientRect();
      const wp = viewport.toWorld(e.clientX - rect.left, e.clientY - rect.top) as { x: number; y: number };
      return SHOP_DEFS.some((d) => wp.x >= d.hitRect.x1 && wp.x <= d.hitRect.x2 && wp.y >= d.hitRect.y1 && wp.y <= d.hitRect.y2);
    };
    const moveHandler = (e: PointerEvent) => {
      view.style.cursor = hitShop(e) ? 'pointer' : '';
    };
    const leaveHandler = () => {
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
  }, [pixiApp, props.game.world.objects, props.onShopClick, tileDim]);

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
      {/* Board on the map */}
      <Container
        x={BOARD_POS.x * tileDim + tileDim / 2}
        y={BOARD_POS.y * tileDim + tileDim / 2}
        interactive={true}
        cursor="pointer"
        onpointerdown={(e: any) => {
          e.stopPropagation();
          handleBoardClick();
        }}
      >
        <Text
          text="📌"
          style={new TextStyle({ fontSize: 24 })}
          anchor={0.5}
        />
        <Text
          text="Доска"
          style={new TextStyle({ fontSize: 12, fill: 0xffffff, fontFamily: 'sans-serif' })}
          anchor={0.5}
          x={0}
          y={18}
        />
      </Container>
      {/* Big buildings (map sprites with layer >= 3) — above characters, so walking behind a house is occluded. */}
      <PixiOverheadSprites map={props.game.worldMap} />
    </PixiViewport>
      {/* Board panel overlay */}
      <BoardPanel
        worldId={props.worldId}
        notes={activeNotes}
        open={boardOpen}
        onClose={() => setBoardOpen(false)}
      />
    </>
  );
};
export default PixiGame;

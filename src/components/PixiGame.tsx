import * as PIXI from 'pixi.js';
import { useApp } from '@pixi/react';
import { Player, SelectElement } from './Player.tsx';
import { WorldItem } from './WorldItem.tsx';
import { useEffect, useRef, useState } from 'react';
import { PixiStaticMap, PixiOverheadSprites } from './PixiStaticMap.tsx';
import PixiViewport from './PixiViewport.tsx';
import { Viewport } from 'pixi-viewport';
import { Id } from '../../convex/_generated/dataModel';
import { useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api.js';
import { SerializedWorldItem } from '../../convex/aiTown/world.ts';
import { useSendInput } from '../hooks/sendInput.ts';
import { toastOnError } from '../toasts.ts';
import { DebugPath } from './DebugPath.tsx';
import { PositionIndicator } from './PositionIndicator.tsx';
import { SHOW_DEBUG_UI } from './Game.tsx';
import { Container } from '@pixi/react';
import { ServerGame } from '../hooks/serverGame.ts';
import { getPlayerToken } from '../playerToken';

export const PixiGame = (props: {
  worldId: Id<'worlds'>;
  engineId: Id<'engines'>;
  game: ServerGame;
  historicalTime: number | undefined;
  width: number;
  height: number;
  setSelectedElement: SelectElement;
  onGroundItemClick?: (item: { id: string; type: string; position: { x: number; y: number } }) => void;
  onShopClick?: () => void;
}) => {
  // PIXI setup.
  const pixiApp = useApp();
  const viewportRef = useRef<Viewport | undefined>();

  const humanTokenIdentifier = useQuery(api.world.userStatus, { worldId: props.worldId, token: getPlayerToken() }) ?? null;
  const humanPlayerId = [...props.game.world.players.values()].find(
    (p) => p.human === humanTokenIdentifier,
  )?.id;

  const moveTo = useSendInput(props.engineId, 'moveTo');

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

  // Shop building click: native canvas listener (PIXI hit-testing inside the viewport proved flaky).
  // World-px hit rect of the weapon_shop building around the shop object: ±2 tiles X, -4..+1.5 tiles Y
  // (px 272..400 x 144..320 for obj at (10,8), tileDim 32).
  useEffect(() => {
    const view: HTMLCanvasElement | undefined = (pixiApp as any)?.view ?? (pixiApp as any)?.canvas;
    if (!view) return;
    const shopObj = (props.game.world.objects ?? []).find((o: any) => o.kind === 'shop') as
      | { position: { x: number; y: number } }
      | undefined;
    const handler = (e: PointerEvent) => {
      const viewport = viewportRef.current;
      if (!viewport || !shopObj) return;
      const rect = view.getBoundingClientRect();
      const wp = viewport.toWorld(e.clientX - rect.left, e.clientY - rect.top) as { x: number; y: number };
      const cx = shopObj.position.x * tileDim + tileDim / 2;
      const cy = shopObj.position.y * tileDim + tileDim / 2;
      if (
        wp.x >= cx - 2 * tileDim &&
        wp.x <= cx + 2 * tileDim &&
        wp.y >= cy - 4 * tileDim &&
        wp.y <= cy + 1.5 * tileDim
      ) {
        props.onShopClick?.();
      }
    };
    view.addEventListener('pointerdown', handler);
    return () => view.removeEventListener('pointerdown', handler);
  }, [pixiApp, props.game.world.objects, props.onShopClick, tileDim]);

  return (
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
      {/* Shop stall — invisible hit area over the weapon_shop building (px x 272..400, y 144..320). */}
      {[...(props.game.world.objects ?? [])]
        .filter((obj) => obj.kind === 'shop')
        .map((obj) => (
          <Container
            key={obj.id}
            x={obj.position.x * tileDim + tileDim / 2}
            y={obj.position.y * tileDim + tileDim / 2}
            anchor={{ x: 0.5, y: 0.5 }}
            interactive={true}
            cursor="pointer"
            hitArea={new PIXI.Rectangle(
              -2 * tileDim,
              -4 * tileDim,
              4 * tileDim,
              5.5 * tileDim,
            )}
            pointerdown={(e: any) => {
              e.stopPropagation();
              props.onShopClick?.();
            }}
          />
        ))}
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
      {/* Big buildings (map sprites with layer >= 3) — above characters, so walking behind a house is occluded. */}
      <PixiOverheadSprites map={props.game.worldMap} />
    </PixiViewport>
  );
};
export default PixiGame;

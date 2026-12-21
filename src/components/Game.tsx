import { useRef, useState } from 'react';
import PixiGame from './PixiGame.tsx';

import { useElementSize } from 'usehooks-ts';
import { Stage } from '@pixi/react';
import { ConvexProvider, useConvex, useQuery } from 'convex/react';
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
import { NOTE_TTL_MS, type BoardNote } from '../../convex/aiTown/board';
import TradeWindow from './TradeWindow.tsx';

export const SHOW_DEBUG_UI = !!import.meta.env.VITE_SHOW_DEBUG_UI;

type GroundItem = { id: string; type: string; position: { x: number; y: number } };

export default function Game() {
  const convex = useConvex();
  const [selectedElement, setSelectedElement] = useState<{
    kind: 'player';
    id: GameId<'players'>;
  }>();
  const [selectedGroundItem, setSelectedGroundItem] = useState<GroundItem | null>(null);
  const [shopId, setShopId] = useState<string | null>(null);
  const shopOpen = shopId !== null;
  const [boardId, setBoardId] = useState<string | null>(null);
  const boardOpen = boardId !== null;
  const [gameWrapperRef, { width, height }] = useElementSize();

  const worldStatus = useQuery(api.world.defaultWorldStatus);
  const worldId = worldStatus?.worldId;
  const engineId = worldStatus?.engineId;

  const game = useServerGame(worldId);

  // Send a periodic heartbeat to our world to keep it alive.
  useWorldHeartbeat();

  const worldState = useQuery(api.world.worldState, worldId ? { worldId } : 'skip');
  const { historicalTime, timeManager } = useHistoricalTime(worldState?.engine);

  const scrollViewRef = useRef<HTMLDivElement>(null);

  const handleShopClick = (id: string) => {
    setShopId(id);
  };

  const handleBoardClick = (id: string) => {
    setBoardId(id);
  };

  if (!worldId || !engineId || !game) {
    return null;
  }
  return (
    <>
      {SHOW_DEBUG_UI && <DebugTimeManager timeManager={timeManager} width={200} height={100} />}
      <div className="mx-auto w-full max-w grid grid-rows-[240px_1fr] lg:grid-rows-[1fr] lg:grid-cols-[1fr_auto] lg:grow max-w-[1650px] min-h-[480px] game-frame">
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
                    setSelectedElement={setSelectedElement}
                    onGroundItemClick={setSelectedGroundItem}
                    onShopClick={handleShopClick}
                    onBoardClick={handleBoardClick}
                  />
                </ConvexProvider>
              </Stage>
            </div>
          </div>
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
          />
        )}
        {/* Board panel overlay (DOM — must live outside <Stage>, like ShopPopup) */}
        {worldId && (
          <BoardPanel
            worldId={worldId}
            boardId={boardId ?? 'board:0'}
            notes={((game.world.notes ?? []) as BoardNote[]).filter((n) => Date.now() - n.createdAt < NOTE_TTL_MS)}
            open={boardOpen}
            onClose={() => setBoardId(null)}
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

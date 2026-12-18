import { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import { GameId } from '../../convex/aiTown/ids';
import { getItemType, EQUIPMENT_SLOTS, EquipmentSlot } from '../../convex/aiTown/itemTypes';
import { ServerGame } from '../hooks/serverGame';
import { distance } from '../../convex/util/geometry';
import type { Player } from '../../convex/aiTown/player';
import type { Inventory, InventoryCell } from '../../convex/aiTown/inventory';
import { getPlayerToken } from '../playerToken';

// ------------------------------------------------------------------
// Selection state
// ------------------------------------------------------------------
type Selection =
  | { kind: 'cell'; index: number }
  | { kind: 'slot'; slot: EquipmentSlot }
  | null;

// ------------------------------------------------------------------
// Visual styles
// ------------------------------------------------------------------
const PANEL_CLASS =
  'relative bg-brown-800 text-brown-100 border border-brown-900 rounded-lg p-3';
const SLOT_SIZE = 'w-10 h-10 sm:w-12 sm:h-12';
const SLOT_FLEX = 'flex items-center justify-center rounded border border-brown-700 bg-brown-700 cursor-pointer select-none';
const GRID_CELL = 'aspect-square rounded border border-brown-700 bg-brown-700 flex items-center justify-center cursor-pointer select-none relative';
const BADGE = 'absolute bottom-0 right-0 bg-amber-600 text-white text-xs rounded-full px-1 min-w-[16px] h-4 flex items-center justify-center';
const PORTRAIT = 'w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center rounded-lg border-2 border-brown-600 bg-brown-900 text-4xl';

type GroundItem = { id: string; type: string; position: { x: number; y: number } };

// ------------------------------------------------------------------
// Button styles  (pixel-font rectangular buttons)
// ------------------------------------------------------------------
const BTN_CLASS =
  'font-display tracking-wide text-base sm:text-lg leading-none py-2 px-1 '
  + 'whitespace-normal break-words text-center w-full rounded-none '
  + 'bg-brown-700 border border-brown-900 hover:bg-brown-600 text-white cursor-pointer';
const BTN_DISABLED =
  'opacity-50 cursor-not-allowed';

// ------------------------------------------------------------------
// Main component
// ------------------------------------------------------------------
export default function InventoryPanel({
  worldId,
  game,
  selectedGroundItem,
  onCloseGroundItem,
}: {
  worldId: Id<'worlds'>;
  game: ServerGame;
  selectedGroundItem: GroundItem | null;
  onCloseGroundItem?: () => void;
}) {
  const humanTokenIdentifier = useQuery(api.world.userStatus, { worldId, token: getPlayerToken() });

  // All hooks must run unconditionally, before any early return (React rules of hooks).
  const dropItem = useMutation(api.world.humanDropItem);
  const equipItem = useMutation(api.world.humanEquipItem);
  const unequipItem = useMutation(api.world.humanUnequipItem);
  const pickUpItem = useMutation(api.world.humanPickUpItem);

  const [selected, setSelected] = useState<Selection>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Close selection on Escape key
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  // Get current player from game state
  const { currentPlayer, currentPlayerId } = useCurrentPlayer(game, humanTokenIdentifier);

  // --- Cell / slot click handlers ---
  const handleCellClick = (index: number) => {
    const cell = currentPlayer?.inventory[index];
    if (cell) {
      setSelected((prev: Selection) =>
        prev?.kind === 'cell' && prev.index === index ? null : { kind: 'cell', index },
      );
    } else {
      setSelected(null);
    }
  };

  const handleSlotClick = (slot: EquipmentSlot) => {
    const equipped = currentPlayer?.equipment[slot];
    if (equipped) {
      setSelected((prev: Selection) =>
        prev?.kind === 'slot' && prev.slot === slot ? null : { kind: 'slot', slot },
      );
    }
  };

  // --- Action handlers (clear selection after) ---
  const action = (actionFn: () => Promise<string | undefined>) => async () => {
    try {
      await actionFn();
    } catch (err) {
      console.warn('Inventory action failed:', err);
    }
    setSelected(null);
  };

  // --- Ground item pickup ---
  const handlePickUp = async () => {
    if (!selectedGroundItem) return;
    if (!currentPlayer) return;
    const dist = distance(currentPlayer.position, selectedGroundItem.position);
    if (dist > 1.5) {
      return; // show "далеко" instead of calling
    }
    await pickUpItem({ worldId, itemId: selectedGroundItem.id, token: getPlayerToken() });
    onCloseGroundItem?.();
  };

  const pickupDistance = selectedGroundItem && currentPlayer
    ? distance(currentPlayer.position, selectedGroundItem.position)
    : Infinity;
  const pickupInRange = pickupDistance <= 1.5;

  // --- Render helper: action buttons for a selected cell ---
  const renderCellActions = () => {
    if (selected?.kind !== 'cell') return null;
    const cell = currentPlayer?.inventory[selected.index];
    if (!cell) return null;
    const itemType = getItemType(cell.itemType);
    const canEquip = itemType?.equipSlot != null;

    return (
      <div className="mt-3 grid grid-cols-2 gap-1" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
        <button
          className={BTN_CLASS}
          onClick={action(() => dropItem({ worldId, itemType: cell.itemType, token: getPlayerToken() }))}
        >
          Выбросить
        </button>
        <button
          className={`${BTN_CLASS} ${canEquip ? '' : `${BTN_DISABLED}`}`}
          onClick={canEquip ? action(() => equipItem({ worldId, cellIndex: selected.index, token: getPlayerToken() })) : undefined}
          disabled={!canEquip}
          title={!canEquip ? 'Не предмет экипировки' : undefined}
        >
          Надеть
        </button>
        <button className={`${BTN_CLASS} ${BTN_DISABLED}`} disabled title="Скоро">
          Использовать
        </button>
        <button className={`${BTN_CLASS} ${BTN_DISABLED}`} disabled title="Скоро">
          Передать
        </button>
      </div>
    );
  };

  // --- Render helper: action buttons for a selected slot ---
  const renderSlotActions = () => {
    if (selected?.kind !== 'slot') return null;
    const equipped = currentPlayer?.equipment[selected.slot];
    if (!equipped) return null;

    return (
      <div className="mt-3" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
        <button
          className={BTN_CLASS}
          onClick={action(() => unequipItem({ worldId, slot: selected.slot, token: getPlayerToken() }))}
        >
          Снять
        </button>
      </div>
    );
  };

  if (!currentPlayer) {
    return null;
  }

  const player = currentPlayer;

  return (
    <div
      ref={panelRef}
      className={PANEL_CLASS}
      onClick={(e: React.MouseEvent) => e.stopPropagation()}
    >
      {/* Ground item selection dropdown */}
      {selectedGroundItem && (
        <div
          className="mb-3 rounded border border-brown-600 bg-brown-700 p-2"
          onClick={(e: React.MouseEvent) => e.stopPropagation()}
        >
          <div className="text-sm font-semibold mb-2 flex items-center gap-1">
            <span>{getItemType(selectedGroundItem.type)?.emoji ?? '?'}</span>
            <span>{getItemType(selectedGroundItem.type)?.name ?? selectedGroundItem.type}</span>
          </div>
          {!pickupInRange && (
            <div className="text-xs text-amber-400 mb-1">Далеко — подойди ближе</div>
          )}
          <div className="flex gap-1">
            <button
              className={`${BTN_CLASS} ${
                pickupInRange
                  ? 'bg-amber-600 hover:bg-amber-500 border-amber-800 text-white'
                  : 'bg-brown-600 text-brown-400 cursor-not-allowed'
              }`}
              onClick={handlePickUp}
              disabled={!pickupInRange}
            >
              Подобрать
            </button>
            <button
              className={`${BTN_CLASS} bg-brown-600 hover:bg-brown-500 text-brown-200`}
              onClick={() => onCloseGroundItem?.()}
            >
              Отмена
            </button>
          </div>
        </div>
      )}

      {/* Heading + gold */}
      <h2 className="bg-brown-700 p-2 font-display text-2xl sm:text-4xl tracking-wider shadow-solid text-center mb-2">
        Инвентарь
      </h2>
      <p className="text-center text-sm mb-3">
        Золото: {player.gold}
      </p>

      {/* Top block: portrait + equipment slots */}
      <div className="flex items-center justify-center gap-3 mb-3">
        {/* Portrait */}
        <div className={PORTRAIT}>
          <span>🧍</span>
        </div>
        {/* Player name */}
        <div className="text-sm text-brown-300 max-w-[80px] truncate">
          {currentPlayerId ? (game.playerDescriptions.get(currentPlayerId)?.name ?? 'Игрок') : 'Игрок'}
        </div>

        {/* Equipment slots: 2 rows × 3 cols */}
        <div className="grid grid-cols-3 gap-1">
          {EQUIPMENT_SLOTS.map(({ slot, name, emoji }) => {
            const equippedItemType = player.equipment[slot];
            const equipped = getItemType(equippedItemType ?? '');
            const hasItem = !!equippedItemType;
            const isSelected = selected?.kind === 'slot' && selected.slot === slot;
            return (
              <div
                key={slot}
                className={`${SLOT_FLEX} ${SLOT_SIZE} ${hasItem ? 'bg-brown-600 border-amber-600' : 'opacity-60'} ${isSelected ? 'ring-2 ring-amber-500' : ''}`}
                title={name}
                onClick={() => handleSlotClick(slot)}
              >
                <span className="text-lg sm:text-xl">
                  {hasItem ? (equipped?.emoji ?? equippedItemType) : emoji}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 6×6 grid */}
      <div className="grid grid-cols-6 gap-1">
        {player.inventory.map((cell: InventoryCell | null, index: number) => {
          if (cell == null) {
            return <div key={index} className={GRID_CELL} />;
          }
          const itemType = getItemType(cell.itemType);
          const emoji = itemType?.emoji ?? cell.itemType;
          const count = cell.count;
          const isSelected = selected?.kind === 'cell' && selected.index === index;
          return (
            <div
              key={index}
              className={`${GRID_CELL} ${isSelected ? 'ring-2 ring-amber-500' : ''}`}
              onClick={() => handleCellClick(index)}
            >
              <span className="text-xl sm:text-2xl">{emoji}</span>
              {count > 1 && (
                <span className={BADGE}>{count}</span>
              )}
            </div>
          );
        })}
      </div>

      {/* Action buttons below the grid — inside normal flow */}
      {renderCellActions()}
      {renderSlotActions()}
    </div>
  );
}

// ------------------------------------------------------------------
// Helper: get the current player from game state
// ------------------------------------------------------------------
function useCurrentPlayer(
  game: ServerGame,
  humanTokenIdentifier: string | undefined,
): {
  currentPlayer: Player | undefined;
  currentPlayerId: GameId<'players'> | undefined;
} {
  const humanPlayer = [...game.world.players.values()].find(
    (p) => p.human === humanTokenIdentifier,
  );
  if (!humanPlayer) {
    return { currentPlayer: undefined, currentPlayerId: undefined };
  }
  const player = game.world.players.get(humanPlayer.id);
  if (!player) {
    return { currentPlayer: undefined, currentPlayerId: undefined };
  }
  return { currentPlayer: player, currentPlayerId: humanPlayer.id };
}

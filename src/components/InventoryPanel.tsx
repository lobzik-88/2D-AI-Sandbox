import { useState, useRef, useEffect } from 'react';
import { useQuery, useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import { getItemType, EQUIPMENT_SLOTS, EquipmentSlot } from '../../convex/aiTown/itemTypes';
import { ServerGame } from '../hooks/serverGame';
import { distance } from '../../convex/util/geometry';

type MenuCell = { kind: 'cell'; index: number };
type MenuSlot = { kind: 'slot'; slot: string };
type MenuState = MenuCell | MenuSlot | null;

const PANEL_CLASS =
  'relative bg-brown-800 text-brown-100 border border-brown-900 rounded-lg p-3';
const SLOT_SIZE = 'w-10 h-10 sm:w-12 sm:h-12';
const SLOT_FLEX = 'flex items-center justify-center rounded border border-brown-700 bg-brown-700 cursor-pointer select-none';
const GRID_CELL = 'aspect-square rounded border border-brown-700 bg-brown-700 flex items-center justify-center cursor-pointer select-none relative';
const BADGE = 'absolute bottom-0 right-0 bg-amber-600 text-white text-xs rounded-full px-1 min-w-[16px] h-4 flex items-center justify-center';
const PORTRAIT = 'w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center rounded-lg border-2 border-brown-600 bg-brown-900 text-4xl';

type GroundItem = { id: string; type: string; position: { x: number; y: number } };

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
  const humanTokenIdentifier = useQuery(api.world.userStatus, { worldId });

  // All hooks must run unconditionally, before any early return (React rules of hooks).
  const dropItem = useMutation(api.world.humanDropItem);
  const equipItem = useMutation(api.world.humanEquipItem);
  const unequipItem = useMutation(api.world.humanUnequipItem);
  const pickUpItem = useMutation(api.world.humanPickUpItem);

  const [menu, setMenu] = useState<MenuState>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Close menu on outside click or Escape
  useEffect(() => {
    const handleClick = () => setMenu(null);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    if (menu) {
      window.addEventListener('click', handleClick);
      window.addEventListener('keydown', handleKey);
      return () => {
        window.removeEventListener('click', handleClick);
        window.removeEventListener('keydown', handleKey);
      };
    }
  }, [menu]);

  const humanPlayer = [...game.world.players.values()].find(
    (p) => p.human === humanTokenIdentifier,
  );
  if (!humanPlayer) {
    return null;
  }
  const player = game.world.players.get(humanPlayer.id);
  if (!player) {
    return null;
  }
  const playerName = game.playerDescriptions.get(humanPlayer.id)?.name ?? 'Игрок';

  const handleCellClick = (index: number) => {
    const cell = player.inventory[index];
    if (cell) {
      setMenu({ kind: 'cell', index });
    }
  };

  const handleSlotClick = (slot: string) => {
    const equippedItemType = player.equipment[slot as EquipmentSlot];
    if (equippedItemType) {
      setMenu({ kind: 'slot', slot });
    }
  };

  const closeAndAction = (action: () => Promise<unknown>) => async () => {
    try {
      await action();
    } catch (err) {
      console.warn('Inventory action failed:', err);
    }
    setMenu(null);
  };

  // --- Ground item pickup ---
  const handlePickUp = async () => {
    if (!selectedGroundItem) return;
    if (!player) return;
    const dist = distance(player.position, selectedGroundItem.position);
    if (dist > 1.5) {
      return; // show "далеко" instead of calling
    }
    await pickUpItem({ worldId, itemId: selectedGroundItem.id });
    onCloseGroundItem?.();
  };

  // Ground item distance for display
  const pickupDistance = selectedGroundItem && player
    ? distance(player.position, selectedGroundItem.position)
    : Infinity;
  const pickupInRange = pickupDistance <= 1.5;

  return (
    <div
      ref={panelRef}
      className={PANEL_CLASS}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Ground item selection dropdown */}
      {selectedGroundItem && (
        <div
          className="mb-3 rounded border border-brown-600 bg-brown-700 p-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="text-sm font-semibold mb-2 flex items-center gap-1">
            <span>{getItemType(selectedGroundItem.type)?.emoji ?? '?'}</span>
            <span>{getItemType(selectedGroundItem.type)?.name ?? selectedGroundItem.type}</span>
          </div>
          {!pickupInRange && (
            <div className="text-xs text-amber-400 mb-1">Далеко — подойди ближе</div>
          )}
          <div className="flex gap-2">
            <button
              className={`flex-1 text-left px-2 py-1 text-sm rounded ${
                pickupInRange
                  ? 'bg-amber-600 hover:bg-amber-500 text-white cursor-pointer'
                  : 'bg-brown-600 text-brown-400 cursor-not-allowed'
              }`}
              onClick={handlePickUp}
              disabled={!pickupInRange}
            >
              Подобрать
            </button>
            <button
              className="px-2 py-1 text-sm rounded bg-brown-600 hover:bg-brown-500 text-brown-200 cursor-pointer"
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
          {playerName}
        </div>

        {/* Equipment slots: 2 rows × 3 cols */}
        <div className="grid grid-cols-3 gap-1">
          {EQUIPMENT_SLOTS.map(({ slot, name, emoji }) => {
            const equippedItemType = player.equipment[slot];
            const equipped = getItemType(equippedItemType ?? '');
            const hasItem = !!equippedItemType;
            return (
              <div
                key={slot}
                className={`${SLOT_FLEX} ${SLOT_SIZE} ${hasItem ? 'bg-brown-600 border-amber-600' : 'opacity-60'}`}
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
        {player.inventory.map((cell, index) => {
          if (cell == null) {
            return <div key={index} className={GRID_CELL} />;
          }
          const itemType = getItemType(cell.itemType);
          const emoji = itemType?.emoji ?? cell.itemType;
          const count = cell.count;
          return (
            <div
              key={index}
              className={GRID_CELL}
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

      {/* Click menu */}
      {menu && <ClickMenu
        menu={menu}
        player={player}
        dropItem={dropItem}
        equipItem={equipItem}
        unequipItem={unequipItem}
        worldId={worldId}
        closeAndAction={closeAndAction}
        onClose={() => setMenu(null)}
      />}
    </div>
  );
}

// ------------------------------------------------------------------
// ClickMenu – absolutely positioned dropdown inside the panel
// ------------------------------------------------------------------
function ClickMenu({
  menu,
  player,
  dropItem,
  equipItem,
  unequipItem,
  worldId,
  closeAndAction,
  onClose,
}: {
  menu: MenuCell | MenuSlot;
  player: {
    inventory: import('../../convex/aiTown/inventory').Inventory;
    equipment: import('../../convex/aiTown/inventory').Equipment;
  };
  dropItem: (args: { worldId: Id<'worlds'>; itemType: string }) => Promise<string | undefined>;
  equipItem: (args: { worldId: Id<'worlds'>; cellIndex: number }) => Promise<string | undefined>;
  unequipItem: (args: { worldId: Id<'worlds'>; slot: string }) => Promise<string | undefined>;
  worldId: Id<'worlds'>;
  closeAndAction: (action: () => Promise<unknown>) => () => Promise<void>;
  onClose: () => void;
}) {
  if (menu.kind === 'cell') {
    const cell = player.inventory[menu.index];
    if (!cell) return null;
    const itemType = getItemType(cell.itemType);
    const canEquip = itemType?.equipSlot != null;
    return (
      <div
        className="absolute z-50 bottom-full left-0 right-0 mb-1 bg-brown-700 border border-brown-600 rounded shadow-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <MenuItem label="Выбросить" onClick={closeAndAction(() => dropItem({ worldId, itemType: cell.itemType }))} />
        {canEquip && (
          <MenuItem label="Экипировать" onClick={closeAndAction(() => equipItem({ worldId, cellIndex: menu.index }))} />
        )}
        {!canEquip && (
          <MenuItemDisabled label="Экипировать" hint="Не предмет экипировки" />
        )}
        <MenuItemDisabled label="Использовать" hint="Скоро" />
        <MenuItemDisabled label="Передать / обменять" hint="Скоро" />
      </div>
    );
  }

  // Slot menu
  const equippedItem = player.equipment[menu.slot as EquipmentSlot];
  if (!equippedItem) return null;
  return (
    <div
      className="absolute z-50 bottom-full left-0 right-0 mb-1 bg-brown-700 border border-brown-600 rounded shadow-lg overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      <MenuItem label="Снять" onClick={closeAndAction(() => unequipItem({ worldId, slot: menu.slot }))} />
    </div>
  );
}

// ------------------------------------------------------------------
// Menu item helpers
// ------------------------------------------------------------------
function MenuItem({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      className="w-full text-left px-3 py-2 text-sm hover:bg-brown-600 text-brown-100 cursor-pointer"
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function MenuItemDisabled({ label, hint }: { label: string; hint: string }) {
  return (
    <div
      className="w-full px-3 py-2 text-sm text-brown-400 cursor-not-allowed"
      aria-disabled="true"
      title={hint}
    >
      {label}
    </div>
  );
}

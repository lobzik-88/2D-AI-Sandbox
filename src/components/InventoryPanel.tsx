import { EmojiIcon } from './ItemEmoji.tsx';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useQuery, useMutation } from 'convex/react';
import { ConvexError } from 'convex/values';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import { GameId } from '../../convex/aiTown/ids';
import { getItemType, EQUIPMENT_SLOTS, EquipmentSlot, itemTypeName, slotName, isEdibleItem } from '../../convex/aiTown/itemTypes';
import { toast } from 'react-toastify';
import { ServerGame } from '../hooks/serverGame';
import type { Player } from '../../convex/aiTown/player';
import type { InventoryCell } from '../../convex/aiTown/inventory';
import { getPlayerToken } from '../playerToken';
import { RECIPES, canStartCraft, canContinueCraft, hammerGradeInHand, findCapsuleCellByOutput, liveCraftProgressMs, stationBlockingError } from '../../convex/aiTown/crafting';
import { findCapsuleCell } from '../../convex/aiTown/inventory';
import { isHomeCookingAvailable } from '../../convex/aiTown/house';
import { serverNow } from '../serverClock.ts';
import { t } from '../../convex/i18n';
import { useLocale } from '../locale';

// ------------------------------------------------------------------
// Types
// ------------------------------------------------------------------
type Selection =
  | { kind: 'cell'; index: number }
  | { kind: 'slot'; slot: EquipmentSlot }
  | null;

type GroundItem = { id: string; type: string; position: { x: number; y: number } };

// ------------------------------------------------------------------
// Visual styles
// ------------------------------------------------------------------
const PANEL_CLASS =
  'relative bg-brown-800 text-brown-100 border border-brown-900 rounded-lg p-3';
const SLOT_SIZE = 'w-10 h-10 sm:w-12 sm:h-12';
const SLOT_FLEX = 'flex items-center justify-center rounded border border-brown-700 bg-brown-700 cursor-pointer select-none';
const GRID_CELL = 'aspect-square rounded border border-brown-700 bg-brown-700 flex items-center justify-center cursor-pointer select-none relative';
const BADGE = 'absolute bottom-0 right-0 bg-amber-600 text-white text-xs rounded-full px-1 min-w-[16px] h-4 flex items-center justify-center';

// Centre cell (emoji + outfit)
const CENTRE_CELL = 'w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center rounded border-2 border-brown-600 bg-brown-900 cursor-pointer select-none relative';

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
  const lang = useLocale();
  const humanTokenIdentifier = useQuery(api.world.userStatus, { worldId, token: getPlayerToken() });

  // All hooks must run unconditionally, before any early return (React rules of hooks).
  const dropItem = useMutation(api.world.humanDropItem);
  const equipItem = useMutation(api.world.humanEquipItem);
  const unequipItem = useMutation(api.world.humanUnequipItem);
  const pickUpItem = useMutation(api.world.humanPickUpItem);
  const humanSetName = useMutation(api.world.humanSetName);
  const dropGold = useMutation(api.world.humanDropGold);
  const craft = useMutation(api.world.humanCraft);
  const experiment = useMutation(api.world.humanExperiment);
  const eatItem = useMutation(api.world.humanEat);

  const [selected, setSelected] = useState<Selection>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Get current player from game state (must be before any rename callbacks that use it)
  const { currentPlayer, currentPlayerId } = useCurrentPlayer(game, humanTokenIdentifier);

  // --- Rename state ---
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const renameInputRef = useRef<HTMLInputElement>(null);

  // --- Gold drop state ---
  const [goldDropOpen, setGoldDropOpen] = useState(false);
  const [goldAmount, setGoldAmount] = useState('1');
  const [goldDropError, setGoldDropError] = useState('');

  // --- Craft panel state ---
  const [craftOpen, setCraftOpen] = useState(false);
  const [craftError, setCraftError] = useState<string | null>(null);
  const [inventoryOpen, setInventoryOpen] = useState(true);

  // --- Experiment panel state ---
  const [experimentOpen, setExperimentOpen] = useState(false);
  const [experimentQty, setExperimentQty] = useState<Record<string, number>>({});
  const [experimentError, setExperimentError] = useState<string | null>(null);

  // --- Hover-подсказка с названием предмета у курсора (у льна и палки один эмодзи 🌿) ---
  const [itemTip, setItemTip] = useState<{ text: string; x: number; y: number } | null>(null);

  const startRename = useCallback(() => {
    const name =
      currentPlayerId != null
        ? (game.playerDescriptions.get(currentPlayerId)?.name ?? t(lang, 'ui.inventory.playerFallback'))
        : t(lang, 'ui.inventory.playerFallback');
    setRenameValue(name);
    setRenaming(true);
  }, [game.playerDescriptions, currentPlayerId, lang]);

  const commitRename = useCallback(async () => {
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    try {
      await humanSetName({ worldId, token: getPlayerToken(), name: trimmed });
    } catch (err) {
      console.warn('Rename failed:', err);
    }
    setRenaming(false);
  }, [humanSetName, worldId, renameValue]);

  const cancelRename = useCallback(() => {
    setRenaming(false);
  }, []);

  // Close selection on Escape key
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelected(null);
        // If renaming, cancel on Escape
        if (renaming) {
          setRenaming(false);
        }
        if (goldDropOpen) {
          setGoldDropOpen(false);
          setGoldDropError('');
        }
        if (craftOpen) {
          setCraftOpen(false);
          setCraftError(null);
        }
        if (experimentOpen) {
          setExperimentOpen(false);
          setExperimentError(null);
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [renaming, goldDropOpen, craftOpen, experimentOpen]);

  // Focus input when rename starts
  useEffect(() => {
    if (renaming) {
      renameInputRef.current?.focus();
    }
  }, [renaming]);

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
    try {
      await pickUpItem({ worldId, itemId: selectedGroundItem.id, token: getPlayerToken() });
    } catch (err) {
      console.warn('Pickup failed:', err);
    }
    onCloseGroundItem?.();
  };

  // --- Gold drop ---
  const handleDropGold = async () => {
    setGoldDropError('');
    const amount = Number(goldAmount);
    if (!Number.isInteger(amount) || amount < 1 || amount > player.gold) {
      setGoldDropError(t(lang, 'ui.inventory.goldDrop.invalid', { max: player.gold }));
      return;
    }
    try {
      await dropGold({ worldId, amount, token: getPlayerToken() });
      setGoldDropOpen(false);
      setGoldAmount('1');
    } catch (err) {
      setGoldDropError(t(lang, 'ui.inventory.goldDrop.failed'));
    }
  };

  const cancelGoldDrop = useCallback(() => {
    setGoldDropOpen(false);
    setGoldDropError('');
  }, []);

  // --- Render helper: action buttons for a selected cell ---
  const renderCellActions = () => {
    if (selected?.kind !== 'cell') return null;
    const cell = currentPlayer?.inventory[selected.index];
    if (!cell) return null;
    const itemType = getItemType(cell.itemType);
    const canEquip = itemType?.equipSlot != null;
    const canEat = isEdibleItem(cell.itemType);

    return (
      <div className="mt-3 grid grid-cols-2 gap-1" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
        <button
          className={BTN_CLASS}
          onClick={action(() => dropItem({ worldId, itemType: cell.itemType, token: getPlayerToken() }))}
        >
          {t(lang, 'ui.inventory.drop')}
        </button>
        <button
          className={`${BTN_CLASS} ${canEquip ? '' : `${BTN_DISABLED}`}`}
          onClick={canEquip ? action(() => equipItem({ worldId, cellIndex: selected.index, token: getPlayerToken() })) : undefined}
          disabled={!canEquip}
          title={!canEquip ? t(lang, 'ui.inventory.notEquippable') : undefined}
        >
          {t(lang, 'ui.inventory.equip')}
        </button>
        <button
          className={`${BTN_CLASS} ${canEat ? '' : `${BTN_DISABLED}`}`}
          onClick={canEat ? action(() => {
            if ((itemType?.hungerRestore ?? 0) < 0) toast.info(t(lang, 'ui.inventory.stickYuck'));
            return eatItem({ worldId, itemType: cell.itemType, token: getPlayerToken() });
          }) : undefined}
          disabled={!canEat}
          title={!canEat ? t(lang, 'ui.inventory.notEdible') : t(lang, 'ui.inventory.eatOne')}
        >
          {t(lang, 'ui.inventory.eat')}
        </button>
        <button className={`${BTN_CLASS} ${BTN_DISABLED}`} disabled title={t(lang, 'ui.common.soon')}>
          {t(lang, 'ui.inventory.give')}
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
          {t(lang, 'ui.inventory.unequip')}
        </button>
      </div>
    );
  };

  if (!currentPlayer) {
    return null;
  }

  const player = currentPlayer;

  // --- Подсказка у курсора для ячеек инвентаря ---
  const showItemTip = (e: React.MouseEvent, text: string) =>
    setItemTip({ text, x: e.clientX, y: e.clientY });
  const moveItemTip = (e: React.MouseEvent) =>
    setItemTip((t) => (t ? { text: t.text, x: e.clientX, y: e.clientY } : null));
  const hideItemTip = () => setItemTip((t) => (t ? null : t));

  // Aggregate inventory by itemType for experiment panel (skip capsules)
  const experimentItems = (() => {
    const counts: Record<string, number> = {};
    for (const cell of player.inventory) {
      if (!cell || cell.capsule) continue;
      counts[cell.itemType] = (counts[cell.itemType] ?? 0) + cell.count;
    }
    return Object.entries(counts).map(([itemType, count]) => ({ itemType, count }));
  })();

  // Filter recipes to only known ones
  const knownIds = player.knownRecipes ?? [];
  const visibleRecipes = RECIPES.filter((r) => knownIds.includes(r.id));
  const craftNow = serverNow();
  const craftSpeed = currentPlayer?.hungerSpeedMult?.() ?? 1;

  // Player name for the header
  const playerName =
    currentPlayerId != null
      ? (game.playerDescriptions.get(currentPlayerId)?.name ?? t(lang, 'ui.inventory.playerFallback'))
      : t(lang, 'ui.inventory.playerFallback');

  // Build a map from slot to index in EQUIPMENT_SLOTS for easy lookup
  const slotIndex = new Map(EQUIPMENT_SLOTS.map((s, i) => [s.slot, i]));

  // --- Render helper: a single Diablo-2-style equipment cell ---
  const renderEquipSlot = (slot: EquipmentSlot, fill: boolean) => {
    if (!fill) {
      const info = EQUIPMENT_SLOTS.find((s) => s.slot === slot);
      return (
        <div
          key={slot}
          className={`${SLOT_FLEX} ${SLOT_SIZE} opacity-40`}
          title={slotName(slot, lang)}
        >
          <EmojiIcon emoji={info?.emoji} className="inline-block h-6 w-6 object-contain" />
        </div>
      );
    }

    const equippedItemType = player.equipment[slot];
    const equipped = getItemType(equippedItemType ?? '');
    const hasItem = !!equippedItemType;
    const isSelected = selected?.kind === 'slot' && selected.slot === slot;
    const info = EQUIPMENT_SLOTS.find((s) => s.slot === slot);

    return (
      <div
        key={slot}
        className={`${SLOT_FLEX} ${SLOT_SIZE} ${hasItem ? 'bg-brown-600 border-amber-600' : 'opacity-60'} ${isSelected ? 'ring-2 ring-amber-500' : ''}`}
        title={slotName(slot, lang)}
        onClick={() => handleSlotClick(slot)}
      >
        <EmojiIcon
          emoji={hasItem ? (equipped?.emoji ?? equippedItemType) : info?.emoji}
          className="inline-block h-6 w-6 object-contain"
        />
      </div>
    );
  };

  // --- Centre cell: emoji + outfit ---
  const outfitEquipped = !!player.equipment['outfit'];
  const isCentreSelected = selected?.kind === 'slot' && selected.slot === 'outfit';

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
            <EmojiIcon emoji={getItemType(selectedGroundItem.type)?.emoji ?? '?'} />
            <span>{itemTypeName(selectedGroundItem.type, lang)}</span>
          </div>
          <div className="flex gap-1">
            <button
              className={`${BTN_CLASS} bg-amber-600 hover:bg-amber-500 border-amber-800 text-white`}
              onClick={handlePickUp}
            >
              {t(lang, 'ui.inventory.pickUp')}
            </button>
            <button
              className={`${BTN_CLASS} bg-brown-600 hover:bg-brown-500 text-brown-200`}
              onClick={() => onCloseGroundItem?.()}
            >
              {t(lang, 'ui.common.cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Heading: player name (with rename) + gold */}
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-display text-2xl sm:text-4xl tracking-wider shadow-solid">
          {renaming ? (
            <div className="flex items-center gap-1" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
              <input
                ref={renameInputRef}
                className="bg-brown-700 border border-brown-500 text-brown-100 font-display text-2xl sm:text-4xl tracking-wider px-1 py-0 rounded outline-none w-40"
                value={renameValue}
                maxLength={20}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e: React.KeyboardEvent) => {
                  if (e.key === 'Enter') commitRename();
                }}
              />
              <button className="text-sm font-display bg-amber-700 px-1 rounded hover:bg-amber-600" onClick={commitRename}>OK</button>
              <button className="text-sm font-display bg-brown-600 px-1 rounded hover:bg-brown-500" onClick={cancelRename}>{t(lang, 'ui.common.cancel')}</button>
            </div>
          ) : (
            <span className="text-center">{playerName}</span>
          )}
        </h2>
        <div className="flex items-center gap-2">
          {/* Rename pencil */}
          {!renaming && (
            <button
              className="text-brown-300 hover:text-amber-400 text-sm ml-2"
              title={t(lang, 'ui.inventory.renameTitle')}
              onClick={() => startRename()}
            >
              ✏️
            </button>
          )}
          <span className="text-sm">{t(lang, 'ui.player.gold', { gold: player.gold })}</span>
          <button
            className="text-sm text-brown-300 hover:text-amber-400 ml-1"
            title={t(lang, 'ui.inventory.dropGold.title')}
            onClick={() => { setGoldDropOpen(true); setGoldAmount('1'); setGoldDropError(''); }}
          >
            🪙
          </button>
        </div>
      </div>

      {/* Gold drop inline form */}
      {goldDropOpen && (
        <div className="mb-3 rounded border border-brown-600 bg-brown-700 p-2" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
          <div className="flex items-center gap-2 mb-1">
            <input
              type="number"
              min={1}
              max={player.gold}
              value={goldAmount}
              onChange={(e) => setGoldAmount(e.target.value)}
              className="bg-brown-800 border border-brown-500 text-brown-100 text-sm px-2 py-1 w-24 outline-none"
            />
            <button className={BTN_CLASS} onClick={handleDropGold}>{t(lang, 'ui.inventory.drop')}</button>
            <button className={BTN_CLASS} onClick={cancelGoldDrop}>{t(lang, 'ui.common.cancel')}</button>
          </div>
          {goldDropError && <p className="text-amber-400 text-xs">{goldDropError}</p>}
        </div>
      )}

      {/* Hunger bar */}
      <div className="mb-3" title={t(lang, 'ui.player.hunger.title')}>
        <div className="flex justify-between text-xs mb-1">
          <span>{t(lang, 'ui.player.hunger')}</span>
          <span>{player.hunger ?? 8}/9</span>
        </div>
        <div className="h-2 rounded bg-brown-900 overflow-hidden">
          <div
            className="h-2 rounded"
            style={{
              width: `${Math.max(0, Math.min(9, player.hunger ?? 8)) / 9 * 100}%`,
              backgroundColor: (player.hunger ?? 8) <= 4 ? '#dc2626' : '#d97706',
            }}
          />
        </div>
      </div>

      {/* Diablo-2-style equipment grid: 3×3 */}
      <div className="grid grid-cols-3 gap-1 justify-items-center items-center mb-3">
        {/* Row 1: empty, hat, empty */}
        <div />
        {renderEquipSlot('hat', true)}
        <div />

        {/* Row 2: leftHand, centre (emoji + outfit), rightHand */}
        {renderEquipSlot('leftHand', true)}
        {/* Centre cell — outfit slot with emoji portrait */}
        <div
          className={`${CENTRE_CELL} ${isCentreSelected ? 'ring-2 ring-amber-500' : ''}`}
          title={slotName('outfit', lang)}
          onClick={() => handleSlotClick('outfit')}
        >
          <span className="text-4xl sm:text-5xl">{outfitEquipped ? '🕴' : '🧍'}</span>
        </div>
        {renderEquipSlot('rightHand', true)}

        {/* Row 3: mittens, sandals, empty */}
        {renderEquipSlot('mittens', true)}
        {renderEquipSlot('sandals', true)}
        <div />
      </div>

      {/* 6×6 grid: сворачивается кнопкой-заголовком «Инвентарь» (экипировку не трогаем) */}
      <button
        className={`mt-2 ${BTN_CLASS} ${inventoryOpen ? 'border-b-0' : ''}`}
        onClick={() => {
          if (inventoryOpen) setSelected((prev) => (prev?.kind === 'cell' ? null : prev));
          setInventoryOpen((v) => !v);
        }}
      >
        {t(lang, 'ui.inventory.title')}
      </button>
      {inventoryOpen && (
        <div className="border border-t-0 border-brown-900 bg-brown-800 p-1">
          <div className="grid grid-cols-6 gap-1">
            {player.inventory.map((cell: InventoryCell | null, index: number) => {
              if (cell == null) {
                return <div key={index} className={GRID_CELL} />;
              }
              const itemType = getItemType(cell.itemType);
              const emoji = itemType?.emoji ?? cell.itemType;
              const count = cell.count;
              const isSelected = selected?.kind === 'cell' && selected.index === index;
              // Название для подсказки; у заготовки — что именно крафтится.
              const capRecipe = cell.capsule
                ? RECIPES.find((r) => r.id === cell.capsule!.recipeId)
                : undefined;
              const tipText = cell.capsule
                ? t(lang, 'ui.inventory.capsuleTip', {
                    name: capRecipe?.output
                      ? itemTypeName(capRecipe.output, lang)
                      : t(lang, 'ui.common.itemFallback'),
                  })
                : itemTypeName(cell.itemType, lang);
              return (
                <div
                  key={index}
                  className={`${GRID_CELL} ${isSelected ? 'ring-2 ring-amber-500' : ''}`}
                  onClick={() => handleCellClick(index)}
                  onMouseEnter={(e) => showItemTip(e, tipText)}
                  onMouseMove={moveItemTip}
                  onMouseLeave={hideItemTip}
                >
                  <EmojiIcon emoji={emoji} className="inline-block h-7 w-7 object-contain" />
                  {count > 1 && (
                    <span className={BADGE}>{count}</span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Action buttons below the grid — внутри сворачиваемого блока */}
          {renderCellActions()}
        </div>
      )}

      {/* Действия выбранного слота экипировки — не сворачиваются */}
      {renderSlotActions()}

      {/* Craft: кнопка — шапка раскрывающегося меню */}
      <div className="mt-2">
        <button
          className={`${BTN_CLASS} ${craftOpen ? 'border-b-0' : ''}`}
          onClick={() => { setCraftOpen((v) => !v); setCraftError(null); }}
        >
          {t(lang, 'ui.inventory.craft')}
        </button>

        {craftOpen && (
          <div className="border border-t-0 border-brown-900 bg-brown-700 p-2" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
            {player.pendingCraft != null && (
              <div className="text-xs text-amber-400 mb-2">{t(lang, 'ui.inventory.busyCrafting')}</div>
            )}

          <div className="max-h-64 overflow-y-auto">
            {visibleRecipes.length === 0 && (
              <p className="text-xs text-brown-300">
                {t(lang, 'ui.inventory.noRecipes')}
              </p>
            )}
            {visibleRecipes.map((recipe) => {
              const outputType = getItemType(recipe.output);
              const isUpgrade = recipe.method === 'upgrade';
              const hammerInHand = hammerGradeInHand(player.equipment) != null;
              const idxExact = findCapsuleCell(player.inventory, recipe.id);
              const idx = idxExact >= 0 ? idxExact : findCapsuleCellByOutput(player.inventory, recipe.output);
              const hasCap = idx >= 0;
              const cell = hasCap ? player.inventory[idx] : null;
              const capRecipe = cell?.capsule ? RECIPES.find((r) => r.id === cell.capsule!.recipeId) : undefined;
              const effectiveRecipe = capRecipe ?? recipe;
              let r = hasCap
                ? canContinueCraft(player.equipment, effectiveRecipe, lang)
                : canStartCraft(player.inventory, player.equipment, recipe, lang);
              if (r.ok) {
                const homeCook = isHomeCookingAvailable(game.world as any, player.id, player.position);
                const stationErr = stationBlockingError(effectiveRecipe, player.position, homeCook, lang);
                if (stationErr) {
                  r = { ok: false, error: stationErr };
                }
              }
              const pendingStart = hasCap && player.pendingCraft != null && player.pendingCraft.cellIndex === idx
                ? player.pendingCraft.startedAt
                : undefined;
              const capProgressMs = cell?.capsule != null
                ? liveCraftProgressMs(cell.capsule, pendingStart, craftNow, craftSpeed)
                : 0;
              const capRemainSec = cell?.capsule != null
                ? Math.max(0, Math.ceil((cell.capsule.durationMs - capProgressMs) / 1000))
                : 0;

              return (
                <div key={recipe.id} className="flex items-start gap-2 mb-1 pb-1 border-b border-brown-600 last:border-0">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold flex items-center gap-1">
                      <EmojiIcon emoji={outputType?.emoji ?? recipe.output} />
                      <span>{itemTypeName(recipe.output, lang)}</span>
                      {isUpgrade && <span className="text-xs text-brown-300">{t(lang, 'ui.inventory.upgradeTag')}</span>}
                    </div>
                    <div className="text-xs text-brown-300 flex flex-wrap gap-1 mt-0.5">
                      {recipe.inputs.map((inp) => {
                        const inpType = getItemType(inp.itemType);
                        const have = player.inventory
                          .filter((c) => c != null && c.itemType === inp.itemType && c.capsule == null)
                          .reduce((s, c) => s + c!.count, 0);
                        const need = inp.count;
                        return (
                          <span
                            key={inp.itemType}
                            className={`${have < need ? 'text-amber-400' : ''}`}
                          >
                            <EmojiIcon emoji={inpType?.emoji ?? inp.itemType} /> {have}/{need}
                            {recipe.needsHammer && !hammerInHand ? t(lang, 'ui.inventory.hammerInHand') : ''}
                          </span>
                        );
                      })}
                    </div>
                    {hasCap && cell?.capsule != null && (
                      <div className="text-xs text-emerald-300 mt-0.5">
                        {t(lang, 'ui.inventory.capsuleProgress', { percent: Math.round(100 * capProgressMs / cell.capsule.durationMs) })}
                        {capRemainSec > 0 ? t(lang, 'ui.inventory.capsuleRemaining', { n: capRemainSec }) : t(lang, 'ui.inventory.capsuleReady')}
                      </div>
                    )}
                    {hasCap && !r.ok && (
                      <div className="text-xs text-amber-400 mt-0.5">{r.error}</div>
                    )}
                  </div>
                  <button
                    className={`w-auto px-2 py-1 text-xs rounded ${
                      player.pendingCraft != null || !r.ok
                        ? 'opacity-50 cursor-not-allowed bg-brown-800 border border-brown-700 text-brown-400'
                        : 'bg-amber-600 hover:bg-amber-500 border border-amber-700 text-white cursor-pointer'
                    }`}
                    disabled={player.pendingCraft != null || !r.ok}
                    title={!r.ok ? r.error : ''}
                    onClick={async () => {
                      try {
                        await craft({ worldId, recipeId: recipe.id, token: getPlayerToken() });
                        setCraftError(null);
                      } catch (err) {
                        setCraftError(
                          err instanceof ConvexError
                            ? String(err.data)
                            : err instanceof Error
                              ? err.message
                              : t(lang, 'ui.inventory.craftFailed'),
                        );
                      }
                    }}
                  >
                    {hasCap ? t(lang, 'ui.inventory.continue') : t(lang, 'ui.inventory.make')}
                  </button>
                </div>
              );
            })}
          </div>

          {craftError != null && <p className="text-amber-400 text-xs mt-2">{craftError}</p>}
          </div>
        )}
      </div>

      {/* Experiment: кнопка — шапка раскрывающегося меню */}
      <div className="mt-2">
        <button
          className={`${BTN_CLASS} ${experimentOpen ? 'border-b-0' : ''}`}
          onClick={() => { setExperimentOpen((v) => !v); setExperimentError(null); }}
        >
          {t(lang, 'ui.inventory.experiment')}
        </button>

        {experimentOpen && (
          <div className="border border-t-0 border-brown-900 bg-brown-700 p-2" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
            <p className="text-[11px] text-brown-300 mb-2">{t(lang, 'ui.inventory.experiment.help')}</p>

          {experimentItems.length === 0 && (
            <p className="text-xs text-brown-300 mb-2">{t(lang, 'ui.inventory.experiment.empty')}</p>
          )}
          {experimentItems.map((it) => {
            const itType = getItemType(it.itemType);
            const qty = experimentQty[it.itemType] ?? 0;
            return (
              <div key={it.itemType} className="flex items-center gap-2 mb-1 pb-1 border-b border-brown-600 last:border-0">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold flex items-center gap-1">
                    <EmojiIcon emoji={itType?.emoji ?? it.itemType} />
                    <span>{itemTypeName(it.itemType, lang)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    className={`px-2 py-1 text-xs rounded ${
                      qty <= 0
                        ? 'opacity-50 cursor-not-allowed bg-brown-800 border border-brown-700 text-brown-400'
                        : 'bg-brown-600 hover:bg-brown-500 border border-brown-500 text-white cursor-pointer'
                    }`}
                    disabled={qty <= 0}
                    type="button"
                    onClick={() =>
                      setExperimentQty((prev) => ({
                        ...prev,
                        [it.itemType]: Math.max(0, (prev[it.itemType] ?? 0) - 1),
                      }))
                    }
                  >
                    −
                  </button>
                  <span className="text-sm w-8 text-center">{qty}</span>
                  <button
                    className={`px-2 py-1 text-xs rounded ${
                      qty >= it.count
                        ? 'opacity-50 cursor-not-allowed bg-brown-800 border border-brown-700 text-brown-400'
                        : 'bg-brown-600 hover:bg-brown-500 border border-brown-500 text-white cursor-pointer'
                    }`}
                    disabled={qty >= it.count}
                    type="button"
                    onClick={() =>
                      setExperimentQty((prev) => ({
                        ...prev,
                        [it.itemType]: Math.min(it.count, (prev[it.itemType] ?? 0) + 1),
                      }))
                    }
                  >
                    +
                  </button>
                </div>
              </div>
            );
          })}

          <button
            className={`mt-2 ${BTN_CLASS}`}
            disabled={
              Object.values(experimentQty).reduce((s, c) => s + c, 0) === 0
                || player.pendingCraft != null
                || player.pendingWork != null
            }
            title={
              Object.values(experimentQty).reduce((s, c) => s + c, 0) === 0
                ? t(lang, 'ui.inventory.experiment.selectItems')
                : player.pendingCraft != null
                  ? t(lang, 'ui.inventory.busyCrafting')
                  : player.pendingWork != null
                    ? t(lang, 'ui.inventory.busyWorking')
                    : ''
            }
            onClick={async () => {
              const items = Object.entries(experimentQty)
                .filter(([, c]) => c > 0)
                .map(([itemType, count]) => ({ itemType, count }));
              try {
                await experiment({ worldId, items, token: getPlayerToken() });
                setExperimentQty({});
                setExperimentError(null);
              } catch (err) {
                const msg =
                  err instanceof ConvexError
                    ? String(err.data)
                    : err instanceof Error
                      ? err.message
                      : t(lang, 'ui.inventory.experiment.failed');
                setExperimentError(msg);
              }
            }}
          >
            {t(lang, 'ui.inventory.experiment.try')}
          </button>
          {experimentError != null && <p className="text-amber-400 text-xs mt-2">{experimentError}</p>}
          </div>
        )}
      </div>

      {/* Подсказка с названием предмета у курсора */}
      {itemTip && (
        <div
          className="fixed z-[1000] pointer-events-none px-2 py-1 rounded bg-brown-900 text-brown-100 border border-amber-600 text-xs sm:text-sm whitespace-nowrap shadow-lg"
          style={{
            left: Math.min(itemTip.x + 14, window.innerWidth - 8),
            top: itemTip.y + 18,
            transform: itemTip.x > window.innerWidth - 180 ? 'translateX(-100%)' : undefined,
          }}
        >
          {itemTip.text}
        </div>
      )}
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

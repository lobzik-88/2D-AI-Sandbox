import { useEffect, useState } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import { getItemType } from '../../convex/aiTown/itemTypes';
import { sellPrice, SHOP_ASSORTMENT, buyPrice } from '../../convex/aiTown/shop';
import { getPlayerToken } from '../playerToken';
import { ZONES, findZoneAt } from '../../data/zones';
import { ServerGame } from '../hooks/serverGame';
import ExpandFromCenter from './ExpandFromCenter.tsx';

// ------------------------------------------------------------------
// Button style (das-29)
// ------------------------------------------------------------------
const BTN_CLASS =
  'font-display tracking-wide text-base sm:text-lg leading-none py-2 px-1 '
  + 'whitespace-normal break-words text-center w-full rounded-none '
  + 'bg-brown-700 border border-brown-900 hover:bg-brown-600 text-white cursor-pointer';

// ------------------------------------------------------------------
// Main component
// ------------------------------------------------------------------
export default function ShopPopup({
  worldId,
  game,
  open,
  onClose,
}: {
  worldId: Id<'worlds'>;
  game: ServerGame;
  open: boolean;
  onClose: () => void;
}) {
  const sellItem = useMutation(api.world.humanSellItem);
  const buyItem = useMutation(api.world.humanBuyItem);
  const trade = useMutation(api.world.humanTrade);

  const [sellItemArgs, setSellItemArgs] = useState<{ itemType: string; count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Close on Escape
  useEffect(() => {
    if (!open) return;

    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;

  // Find the human player the same way InventoryPanel does.
  const humanTokenIdentifier = getPlayerToken();
  const humanPlayer = game
    ? [...game.world.players.values()].find((p) => p.human === humanTokenIdentifier)
    : undefined;

  if (!humanPlayer) return null;

  const player = humanPlayer;

  const inShop = findZoneAt(ZONES, Math.floor(player.position.x), Math.floor(player.position.y))?.kind === 'shop';

  // Aggregate inventory: itemType -> total count (preserve inventory order).
  const inventoryMap = new Map<string, number>();
  const seen = new Set<string>();
  for (const cell of player.inventory) {
    if (cell == null) continue;
    if (!seen.has(cell.itemType)) {
      seen.add(cell.itemType);
      inventoryMap.set(cell.itemType, 0);
    }
    inventoryMap.set(cell.itemType, (inventoryMap.get(cell.itemType) ?? 0) + cell.count);
  }
  const inventoryEntries: [string, number][] = [...inventoryMap.entries()];

  const handleSell = async () => {
    if (!sellItemArgs) return;
    setError(null);
    try {
      await sellItem({
        worldId,
        token: getPlayerToken(),
        itemType: sellItemArgs.itemType,
        count: sellItemArgs.count,
      });
      setSellItemArgs(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Нельзя продать');
    }
  };

  const handleBuy = async (itemType: string) => {
    setError(null);
    try {
      await buyItem({ worldId, token: getPlayerToken(), itemType, count: 1 });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Нельзя купить');
    }
  };

  const handleTrade = async () => {
    setError(null);
    try {
      await trade({ worldId, token: getPlayerToken() });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Нельзя торговать');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={onClose}
    >
      <div onClick={(e) => e.stopPropagation()}>
        <ExpandFromCenter open={open} className="w-[400px] max-w-[95vw]">
          <div className="relative bg-brown-800 text-brown-100 border border-brown-900 rounded-lg p-4 font-body">
            {/* Close button */}
            <button
              className="absolute top-2 right-2 text-brown-300 hover:text-brown-100 cursor-pointer"
              onClick={onClose}
            >
              ✕
            </button>

            {/* Heading */}
            <h2 className="font-display text-2xl tracking-wider mb-1">Лавка</h2>
            <div className="text-sm mb-4">Золото: {player.gold}</div>

            {/* Empty state (player not at shop) or shop interface */}
            {!inShop ? (
              <>
                <div className="text-center text-brown-300 py-4">
                  Подойди к палатке-лавке и нажми «Торговать»
                </div>
                <button
                  className={`${BTN_CLASS} bg-amber-600 hover:bg-amber-500 border-amber-800 text-white`}
                  onClick={handleTrade}
                >
                  Торговать
                </button>
                {error && (
                  <div className="mt-2 text-sm text-amber-400">{error}</div>
                )}
              </>
            ) : (
              <>
                {/* Buy section */}
                <h3 className="font-display text-lg mb-2">Купить</h3>
                <div className="space-y-1 mb-4">
                  {SHOP_ASSORTMENT.map((lot) => {
                    const price = buyPrice(lot.itemType) ?? 0;
                    const info = getItemType(lot.itemType);
                    const emoji = info?.emoji ?? lot.itemType;
                    const name = info?.name ?? lot.itemType;
                    const canAfford = player.gold >= price;
                    return (
                      <div
                        key={lot.itemType}
                        className="flex items-center justify-between py-1 border-b border-brown-700 text-sm"
                      >
                        <span className="flex items-center gap-1 flex-1 min-w-0">
                          <span>{emoji}</span>
                          <span className="truncate">{name}</span>
                          <span className="text-brown-300">{price} зол.</span>
                        </span>
                        <button
                          className={`${BTN_CLASS} px-3 py-1 text-sm ${canAfford ? '' : 'opacity-50 cursor-not-allowed'}`}
                          onClick={() => canAfford && handleBuy(lot.itemType)}
                          disabled={!canAfford}
                          title={!canAfford ? 'Не хватает золота' : undefined}
                        >
                          Купить
                        </button>
                      </div>
                    );
                  })}
                </div>
                {/* Sell section */}
                <h3 className="font-display text-lg mb-2">Продать</h3>
                {inventoryEntries.length === 0 ? (
                  <div className="text-center text-brown-300 py-4">Нечего продавать</div>
                ) : (
                  <>
                    {inventoryEntries.map(([itemType, count]) => (
                      <SellItemRow
                        key={itemType}
                        itemType={itemType}
                        count={count}
                        onSell={() => setSellItemArgs({ itemType, count })}
                      />
                    ))}

                    {/* Sell confirmation / error */}
                    {sellItemArgs && (
                      <div className="mt-3 flex gap-1">
                        <button
                          className={`${BTN_CLASS} bg-amber-600 hover:bg-amber-500 border-amber-800 text-white`}
                          onClick={handleSell}
                        >
                          Продать за {sellPrice(sellItemArgs.itemType) ?? 0} × {sellItemArgs.count}
                        </button>
                        <button
                          className={BTN_CLASS}
                          onClick={() => setSellItemArgs(null)}
                        >
                          Отмена
                        </button>
                      </div>
                    )}
                  </>
                )}
                {error && (
                  <div className="mt-2 text-sm text-amber-400">{error}</div>
                )}
              </>
            )}
          </div>
        </ExpandFromCenter>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------
// Single row: emoji + name ×count + price + "Продать"
// ------------------------------------------------------------------
function SellItemRow({
  itemType,
  count,
  onSell,
}: {
  itemType: string;
  count: number;
  onSell: () => void;
}) {
  const info = getItemType(itemType);
  const emoji = info?.emoji ?? itemType;
  const name = info?.name ?? itemType;
  const price = sellPrice(itemType);
  const total = price != null ? price * count : null;

  return (
    <div className="flex items-center justify-between py-1 border-b border-brown-700 text-sm">
      <span className="flex items-center gap-1 flex-1 min-w-0">
        <span>{emoji}</span>
        <span className="truncate">{name}</span>
        <span className="text-brown-300">×{count}</span>
      </span>
      <span className="shrink-0 text-brown-300 mr-2">
        {total != null ? `${total} зол.` : '—'}
      </span>
      <button
        className={`${BTN_CLASS} px-3 py-1 text-sm`}
        onClick={onSell}
        disabled={price == null}
        title={price == null ? 'Непродается' : undefined}
      >
        Продать
      </button>
    </div>
  );
}

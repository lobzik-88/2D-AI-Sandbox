import { EmojiIcon } from './ItemEmoji.tsx';
import { useState, useEffect, useMemo } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import { getItemType, itemTypeName } from '../../convex/aiTown/itemTypes';
import { t as tr } from '../../convex/i18n';
import { useLocale } from '../locale';
import { SHOP_DEFS, shopDef, shopByZone, buyPrice, sellPrice, exchangeItems, stockOf } from '../../convex/aiTown/shop';
import { getPlayerToken } from '../playerToken';
import { ZONES, findZoneAt } from '../../data/zones';
import { ServerGame } from '../hooks/serverGame';
import ExpandFromCenter from './ExpandFromCenter.tsx';

// ------------------------------------------------------------------
// Button style (das-29)
// ------------------------------------------------------------------
const BTN_CLASS =
  'font-display tracking-wide text-base sm:text-lg leading-none py-2 px-4 '
  + 'text-center rounded-none bg-brown-700 border border-brown-900 hover:bg-brown-600 text-white cursor-pointer';

// ------------------------------------------------------------------
// Main component
// ------------------------------------------------------------------
export default function ShopPopup({
  worldId,
  game,
  open,
  onClose,
  shopId = 'shop:0',
  onWalkingToShop,
}: {
  worldId: Id<'worlds'>;
  game: ServerGame;
  open: boolean;
  onClose: () => void;
  shopId?: string;
  onWalkingToShop?: (shopId: string) => void;
}) {
  const lang = useLocale();
  const exchange = useMutation(api.world.humanExchange);
  const trade = useMutation(api.world.humanTrade);

  const [qty, setQty] = useState<Record<string, number>>({});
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

  const def = shopDef(shopId) ?? SHOP_DEFS[0];
  const zone = findZoneAt(ZONES, Math.floor(player.position.x), Math.floor(player.position.y));
  const inShop = zone?.kind === 'shop' && shopByZone(zone.id)?.id === def.id;

  // Shop stock from world state (per shop, das-59 + second shop)
  const shopStock = game.world.shops?.find((sh) => sh.id === def.id)?.stock ?? [];

  // Aggregate inventory: itemType -> total count
  const inventoryMap = new Map<string, number>();
  for (const cell of player.inventory) {
    if (cell == null) continue;
    inventoryMap.set(cell.itemType, (inventoryMap.get(cell.itemType) ?? 0) + cell.count);
  }

  // owned(t) = total count of item type t in player inventory
  const owned = (t: string) => inventoryMap.get(t) ?? 0;

  // Showcase: items with shop stock > 0 or player owns them
  // Order: SHOP_ASSORTMENT first, then remaining inventory types (by order of appearance)
  const showcaseSet = new Set<string>();
  for (const lot of def.sells) {
    if (stockOf(shopStock, lot.itemType) > 0 || owned(lot.itemType) > 0) {
      showcaseSet.add(lot.itemType);
    }
  }
  // Inventory types: only those THIS shop actually buys are shown (no «Не продаётся» cards).
  const sellableHere = (t: string) => (t === 'under_crafting' ? def.buys.capsules : sellPrice(t, def.id) !== undefined);
  for (const [t] of inventoryMap) {
    if (sellableHere(t) && (stockOf(shopStock, t) > 0 || owned(t) > 0)) {
      showcaseSet.add(t);
    }
  }

  const showcase: string[] = [];
  for (const lot of def.sells) {
    if (showcaseSet.has(lot.itemType)) {
      showcase.push(lot.itemType);
    }
  }
  for (const [t] of inventoryMap) {
    if (showcaseSet.has(t) && !def.sells.some((l) => l.itemType === t)) {
      showcase.push(t);
    }
  }

  // Nonzero lines for exchangeItems
  const lines = Object.entries(qty).filter(([, v]) => v !== 0).map(([itemType, q]) => ({ itemType, qty: q as number }));

  // Preview = trial exchange against current state
  const preview = lines.length ? exchangeItems(player.inventory, player.gold, lines, shopStock, def.id) : null;

  // canStep(t, +1/-1) → {ok:true} | {ok:false; error:string}
  const canStep = (t: string, delta: 1 | -1): { ok: true } | { ok: false; error: string } => {
    const info = getItemType(t);
    if (!info) return { ok: false, error: tr(lang, 'ui.shop.noSuchItem') };

    const current = qty[t] ?? 0;
    const next = current + delta;

    if (next === 0) return { ok: true };

    if (next < 0) {
      // Selling: must be sellable to this shop (capsules: only if the shop buys them)
      const sellable = t === 'under_crafting' ? def.buys.capsules : sellPrice(t, def.id) !== undefined;
      if (!sellable) return { ok: false, error: tr(lang, 'ui.shop.notSellable') };
      // Must have enough
      if (next < -owned(t)) return { ok: false, error: tr(lang, 'ui.shop.notEnough') };
    }

    // Simulate the full exchange to check stock/gold/space
    const trialLines: { itemType: string; qty: number }[] = [...lines];
    if (next === 0) {
      // Removing the last line for this item — just remove it
      const idx = trialLines.findIndex((l) => l.itemType === t);
      if (idx >= 0) trialLines.splice(idx, 1);
    } else {
      const idx = trialLines.findIndex((l) => l.itemType === t);
      if (idx >= 0) trialLines[idx] = { itemType: t, qty: next };
      else trialLines.push({ itemType: t, qty: next });
    }

    const trialPreview = exchangeItems(player.inventory, player.gold, trialLines, shopStock, def.id);
    if (!trialPreview.ok) return { ok: false, error: trialPreview.error };

    return { ok: true };
  };

  const setItemQty = (t: string, value: number) => {
    if (value === 0) {
      const copy = { ...qty };
      delete copy[t];
      setQty(copy);
    } else {
      setQty((prev: Record<string, number>) => ({ ...prev, [t]: value }));
    }
  };

  // ------------------------------------------------------------------
  // Single item card
  // ------------------------------------------------------------------
  const renderItemCard = (itemType: string) => {
    const info = getItemType(itemType);
    const emoji = info?.emoji ?? itemType;
    const name = itemTypeName(itemType, lang);

    const isCapsule = itemType === 'under_crafting';
    const buy = isCapsule ? undefined : buyPrice(itemType, def.id);
    const sell = isCapsule ? undefined : sellPrice(itemType, def.id);
    const buyStr = buy != null ? `${buy}🪙` : '—';
    const sellStr = isCapsule ? (def.buys.capsules ? '½🪙' : '—') : sell != null ? `${sell}🪙` : '—';

    const current = qty[itemType] ?? 0;
    const stepAdd = canStep(itemType, 1);
    const stepSub = canStep(itemType, -1);

    const remaining = stockOf(shopStock, itemType) - (current > 0 ? current : 0);
    const totalOwned = owned(itemType) + current;

    return (
      <div className="aspect-square rounded border border-brown-700 bg-brown-700 p-1 flex flex-col items-center justify-between">
        {/* Название */}
        <div className="text-[11px] leading-tight text-center font-semibold w-full line-clamp-2 overflow-hidden">{name}</div>
        {/* Эмодзи + два ценника через слэш */}
        <div className="flex items-center justify-center gap-1">
          <EmojiIcon emoji={emoji} className="inline-block h-7 w-7 object-contain" />
          <span className="text-[10px] text-brown-300">{buyStr}/{sellStr}</span>
        </div>
        {/* Степпер: − [N] + */}
        <div className="flex items-center gap-0.5">
          <button
            className="w-5 h-5 sm:w-6 sm:h-6 text-sm leading-none border border-brown-900 bg-brown-800 text-white rounded-none disabled:opacity-40 disabled:cursor-not-allowed"
            disabled={!stepSub.ok}
            title={stepSub.ok ? undefined : stepSub.error}
            onClick={() => stepSub.ok && setItemQty(itemType, current - 1)}
          >
            −
          </button>
          <input
            className="w-6 text-center text-sm bg-brown-900 border border-brown-700"
            value={current}
            readOnly
          />
          <button
            className="w-5 h-5 sm:w-6 sm:h-6 text-sm leading-none border border-brown-900 bg-brown-800 text-white rounded-none disabled:opacity-40 disabled:cursor-not-allowed"
            disabled={!stepAdd.ok}
            title={stepAdd.ok ? undefined : stepAdd.error}
            onClick={() => stepAdd.ok && setItemQty(itemType, current + 1)}
          >
            +
          </button>
        </div>
        {/* Низ: X = остаток в лавке, Y = у тебя */}
        <div className="flex justify-between w-full text-xs px-0.5">
          <span className="text-brown-300">{remaining}</span>
          <span className={current !== 0 ? 'text-amber-300' : 'text-brown-100'}>{totalOwned}</span>
        </div>
      </div>
    );
  };

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={onClose}
    >
      <div onClick={(e) => e.stopPropagation()}>
        <ExpandFromCenter open={open} className="w-[560px] max-w-[95vw]">
          <div className="relative bg-brown-800 text-brown-100 border border-brown-900 rounded-lg p-4 font-body">
            {/* Header bar */}
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-2xl tracking-wider">{def.name}</h2>
              <div className="flex items-center gap-2">
                <span className="text-sm">{tr(lang, 'ui.shop.yourGold', { gold: player.gold })}</span>
                <button
                  className="text-brown-300 hover:text-brown-100 cursor-pointer"
                  onClick={onClose}
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Empty state (player not at shop) or shop interface */}
            {!inShop ? (
              <>
                <div className="text-center text-brown-300 py-4">
                  {tr(lang, 'ui.shop.approachHint')}
                </div>
                <button
                  className={`${BTN_CLASS} bg-amber-600 hover:bg-amber-500 border-amber-800 text-white`}
                  onClick={async () => {
                    setError(null);
                    try {
                      await trade({ worldId, token: getPlayerToken(), shopId: def.id });
                      onWalkingToShop?.(def.id);
                    } catch (err: unknown) {
                      setError(err instanceof Error ? err.message : tr(lang, 'ui.shop.cannotTrade'));
                    }
                  }}
                >
                  {tr(lang, 'ui.shop.trade')}
                </button>
                {error && (
                  <div className="mt-2 text-sm text-amber-400">{error}</div>
                )}
              </>
            ) : (
              <>
                {/* Showcase grid */}
                <div className="grid grid-cols-5 gap-1 mb-3">
                  {showcase.map((t) => renderItemCard(t))}
                </div>
                {/* Bottom action row */}
                <div className="flex items-center gap-2">
                  <button
                    className={`${BTN_CLASS} ${!preview || !preview.ok ? 'bg-brown-700 border-brown-900 opacity-40 cursor-not-allowed' : ''}`}
                    disabled={!preview || !preview.ok}
                    title={
                      lines.length === 0
                        ? tr(lang, 'ui.shop.nothingSelected')
                        : (preview && !preview.ok && preview.error) || undefined
                    }
                    onClick={() => {
                      if (!preview || !preview.ok) return;
                      setError(null);
                      (async () => {
                        try {
                          await exchange({ worldId, token: getPlayerToken(), lines });
                          setQty({});
                          setError(null);
                        } catch (err: unknown) {
                          setError(err instanceof Error ? err.message : tr(lang, 'ui.shop.tradeFailed'));
                        }
                      })();
                    }}
                  >
                    {tr(lang, 'ui.shop.trade')}
                  </button>
                  {preview && preview.ok && (
                    <span className="text-sm">
                      {preview.net > 0 ? `−${preview.net} 🪙` : preview.net < 0 ? `+${-preview.net} 🪙` : '0 🪙'}
                    </span>
                  )}
                </div>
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

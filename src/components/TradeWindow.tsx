import { useState, useCallback, useEffect } from 'react';
import type { Id } from '../../convex/_generated/dataModel';
import type { ServerGame } from '../hooks/serverGame';
import { api } from '../../convex/_generated/api';
import { useMutation } from 'convex/react';
import { getPlayerToken } from '../playerToken';
import { getItemType } from '../../convex/aiTown/itemTypes';
import type { InventoryCell } from '../../convex/aiTown/inventory';
import type { GameId } from '../../convex/aiTown/ids';

interface TradeWindowProps {
  worldId: Id<'worlds'>;
  game: ServerGame;
}

type Offer = { items: Array<{ itemType: string; count: number }>; gold: number };

export default function TradeWindow({ worldId, game }: TradeWindowProps) {
  const { world, playerDescriptions } = game;

  // Find the human player and an active trade involving them (plain values, no hooks yet).
  const token = getPlayerToken();
  const me = [...world.players.values()].find(
    p => p.human === token && p.human !== undefined,
  );
  const trades = world.trades ?? [];
  const trade = me ? trades.find(t => t.aId === me.id || t.bId === me.id) : undefined;
  const tradeId = trade?.id;
  const mine: 'a' | 'b' = trade && me && trade.aId === me.id ? 'a' : 'b';
  const myInitial: Offer = trade
    ? (mine === 'a' ? trade.aOffer : trade.bOffer)
    : { items: [], gold: 0 };

  // All hooks must run unconditionally, before any early return (React rules of hooks).
  const [myItems, setMyItems] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const it of myInitial.items) {
      map[it.itemType] = it.count;
    }
    return map;
  });
  const [myGold, setMyGold] = useState(myInitial.gold);
  const [setErr, setSetErr] = useState<string | null>(null);
  const [cancelErr, setCancelErr] = useState<string | null>(null);
  const [confirmErr, setConfirmErr] = useState<string | null>(null);

  const setTradeOffer = useMutation(api.world.humanSetTradeOffer);
  const confirmTrade = useMutation(api.world.humanConfirmTrade);
  const cancelTrade = useMutation(api.world.humanCancelTrade);

  // Reset local offer state when another trade starts.
  useEffect(() => {
    setMyItems(() => {
      const map: Record<string, number> = {};
      for (const it of myInitial.items) {
        map[it.itemType] = it.count;
      }
      return map;
    });
    setMyGold(myInitial.gold);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tradeId]);

  const myOffer: Offer = {
    items: Object.entries(myItems)
      .filter(([, c]) => c > 0)
      .map<[string, number]>(([itemType, count]) => [itemType, count])
      .map(([itemType, count]) => ({ itemType, count })),
    gold: myGold,
  };

  const canSetOffer = myOffer.items.length > 0 || myOffer.gold > 0;

  const handleSetOffer = useCallback(async () => {
    if (!tradeId || !canSetOffer) return;
    try {
      await setTradeOffer({
        worldId,
        tradeId,
        items: myOffer.items,
        gold: myOffer.gold,
        token: getPlayerToken(),
      });
      setSetErr(null);
    } catch (e: unknown) {
      setSetErr(e instanceof Error ? e.message : String(e));
    }
  }, [canSetOffer, myOffer, setTradeOffer, worldId, tradeId]);

  const handleConfirm = useCallback(async () => {
    if (!tradeId) return;
    try {
      await confirmTrade({
        worldId,
        tradeId,
        token: getPlayerToken(),
      });
      setConfirmErr(null);
    } catch (e: unknown) {
      setConfirmErr(e instanceof Error ? e.message : String(e));
    }
  }, [confirmTrade, worldId, tradeId]);

  const handleCancel = useCallback(async () => {
    if (!tradeId) return;
    try {
      await cancelTrade({
        worldId,
        tradeId,
        token: getPlayerToken(),
      });
      setCancelErr(null);
    } catch (e: unknown) {
      setCancelErr(e instanceof Error ? e.message : String(e));
    }
  }, [cancelTrade, worldId, tradeId]);

  const inventory = me?.inventory;
  const goldHave = me?.gold;

  const adjustItem = useCallback((itemType: string, delta: number) => {
    setMyItems(prev => {
      const have = [...(inventory ?? [])].reduce((sum, cell) => {
        if (cell != null && cell.itemType === itemType) {
          return sum + cell.count;
        }
        return sum;
      }, 0);
      const cur = prev[itemType] ?? 0;
      const next = Math.max(0, Math.min(have, cur + delta));
      const nextItems = { ...prev };
      if (next === 0) {
        delete nextItems[itemType];
      } else {
        nextItems[itemType] = next;
      }
      return nextItems;
    });
  }, [inventory]);

  const adjustGold = useCallback((delta: number) => {
    const have = goldHave ?? 0;
    setMyGold(prev => Math.max(0, Math.min(have, prev + delta)));
  }, [goldHave]);

  // Now safe to bail out — every hook above has already run.
  if (!me || !trade) return null;

  const partnerId = trade.aId === me.id ? trade.bId : trade.aId;
  const partnerName = playerDescriptions.get(partnerId as GameId<'players'>)?.name ?? 'Сосед';
  const partnerOffer: Offer = mine === 'a' ? trade.bOffer : trade.aOffer;

  // Gather unique item types from inventory
  const itemTypesInInv = new Set<string>();
  for (const cell of me.inventory) {
    if (cell != null) itemTypesInInv.add(cell.itemType);
  }

  // Status message
  let status: string;
  if (!canSetOffer && (partnerOffer.items.length > 0 || partnerOffer.gold > 0)) {
    status = 'Тебе предлагают подарок: подтверди, чтобы принять';
  } else if (mine === 'a' ? trade.bConfirmed : trade.aConfirmed) {
    status = `${partnerName} подтвердил`;
  } else if (mine === 'a' ? trade.aConfirmed : trade.bConfirmed) {
    status = 'Ты подтвердил, ждём ' + partnerName.toLowerCase();
  } else {
    status = 'Обсудите условия и подтвердите';
  }

  const myConfirmed = mine === 'a' ? trade.aConfirmed : trade.bConfirmed;

  return (
    <div className="bg-gray-900/90 border border-gray-700 rounded-lg p-4 space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold text-yellow-400">Обмен</h3>
        <span className="text-gray-400 text-sm">с {partnerName}</span>
      </div>

      {/* Columns */}
      <div className="flex gap-4">
        {/* My column (editable) */}
        <div className="flex-1 space-y-1">
          <div className="text-sm font-semibold text-green-400 mb-1">Ваш оффер</div>
          {/* Items */}
          {[...itemTypesInInv].map(itemType => {
            const info = getItemType(itemType);
            const have = [...me.inventory].reduce((sum, cell) => {
              if (cell != null && cell.itemType === itemType) {
                return sum + cell.count;
              }
              return sum;
            }, 0);
            const cur = myItems[itemType] ?? 0;
            return (
              <div key={itemType} className="flex items-center justify-between text-sm">
                <span>
                  {info?.emoji ?? ''} {info?.name ?? itemType}
                </span>
                <span className="flex items-center gap-1">
                  <button
                    className="px-1.5 py-0.5 bg-gray-700 hover:bg-gray-600 rounded text-xs"
                    onClick={() => adjustItem(itemType, -1)}
                    disabled={cur <= 0}
                  >−</button>
                  <span className="w-6 text-center">{cur}</span>
                  <button
                    className="px-1.5 py-0.5 bg-gray-700 hover:bg-gray-600 rounded text-xs"
                    onClick={() => adjustItem(itemType, 1)}
                    disabled={cur >= have}
                  >+</button>
                  <span className="text-gray-500 ml-1">[{have}]</span>
                </span>
              </div>
            );
          })}
          {/* Gold */}
          <div className="flex items-center justify-between text-sm mt-2">
            <span>🪙 Золото</span>
            <span className="flex items-center gap-1">
              <button
                className="px-1.5 py-0.5 bg-gray-700 hover:bg-gray-600 rounded text-xs"
                onClick={() => adjustGold(-1)}
                disabled={myGold <= 0}
              >−</button>
              <span className="w-8 text-center">{myGold}</span>
              <button
                className="px-1.5 py-0.5 bg-gray-700 hover:bg-gray-600 rounded text-xs"
                onClick={() => adjustGold(1)}
                disabled={myGold >= (me.gold ?? 0)}
              >+</button>
              <span className="text-gray-500 ml-1">[{me.gold ?? 0}]</span>
            </span>
          </div>
          <button
            className={`w-full mt-2 py-1.5 rounded text-sm font-semibold ${
              canSetOffer
                ? 'bg-green-600 hover:bg-green-700 text-white'
                : 'bg-gray-700 text-gray-400 cursor-not-allowed'
            }`}
            disabled={!canSetOffer}
            onClick={handleSetOffer}
          >
            Предложить
          </button>
          {setErr && <div className="text-amber-400 text-xs">{setErr}</div>}
        </div>

        {/* Partner column (read-only) */}
        <div className="flex-1 space-y-1">
          <div className="text-sm font-semibold text-blue-400 mb-1">
            {partnerName}
          </div>
          {partnerOffer.items.map((it, idx) => {
            const info = getItemType(it.itemType);
            return (
              <div key={idx} className="flex items-center justify-between text-sm">
                <span>
                  {info?.emoji ?? ''} {info?.name ?? it.itemType}
                </span>
                <span className="text-gray-300">×{it.count}</span>
              </div>
            );
          })}
          {partnerOffer.gold > 0 && (
            <div className="flex items-center justify-between text-sm mt-2">
              <span>🪙 Золото</span>
              <span className="text-gray-300">{partnerOffer.gold}</span>
            </div>
          )}
          {partnerOffer.items.length === 0 && partnerOffer.gold === 0 && (
            <div className="text-sm text-gray-500">(пусто)</div>
          )}
        </div>
      </div>

      {/* Status */}
      <div className="text-sm text-gray-300">{status}</div>

      {/* Action buttons */}
      <div className="flex gap-2">
        <button
          className={`flex-1 py-2 rounded text-sm font-semibold ${
            myConfirmed
              ? 'bg-green-600 text-white cursor-default'
              : 'bg-yellow-500 hover:bg-yellow-600 text-black'
          }`}
          disabled={myConfirmed}
          onClick={handleConfirm}
        >
          {myConfirmed ? '✓ Подтверждено' : 'Подтвердить'}
        </button>
        <button
          className="flex-1 py-2 rounded text-sm font-semibold bg-red-600 hover:bg-red-700 text-white"
          onClick={handleCancel}
        >
          Отмена
        </button>
      </div>
      {confirmErr && <div className="text-amber-400 text-xs">{confirmErr}</div>}
      {cancelErr && <div className="text-amber-400 text-xs">{cancelErr}</div>}
    </div>
  );
}

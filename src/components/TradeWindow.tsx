import { EmojiIcon } from './ItemEmoji.tsx';
import { useState, useCallback, useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Id } from '../../convex/_generated/dataModel';
import type { ServerGame } from '../hooks/serverGame';
import { api } from '../../convex/_generated/api';
import { useMutation } from 'convex/react';
import { getPlayerToken } from '../playerToken';
import { getItemType, itemTypeName } from '../../convex/aiTown/itemTypes';
import { t } from '../../convex/i18n';
import { useLocale } from '../locale';
import type { GameId } from '../../convex/aiTown/ids';

interface TradeWindowProps {
  worldId: Id<'worlds'>;
  game: ServerGame;
}

type Offer = { items: Array<{ itemType: string; count: number }>; gold: number };

/**
 * Автоповтор для кнопок «−/+»: шаг сразу при нажатии, затем, если держать,
 * повтор каждые 50 мс (после паузы 350 мс). Клик с клавиатуры (Enter/Space, detail === 0)
 * обрабатывается отдельно через onClick, поэтому двойного шага нет.
 */
function useHoldRepeat() {
  const delayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = useCallback(() => {
    if (delayRef.current) {
      clearTimeout(delayRef.current);
      delayRef.current = null;
    }
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);
  useEffect(() => stop, [stop]);
  const start = useCallback(
    (run: () => void) => (e: ReactPointerEvent) => {
      if (e.button !== 0) return; // только левая кнопка / касание
      e.preventDefault();
      stop();
      run();
      delayRef.current = setTimeout(() => {
        intervalRef.current = setInterval(run, 50);
      }, 350);
    },
    [stop],
  );
  return { start, stop };
}

type Invite = {
  id: string;
  fromId: string;
  toId: string;
  kind: string;
  created: number;
  acceptedAt?: number;
};

export default function TradeWindow({ worldId, game }: TradeWindowProps) {
  const lang = useLocale();
  const { world, playerDescriptions } = game;

  // Plain values first — no hooks yet.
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

  const invites: Invite[] = ((world as any).tradeInvites ?? []) as Invite[];
  const myIncoming = me ? invites.find(i => i.toId === me.id) : undefined;
  const myOutgoing = me ? invites.find(i => i.fromId === me.id) : undefined;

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
  const [invErr, setInvErr] = useState<string | null>(null);

  const setTradeOffer = useMutation(api.world.humanSetTradeOffer);
  const confirmTrade = useMutation(api.world.humanConfirmTrade);
  const cancelTrade = useMutation(api.world.humanCancelTrade);
  const acceptInvite = useMutation(api.world.humanAcceptTradeInvite);
  const declineInvite = useMutation(api.world.humanDeclineTradeInvite);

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

  const handleGift = useCallback(async () => {
    if (!tradeId || !canSetOffer) return;
    try {
      await setTradeOffer({
        worldId,
        tradeId,
        items: myOffer.items,
        gold: myOffer.gold,
        token: getPlayerToken(),
      });
      await confirmTrade({
        worldId,
        tradeId,
        token: getPlayerToken(),
      });
      setSetErr(null);
    } catch (e: unknown) {
      setSetErr(e instanceof Error ? e.message : String(e));
    }
  }, [canSetOffer, confirmTrade, myOffer, setTradeOffer, worldId, tradeId]);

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

  const activeInviteId = myIncoming?.id ?? myOutgoing?.id;
  const handleAcceptInvite = useCallback(async () => {
    if (!activeInviteId) return;
    try {
      await acceptInvite({ worldId, inviteId: activeInviteId, token: getPlayerToken() });
      setInvErr(null);
    } catch (e: unknown) {
      setInvErr(e instanceof Error ? e.message : String(e));
    }
  }, [acceptInvite, activeInviteId, worldId]);

  const handleDeclineInvite = useCallback(async () => {
    if (!activeInviteId) return;
    try {
      await declineInvite({ worldId, inviteId: activeInviteId, token: getPlayerToken() });
      setInvErr(null);
    } catch (e: unknown) {
      setInvErr(e instanceof Error ? e.message : String(e));
    }
  }, [declineInvite, activeInviteId, worldId]);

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

  const hold = useHoldRepeat();

  // Now safe to bail out — every hook above has already run.
  if (!me) return null;

  const nameOf = (id: string) =>
    playerDescriptions.get(id as GameId<'players'>)?.name ?? t(lang, 'ui.trade.neighbor');

  // 1) Incoming invite (someone invites me).
  if (!trade && myIncoming) {
    const fromName = nameOf(myIncoming.fromId);
    return (
      <div className="bg-gray-900/90 border border-gray-700 rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-yellow-400">{t(lang, 'ui.trade.inviteTitle')}</h3>
          <span className="text-gray-400 text-sm">{fromName}</span>
        </div>
        <div className="text-sm text-gray-200">
          {myIncoming.kind === 'gift'
            ? t(lang, 'ui.trade.inviteGift', { name: fromName })
            : t(lang, 'ui.trade.inviteTrade', { name: fromName })}
        </div>
        {myIncoming.acceptedAt != null ? (
          <div className="text-sm text-gray-300">{t(lang, 'ui.trade.walkingOver')}</div>
        ) : (
          <div className="flex gap-2">
            <button
              className="flex-1 py-2 rounded text-sm font-semibold bg-green-600 hover:bg-green-700 text-white"
              onClick={handleAcceptInvite}
            >
              {t(lang, 'ui.player.accept')}
            </button>
            <button
              className="flex-1 py-2 rounded text-sm font-semibold bg-red-600 hover:bg-red-700 text-white"
              onClick={handleDeclineInvite}
            >
              {t(lang, 'ui.player.decline')}
            </button>
          </div>
        )}
        {invErr && <div className="text-amber-400 text-xs">{invErr}</div>}
      </div>
    );
  }

  // 2) Outgoing invite (I invited someone, waiting for the answer).
  if (!trade && myOutgoing) {
    const toName = nameOf(myOutgoing.toId);
    return (
      <div className="bg-gray-900/90 border border-gray-700 rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-yellow-400">
            {myOutgoing.kind === 'gift' ? t(lang, 'ui.trade.giftTitle') : t(lang, 'ui.player.trade')}
          </h3>
          <span className="text-gray-400 text-sm">{toName}</span>
        </div>
        <div className="text-sm text-gray-200">
          {myOutgoing.acceptedAt != null
            ? t(lang, 'ui.trade.walkingTo', { name: toName })
            : t(lang, 'ui.trade.awaitingAnswer', { name: toName })}
        </div>
        <div className="flex gap-2">
          <button
            className="flex-1 py-2 rounded text-sm font-semibold bg-red-600 hover:bg-red-700 text-white"
            onClick={handleDeclineInvite}
          >
            {t(lang, 'ui.trade.cancel')}
          </button>
        </div>
        {invErr && <div className="text-amber-400 text-xs">{invErr}</div>}
      </div>
    );
  }

  if (!trade) return null;

  const partnerId = trade.aId === me.id ? trade.bId : trade.aId;
  const partnerName = nameOf(partnerId);
  const partnerOffer: Offer = mine === 'a' ? trade.bOffer : trade.aOffer;
  const mySentOffer: Offer = mine === 'a' ? trade.aOffer : trade.bOffer;
  const mySentNonEmpty = mySentOffer.items.length > 0 || mySentOffer.gold > 0;
  const partnerHasOffer = partnerOffer.items.length > 0 || partnerOffer.gold > 0;

  // Gather unique item types from inventory
  const itemTypesInInv = new Set<string>();
  for (const cell of me.inventory) {
    if (cell != null) itemTypesInInv.add(cell.itemType);
  }

  // Status message
  let status: string;
  if (!canSetOffer && partnerHasOffer) {
    status = t(lang, 'ui.trade.statusGiftIncoming', { name: partnerName });
  } else if (mine === 'a' ? trade.bConfirmed : trade.aConfirmed) {
    status = t(lang, 'ui.trade.statusPartnerConfirmed', { name: partnerName });
  } else if (mine === 'a' ? trade.aConfirmed : trade.bConfirmed) {
    status = t(lang, 'ui.trade.statusYouConfirmed', { name: partnerName.toLowerCase() });
  } else {
    status = t(lang, 'ui.trade.statusDiscuss');
  }

  const myConfirmed = mine === 'a' ? trade.aConfirmed : trade.bConfirmed;
  const showConfirm = !myConfirmed && (mySentNonEmpty || partnerHasOffer);
  const confirmLabel = partnerHasOffer && !mySentNonEmpty ? t(lang, 'ui.player.accept') : t(lang, 'ui.trade.confirm');

  return (
    <div className="bg-gray-900/90 border border-gray-700 rounded-lg p-4 space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold text-yellow-400">{t(lang, 'ui.player.trade')}</h3>
        <span className="text-gray-400 text-sm">{t(lang, 'ui.trade.with', { name: partnerName })}</span>
      </div>

      {/* Columns */}
      <div className="flex gap-4">
        {/* My column (editable) */}
        <div className="flex-1 space-y-1">
          <div className="text-sm font-semibold text-green-400 mb-1">{t(lang, 'ui.trade.yourOffer')}</div>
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
                  <EmojiIcon emoji={info?.emoji} /> {itemTypeName(itemType, lang)}
                </span>
                <span className="flex items-center gap-1">
                  <button
                    className="px-1.5 py-0.5 bg-gray-700 hover:bg-gray-600 rounded text-xs touch-none select-none"
                    onPointerDown={hold.start(() => adjustItem(itemType, -1))}
                    onPointerUp={hold.stop}
                    onPointerLeave={hold.stop}
                    onPointerCancel={hold.stop}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={(e) => { if (e.detail === 0) adjustItem(itemType, -1); }}
                    disabled={cur <= 0}
                  >−</button>
                  <span className="w-6 text-center">{cur}</span>
                  <button
                    className="px-1.5 py-0.5 bg-gray-700 hover:bg-gray-600 rounded text-xs touch-none select-none"
                    onPointerDown={hold.start(() => adjustItem(itemType, 1))}
                    onPointerUp={hold.stop}
                    onPointerLeave={hold.stop}
                    onPointerCancel={hold.stop}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={(e) => { if (e.detail === 0) adjustItem(itemType, 1); }}
                    disabled={cur >= have}
                  >+</button>
                  <span className="text-gray-500 ml-1">[{have}]</span>
                </span>
              </div>
            );
          })}
          {/* Gold */}
          <div className="flex items-center justify-between text-sm mt-2">
            <span>{t(lang, 'ui.trade.gold')}</span>
            <span className="flex items-center gap-1">
              <button
                className="px-1.5 py-0.5 bg-gray-700 hover:bg-gray-600 rounded text-xs touch-none select-none"
                onPointerDown={hold.start(() => adjustGold(-1))}
                onPointerUp={hold.stop}
                onPointerLeave={hold.stop}
                onPointerCancel={hold.stop}
                onContextMenu={(e) => e.preventDefault()}
                onClick={(e) => { if (e.detail === 0) adjustGold(-1); }}
                disabled={myGold <= 0}
              >−</button>
              <span className="w-8 text-center">{myGold}</span>
              <button
                className="px-1.5 py-0.5 bg-gray-700 hover:bg-gray-600 rounded text-xs touch-none select-none"
                onPointerDown={hold.start(() => adjustGold(1))}
                onPointerUp={hold.stop}
                onPointerLeave={hold.stop}
                onPointerCancel={hold.stop}
                onContextMenu={(e) => e.preventDefault()}
                onClick={(e) => { if (e.detail === 0) adjustGold(1); }}
                disabled={myGold >= (me.gold ?? 0)}
              >+</button>
              <span className="text-gray-500 ml-1">[{me.gold ?? 0}]</span>
            </span>
          </div>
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
                  <EmojiIcon emoji={info?.emoji} /> {itemTypeName(it.itemType, lang)}
                </span>
                <span className="text-gray-300">×{it.count}</span>
              </div>
            );
          })}
          {partnerOffer.gold > 0 && (
            <div className="flex items-center justify-between text-sm mt-2">
              <span>{t(lang, 'ui.trade.gold')}</span>
              <span className="text-gray-300">{partnerOffer.gold}</span>
            </div>
          )}
          {partnerOffer.items.length === 0 && partnerOffer.gold === 0 && (
            <div className="text-sm text-gray-500">{t(lang, 'ui.trade.empty')}</div>
          )}
        </div>
      </div>

      {/* Status */}
      <div className="text-sm text-gray-300">{status}</div>

      {/* Contextual confirmation (only when there is something to accept/confirm) */}
      {showConfirm && (
        <button
          className="w-full py-2 rounded text-sm font-semibold bg-yellow-500 hover:bg-yellow-600 text-black"
          onClick={handleConfirm}
        >
          {confirmLabel}
        </button>
      )}
      {myConfirmed && (
        <div className="w-full py-2 rounded text-sm font-semibold bg-green-600 text-white text-center">
          {t(lang, 'ui.trade.youConfirmed')}
        </div>
      )}

      {/* Action buttons: Предложить / Подарить / Отменить */}
      <div className="flex gap-2">
        <button
          className={`flex-1 py-2 rounded text-sm font-semibold ${
            canSetOffer
              ? 'bg-green-600 hover:bg-green-700 text-white'
              : 'bg-gray-700 text-gray-400 cursor-not-allowed'
          }`}
          disabled={!canSetOffer}
          onClick={handleSetOffer}
        >
          {t(lang, 'ui.trade.propose')}
        </button>
        <button
          className={`flex-1 py-2 rounded text-sm font-semibold ${
            canSetOffer
              ? 'bg-blue-600 hover:bg-blue-700 text-white'
              : 'bg-gray-700 text-gray-400 cursor-not-allowed'
          }`}
          disabled={!canSetOffer}
          onClick={handleGift}
        >
          {t(lang, 'ui.player.gift')}
        </button>
        <button
          className="flex-1 py-2 rounded text-sm font-semibold bg-red-600 hover:bg-red-700 text-white"
          onClick={handleCancel}
        >
          {t(lang, 'ui.trade.cancel')}
        </button>
      </div>
      {setErr && <div className="text-amber-400 text-xs">{setErr}</div>}
      {confirmErr && <div className="text-amber-400 text-xs">{confirmErr}</div>}
      {cancelErr && <div className="text-amber-400 text-xs">{cancelErr}</div>}
    </div>
  );
}

import { EmojiIcon } from './ItemEmoji.tsx';
import { useQuery, useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import closeImg from '../../assets/close.svg';
import { getPlayerToken } from '../playerToken';
import { SelectElement } from './Player';
import { Messages } from './Messages';
import { toastOnError } from '../toasts';
import { useSendInput } from '../hooks/sendInput';
import { Player } from '../../convex/aiTown/player';
import { GameId } from '../../convex/aiTown/ids';
import { ITEM_TYPES, itemTypeName } from '../../convex/aiTown/itemTypes';
import { localizedCastDescription, localizedCastName } from '../../data/characters';
import { ServerGame } from '../hooks/serverGame';
import { useEffect, useState } from 'react';
import { serverNow } from '../serverClock.ts';
import { t } from '../../convex/i18n';
import { useLocale } from '../locale';

function recentTime(at: number, lang: 'ru' | 'en'): string {
  const d = new Date(at);
  return d.toLocaleTimeString(lang === 'ru' ? 'ru-RU' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function PlayerDetails({
  worldId,
  engineId,
  game,
  playerId,
  setSelectedElement,
  scrollViewRef,
}: {
  worldId: Id<'worlds'>;
  engineId: Id<'engines'>;
  game: ServerGame;
  playerId?: GameId<'players'>;
  setSelectedElement: SelectElement;
  scrollViewRef: React.RefObject<HTMLDivElement>;
}) {
  const lang = useLocale();
  const humanTokenIdentifier = useQuery(api.world.userStatus, { worldId, token: getPlayerToken() });
  // All hooks must run unconditionally, before any early return (React rules of hooks).
  const [tradeErr, setTradeErr] = useState<string | null>(null);
  const [dismissedConversationId, setDismissedConversationId] = useState<string | null>(null);
  const openTradeMutation = useMutation(api.world.humanOpenTrade);

  const players = [...game.world.players.values()];
  const humanPlayer = players.find((p) => p.human === humanTokenIdentifier);
  const humanConversation = humanPlayer ? game.world.playerConversation(humanPlayer) : undefined;
  // Always select the other player if we're in a conversation with them,
  // but let the user close the dialog (X) while waiting/participating:
  // otherwise the forced selection makes the close button do nothing (29.12.2026).
  useEffect(() => {
    setDismissedConversationId((cur) => (humanConversation && cur === humanConversation.id ? cur : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [humanConversation?.id]);
  if (humanPlayer && humanConversation && humanConversation.id !== dismissedConversationId) {
    const otherPlayerIds = [...humanConversation.participants.keys()].filter(
      (p) => p !== humanPlayer.id,
    );
    playerId = otherPlayerIds[0];
  }

  const player = playerId && game.world.players.get(playerId);
  const playerConversation = player && game.world.playerConversation(player);

  const previousConversation = useQuery(
    api.world.previousConversation,
    playerId ? { worldId, playerId } : 'skip',
  );
  const recentLog = useQuery(
    api.world.playerRecent,
    playerId ? { worldId, playerId, limit: 5 } : 'skip',
  );

  const playerDescription = playerId && game.playerDescriptions.get(playerId);

  const startConversation = useSendInput(engineId, 'startConversation');
  const acceptInvite = useSendInput(engineId, 'acceptInvite');
  const rejectInvite = useSendInput(engineId, 'rejectInvite');
  const leaveConversation = useSendInput(engineId, 'leaveConversation');

  if (!playerId) {
    return (
      <div className="h-full text-xl flex text-center items-center p-4">
        {t(lang, 'ui.player.hint')}
      </div>
    );
  }
  if (!player) {
    return null;
  }
  const isMe = humanPlayer && player.id === humanPlayer.id;
  if (isMe) {
    return null;
  }
  const canInvite = !isMe && humanPlayer && !humanConversation;
  const sameConversation =
    !isMe &&
    humanPlayer &&
    humanConversation &&
    playerConversation &&
    humanConversation.id === playerConversation.id;

  const humanStatus =
    humanPlayer && humanConversation && humanConversation.participants.get(humanPlayer.id)?.status;
  const playerStatus = playerConversation && playerConversation.participants.get(playerId)?.status;

  const haveInvite = sameConversation && humanStatus?.kind === 'invited';
  const waitingForAccept =
    sameConversation && playerConversation.participants.get(playerId)?.status.kind === 'invited';
  const waitingForNearby =
    sameConversation && playerStatus?.kind === 'walkingOver' && humanStatus?.kind === 'walkingOver';

  const inConversationWithMe =
    sameConversation &&
    playerStatus?.kind === 'participating' &&
    humanStatus?.kind === 'participating';

  const onStartConversation = async () => {
    if (!humanPlayer || !playerId) {
      return;
    }
    console.log(`Starting conversation`);
    await toastOnError(startConversation({ playerId: humanPlayer.id, invitee: playerId }));
  };
  const onAcceptInvite = async () => {
    if (!humanPlayer || !humanConversation || !playerId) {
      return;
    }
    await toastOnError(
      acceptInvite({
        playerId: humanPlayer.id,
        conversationId: humanConversation.id,
      }),
    );
  };
  const onRejectInvite = async () => {
    if (!humanPlayer || !humanConversation) {
      return;
    }
    await toastOnError(
      rejectInvite({
        playerId: humanPlayer.id,
        conversationId: humanConversation.id,
      }),
    );
  };
  const onLeaveConversation = async () => {
    if (!humanPlayer || !humanConversation) {
      return;
    }
    await toastOnError(
      leaveConversation({
        playerId: humanPlayer.id,
        conversationId: humanConversation.id,
      }),
    );
  };
  // const pendingSuffix = (inputName: string) =>
  //   [...inflightInputs.values()].find((i) => i.name === inputName) ? ' opacity-50' : '';

  const onStartTrade = async (kind: 'trade' | 'gift' = 'trade') => {
    if (!humanPlayer || !playerId) return;
    try {
      await openTradeMutation({
        worldId,
        targetId: playerId,
        kind,
        token: getPlayerToken(),
      });
      setTradeErr(null);
    } catch (e: unknown) {
      setTradeErr(e instanceof Error ? e.message : String(e));
    }
  };

  const pendingSuffix = (s: string) => '';
  return (
    <>
      <div className="flex gap-4">
        <div className="box w-3/4 sm:w-full mr-auto">
          <h2 className="bg-brown-700 p-2 font-display text-2xl sm:text-4xl tracking-wider shadow-solid text-center">
            {localizedCastName(playerDescription?.name, lang)}
          </h2>
        </div>
        <a
          className="button text-white shadow-solid text-2xl cursor-pointer pointer-events-auto"
          onClick={() => {
            // Закрытие окна: отклоняем входящий инвайт или отменяем/покидаем
            // незавершённый разговор; иначе PlayerDetails снова откроет собеседника.
            if (humanConversation) setDismissedConversationId(humanConversation.id);
            if (haveInvite) {
              onRejectInvite();
            } else if (humanConversation) {
              onLeaveConversation();
            }
            setSelectedElement(undefined);
          }}
        >
          <h2 className="h-full bg-clay-700">
            <img className="w-4 h-4 sm:w-5 sm:h-5" src={closeImg} />
          </h2>
        </a>
      </div>
      {/* Hunger bar (NPC / other players) */}
      <div className="mt-3" title={t(lang, 'ui.player.hunger.title')}>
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
      {canInvite && (
        <a
          className={
            'mt-6 button text-white shadow-solid text-xl cursor-pointer pointer-events-auto' +
            pendingSuffix('startConversation')
          }
          onClick={onStartConversation}
        >
          <div className="h-full bg-clay-700 text-center">
            <span>{t(lang, 'ui.player.startTalk')}</span>
          </div>
        </a>
      )}
      {waitingForAccept && (
        <a className="mt-6 button text-white shadow-solid text-xl cursor-pointer pointer-events-auto opacity-50">
          <div className="h-full bg-clay-700 text-center">
            <span>{t(lang, 'ui.player.awaitingReply')}</span>
          </div>
        </a>
      )}
      {waitingForNearby && (
        <a className="mt-6 button text-white shadow-solid text-xl cursor-pointer pointer-events-auto opacity-50">
          <div className="h-full bg-clay-700 text-center">
            <span>{t(lang, 'ui.player.walkingOver')}</span>
          </div>
        </a>
      )}
      {inConversationWithMe && (
        <a
          className={
            'mt-6 button text-white shadow-solid text-xl cursor-pointer pointer-events-auto' +
            pendingSuffix('leaveConversation')
          }
          onClick={onLeaveConversation}
        >
          <div className="h-full bg-clay-700 text-center">
            <span>{t(lang, 'ui.player.leaveTalk')}</span>
          </div>
        </a>
      )}
      {haveInvite && (
        <>
          <a
            className={
              'mt-6 button text-white shadow-solid text-xl cursor-pointer pointer-events-auto' +
              pendingSuffix('acceptInvite')
            }
            onClick={onAcceptInvite}
          >
            <div className="h-full bg-clay-700 text-center">
              <span>{t(lang, 'ui.player.accept')}</span>
            </div>
          </a>
          <a
            className={
              'mt-6 button text-white shadow-solid text-xl cursor-pointer pointer-events-auto' +
              pendingSuffix('rejectInvite')
            }
            onClick={onRejectInvite}
          >
            <div className="h-full bg-clay-700 text-center">
              <span>{t(lang, 'ui.player.decline')}</span>
            </div>
          </a>
        </>
      )}
      {!isMe && !playerConversation && (
        <div className="mt-6 flex gap-3">
          <a
            className="flex-1 button text-white shadow-solid text-xl cursor-pointer pointer-events-auto"
            onClick={() => onStartTrade('trade')}
          >
            <div className="h-full bg-clay-700 text-center">
              <span>{t(lang, 'ui.player.trade')}</span>
            </div>
          </a>
          <a
            className="flex-1 button text-white shadow-solid text-xl cursor-pointer pointer-events-auto"
            onClick={() => onStartTrade('gift')}
          >
            <div className="h-full bg-clay-700 text-center">
              <span>{t(lang, 'ui.player.gift')}</span>
            </div>
          </a>
        </div>
      )}
      {tradeErr && <div className="text-amber-400 text-xs mt-1">{tradeErr}</div>}
      {!playerConversation && player.activity && player.activity.until > serverNow() && (
        <div className="box flex-grow mt-6">
          <h2 className="bg-brown-700 text-base sm:text-lg text-center">
            {player.activity.description}
          </h2>
        </div>
      )}
      <div className="desc my-6">
        <p className="leading-tight -m-4 bg-brown-700 text-base sm:text-sm">
          {!isMe && localizedCastDescription(playerDescription?.description, lang)}
          {isMe && <i>{t(lang, 'ui.player.thisIsYou')}</i>}
          {!isMe && inConversationWithMe && (
            <>
              <br />
              <br />(<i>{t(lang, 'ui.player.talkingToYou')}</i>)
            </>
          )}
        </p>
      </div>
      {recentLog && recentLog.length > 0 && (
        <details className="desc my-4">
          <summary className="leading-tight -m-4 bg-brown-700 p-4 text-base sm:text-sm cursor-pointer select-none">
            {t(lang, 'ui.player.recentThoughts')} <span className="opacity-60">({recentLog.length})</span>
          </summary>
          <ul className="leading-tight -m-4 bg-brown-700 px-4 pb-4 text-base sm:text-sm space-y-1">
            {recentLog.map((entry, idx) => (
              <li key={`${entry.at}-${idx}`} className="flex gap-2">
                <span className="opacity-60 shrink-0">{recentTime(entry.at, lang)}</span>
                <span>
                  {entry.emoji} {entry.text}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {player.gold > 0 && (
        <div className="desc my-2">
          <p>{t(lang, 'ui.player.gold', { gold: player.gold })}</p>
        </div>
      )}
      {player.inventory.some(cell => cell != null) && (
        <div className="desc my-2">
          <ul className="text-base">
            {player.inventory
              .filter((cell): cell is NonNullable<typeof cell> => cell != null)
              .map((cell) => {
                const itemType = ITEM_TYPES.find((it) => it.id === cell.itemType);
                const emoji = itemType?.emoji ?? cell.itemType;
                const name = itemTypeName(cell.itemType, lang);
                return (
                  <li key={cell.itemType} className="leading-tight">
                    <EmojiIcon emoji={emoji} /> {name} ×{cell.count}
                  </li>
                );
              })}
          </ul>
        </div>
      )}
      {!isMe && playerConversation && playerStatus?.kind === 'participating' && (
        <Messages
          worldId={worldId}
          engineId={engineId}
          inConversationWithMe={inConversationWithMe ?? false}
          conversation={{ kind: 'active', doc: playerConversation }}
          humanPlayer={humanPlayer}
          scrollViewRef={scrollViewRef}
        />
      )}
      {!playerConversation && previousConversation && (
        <>
          <div className="box flex-grow">
            <h2 className="bg-brown-700 text-lg text-center">{t(lang, 'ui.player.previousTalk')}</h2>
          </div>
          <Messages
            worldId={worldId}
            engineId={engineId}
            inConversationWithMe={false}
            conversation={{ kind: 'archived', doc: previousConversation }}
            humanPlayer={humanPlayer}
            scrollViewRef={scrollViewRef}
          />
        </>
      )}
    </>
  );
}

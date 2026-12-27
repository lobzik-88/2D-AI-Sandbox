import Button from './Button';
import { toast } from 'react-toastify';
import interactImg from '../../../assets/interact.svg';
import { useConvex, useMutation, useQuery } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import { t } from '../../../convex/i18n';
import { useLocale } from '../../locale';
// import { SignInButton } from '@clerk/clerk-react';
import { ConvexError } from 'convex/values';
import { Id } from '../../../convex/_generated/dataModel';
import { useCallback } from 'react';
import { waitForInput } from '../../hooks/sendInput';
import { useServerGame } from '../../hooks/serverGame';
import { clearPlayerToken, getPlayerToken, isLoggedIn } from '../../playerToken';

export default function InteractButton() {
  // const { isAuthenticated } = useConvexAuth();
  const lang = useLocale();
  const worldStatus = useQuery(api.world.defaultWorldStatus);
  const worldId = worldStatus?.worldId;
  const game = useServerGame(worldId);
  const humanTokenIdentifier = useQuery(api.world.userStatus, worldId ? { worldId, token: getPlayerToken() } : 'skip');
  const userPlayerId =
    game && [...game.world.players.values()].find((p) => p.human === humanTokenIdentifier)?.id;
  const join = useMutation(api.world.joinWorld);
  const leave = useMutation(api.world.leaveWorld);
  const isPlaying = !!userPlayerId;

  const convex = useConvex();
  const joinInput = useCallback(
    async (worldId: Id<'worlds'>) => {
      let inputId;
      try {
        inputId = await join({ worldId, token: getPlayerToken() });
      } catch (e: any) {
        if (e instanceof ConvexError) {
          const msg = typeof e.data === 'string' ? e.data : String(e.data ?? '');
          if (msg.includes('Сессия устарела') || msg.includes('Аккаунт не найден')) {
            // Токен в localStorage устарел (например, после входа в другой вкладке).
            // Сбрасываем его и открываем окно входа, иначе isLoggedIn() блокирует повторный вход.
            clearPlayerToken();
            toast.error(msg);
            window.dispatchEvent(new Event('ai-town-open-login'));
            return;
          }
          toast.error(e.data);
          return;
        }
        throw e;
      }
      try {
        await waitForInput(convex, inputId);
      } catch (e: any) {
        toast.error(e.message);
      }
    },
    [convex],
  );

  const joinOrLeaveGame = () => {
    if (
      !worldId ||
      // || !isAuthenticated
      game === undefined
    ) {
      return;
    }
    if (isPlaying) {
      console.log(`Leaving game for player ${userPlayerId}`);
      void leave({ worldId, token: getPlayerToken() });
    } else if (!isLoggedIn()) {
      // Сначала окно логина; после входа пользователь сам нажмёт «Войти» ещё раз.
      window.dispatchEvent(new Event('ai-town-open-login'));
    } else {
      console.log(`Joining game`);
      void joinInput(worldId);
    }
  };
  // if (!isAuthenticated || game === undefined) {
  //   return (
  //     <SignInButton>
  //       <Button imgUrl={interactImg}>Interact</Button>
  //     </SignInButton>
  //   );
  // }
  return (
    <Button imgUrl={interactImg} onClick={joinOrLeaveGame}>
      {isPlaying ? t(lang, 'ui.footer.leave') : t(lang, 'ui.footer.join')}
    </Button>
  );
}

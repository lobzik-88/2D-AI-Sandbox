import { useMutation, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { accountLoginFromClientToken, clearPlayerToken, getPlayerToken } from '../playerToken';
import { t } from '../../convex/i18n';
import { useLocale } from '../locale';

export default function AccountBadge() {
  const lang = useLocale();
  const token = getPlayerToken();
  const login = accountLoginFromClientToken(token);
  const worldId = useQuery(api.world.defaultWorldStatus)?.worldId;
  const leave = useMutation(api.world.leaveWorld);
  if (!login) return null;
  return (
    <div className="fixed top-2 right-2 z-40 flex items-center gap-2 rounded bg-brown-800/90 border border-brown-900 px-3 py-1.5 text-brown-100 text-sm shadow">
      <span>👤 {login}</span>
      <button
        className="underline hover:text-white cursor-pointer"
        onClick={async () => {
          try {
            if (worldId) await leave({ worldId, token });
          } catch { /* ignore */ }
          clearPlayerToken();
          window.location.reload();
        }}
      >
        {t(lang, 'ui.account.signOut')}
      </button>
    </div>
  );
}

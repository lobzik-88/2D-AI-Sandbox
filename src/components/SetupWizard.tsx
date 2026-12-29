import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { api } from '../../convex/_generated/api';
import { t, type Locale } from '../../convex/i18n';
import LoginModal from './LoginModal.tsx';
import { getPlayerToken, setPlayerToken } from '../playerToken';

const PANEL_CLASS =
  'relative bg-brown-800 text-brown-100 border border-brown-900 rounded-lg p-5 font-body';
const BTN_CLASS =
  'font-display tracking-wide text-base sm:text-lg leading-none py-2 px-4 '
  + 'text-center rounded-none bg-brown-700 border border-brown-900 hover:bg-brown-600 text-white cursor-pointer';
const LANG_BTN_CLASS =
  'flex-1 font-display tracking-wide text-base sm:text-lg leading-none py-2 px-3 '
  + 'text-center rounded-none border text-white cursor-pointer';
const LOGIN_RE = /^[a-z0-9_]{4,16}$/;

/**
 * Full-screen first-launch wizard (stage 9.1): picks the world language and
 * creates the first human account, which becomes the meat admin.
 * All labels follow the selected world language.
 */
export default function SetupWizard() {
  const createWorld = useMutation(api.worldLifecycle.setupWorld);
  const joinWorld = useMutation(api.world.joinWorld);
  const worldStatus = useQuery(api.world.defaultWorldStatus);
  const playerToken = getPlayerToken() || '';
  const me = useQuery(api.accounts.me, { token: playerToken });
  const existingAdmin = me?.role === 'meatAdmin';
  const meatUser = me?.role === 'meatUser';
  const [selectedLang, setSelectedLang] = useState<Locale>(() => {
    try {
      if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('ru')) {
        return 'ru';
      }
    } catch {
      // ignore unavailable navigator
    }
    return 'en';
  });
  const [name, setName] = useState('');
  const [login, setLogin] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const lang = selectedLang;
  const normalizedLogin = login.trim().toLowerCase();
  const nameLen = name.trim().replace(/\s+/g, ' ').length;
  const canSubmit = existingAdmin
    ? !busy
    : !busy &&
      !meatUser &&
      nameLen >= 2 &&
      nameLen <= 24 &&
      LOGIN_RE.test(normalizedLogin) &&
      pin.length === 4;

  const switchLang = (next: Locale) => {
    if (busy) return;
    setSelectedLang(next);
    setError(null);
  };

  const openLogin = () => {
    window.dispatchEvent(new Event('ai-town-open-login'));
  };

  const submit = async () => {
    if (!canSubmit) return;
    setError(null);
    setBusy(true);
    try {
      const res = existingAdmin
        ? await createWorld({ lang: selectedLang, token: playerToken })
        : await createWorld({
            lang: selectedLang,
            name: name.trim(),
            login: normalizedLogin,
            pin: pin.trim(),
          });
      if (res?.token) {
        setPlayerToken(res.token);
        // Из чистого старта сразу вступаем в созданный мир тем же join, что и кнопка «Войти».
        const worldId = worldStatus?.worldId;
        if (worldId) {
          try {
            await joinWorld({ worldId, token: res.token });
          } catch {
            // Токен уже сохранён — игрок сможет нажать «Войти» вручную.
          }
        }
        window.location.reload();
      } else {
        setError(t(lang, 'ui.setup.failed'));
      }
    } catch (e) {
      setError(errorMessage(e) || t(lang, 'ui.setup.failed'));
    } finally {
      setBusy(false);
    }
  };

  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') void submit();
  };

  if (me === undefined) {
    return <main className="relative flex min-h-screen flex-col items-center justify-center font-body game-background" />;
  }

  return (
    <main className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-y-auto p-4 font-body game-background">
      <div className={`${PANEL_CLASS} w-[460px] max-w-[95vw]`} role="dialog" aria-modal="true">
        <h1 className="font-display text-2xl sm:text-3xl tracking-wider mb-1">
          {t(lang, 'ui.setup.title')}
        </h1>
        <p className="text-xs text-brown-300 mb-4">
          {t(lang, existingAdmin ? 'ui.setup.recreateSubtitle' : 'ui.setup.subtitle')}
        </p>

        <div className="mb-4">
          <p className="text-xs mb-1">{t(lang, 'ui.setup.langTitle')}</p>
          <div className="flex gap-2">
            <button
              type="button"
              aria-pressed={selectedLang === 'ru'}
              className={`${LANG_BTN_CLASS} ${
                selectedLang === 'ru'
                  ? 'bg-brown-600 border-amber-500'
                  : 'bg-brown-700 border-brown-900 hover:bg-brown-600'
              } ${busy ? 'opacity-50 cursor-not-allowed' : ''}`}
              disabled={busy}
              onClick={() => switchLang('ru')}
            >
              {t(lang, 'ui.setup.langRu')}
            </button>
            <button
              type="button"
              aria-pressed={selectedLang === 'en'}
              className={`${LANG_BTN_CLASS} ${
                selectedLang === 'en'
                  ? 'bg-brown-600 border-amber-500'
                  : 'bg-brown-700 border-brown-900 hover:bg-brown-600'
              } ${busy ? 'opacity-50 cursor-not-allowed' : ''}`}
              disabled={busy}
              onClick={() => switchLang('en')}
            >
              {t(lang, 'ui.setup.langEn')}
            </button>
          </div>
          <p className="text-[11px] text-brown-300 mt-1">{t(lang, 'ui.setup.langHint')}</p>
        </div>

        {existingAdmin ? (
          <p className="text-xs text-amber-300 mb-3">{t(lang, 'ui.setup.adminHint')}</p>
        ) : meatUser ? (
          <p className="text-xs text-amber-300 mb-3">{t(lang, 'ui.setup.adminOnly')}</p>
        ) : (
          <p className="text-xs text-amber-300 mb-3">{t(lang, 'ui.setup.adminHint')}</p>
        )}

        {!existingAdmin && !meatUser && (
          <div className="flex flex-col gap-3">
            <label className="text-xs">
              <span className="block mb-1">{t(lang, 'ui.setup.nameLabel')}</span>
              <input
                className="w-full bg-brown-900 border border-brown-700 text-brown-100 p-2 text-base rounded outline-none"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="nickname"
                maxLength={24}
                placeholder={t(lang, 'ui.setup.namePlaceholder')}
                onKeyDown={onEnter}
                disabled={busy}
              />
            </label>
            <label className="text-xs">
              <span className="block mb-1">{t(lang, 'ui.setup.loginLabel')}</span>
              <input
                className="w-full bg-brown-900 border border-brown-700 text-brown-100 p-2 text-base rounded outline-none"
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                autoComplete="username"
                maxLength={16}
                placeholder={t(lang, 'ui.setup.loginPlaceholder')}
                onKeyDown={onEnter}
                disabled={busy}
              />
            </label>
            <label className="text-xs">
              <span className="block mb-1">{t(lang, 'ui.setup.pinLabel')}</span>
              <input
                className="w-full bg-brown-900 border border-brown-700 text-brown-100 p-2 text-base rounded outline-none tracking-widest"
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                autoComplete="new-password"
                maxLength={4}
                placeholder="••••"
                onKeyDown={onEnter}
                disabled={busy}
              />
            </label>
          </div>
        )}

        {error && <p className="text-xs text-amber-400 mt-2">{error}</p>}

        {!meatUser && (
          <div className="mt-3">
            <button
              type="button"
              className={`${BTN_CLASS} w-full ${!canSubmit ? 'opacity-50 cursor-not-allowed' : ''}`}
              disabled={!canSubmit}
              onClick={() => void submit()}
            >
              {busy ? t(lang, 'ui.setup.creating') : t(lang, 'ui.setup.submit')}
            </button>
          </div>
        )}

        {!existingAdmin && (
          <div className="mt-3 text-center">
            <button
              type="button"
              className="text-xs underline text-brown-200 hover:text-white cursor-pointer"
              onClick={openLogin}
            >
              {t(lang, 'ui.setup.loginExisting')}
            </button>
          </div>
        )}
      </div>
      <LoginModal />
    </main>
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    if (typeof error.data === 'string') return error.data;
    return error.data == null ? '' : String(error.data);
  }
  if (error instanceof Error) return error.message;
  return error == null ? '' : String(error);
}

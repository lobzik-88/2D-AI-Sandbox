import { useEffect, useState } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { isLoggedIn, setPlayerToken } from '../playerToken';
import ExpandFromCenter from './ExpandFromCenter.tsx';
import { t } from '../../convex/i18n';
import { useLocale } from '../locale';

const PANEL_CLASS =
  'relative bg-brown-800 text-brown-100 border border-brown-900 rounded-lg p-5 font-body';
const BTN_CLASS =
  'font-display tracking-wide text-base sm:text-lg leading-none py-2 px-4 '
  + 'text-center rounded-none bg-brown-700 border border-brown-900 hover:bg-brown-600 text-white cursor-pointer';
const LOGIN_RE = /^[a-z0-9_]{4,16}$/;

export default function LoginModal() {
  const lang = useLocale();
  const loginFn = useMutation(api.accounts.login);
  const registerFn = useMutation(api.accounts.register);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [login, setLogin] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Окно входа открывается только по кнопке «Войти»; до этого можно спокойно смотреть мир.
    const openHandler = () => {
      if (isLoggedIn()) return;
      setError(null);
      setMode('login');
      setOpen(true);
    };
    window.addEventListener('ai-town-open-login', openHandler);
    return () => window.removeEventListener('ai-town-open-login', openHandler);
  }, []);

  if (!open) return null;

  const normalizedLogin = login.trim().toLowerCase();
  const nameLen = name.trim().replace(/\s+/g, ' ').length;
  const canLogin = !busy && LOGIN_RE.test(normalizedLogin) && pin.length === 4;
  const canRegister =
    !busy &&
    nameLen >= 2 &&
    nameLen <= 24 &&
    LOGIN_RE.test(normalizedLogin) &&
    pin.length === 4;

  const submit = async () => {
    if (mode === 'login' ? !canLogin : !canRegister) return;
    setError(null);
    setBusy(true);
    try {
      if (mode === 'register') {
        const res: any = await registerFn({
          name: name.trim(),
          login: normalizedLogin,
          pin: pin.trim(),
          lang,
        });
        if (res?.token) {
          setPlayerToken(res.token);
          setTimeout(() => window.location.reload(), 50);
        } else {
          setError(t(lang, 'ui.login.registerFailed'));
        }
      } else {
        const res: any = await loginFn({ login: normalizedLogin, pin: pin.trim(), lang });
        if (res?.token) {
          setPlayerToken(res.token);
          // Если аккаунт привязан к живому игроку (rekeyHuman идёт через движок) — даём секунду.
          setTimeout(() => window.location.reload(), res.attachedPlayerId ? 1500 : 50);
        } else {
          setError(t(lang, 'ui.login.loginFailed'));
        }
      }
    } catch (e: any) {
      setError(e?.data ?? e?.message ?? t(lang, mode === 'register' ? 'ui.login.registerFailed' : 'ui.login.loginFailed'));
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError(null);
  };

  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') void submit();
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60"
      onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}
    >
      <div onClick={(e) => e.stopPropagation()}>
        <ExpandFromCenter open={open} className="w-[420px] max-w-[95vw]">
          <div className={PANEL_CLASS}>
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-display text-2xl tracking-wider">
                {mode === 'login' ? t(lang, 'ui.login.titleLogin') : t(lang, 'ui.login.titleRegister')}
              </h2>
              <button
                className="text-brown-300 hover:text-brown-100 cursor-pointer"
                onClick={() => setOpen(false)}
                aria-label={t(lang, 'ui.common.close')}
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-brown-300 mb-4">
              {mode === 'login'
                ? t(lang, 'ui.login.hintLogin')
                : t(lang, 'ui.login.hintRegister')}
            </p>
            <div className="flex flex-col gap-3">
              {mode === 'register' && (
                <label className="text-xs">
                  <span className="block mb-1">{t(lang, 'ui.login.nameLabel')}</span>
                  <input
                    className="w-full bg-brown-900 border border-brown-700 text-brown-100 p-2 text-base rounded outline-none"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="nickname"
                    maxLength={24}
                    placeholder={t(lang, 'ui.login.namePlaceholder')}
                    onKeyDown={onEnter}
                  />
                </label>
              )}
              <label className="text-xs">
                <span className="block mb-1">{t(lang, 'ui.login.loginLabel')}</span>
                <input
                  className="w-full bg-brown-900 border border-brown-700 text-brown-100 p-2 text-base rounded outline-none"
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  autoComplete="username"
                  maxLength={16}
                  placeholder={t(lang, 'ui.login.loginPlaceholder')}
                  onKeyDown={onEnter}
                />
              </label>
              <label className="text-xs">
                <span className="block mb-1">{t(lang, 'ui.login.pinLabel')}</span>
                <input
                  className="w-full bg-brown-900 border border-brown-700 text-brown-100 p-2 text-base rounded outline-none tracking-widest"
                  type="password"
                  inputMode="numeric"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  maxLength={4}
                  placeholder="••••"
                  onKeyDown={onEnter}
                />
              </label>
              {error && <p className="text-xs text-amber-400">{error}</p>}
              <div className="flex items-center justify-between gap-2 mt-1">
                <button
                  type="button"
                  className="text-xs text-brown-300 hover:text-brown-100 underline cursor-pointer"
                  disabled={busy}
                  onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
                >
                  {mode === 'login' ? t(lang, 'ui.login.createCharacter') : t(lang, 'ui.login.haveCharacter')}
                </button>
                <button
                  className={`${BTN_CLASS} ${(mode === 'login' ? !canLogin : !canRegister) ? 'opacity-50 cursor-not-allowed' : ''}`}
                  disabled={mode === 'login' ? !canLogin : !canRegister}
                  onClick={submit}
                >
                  {busy
                    ? mode === 'register' ? t(lang, 'ui.login.creating') : t(lang, 'ui.login.signingIn')
                    : mode === 'register' ? t(lang, 'ui.login.createCharacter') : t(lang, 'ui.login.submitLogin')}
                </button>
              </div>
            </div>
          </div>
        </ExpandFromCenter>
      </div>
    </div>
  );
}

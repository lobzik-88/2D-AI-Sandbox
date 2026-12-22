import { useEffect, useState } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { isLoggedIn, setPlayerToken } from '../playerToken';
import ExpandFromCenter from './ExpandFromCenter.tsx';

const PANEL_CLASS =
  'relative bg-brown-800 text-brown-100 border border-brown-900 rounded-lg p-5 font-body';
const BTN_CLASS =
  'font-display tracking-wide text-base sm:text-lg leading-none py-2 px-4 '
  + 'text-center rounded-none bg-brown-700 border border-brown-900 hover:bg-brown-600 text-white cursor-pointer';

export default function LoginModal() {
  const loginFn = useMutation(api.accounts.login);
  const [open, setOpen] = useState(false);
  const [login, setLogin] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Окно входа открывается только по кнопке «Войти»; до этого можно спокойно смотреть мир.
    const openHandler = () => {
      if (isLoggedIn()) return;
      setError(null);
      setOpen(true);
    };
    window.addEventListener('ai-town-open-login', openHandler);
    return () => window.removeEventListener('ai-town-open-login', openHandler);
  }, []);

  if (!open) return null;

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      const res: any = await loginFn({ login: login.trim().toLowerCase(), pin: pin.trim() });
      if (res?.token) {
        setPlayerToken(res.token);
        // Если аккаунт привязан к живому игроку (rekeyHuman идёт через движок) — даём секунду.
        setTimeout(() => window.location.reload(), res.attachedPlayerId ? 1500 : 50);
      } else {
        setError('Не удалось войти');
      }
    } catch (e: any) {
      setError(e?.data ?? e?.message ?? 'Не удалось войти');
    } finally {
      setBusy(false);
    }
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
              <h2 className="font-display text-2xl tracking-wider">🔑 Вход в городок</h2>
              <button
                className="text-brown-300 hover:text-brown-100 cursor-pointer"
                onClick={() => setOpen(false)}
                aria-label="Закрыть"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-brown-300 mb-4">
              Логин — 4–16 символов (латиница/цифры/_), PIN — 4 цифры. Новый логин создаёт
              аккаунт; инвентарь, золото и рецепты сохраняются за логином и не пропадают
              при переподключении.
            </p>
            <div className="flex flex-col gap-3">
              <label className="text-xs">
                <span className="block mb-1">Логин</span>
                <input
                  className="w-full bg-brown-900 border border-brown-700 text-brown-100 p-2 text-base rounded outline-none"
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  autoComplete="username"
                  maxLength={16}
                  placeholder="логин"
                  onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
                />
              </label>
              <label className="text-xs">
                <span className="block mb-1">PIN (4 цифры)</span>
                <input
                  className="w-full bg-brown-900 border border-brown-700 text-brown-100 p-2 text-base rounded outline-none tracking-widest"
                  type="password"
                  inputMode="numeric"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  autoComplete="current-password"
                  maxLength={4}
                  placeholder="••••"
                  onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
                />
              </label>
              {error && <p className="text-xs text-amber-400">{error}</p>}
              <div className="flex justify-end">
                <button
                  className={`${BTN_CLASS} ${busy || login.trim().length < 4 || pin.length !== 4 ? 'opacity-50 cursor-not-allowed' : ''}`}
                  disabled={busy || login.trim().length < 4 || pin.length !== 4}
                  onClick={submit}
                >
                  {busy ? 'Вхожу…' : 'Войти'}
                </button>
              </div>
            </div>
          </div>
        </ExpandFromCenter>
      </div>
    </div>
  );
}

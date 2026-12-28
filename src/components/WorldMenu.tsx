import { useEffect, useState } from 'react';
import { t, type Locale } from '../../convex/i18n';
import ExpandFromCenter from './ExpandFromCenter.tsx';

const PANEL_CLASS =
  'relative bg-brown-800 text-brown-100 border border-brown-900 rounded-lg p-5 font-body';
const BTN_CLASS =
  'font-display tracking-wide text-base sm:text-lg leading-none py-2 px-4 '
  + 'text-center rounded-none bg-brown-700 border border-brown-900 hover:bg-brown-600 text-white cursor-pointer';
const DANGER_BTN_CLASS =
  'font-display tracking-wide text-base sm:text-lg leading-none py-2 px-4 '
  + 'text-center rounded-none bg-red-800 border border-red-900 hover:bg-red-700 text-white cursor-pointer';

/**
 * World menu modal: wipe, content export by chapters and run results export.
 * Presentation only — data and permissions come from the caller via props.
 */
export default function WorldMenu({
  lang,
  open,
  isAdmin,
  worldLanguage,
  busy = false,
  onClose,
  onWipe,
  onExportContent,
  onExportResults,
}: {
  lang: Locale;
  open: boolean;
  isAdmin: boolean;
  worldLanguage: Locale;
  busy?: boolean;
  onClose: () => void;
  onWipe?: () => void;
  onExportContent: () => void;
  onExportResults: () => void;
}) {
  const [confirmingWipe, setConfirmingWipe] = useState(false);

  useEffect(() => {
    if (!open || !onWipe) {
      setConfirmingWipe(false);
    }
  }, [open, onWipe]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const languageName =
    worldLanguage === 'en'
      ? t(lang, 'ui.worldMenu.languageEn')
      : t(lang, 'ui.worldMenu.languageRu');

  const confirmWipe = () => {
    setConfirmingWipe(false);
    onWipe?.();
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div onClick={(e) => e.stopPropagation()}>
        <ExpandFromCenter open={open} className="w-[460px] max-w-[95vw]">
          <div className={PANEL_CLASS}>
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-display text-2xl tracking-wider">
                {t(lang, 'ui.worldMenu.title')}
              </h2>
              <button
                type="button"
                className="text-brown-300 hover:text-brown-100 cursor-pointer text-lg leading-none"
                onClick={onClose}
                disabled={busy}
                aria-label={t(lang, 'ui.worldMenu.close')}
                title={t(lang, 'ui.worldMenu.close')}
              >
                ✕
              </button>
            </div>
            <p className="text-sm text-brown-200 mb-4">
              {t(lang, 'ui.worldMenu.worldLanguage', { language: languageName })}
            </p>
            {isAdmin ? (
              confirmingWipe && onWipe ? (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-amber-300">
                    {t(lang, 'ui.worldMenu.wipeWarning')}
                  </p>
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      className={`${DANGER_BTN_CLASS} ${busy ? 'opacity-50 cursor-not-allowed' : ''}`}
                      disabled={busy}
                      onClick={confirmWipe}
                    >
                      {t(lang, 'ui.worldMenu.wipeConfirm')}
                    </button>
                    <button
                      type="button"
                      className={`${BTN_CLASS} ${busy ? 'opacity-50 cursor-not-allowed' : ''}`}
                      disabled={busy}
                      onClick={() => setConfirmingWipe(false)}
                    >
                      {t(lang, 'ui.worldMenu.cancel')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {onWipe && (
                    <button
                      type="button"
                      className={`${DANGER_BTN_CLASS} ${busy ? 'opacity-50 cursor-not-allowed' : ''}`}
                      disabled={busy}
                      onClick={() => setConfirmingWipe(true)}
                    >
                      {t(lang, 'ui.worldMenu.wipe')}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`${BTN_CLASS} ${busy ? 'opacity-50 cursor-not-allowed' : ''}`}
                    disabled={busy}
                    onClick={onExportContent}
                  >
                    {t(lang, 'ui.worldMenu.exportContent')}
                  </button>
                  <button
                    type="button"
                    className={`${BTN_CLASS} ${busy ? 'opacity-50 cursor-not-allowed' : ''}`}
                    disabled={busy}
                    onClick={onExportResults}
                  >
                    {t(lang, 'ui.worldMenu.exportResults')}
                  </button>
                </div>
              )
            ) : (
              <p className="text-sm text-brown-200">{t(lang, 'ui.worldMenu.notAdmin')}</p>
            )}
            {busy && (
              <p className="text-xs text-amber-400 mt-3">{t(lang, 'ui.worldMenu.busy')}</p>
            )}
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                className={`${BTN_CLASS} ${busy ? 'opacity-50 cursor-not-allowed' : ''}`}
                disabled={busy}
                onClick={onClose}
              >
                {t(lang, 'ui.worldMenu.close')}
              </button>
            </div>
          </div>
        </ExpandFromCenter>
      </div>
    </div>
  );
}

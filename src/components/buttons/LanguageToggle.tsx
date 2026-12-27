import { useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { toast } from 'react-toastify';
import { api } from '../../../convex/_generated/api';
import { t } from '../../../convex/i18n';
import flagGb from '../../../assets/flag-gb.svg';
import flagRu from '../../../assets/flag-ru.svg';
import { useLocale } from '../../locale';

/**
 * World language switch: one button to the right of "Map" in the footer.
 * Shows both flags, highlights the active language, and asks the backend to
 * flip `world.locale` to the other language.
 */
export default function LanguageToggle() {
  const lang = useLocale();
  const worldId = useQuery(api.world.defaultWorldStatus)?.worldId;
  const setLocale = useMutation(api.world.humanSetLocale);
  const next = lang === 'ru' ? 'en' : 'ru';

  const flip = async () => {
    if (!worldId) {
      return;
    }
    try {
      await setLocale({ worldId, locale: next });
    } catch (e: any) {
      const msg =
        e instanceof ConvexError
          ? typeof e.data === 'string'
            ? e.data
            : String(e.data ?? '')
          : e?.message ?? String(e);
      toast.error(msg);
    }
  };

  return (
    <button
      type="button"
      className="button footer-button text-white shadow-solid pointer-events-auto"
      title={t(lang, 'lang.toggle.title')}
      aria-label={t(lang, 'lang.toggle.aria')}
      onClick={() => void flip()}
    >
      <div className="inline-flex h-full w-full items-center justify-center bg-clay-700">
        <span>
          <span className="inline-flex h-full items-center gap-1.5">
            <img
              src={flagRu}
              alt="Русский"
              lang="ru"
              className={`w-6 h-4 rounded-[2px] transition-opacity ${
                lang === 'ru' ? 'opacity-100' : 'opacity-35'
              }`}
            />
            <img
              src={flagGb}
              alt="English"
              lang="en"
              className={`w-6 h-4 rounded-[2px] transition-opacity ${
                lang === 'en' ? 'opacity-100' : 'opacity-35'
              }`}
            />
          </span>
        </span>
      </div>
    </button>
  );
}

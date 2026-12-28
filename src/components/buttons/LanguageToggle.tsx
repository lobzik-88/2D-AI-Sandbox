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
 * Both flags sit in one row; the active language is shown in full colour,
 * the inactive one is greyed out. Clicking asks the backend to flip
 * `world.locale` to the other language.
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

  // Plain <div>s only: `.button span` in index.css forces inline-block + translateY,
  // which used to stack the flags inside one another.
  const flagStyle = (active: boolean) =>
    active ? undefined : { filter: 'grayscale(1) brightness(0.85)', opacity: 0.45 };

  return (
    <button
      type="button"
      className="button footer-button text-white shadow-solid pointer-events-auto"
      title={t(lang, 'lang.toggle.title')}
      aria-label={t(lang, 'lang.toggle.aria')}
      onClick={() => void flip()}
    >
      <div className="flex h-full w-full flex-row flex-nowrap items-center justify-center gap-2 bg-clay-700">
        <img
          src={flagRu}
          alt="Русский"
          lang="ru"
          draggable={false}
          className="h-4 w-6 shrink-0 rounded-[2px] object-cover"
          style={flagStyle(lang === 'ru')}
        />
        <img
          src={flagGb}
          alt="English"
          lang="en"
          draggable={false}
          className="h-4 w-6 shrink-0 rounded-[2px] object-cover"
          style={flagStyle(lang === 'en')}
        />
      </div>
    </button>
  );
}

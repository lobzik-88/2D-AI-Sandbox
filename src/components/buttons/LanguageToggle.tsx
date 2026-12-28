import { t } from '../../../convex/i18n';
import flagGb from '../../../assets/flag-gb.svg';
import flagRu from '../../../assets/flag-ru.svg';
import { setUiLocale, useLocale } from '../../locale';

/**
 * Interface language switch: one button to the right of "Map" in the footer.
 * Both flags sit in one row; the active language is shown in full colour,
 * the inactive one is greyed out. Clicking switches only the browser-local
 * UI language; the world language (`world.locale`) stays untouched.
 */
export default function LanguageToggle() {
  const lang = useLocale();
  const next = lang === 'ru' ? 'en' : 'ru';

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
      onClick={() => setUiLocale(next)}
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

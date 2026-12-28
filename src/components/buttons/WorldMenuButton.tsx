import { t, type Locale } from '../../../convex/i18n';

/**
 * Gear button in the footer, to the right of the language switch.
 * It only opens the world menu; the menu itself holds wipe and exports.
 */
export default function WorldMenuButton({
  lang,
  onClick,
}: {
  lang: Locale;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="button footer-button text-white shadow-solid pointer-events-auto"
      title={t(lang, 'ui.worldMenu.buttonTitle')}
      aria-label={t(lang, 'ui.worldMenu.buttonAria')}
      onClick={onClick}
    >
      <div className="inline-flex h-full w-full items-center justify-center bg-clay-700">
        <span>⚙ {t(lang, 'ui.worldMenu.button')}</span>
      </div>
    </button>
  );
}

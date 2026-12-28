// Plot signs (stage 9) and signposts on the map. Each plot (top-left tile) and the mill
// carry a signpost sprite (16×32, walkable). The text is shown as a hover tooltip; AI agents
// see signs as landmarks.
import { t, type Locale } from '../convex/i18n';

export interface PlotSign {
  id: string;
  x: number;
  y: number;
  text: string;
}

export const PLOT_SIGN_TEXT = t('ru', 'sign.plot.before');
export const PLOT_SIGN_FOR_SALE_TEXT = t('ru', 'sign.plot.forSale');
export const PLOT_SIGN_OWNED_TEXT = t('ru', 'sign.plot.owned');
export const MILL_SIGN_TEXT = t('ru', 'sign.mill.abandoned');
export const MILL_RESTORED_SIGN_TEXT = t('ru', 'sign.mill.restored');

/**
 * Plot sign text:
 * - before the mechanics is unlocked by vote — the old neutral sign;
 * - once unlocked: a free plot — «Plot "Name" is for sale — buy it at the town hall»;
 * - an owned plot without a house — «Plot "Name" is already owned» (hidden once construction starts).
 */
export function plotSignText(
  landName: string,
  unlocked: boolean,
  owned: boolean,
  ownerName?: string,
  lang: Locale = 'ru',
): string {
  if (!unlocked) return t(lang, 'sign.plot.before');
  if (owned) {
    return ownerName
      ? t(lang, 'sign.plot.ownedBy', { name: landName, owner: ownerName })
      : t(lang, 'sign.plot.ownedFull', { name: landName });
  }
  return t(lang, 'sign.plot.forSaleFull', { name: landName });
}

/** Localized mill signpost text by sign state ('restored' / 'abandoned'). */
export function millSignText(state: 'hidden' | 'restored' | 'abandoned', lang: Locale = 'ru'): string {
  return state === 'restored' ? t(lang, 'sign.mill.restored') : t(lang, 'sign.mill.abandoned');
}

export const PLOT_SIGNS: PlotSign[] = [
  { id: 'p1', x: 40, y: 44, text: PLOT_SIGN_TEXT },
  { id: 'p2', x: 48, y: 44, text: PLOT_SIGN_TEXT },
  { id: 'p3', x: 56, y: 40, text: PLOT_SIGN_TEXT },
  { id: 'p4', x: 26, y: 0, text: PLOT_SIGN_TEXT },
  { id: 'p5', x: 16, y: 4, text: PLOT_SIGN_TEXT },
  { id: 'p6', x: 28, y: 20, text: PLOT_SIGN_TEXT },
  { id: 'p7', x: 4, y: 12, text: PLOT_SIGN_TEXT },
];

export const MILL_SIGN: PlotSign = { id: 'mill', x: 5, y: 35, text: MILL_SIGN_TEXT };

export const ALL_SIGNS: PlotSign[] = [...PLOT_SIGNS, MILL_SIGN];

/**
 * Mill sign state:
 *  - 'restored' — the mill is restored → MILL_RESTORED_SIGN_TEXT;
 *  - 'hidden' — restoration is in progress (`social_mill` under construction): the
 *    "coming soon" sign is not shown;
 *  - 'abandoned' — abandoned → MILL_SIGN_TEXT.
 */
export function millSignState(
  constructions: readonly { id?: string; kind?: string; status?: string }[] | undefined,
  millRestored: boolean,
): 'hidden' | 'restored' | 'abandoned' {
  if (millRestored) return 'restored';
  const site = (constructions ?? []).find((s) => s.id === 'social_mill' || s.kind === 'mill');
  if (site && site.status === 'building') return 'hidden';
  return 'abandoned';
}

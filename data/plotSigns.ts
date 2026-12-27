// Участки под дома (этап 9) и указатели на карте. На каждом участке (левый верхний тайл) и у мельницы —
// signpost.png (16×32, проходимый спрайт). Текст показывается подсказкой при наведении; AI видят landmarks.
export interface PlotSign {
  id: string;
  x: number;
  y: number;
  text: string;
}

export const PLOT_SIGN_TEXT = 'Участок: продажа откроется после постройки ратуши';
export const PLOT_SIGN_FOR_SALE_TEXT = 'продаётся, купить можно в ратуше';
export const PLOT_SIGN_OWNED_TEXT = 'уже куплен';
export const MILL_SIGN_TEXT = 'Заброшенная мельница: восстановить можно будет после постройки ратуши — если горожане проголосуют';
export const MILL_RESTORED_SIGN_TEXT = 'Мельница восстановлена: мельница мелет муку';

/**
 * Текст таблички участка:
 * - до открытия механики голосованием — старая нейтральная надпись;
 * - после открытия: свободный — «Участок «Имя» продаётся, купить можно в ратуше»;
 * - купленный без стройки — «Участок «Имя» уже куплен» (при начале стройки табличку убираем).
 */
export function plotSignText(
  landName: string,
  unlocked: boolean,
  owned: boolean,
  ownerName?: string,
): string {
  if (!unlocked) return PLOT_SIGN_TEXT;
  return owned
    ? `Участок «${landName}» ${PLOT_SIGN_OWNED_TEXT}${ownerName ? `: ${ownerName}` : ''}`
    : `Участок «${landName}» ${PLOT_SIGN_FOR_SALE_TEXT}`;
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
 * Состояние таблички у мельницы по стройкам/восстановлению:
 *  - 'restored' — мельница восстановлена → текст MILL_RESTORED_SIGN_TEXT;
 *  - 'hidden' — идёт восстановление (`social_mill` в стройке): табличку «скоро в продаже» не показываем
 *    (24.12.2026, замечание владельца: на стройплощадке мельницы оставалась старая табличка);
 *  - 'abandoned' — заброшена → MILL_SIGN_TEXT.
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

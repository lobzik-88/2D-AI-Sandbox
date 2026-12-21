// Участки под дома (этап 9) и указатели на карте. На каждом участке (левый верхний тайл) и у мельницы —
// signpost.png (16×32, проходимый спрайт). Текст показывается подсказкой при наведении; AI видят landmarks.
export interface PlotSign {
  id: string;
  x: number;
  y: number;
  text: string;
}

export const PLOT_SIGN_TEXT = 'Участок скоро можно будет купить';
export const MILL_SIGN_TEXT = 'Заброшенная мельница, скоро в продаже';

export const PLOT_SIGNS: PlotSign[] = [
  { id: 'p1', x: 40, y: 44, text: PLOT_SIGN_TEXT },
  { id: 'p2', x: 48, y: 44, text: PLOT_SIGN_TEXT },
  { id: 'p3', x: 56, y: 40, text: PLOT_SIGN_TEXT },
  { id: 'p4', x: 28, y: 0, text: PLOT_SIGN_TEXT },
  { id: 'p5', x: 16, y: 4, text: PLOT_SIGN_TEXT },
  { id: 'p6', x: 28, y: 20, text: PLOT_SIGN_TEXT },
  { id: 'p7', x: 4, y: 12, text: PLOT_SIGN_TEXT },
];

export const MILL_SIGN: PlotSign = { id: 'mill', x: 5, y: 35, text: MILL_SIGN_TEXT };

export const ALL_SIGNS: PlotSign[] = [...PLOT_SIGNS, MILL_SIGN];

// Участки под дома (этап 9): 7 участков 4×4, на левом верхнем тайле каждого — signpost.png (проходимый спрайт).
// Текст для людей показывается подсказкой при наведении на спрайт; AI-игроки видят указатели в landmarks восприятия.
export interface PlotSign {
  id: string;
  x: number;
  y: number;
}

export const PLOT_SIGNS: PlotSign[] = [
  { id: 'p1', x: 40, y: 44 },
  { id: 'p2', x: 48, y: 44 },
  { id: 'p3', x: 56, y: 40 },
  { id: 'p4', x: 28, y: 0 },
  { id: 'p5', x: 16, y: 4 },
  { id: 'p6', x: 28, y: 20 },
  { id: 'p7', x: 4, y: 12 },
];

export const PLOT_SIGN_TEXT = 'Участок скоро можно будет купить';

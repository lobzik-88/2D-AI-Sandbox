/**
 * Russian message catalog.
 *
 * The Russian catalog is the source of truth for message keys: `MessageKey`
 * is derived from it, and the English catalog is typed against the same keys.
 */
export const ru = {
  // ---- App shell (header, help, footer) ----
  'app.subtitle.city': 'Город {city}, где живут и общаются ИИ-персонажи.',
  'app.subtitle.noCity': 'Город, где живут и общаются ИИ-персонажи.',
  'app.help.title': 'Справка',
  'app.help.welcome': 'Добро пожаловать в 2D AI Sandbox. Здесь можно',
  'app.help.observe': 'наблюдать',
  'app.help.or': 'или',
  'app.help.participate': 'участвовать',
  'app.help.section.observe': 'Наблюдение',
  'app.help.observe.text':
    'Кликай и тяни, чтобы двигаться по городку; колесо — зум. Клик по персонажу — история его чата.',
  'app.help.section.participate': 'Участие',
  'app.help.participate.text':
    'Войди по логину (4+ символа) и PIN (4 цифры) в окне входа — прогресс (инвентарь, золото, рецепты) сохраняется за логином. Потом нажми «Войти» — твой персонаж появится на карте (под ним подсвеченный круг).',
  'app.help.controls': 'Управление:',
  'app.help.controls.click': 'Клик по карте — идти в эту точку.',
  'app.help.controls.talk':
    'Чтобы заговорить с персонажем, кликни по нему и нажми «Начать разговор» — он подойдёт. Когда он рядом, разговор начнётся и можно писать. Выйти можно кнопкой «Выйти из разговора». Персонажи тоже могут предложить разговор — в панели появится кнопка «Принять».',
  'app.help.limit':
    'Одновременно в городке может быть до {max} человек. Если не двигаться {min} минут, тебя уберут из симуляции.',

  'footer.star': 'Звезда',
  'footer.help': 'Справка',
  'footer.map': 'Карта',
  'footer.map.title': 'Рисовать карту',

  // ---- Language switcher ----
  'lang.toggle.title': 'Язык игры: русский. Нажмите, чтобы переключить на English.',
  'lang.toggle.aria': 'Переключить язык игры',
  'server.locale.lockedWhileRunning': 'Язык можно сменить только когда мир на паузе.',
} as const;

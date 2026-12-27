import type { ru } from './catalog.ru';

/**
 * English message catalog. Typed against the Russian catalog so a missing or
 * misspelled key is a compile-time error.
 */
export const en: Record<keyof typeof ru, string> = {
  // ---- App shell (header, help, footer) ----
  'app.subtitle.city': '{city}: a town where AI characters live and chat.',
  'app.subtitle.noCity': 'A town where AI characters live and chat.',
  'app.help.title': 'Help',
  'app.help.welcome': 'Welcome to 2D AI Sandbox. Here you can',
  'app.help.observe': 'observe',
  'app.help.or': 'or',
  'app.help.participate': 'take part',
  'app.help.section.observe': 'Watching',
  'app.help.observe.text':
    'Click and drag to move around the town; the mouse wheel zooms. Click a character to open their chat history.',
  'app.help.section.participate': 'Taking part',
  'app.help.participate.text':
    'Sign in with a login (4+ characters) and a PIN (4 digits) in the login window — your progress (inventory, gold, recipes) is saved to your login. Then press "Join" — your character appears on the map (marked with a highlighted circle).',
  'app.help.controls': 'Controls:',
  'app.help.controls.click': 'Click the map to walk to that spot.',
  'app.help.controls.talk':
    'To talk to a character, click them and press "Start conversation" — they will walk over. Once they are next to you, the conversation starts and you can type. Press "Leave conversation" to end it. Characters may also invite you to talk — an "Accept" button will appear in the panel.',
  'app.help.limit':
    'Up to {max} people can be in the town at the same time. If you do not move for {min} minutes, you are removed from the simulation.',

  'footer.star': 'Star',
  'footer.help': 'Help',
  'footer.map': 'Map',
  'footer.map.title': 'Draw the map',

  // ---- Language switcher ----
  'lang.toggle.title': 'Game language: English. Click to switch to Russian.',
  'lang.toggle.aria': 'Switch game language',
  'server.locale.lockedWhileRunning': 'The language can only be changed while the world is paused.',
};

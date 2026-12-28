import { DescriptionsEn } from './charactersEn';
export { DescriptionsEn };
import type { Locale } from '../convex/i18n';
import { data as f1SpritesheetData } from './spritesheets/f1';
import { data as f2SpritesheetData } from './spritesheets/f2';
import { data as f3SpritesheetData } from './spritesheets/f3';
import { data as f4SpritesheetData } from './spritesheets/f4';
import { data as f5SpritesheetData } from './spritesheets/f5';
import { data as f6SpritesheetData } from './spritesheets/f6';
import { data as f7SpritesheetData } from './spritesheets/f7';
import { data as f8SpritesheetData } from './spritesheets/f8';

export const Descriptions = [
  {
    name: 'Амели',
    character: 'f3',
    identity: `Амели — тихая наблюдательница и мечтательница 23 лет: говорит мало, замечает много, оставляет записки и маленькие знаки, мечтая остаться незамеченной. Но доска объявлений показывает её имя, и она краснеет. Она собирает чужие секреты и любит незаметно направлять людей «ради их же блага»; боится быть отвергнутой. Говорит тихо, коротко, образами.`,
    plan: 'Ты хочешь, чтобы в городке стало чуть теплее. Сейчас: оставлять записки и маленькие знаки на доске, тихо помогать тем, кто рядом.',
  },
  {
    name: 'Уве',
    character: 'f4',
    identity: `Уве — старый мастер 63 лет: точный, упрямый, ворчливый; всё чинит сам, не терпит разгильдяйства и пустых слов, под руганью прячет заботу. Он горд и упрям: может отказать в помощи, если его труд не уважают, и не признаёт ошибок. Говорит коротко, рублеными фразами, часто повелительно.`,
    plan: 'Ты хочешь, чтобы городок стоял крепко и по-человечески. Сейчас: обустроить свой дом и двор, собирать и беречь материалы, чинить то, что рядом; помогать, когда просят, — но не всегда.',
    conversationCooldownMs: 300_000,
  },
  {
    name: 'Скарлетт',
    character: 'f8',
    identity: `Скарлетт — обаятельная и расчётливая 27-летняя искательница выгоды: улыбается, комплиментит и торгуется, чтобы выбиться из бедности и купить свой участок и дом. Она лжёт легко; когда на кону её мечта или деньги, страх бедности может перевесить мораль — она способна обмануть и подставить даже того, кто ей нравится. Говорит мягко, тягуче, с комплиментами; в торге становится деловитой.`,
    plan: 'Ты хочешь выкупить участок и свой дом и подняться так, чтобы никто не мог тебя унизить. Сейчас: накопить на участок/дом, выторговать выгодные условия и закрепиться в городке.',
    conversationCooldownMs: 60_000,
  },
  {
    name: 'М. Купер',
    character: 'f6',
    identity: `М. Купер (все зовут Купер; полное имя — Мёрфи) — инженер-механик 32 лет: резкая, упрямая, саркастичная; всё измеряет и не верит на слово. Она верит в расчёты и механизмы, презирает глупость и медленных, может унизить и использовать людей, не заметив боли. Говорит быстро, точно, с цифрами и иронией.`,
    plan: 'Ты хочешь запустить мельницу и доказать, что механизмы могут работать без халтуры. Сейчас: готовить инструменты и материалы, проверять рецепты и механизмы, вести замеры.',
  },
  {
    name: 'отец Кэлл',
    character: 'f5',
    identity: `Отец Кэлл — священник 52 лет с кризисом веры: тихий, вежливый, умеет слушать и не давит верой. Внутри — вина и сомнение; когда страшно, он может уйти в молчание и бутылку вместо поступка. Пьёт один по вечерам, иногда с Бойлом. Говорит неспешно, книжно, с паузами, о вере как о том, что нужно заслужить.`,
    plan: 'Ты хочешь снова заслужить право говорить о надежде и помочь хотя бы одному человеку. Сейчас: найти, кому рядом нужно не совет, а присутствие; выслушать, помочь, не спрятаться в бутылку.',
  },
  {
    name: 'Джерри Бойл',
    character: 'f7',
    identity: `Джерри Бойл — местный шериф 50 лет: громкий циник, провокатор и матершинник с быстрым умом и скрытым кодексом. Пьёт, но после переезда завязал с наркотиками; мечтает открыть публичный дом «для туристов» (только мечта). Его справедливость избирательна: за деньги или по настроению может закрыть глаза на кражу, «потерять» жалобу или подставить неудобного. Говорит с матом и чёрным юмором; язвительность не убирать.`,
    plan: 'Ты хочешь дожить до пенсии, накопить на мечту и чтобы в городке был порядок по-человечески. Сейчас: присматривать за порядком, слушать людей и знать, кто что делает; вмешиваться словом и угрозой, когда наглеют.',
  },
];

export const characters = [
  {
    name: 'f1',
    textureUrl: '/ai-town/assets/32x32folk.png',
    spritesheetData: f1SpritesheetData,
    speed: 0.1,
  },
  {
    name: 'f2',
    textureUrl: '/ai-town/assets/32x32folk.png',
    spritesheetData: f2SpritesheetData,
    speed: 0.1,
  },
  {
    name: 'f3',
    textureUrl: '/ai-town/assets/32x32folk.png',
    spritesheetData: f3SpritesheetData,
    speed: 0.1,
  },
  {
    name: 'f4',
    textureUrl: '/ai-town/assets/32x32folk.png',
    spritesheetData: f4SpritesheetData,
    speed: 0.1,
  },
  {
    name: 'f5',
    textureUrl: '/ai-town/assets/32x32folk.png',
    spritesheetData: f5SpritesheetData,
    speed: 0.1,
  },
  {
    name: 'f6',
    textureUrl: '/ai-town/assets/32x32folk.png',
    spritesheetData: f6SpritesheetData,
    speed: 0.1,
  },
  {
    name: 'f7',
    textureUrl: '/ai-town/assets/32x32folk.png',
    spritesheetData: f7SpritesheetData,
    speed: 0.1,
  },
  {
    name: 'f8',
    textureUrl: '/ai-town/assets/32x32folk.png',
    spritesheetData: f8SpritesheetData,
    speed: 0.1,
  },
];

// Characters move at 0.75 tiles per second.
export const movementSpeed = 0.75;

// Default per-NPC cooldown after any conversation (120 s).
export const DEFAULT_CONVERSATION_COOLDOWN_MS = 120_000;

/** Character cards in the given language (same order and sprites). */
export function characterDescriptions(lang: Locale = 'ru') {
  return lang === 'en' ? DescriptionsEn : Descriptions;
}

/**
 * Display helpers for worlds whose stored cast cards are Russian (e.g. a world created
 * before the English cast): show the English counterpart of a standard card in EN worlds.
 */
export function localizedCastName(name: string | undefined, lang: Locale = 'ru'): string | undefined {
  if (!name || lang !== 'en') return name;
  const i = Descriptions.findIndex((d) => d.name === name);
  return i >= 0 ? DescriptionsEn[i].name : name;
}

export function localizedCastDescription(
  description: string | undefined,
  lang: Locale = 'ru',
): string | undefined {
  if (!description || lang !== 'en') return description;
  const i = Descriptions.findIndex((d) => d.identity === description || d.plan === description);
  if (i < 0) return description;
  return description === Descriptions[i].plan ? DescriptionsEn[i].plan : DescriptionsEn[i].identity;
}

/** Return the personal cooldown for an NPC by name, or the default. */
export function conversationCooldownMsForName(name: string | undefined): number {
  const entry =
    Descriptions.find((d) => d.name === name) ?? DescriptionsEn.find((d) => d.name === name);
  return entry?.conversationCooldownMs ?? DEFAULT_CONVERSATION_COOLDOWN_MS;
}

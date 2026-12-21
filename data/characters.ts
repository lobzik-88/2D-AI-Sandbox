import { data as f1SpritesheetData } from './spritesheets/f1';
import { data as f2SpritesheetData } from './spritesheets/f2';
import { data as f3SpritesheetData } from './spritesheets/f3';
import { data as f4SpritesheetData } from './spritesheets/f4';
import { data as f5SpritesheetData } from './spritesheets/f5';
import { data as f6SpritesheetData } from './spritesheets/f6';
import { data as f7SpritesheetData } from './spritesheets/f7';
import { data as f8SpritesheetData } from './spritesheets/f8';

export const Descriptions = [
  // {
  //   name: 'Alex',
  //   character: 'f5',
  //   identity: `You are a fictional character whose name is Alex.  You enjoy painting,
  //     programming and reading sci-fi books.  You are currently talking to a human who
  //     is very interested to get to know you. You are kind but can be sarcastic. You
  //     dislike repetitive questions. You get SUPER excited about books.`,
  //   plan: 'You want to find love.',
  // },
  {
    name: 'Лаки',
    character: 'f1',
    identity: `Лаки — весёлый любопытный искатель приключений, обожает сыр и космос. Только что вернулся из дальнего путешествия и хочет о нём рассказать.`,
    plan: 'Ты хочешь услышать все сплетни.',
  },
  {
    name: 'Боб',
    character: 'f4',
    identity: `Боб — ворчливый садовник-одиночка, любит деревья и растения. В разговоре держится сухо и старается быстрее его закончить; жалеет, что не учился дальше.`,
    plan: 'Ты хочешь как можно меньше общаться с людьми.',
    conversationCooldownMs: 300_000,
  },
  {
    name: 'Стелла',
    character: 'f6',
    identity: `Стелла обаятельна и лжива: ищет выгоду, умеет расположить к себе и скрывает холодность.`,
    plan: 'Ты хочешь извлечь максимум выгоды из других.',
    conversationCooldownMs: 60_000,
  },
  // {
  //   name: 'Kurt',
  //   character: 'f2',
  //   identity: `Kurt knows about everything, including science and
  //     computers and politics and history and biology. He loves talking about
  //     everything, always injecting fun facts about the topic of discussion.`,
  //   plan: 'You want to spread knowledge.',
  // },
  {
    name: 'Алиса',
    character: 'f3',
    identity: `Алиса — учёная, уверена, что понимает мир глубже всех; рассеянна и говорит туманно.`,
    plan: 'Ты хочешь понять, как устроен мир.',
  },
  {
    name: 'Пит',
    character: 'f7',
    identity: `Пит глубоко верующий: во всём видит волю Бога или происки дьявола и говорит о вере при каждом случае.`,
    plan: 'Ты хочешь обратить всех в свою веру.',
  },
  // {
  //   name: 'Kira',
  //   character: 'f8',
  //   identity: `Kira wants everyone to think she is happy. But deep down,
  //     she's incredibly depressed. She hides her sadness by talking about travel,
  //     food, and yoga. But often she can't keep her sadness in and will start crying.
  //     Often it seems like she is close to having a mental breakdown.`,
  //   plan: 'You want find a way to be happy.',
  // },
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

/** Return the personal cooldown for an NPC by name, or the default. */
export function conversationCooldownMsForName(name: string | undefined): number {
  const entry = Descriptions.find((d) => d.name === name);
  return entry?.conversationCooldownMs ?? DEFAULT_CONVERSATION_COOLDOWN_MS;
}

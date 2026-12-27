import { ObjectType, v } from 'convex/values';
import { capsuleDataValidator } from './crafting';
import {
  constructionSiteValidator,
  createTownHallSite,
  type ConstructionSite,
} from './construction';
import { councilStateValidator, emptyCouncil, type CouncilState } from './council';
import { votingStateValidator, emptyVoting, type VotingState } from './voting';
import { newsItemValidator, type NewsItem } from './news';
import { landValidator, defaultLands, type Land } from './lands';
import { mechanicIdValidator, mechanicsFromVoting, mergeMechanics, type MechanicId } from './mechanics';
import {
  mechanicCycleValidator,
  emptyMechanicCycle,
  type MechanicCycleState,
  MECHANIC_STAGE_POOL,
} from './mechanicCycle';
import { millStateValidator, emptyMillState, type MillState } from './mill';
import { type FishingSpotsState } from './fishing';
import { ensurePrivateGardenPlots, pruneRetiredGardenPlots } from './house';
import { ensureAppleTrees, type AppleTreeState } from './apples';
import { Conversation, serializedConversation } from './conversation';
import { Player, serializedPlayer } from './player';
import { Agent, serializedAgent } from './agent';
import { GameId, parseGameId, playerId } from './ids';
import { parseMap } from '../util/object';
import { point } from '../util/types';
import type { Locale } from '../i18n';

export const historicalLocations = v.array(
  v.object({
    playerId,
    location: v.bytes(),
  }),
);

export const serializedWorldItem = {
  id: v.string(),
  type: v.string(),
  position: point,
  count: v.optional(v.number()),
  capsule: v.optional(capsuleDataValidator),
};
export type SerializedWorldItem = ObjectType<typeof serializedWorldItem>;

export const serializedWorldObject = {
  id: v.string(),
  kind: v.string(),
  position: point,
};
export type SerializedWorldObject = ObjectType<typeof serializedWorldObject>;

export const serializedShop = {
  id: v.string(),
  name: v.string(),
  zoneId: v.optional(v.string()),
  position: point,
  stock: v.array(v.object({ itemType: v.string(), count: v.number() })),
};
export type SerializedShop = ObjectType<typeof serializedShop>;

export const serializedPlot = {
  id: v.string(),
  x: v.number(),
  y: v.number(),
  plantedAt: v.optional(v.number()),
  readyAt: v.optional(v.number()),
  /** Культура на грядке (нет — пшеница, старые грядки/посадки). */
  crop: v.optional(v.union(v.literal('wheat'), v.literal('flax'))),
  /** Владелец личной грядки дома (нет — общая грядка огорода). */
  ownerId: v.optional(v.string()),
  landId: v.optional(v.string()),
};
export type SerializedPlot = ObjectType<typeof serializedPlot>;

export const serializedNode = {
  id: v.string(),
  kind: v.string(),
  x: v.number(),
  y: v.number(),
  depletedUntil: v.optional(v.number()),
};
export type SerializedNode = ObjectType<typeof serializedNode>;

export const serializedAppleTree = {
  id: v.string(),
  x: v.number(),
  y: v.number(),
  apples: v.number(),
  /** Когда вырастет следующее яблоко; нет — дерево полно или таймер ещё не запущен. */
  nextAppleAt: v.optional(v.number()),
  /** Владелец личной яблони; нет — публичная яблоня. */
  ownerId: v.optional(v.string()),
  landId: v.optional(v.string()),
};
export type SerializedAppleTree = ObjectType<typeof serializedAppleTree>;

export const serializedNote = {
  id: v.string(),
  authorId: v.string(),
  authorName: v.string(),
  text: v.string(),
  createdAt: v.number(),
};
export type SerializedNote = ObjectType<typeof serializedNote>;

const tradeOffer = v.object({ items: v.array(v.object({ itemType: v.string(), count: v.number() })), gold: v.number() });

export const serializedTrade = {
  id: v.string(),
  aId: v.string(),
  bId: v.string(),
  aOffer: tradeOffer,
  bOffer: tradeOffer,
  aConfirmed: v.boolean(),
  bConfirmed: v.boolean(),
  created: v.number(),
  kind: v.optional(v.string()),
};
export type SerializedTrade = ObjectType<typeof serializedTrade>;

export const serializedTradeInvite = {
  id: v.string(),
  fromId: v.string(),
  toId: v.string(),
  kind: v.string(),
  created: v.number(),
  acceptedAt: v.optional(v.number()),
};
export type SerializedTradeInvite = ObjectType<typeof serializedTradeInvite>;

export const fishingSpotsValidator = v.record(
  v.string(),
  v.object({
    streak: v.number(),
    lastCatchAt: v.number(),
    cooldownUntil: v.optional(v.number()),
  }),
);

export const serializedWorld = {
  nextId: v.number(),
  conversations: v.array(v.object(serializedConversation)),
  players: v.array(v.object(serializedPlayer)),
  agents: v.array(v.object(serializedAgent)),
  historicalLocations: v.optional(historicalLocations),
  items: v.optional(v.array(v.object(serializedWorldItem))),
  objects: v.optional(v.array(v.object(serializedWorldObject))),
  shops: v.optional(v.array(v.object(serializedShop))),
  plots: v.optional(v.array(v.object(serializedPlot))),
  nodes: v.optional(v.array(v.object(serializedNode))),
  /** Яблони: публичная + личные у завершённых домов; старые миры получают при загрузке. */
  appleTrees: v.optional(v.array(v.object(serializedAppleTree))),
  trades: v.optional(v.array(v.object(serializedTrade))),
  tradeInvites: v.optional(v.array(v.object(serializedTradeInvite))),
  notes: v.optional(v.array(v.object(serializedNote))),
  /** Стройки/здания. Если поле не задано (старый мир) — создаётся стройка ратуши. */
  constructions: v.optional(v.array(constructionSiteValidator)),
  /** Городской совет и казна. Если поля нет (старый мир) — пустая казна. */
  council: v.optional(councilStateValidator),
  /** Голосования жителей. Если поля нет (старый мир) — выключены. */
  voting: v.optional(votingStateValidator),
  /** Название города, выбранное голосованием (пока не выбрано — поля нет). */
  cityName: v.optional(v.string()),
  /** Городские новости у ратуши (новые в конце; старые миры получают []). */
  news: v.optional(v.array(newsItemValidator)),
  /** Участки земли с домами. Пустой массив, пока механика lands не открыта голосованием. */
  lands: v.optional(v.array(landValidator)),
  /** Механики, открытые победившими проектными голосованиями (старые миры выводят из voting). */
  unlockedMechanics: v.optional(v.array(mechanicIdValidator)),
  /** Цикл механик (этапы: доски → мельница → участки). Старые миры мигрируют на active. */
  mechanicCycle: v.optional(mechanicCycleValidator),
  /** Состояние мельницы. Если поля нет (старый мир) — пустая мельница. */
  mill: v.optional(millStateValidator),
  /** КД рыбных мест (spotId → серия/КД). Старые миры получают {}. */
  fishingSpots: v.optional(fishingSpotsValidator),
  /** Язык мира ('ru' | 'en'). Старые миры без поля считаются русскими. */
  locale: v.optional(v.union(v.literal('ru'), v.literal('en'))),
};
export type SerializedWorld = ObjectType<typeof serializedWorld>;

export class World {
  nextId: number;
  conversations: Map<GameId<'conversations'>, Conversation>;
  players: Map<GameId<'players'>, Player>;
  agents: Map<GameId<'agents'>, Agent>;
  historicalLocations?: Map<GameId<'players'>, ArrayBuffer>;
  items: SerializedWorldItem[];
  objects: SerializedWorldObject[];
  shops: SerializedShop[];
  plots: SerializedPlot[];
  nodes: SerializedNode[];
  appleTrees: AppleTreeState[];
  trades: SerializedTrade[];
  tradeInvites: SerializedTradeInvite[];
  notes: SerializedNote[];
  constructions: ConstructionSite[];
  council: CouncilState;
  voting: VotingState;
  cityName?: string;
  news: NewsItem[];
  lands: Land[];
  unlockedMechanics: MechanicId[];
  mechanicCycle: MechanicCycleState;
  mill: MillState;
  fishingSpots: FishingSpotsState;
  locale: Locale;

  constructor(serialized: SerializedWorld) {
    const { nextId, historicalLocations } = serialized;

    this.nextId = nextId;
    this.conversations = parseMap(serialized.conversations, Conversation, (c) => c.id);
    this.players = parseMap(serialized.players, Player, (p) => p.id);
    this.agents = parseMap(serialized.agents, Agent, (a) => a.id);
    this.items = serialized.items ?? [];
    this.objects = serialized.objects ?? [];
    this.shops = serialized.shops ?? [];
    this.plots = serialized.plots ?? [];
    this.nodes = serialized.nodes ?? [];
    this.fishingSpots = (serialized.fishingSpots ?? {}) as FishingSpotsState;
    // Миры до появления поля locale хранят русский контент.
    this.locale = serialized.locale === 'en' ? 'en' : 'ru';
    this.trades = serialized.trades ?? [];
    this.tradeInvites = serialized.tradeInvites ?? [];
    this.notes = serialized.notes ?? [];
    // Старые миры без поля constructions получают стройплощадку ратуши при загрузке (без вайпа).
    this.constructions = serialized.constructions ?? [createTownHallSite()];
    this.council = serialized.council ?? emptyCouncil();
    this.voting = serialized.voting ?? emptyVoting();
    this.cityName = serialized.cityName;
    this.news = serialized.news ?? [];
    this.unlockedMechanics = mergeMechanics(
      serialized.unlockedMechanics ?? [],
      mechanicsFromVoting(this.voting),
    );
    const storedLands = serialized.lands ?? [];
    this.lands =
      storedLands.length > 0
        ? storedLands
        : this.unlockedMechanics.includes('lands')
          ? defaultLands()
          : [];
    // Завершённые дома получают 2 личные грядки и личную яблоню; устаревшие третьи грядки убираем.
    pruneRetiredGardenPlots(this);
    ensurePrivateGardenPlots(this);
    this.appleTrees = (serialized.appleTrees ?? []) as AppleTreeState[];
    ensureAppleTrees(this);

    // --- mechanicCycle: мигрируй из unlockedMechanics, если поля нет ---
    this.mechanicCycle = serialized.mechanicCycle
      ? { ...serialized.mechanicCycle }
      : initialMechanicCycle(this.unlockedMechanics);

    // --- mill: lazy-init из serialized или пустое состояние ---
    this.mill = serialized.mill ?? emptyMillState();

    if (historicalLocations) {
      this.historicalLocations = new Map();
      for (const { playerId, location } of historicalLocations) {
        this.historicalLocations.set(parseGameId('players', playerId), location);
      }
    }
  }

  playerConversation(player: Player): Conversation | undefined {
    return [...this.conversations.values()].find((c) => c.participants.has(player.id));
  }

  serialize(): SerializedWorld {
    return {
      nextId: this.nextId,
      conversations: [...this.conversations.values()].map((c) => c.serialize()),
      players: [...this.players.values()].map((p) => p.serialize()),
      agents: [...this.agents.values()].map((a) => a.serialize()),
      historicalLocations:
        this.historicalLocations &&
        [...this.historicalLocations.entries()].map(([playerId, location]) => ({
          playerId,
          location,
        })),
      items: this.items,
      objects: this.objects,
      shops: this.shops,
      plots: this.plots,
      nodes: this.nodes,
      appleTrees: this.appleTrees,
      trades: this.trades,
      tradeInvites: this.tradeInvites,
      notes: this.notes,
      constructions: this.constructions,
      council: this.council,
      voting: this.voting,
      ...(this.cityName !== undefined ? { cityName: this.cityName } : {}),
      news: this.news,
      lands: this.lands,
      unlockedMechanics: this.unlockedMechanics,
      mechanicCycle: this.mechanicCycle,
      mill: this.mill,
      fishingSpots: this.fishingSpots,
      locale: this.locale,
    };
  }
}

/**
 * Вычислить начальное состояние mechanicCycle по unlockedMechanics.
 *
 * Если unlockedMechanics содержит механику из MECHANIC_STAGE_POOL,
 * делаем её активной (миграция старых миров). Иначе — пустой цикл.
 */
export function initialMechanicCycle(
  unlockedMechanics: readonly string[] | undefined,
): MechanicCycleState {
  const done = new Set<string>(unlockedMechanics ?? []);
  for (const id of MECHANIC_STAGE_POOL) {
    if (done.has(id)) {
      return { active: id as MechanicCycleState['active'], completed: [] };
    }
  }
  return emptyMechanicCycle();
}

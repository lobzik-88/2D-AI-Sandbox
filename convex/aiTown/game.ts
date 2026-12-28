import { Infer, v } from 'convex/values';
import { withLocale } from '../i18n';
import { st } from '../i18n/server';
import { Doc, Id } from '../_generated/dataModel';
import {
  ActionCtx,
  DatabaseReader,
  MutationCtx,
  internalMutation,
  internalQuery,
} from '../_generated/server';
import { World, serializedWorld } from './world';
import { WorldMap, serializedWorldMap } from './worldMap';
import { PlayerDescription, serializedPlayerDescription } from './playerDescription';
import { Location, locationFields, playerLocation } from './location';
import { runAgentOperation } from './agent';
import { GameId, IdTypes, allocGameId, parseGameId } from './ids';
import { InputArgs, InputNames, inputs } from './inputs';
import { pruneTrades, pruneInvites, TRADE_DISTANCE, TRADE_EXPIRE_MS, emptyOffer } from './trading';
import { advanceConstructions } from './construction';
import { isTownHallCompleted } from './board';
import { autoAdvanceVoting, autoStartCityNameVote } from './voting';
import { MECHANIC_LABELS, mechanicsFromVoting, mergeMechanics } from './mechanics';
import { defaultLands } from './lands';
import { advanceMill, repairMill } from './mill';
import {
  advanceMechanicCycle,
  computeTickMetrics,
  processBallotResult,
} from './mechanicCycleTick';
import { ensurePrivateGardenPlots, pruneRetiredGardenPlots } from './house';
import { advanceAppleTrees, ensureAppleTrees } from './apples';
import { appendNews, cityNameVoteStartedNewsText, createNewsItem, mechanicUnlockedNewsText, millRestoredNewsText, townHallCompletedNewsText, formatMoscowDateTime } from './news';
import { movePlayer, stopPlayer, blocked } from './movement';
import {
  socialWorkSitesForMechanic,
  createSocialWorkSite,
  createMillRestoreSite,
  applyTreasuryPayment,
} from './socialWorks';
import { distance } from '../util/geometry';
import { recordEvent, eventJson } from './events';
import {
  AbstractGame,
  EngineUpdate,
  applyEngineUpdate,
  engineUpdate,
  loadEngine,
} from '../engine/abstractGame';
import { internal } from '../_generated/api';
import { HistoricalObject } from '../engine/historicalObject';
import { AgentDescription, serializedAgentDescription } from './agentDescription';
import { parseMap, serializeMap } from '../util/object';
import { accountLoginFromToken, accountProfilesEqual, profileFromPlayer } from './account';

const gameState = v.object({
  world: v.object(serializedWorld),
  playerDescriptions: v.array(v.object(serializedPlayerDescription)),
  agentDescriptions: v.array(v.object(serializedAgentDescription)),
  worldMap: v.object(serializedWorldMap),
});
type GameState = Infer<typeof gameState>;

const gameStateDiff = v.object({
  world: v.object(serializedWorld),
  playerDescriptions: v.optional(v.array(v.object(serializedPlayerDescription))),
  agentDescriptions: v.optional(v.array(v.object(serializedAgentDescription))),
  worldMap: v.optional(v.object(serializedWorldMap)),
  agentOperations: v.array(v.object({ name: v.string(), args: v.any() })),
  events: v.optional(v.array(v.object({ t: v.number(), actor: v.string(), kind: v.string(), payload: v.string() }))),
});
type GameStateDiff = Infer<typeof gameStateDiff>;

export class Game extends AbstractGame {
  tickDuration = 16;
  stepDuration = 1000;
  maxTicksPerStep = 160;
  maxInputsPerStep = 32;

  world: World;

  historicalLocations: Map<GameId<'players'>, HistoricalObject<Location>>;

  descriptionsModified: boolean;
  worldMap: WorldMap;
  playerDescriptions: Map<GameId<'players'>, PlayerDescription>;
  agentDescriptions: Map<GameId<'agents'>, AgentDescription>;

  pendingOperations: Array<{ name: string; args: any }> = [];

  pendingEvents: Array<{ t: number; actor: string; kind: string; payload: string }> = [];

  numPathfinds: number;

  constructor(
    engine: Doc<'engines'>,
    public worldId: Id<'worlds'>,
    state: GameState,
  ) {
    super(engine);

    this.world = new World(state.world);
    delete this.world.historicalLocations;

    this.descriptionsModified = false;
    this.worldMap = new WorldMap(state.worldMap);
    this.agentDescriptions = parseMap(state.agentDescriptions, AgentDescription, (a) => a.agentId);
    this.playerDescriptions = parseMap(
      state.playerDescriptions,
      PlayerDescription,
      (p) => p.playerId,
    );

    this.historicalLocations = new Map();

    this.numPathfinds = 0;
  }

  static async load(
    db: DatabaseReader,
    worldId: Id<'worlds'>,
    generationNumber: number,
  ): Promise<{ engine: Doc<'engines'>; gameState: GameState }> {
    const worldDoc = await db.get(worldId);
    if (!worldDoc) {
      throw new Error(`No world found with id ${worldId}`);
    }
    const worldStatus = await db
      .query('worldStatus')
      .withIndex('worldId', (q) => q.eq('worldId', worldId))
      .unique();
    if (!worldStatus) {
      throw new Error(`No engine found for world ${worldId}`);
    }
    const engine = await loadEngine(db, worldStatus.engineId, generationNumber);
    const playerDescriptionsDocs = await db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', worldId))
      .collect();
    const agentDescriptionsDocs = await db
      .query('agentDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', worldId))
      .collect();
    const worldMapDoc = await db
      .query('maps')
      .withIndex('worldId', (q) => q.eq('worldId', worldId))
      .unique();
    if (!worldMapDoc) {
      throw new Error(`No map found for world ${worldId}`);
    }
    // Discard the system fields and historicalLocations from the world state.
    const { _id, _creationTime, historicalLocations: _, ...world } = worldDoc;
    const playerDescriptions = playerDescriptionsDocs
      // Discard player descriptions for players that no longer exist.
      .filter((d) => !!world.players.find((p) => p.id === d.playerId))
      .map(({ _id, _creationTime, worldId: _, ...doc }) => doc);
    const agentDescriptions = agentDescriptionsDocs
      .filter((a) => !!world.agents.find((p) => p.id === a.agentId))
      .map(({ _id, _creationTime, worldId: _, ...doc }) => doc);
    const {
      _id: _mapId,
      _creationTime: _mapCreationTime,
      worldId: _mapWorldId,
      ...worldMap
    } = worldMapDoc;
    return {
      engine,
      gameState: {
        world,
        playerDescriptions,
        agentDescriptions,
        worldMap,
      },
    };
  }

  allocId<T extends IdTypes>(idType: T): GameId<T> {
    const id = allocGameId(idType, this.world.nextId);
    this.world.nextId += 1;
    return id;
  }

  scheduleOperation(name: string, args: unknown) {
    this.pendingOperations.push({ name, args });
  }

  logEvent(t: number, actor: string, kind: string, payload: unknown) {
    this.pendingEvents.push({ t, actor, kind, payload: eventJson(payload) });
  }

  handleInput<Name extends InputNames>(now: number, name: Name, args: InputArgs<Name>) {
    const handler = inputs[name]?.handler;
    if (!handler) {
      throw new Error(`Invalid input: ${name}`);
    }
    // Any input that names a human player counts as activity, so the human
    // is not dropped by the idle timer while walking, typing or chatting.
    const playerId = (args as { playerId?: GameId<'players'> }).playerId;
    if (playerId) {
      const player = this.world.players.get(parseGameId('players', playerId));
      if (player?.human) {
        player.lastInput = now;
      }
    }
    const actor = String((args as { playerId?: string }).playerId ?? 'system');
    try {
      const result = withLocale(this.world.locale, () => handler(this, now, args as any));
      this.logEvent(now, actor, 'input', { name, args, ok: true });
      return result;
    } catch (e: any) {
      this.logEvent(now, actor, 'input', { name, args, ok: false, error: String(e?.message ?? e) });
      throw e;
    }
  }

  beginStep(_now: number) {
    // Store the current location of all players in the history tracking buffer.
    this.historicalLocations.clear();
    for (const player of this.world.players.values()) {
      this.historicalLocations.set(
        player.id,
        new HistoricalObject(locationFields, playerLocation(player)),
      );
      player.pathfindsThisStep = 0;
    }
    this.numPathfinds = 0;
  }

  tick(now: number) {
    // Все тексты тика (activity, новости, бюллетени) — на языке мира.
    withLocale(this.world.locale, () => this.tickWorld(now));
  }

  tickWorld(now: number) {
    const townHallWasCompleted = isTownHallCompleted(this.world.constructions);
    advanceConstructions(this.world.constructions, now);
    // Дом достроился — его личные грядки и яблоня появляются в мире (идемпотентно).
    pruneRetiredGardenPlots(this.world);
    ensurePrivateGardenPlots(this.world);
    ensureAppleTrees(this.world);
    advanceAppleTrees(this.world.appleTrees, now);

    // === Social works: add sites for unlocked mechanics ===
    const checkAndAddSites = (mechanic: 'boards') => {
      if (!this.world.unlockedMechanics.includes(mechanic)) return;
      const sitesDef = socialWorkSitesForMechanic('boards');
      const existingIds = new Set(this.world.constructions.map((s) => s.id));
      for (const def of sitesDef) {
        if (!existingIds.has(def.id)) {
          this.world.constructions.push(createSocialWorkSite(def));
        }
      }
    };
    const checkAndAddMillSites = (mechanic: 'mill') => {
      if (!this.world.unlockedMechanics.includes(mechanic)) return;
      const sitesDef = socialWorkSitesForMechanic('mill');
      const existingIds = new Set(this.world.constructions.map((s) => s.id));
      for (const def of sitesDef) {
        if (!existingIds.has(def.id)) {
          this.world.constructions.push(createSocialWorkSite(def));
        }
      }
    };
    checkAndAddSites('boards');
    checkAndAddMillSites('mill');

    // === Social works: mill restoration site when mill is broken ===
    if (this.world.mill?.brokenAt != null) {
      const brokenAt = this.world.mill.brokenAt;
      const existingRestore = this.world.constructions.find(
        (s) =>
          s.id.startsWith('mill_restore_') &&
          s.kind === 'mill' &&
          s.status === 'building',
      );
      if (!existingRestore) {
        this.world.constructions.push(createMillRestoreSite(now));
      }
    }

    // === Social works: treasury funding for incomplete sites ===
    for (const site of this.world.constructions) {
      if (site.status !== 'building') continue;
      if (site.kind !== 'board' && site.kind !== 'mill') continue;
      const result = applyTreasuryPayment(site, this.world.council.gold, now);
      if (result.spentGold > 0) {
        this.world.council.gold = result.remainingCouncilGold;
        this.logEvent(now, 'treasury', 'treasury_social_work', {
          siteId: site.id,
          amount: result.spentGold,
        });
      }
    }

    // === Social works: completion hooks ===
    const socialBoardSites = this.world.constructions.filter(
      (s) => s.kind === 'board' && (s.id === 'social_board_west' || s.id === 'social_board_south'),
    );
    const allBoardsComplete =
      socialBoardSites.length === 2 &&
      socialBoardSites.every((s) => s.status === 'completed');
    if (
      allBoardsComplete &&
      this.world.mechanicCycle.boardsBuiltAt === undefined
    ) {
      this.world.mechanicCycle.boardsBuiltAt = now;
      const created = createNewsItem({
        text: st('Жители завершили общественные стройки: доски объявлений доступны ({when}).', { when: formatMoscowDateTime(now) }),
        now,
        id: `news:social_work:boards:${now}`,
      });
      if (created.ok) {
        this.world.news = appendNews(this.world.news ?? [], created.item);
        this.logEvent(now, 'system', 'social_work_completed', { kind: 'boards' });
      }
    }

    const millSite = this.world.constructions.find(
      (s) => s.id === 'social_mill',
    );
    if (millSite && millSite.status === 'completed' && this.world.mill.restoredAt === undefined) {
      this.world.mill.restoredAt = now;
      const created = createNewsItem({
        text: millRestoredNewsText(millSite.contributions, now),
        now,
        id: `news:social_work:mill:${now}`,
      });
      if (created.ok) {
        this.world.news = appendNews(this.world.news ?? [], created.item);
        this.logEvent(now, 'system', 'social_work_completed', { kind: 'mill' });
      }
    }

    // === Social works: complete mill restoration from a mill_restore_* site ===
    if (this.world.mill?.brokenAt != null) {
      const brokenAt = this.world.mill.brokenAt;
      const completedRestore = this.world.constructions.find(
        (s) =>
          s.id.startsWith('mill_restore_') &&
          s.kind === 'mill' &&
          s.status === 'completed' &&
          parseInt(s.id.slice('mill_restore_'.length), 10) >= brokenAt,
      );
      if (completedRestore) {
        this.world.mill = repairMill(this.world.mill, now);
        const created = createNewsItem({
          text: millRestoredNewsText(completedRestore.contributions, now),
          now,
          id: `news:mill_restored:${now}`,
        });
        if (created.ok) {
          this.world.news = appendNews(this.world.news ?? [], created.item);
          this.logEvent(now, 'system', 'social_work_completed', {
            kind: 'mill',
            siteId: completedRestore.id,
          });
        }
      }
    }

    // Мельница: перемалываем пары семян в муку на каждом тике (пауза-friendly).
    this.world.mill = advanceMill(this.world.mill, now);

    if (!townHallWasCompleted && isTownHallCompleted(this.world.constructions)) {
      const hall = this.world.constructions.find((s) => s.id === 'town_hall');
      if (hall) {
        const created = createNewsItem({
          text: townHallCompletedNewsText(hall.contributions, now),
          now,
          id: `news:town_hall:${now}`,
        });
        if (created.ok) {
          this.world.news = appendNews(this.world.news ?? [], created.item);
          this.logEvent(now, 'system', 'town_hall_news', {
            newsId: created.item.id,
            text: created.item.text,
          });
        }
      }
    }
    // Голосование за название города стартует само после постройки ратуши
    // (и догоняет уже построенную ратушу, если голосования ещё не было).
    const cityVoteStart = autoStartCityNameVote({
      voting: this.world.voting,
      townHallCompleted: isTownHallCompleted(this.world.constructions),
      cityName: this.world.cityName,
      now,
    });
    if (cityVoteStart) {
      this.world.voting = cityVoteStart.voting;
      const created = createNewsItem({
        text: cityNameVoteStartedNewsText(
          now,
          cityVoteStart.ballot.endsAt,
          cityVoteStart.ballot.options.length,
        ),
        now,
        id: `news:city_name_vote:${now}`,
      });
      if (created.ok) {
        this.world.news = appendNews(this.world.news ?? [], created.item);
      }
      this.logEvent(now, 'system', 'vote_started', {
        ballotId: cityVoteStart.ballot.id,
        kind: cityVoteStart.ballot.kind,
        options: cityVoteStart.ballot.options.length,
        endsAt: cityVoteStart.ballot.endsAt ?? null,
        newsId: created.ok ? created.item.id : null,
      });
    }
    // Голосование: авто-закрытие по явке всех жителей или по таймеру.
    const voteAdvance = autoAdvanceVoting(this.world.voting, now, [...this.world.players.keys()]);
    if (voteAdvance.changed) {
      this.world.voting = voteAdvance.voting;
      if (voteAdvance.winner && voteAdvance.voting.ballot?.kind === 'city_name') {
        this.world.cityName = voteAdvance.winner.label;
      }
      const unlocked = mergeMechanics(
        this.world.unlockedMechanics,
        mechanicsFromVoting(this.world.voting),
      );
      if (unlocked.length !== this.world.unlockedMechanics.length) {
        const newlyUnlocked = unlocked.filter((m) => !this.world.unlockedMechanics.includes(m));
        this.world.unlockedMechanics = unlocked;
        if (unlocked.includes('lands') && this.world.lands.length === 0) {
          this.world.lands = defaultLands();
        }
        this.logEvent(now, 'system', 'mechanic_unlock', { unlockedMechanics: unlocked });
        // Победившее голосование за механику автоматически публикует новость в ратуше.
        let news = this.world.news ?? [];
        for (const mech of newlyUnlocked) {
          const text = mechanicUnlockedNewsText(
            mech,
            now,
            this.world.voting.ballot?.kind === 'project' ? voteAdvance.winner?.label : undefined,
          );
          if (!text) continue;
          const created = createNewsItem({
            text,
            now,
            id: `news:mechanic:${mech}:${now}`,
          });
          if (created.ok) {
            news = appendNews(news, created.item);
            this.logEvent(now, 'system', 'mechanic_news', {
              newsId: created.item.id,
              mechanic: mech,
              text: created.item.text,
            });
          }
        }
        this.world.news = news;
      }
      this.logEvent(now, 'system', 'vote_update', {
        reason: voteAdvance.reason,
        round: voteAdvance.voting.ballot?.round ?? 1,
        runoff: voteAdvance.runoff ?? false,
        winner: voteAdvance.winner ?? null,
        cityName: this.world.cityName ?? null,
        unlockedMechanics: this.world.unlockedMechanics,
      });
    }

    // === Mechanic cycle (das-172): project ballot winner + every-tick advancement ===
    if (
      voteAdvance.changed &&
      voteAdvance.winner &&
      this.world.voting.ballot?.kind === 'project'
    ) {
      const processed = processBallotResult(this.world, now);
      this.world.mechanicCycle = processed.mechanicCycle;
    }
    const cycleAdvance = advanceMechanicCycle(
      this.world,
      computeTickMetrics(this.world),
      now,
    );
    this.world.mechanicCycle = cycleAdvance.mechanicCycle;
    if (cycleAdvance.ballot) {
      this.world.voting = {
        enabled: true,
        ballot: cycleAdvance.ballot,
        ...(this.world.voting.previous != null
          ? { previous: this.world.voting.previous }
          : {}),
      };
    }
    const activeMechanic = cycleAdvance.mechanicCycle.active;
    if (activeMechanic && !this.world.unlockedMechanics.includes(activeMechanic)) {
      this.world.unlockedMechanics = mergeMechanics(this.world.unlockedMechanics, [
        activeMechanic,
      ]);
      if (activeMechanic === 'lands' && this.world.lands.length === 0) {
        this.world.lands = defaultLands();
      }
      this.logEvent(now, 'system', 'mechanic_unlock', {
        unlockedMechanics: this.world.unlockedMechanics,
      });
      const text =
        cycleAdvance.newsText ??
        mechanicUnlockedNewsText(activeMechanic, now, MECHANIC_LABELS[activeMechanic]);
      if (text) {
        const created = createNewsItem({
          text,
          now,
          id: `news:mechanic:${activeMechanic}:${now}`,
        });
        if (created.ok) {
          this.world.news = appendNews(this.world.news ?? [], created.item);
          this.logEvent(now, 'system', 'mechanic_news', {
            newsId: created.item.id,
            mechanic: activeMechanic,
            text: created.item.text,
          });
        }
      }
    } else if (cycleAdvance.newsText && cycleAdvance.ballot) {
      const created = createNewsItem({
        text: cycleAdvance.newsText,
        now,
        id: `news:mechanic-vote:${now}`,
      });
      if (created.ok) {
        this.world.news = appendNews(this.world.news ?? [], created.item);
        this.logEvent(now, 'system', 'mechanic_news', {
          newsId: created.item.id,
          mechanic: null,
          text: created.item.text,
        });
      }
    }
    const positions = new Map<string, { x: number; y: number }>();
    for (const p of this.world.players.values()) positions.set(p.id, p.position);
    const aliveTrades = pruneTrades(this.world.trades, positions);
    // Deals that drag on expire: 60s to agree + 30s last-call countdown.
    {
      const keep: any[] = [];
      for (const tr of (aliveTrades ?? []) as any[]) {
        if (typeof tr.created === 'number' && now - tr.created > TRADE_EXPIRE_MS) {
          this.logEvent(now, tr.aId, 'trade_expired', {
            tradeId: tr.id,
            aId: tr.aId,
            bId: tr.bId,
            ageMs: now - tr.created,
          });
        } else {
          keep.push(tr);
        }
      }
      this.world.trades = keep;
    }

    // Gift trades: the receiver always consents (the invite was accepted; empty side is fine —
    // deterministic accept). setTradeOffer resets confirmations, so re-assert it every tick.
    for (const tr of (this.world.trades ?? []) as any[]) {
      if ((tr.kind ?? 'trade') !== 'gift') continue;
      const receiver = this.world.players.get(tr.bId);
      if (receiver) {
        tr.bConfirmed = true;
      }
    }

    // Trade invites: expire, walk accepted pairs towards each other, create the trade on meeting.
    {
      const invites: any[] = pruneInvites((this.world.tradeInvites ?? []) as any[], now);
      const nextInvites: any[] = [];
      for (const inv of invites) {
        const a = this.world.players.get(inv.fromId as any);
        const b = this.world.players.get(inv.toId as any);
        if (!a || !b) continue;
        if (inv.acceptedAt != null) {
          if (distance(a.position, b.position) <= TRADE_DISTANCE) {
            const trade = {
              id: 'trade:' + now + ':' + Math.random().toString(36).slice(2, 6),
              aId: inv.fromId,
              bId: inv.toId,
              aOffer: emptyOffer(),
              bOffer: emptyOffer(),
              aConfirmed: false,
              bConfirmed: false,
              created: now,
              kind: (inv.kind ?? 'trade') as 'trade' | 'gift',
            };
            // Gift: the receiver's side is accepted deterministically (для человека тоже:
            // подарок считается принятым после подтверждения приглашения; отменить можно до подтверждения дарителя).
            if ((inv.kind ?? 'trade') === 'gift') {
              (trade as any).bConfirmed = true;
            }
            // Both have met: stop walking so nobody wanders off mid-trade.
            try { stopPlayer(a); } catch { /* ignore */ }
            try { stopPlayer(b); } catch { /* ignore */ }
            this.world.trades = [...(this.world.trades ?? []), trade as any];
            this.logEvent(now, inv.fromId, 'trade_created', { tradeId: trade.id, aId: inv.fromId, bId: inv.toId });
            continue;
          }
          // Walk to a FREE tile next to the partner: the partner's own tile is blocked by the
          // collision check, so targeting it directly made both players stand still forever.
          const freeNeighbor = (partnerPos: { x: number; y: number }, claimantId: any) => {
            const px = Math.floor(partnerPos.x);
            const py = Math.floor(partnerPos.y);
            const cands = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
            for (const [dx, dy] of cands) {
              const tx = px + dx;
              const ty = py + dy;
              if (tx < 0 || ty < 0 || tx >= this.worldMap.width || ty >= this.worldMap.height) continue;
              if (blocked(this, now, { x: tx + 0.5, y: ty + 0.5 }, claimantId)) continue;
              return { x: tx, y: ty };
            }
            return { x: px, y: py };
          };
          const targetA = freeNeighbor(b.position, a.id);
          const targetB = freeNeighbor(a.position, b.id);
          const staleA = !a.pathfinding || Math.abs(a.pathfinding.destination.x - targetA.x) >= 1 || Math.abs(a.pathfinding.destination.y - targetA.y) >= 1;
          const staleB = !b.pathfinding || Math.abs(b.pathfinding.destination.x - targetB.x) >= 1 || Math.abs(b.pathfinding.destination.y - targetB.y) >= 1;
          try {
            if (staleA) movePlayer(this, now, a, targetA);
          } catch { /* try next tick */ }
          try {
            if (staleB) movePlayer(this, now, b, targetB);
          } catch { /* try next tick */ }
        }
        nextInvites.push(inv);
      }
      this.world.tradeInvites = nextInvites as any;
    }

    for (const player of this.world.players.values()) {
      player.tick(this, now);
    }
    for (const player of this.world.players.values()) {
      player.tickPathfinding(this, now);
    }
    for (const player of this.world.players.values()) {
      player.tickQueue(this, now);
    }
    for (const player of this.world.players.values()) {
      player.tickPosition(this, now);
    }
    for (const conversation of this.world.conversations.values()) {
      conversation.tick(this, now);
    }
    for (const agent of this.world.agents.values()) {
      agent.tick(this, now);
    }

    // Save each player's location into the history buffer at the end of
    // each tick.
    for (const player of this.world.players.values()) {
      let historicalObject = this.historicalLocations.get(player.id);
      if (!historicalObject) {
        historicalObject = new HistoricalObject(locationFields, playerLocation(player));
        this.historicalLocations.set(player.id, historicalObject);
      }
      historicalObject.update(now, playerLocation(player));
    }
  }

  async saveStep(ctx: ActionCtx, engineUpdate: EngineUpdate): Promise<void> {
    const diff = this.takeDiff();
    await ctx.runMutation(internal.aiTown.game.saveWorld, {
      engineId: this.engine._id,
      engineUpdate,
      worldId: this.worldId,
      worldDiff: diff,
    });
  }

  takeDiff(): GameStateDiff {
    const historicalLocations = [];
    let bufferSize = 0;
    for (const [id, historicalObject] of this.historicalLocations.entries()) {
      const buffer = historicalObject.pack();
      if (!buffer) {
        continue;
      }
      historicalLocations.push({ playerId: id, location: buffer });
      bufferSize += buffer.byteLength;
    }
    if (bufferSize > 0) {
      console.debug(
        `Packed ${Object.entries(historicalLocations).length} history buffers in ${(
          bufferSize / 1024
        ).toFixed(2)}KiB.`,
      );
    }
    this.historicalLocations.clear();

    const result: GameStateDiff = {
      events: this.pendingEvents,
      world: { ...this.world.serialize(), historicalLocations },
      agentOperations: this.pendingOperations,
    };
    this.pendingEvents = [];
    this.pendingOperations = [];
    if (this.descriptionsModified) {
      result.playerDescriptions = serializeMap(this.playerDescriptions);
      result.agentDescriptions = serializeMap(this.agentDescriptions);
      result.worldMap = this.worldMap.serialize();
      this.descriptionsModified = false;
    }
    return result;
  }

  static async saveDiff(ctx: MutationCtx, worldId: Id<'worlds'>, diff: GameStateDiff) {
    const existingWorld = await ctx.db.get(worldId);
    if (!existingWorld) {
      throw new Error(`No world found with id ${worldId}`);
    }
    const newWorld = diff.world;
    // Синхронизация профилей логин-аккаунтов: инвентарь/экипировка/золото/рецепты/голод
    // сохраняются в playerAccounts, чтобы пережить новый p:id (и уход/бездействие).
    const syncAccountProfile = async (playerDoc: any) => {
      const login = accountLoginFromToken(playerDoc?.human);
      if (!login) return;
      const account = await (ctx.db as any)
        .query('playerAccounts')
        .withIndex('login', (q: any) => q.eq('login', login))
        .unique();
      if (!account) return;
      if (account.sessionToken && account.sessionToken !== playerDoc.human) return;
      const profile = profileFromPlayer(playerDoc);
      const patch: any = {};
      if (!accountProfilesEqual(account.profile, profile)) patch.profile = profile;
      if (account.playerId !== playerDoc.id) patch.playerId = playerDoc.id;
      if (Object.keys(patch).length > 0) {
        patch.updatedAt = Date.now();
        await ctx.db.patch(account._id, patch);
      }
    };
    for (const player of newWorld.players) {
      await syncAccountProfile(player);
    }
    // Archive newly deleted players, conversations, and agents.
    for (const player of existingWorld.players) {
      if (!newWorld.players.some((p) => p.id === player.id)) {
        await syncAccountProfile(player);
        await ctx.db.insert('archivedPlayers', { worldId, ...player });
      }
    }
    for (const conversation of existingWorld.conversations) {
      if (!newWorld.conversations.some((c) => c.id === conversation.id)) {
        const participants = conversation.participants.map((p) => p.playerId);
        const archivedConversation = {
          worldId,
          id: conversation.id,
          created: conversation.created,
          creator: conversation.creator,
          ended: Date.now(),
          lastMessage: conversation.lastMessage,
          numMessages: conversation.numMessages,
          participants,
        };
        await ctx.db.insert('archivedConversations', archivedConversation);
        for (let i = 0; i < participants.length; i++) {
          for (let j = 0; j < participants.length; j++) {
            if (i == j) {
              continue;
            }
            const player1 = participants[i];
            const player2 = participants[j];
            await ctx.db.insert('participatedTogether', {
              worldId,
              conversationId: conversation.id,
              player1,
              player2,
              ended: Date.now(),
            });
          }
        }
      }
    }
    for (const conversation of existingWorld.agents) {
      if (!newWorld.agents.some((a) => a.id === conversation.id)) {
        await ctx.db.insert('archivedAgents', { worldId, ...conversation });
      }
    }
    // Update the world state.
    await ctx.db.replace(worldId, newWorld);

    // Update the larger description tables if they changed.
    const { playerDescriptions, agentDescriptions, worldMap } = diff;
    if (playerDescriptions) {
      for (const description of playerDescriptions) {
        const existing = await ctx.db
          .query('playerDescriptions')
          .withIndex('worldId', (q) =>
            q.eq('worldId', worldId).eq('playerId', description.playerId),
          )
          .unique();
        if (existing) {
          await ctx.db.replace(existing._id, { worldId, ...description });
        } else {
          await ctx.db.insert('playerDescriptions', { worldId, ...description });
        }
      }
    }
    if (agentDescriptions) {
      for (const description of agentDescriptions) {
        const existing = await ctx.db
          .query('agentDescriptions')
          .withIndex('worldId', (q) => q.eq('worldId', worldId).eq('agentId', description.agentId))
          .unique();
        if (existing) {
          await ctx.db.replace(existing._id, { worldId, ...description });
        } else {
          await ctx.db.insert('agentDescriptions', { worldId, ...description });
        }
      }
    }
    if (worldMap) {
      const existing = await ctx.db
        .query('maps')
        .withIndex('worldId', (q) => q.eq('worldId', worldId))
        .unique();
      if (existing) {
        await ctx.db.replace(existing._id, { worldId, ...worldMap });
      } else {
        await ctx.db.insert('maps', { worldId, ...worldMap });
      }
    }
    // Start the desired agent operations.
    for (const operation of diff.agentOperations) {
      await runAgentOperation(ctx, operation.name, operation.args);
    }
    // Persist queued input events.
    for (const ev of diff.events ?? []) {
      await recordEvent(ctx, { worldId, ...ev });
    }
  }
}

export const loadWorld = internalQuery({
  args: {
    worldId: v.id('worlds'),
    generationNumber: v.number(),
  },
  handler: async (ctx, args) => {
    return await Game.load(ctx.db, args.worldId, args.generationNumber);
  },
});

export const saveWorld = internalMutation({
  args: {
    engineId: v.id('engines'),
    engineUpdate,
    worldId: v.id('worlds'),
    worldDiff: gameStateDiff,
  },
  handler: async (ctx, args) => {
    await applyEngineUpdate(ctx, args.engineId, args.engineUpdate);
    await Game.saveDiff(ctx, args.worldId, args.worldDiff);
  },
});

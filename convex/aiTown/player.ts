import { Infer, ObjectType, v } from 'convex/values';
import { Point, Vector, path, point, vector } from '../util/types';
import { GameId, parseGameId } from './ids';
import { playerId } from './ids';
import {
  PATHFINDING_TIMEOUT,
  PATHFINDING_BACKOFF,
  HUMAN_IDLE_TOO_LONG,
  MAX_HUMAN_PLAYERS,
  MAX_PATHFINDS_PER_STEP,
  HUNGER_MAX,
  HUNGER_START,
  HUNGER_STEP_MS,
  HUNGER_LOW,
  HUNGER_SPEED_STEP,
  HUNGER_SPEED_FLOOR,
  STAMINA_STEP_MS,
  REST_HUNGER_MULT,
  REST_STAMINA_MULT,
  CAMPFIRE,
} from '../constants';
import { distance, pointsEqual, pathPosition } from '../util/geometry';
import { Game } from './game';
import { stopPlayer, findRoute, blocked, movePlayer } from './movement';
import { dropFirst } from './playerQueue';
import { inputHandler } from './inputHandler';
import { characters } from '../../data/characters';
import { PlayerDescription } from './playerDescription';
import { addItemsToInventory, Inventory, Equipment, normalizeInventory, CAPSULE_ITEM_TYPE } from './inventory';
import { getItemType, StatName } from './itemTypes';
import { parsePlayerQueue, serializePlayerQueue, type PlayerTask } from './playerQueue';
import { HUMAN_STARTER_INVENTORY, HUMAN_STARTER_GOLD, type StarterItem } from './starterItems';
import { getRecipe, hammerGradeInHand, bakeCraftProgress, capsuleDataValidator, BASE_TIME_SEC, type PendingCraft } from './crafting';
import {
  workDurationMs,
  fishChance,
  gatherYield,
  PLANT_MS,
  WATER_PLOT_MS,
  GROW_MS,
  HARVEST_MS,
  HARVEST_YIELD,
  GATHER_MS,
  COLLECT_WATER_MS,
  NODE_RESPAWN_MS,
  nodeRespawnMs,
  rockBonusChances,
  type WorkKind,
  type FishMessageGroup,
  type NodeKind,
  pickFishMessage,
} from './forage';

export function inCampfireWarmth(pos: { x: number; y: number }): boolean {
  return distance(pos, { x: CAMPFIRE.x + 0.5, y: CAMPFIRE.y + 0.5 }) <= CAMPFIRE.warmRadius;
}

const pathfinding = v.object({
  destination: point,
  started: v.number(),
  state: v.union(
    v.object({
      kind: v.literal('needsPath'),
    }),
    v.object({
      kind: v.literal('waiting'),
      until: v.number(),
    }),
    v.object({
      kind: v.literal('moving'),
      path,
    }),
  ),
});
export type Pathfinding = Infer<typeof pathfinding>;

export const activity = v.object({
  description: v.string(),
  emoji: v.optional(v.string()),
  until: v.number(),
});
export type Activity = Infer<typeof activity>;

function durationFeedback(actualMs: number, baseMs: number): string {
  const sec = (Math.round(actualMs / 10) / 100).toString();
  const delta = actualMs / baseMs;
  const cmp = delta < 0.995 ? 'быстрее обычного' : delta > 1.005 ? 'медленнее обычного' : 'как обычно';
  return `Готово за ${sec} с — ${cmp}`;
}

export const serializedPlayer = {
  id: playerId,
  human: v.optional(v.string()),
  pathfinding: v.optional(pathfinding),
  activity: v.optional(activity),

  // The last time they did something.
  lastInput: v.number(),

  position: point,
  facing: vector,
  speed: v.number(),

  inventory: v.optional(v.array(v.union(v.object({ itemType: v.string(), count: v.number(), capsule: v.optional(capsuleDataValidator) }), v.null()))),
  equipment: v.optional(v.object({
    hat: v.optional(v.string()),
    outfit: v.optional(v.string()),
    sandals: v.optional(v.string()),
    leftHand: v.optional(v.string()),
    rightHand: v.optional(v.string()),
    mittens: v.optional(v.string()),
  })),
  gold: v.optional(v.number()),
  pendingCraft: v.optional(v.object({ recipeId: v.string(), cellIndex: v.number(), startedAt: v.number() })),
  pendingWork: v.optional(v.object({
    kind: v.union(v.literal('plant'), v.literal('water'), v.literal('harvest'), v.literal('collect_water'), v.literal('gather'), v.literal('fish')),
    targetId: v.optional(v.string()),
    tool: v.optional(v.string()),
    startedAt: v.number(),
    until: v.number(),
  })),
  fishByHands: v.optional(v.number()),
  knownRecipes: v.optional(v.array(v.string())),
  queue: v.optional(v.union(v.string(), v.array(v.any()))),
  hunger: v.optional(v.number()),
  hungerAcc: v.optional(v.number()),
  stamina: v.optional(v.number()),
  staminaAcc: v.optional(v.number()),
  lastNeedsAt: v.optional(v.number()),
};
export type SerializedPlayer = ObjectType<typeof serializedPlayer>;

export class Player {
  id: GameId<'players'>;
  human?: string;
  pathfinding?: Pathfinding;
  activity?: Activity;

  lastInput: number;

  position: Point;
  facing: Vector;
  speed: number;

  inventory: Inventory;
  equipment: Equipment;
  gold: number;
  queue: PlayerTask[];
  pendingCraft?: PendingCraft;
  pendingWork?: { kind: WorkKind; targetId?: string; tool?: string; startedAt: number; until: number };
  fishByHands: number;
  knownRecipes: string[];
  hunger: number;
  hungerAcc: number;
  stamina: number;
  staminaAcc: number;
  isResting: boolean;
  lastNeedsAt?: number;

  constructor(serialized: SerializedPlayer) {
    const { id, human, pathfinding, activity, lastInput, position, facing, speed, inventory, equipment, gold, queue, pendingCraft, pendingWork, fishByHands, knownRecipes, hunger, hungerAcc, stamina, staminaAcc, lastNeedsAt } = serialized;
    this.id = parseGameId('players', id);
    this.human = human;
    this.pathfinding = pathfinding;
    this.activity = activity;
    this.lastInput = lastInput;
    this.position = position;
    this.facing = facing;
    this.speed = speed;
    this.inventory = normalizeInventory(inventory);
    this.equipment = {
      hat: equipment?.hat,
      outfit: equipment?.outfit,
      sandals: equipment?.sandals,
      leftHand: equipment?.leftHand,
      rightHand: equipment?.rightHand,
      mittens: equipment?.mittens,
    };
    this.gold = gold ?? 0;
    if (typeof queue === 'string') {
      this.queue = parsePlayerQueue(queue);
    } else {
      this.queue = queue ?? [];
    }
    this.pendingCraft = pendingCraft;
    this.pendingWork = pendingWork;
    this.fishByHands = fishByHands ?? 0;
    this.knownRecipes = knownRecipes ?? [];
    this.hunger = Math.max(0, Math.min(HUNGER_MAX, hunger ?? HUNGER_START));
    this.hungerAcc = Math.max(0, hungerAcc ?? 0);
    this.stamina = Math.max(0, Math.min(100, stamina ?? 100));
    this.staminaAcc = Math.max(0, staminaAcc ?? 0);
    this.isResting = false;
    this.lastNeedsAt = lastNeedsAt;
  }

  tick(game: Game, now: number) {
    if (this.human && this.lastInput < now - HUMAN_IDLE_TOO_LONG) {
      this.leave(game, now);
    }
    // Голод и стамина: −1 каждые HUNGER_STEP_MS / STAMINA_STEP_MS мс.
    // В теплоте костра накопление делится на warmMult (0.8) → медленнее.
    // В отдыхе накопление умножается на REST_*_MULT (4) → медленнее.
    const prevNeedsAt = this.lastNeedsAt ?? now;
    const needsDt = Math.max(0, now - prevNeedsAt);
    this.lastNeedsAt = now;
    const inWarmth = this.human ? inCampfireWarmth(this.position) : false;
    const warmMult = inWarmth ? CAMPFIRE.warmMult : 1;
    const restMult = this.isResting ? REST_HUNGER_MULT : 1;
    // --- Голод ---
    if (needsDt > 0 && this.hunger > 0) {
      const effDt = needsDt * restMult / warmMult;
      this.hungerAcc += effDt;
      while (this.hungerAcc >= HUNGER_STEP_MS && this.hunger > 0) {
        this.hunger = Math.max(0, this.hunger - 1);
        this.hungerAcc -= HUNGER_STEP_MS;
      }
    } else if (this.hunger <= 0) {
      this.hungerAcc = 0;
    }
    // --- Стамина ---
    if (needsDt > 0 && this.stamina > 0) {
      const effDt = needsDt * restMult / warmMult;
      this.staminaAcc += effDt;
      while (this.staminaAcc >= STAMINA_STEP_MS && this.stamina > 0) {
        this.stamina = Math.max(0, this.stamina - 1);
        this.staminaAcc -= STAMINA_STEP_MS;
      }
    } else if (this.stamina <= 0) {
      this.staminaAcc = 0;
    }
    if (this.pendingCraft) {
      try {
        const { recipeId, cellIndex, startedAt } = this.pendingCraft;
        const recipe = getRecipe(recipeId);
        const cell = this.inventory[cellIndex];
        const cap = cell?.capsule;
        const craftMult = this.hungerSpeedMult();
        if (!recipe || !cell || cell.itemType !== CAPSULE_ITEM_TYPE || !cap || cap.recipeId !== recipeId) {
          this.pendingCraft = undefined;
        } else if (cap.progressMs + (now - startedAt) * craftMult >= cap.durationMs &&
                   !(recipe.needsHammer && hammerGradeInHand(this.equipment) === undefined)) {
          const inv = [...this.inventory];
          inv[cellIndex] = { itemType: recipe.output, count: 1 };
          this.inventory = inv;
          this.pendingCraft = undefined;
          const actualMs = cap.progressMs + (now - startedAt) * craftMult;
          this.activity = { description: durationFeedback(actualMs, BASE_TIME_SEC * 1000) + ' — ' + (getItemType(recipe.output)?.name ?? recipe.output), emoji: '✅', until: now + 5000 };
        }
      } catch { /* тик не бросает */ }
    }
    if (this.pendingWork && now >= this.pendingWork.until) {
      const w = this.pendingWork;
      this.pendingWork = undefined;
      try {
        this.completeWork(game, w, now);
      } catch { /* тик не бросает */ }
    }
  }

  completeWork(game: Game, w: { kind: WorkKind; targetId?: string; tool?: string; startedAt: number; until: number }, now: number) {
    switch (w.kind) {
      case 'plant': {
        const plot = game.world.plots.find((p) => p.id === w.targetId);
        if (plot && !plot.plantedAt && !plot.readyAt) {
          plot.plantedAt = now;
        }
        this.activity = { description: `${durationFeedback(now - w.startedAt, PLANT_MS)} — семена посажены; полей грядку (water_plot), иначе рост не начнётся`, emoji: '✅', until: now + 4000 };
        break;
      }
      case 'water': {
        const plot = game.world.plots.find((p) => p.id === w.targetId);
        if (plot && plot.plantedAt && !plot.readyAt) {
          plot.readyAt = now + GROW_MS;
        }
        this.activity = { description: `${durationFeedback(now - w.startedAt, WATER_PLOT_MS)} — грядка полита; урожай через ~5 мин (harvest_plot)`, emoji: '✅', until: now + 4000 };
        break;
      }
      case 'harvest': {
        const plot = game.world.plots.find((p) => p.id === w.targetId);
        if (plot && plot.readyAt && now >= plot.readyAt) {
          const r = addItemsToInventory(this.inventory, 'wheat_seeds', HARVEST_YIELD);
          if (r.added === HARVEST_YIELD) {
            this.inventory = r.inventory;
            plot.plantedAt = undefined;
            plot.readyAt = undefined;
            const actualMs = now - w.startedAt;
            const itemName = getItemType('wheat_seeds')?.name ?? 'wheat_seeds';
            this.activity = { description: `Урожай собран: ${HARVEST_YIELD} ${itemName} — ${durationFeedback(actualMs, HARVEST_MS)}`, emoji: '✅', until: now + 4000 };
          }
        }
        break;
      }
      case 'collect_water': {
        const r = addItemsToInventory(this.inventory, 'water', 1);
        if (r.added) {
          this.inventory = r.inventory;
        }
        this.activity = { description: durationFeedback(now - w.startedAt, COLLECT_WATER_MS), emoji: '✅', until: now + 4000 };
        break;
      }
      case 'gather': {
        const node = game.world.nodes.find((n) => n.id === w.targetId);
        if (node) {
          const kind = node.kind as NodeKind;
          const y = gatherYield(kind, w.tool);
          const item = kind === 'rock' ? 'stone' : 'stick';
          // Rock + hammer: independent random rolls at completion — a gem (5% g1 / 10% g2)
          // and/or an extra (third) stone (25% g1 / 50% g2).
          let bonusStone = 0;
          let bonusGem = false;
          if (kind === 'rock' && w.tool) {
            const chances = rockBonusChances(w.tool);
            if (chances.extraStone > 0 && Math.random() < chances.extraStone) bonusStone = 1;
            if (chances.gem > 0 && Math.random() < chances.gem) bonusGem = true;
          }
          const r = addItemsToInventory(this.inventory, item, y + bonusStone);
          if (r.added > 0) {
            this.inventory = r.inventory;
            if (bonusGem) {
              const g = addItemsToInventory(this.inventory, 'gem', 1);
              if (g.added > 0) {
                this.inventory = g.inventory;
              } else if (game.world.items) {
                // No room in inventory: drop the gem at the player's feet.
                game.world.items.push({
                  id: game.allocId('items'),
                  type: 'gem',
                  position: { x: this.position.x, y: this.position.y },
                  count: 1,
                });
              }
            }
            node.depletedUntil = now + nodeRespawnMs(kind);
            const actualMs = now - w.startedAt;
            const itemName = getItemType(item)?.name ?? item;
            this.activity = { description: '+' + r.added + ' ' + itemName + ' — ' + durationFeedback(actualMs, GATHER_MS), emoji: '✅', until: now + 4000 };
          }
        }
        break;
      }
      case 'fish': {
        const chance = fishChance(w.tool);
        const caught = Math.random() < chance;
        let msg: string;
        if (caught) {
          const r = addItemsToInventory(this.inventory, 'fish', 1);
          if (r.added) {
            this.inventory = r.inventory;
          }
        }
        let group: FishMessageGroup;
        if (w.tool?.startsWith('fishing_rod_')) {
          group = 'rod';
        } else if (w.tool === 'stick' || w.tool === 'sharpened_stick') {
          group = 'pole';
        } else {
          group = 'hands';
        }
        if (caught && group === 'hands') {
          const first = this.fishByHands === 0;
          msg = pickFishMessage('hands', true, first);
          this.fishByHands += 1;
        } else {
          msg = pickFishMessage(group, caught);
        }
        this.activity = { description: msg, emoji: '🎣', until: now + 5000 };
        break;
      }
    }
  }

  tickPathfinding(game: Game, now: number) {
    // There's nothing to do if we're not moving.
    const { pathfinding, position } = this;
    if (!pathfinding) {
      return;
    }

    // Stop pathfinding if we've reached our destination.
    if (pathfinding.state.kind === 'moving' && pointsEqual(pathfinding.destination, position)) {
      stopPlayer(this);
    }

    // Stop pathfinding if we've timed out.
    if (pathfinding.started + PATHFINDING_TIMEOUT < now) {
      console.warn(`Timing out pathfinding for ${this.id}`);
      stopPlayer(this);
    }

    // Transition from "waiting" to "needsPath" if we're past the deadline.
    if (pathfinding.state.kind === 'waiting' && pathfinding.state.until < now) {
      pathfinding.state = { kind: 'needsPath' };
    }

    // Perform pathfinding if needed.
    if (pathfinding.state.kind === 'needsPath' && game.numPathfinds < MAX_PATHFINDS_PER_STEP) {
      game.numPathfinds++;
      if (game.numPathfinds === MAX_PATHFINDS_PER_STEP) {
        console.warn(`Reached max pathfinds for this step`);
      }
      const route = findRoute(game, now, this, pathfinding.destination);
      if (route === null) {
        console.log(`Failed to route to ${JSON.stringify(pathfinding.destination)}`);
        stopPlayer(this);
      } else {
        if (route.newDestination) {
          console.warn(
            `Updating destination from ${JSON.stringify(
              pathfinding.destination,
            )} to ${JSON.stringify(route.newDestination)}`,
          );
          pathfinding.destination = route.newDestination;
        }
        pathfinding.state = { kind: 'moving', path: route.path };
      }
    }
  }

  tickPosition(game: Game, now: number) {
    // There's nothing to do if we're not moving.
    if (!this.pathfinding || this.pathfinding.state.kind !== 'moving') {
      this.speed = 0;
      return;
    }

    // Compute a candidate new position and check if it collides
    // with anything.
    const candidate = pathPosition(this.pathfinding.state.path as any, now);
    if (!candidate) {
      console.warn(`Path out of range of ${now} for ${this.id}`);
      return;
    }
    const { position, facing, velocity } = candidate;
    const collisionReason = blocked(game, now, position, this.id);
    if (collisionReason !== null) {
      const backoff = Math.random() * PATHFINDING_BACKOFF;
      console.warn(`Stopping path for ${this.id}, waiting for ${backoff}ms: ${collisionReason}`);
      this.pathfinding.state = {
        kind: 'waiting',
        until: now + backoff,
      };
      return;
    }
    // Update the player's location.
    this.position = position;
    this.facing = facing;
    this.speed = velocity;
  }

  tickQueue(game: Game, now: number) {
    if (!this.human) return;
    if (this.queue.length === 0) return;
    if (game.world.playerConversation(this)) return;
    if (this.pathfinding) return;

    const task = this.queue[0];
    this.queue = dropFirst(this.queue);

    switch (task.kind) {
      case 'walk_to': {
        if (distance(this.position, { x: task.x, y: task.y }) < 0.5) break;
        try { movePlayer(game, now, this, { x: task.x, y: task.y }); } catch { /* drop */ }
        break;
      }
      case 'pick_up': {
        const item = game.world.items.find((i) => i.id === task.itemId);
        if (item && distance(this.position, item.position) <= 1.5) {
          try { game.handleInput(now, 'pickUpItem', { playerId: this.id, itemId: task.itemId }); } catch { /* taken / full */ }
        }
        break;
      }
      case 'trade': {
        const obj = game.world.objects.find((o) => o.id === task.objectId && o.kind === 'shop');
        const zone = game.worldMap.getZoneAt(this.position.x, this.position.y);
        if (obj && zone?.kind === 'shop') {
          try { game.handleInput(now, 'trade', { playerId: this.id, objectId: task.objectId }); } catch { /* ignore */ }
        }
        break;
      }
      case 'plant_seed': {
        try { game.handleInput(now, 'plantSeed', { playerId: this.id, plotId: task.plotId }); } catch { /* ignore */ }
        break;
      }
      case 'water_plot': {
        try { game.handleInput(now, 'waterPlot', { playerId: this.id, plotId: task.plotId }); } catch { /* ignore */ }
        break;
      }
      case 'harvest_plot': {
        try { game.handleInput(now, 'harvestPlot', { playerId: this.id, plotId: task.plotId }); } catch { /* ignore */ }
        break;
      }
      case 'gather_node': {
        try { game.handleInput(now, 'gatherNode', { playerId: this.id, nodeId: task.nodeId }); } catch { /* ignore */ }
        break;
      }
      case 'fish': {
        try { game.handleInput(now, 'fish', { playerId: this.id }); } catch { /* ignore */ }
        break;
      }
      case 'collect_water': {
        try { game.handleInput(now, 'collectWater', { playerId: this.id }); } catch { /* ignore */ }
        break;
      }
      case 'post_note': {
        try { game.handleInput(now, 'postNote', { playerId: this.id, text: task.text }); } catch { /* ignore */ }
        break;
      }
      case 'remove_note': {
        try { game.handleInput(now, 'removeNote', { playerId: this.id, noteId: task.noteId }); } catch { /* ignore */ }
        break;
      }
    }
  }

  static join(
    game: Game,
    now: number,
    name: string,
    character: string,
    description: string,
    tokenIdentifier?: string,
  ) {
    if (tokenIdentifier) {
      let numHumans = 0;
      for (const player of game.world.players.values()) {
        if (player.human) {
          numHumans++;
        }
        if (player.human === tokenIdentifier) {
          throw new Error(`You are already in this game!`);
        }
      }
      if (numHumans >= MAX_HUMAN_PLAYERS) {
        throw new Error(`Only ${MAX_HUMAN_PLAYERS} human players allowed at once.`);
      }
    }
    let position;
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = {
        x: Math.floor(Math.random() * game.worldMap.width),
        y: Math.floor(Math.random() * game.worldMap.height),
      };
      if (blocked(game, now, candidate)) {
        continue;
      }
      position = candidate;
      break;
    }
    if (!position) {
      throw new Error(`Failed to find a free position!`);
    }
    const facingOptions = [
      { dx: 1, dy: 0 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: 0, dy: -1 },
    ];
    const facing = facingOptions[Math.floor(Math.random() * facingOptions.length)];
    if (!characters.find((c) => c.name === character)) {
      throw new Error(`Invalid character: ${character}`);
    }
    const playerId = game.allocId('players');

    // Humans get a starter kit; agents join with nothing.
    let inventory = normalizeInventory(undefined);
    let gold = 0;
    if (tokenIdentifier) {
      for (const si of HUMAN_STARTER_INVENTORY) {
        inventory = addItemsToInventory(inventory, si.itemType, si.count).inventory;
      }
      gold = HUMAN_STARTER_GOLD;
    }

    game.world.players.set(
      playerId,
      new Player({
        id: playerId,
        human: tokenIdentifier,
        lastInput: now,
        position,
        facing,
        speed: 0,
        inventory,
        gold,
      }),
    );
    game.playerDescriptions.set(
      playerId,
      new PlayerDescription({
        playerId,
        character,
        description,
        name,
      }),
    );
    game.descriptionsModified = true;
    return playerId;
  }

  leave(game: Game, now: number) {
    if (this.pendingCraft) {
      bakeCraftProgress(this, now);
    }
    this.pendingWork = undefined;
    // Stop our conversation if we're leaving the game.
    const conversation = [...game.world.conversations.values()].find((c) =>
      c.participants.has(this.id),
    );
    if (conversation) {
      conversation.stop(game, now);
    }
    game.world.players.delete(this.id);
  }

  statModifier(stat: StatName): number {
    return Object.values(this.equipment).reduce((sum, itemType) => {
      return sum + (getItemType(itemType)?.statModifiers?.[stat] ?? 0);
    }, 0);
  }

  /** Множитель скорости ходьбы и крафта от голода: ниже 5 — −10% за пункт, пол 0.5. */
  hungerSpeedMult(): number {
    if (this.hunger >= HUNGER_LOW) return 1;
    return Math.max(HUNGER_SPEED_FLOOR, 1 - HUNGER_SPEED_STEP * (HUNGER_LOW - this.hunger));
  }

  serialize(): SerializedPlayer {
    const { id, human, pathfinding, activity, lastInput, position, facing, speed, inventory, equipment, gold, queue, pendingCraft, pendingWork, fishByHands, knownRecipes, hunger, hungerAcc, stamina, staminaAcc, lastNeedsAt } = this;
    return {
      id,
      human,
      pathfinding,
      activity,
      lastInput,
      position,
      facing,
      speed,
      inventory,
      equipment,
      gold,
      queue: serializePlayerQueue(this.queue),
      pendingCraft,
      pendingWork,
      fishByHands,
      knownRecipes,
      hunger,
      hungerAcc,
      stamina,
      staminaAcc,
      lastNeedsAt,
    };
  }
}

export const playerInputs = {
  join: inputHandler({
    args: {
      name: v.string(),
      character: v.string(),
      description: v.string(),
      tokenIdentifier: v.optional(v.string()),
    },
    handler: (game, now, args) => {
      Player.join(game, now, args.name, args.character, args.description, args.tokenIdentifier);
      return null;
    },
  }),
  leave: inputHandler({
    args: { playerId },
    handler: (game, now, args) => {
      const playerId = parseGameId('players', args.playerId);
      const player = game.world.players.get(playerId);
      if (!player) {
        throw new Error(`Invalid player ID ${playerId}`);
      }
      player.leave(game, now);
      return null;
    },
  }),
  moveTo: inputHandler({
    args: {
      playerId,
      destination: v.union(point, v.null()),
    },
    handler: (game, now, args) => {
      const playerId = parseGameId('players', args.playerId);
      const player = game.world.players.get(playerId);
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      if (player.pendingWork) {
        throw new Error('Вы заняты');
      }
      if (player.pendingCraft) {
        // Movement interrupts crafting: progress is frozen into the capsule, craft can be continued later.
        bakeCraftProgress(player, now);
        player.pendingCraft = undefined;
        player.activity = undefined;
      }
      if (args.destination) {
        if (player.human) {
          player.queue = [];
        }
        movePlayer(game, now, player, args.destination);
      } else {
        stopPlayer(player);
      }
      return null;
    },
  }),
};

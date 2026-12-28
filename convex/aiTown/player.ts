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
  MAX_PATHFINDS_PER_PLAYER_PER_STEP,
  HUNGER_MAX,
  HUNGER_START,
  HUNGER_STEP_MS,
  HUNGER_LOW,
  HUNGER_SPEED_STEP,
  HUNGER_SPEED_FLOOR,
  CAMPFIRE,
} from '../constants';
import { distance, pointsEqual, pathPosition } from '../util/geometry';
import { Game } from './game';
import { stopPlayer, findRoute, blocked, movePlayer } from './movement';
import { dropFirst } from './playerQueue';
import { inputHandler } from './inputHandler';
import { characters } from '../../data/characters';
import { PlayerDescription } from './playerDescription';
import { addItemsToInventory, mergeInventoryStacks, Inventory, Equipment, normalizeInventory, CAPSULE_ITEM_TYPE } from './inventory';
import { getItemType, itemTypeName, stackLimitFor, StatName } from './itemTypes';
import { currentLocale } from '../i18n';
import { st } from '../i18n/server';
import { fishingCooldownMessage, registerFishCatch } from './fishing';
import { notifyCraftObservation } from './craftObservation';
import { parsePlayerQueue, serializePlayerQueue, type PlayerTask } from './playerQueue';
import { takeAppleFromTree } from './apples';
import { HUMAN_STARTER_INVENTORY, HUMAN_STARTER_GOLD, type StarterItem } from './starterItems';
import { getRecipe, hammerGradeInHand, bakeCraftProgress, capsuleDataValidator, BASE_TIME_SEC, type PendingCraft } from './crafting';
import { accountProfileValidator, type AccountProfile } from './account';
import {
  workDurationMs,
  fishChance,
  gatherYield,
  PLANT_MS,
  WATER_PLOT_MS,
  GROW_MS,
  HARVEST_MS,
  HARVEST_YIELD,
  STEAL_MS,
  PICK_APPLE_MS,
  STEAL_APPLE_MS,
  GATHER_MS,
  GATHER_RECOVERY_MS,
  cropHarvestYields,
  COLLECT_WATER_MS,
  NODE_RESPAWN_MS,
  nodeRespawnMs,
  rockBonusChances,
  type WorkKind,
  type FishMessageGroup,
  type NodeKind,
  pickFishMessage,
  betterToolHint,
} from './forage';

/** Тепло костра (das-114): расстояние от позиции до центра тайла костра ≤ warmRadius. */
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
  const cmp = delta < 0.995 ? st('быстрее обычного') : delta > 1.005 ? st('медленнее обычного') : st('как обычно');
  return st('Готово за {sec} с — {cmp}', { sec, cmp });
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
    kind: v.union(v.literal('plant'), v.literal('water'), v.literal('harvest'), v.literal('steal'), v.literal('collect_water'), v.literal('gather'), v.literal('fish'), v.literal('pick_apple'), v.literal('steal_apple')),
    targetId: v.optional(v.string()),
    tool: v.optional(v.string()),
    /** Тип культуры для pendingWork 'plant' (нет — пшеница, старые записи). */
    crop: v.optional(v.union(v.literal('wheat'), v.literal('flax'))),
    startedAt: v.number(),
    until: v.number(),
  })),
  fishByHands: v.optional(v.number()),
  knownRecipes: v.optional(v.array(v.string())),
  /** Последние составы неудачных experiment («камень 1 + палка 1», до 5; 26.12.2026, аудит). */
  failedExperiments: v.optional(v.array(v.string())),
  queue: v.optional(v.union(v.string(), v.array(v.any()))),
  hunger: v.optional(v.number()),
  hungerAcc: v.optional(v.number()),
  lastNeedsAt: v.optional(v.number()),
  /** КД персонажа «перевести дух» после добычи камня (25.12.2026). */
  gatherCooldownUntil: v.optional(v.number()),
};
export type SerializedPlayer = ObjectType<typeof serializedPlayer>;


/** Выдать предмет(ы) игроку или положить непоместившийся остаток под ноги (решение 25.12.2026). */
export function grantOrDropItem(
  game: any,
  player: Player,
  itemType: string,
  count: number,
): { added: number; dropped: number } {
  const r = addItemsToInventory(player.inventory, itemType, count);
  player.inventory = r.inventory;
  const dropped = Math.max(0, count - r.added);
  if (dropped > 0) {
    const world = game?.world;
    if (world) {
      if (!Array.isArray(world.items)) world.items = [];
      const id = typeof game.allocId === 'function' ? game.allocId('items') : `item:${Date.now()}:${Math.random()}`;
      world.items.push({
        id,
        type: itemType,
        position: { x: player.position.x, y: player.position.y },
        count: dropped,
      });
    }
  }
  return { added: r.added, dropped };
}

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
  pendingWork?: { kind: WorkKind; targetId?: string; tool?: string; crop?: 'wheat' | 'flax'; startedAt: number; until: number };
  /** Сколько раз этому игроку искали маршрут в текущем шаге движка (сброс в Game.beginStep). */
  pathfindsThisStep = 0;
  fishByHands: number;
  knownRecipes: string[];
  /** Последние составы неудачных experiment («камень 1 + палка 1», до 5; 26.12.2026, аудит). */
  failedExperiments: string[];
  hunger: number;
  hungerAcc: number;
  lastNeedsAt?: number;
  /** КД персонажа «перевести дух» после добычи камня (25.12.2026). */
  gatherCooldownUntil?: number;

  constructor(serialized: SerializedPlayer) {
    const { id, human, pathfinding, activity, lastInput, position, facing, speed, inventory, equipment, gold, queue, pendingCraft, pendingWork, fishByHands, knownRecipes, failedExperiments, hunger, hungerAcc, lastNeedsAt, gatherCooldownUntil } = serialized;
    this.id = parseGameId('players', id);
    this.human = human;
    this.pathfinding = pathfinding;
    this.activity = activity;
    this.lastInput = lastInput;
    this.position = position;
    this.facing = facing;
    this.speed = speed;
    this.inventory = mergeInventoryStacks(normalizeInventory(inventory));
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
    this.failedExperiments = failedExperiments ?? [];
    this.hunger = Math.max(0, Math.min(HUNGER_MAX, hunger ?? HUNGER_START));
    this.hungerAcc = Math.max(0, hungerAcc ?? 0);
    this.lastNeedsAt = lastNeedsAt;
    this.gatherCooldownUntil = gatherCooldownUntil;
  }

  tick(game: Game, now: number) {
    if (this.human && this.lastInput < now - HUMAN_IDLE_TOO_LONG) {
      this.leave(game, now);
    }
    // Голод: −1 каждые HUNGER_STEP_MS (накопление мс для точности тика).
    // В тепле костра (das-114) накопление идёт медленнее: dt * warmMult (0.8) → −1 за 600 с.
    const prevNeedsAt = this.lastNeedsAt ?? now;
    const needsDt = Math.max(0, now - prevNeedsAt);
    this.lastNeedsAt = now;
    const heatMult = inCampfireWarmth(this.position) ? CAMPFIRE.warmMult : 1;
    if (needsDt > 0 && this.hunger > 0) {
      this.hungerAcc += needsDt * heatMult;
      while (this.hungerAcc >= HUNGER_STEP_MS && this.hunger > 0) {
        this.hunger = Math.max(0, this.hunger - 1);
        this.hungerAcc -= HUNGER_STEP_MS;
      }
    } else if (this.hunger <= 0) {
      this.hungerAcc = 0;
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
          // Стакающиеся результаты (мука и т.п.) докладываем в существующий стак и освобождаем
          // ячейку капсулы; орудия/уникальные оставляем в ячейке капсулы, как раньше.
          const limit = stackLimitFor(getItemType(recipe.output));
          if (limit <= 1) {
            inv[cellIndex] = { itemType: recipe.output, count: 1 };
            this.inventory = inv;
          } else {
            inv[cellIndex] = null;
            const added = addItemsToInventory(inv, recipe.output, 1);
            if (added.added === 1) {
              this.inventory = added.inventory;
            } else {
              inv[cellIndex] = { itemType: recipe.output, count: 1 };
              this.inventory = inv;
            }
          }
          this.pendingCraft = undefined;
          const actualMs = cap.progressMs + (now - startedAt) * craftMult;
          this.activity = { description: durationFeedback(actualMs, BASE_TIME_SEC * 1000) + ' — ' + (getItemType(recipe.output)?.name ?? recipe.output), emoji: '✅', until: now + 5000 };
          // Готовая вещь: соседи рядом (≤12 тайлов), ещё не знающие рецепт, получают наблюдение «🎉 …»
          // (владелец, 27.12.2026: не только после experiment, но и после обычного craft).
          notifyCraftObservation(game, this, recipe);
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

  completeWork(game: Game, w: { kind: WorkKind; targetId?: string; tool?: string; crop?: 'wheat' | 'flax'; startedAt: number; until: number }, now: number) {
    // Что за инструменты есть при себе (в обеих руках и в кармане) — для подсказки после работы.
    const carriedTools: string[] = [];
    if (this.equipment?.rightHand) carriedTools.push(this.equipment.rightHand);
    if (this.equipment?.leftHand) carriedTools.push(this.equipment.leftHand);
    for (const cell of this.inventory) {
      if (cell?.itemType) carriedTools.push(cell.itemType);
    }
    switch (w.kind) {
      case 'plant': {
        const plot = game.world.plots.find((p) => p.id === w.targetId);
        if (plot && !plot.plantedAt && !plot.readyAt) {
          plot.plantedAt = now;
          plot.crop = w.crop ?? 'wheat';
        }
        const plantHint = betterToolHint('plant', w.tool, carriedTools);
        this.activity = { description: `${durationFeedback(now - w.startedAt, PLANT_MS)}${st(' — семена посажены; полей грядку (water_plot), иначе рост не начнётся')}${plantHint ? ` ${plantHint}` : ''}`, emoji: '✅', until: now + 4000 };
        break;
      }
      case 'water': {
        const plot = game.world.plots.find((p) => p.id === w.targetId);
        if (plot && plot.plantedAt && !plot.readyAt) {
          plot.readyAt = now + GROW_MS;
        }
        this.activity = { description: `${durationFeedback(now - w.startedAt, WATER_PLOT_MS)}${st(' — грядка полита; урожай через ~5 мин (harvest_plot)')}`, emoji: '✅', until: now + 4000 };
        break;
      }
      case 'harvest': {
        const plot = game.world.plots.find((p) => p.id === w.targetId);
        if (plot && plot.readyAt && now >= plot.readyAt) {
          const crop = plot.crop ?? 'wheat';
          const results = cropHarvestYields(crop).map((y) => ({
            ...y,
            ...grantOrDropItem(game, this, y.itemType, y.count),
          }));
          plot.plantedAt = undefined;
          plot.readyAt = undefined;
          plot.crop = undefined;
          const actualMs = now - w.startedAt;
          const parts = results.map((r) => `${r.count} ${itemTypeName(r.itemType, currentLocale())}`).join(', ');
          const dropped = results.reduce((sum, r) => sum + r.dropped, 0);
          this.activity = {
            description: st('Урожай собран: {parts}{dropped} — {feedback}', { parts, dropped: dropped > 0 ? st(' ({n} не поместилось — упало под ноги)', { n: dropped }) : '', feedback: durationFeedback(actualMs, HARVEST_MS) }),
            emoji: '✅',
            until: now + 4000,
          };
        }
        break;
      }
      case 'steal': {
        const plot = game.world.plots.find((p) => p.id === w.targetId);
        if (plot && plot.readyAt && now >= plot.readyAt && plot.ownerId && plot.ownerId !== this.id) {
          const crop = plot.crop ?? 'wheat';
          const results = cropHarvestYields(crop).map((y) => ({
            ...y,
            ...grantOrDropItem(game, this, y.itemType, y.count),
          }));
          plot.plantedAt = undefined;
          plot.readyAt = undefined;
          plot.crop = undefined;
          const ownerName =
            (game as any).playerDescriptions?.get?.(plot.ownerId as any)?.name ?? plot.ownerId;
          const actualMs = now - w.startedAt;
          const parts = results.map((r) => `${r.count} ${itemTypeName(r.itemType, currentLocale())}`).join(', ');
          const dropped = results.reduce((sum, r) => sum + r.dropped, 0);
          this.activity = {
            description: st('Украдено: {parts} у {owner}{dropped} — {feedback}', { parts, owner: ownerName, dropped: dropped > 0 ? st(' ({n} не поместилось — упало под ноги)', { n: dropped }) : '', feedback: durationFeedback(actualMs, STEAL_MS) }),
            emoji: '🥷',
            until: now + 4000,
          };
          (game as any).logEvent?.(now, this.id, 'crop_stolen', {
            plotId: plot.id,
            ownerId: plot.ownerId,
            ownerName,
            crop,
            items: results.map((r) => ({ itemType: r.itemType, count: r.count })),
            // Совместимость с прежним полем (первый предмет урожая)
            itemType: results[0]?.itemType ?? 'wheat_seeds',
            count: results[0]?.count ?? 0,
          });
        }
        break;
      }
      case 'pick_apple': {
        const tree = (game.world as any).appleTrees?.find((t: any) => t.id === w.targetId);
        if (tree && tree.apples > 0) {
          const r = addItemsToInventory(this.inventory, 'apple', 1);
          if (r.added === 1) {
            this.inventory = r.inventory;
            takeAppleFromTree(tree, now);
            const itemName = itemTypeName('apple', currentLocale());
            const actualMs = now - w.startedAt;
            this.activity = {
              description: st('🍎 Сорвано: {item} — {feedback}', { item: itemName, feedback: durationFeedback(actualMs, PICK_APPLE_MS) }),
              emoji: '✅',
              until: now + 4000,
            };
          } else {
            this.activity = {
              description: st('💡 В кармане нет места для яблока'),
              emoji: '💡',
              until: now + 4000,
            };
          }
        }
        break;
      }
      case 'steal_apple': {
        const tree = (game.world as any).appleTrees?.find((t: any) => t.id === w.targetId);
        if (tree && tree.ownerId && tree.ownerId !== this.id && tree.apples > 0) {
          const r = addItemsToInventory(this.inventory, 'apple', 1);
          if (r.added === 1) {
            this.inventory = r.inventory;
            takeAppleFromTree(tree, now);
            const ownerName =
              (game as any).playerDescriptions?.get?.(tree.ownerId as any)?.name ?? tree.ownerId;
            const itemName = itemTypeName('apple', currentLocale());
            const actualMs = now - w.startedAt;
            this.activity = {
              description: st('Украдено: 1 {item} у {owner} — {feedback}', { item: itemName, owner: ownerName, feedback: durationFeedback(actualMs, STEAL_APPLE_MS) }),
              emoji: '🥷',
              until: now + 4000,
            };
            (game as any).logEvent?.(now, this.id, 'apple_stolen', {
              treeId: tree.id,
              x: tree.x,
              y: tree.y,
              ownerId: tree.ownerId,
              ownerName,
              itemType: 'apple',
              count: 1,
            });
          } else {
            this.activity = {
              description: st('💡 В кармане нет места для яблока'),
              emoji: '💡',
              until: now + 4000,
            };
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
          const main = grantOrDropItem(game, this, item, y + bonusStone);
          let gemResult = { added: 0, dropped: 0 };
          if (bonusGem) {
            gemResult = grantOrDropItem(game, this, 'gem', 1);
          }
          if (kind === 'rock') {
            // Камню КД не нужен: камень не исчезает; «переводит дух» сам персонаж.
            node.depletedUntil = undefined;
            this.gatherCooldownUntil = now + GATHER_RECOVERY_MS;
          } else {
            node.depletedUntil = now + nodeRespawnMs(kind);
          }
          const actualMs = now - w.startedAt;
          const itemName = itemTypeName(item, currentLocale());
          let desc = '+' + main.added + ' ' + itemName + ' — ' + durationFeedback(actualMs, GATHER_MS);
          if (main.dropped > 0) desc += st(' ({n} не поместилось — упало под ноги)', { n: main.dropped });
          let emoji = '✅';
          if (bonusGem) {
            desc += gemResult.added > 0
              ? st(' 💎 Какая удача! В обломках породы вам попался настоящий самоцвет!')
              : st(' 💎 Какая удача! В обломках породы вам попался настоящий самоцвет — в кармане нет места, и он упал на землю у ваших ног!');
            emoji = '💎';
          }
          const gatherHint = betterToolHint('gather', w.tool, carriedTools, kind);
          if (gatherHint) desc += ` ${gatherHint}`;
          if (kind === 'rock') desc += st(' Переводит дух: 5 с.');
          this.activity = { description: desc, emoji, until: now + (bonusGem ? 8000 : 4000) };
        }
        break;
      }
      case 'fish': {
        const spotId = w.targetId;
        const cooldownMsg = spotId
          ? fishingCooldownMessage(game.world.fishingSpots?.[spotId], now)
          : null;
        if (cooldownMsg) {
          // Пока шёл заброс, кто-то поймал вторую рыбу и спот ушёл на КД: третью не даём.
          this.activity = { description: cooldownMsg, emoji: '🎣', until: now + 6000 };
          break;
        }
        const chance = fishChance(w.tool);
        const caught = Math.random() < chance;
        let caughtAndAdded = false;
        let msg: string;
        if (caught) {
          const r = addItemsToInventory(this.inventory, 'fish', 1);
          if (r.added) {
            this.inventory = r.inventory;
            caughtAndAdded = true;
            if (spotId) {
              const spots = (game.world.fishingSpots ??= {});
              const prev = spots[spotId];
              const res = registerFishCatch(prev, now);
              spots[spotId] = res.state;
              if (res.triggerCooldown) {
                (game as any).logEvent?.(now, this.id, 'fishing_spot_cooldown', {
                  spotId,
                  cooldownUntil: res.state.cooldownUntil,
                });
              }
            }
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
          if (caughtAndAdded) this.fishByHands += 1;
        } else {
          msg = pickFishMessage(group, caught);
        }
        const fishHint = betterToolHint('fish', w.tool, carriedTools);
        if (fishHint) msg += ` ${fishHint}`;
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
    if (
      pathfinding.state.kind === 'needsPath' &&
      game.numPathfinds < MAX_PATHFINDS_PER_STEP &&
      this.pathfindsThisStep < MAX_PATHFINDS_PER_PLAYER_PER_STEP
    ) {
      game.numPathfinds++;
      this.pathfindsThisStep++;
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
        try { game.handleInput(now, 'plantSeed', { playerId: this.id, plotId: task.plotId, ...(task.seedType ? { seedType: task.seedType } : {}) }); } catch { /* ignore */ }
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
      case 'steal_crop': {
        try { game.handleInput(now, 'stealCrop', { playerId: this.id, plotId: task.plotId }); } catch { /* ignore */ }
        break;
      }
      case 'pick_apple': {
        try { game.handleInput(now, 'pickApple', { playerId: this.id, treeId: task.treeId }); } catch { /* ignore */ }
        break;
      }
      case 'steal_apple': {
        try { game.handleInput(now, 'stealApple', { playerId: this.id, treeId: task.treeId }); } catch { /* ignore */ }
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
      case 'mill_load': {
        try { game.handleInput(now, 'millLoad', { playerId: this.id, count: task.count, ...(task.itemType ? { itemType: task.itemType } : {}) }); } catch { /* ignore */ }
        break;
      }
      case 'mill_take': {
        try { game.handleInput(now, 'millTake', { playerId: this.id }); } catch { /* ignore */ }
        break;
      }
      case 'mill_steal': {
        try { game.handleInput(now, 'millSteal', { playerId: this.id, ownerId: task.ownerId }); } catch { /* ignore */ }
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
    profile?: AccountProfile,
    preferredPlayerId?: string,
  ) {
    if (tokenIdentifier) {
      let numHumans = 0;
      for (const player of game.world.players.values()) {
        if (player.human) {
          numHumans++;
        }
        if (player.human === tokenIdentifier) {
          // Повторный join тем же аккаунтом (например, отложенный input после входа).
          // Если это тот же preferred-персонаж — вход идемпотентен, дубль не создаём.
          if (preferredPlayerId && player.id === preferredPlayerId) {
            return player.id;
          }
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
    let playerId: GameId<'players'> | undefined;
    if (preferredPlayerId) {
      try {
        const pid = parseGameId('players', preferredPlayerId);
        const existing = game.world.players.get(pid);
        if (!existing) {
          playerId = pid;
        } else if (existing.human) {
          // Возврат в своего персонажа после перелогина: ротация sessionToken
          // не должна плодить нового p:id и оставлять старого с прежним токеном.
          if (tokenIdentifier && existing.human !== tokenIdentifier) {
            existing.human = tokenIdentifier;
            return pid;
          }
          if (tokenIdentifier && existing.human === tokenIdentifier) return pid;
        }
      } catch { /* invalid saved id -> allocate new */ }
    }
    playerId ??= game.allocId('players');

    // Humans get a starter kit on first join; a returning account restores its saved profile.
    let inventory = normalizeInventory(undefined);
    let gold = 0;
    let equipment: Equipment = {};
    let knownRecipes: string[] = [];
    let hunger = HUNGER_START;
    if (tokenIdentifier) {
      if (profile) {
        inventory = normalizeInventory(profile.inventory as any);
        equipment = (profile.equipment ?? {}) as Equipment;
        gold = profile.gold ?? 0;
        knownRecipes = profile.knownRecipes ?? [];
        hunger = Math.max(0, Math.min(HUNGER_MAX, profile.hunger ?? HUNGER_START));
      } else {
        for (const si of HUMAN_STARTER_INVENTORY) {
          inventory = addItemsToInventory(inventory, si.itemType, si.count).inventory;
        }
        gold = HUMAN_STARTER_GOLD;
      }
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
        equipment,
        gold,
        knownRecipes,
        hunger,
        hungerAcc: 0,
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
      bakeCraftProgress(this, now, this.hungerSpeedMult());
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
    const { id, human, pathfinding, activity, lastInput, position, facing, speed, inventory, equipment, gold, queue, pendingCraft, pendingWork, fishByHands, knownRecipes, failedExperiments, hunger, hungerAcc, lastNeedsAt, gatherCooldownUntil } = this;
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
      failedExperiments,
      hunger,
      hungerAcc,
      lastNeedsAt,
      gatherCooldownUntil,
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
      profile: v.optional(accountProfileValidator),
      preferredPlayerId: v.optional(v.string()),
    },
    handler: (game, now, args) => {
      Player.join(
        game,
        now,
        args.name,
        args.character,
        args.description,
        args.tokenIdentifier,
        args.profile,
        args.preferredPlayerId,
      );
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
  // Сменить токен человека (миграция старого UUID-игрока на сессию логин-аккаунта).
  rekeyHuman: inputHandler({
    args: { playerId, token: v.string() },
    handler: (game, _now, args) => {
      const playerId = parseGameId('players', args.playerId);
      const player = game.world.players.get(playerId);
      if (!player) {
        throw new Error(`Invalid player ID ${playerId}`);
      }
      player.human = args.token;
      return null;
    },
  }),
  // Восстановить профиль аккаунта в живого игрока (и при желании вернуть прежний p:id).
  adoptAccountProfile: inputHandler({
    args: {
      playerId,
      newPlayerId: v.optional(v.string()),
      profile: accountProfileValidator,
    },
    handler: (game, _now, args) => {
      const oldId = parseGameId('players', args.playerId);
      const player = game.world.players.get(oldId);
      if (!player) throw new Error(`Invalid player ID ${args.playerId}`);
      if (args.newPlayerId && args.newPlayerId !== args.playerId) {
        try {
          const newId = parseGameId('players', args.newPlayerId);
          if (!game.world.players.has(newId)) {
            const oldDesc = game.playerDescriptions.get(oldId);
            game.world.players.delete(oldId);
            player.id = newId;
            game.world.players.set(newId, player);
            if (oldDesc) {
              game.playerDescriptions.set(newId, new PlayerDescription({ ...oldDesc.serialize(), playerId: newId }));
              game.descriptionsModified = true;
            }
          }
        } catch { /* invalid saved id -> keep current */ }
      }
      const p = args.profile;
      player.inventory = normalizeInventory(p.inventory as any);
      player.equipment = (p.equipment ?? {}) as Equipment;
      player.gold = p.gold ?? 0;
      player.knownRecipes = p.knownRecipes ?? [];
      player.hunger = Math.max(0, Math.min(HUNGER_MAX, p.hunger ?? HUNGER_START));
      player.hungerAcc = 0;
      player.pendingCraft = undefined;
      player.pendingWork = undefined;
      player.activity = undefined;
      player.queue = [];
      delete player.pathfinding;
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
        throw new Error(st('Вы заняты'));
      }
      if (player.pendingCraft) {
        // Movement interrupts crafting: progress is frozen into the capsule, craft can be continued later.
        bakeCraftProgress(player, now, player.hungerSpeedMult());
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

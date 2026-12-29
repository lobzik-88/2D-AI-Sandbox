import { ObjectType, v } from 'convex/values';
import { st } from '../i18n/server';
import { currentLocale } from '../i18n';
import { GameId, parseGameId } from './ids';
import { agentId, conversationId, playerId } from './ids';
import { Game } from './game';
import {
  ACTION_TIMEOUT,
  AWKWARD_CONVERSATION_TIMEOUT,
  CONVERSATION_COOLDOWN,
  CONVERSATION_DISTANCE,
  INVITE_ACCEPT_PROBABILITY,
  INVITE_TIMEOUT,
  MAX_CONVERSATION_DURATION,
  MAX_CONVERSATION_MESSAGES,
  MESSAGE_COOLDOWN,
  MIDPOINT_THRESHOLD,
} from '../constants';
import { ACTIVITIES, activityDescription } from '../constants';
import { FunctionArgs } from 'convex/server';
import { MutationCtx } from '../_generated/server';
import { distance } from '../util/geometry';
import { internal } from '../_generated/api';
import { movePlayer, stopPlayer } from './movement';
import { hoistTradeAnswer, parseStoredPlan, shiftPlan, serializePlan, shortThought } from './agentPlan';
import { getItemType, itemTypeName } from './itemTypes';
import { getRecipe } from './crafting';
import { AGENT_VISION_RADIUS } from './perception';
import type { Player } from './player';
import type { AgentAction } from './agentActions';
import { approachForAction, chooseTargetShop } from './agentApproach';
import { nearBoard, activeBoards, installedBoardIds, isTownHallCompleted, BOARD_POSITIONS, type BoardDef } from './board';
import { shopByZone } from './shop';
import { landDisplayName } from './lands';
import { canStartAgentDecision } from './decisionConcurrency';

type LastActionErrorState = {
  signature: string;
  action: string;
  message: string;
  context: string;
  attempts: number;
  at: number;
};

function parseLastActionError(raw: string | undefined): LastActionErrorState | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.signature === 'string') return parsed as LastActionErrorState;
  } catch { /* ignore */ }
  return undefined;
}

export function actionContextKey(game: any, player: Player, action: AgentAction): string {
  try {
    const zone = game?.worldMap?.getZoneAt?.(player.position.x, player.position.y);
    const inv: Record<string, number> = {};
    for (const c of player.inventory ?? []) {
      if (c) inv[c.itemType] = (inv[c.itemType] ?? 0) + c.count;
    }
    let target: any = undefined;
    if (action.type === 'plant_seed' || action.type === 'water_plot' || action.type === 'harvest_plot' || action.type === 'steal_crop') {
      const plot = (game?.world?.plots ?? []).find((p: any) => p.id === action.plotId);
      target = plot ? { plantedAt: plot.plantedAt ?? null, readyAt: plot.readyAt ?? null, crop: plot.crop ?? null, ownerId: plot.ownerId ?? null } : null;
    } else if (action.type === 'pick_apple' || action.type === 'steal_apple') {
      const tree = (game?.world?.appleTrees ?? []).find((t: any) => t.id === action.treeId);
      target = tree ? { apples: tree.apples ?? 0, ownerId: tree.ownerId ?? null, nextAppleAt: tree.nextAppleAt ?? null } : null;
    } else if (action.type === 'mill_load' || action.type === 'mill_take' || action.type === 'mill_steal') {
      const mill = game?.world?.mill;
      const cell = mill?.cells?.[player.id];
      const ownerFlour =
        action.type === 'mill_steal' ? mill?.cells?.[action.ownerId]?.flour ?? 0 : null;
      target = {
        restored: mill?.restoredAt != null,
        seeds: cell?.seeds ?? 0,
        flour: cell?.flour ?? 0,
        ownerFlour,
      };
    } else if (action.type === 'gather_node') {
      const node = (game?.world?.nodes ?? []).find((n: any) => n.id === action.nodeId);
      target = node ? { depletedUntil: node.depletedUntil ?? null } : null;
    } else if (action.type === 'shop') {
      const shops = game?.world?.shops ?? [];
      target = shops.length > 0 ? shops.map((s: any) => ({ id: s.id, stock: s.stock ?? [] })) : null;
    } else if (action.type === 'build_deposit') {
      const sites = (game?.world?.constructions ?? []) as any[];
      const actionSiteId = (action as any).siteId as string | undefined;
      const chosen =
        (actionSiteId ? sites.find((s) => s.id === actionSiteId) : undefined) ??
        sites.find((s) => s.status === 'building' && (s.ownerId == null || s.ownerId === player.id)) ??
        sites.find((s) => s.status === 'building') ??
        sites[0];
      target = chosen
        ? {
            id: chosen.id,
            status: chosen.status,
            contributions: (chosen.contributions ?? []).map((c: any) => ({
              playerId: c.playerId,
              sticks: c.sticks,
              stones: c.stones,
              gold: c.gold,
            })),
          }
        : null;
    } else if (action.type === 'buy_land') {
      const land = (game?.world?.lands ?? []).find((l: any) => l.id === action.landId);
      target = land
        ? { id: land.id, name: landDisplayName(land), ownerId: land.ownerId ?? null, price: land.price ?? 0 }
        : null;
    } else if (action.type === 'build_house') {
      const land = (game?.world?.lands ?? []).find((l: any) => l.id === action.landId);
      target = land
        ? { id: land.id, name: landDisplayName(land), ownerId: land.ownerId ?? null, price: land.price ?? 0 }
        : null;
    }
    return JSON.stringify({
      x: Math.floor(player.position?.x ?? 0),
      y: Math.floor(player.position?.y ?? 0),
      zoneId: zone?.id ?? null,
      gold: player.gold ?? 0,
      inv,
      hand: player.equipment?.rightHand ?? null,
      target,
    });
  } catch {
    return '';
  }
}

function approachLabelFor(action: AgentAction): string {
  switch (action.type) {
    case 'shop': return st('лавка/таверна');
    case 'vote': return st('ратуша (голосование)');
    case 'plant_seed':
    case 'water_plot':
    case 'harvest_plot':
    case 'steal_crop': return st('грядка');
    case 'pick_apple':
    case 'steal_apple': return st('яблоня');
    case 'mill_load':
    case 'mill_take':
    case 'mill_steal': return st('мельница');
    case 'gather_node': return st('узел');
    case 'fish': return st('рыбное место');
    case 'build_deposit': return st('стройплощадка');
    case 'buy_land':
    case 'build_house': return st('ратуша');
    case 'post_note':
    case 'remove_note':
    case 'read_note': return st('доска объявлений');
    default: return action.type;
  }
}

function nearestBoard(
  pos: { x: number; y: number },
  boards: readonly BoardDef[] = BOARD_POSITIONS,
): BoardDef {
  const list = boards.length ? boards : BOARD_POSITIONS;
  let best = list[0];
  let bestD = Infinity;
  for (const b of list) {
    const d = Math.hypot(pos.x - (b.x + 0.5), pos.y - (b.y + 0.5));
    if (d < bestD) { bestD = d; best = b; }
  }
  return best;
}

export class Agent {
  id: GameId<'agents'>;
  playerId: GameId<'players'>;
  toRemember?: GameId<'conversations'>;
  lastConversation?: number;
  lastInviteAttempt?: number;
  inProgressOperation?: {
    name: string;
    operationId: string;
    started: number;
  };
  plan?: string;
  seenItems?: string;
  lastSighting?: number;
  lastAlertedItemId?: string;
  planUrgent = false;
  talkedWith: Record<string, number> = {};
  lastActionError?: string;
  approach?: string;
  lastBoardReadAt?: number;
  lastThought?: string;
  lastThoughtAt?: number;

  constructor(serialized: SerializedAgent) {
    const { id, lastConversation, lastInviteAttempt, inProgressOperation, plan, seenItems, lastSighting, lastAlertedItemId, talkedWith: talkedWithStr, lastActionError, approach, lastBoardReadAt, lastThought, lastThoughtAt } = serialized;
    const playerId = parseGameId('players', serialized.playerId);
    this.id = parseGameId('agents', id);
    this.playerId = playerId;
    this.toRemember =
      serialized.toRemember !== undefined
        ? parseGameId('conversations', serialized.toRemember)
        : undefined;
    this.lastConversation = lastConversation;
    this.lastInviteAttempt = lastInviteAttempt;
    this.inProgressOperation = inProgressOperation;
    this.plan = plan;
    this.seenItems = seenItems;
    this.lastSighting = lastSighting;
    this.lastAlertedItemId = lastAlertedItemId;
    this.lastActionError = lastActionError;
    this.approach = approach;
    this.lastBoardReadAt = lastBoardReadAt;
    this.lastThought = lastThought;
    this.lastThoughtAt = lastThoughtAt;
    try {
      this.talkedWith = typeof talkedWithStr === 'string' ? JSON.parse(talkedWithStr) : {};
      if (typeof this.talkedWith !== 'object' || this.talkedWith === null || Array.isArray(this.talkedWith)) {
        this.talkedWith = {};
      }
    } catch {
      this.talkedWith = {};
    }
  }

  tick(game: Game, now: number) {
    const player = game.world.players.get(this.playerId);
    if (!player) {
      throw new Error(`Invalid player ID ${this.playerId}`);
    }
    if (this.inProgressOperation) {
      if (now < this.inProgressOperation.started + ACTION_TIMEOUT) {
        // Wait on the operation to finish.
        return;
      }
      console.log(`Timing out ${JSON.stringify(this.inProgressOperation)}`);
      delete this.inProgressOperation;
    }
    const conversation = game.world.playerConversation(player);
    const member = conversation?.participants.get(player.id);
    const invitedNow = !!(conversation && member && member.status.kind === 'invited');
    let invitedOtherId: string | undefined;
    if (invitedNow && conversation) {
      invitedOtherId = [...conversation.participants.keys()].find((id) => id !== player.id) as string | undefined;
      // Incoming conversation invite is a decision: stop walking/approach and answer it first.
      if (player.pathfinding) delete player.pathfinding;
      this.approach = undefined;
      if (player.activity && player.activity.until > now) player.activity = undefined;
      const queuedTalk = parseStoredPlan(this.plan);
      if (!queuedTalk.some((a) => a.type === 'talk_accept' || a.type === 'talk_decline')) {
        this.plan = undefined;
        this.planUrgent = false;
      }
    }

    // --- Busy with a trade (R2D-6 / R2D-10) ---
    // Walking to an accepted invite: no decisions, just go.
    // Inside an active trade: the NPC must still be able to think and answer (trade_offer/confirm/cancel),
    // so decisions are allowed; only trade_* (plus thought/wait) plan actions are executed.
    const inActiveTrade = (game.world.trades ?? []).some(
      (t: any) => t.aId === player.id || t.bId === player.id,
    );
    const busyTrade =
      inActiveTrade ||
      (game.world.tradeInvites ?? []).some(
        (i: any) => i.acceptedAt != null && (i.fromId === player.id || i.toId === player.id),
      );
    if (inActiveTrade) {
      if (player.pathfinding) {
        stopPlayer(player);
      }
      player.activity = { description: st('Торгуется'), emoji: '🤝', until: now + 3000 };
    } else if (busyTrade) {
      if (!(player.activity && player.activity.until > now)) {
        player.activity = { description: st('Идёт на обмен'), emoji: '🤝', until: now + 3000 };
      }
      return;
    }

    // A pending incoming trade invite must be answered promptly: interrupt the chosen
    // activity and let the decision (agentDoSomething) run right away.
    const incomingInvite = (game.world.tradeInvites ?? []).some(
      (i: any) => i.toId === player.id && i.acceptedAt == null,
    );
    if (incomingInvite) {
      if (player.activity && player.activity.until > now) {
        player.activity = undefined;
      }
      if (player.pathfinding) delete player.pathfinding;
      this.approach = undefined;
      // Drop a non-trade plan (e.g. mining) so the next tick goes straight to the LLM
      // decision that can emit trade_accept / trade_decline; never drop a plan that already
      // contains the answer, otherwise the answer would be lost before execution.
      // If the answer is buried behind move/pick/eat, hoist it to the front: the inviter
      // waits for the answer, not for the agent to finish its other chores.
      const queued = parseStoredPlan(this.plan);
      if (queued.length > 0) {
        if (!queued.some((a) => a.type === 'trade_accept' || a.type === 'trade_decline')) {
          this.plan = undefined;
          this.planUrgent = false;
        } else {
          this.plan = serializePlan(hoistTradeAnswer(queued));
        }
      }
    }

    const agentDesc = (game as any).agentDescriptions?.get?.(this.id) as
      | { identity?: string; plan?: string }
      | undefined;
    const decisionArgs = () => {
      const pd = (game as any).playerDescriptions?.get?.(player.id) as
        | { character?: string; name?: string }
        | undefined;
      return {
      worldId: game.worldId,
      ...(agentDesc?.identity ? { identity: agentDesc.identity } : {}),
      ...(agentDesc?.plan ? { plan: agentDesc.plan } : {}),
      ...(pd?.character ? { agentCharacter: pd.character } : {}),
      ...(pd?.name ? { agentName: pd.name } : {}),
      player: player.serialize(),
      otherFreePlayers: [...game.world.players.values()]
        .filter((p) => p.id !== player.id)
        .filter(
          (p) => ![...game.world.conversations.values()].find((c) => c.participants.has(p.id)),
        )
        .map((p) => p.serialize()),
      agent: this.serialize(),
      map: game.worldMap.serialize(),
      items: game.world.items,
      players: [...game.world.players.values()].map((p) => p.serialize()),
      trades: game.world.trades,
      tradeInvites: game.world.tradeInvites ?? [],
      shops: game.world.shops ?? [],
      plots: game.world.plots ?? [],
      nodes: game.world.nodes ?? [],
      appleTrees: (game.world as any).appleTrees ?? [],
      notes: (game.world as any).notes ?? [],
      constructions: game.world.constructions ?? [],
      mill: game.world.mill,
      lands: (game.world.lands ?? []).map((l: any) => {
        if (!l.ownerId) return l;
        const ownerName = (game as any).playerDescriptions?.get?.(l.ownerId as any)?.name;
        return ownerName ? { ...l, ownerName } : l;
      }),
      voting: game.world.voting,
      fishingSpots: game.world.fishingSpots ?? {},
      news: game.world.news ?? [],
      lastBoardReadAt: this.lastBoardReadAt ?? 0,
      ...(invitedNow && invitedOtherId
        ? (() => {
            const nm = (game as any).playerDescriptions?.get?.(invitedOtherId as any)?.name;
            return {
              conversationInvite: {
                playerId: invitedOtherId,
                ...(typeof nm === 'string' && nm ? { name: nm } : {}),
              },
            };
          })()
        : {}),
      };
    };

    // --- En-route sighting (owner 20.12) ---
    // While walking, a NEW item in sight gives the MODEL a choice: "заметил X на (x,y) — поднять /
    // пройти мимо / сменить цель". Nothing is interrupted deterministically.
    if (!conversation && !this.inProgressOperation && !inActiveTrade && player.pathfinding) {
      const SIGHTING_COOLDOWN_MS = 15_000;
      const busyOther = !canStartAgentDecision([...game.world.agents.values()], now, this.id);
      if (!busyOther && (!this.lastSighting || now - this.lastSighting >= SIGHTING_COOLDOWN_MS)) {
        let seen: string[] = [];
        try {
          const a = JSON.parse(this.seenItems ?? '[]');
          if (Array.isArray(a)) seen = a.filter((x: unknown) => typeof x === 'string') as string[];
        } catch { /* ignore */ }
        // New items always alert; a previously seen item gets a second chance when the NPC
        // walks right past it (<= 4 tiles) and it wasn't alerted for a while.
        const freshItems = game.world.items
          .map((it: any) => ({ it, d: distance(player.position, it.position) }))
          .filter(({ it, d }: any) => {
            if (d > AGENT_VISION_RADIUS) return false;
            if (!seen.includes(it.id)) return true;
            const repeatOk =
              it.id !== this.lastAlertedItemId || now - (this.lastSighting ?? 0) >= 60_000;
            return d <= 4 && repeatOk;
          })
          .sort((a: any, b: any) => a.d - b.d)
          .map((x: any) => x.it);
        if (freshItems.length > 0) {
          const it: any = freshItems[0];
          const info = getItemType(it.type);
          let nm = info ? itemTypeName(it.type, currentLocale()) : it.type;
          const cap = it.capsule;
          if (it.type === 'under_crafting' && cap) {
            const rec = getRecipe(cap.recipeId);
            const outInfo = rec ? getItemType(rec.output) : undefined;
            const pct = cap.durationMs > 0 ? Math.round((100 * cap.progressMs) / cap.durationMs) : 0;
            nm = st('Заготовка: {name} (готово {pct}%)', { name: rec ? itemTypeName(rec.output, currentLocale()) : cap.recipeId, pct });
          }
          const dist = Math.round(distance(player.position, it.position) * 10) / 10;
          const notice = st(
            'Во время движения ты заметил(а): {item} (itemId {id}) на ({x}, {y}), {dist} тайл. Ты идёшь дальше. Реши сам: поднять (move к координатам предмета, затем pick_up), пройти мимо (record_thought или ничего) или сменить цель (move в другую точку).',
            { item: nm, id: it.id, x: Math.floor(it.position.x), y: Math.floor(it.position.y), dist },
          );
          this.lastSighting = now;
          this.lastAlertedItemId = it.id;
          this.approach = undefined;
          this.startOperation(game, now, 'agentDoSomething', { ...decisionArgs(), notice });
          return;
        }
      }
    }

    // --- Plan consumption (das-20) ---
    // NOTE: do NOT skip plan consumption on incomingInvite — the NPC's own plan IS the
    // trade_accept/trade_decline answer; skipping it looped decisions forever.
    if ((!conversation || invitedNow) && !this.inProgressOperation) {
      if (!this.plan) this.planUrgent = false;
      const doingActivityNow = player.activity && player.activity.until > now;
      if (doingActivityNow && !inActiveTrade) {
        return;
      }
      if (player.pathfinding) {
        if (!this.planUrgent) {
          return;
        }
        // Urgent (en-route sighting) plan: mid-walk we only apply a new move or grab an item in reach.
        const peek = shiftPlan(parseStoredPlan(this.plan));
        if (!peek) {
          this.planUrgent = false;
          return;
        }
        const ua = peek.action;
        if (ua.type === 'record_thought') {
          this.plan = peek.rest.length ? serializePlan(peek.rest) : undefined;
          if (!this.plan) this.planUrgent = false;
          return;
        }
        if (ua.type === 'move') {
          movePlayer(game, now, player, { x: ua.x, y: ua.y });
          this.plan = peek.rest.length ? serializePlan(peek.rest) : undefined;
          if (!this.plan) this.planUrgent = false;
          return;
        }
        if (ua.type === 'pick_up') {
          const item = game.world.items.find((i: any) => i.id === ua.itemId);
          if (item && distance(player.position, item.position) <= 1.5) {
            try {
              game.handleInput(now, 'pickUpItem', { playerId: player.id, itemId: ua.itemId });
            } catch { /* ignore */ }
            this.plan = peek.rest.length ? serializePlan(peek.rest) : undefined;
            if (!this.plan) this.planUrgent = false;
          }
          return;
        }
        // Anything else: drop the urgent plan and keep walking as before.
        this.plan = undefined;
        this.planUrgent = false;
        return;
      }
      const next = shiftPlan(parseStoredPlan(this.plan));
      if (next) {
        const action = next.action;
        if (invitedNow) {
          // Модель часто кладёт мысль/ожидание перед ответом на приглашение:
          // [{"type":"record_thought"},{"type":"talk_decline"}]. Раньше ветка смотрела только
          // на первое действие, сбрасывала весь план и теряла talk_accept/talk_decline —
          // приглашение висело, приглашающий (и человек тоже) не мог ни двигаться, ни
          // собирать (tickQueue ждёт конца разговора) (24.12.2026). Мысли/ожидание
          // пропускаем и идём дальше по плану до самого ответа.
          if (action.type === 'record_thought' || action.type === 'wait') {
            this.plan = next.rest.length ? serializePlan(next.rest) : undefined;
            return;
          }
          if (action.type === 'talk_accept') {
            if (player.pathfinding) delete player.pathfinding;
            this.approach = undefined;
            conversation!.acceptInvite(game, player);
          } else if (action.type === 'talk_decline') {
            if (player.pathfinding) delete player.pathfinding;
            this.approach = undefined;
            conversation!.rejectInvite(game, now, player);
          }
          this.plan = undefined;
          this.planUrgent = false;
          return;
        }
        if (inActiveTrade && !['trade_offer', 'trade_confirm', 'trade_cancel', 'record_thought', 'wait'].includes(action.type)) {
          // While in a trade, drop everything that is not about the trade.
          this.plan = next.rest.length ? serializePlan(next.rest) : undefined;
          return;
        }
        // Same action + unchanged relevant context while it is still failing: skip it
        // (no flat cooldown); context change or a success clears/retries.
        const errState = parseLastActionError(this.lastActionError);
        const ctxKey = actionContextKey(game, player, action);
        if (errState && errState.signature === JSON.stringify(action) && errState.context === ctxKey) {
          errState.attempts = Math.min(10, (errState.attempts ?? 0) + 1);
          errState.at = now;
          this.lastActionError = JSON.stringify(errState);
          this.plan = next.rest.length ? serializePlan(next.rest) : undefined;
          if (!this.plan) this.planUrgent = false;
          return;
        }
        // Board actions: walk to the nearest board approach first (writing, removing, reading).
        const installedBoardIdsHere = installedBoardIds(game.world.constructions);
        if (
          (action.type === 'post_note' || action.type === 'remove_note' || action.type === 'read_note') &&
          !nearBoard(player.position, undefined, installedBoardIdsHere)
        ) {
          const b = nearestBoard(
            player.position,
            activeBoards(isTownHallCompleted(game.world.constructions), installedBoardIdsHere).filter(
              (bd) => !bd.staticText,
            ),
          );
          try { movePlayer(game, now, player, { x: b.approach.x, y: b.approach.y }); } catch { /* ignore */ }
          if (player.pathfinding) {
            this.plan = serializePlan([action, ...next.rest]);
            this.planUrgent = false;
            this.approach = JSON.stringify({
              label: st('доска объявлений'),
              action: action.type,
              x: b.approach.x,
              y: b.approach.y,
              startedAt: now,
            });
            return;
          }
        }
        // Auto-approach: walk to the action target before executing it.
        const ap = approachForAction(game, player, action);
        if (ap) {
          try { movePlayer(game, now, player, ap); } catch { /* ignore */ }
          if (player.pathfinding) {
            this.plan = serializePlan([action, ...next.rest]);
            this.planUrgent = false;
            this.approach = JSON.stringify({
              label: approachLabelFor(action),
              action: action.type,
              x: ap.x,
              y: ap.y,
              startedAt: now,
            });
            return;
          }
        }
        let lastInputError: string | undefined;
        let lastInputOk = false;
        const origHandleInput = (game as any).handleInput;
        (game as any).handleInput = (...callArgs: any[]) => {
          try {
            const res = origHandleInput?.apply(game, callArgs);
            lastInputOk = true;
            return res;
          } catch (e: any) {
            lastInputError = e instanceof Error ? e.message : String(e);
            lastInputOk = false;
            throw e;
          }
        };
        let shopZoneRejected = false;
        if (action.type === 'shop') {
          const z = game.worldMap?.getZoneAt?.(player.position.x, player.position.y);
          const target = chooseTargetShop(action.lines, { currentZoneId: z?.id });
          const zShop = shopByZone(z?.id);
          if (!(z && z.kind === 'shop' && target && zShop?.id === target.id)) {
            shopZoneRejected = true;
            lastInputError = st('не в зоне нужной лавки');
          }
        }
        try { if (!shopZoneRejected) switch (action.type) {
          case 'wait':
            player.activity = { description: st('ждёт'), emoji: '⏳', until: now + action.seconds * 1000 };
            break;
          case 'move':
            movePlayer(game, now, player, { x: action.x, y: action.y });
            break;
          case 'pick_up':
            try {
              game.handleInput(now, 'pickUpItem', { playerId: player.id, itemId: action.itemId });
            } catch {
              // item not found or too far — ignore
            }
            break;
          case 'drop':
            try {
              game.handleInput(now, 'dropItem', { playerId: player.id, itemType: action.itemType });
            } catch {
              // don't have that item — ignore
            }
            break;
          case 'equip': {
            const idx = player.inventory.findIndex((c) => c != null && c.itemType === action.itemType);
            if (idx >= 0) {
              try { game.handleInput(now, 'equipItem', { playerId: player.id, cellIndex: idx }); } catch { /* ignore */ }
            }
            break;
          }
          case 'unequip':
            try { game.handleInput(now, 'unequipItem', { playerId: player.id, slot: action.slot }); } catch { /* ignore */ }
            break;
          case 'record_thought': {
            player.activity = {
              description: shortThought(action.text),
              emoji: '💭',
              until: now + 5000,
            };
            // Сохраняем мысль: если следующим действием будет talk, старт разговора
            // должен опираться на неё, а не только на карточку/остаток плана (29.12.2026).
            this.lastThought = action.text.trim();
            this.lastThoughtAt = now;
            // Мысль → память (26.12.2026, аудит): гипотезы («попробую два камня») переживают таймаут.
            if (typeof (game as any).scheduleOperation === 'function' && action.text && action.text.trim()) {
              (game as any).scheduleOperation('agentRememberThought', {
                agentId: this.id,
                playerId: player.id,
                description: action.text,
              });
            }
            break;
          }
          case 'activity': {
            const a = ACTIVITIES[action.index];
            if (a && a.active !== false) {
              player.activity = { description: activityDescription(action.index), emoji: a.emoji, until: now + a.duration };
            }
            break;
          }
          case 'trade_open':
            try { game.handleInput(now, 'openTrade', { playerId: player.id, targetId: action.playerId, kind: action.kind ?? 'trade' }); } catch { /* ignore */ }
            break;
          case 'trade_offer':
            try { game.handleInput(now, 'setTradeOffer', { playerId: player.id, tradeId: action.tradeId, items: action.items, gold: action.gold }); } catch { /* ignore */ }
            break;
          case 'trade_confirm':
            try { game.handleInput(now, action.confirmed ? 'confirmTrade' : 'cancelTrade', { playerId: player.id, tradeId: action.tradeId }); } catch { /* ignore */ }
            break;
          case 'trade_cancel':
            try { game.handleInput(now, 'cancelTrade', { playerId: player.id, tradeId: action.tradeId }); } catch { /* ignore */ }
            break;
          case 'trade_accept':
            try { game.handleInput(now, 'acceptTradeInvite', { playerId: player.id, inviteId: action.inviteId }); } catch { /* ignore */ }
            break;
          case 'trade_decline':
            try { game.handleInput(now, 'declineTradeInvite', { playerId: player.id, inviteId: action.inviteId }); } catch { /* ignore */ }
            break;
          case 'shop':
            try { game.handleInput(now, 'exchange', { playerId: player.id, lines: action.lines }); } catch { /* not in shop zone / bad line */ }
            break;
          case 'craft':
            try { game.handleInput(now, 'craft', { playerId: player.id, recipeId: action.recipeId }); } catch { /* no capsule / busy */ }
            break;
          case 'plant_seed':
            try { game.handleInput(now, 'plantSeed', { playerId: player.id, plotId: action.plotId, ...(action.seedType ? { seedType: action.seedType } : {}) }); } catch { /* ignore */ }
            break;
          case 'water_plot':
            try { game.handleInput(now, 'waterPlot', { playerId: player.id, plotId: action.plotId }); } catch { /* ignore */ }
            break;
          case 'harvest_plot':
            try { game.handleInput(now, 'harvestPlot', { playerId: player.id, plotId: action.plotId }); } catch { /* ignore */ }
            break;
          case 'steal_crop':
            try { game.handleInput(now, 'stealCrop', { playerId: player.id, plotId: action.plotId }); } catch { /* ignore */ }
            break;
          case 'pick_apple':
            try { game.handleInput(now, 'pickApple', { playerId: player.id, treeId: action.treeId }); } catch { /* ignore */ }
            break;
          case 'steal_apple':
            try { game.handleInput(now, 'stealApple', { playerId: player.id, treeId: action.treeId }); } catch { /* ignore */ }
            break;
          case 'mill_load':
            try { game.handleInput(now, 'millLoad', { playerId: player.id, count: action.count }); } catch { /* ignore */ }
            break;
          case 'mill_take':
            try { game.handleInput(now, 'millTake', { playerId: player.id }); } catch { /* ignore */ }
            break;
          case 'mill_steal':
            try { game.handleInput(now, 'millSteal', { playerId: player.id, ownerId: action.ownerId }); } catch { /* ignore */ }
            break;
          case 'gather_node':
            try { game.handleInput(now, 'gatherNode', { playerId: player.id, nodeId: action.nodeId }); } catch { /* ignore */ }
            break;
          case 'fish':
            try { game.handleInput(now, 'fish', { playerId: player.id }); } catch { /* ignore */ }
            break;
          case 'collect_water':
            try { game.handleInput(now, 'collectWater', { playerId: player.id }); } catch { /* ignore */ }
            break;
          case 'experiment': {
            const exp = next.action as { type: 'experiment'; items: { itemType: string; count: number }[] };
            try { game.handleInput(now, 'experiment', { playerId: player.id, items: exp.items }); } catch { /* ignore */ }
            break;
          }
          case 'talk':
            try { game.handleInput(now, 'startConversation', { playerId: player.id, invitee: action.playerId }); } catch { /* ignored: busy / already in conversation / target unavailable */ }
            break;
          case 'post_note':
            try { game.handleInput(now, 'postNote', { playerId: player.id, text: action.text }); } catch { /* ignore */ }
            break;
          case 'remove_note':
            try { game.handleInput(now, 'removeNote', { playerId: player.id, noteId: action.noteId }); } catch { /* ignore */ }
            break;
          case 'read_note':
            try { game.handleInput(now, 'readNote', { playerId: player.id, noteId: action.noteId }); } catch { /* ignore */ }
            break;
          case 'eat':
            try { game.handleInput(now, 'eat', { playerId: player.id, itemType: action.itemType }); } catch { /* нет еды/занят */ }
            break;
          case 'vote':
            try {
              game.handleInput(now, 'vote', {
                playerId: player.id,
                ballotId: action.ballotId,
                optionId: action.optionId,
              });
            } catch { /* голосование закрыто/не включено/устаревший бюллетень */ }
            break;
          case 'build_deposit': {
            const sites = ((game.world as any).constructions ?? []) as any[];
            const site =
              (action.siteId ? sites.find((s) => s.id === action.siteId) : undefined) ??
              sites.find((s) => s.status === 'building' && (s.ownerId == null || s.ownerId === player.id)) ??
              sites.find((s) => s.status === 'building') ??
              sites[0];
            try {
              game.handleInput(now, 'buildDeposit', {
                playerId: player.id,
                siteId: site?.id ?? action.siteId ?? 'town_hall',
                ...(action.sticks != null ? { sticks: action.sticks } : {}),
                ...(action.stones != null ? { stones: action.stones } : {}),
                ...(action.gold != null ? { gold: action.gold } : {}),
                ...(action.items != null ? { items: action.items } : {}),
              });
            } catch { /* далеко/нет ресурсов/занят */ }
            break;
          }
          case 'buy_land':
            try {
              game.handleInput(now, 'buyLand', { playerId: player.id, landId: action.landId });
            } catch { /* участок уже куплен / не хватает золота / закрыт */ }
            break;
          case 'build_house':
            try {
              game.handleInput(now, 'buildHouse', {
                playerId: player.id,
                landId: action.landId,
                ...(action.model ? { model: action.model } : {}),
              });
            } catch { /* нет участка / закрыт / стройка */ }
            break;
        } } finally {
          (game as any).handleInput = origHandleInput;
        }
        // Прочитанной считается только записка, реально прочитанная у доски (read_note выполнен).
        if (action.type === 'read_note' && lastInputOk) {
          this.lastBoardReadAt = now;
        }
        if (lastInputError) {
          const msg = lastInputError.startsWith(`${action.type}:`)
            ? lastInputError
            : `${action.type}: ${lastInputError}`;
          this.lastActionError = JSON.stringify({
            signature: JSON.stringify(action),
            action: action.type,
            message: msg,
            context: actionContextKey(game, player, action),
            attempts: 0,
            at: now,
          });
        } else if (lastInputOk) {
          const prev = parseLastActionError(this.lastActionError);
          if (prev && prev.signature === JSON.stringify(action)) {
            this.lastActionError = undefined;
          }
        }
        this.approach = undefined;
        this.plan = next.rest.length ? serializePlan(next.rest) : undefined;
        if (!this.plan) this.planUrgent = false;
        return;
      }
    }
    // --- End plan consumption ---

    const recentlyAttemptedInvite =
      this.lastInviteAttempt && now < this.lastInviteAttempt + CONVERSATION_COOLDOWN;
    const doingActivity = player.activity && player.activity.until > now && !inActiveTrade;
    if (doingActivity && (conversation || player.pathfinding)) {
      player.activity!.until = now;
    }
    // If we're not in a conversation, do something.
    // If we aren't doing an activity or moving, do something.
    // If we have been wandering but haven't thought about something to do for
    // a while, do something.
    // One shared local model: by default only one agent decides at a time, otherwise requests
    // pile up in the single llama-server slot and wait long enough to hit the HTTP timeout.
    // MAX_PARALLEL_DECISIONS raises the cap when the backend can serve several decisions.
    const anotherAgentBusy = !canStartAgentDecision([...game.world.agents.values()], now, this.id);
    if ((!conversation || invitedNow) && !doingActivity && !anotherAgentBusy && (!player.pathfinding || !recentlyAttemptedInvite)) {
      this.startOperation(game, now, 'agentDoSomething', decisionArgs());
      return;
    }
    // Conversation invites are answered by the agent itself (talk_accept / talk_decline in its plan);
    // there is no deterministic accept/reject here.
    // Check to see if we have a conversation we need to remember.
    if (this.toRemember) {
      // Fire off the action to remember the conversation.
      console.log(`Agent ${this.id} remembering conversation ${this.toRemember}`);
      this.startOperation(game, now, 'agentRememberConversation', {
        worldId: game.worldId,
        playerId: this.playerId,
        agentId: this.id,
        conversationId: this.toRemember,
      });
      delete this.toRemember;
      return;
    }
    if (conversation && member) {
      const [otherPlayerId, otherMember] = [...conversation.participants.entries()].find(
        ([id]) => id !== player.id,
      )!;
      const otherPlayer = game.world.players.get(otherPlayerId)!;
      if (member.status.kind === 'walkingOver') {
        // Leave a conversation if we've been waiting for too long.
        if (member.invited + INVITE_TIMEOUT < now) {
          console.log(`Giving up on invite to ${otherPlayer.id}`);
          conversation.leave(game, now, player);
          return;
        }

        // Don't keep moving around if we're near enough.
        const playerDistance = distance(player.position, otherPlayer.position);
        if (playerDistance < CONVERSATION_DISTANCE) {
          return;
        }

        // Keep moving towards the other player.
        // If we're close enough to the player, just walk to them directly.
        if (!player.pathfinding) {
          let destination;
          if (playerDistance < MIDPOINT_THRESHOLD) {
            destination = {
              x: Math.floor(otherPlayer.position.x),
              y: Math.floor(otherPlayer.position.y),
            };
          } else {
            destination = {
              x: Math.floor((player.position.x + otherPlayer.position.x) / 2),
              y: Math.floor((player.position.y + otherPlayer.position.y) / 2),
            };
          }
          console.log(`Agent ${player.id} walking towards ${otherPlayer.id}...`, destination);
          movePlayer(game, now, player, destination);
        }
        return;
      }
      if (member.status.kind === 'participating') {
        const started = member.status.started;
        if (conversation.isTyping && conversation.isTyping.playerId !== player.id) {
          // Wait for the other player to finish typing.
          return;
        }
        if (!conversation.lastMessage) {
          const isInitiator = conversation.creator === player.id;
          const awkwardDeadline = started + AWKWARD_CONVERSATION_TIMEOUT;
          // Send the first message if we're the initiator or if we've been waiting for too long.
          if (isInitiator || awkwardDeadline < now) {
            // Grab the lock on the conversation and send a "start" message.
            console.log(`${player.id} initiating conversation with ${otherPlayer.id}.`);
            const messageUuid = crypto.randomUUID();
            conversation.setIsTyping(now, player, messageUuid);
            this.startOperation(game, now, 'agentGenerateMessage', {
              worldId: game.worldId,
              playerId: player.id,
              agentId: this.id,
              conversationId: conversation.id,
              otherPlayerId: otherPlayer.id,
              messageUuid,
              type: 'start',
            });
            return;
          } else {
            // Wait on the other player to say something up to the awkward deadline.
            return;
          }
        }
        // See if the conversation has been going on too long and decide to leave.
        const tooLongDeadline = started + MAX_CONVERSATION_DURATION;
        if (tooLongDeadline < now || conversation.numMessages > MAX_CONVERSATION_MESSAGES) {
          console.log(`${player.id} leaving conversation with ${otherPlayer.id}.`);
          const messageUuid = crypto.randomUUID();
          conversation.setIsTyping(now, player, messageUuid);
          this.startOperation(game, now, 'agentGenerateMessage', {
            worldId: game.worldId,
            playerId: player.id,
            agentId: this.id,
            conversationId: conversation.id,
            otherPlayerId: otherPlayer.id,
            messageUuid,
            type: 'leave',
          });
          return;
        }
        // Wait for the awkward deadline if we sent the last message.
        if (conversation.lastMessage.author === player.id) {
          const awkwardDeadline = conversation.lastMessage.timestamp + AWKWARD_CONVERSATION_TIMEOUT;
          if (now < awkwardDeadline) {
            return;
          }
        }
        // Wait for a cooldown after the last message to simulate "reading" the message.
        const messageCooldown = conversation.lastMessage.timestamp + MESSAGE_COOLDOWN;
        if (now < messageCooldown) {
          return;
        }
        // Grab the lock and send a message!
        console.log(`${player.id} continuing conversation with ${otherPlayer.id}.`);
        const messageUuid = crypto.randomUUID();
        conversation.setIsTyping(now, player, messageUuid);
        this.startOperation(game, now, 'agentGenerateMessage', {
          worldId: game.worldId,
          playerId: player.id,
          agentId: this.id,
          conversationId: conversation.id,
          otherPlayerId: otherPlayer.id,
          messageUuid,
          type: 'continue',
        });
        return;
      }
    }
  }

  startOperation<Name extends keyof AgentOperations>(
    game: Game,
    now: number,
    name: Name,
    args: Omit<FunctionArgs<AgentOperations[Name]>, 'operationId'>,
  ) {
    if (this.inProgressOperation) {
      throw new Error(
        `Agent ${this.id} already has an operation: ${JSON.stringify(this.inProgressOperation)}`,
      );
    }
    const operationId = game.allocId('operations');
    console.log(`Agent ${this.id} starting operation ${name} (${operationId})`);
    game.scheduleOperation(name, { operationId, ...args } as any);
    this.inProgressOperation = {
      name,
      operationId,
      started: now,
    };
  }

  serialize(): SerializedAgent {
    return {
      id: this.id,
      playerId: this.playerId,
      toRemember: this.toRemember,
      lastConversation: this.lastConversation,
      lastInviteAttempt: this.lastInviteAttempt,
      inProgressOperation: this.inProgressOperation,
      plan: this.plan,
      seenItems: this.seenItems,
      lastSighting: this.lastSighting,
      lastAlertedItemId: this.lastAlertedItemId,
      talkedWith: Object.keys(this.talkedWith).length > 0 ? JSON.stringify(this.talkedWith) : undefined,
      lastActionError: this.lastActionError,
      approach: this.approach,
      lastBoardReadAt: this.lastBoardReadAt,
      lastThought: this.lastThought,
      lastThoughtAt: this.lastThoughtAt,
    };
  }
}

export const serializedAgent = {
  id: agentId,
  playerId: playerId,
  toRemember: v.optional(conversationId),
  lastConversation: v.optional(v.number()),
  lastInviteAttempt: v.optional(v.number()),
  inProgressOperation: v.optional(
    v.object({
      name: v.string(),
      operationId: v.string(),
      started: v.number(),
    }),
  ),
  plan: v.optional(v.string()),
  seenItems: v.optional(v.string()),
  lastSighting: v.optional(v.number()),
  lastAlertedItemId: v.optional(v.string()),
  talkedWith: v.optional(v.string()),
  lastActionError: v.optional(v.string()),
  approach: v.optional(v.string()),
  lastBoardReadAt: v.optional(v.number()),
  lastThought: v.optional(v.string()),
  lastThoughtAt: v.optional(v.number()),
};
export type SerializedAgent = ObjectType<typeof serializedAgent>;

type AgentOperations = typeof internal.aiTown.agentOperations;

export async function runAgentOperation(ctx: MutationCtx, operation: string, args: any) {
  let reference;
  switch (operation) {
    case 'agentRememberGift':
      reference = internal.aiTown.agentOperations.agentRememberGift;
      break;
    case 'agentRememberCraft':
      reference = internal.aiTown.agentOperations.agentRememberCraft;
      break;
    case 'agentRememberThought':
      reference = internal.aiTown.agentOperations.agentRememberThought;
      break;
    case 'agentRememberConversation':
      reference = internal.aiTown.agentOperations.agentRememberConversation;
      break;
    case 'agentGenerateMessage':
      reference = internal.aiTown.agentOperations.agentGenerateMessage;
      break;
    case 'agentDoSomething':
      reference = internal.aiTown.agentOperations.agentDoSomething;
      break;
    default:
      throw new Error(`Unknown operation: ${operation}`);
  }
  await ctx.scheduler.runAfter(0, reference, args);
}

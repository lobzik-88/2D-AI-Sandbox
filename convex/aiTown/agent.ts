import { ObjectType, v } from 'convex/values';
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
import { ACTIVITIES } from '../constants';
import { FunctionArgs } from 'convex/server';
import { MutationCtx } from '../_generated/server';
import { distance } from '../util/geometry';
import { internal } from '../_generated/api';
import { movePlayer, stopPlayer } from './movement';
import { parseStoredPlan, shiftPlan, serializePlan, shortThought } from './agentPlan';
import { getItemType } from './itemTypes';
import { getRecipe } from './crafting';
import { AGENT_VISION_RADIUS } from './perception';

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

  constructor(serialized: SerializedAgent) {
    const { id, lastConversation, lastInviteAttempt, inProgressOperation, plan, seenItems, lastSighting, lastAlertedItemId, talkedWith: talkedWithStr } = serialized;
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
      player.activity = { description: 'Торгуется', emoji: '🤝', until: now + 3000 };
    } else if (busyTrade) {
      if (!(player.activity && player.activity.until > now)) {
        player.activity = { description: 'Идёт на обмен', emoji: '🤝', until: now + 3000 };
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
      // Drop a non-trade plan (e.g. mining) so the next tick goes straight to the LLM
      // decision that can emit trade_accept / trade_decline; never drop a plan that already
      // contains the answer, otherwise the answer would be lost before execution.
      const queued = parseStoredPlan(this.plan);
      if (queued.length > 0 && !queued.some((a) => a.type === 'trade_accept' || a.type === 'trade_decline')) {
        this.plan = undefined;
        this.planUrgent = false;
      }
    }

    const decisionArgs = () => ({
      worldId: game.worldId,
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
    });

    // --- En-route sighting (owner 20.12) ---
    // While walking, a NEW item in sight gives the MODEL a choice: "заметил X на (x,y) — поднять /
    // пройти мимо / сменить цель". Nothing is interrupted deterministically.
    if (!conversation && !this.inProgressOperation && !inActiveTrade && player.pathfinding) {
      const SIGHTING_COOLDOWN_MS = 15_000;
      const busyOther = [...game.world.agents.values()].some(
        (ag) =>
          ag.id !== this.id &&
          ag.inProgressOperation &&
          ag.inProgressOperation.name === 'agentDoSomething' &&
          now - ag.inProgressOperation.started < 15_000,
      );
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
          let nm = info?.name ?? it.type;
          const cap = it.capsule;
          if (it.type === 'under_crafting' && cap) {
            const rec = getRecipe(cap.recipeId);
            const outInfo = rec ? getItemType(rec.output) : undefined;
            const pct = cap.durationMs > 0 ? Math.round((100 * cap.progressMs) / cap.durationMs) : 0;
            nm = `Заготовка: ${outInfo?.name ?? cap.recipeId} (готово ${pct}%)`;
          }
          const dist = Math.round(distance(player.position, it.position) * 10) / 10;
          const notice =
            `Во время движения ты заметил(а): ${nm} (itemId ${it.id}) на (` +
            `${Math.floor(it.position.x)}, ${Math.floor(it.position.y)}), ${dist} тайл. Ты идёшь дальше. ` +
            `Реши сам: поднять (move к координатам предмета, затем pick_up), пройти мимо ` +
            `(record_thought или ничего) или сменить цель (move в другую точку).`;
          this.lastSighting = now;
          this.lastAlertedItemId = it.id;
          this.startOperation(game, now, 'agentDoSomething', { ...decisionArgs(), notice });
          return;
        }
      }
    }

    // --- Plan consumption (das-20) ---
    // NOTE: do NOT skip plan consumption on incomingInvite — the NPC's own plan IS the
    // trade_accept/trade_decline answer; skipping it looped decisions forever.
    if (!conversation && !this.inProgressOperation) {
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
        if (inActiveTrade && !['trade_offer', 'trade_confirm', 'trade_cancel', 'record_thought', 'wait'].includes(action.type)) {
          // While in a trade, drop everything that is not about the trade.
          this.plan = next.rest.length ? serializePlan(next.rest) : undefined;
          return;
        }
        switch (action.type) {
          case 'wait':
            player.activity = { description: 'ждёт', emoji: '⏳', until: now + action.seconds * 1000 };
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
          case 'record_thought':
            player.activity = {
              description: shortThought(action.text),
              emoji: '💭',
              until: now + 5000,
            };
            break;
          case 'activity': {
            const a = ACTIVITIES[action.index];
            if (a && a.active !== false) {
              player.activity = { description: a.description, emoji: a.emoji, until: now + a.duration };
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
            try { game.handleInput(now, 'plantSeed', { playerId: player.id, plotId: action.plotId }); } catch { /* ignore */ }
            break;
          case 'water_plot':
            try { game.handleInput(now, 'waterPlot', { playerId: player.id, plotId: action.plotId }); } catch { /* ignore */ }
            break;
          case 'harvest_plot':
            try { game.handleInput(now, 'harvestPlot', { playerId: player.id, plotId: action.plotId }); } catch { /* ignore */ }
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
        }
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
    // One shared local model: let only one agent decide at a time, otherwise requests pile up
    // in the single llama-server slot and wait long enough to hit the HTTP timeout.
    const anotherAgentBusy = [...game.world.agents.values()].some(
      (ag) =>
        ag.id !== this.id &&
        ag.inProgressOperation &&
        ag.inProgressOperation.name === 'agentDoSomething' &&
        now - ag.inProgressOperation.started < 15_000,
    );
    if (!conversation && !doingActivity && !anotherAgentBusy && (!player.pathfinding || !recentlyAttemptedInvite)) {
      this.startOperation(game, now, 'agentDoSomething', decisionArgs());
      return;
    }
    // Accept or reject an invite right away, before remembering past conversations,
    // so a fresh invite (especially from a human) is not delayed by memory summaries.
    if (conversation && member && member.status.kind === 'invited') {
      const [otherPlayerId] = [...conversation.participants.entries()].find(
        ([id]) => id !== player.id,
      )!;
      const otherPlayer = game.world.players.get(otherPlayerId)!;
      // Accept a conversation with another agent with some probability and with
      // a human unconditionally.
      if (otherPlayer.human || Math.random() < INVITE_ACCEPT_PROBABILITY) {
        console.log(`Agent ${player.id} accepting invite from ${otherPlayer.id}`);
        conversation.acceptInvite(game, player);
        // Stop moving so we can start walking towards the other player.
        if (player.pathfinding) {
          delete player.pathfinding;
        }
      } else {
        console.log(`Agent ${player.id} rejecting invite from ${otherPlayer.id}`);
        conversation.rejectInvite(game, now, player);
      }
      return;
    }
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
};
export type SerializedAgent = ObjectType<typeof serializedAgent>;

type AgentOperations = typeof internal.aiTown.agentOperations;

export async function runAgentOperation(ctx: MutationCtx, operation: string, args: any) {
  let reference;
  switch (operation) {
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

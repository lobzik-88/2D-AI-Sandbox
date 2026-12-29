import { ACTIVITIES, type ActivityRequirement } from '../constants';
import type { Locale } from '../i18n';
import { stFor } from '../i18n/server';
import type { AgentPerception } from './perception';
import { EQUIPMENT_SLOTS, getItemType, isEdibleItem } from './itemTypes';
import { canGather } from './forage';
import { validateNoteText, BOARD_MAX_NOTES } from './board';
import { shopByZone, canSellToShop, shopDef, buyPrice } from './shop';
import { chooseTargetShop } from './agentApproach';
import { HOUSE_MODEL_IDS, HOUSE_PRICES } from './lands';
import { MILL_CELL_CAPACITY, MILL_LOAD_FULL_ERROR } from './mill';

export const MAX_ACTIONS_PER_PLAN = 4;

/**
 * Заменяет внутренние id игроков (p:N) в тексте на имена.
 * Модель иногда пишет id в record_thought («Кошелёк у этого (p:13)…») —
 * наружу (activity, память, история, хроника) id не отдаём.
 */
export function replacePlayerIdsInText(
  text: string,
  names?: Record<string, string> | Map<string, string> | null,
  fallback = 'сосед',
): string {
  if (!text) return text;
  if (!names) return text.replace(/\bp:\d+\b/g, fallback);
  const lookup = (id: string): string | undefined =>
    names instanceof Map ? names.get(id) : (names as Record<string, string>)[id];
  return text.replace(/\bp:\d+\b/g, (id) => lookup(id) ?? fallback);
}

// ---------------------------------------------------------------------------
// Activity availability
// ---------------------------------------------------------------------------

/** Minimal self-shape needed to check activity requirements. */
export type ActivitySelf = {
  zoneId?: string;
  inventory: Record<string, number>;
  equipment: { itemType: string }[];
};

/**
 * Check whether an activity is available for this agent's current state.
 * Returns `undefined` if available, otherwise a rejection reason string.
 *
 * Rules:
 *  - `zones` set → `self.zoneId` must be in the list.
 *  - `items` set → at least one must be in inventory OR equipment.
 *  - Both empty/absent → available everywhere.
 */
export function activityAvailable(
  activityIndex: number,
  self: ActivitySelf,
): string | undefined {
  const act = ACTIVITIES[activityIndex];
  if (!act || act.active === false) {
    return 'activity is inactive';
  }
  const req = act.requires;
  if (!req) return undefined;

  // Zone check
  if (req.zones && req.zones.length > 0) {
    if (!self.zoneId || !req.zones.includes(self.zoneId)) {
      return `requires zone: ${req.zones.join(', ')}`;
    }
  }

  // Item check
  if (req.items && req.items.length > 0) {
    // Collect all item types the agent has (inventory + equipped)
    const owned = new Set<string>();
    for (const [itemType, count] of Object.entries(self.inventory)) {
      if (count > 0) owned.add(itemType);
    }
    for (const eq of self.equipment) {
      owned.add(eq.itemType);
    }
    const hasAny = req.items.some((id) => owned.has(id));
    if (!hasAny) {
      return `requires item: ${req.items.join(', ')}`;
    }
  }

  return undefined;
}

// ---------------------------------------------------------------------------
// Action types
// ---------------------------------------------------------------------------

export type AgentAction =
  | { type: 'wait'; seconds: number }
  | { type: 'move'; x: number; y: number }
  | { type: 'pick_up'; itemId: string }
  | { type: 'drop'; itemType: string }
  | { type: 'equip'; itemType: string }
  | { type: 'unequip'; slot: string }
  | { type: 'record_thought'; text: string }
  | { type: 'activity'; index: number }
  | { type: 'trade_open'; playerId: string; kind?: 'trade' | 'gift' }
  | { type: 'trade_offer'; tradeId: string; items: { itemType: string; count: number }[]; gold: number }
  | { type: 'trade_confirm'; tradeId: string; confirmed: boolean }
  | { type: 'trade_cancel'; tradeId: string }
  | { type: 'trade_accept'; inviteId: string }
  | { type: 'trade_decline'; inviteId: string }
  | { type: 'shop'; lines: { itemType: string; qty: number }[] }
  | { type: 'craft'; recipeId: string }
  | { type: 'plant_seed'; plotId: string; seedType?: 'wheat' | 'flax' }
  | { type: 'water_plot'; plotId: string }
  | { type: 'harvest_plot'; plotId: string }
  | { type: 'steal_crop'; plotId: string }
  | { type: 'pick_apple'; treeId: string }
  | { type: 'steal_apple'; treeId: string }
  | { type: 'mill_load'; count: number }
  | { type: 'mill_take' }
  | { type: 'mill_steal'; ownerId: string }
  | { type: 'gather_node'; nodeId: string }
  | { type: 'fish' }
  | { type: 'collect_water' }
  | { type: 'experiment'; items: { itemType: string; count: number }[] }
  | { type: 'talk'; playerId: string }
  | { type: 'talk_accept' }
  | { type: 'talk_decline' }
  | { type: 'post_note'; text: string }
  | { type: 'remove_note'; noteId: string }
  | { type: 'read_note'; noteId: string }
  | { type: 'eat'; itemType: string }
  | { type: 'vote'; ballotId: string; optionId: string }
  | { type: 'build_deposit'; siteId?: string; sticks?: number; stones?: number; gold?: number; items?: { itemType: string; count: number }[] }
  | { type: 'buy_land'; landId: string }
  | { type: 'build_house'; landId: string; model?: string };

export const AGENT_ACTION_TYPES = [
  'wait',
  'move',
  'pick_up',
  'drop',
  'equip',
  'unequip',
  'record_thought',
  'activity',
  'trade_open',
  'trade_offer',
  'trade_confirm',
  'trade_cancel',
  'trade_accept',
  'trade_decline',
  'shop',
  'craft',
  'plant_seed',
  'water_plot',
  'harvest_plot',
  'steal_crop',
  'pick_apple',
  'steal_apple',
  'mill_load',
  'mill_take',
  'mill_steal',
  'gather_node',
  'fish',
  'collect_water',
  'experiment',
  'talk',
  'talk_accept',
  'talk_decline',
  'post_note',
  'remove_note',
  'read_note',
  'eat',
  'vote',
  'build_deposit',
  'buy_land',
  'build_house',
] as const;

const KNOWN_TYPES: Set<string> = new Set<string>(AGENT_ACTION_TYPES);

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/**
 * Try to extract a JSON array or { "actions": [...] } from raw text.
 * Returns the first JSON value found (array or object).
 */
function extractJson(raw: string): unknown | null {
  // 1) Try parsing the whole string as JSON
  try {
    return JSON.parse(raw);
  } catch {
    // not top-level JSON
  }

  // 2) Look for [ ... ] or { ... } blocks
  const candidates: string[] = [];
  // Match [...] blocks
  const arrayRe = /\[([\s\S]*?)\]/g;
  let m: RegExpExecArray | null;
  while ((m = arrayRe.exec(raw)) !== null) {
    candidates.push(m[0]);
  }
  // Match { ... } blocks (simple balanced brace counting)
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== '{') continue;
    let depth = 0;
    for (let j = i; j < raw.length; j++) {
      if (raw[j] === '{') depth++;
      else if (raw[j] === '}') {
        depth--;
        if (depth === 0) {
          candidates.push(raw.slice(i, j + 1));
          i = j;
          break;
        }
      }
    }
  }

  for (const c of candidates) {
    try {
      return JSON.parse(c);
    } catch {
      // skip
    }
  }

  return null;
}

/** Validate a single parsed action candidate and return typed action or error */
function tryParseEntry(entry: unknown): { ok: true; action: AgentAction } | { ok: false; error: string } {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return { ok: false, error: 'action entry is not an object' };
  }

  const obj: Record<string, unknown> = entry as Record<string, unknown>;
  const type = typeof obj.type === 'string' ? obj.type : '';

  if (!KNOWN_TYPES.has(type)) {
    return { ok: false, error: `unknown action type "${type}"` };
  }

  switch (type) {
    case 'wait': {
      const s = obj.seconds;
      if (typeof s !== 'number' || !Number.isFinite(s)) {
        return { ok: false, error: 'wait.seconds must be a finite number' };
      }
      if (s < 1 || s > 60) {
        return { ok: false, error: `wait.seconds must be 1..60, got ${s}` };
      }
      return { ok: true, action: { type: 'wait', seconds: s } };
    }

    case 'move': {
      const x = obj.x;
      const y = obj.y;
      if (typeof x !== 'number' || !Number.isFinite(x)) {
        return { ok: false, error: 'move.x must be a finite number' };
      }
      if (typeof y !== 'number' || !Number.isFinite(y)) {
        return { ok: false, error: 'move.y must be a finite number' };
      }
      return { ok: true, action: { type: 'move', x, y } };
    }

    case 'pick_up': {
      const id = obj.itemId;
      if (typeof id !== 'string' || id.length === 0) {
        return { ok: false, error: 'pick_up.itemId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'pick_up', itemId: id } };
    }

    case 'drop': {
      const t = obj.itemType;
      if (typeof t !== 'string' || t.length === 0) {
        return { ok: false, error: 'drop.itemType must be a non-empty string' };
      }
      return { ok: true, action: { type: 'drop', itemType: t } };
    }

    case 'equip': {
      const t = obj.itemType;
      if (typeof t !== 'string' || t.length === 0) {
        return { ok: false, error: 'equip.itemType must be a non-empty string' };
      }
      return { ok: true, action: { type: 'equip', itemType: t } };
    }

    case 'unequip': {
      const slot = obj.slot;
      if (typeof slot !== 'string' || !EQUIPMENT_SLOTS.some((s) => s.slot === slot)) {
        return { ok: false, error: 'unknown equipment slot' };
      }
      return { ok: true, action: { type: 'unequip', slot } };
    }

    case 'record_thought': {
      const txt = obj.text;
      if (typeof txt !== 'string' || txt.length === 0) {
        return { ok: false, error: 'record_thought.text must be a non-empty string' };
      }
      if (txt.length > 300) {
        return { ok: false, error: `record_thought.text must be ≤ 300 chars, got ${txt.length}` };
      }
      return { ok: true, action: { type: 'record_thought', text: txt } };
    }

    case 'activity': {
      const idx = obj.index;
      if (typeof idx !== 'number' || !Number.isInteger(idx)) {
        return { ok: false, error: 'activity.index must be an integer' };
      }
      if (idx < 0 || idx >= ACTIVITIES.length) {
        return { ok: false, error: 'activity.index must point to an active activity' };
      }
      if (ACTIVITIES[idx].active === false) {
        return { ok: false, error: 'activity.index must point to an active activity' };
      }
      return { ok: true, action: { type: 'activity', index: idx } };
    }

    case 'trade_open': {
      const pid = obj.playerId;
      if (typeof pid !== 'string' || pid.length === 0) {
        return { ok: false, error: 'trade_open.playerId must be a non-empty string' };
      }
      const rawKind = obj.kind;
      if (rawKind !== undefined && rawKind !== null && rawKind !== '' && rawKind !== 'trade' && rawKind !== 'gift') {
        return { ok: false, error: 'trade_open.kind must be "trade" or "gift"' };
      }
      const kind = rawKind === 'gift' ? ('gift' as const) : rawKind === 'trade' ? ('trade' as const) : undefined;
      return { ok: true, action: kind ? { type: 'trade_open', playerId: pid, kind } : { type: 'trade_open', playerId: pid } };
    }

    case 'trade_offer': {
      const tid = obj.tradeId;
      if (typeof tid !== 'string' || tid.length === 0) {
        return { ok: false, error: 'trade_offer.tradeId must be a non-empty string' };
      }
      const items = obj.items;
      if (!Array.isArray(items)) {
        return { ok: false, error: 'trade_offer.items must be an array' };
      }
      for (const it of items) {
        if (!it || typeof it !== 'object' || Array.isArray(it)) {
          return { ok: false, error: 'trade_offer.items entry must be an object' };
        }
        const itemType = it.itemType;
        if (typeof itemType !== 'string' || itemType.length === 0) {
          return { ok: false, error: 'trade_offer.items[].itemType must be a non-empty string' };
        }
        const count = it.count;
        if (typeof count !== 'number' || !Number.isInteger(count) || count <= 0) {
          return { ok: false, error: 'trade_offer.items[].count must be a positive integer' };
        }
      }
      const gold = obj.gold;
      if (typeof gold !== 'number' || !Number.isInteger(gold) || gold < 0) {
        return { ok: false, error: 'trade_offer.gold must be a non-negative integer' };
      }
      return {
        ok: true,
        action: { type: 'trade_offer', tradeId: tid, items, gold },
      };
    }

    case 'shop': {
      const lines = obj.lines;
      if (!Array.isArray(lines) || lines.length === 0 || lines.length > 8) {
        return { ok: false, error: 'shop.lines must be an array of 1..8 {itemType, qty} entries' };
      }
      for (const l of lines) {
        if (!l || typeof l !== 'object' || Array.isArray(l)) {
          return { ok: false, error: 'shop.lines entry must be an object' };
        }
        const itemType = (l as any).itemType;
        if (typeof itemType !== 'string' || itemType.length === 0) {
          return { ok: false, error: 'shop.lines[].itemType must be a non-empty string' };
        }
        const qty = (l as any).qty;
        if (typeof qty !== 'number' || !Number.isInteger(qty) || qty === 0) {
          return { ok: false, error: 'shop.lines[].qty must be a non-zero integer' };
        }
      }
      return { ok: true, action: { type: 'shop', lines: lines as { itemType: string; qty: number }[] } };
    }

    case 'craft': {
      const rid = obj.recipeId;
      if (typeof rid !== 'string' || rid.length === 0) {
        return { ok: false, error: 'craft.recipeId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'craft', recipeId: rid } };
    }

    case 'plant_seed': {
      const pid = obj.plotId;
      if (typeof pid !== 'string' || pid.length === 0) {
        return { ok: false, error: 'plant_seed.plotId must be a non-empty string' };
      }
      const st = obj.seedType;
      if (st !== undefined && st !== 'wheat' && st !== 'flax') {
        return { ok: false, error: 'plant_seed.seedType must be "wheat" or "flax"' };
      }
      return { ok: true, action: { type: 'plant_seed', plotId: pid, ...(st ? { seedType: st as 'wheat' | 'flax' } : {}) } };
    }

    case 'water_plot': {
      const pid = obj.plotId;
      if (typeof pid !== 'string' || pid.length === 0) {
        return { ok: false, error: 'water_plot.plotId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'water_plot', plotId: pid } };
    }

    case 'harvest_plot': {
      const pid = obj.plotId;
      if (typeof pid !== 'string' || pid.length === 0) {
        return { ok: false, error: 'harvest_plot.plotId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'harvest_plot', plotId: pid } };
    }

    case 'steal_crop': {
      const pid = obj.plotId;
      if (typeof pid !== 'string' || pid.length === 0) {
        return { ok: false, error: 'steal_crop.plotId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'steal_crop', plotId: pid } };
    }

    case 'pick_apple': {
      const tid = obj.treeId;
      if (typeof tid !== 'string' || tid.length === 0) {
        return { ok: false, error: 'pick_apple.treeId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'pick_apple', treeId: tid } };
    }

    case 'steal_apple': {
      const tid = obj.treeId;
      if (typeof tid !== 'string' || tid.length === 0) {
        return { ok: false, error: 'steal_apple.treeId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'steal_apple', treeId: tid } };
    }

    case 'mill_load': {
      const count = obj.count;
      if (typeof count !== 'number' || !Number.isFinite(count) || !Number.isInteger(count) || count <= 0 || count > 100) {
        return { ok: false, error: 'mill_load.count must be a positive integer ≤ 100' };
      }
      return { ok: true, action: { type: 'mill_load', count } };
    }

    case 'mill_take':
      return { ok: true, action: { type: 'mill_take' } };

    case 'mill_steal': {
      const ownerId = obj.ownerId;
      if (typeof ownerId !== 'string' || ownerId.length === 0) {
        return { ok: false, error: 'mill_steal.ownerId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'mill_steal', ownerId } };
    }

    case 'gather_node': {
      const nid = obj.nodeId;
      if (typeof nid !== 'string' || nid.length === 0) {
        return { ok: false, error: 'gather_node.nodeId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'gather_node', nodeId: nid } };
    }

    case 'fish':
    case 'collect_water':
    case 'talk_accept':
    case 'talk_decline':
      // no payload fields required (extra fields are ignored)
      return { ok: true, action: { type } as AgentAction };

    case 'post_note': {
      const text = obj.text;
      if (typeof text !== 'string' || text.length === 0) {
        return { ok: false, error: 'post_note.text must be a non-empty string' };
      }
      return { ok: true, action: { type: 'post_note', text } };
    }

    case 'remove_note': {
      const noteId = obj.noteId;
      if (typeof noteId !== 'string' || noteId.length === 0) {
        return { ok: false, error: 'remove_note.noteId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'remove_note', noteId } };
    }

    case 'read_note': {
      const noteId = obj.noteId;
      if (typeof noteId !== 'string' || noteId.length === 0) {
        return { ok: false, error: 'read_note.noteId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'read_note', noteId } };
    }

    case 'eat': {
      const itemType = obj.itemType;
      if (typeof itemType !== 'string' || itemType.length === 0) {
        return { ok: false, error: 'eat.itemType must be a non-empty string' };
      }
      return { ok: true, action: { type: 'eat', itemType } };
    }

    case 'vote': {
      const ballotId = obj.ballotId;
      const optionId = obj.optionId;
      if (typeof ballotId !== 'string' || ballotId.length === 0) {
        return { ok: false, error: 'vote.ballotId must be a non-empty string' };
      }
      if (typeof optionId !== 'string' || optionId.length === 0) {
        return { ok: false, error: 'vote.optionId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'vote', ballotId, optionId } };
    }

    case 'build_deposit': {
      const out: { type: 'build_deposit'; siteId?: string; sticks?: number; stones?: number; gold?: number; items?: { itemType: string; count: number }[] } = {
        type: 'build_deposit',
      };
      if (obj.siteId !== undefined) {
        if (typeof obj.siteId !== 'string' || obj.siteId.length === 0) {
          return { ok: false, error: 'build_deposit.siteId must be a non-empty string' };
        }
        out.siteId = obj.siteId;
      }
      for (const key of ['sticks', 'stones', 'gold'] as const) {
        const raw = obj[key];
        if (raw === undefined) continue;
        if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) {
          return { ok: false, error: `build_deposit.${key} must be a non-negative integer` };
        }
        if (raw > 0) out[key] = raw;
      }
      // Предметные требования стройки (молотки/ножи/верёвки; владелец, 27.12.2026): items: [{itemType, count}].
      if (obj.items !== undefined) {
        if (!Array.isArray(obj.items)) {
          return { ok: false, error: 'build_deposit.items must be an array' };
        }
        const items: { itemType: string; count: number }[] = [];
        for (const raw of obj.items) {
          if (!raw || typeof raw !== 'object') {
            return { ok: false, error: 'build_deposit.items[] entries must be objects' };
          }
          const it = raw as { itemType?: unknown; count?: unknown };
          if (typeof it.itemType !== 'string' || it.itemType.length === 0) {
            return { ok: false, error: 'build_deposit.items[].itemType must be a non-empty string' };
          }
          if (typeof it.count !== 'number' || !Number.isInteger(it.count) || it.count <= 0) {
            return { ok: false, error: 'build_deposit.items[].count must be a positive integer' };
          }
          items.push({ itemType: it.itemType, count: it.count });
        }
        if (items.length > 0) out.items = items;
      }
      const itemTotal = (out.items ?? []).reduce((n, it) => n + it.count, 0);
      if ((out.sticks ?? 0) + (out.stones ?? 0) + (out.gold ?? 0) + itemTotal <= 0) {
        return { ok: false, error: 'build_deposit needs at least one of sticks/stones/gold > 0 or items' };
      }
      return { ok: true, action: out };
    }

    case 'buy_land': {
      const landId = obj.landId;
      if (typeof landId !== 'string' || landId.length === 0) {
        return { ok: false, error: 'buy_land.landId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'buy_land', landId } };
    }

    case 'build_house': {
      const landId = obj.landId;
      if (typeof landId !== 'string' || landId.length === 0) {
        return { ok: false, error: 'build_house.landId must be a non-empty string' };
      }
      const out: { type: 'build_house'; landId: string; model?: string } = {
        type: 'build_house',
        landId,
      };
      if (obj.model !== undefined) {
        if (typeof obj.model !== 'string' || obj.model.length === 0) {
          return { ok: false, error: 'build_house.model must be a non-empty string' };
        }
        if (!(HOUSE_MODEL_IDS as readonly string[]).includes(obj.model)) {
          return { ok: false, error: 'build_house.model must be one of cottage, cottage_1, cottage_2' };
        }
        out.model = obj.model;
      }
      return { ok: true, action: out };
    }

    case 'experiment': {
      const items = obj.items;
      if (!Array.isArray(items)) {
        return { ok: false, error: 'experiment.items must be an array' };
      }
      if (items.length === 0) {
        return { ok: false, error: 'experiment items must be a non-empty array' };
      }
      for (const it of items) {
        if (!it || typeof it !== 'object' || Array.isArray(it)) {
          return { ok: false, error: 'experiment.items entry must be an object' };
        }
        const itemType = (it as any).itemType;
        if (typeof itemType !== 'string' || itemType.length === 0) {
          return { ok: false, error: 'experiment.items[].itemType must be a non-empty string' };
        }
        const count = (it as any).count;
        if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
          return { ok: false, error: 'experiment.items[].count must be a positive integer (≥ 1)' };
        }
      }
      return {
        ok: true,
        action: { type: 'experiment', items: items as { itemType: string; count: number }[] },
      };
    }

    case 'talk': {
      const pid = obj.playerId;
      if (typeof pid !== 'string' || pid.length === 0) {
        return { ok: false, error: 'talk.playerId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'talk', playerId: pid } };
    }

    case 'trade_confirm': {
      const tid = obj.tradeId;
      if (typeof tid !== 'string' || tid.length === 0) {
        return { ok: false, error: 'trade_confirm.tradeId must be a non-empty string' };
      }
      const confirmed = obj.confirmed;
      if (typeof confirmed !== 'boolean') {
        return { ok: false, error: 'trade_confirm.confirmed must be a boolean' };
      }
      return { ok: true, action: { type: 'trade_confirm', tradeId: tid, confirmed } };
    }

    case 'trade_cancel': {
      const tid = obj.tradeId;
      if (typeof tid !== 'string' || tid.length === 0) {
        return { ok: false, error: 'trade_cancel.tradeId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'trade_cancel', tradeId: tid } };
    }

    case 'trade_accept': {
      const iid = obj.inviteId;
      if (typeof iid !== 'string' || iid.length === 0) {
        return { ok: false, error: 'trade_accept.inviteId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'trade_accept', inviteId: iid } };
    }

    case 'trade_decline': {
      const iid = obj.inviteId;
      if (typeof iid !== 'string' || iid.length === 0) {
        return { ok: false, error: 'trade_decline.inviteId must be a non-empty string' };
      }
      return { ok: true, action: { type: 'trade_decline', inviteId: iid } };
    }

    default: {
      // unreachable
      return { ok: false, error: `unknown action type "${type}"` };
    }
  }
}

/**
 * Parse agent actions from raw text.
 * Accepts: a bare JSON array, an object { "actions": [...] }, or JSON
 * embedded in prose / markdown fences.
 * Returns only well-formed entries (up to MAX_ACTIONS_PER_PLAN).
 */
export function parseAgentActions(raw: string): { actions: AgentAction[]; errors: string[] } {
  const errors: string[] = [];
  const valid: AgentAction[] = [];
  const parsed = extractJson(raw);

  if (parsed === null) {
    errors.push('no valid JSON array or object found in input');
    return { actions: [], errors };
  }

  let entries: unknown[] = [];
  if (Array.isArray(parsed)) {
    entries = parsed;
  } else if (parsed && typeof parsed === 'object' && 'actions' in parsed) {
    const val = (parsed as Record<string, unknown>)['actions'];
    if (Array.isArray(val)) {
      entries = val;
    } else {
      errors.push('top-level object has non-array "actions"');
    }
  } else {
    errors.push('JSON did not resolve to an array or { actions: [...] }');
  }

  let validBeyondLimit = false;

  for (const entry of entries) {
    const result = tryParseEntry(entry);
    if (result.ok) {
      if (valid.length >= MAX_ACTIONS_PER_PLAN) {
        validBeyondLimit = true;
        continue; // count it but don't push
      }
      valid.push(result.action);
    } else {
      errors.push(`invalid entry: ${result.error}`);
    }
  }

  if (validBeyondLimit) {
    errors.push(`too many actions (max ${MAX_ACTIONS_PER_PLAN})`);
  }

  return { actions: valid.slice(0, MAX_ACTIONS_PER_PLAN), errors };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Validate a single action against the agent's perception snapshot.
 * Returns an error string or `undefined` if the action is allowed.
 */
export function validateAgentAction(
  action: AgentAction,
  perception: AgentPerception,
  opts?: { mapWidth?: number; mapHeight?: number; lang?: Locale },
): string | undefined {
  const lang: Locale = opts?.lang ?? 'ru';
  const s = (ru: string, params?: Record<string, string | number>) => stFor(lang, ru, params);
  const mapWidth = opts?.mapWidth ?? perception.map.width;
  const mapHeight = opts?.mapHeight ?? perception.map.height;

  switch (action.type) {
    case 'wait': {
      if (action.seconds < 1 || action.seconds > 60) {
        return `wait requires seconds 1..60, got ${action.seconds}`;
      }
      return undefined;
    }

    case 'move': {
      if (!Number.isInteger(action.x) || !Number.isInteger(action.y)) {
        return 'move needs integer tile coordinates';
      }
      if (action.x < 0 || action.x >= mapWidth) {
        return `move x=${action.x} out of bounds [0, ${mapWidth})`;
      }
      if (action.y < 0 || action.y >= mapHeight) {
        return `move y=${action.y} out of bounds [0, ${mapHeight})`;
      }
      return undefined;
    }

    case 'pick_up': {
      const visibleIds = new Set(perception.visible.items.map((i) => i.id));
      if (!visibleIds.has(action.itemId)) {
        return `item "${action.itemId}" is not visible`;
      }
      return undefined;
    }

    case 'drop': {
      const inv = perception.self.inventory;
      if (!inv[action.itemType] || inv[action.itemType] <= 0) {
        return `you don't have ${action.itemType}`;
      }
      return undefined;
    }

    case 'equip': {
      const inv = perception.self.inventory;
      if (!inv[action.itemType] || inv[action.itemType] <= 0) {
        return 'item not in inventory';
      }
      if (!getItemType(action.itemType)?.equipSlot) {
        return 'item is not equippable';
      }
      return undefined;
    }

    case 'unequip': {
      const hasSlot = perception.self.equipment.some((e) => e.slot === action.slot);
      if (!hasSlot) {
        return 'slot is empty';
      }
      return undefined;
    }

    case 'record_thought': {
      if (action.text.length === 0) {
        return 'record_thought.text must be non-empty';
      }
      if (action.text.length > 300) {
        return `record_thought.text must be ≤ 300 chars, got ${action.text.length}`;
      }
      return undefined;
    }

    case 'activity': {
      const err = activityAvailable(action.index, {
        zoneId: perception.self.zoneId,
        inventory: perception.self.inventory,
        equipment: perception.self.equipment.map((e) => ({ itemType: e.itemType })),
      });
      if (err) {
        return `activity.index ${action.index}: ${err}`;
      }
      return undefined;
    }

    case 'trade_accept':
    case 'trade_decline': {
      const ids = new Set(perception.tradeInvites.map((i) => i.id));
      if (!ids.has(action.inviteId)) {
        return `unknown trade invite "${action.inviteId}"`;
      }
      return undefined;
    }

    case 'talk_accept':
    case 'talk_decline': {
      if (!perception.conversationInvite?.playerId) {
        return `${action.type}: no incoming conversation invite`;
      }
      return undefined;
    }

    case 'post_note': {
      const vRes = validateNoteText(action.text);
      if (!vRes.ok) return vRes.error;
      const boards = perception.boards ?? [];
      if (boards.length > 0 && boards.every((b) => b.notes.length >= BOARD_MAX_NOTES)) {
        return s('post_note: все доски заполнены');
      }
      return undefined;
    }

    case 'remove_note': {
      const notes = (perception.boards ?? []).flatMap((b) => b.notes);
      const note = notes.find((n) => n.id === action.noteId);
      if (!note) return 'remove_note: unknown noteId';
      // Снимать можно любую записку (свою или чужую) — доска расчищается от спама (24.12.2026).
      return undefined;
    }

    case 'read_note': {
      const notes = (perception.boards ?? []).flatMap((b) => b.notes);
      if (!notes.some((n) => n.id === action.noteId)) {
        return 'read_note: unknown noteId';
      }
      return undefined;
    }

    case 'eat': {
      const it = (perception.self.inventoryInfo ?? []).find((i) => i.itemType === action.itemType);
      if (!it || !isEdibleItem(action.itemType)) {
        return s(s('eat: в карманах нет «{item}» (или это несъедобно)'), { item: action.itemType });
      }
      return undefined;
    }

    case 'vote': {
      const voting = perception.voting;
      if (!voting || !voting.enabled || !voting.ballot) {
        return s('vote: сейчас голосования нет');
      }
      if (voting.ballot.status !== 'open') {
        return s('vote: голосование уже закрыто');
      }
      if (action.ballotId !== voting.ballot.id) {
        return s('vote: голосование изменилось — возьми ballotId из voting.ballot.id');
      }
      if (!voting.ballot.options.some((o) => o.id === action.optionId)) {
        return s('vote: нет такого варианта в voting.ballot.options');
      }
      return undefined;
    }

    case 'build_deposit': {
      const sticks = action.sticks ?? 0;
      const stones = action.stones ?? 0;
      const gold = action.gold ?? 0;
      const items = action.items ?? [];
      const itemTotal = items.reduce((n, it) => n + it.count, 0);
      const moneyTotal = sticks + stones + gold;
      if (moneyTotal + itemTotal <= 0) {
        return s('build_deposit: нечего вносить');
      }
      const inv = perception.self.inventory ?? {};
      const sites = perception.constructions ?? [];
      let site = action.siteId ? sites.find((s) => s.id === action.siteId) : undefined;
      if (!site && !action.siteId) {
        // Без siteId выбираем активную стройку, куда этот игрок может вносить (не завершённую).
        const building = sites.filter((s) => s.status === 'building');
        site = building.find((s) => s.canContribute !== false) ?? building[0] ?? sites[0];
      }
      if (!site) return s('build_deposit: стройка не найдена');
      if (site.status === 'completed') return s('build_deposit: стройка уже завершена');
      if (site.canContribute === false) return s('build_deposit: в частную стройку может вносить только владелец');
      if (moneyTotal > 0) {
        // Просит больше, чем есть, — это допустимо: движок заберёт всё, что есть,
        // и напишет «столько нет — забрали столько-то». Отклоняем только когда
        // нечего взять вообще (ни одного запрошенного ресурса в наличии).
        const haveSticks = inv.stick ?? 0;
        const haveStones = inv.stone ?? 0;
        const haveGold = perception.self.gold ?? 0;
        const takeSticks = Math.min(sticks, haveSticks);
        const takeStones = Math.min(stones, haveStones);
        const takeGold = Math.min(gold, haveGold);
        if (takeSticks + takeStones + takeGold <= 0) {
          return s(s('build_deposit: нечего вносить — в наличии палок {sticks}, камней {stones}, золота {gold}'), { sticks: haveSticks, stones: haveStones, gold: haveGold });
        }
      }
      if (items.length > 0) {
        // Предметные требования: молотки/ножи/верёвки (toolsRequired в снимке стройки).
        const reqs = site.toolsRequired ?? [];
        if (reqs.length === 0) {
          return s('build_deposit: эта стройка не принимает предметы (только палки/камни/золото)');
        }
        const missing = (site.toolsStatus ?? [])
          .filter((r: { label: string; have: number; need: number }) => r.have < r.need)
          .map((r: { label: string; need: number; have: number }) => s(s('{label} {have} из {need}'), { label: s(r.label), have: r.have, need: r.need }))
          .join(', ');
        for (const it of items) {
          const req = reqs.find((r: { itemTypes: string[] }) => r.itemTypes.includes(it.itemType));
          if (!req) {
            return s(s('build_deposit: стройке не нужен «{item}» — нужны: {labels}'), { item: it.itemType, labels: reqs.map((r: { label: string }) => s(r.label)).join(', ') });
          }
          if ((inv[it.itemType] ?? 0) <= 0) {
            const equipped = (perception.self.equipment ?? []).filter((e) => e.itemType === it.itemType).length;
            if (equipped <= 0) {
              return s(s('build_deposit: нет предмета «{item}» в инвентаре или в руках{suffix}'), { item: it.itemType, suffix: missing ? s(s(' (нужно сдать: {list})'), { list: missing }) : '' });
            }
          }
        }
      }
      return undefined;
    }

    case 'buy_land': {
      const land = (perception.lands ?? []).find(l => l.id === action.landId);
      if (!land) return s('buy_land: участок не найден');
      if (land.ownerId) return s('buy_land: участок уже куплен');
      if (!land.canBuy) return s(s('buy_land: не хватает золота — нужно {need}, есть {have}'), { need: land.price, have: perception.self.gold });
      return undefined;
    }

    case 'build_house': {
      const land = (perception.lands ?? []).find(l => l.id === action.landId);
      if (!land) return s('build_house: участок не найден');
      if (!land.ownerId) return s('build_house: участок ещё не куплен');
      if (land.ownerId !== perception.self.id) return s('build_house: это чужой участок');
      if (land.house) return s('build_house: дом уже строится или построен');
      const model = action.model ?? 'cottage';
      if (!(model in HOUSE_PRICES)) return s('build_house: неизвестная модель дома');
      return undefined;
    }

    case 'craft': {
      if (!perception.self.knownRecipes.includes(action.recipeId)) {
        return 'recipe is unknown to you';
      }
      // Заготовка не обязательна: по известному рецепту craft стартует новую капсулу
      // (хендлер itemInputs.craft умеет; 26.12.2026, аудит — знание снова исполнимо напрямую).
      return undefined;
    }

    case 'shop': {
      const stocks: Record<string, Record<string, number>> = {};
      for (const sh of perception.shops ?? []) {
        const m: Record<string, number> = {};
        for (const it of sh.items) m[it.itemType] = it.stock;
        stocks[sh.id] = m;
      }
      const target = chooseTargetShop(action.lines, {
        currentZoneId: perception.self.zoneId,
        stocks,
      });
      if (!target) {
        return s('shop: нет лавки, которая может купить/продать эти позиции (проверь shops[])');
      }
      const curShop = (perception.shops ?? []).find((sh) => sh.id === target.id);
      const def = shopDef(target.id);
      let cost = 0;
      for (const line of action.lines) {
        if (line.qty > 0) {
          const lot = curShop?.items.find((it) => it.itemType === line.itemType);
          const price = lot?.buyPrice ?? buyPrice(line.itemType, target.id);
          if (!lot && price === undefined) {
            return s(s('shop: "{item}" не продаётся в лавке (qty>0 — покупка только из shops[].items[])'), { item: line.itemType });
          }
          const stock = lot ? lot.stock : (def?.initialStock[line.itemType] ?? 0);
          if (stock < line.qty) {
            return s(s('shop: в лавке недостаточно "{item}" (осталось {stock})'), { item: line.itemType, stock });
          }
          cost += line.qty * (price ?? 0);
        } else {
          const owned = perception.self.inventory[line.itemType] ?? 0;
          if (owned < -line.qty) {
            return s(s('shop: у тебя нет {n} x "{item}" на продажу (qty<0 — продажа; чтобы КУПИТЬ, поставь qty>0)'), { n: -line.qty, item: line.itemType });
          }
          if (!canSellToShop(line.itemType, target.id)) {
            return s(s('shop: "{item}" не принимают в этой лавке'), { item: line.itemType });
          }
        }
      }
      if (cost > (perception.self.gold ?? 0)) {
        return s(s('shop: не хватает золота (нужно {need}, у тебя {have})'), { need: cost, have: perception.self.gold ?? 0 });
      }
      return undefined;
    }

    case 'trade_open': {
      const visibleIds = new Set(perception.visible.agents.map((a) => a.id));
      if (!visibleIds.has(action.playerId)) {
        return `trade_open.playerId "${action.playerId}" is not visible`;
      }
      const itemsTotal = Object.values(perception.self.inventory ?? {}).reduce(
        (sum: number, n: any) => sum + (typeof n === 'number' ? n : 0),
        0,
      );
      if (itemsTotal === 0 && !(perception.self.gold > 0)) {
        return 'you have nothing to offer — no trade_open';
      }
      return undefined;
    }

    case 'trade_offer': {
      const trade = perception.myTrades.find((t) => t.id === action.tradeId);
      if (!trade) {
        return `trade_offer: unknown trade "${action.tradeId}"`;
      }
      if (trade.kind === 'gift' && action.items.length === 0 && (action.gold ?? 0) === 0) {
        return s('gift: пустой подарок нельзя — положи предметы в trade_offer (пустой gift не подтверждается)');
      }
      return undefined;
    }

    case 'trade_confirm': {
      const tradeIds = new Set(perception.myTrades.map((t) => t.id));
      if (!tradeIds.has(action.tradeId)) {
        return `trade_confirm: unknown trade "${action.tradeId}"`;
      }
      return undefined;
    }

    case 'trade_cancel': {
      const tradeIds = new Set(perception.myTrades.map((t) => t.id));
      if (!tradeIds.has(action.tradeId)) {
        return `trade_cancel: unknown trade "${action.tradeId}"`;
      }
      return undefined;
    }

    case 'plant_seed': {
      const plot = perception.visible.plots.find((p) => p.id === action.plotId);
      if (!plot) {
        return 'no such plot nearby';
      }
      if (plot.ownerId && !plot.isOwn) {
        return s('plant_seed: чужая грядка — сажать может только владелец');
      }
      if (plot.stage !== 'empty') {
        return 'plot is not free';
      }
      const plantable: ('wheat' | 'flax')[] =
        plot.plantable ??
        [
          ...((perception.self.inventory.wheat_seeds ?? 0) >= 1 ? (['wheat'] as const) : []),
          ...((perception.self.inventory.flax_seeds ?? 0) >= 1 ? (['flax'] as const) : []),
        ];
      if (action.seedType) {
        if (!plantable.includes(action.seedType)) {
          return action.seedType === 'flax'
            ? s('plant_seed: нет семян льна в инвентаре')
            : s('plant_seed: нет семян пшеницы в инвентаре');
        }
        return undefined;
      }
      if (plantable.length === 0) {
        return s('plant_seed: нет семян (ни пшеницы, ни льна) в инвентаре');
      }
      return undefined;
    }

    case 'water_plot': {
      const plot = perception.visible.plots.find((p) => p.id === action.plotId);
      if (!plot) {
        return 'no such plot nearby';
      }
      if (plot.ownerId && !plot.isOwn) {
        return s('water_plot: чужая грядка — поливать может только владелец');
      }
      if (plot.stage !== 'planted') {
        return 'plot is not planted';
      }
      if ((perception.self.inventory.water ?? 0) < 1) {
        return s('water_plot: нет воды в инвентаре — сначала collect_water у берега');
      }
      return undefined;
    }

    case 'harvest_plot': {
      const plot = perception.visible.plots.find((p) => p.id === action.plotId);
      if (!plot) {
        return 'no such plot nearby';
      }
      if (plot.stage !== 'ripe') {
        return 'plot is not ripe';
      }
      if (plot.canHarvest === false) {
        return s('harvest_plot: чужая грядка — собери её можно только steal_crop');
      }
      return undefined;
    }

    case 'steal_crop': {
      const plot = perception.visible.plots.find((p) => p.id === action.plotId);
      if (!plot) {
        return 'no such plot nearby';
      }
      if (!plot.canSteal) {
        return s('steal_crop: можно только с чужой спелой грядки (canSteal=true)');
      }
      return undefined;
    }

    case 'pick_apple': {
      const tree = (perception.visible.appleTrees ?? []).find((t) => t.id === action.treeId);
      if (!tree) {
        return 'no such apple tree nearby';
      }
      if (!tree.canPick) {
        if (tree.ownerId && tree.ownerId !== perception.self.id) {
          return s('pick_apple: чужая яблоня — можно только steal_apple (canSteal=true)');
        }
        return s('pick_apple: на яблоне нет яблок (canPick=false)');
      }
      return undefined;
    }

    case 'steal_apple': {
      const tree = (perception.visible.appleTrees ?? []).find((t) => t.id === action.treeId);
      if (!tree) {
        return 'no such apple tree nearby';
      }
      if (!tree.canSteal) {
        return s('steal_apple: можно только с чужой личной яблони с яблоками (canSteal=true)');
      }
      return undefined;
    }

    case 'mill_load': {
      const mill = perception.mill;
      if (!mill) return s('mill_load: мельница не видна');
      if (!mill.restored) return s('mill_load: мельница ещё не восстановлена');
      if (!mill.inReach) return s('mill_load: слишком далеко от мельницы');
      if (!Number.isInteger(action.count) || action.count <= 0) {
        return s('mill_load: количество семян должно быть положительным целым');
      }
      const seeds = perception.self.inventory.wheat_seeds ?? 0;
      if (seeds < 1) return s('mill_load: нет семян пшеницы в инвентаре');
      if (action.count > seeds) return s('mill_load: не хватает семян пшеницы');
      if (MILL_CELL_CAPACITY - mill.myCell.flour <= 0) return MILL_LOAD_FULL_ERROR;
      return undefined;
    }

    case 'mill_take': {
      const mill = perception.mill;
      if (!mill) return s('mill_take: мельница не видна');
      if (!mill.restored) return s('mill_take: мельница ещё не восстановлена');
      if (!mill.inReach) return s('mill_take: слишком далеко от мельницы');
      if (mill.myCell.flour <= 0) return s('mill_take: в вашей ячейке нет готовой муки');
      return undefined;
    }

    case 'mill_steal': {
      const mill = perception.mill;
      if (!mill) return s('mill_steal: мельница не видна');
      if (!mill.restored) return s('mill_steal: мельница ещё не восстановлена');
      if (!mill.inReach) return s('mill_steal: слишком далеко от мельницы');
      if (action.ownerId === perception.self.id) return s('mill_steal: нельзя украсть у самого себя');
      const target = mill.otherCells.find((c) => c.ownerId === action.ownerId && c.flour > 0);
      if (!target) return s('mill_steal: у этого игрока нет готовой муки');
      return undefined;
    }

    case 'gather_node': {
      const node = perception.visible.nodes.find((n) => n.id === action.nodeId);
      if (!node) {
        return 'no such node nearby';
      }
      const hunger = perception.self.needs?.hunger?.value;
      if (
        hunger !== undefined &&
        hunger <= 1 &&
        (node.kind === 'bush' || node.kind === 'tree')
      ) {
        // Голод ≤1: работа с ветками и палками отключается — сначала поешь (слово владельца 26.12.2026).
        return s('gather_node: голод 1 — на сбор палок и веток нет сил. Сначала поешь (eat)');
      }
      const cd = perception.self.gatherCooldownSec ?? 0;
      if (cd > 0) {
        return s(s('gather_node: переведите дух — ещё {cd} с'), { cd });
      }
      if (!node.ready) {
        return 'node is depleted';
      }
      if (node.busy) {
        return s('gather_node: этот узел уже добывает другой — выбери свободный узел');
      }
      const hand = perception.self.equipment.find((e) => e.slot === 'rightHand')?.itemType;
      if (!canGather(node.kind as any, hand)) {
        return s('gather_node: нужен инструмент в руке — палка или молоток для камня');
      }
      return undefined;
    }

    case 'fish':
    case 'collect_water':
      // no perception check — zone is verified by the engine
      return undefined;

    case 'experiment': {
      const inv = perception.self.inventory;
      const need = new Map<string, number>();
      for (const it of action.items) {
        need.set(it.itemType, (need.get(it.itemType) ?? 0) + it.count);
      }
      for (const [itemType, count] of need) {
        const have = inv[itemType] ?? 0;
        if (have < count) {
          return 'not enough materials';
        }
      }
      return undefined;
    }

    case 'talk': {
      if (action.playerId === perception.self.id) {
        return "can't invite yourself";
      }
      const visibleIds = new Set(perception.visible.agents.map((a) => a.id));
      if (!visibleIds.has(action.playerId)) {
        return `talk: player "${action.playerId}" is not visible`;
      }
      if (perception.myTrades.length > 0) {
        return 'talk: you are in a deal — finish trading first';
      }
      return undefined;
    }

    default: {
      return `unknown action type "${(action as AgentAction).type}"`;
    }
  }
}

/**
 * Validate all actions against perception. Keeps valid ones, rejects the rest.
 */
export function validateAgentActions(
  actions: AgentAction[],
  perception: AgentPerception,
  lang: Locale = 'ru',
): { valid: AgentAction[]; rejected: { action: AgentAction; reason: string }[] } {
  const valid: AgentAction[] = [];
  const rejected: { action: AgentAction; reason: string }[] = [];

  for (const action of actions) {
    const reason = validateAgentAction(action, perception, { lang });
    if (reason) {
      rejected.push({ action, reason });
    } else {
      valid.push(action);
    }
  }

  return { valid, rejected };
}

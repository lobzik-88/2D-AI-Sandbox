import type { AgentAction } from './agentActions';
import { MAX_ACTIONS_PER_PLAN } from './agentActions';

// ---------------------------------------------------------------------------
// Known action types for runtime validation
// ---------------------------------------------------------------------------

const KNOWN_TYPES = new Set<string>([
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
]);

// ---------------------------------------------------------------------------
// serializePlan
// ---------------------------------------------------------------------------

/** Serialize an action plan to a JSON string, capped at MAX_ACTIONS_PER_PLAN. */
export function serializePlan(actions: AgentAction[]): string {
  return JSON.stringify(actions.slice(0, MAX_ACTIONS_PER_PLAN));
}

// ---------------------------------------------------------------------------
// parseStoredPlan
// ---------------------------------------------------------------------------

/**
 * Parse a stored plan JSON string back into AgentAction[].
 * Never throws — returns [] on any error or non-array.
 * Drops entries with unknown types; caps at MAX_ACTIONS_PER_PLAN.
 */
export function parseStoredPlan(raw: string | undefined): AgentAction[] {
  if (raw == null || raw.length === 0) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  const result: AgentAction[] = [];

  for (const entry of parsed) {
    if (result.length >= MAX_ACTIONS_PER_PLAN) {
      break;
    }

    if (entry == null || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }

    const obj = entry as Record<string, unknown>;
    const type = typeof obj.type === 'string' ? obj.type : '';

    if (!KNOWN_TYPES.has(type)) {
      continue;
    }

    result.push(entry as AgentAction);
  }

  return result;
}

// ---------------------------------------------------------------------------
// shiftPlan
// ---------------------------------------------------------------------------

/**
 * Dequeue the first action from a plan.
 * Returns `{ action, rest }` or `undefined` for an empty plan.
 */
export function shiftPlan(plan: AgentAction[]): { action: AgentAction; rest: AgentAction[] } | undefined {
  if (plan.length === 0) {
    return undefined;
  }

  return {
    action: plan[0],
    rest: plan.slice(1),
  };
}

// ---------------------------------------------------------------------------
// shortThought
// ---------------------------------------------------------------------------

/**
 * Collapse whitespace/line-breaks to single spaces; if length ≤ max return as-is,
 * otherwise cut at the last space within the first max characters and append `…`.
 * If no space is found, slice hard at max and append `…`.
 */
export function shortThought(text: string, max: number = 60): string {
  const collapsed = text.replace(/\s+/g, ' ');
  if (collapsed.length <= max) {
    return collapsed;
  }
  const truncated = collapsed.slice(0, max);
  const lastSpace = truncated.lastIndexOf(' ');
  if (lastSpace > 0) {
    return truncated.slice(0, lastSpace) + '…';
  }
  return truncated + '…';
}

// ---------------------------------------------------------------------------
// describeAction
// ---------------------------------------------------------------------------

/**
 * Return a short Russian label suitable for the agent's activity bubble.
 */
export function describeAction(action: AgentAction): string {
  switch (action.type) {
    case 'wait':
      return 'ждёт';

    case 'move':
      return `идёт к (${action.x}, ${action.y})`;

    case 'pick_up':
      return 'подбирает предмет';

    case 'drop':
      return `выбрасывает ${action.itemType}`;

    case 'record_thought':
      return shortThought(action.text);

    default:
      // TypeScript exhaustive switch, but satisfy the compiler
      return '';
  }
}

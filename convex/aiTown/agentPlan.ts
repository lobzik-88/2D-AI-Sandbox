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
  'record_thought',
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
      return action.text.slice(0, 60);

    default:
      // TypeScript exhaustive switch, but satisfy the compiler
      return '';
  }
}

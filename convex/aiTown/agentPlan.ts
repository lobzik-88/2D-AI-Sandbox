import type { AgentAction } from './agentActions';
import type { Locale } from '../i18n';
import { stFor } from '../i18n/server';
import { AGENT_ACTION_TYPES, MAX_ACTIONS_PER_PLAN } from './agentActions';
import { safeSlice } from '../util/text';

// ---------------------------------------------------------------------------
// Known action types for runtime validation
// ---------------------------------------------------------------------------

// Single source of truth: the same list the LLM parser accepts. Keeping a
// second hand-maintained Set here silently dropped actions like build_deposit
// when plans were persisted/parsed between decisions.
const KNOWN_TYPES = new Set<string>(AGENT_ACTION_TYPES);

// ---------------------------------------------------------------------------
// serializePlan
// ---------------------------------------------------------------------------

/** Serialize an action plan to a JSON string, capped at MAX_ACTIONS_PER_PLAN. */
export function serializePlan(actions: AgentAction[]): string {
  return JSON.stringify(actions.slice(0, MAX_ACTIONS_PER_PLAN));
}

/**
 * Поднимает ответ на входящее торговое приглашение (trade_accept / trade_decline)
 * в начало плана. Иначе ответ может стоять после move/pick_apple и ждать, пока
 * отработают все предыдущие шаги (или застрянет на них) — приглашающий всё это
 * время висит в ожидании.
 */
export function hoistTradeAnswer(actions: AgentAction[]): AgentAction[] {
  const idx = actions.findIndex((a) => a.type === 'trade_accept' || a.type === 'trade_decline');
  if (idx <= 0) return actions;
  return [actions[idx], ...actions.slice(0, idx), ...actions.slice(idx + 1)];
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
  const truncated = safeSlice(collapsed, max);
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
export function describeAction(action: AgentAction, lang: Locale = 'ru'): string {
  switch (action.type) {
    case 'wait':
      return stFor(lang, 'ждёт');

    case 'move':
      return stFor(lang, 'идёт к ({x}, {y})', { x: action.x, y: action.y });

    case 'pick_up':
      return stFor(lang, 'подбирает предмет');

    case 'drop':
      return stFor(lang, 'выбрасывает {item}', { item: action.itemType });

    case 'record_thought':
      return shortThought(action.text);

    default:
      // TypeScript exhaustive switch, but satisfy the compiler
      return '';
  }
}

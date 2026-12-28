/**
 * Configurable parallelism for LLM agent decisions.
 *
 * Historically only one agent at a time could have an `agentDoSomething`
 * operation in flight (a single shared llama-server slot would otherwise queue
 * up requests until the HTTP timeout). MAX_PARALLEL_DECISIONS raises that cap
 * when the backend can serve several decisions concurrently; unset/invalid
 * values keep the strict one-at-a-time behavior.
 */

export const DECISION_OPERATION_WINDOW_MS = 15_000;

const DECISION_OPERATION_NAME = 'agentDoSomething';

export type DecisionAgentState = {
  id: string;
  inProgressOperation?: { name: string; started: number } | undefined;
};

export function maxParallelDecisions(env: Record<string, string | undefined> = process.env): number {
  const raw = env.MAX_PARALLEL_DECISIONS;
  if (raw === undefined || raw === null) return 1;
  const trimmed = String(raw).trim();
  if (trimmed === '') return 1;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) return 1;
  return parsed;
}

export function activeDecisionCount(
  agents: Iterable<DecisionAgentState>,
  now: number,
  excludeAgentId?: string,
): number {
  let count = 0;
  for (const ag of agents) {
    if (excludeAgentId !== undefined && ag.id === excludeAgentId) continue;
    const op = ag.inProgressOperation;
    if (!op || op.name !== DECISION_OPERATION_NAME) continue;
    if (now - op.started < DECISION_OPERATION_WINDOW_MS) count += 1;
  }
  return count;
}

export function canStartAgentDecision(
  agents: Iterable<DecisionAgentState>,
  now: number,
  selfId: string,
  limit: number = maxParallelDecisions(),
): boolean {
  return activeDecisionCount(agents, now, selfId) < limit;
}

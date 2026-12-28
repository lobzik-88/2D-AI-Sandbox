import {
  DECISION_OPERATION_WINDOW_MS,
  activeDecisionCount,
  canStartAgentDecision,
  maxParallelDecisions,
  type DecisionAgentState,
} from './decisionConcurrency';

const NOW = 1_000_000;

function busy(id: string, started = NOW - 1_000, name = 'agentDoSomething'): DecisionAgentState {
  return { id, inProgressOperation: { name, started } };
}

function idle(id: string): DecisionAgentState {
  return { id };
}

describe('decisionConcurrency', () => {
  describe('maxParallelDecisions', () => {
    it('defaults to 1 when MAX_PARALLEL_DECISIONS is unset', () => {
      expect(maxParallelDecisions({})).toBe(1);
      expect(maxParallelDecisions({ MAX_PARALLEL_DECISIONS: undefined })).toBe(1);
    });

    it('parses a valid integer >= 1', () => {
      expect(maxParallelDecisions({ MAX_PARALLEL_DECISIONS: '1' })).toBe(1);
      expect(maxParallelDecisions({ MAX_PARALLEL_DECISIONS: '3' })).toBe(3);
      expect(maxParallelDecisions({ MAX_PARALLEL_DECISIONS: ' 4 ' })).toBe(4);
    });

    it('falls back to 1 for empty, NaN and invalid values', () => {
      for (const raw of ['', '   ', 'abc', 'NaN', '0', '-1', '-3', '2.5', 'Infinity', '3x']) {
        expect(maxParallelDecisions({ MAX_PARALLEL_DECISIONS: raw })).toBe(1);
      }
    });

    it('reads process.env by default', () => {
      const original = process.env.MAX_PARALLEL_DECISIONS;
      try {
        delete process.env.MAX_PARALLEL_DECISIONS;
        expect(maxParallelDecisions()).toBe(1);
        process.env.MAX_PARALLEL_DECISIONS = '5';
        expect(maxParallelDecisions()).toBe(5);
        process.env.MAX_PARALLEL_DECISIONS = 'nope';
        expect(maxParallelDecisions()).toBe(1);
      } finally {
        if (original === undefined) delete process.env.MAX_PARALLEL_DECISIONS;
        else process.env.MAX_PARALLEL_DECISIONS = original;
      }
    });
  });

  describe('activeDecisionCount', () => {
    it('counts only agentDoSomething operations within the window, ignoring self', () => {
      const agents: DecisionAgentState[] = [
        busy('a:1'), // excluded as self
        busy('a:2'),
        busy('a:3', NOW - 1_000, 'agentMove'), // different operation
        idle('a:4'),
        busy('a:5', NOW - DECISION_OPERATION_WINDOW_MS), // stale: exactly 15s old
      ];
      expect(activeDecisionCount(agents, NOW, 'a:1')).toBe(1);
      expect(activeDecisionCount(agents, NOW)).toBe(2);
      expect(activeDecisionCount([], NOW)).toBe(0);
    });

    it('accepts any iterable (e.g. Map values)', () => {
      const map = new Map<string, DecisionAgentState>([
        ['a:1', busy('a:1')],
        ['a:2', busy('a:2')],
      ]);
      expect(activeDecisionCount(map.values(), NOW, 'a:1')).toBe(1);
      expect(activeDecisionCount(map.values(), NOW)).toBe(2);
    });
  });

  describe('canStartAgentDecision', () => {
    it('DECISION_OPERATION_WINDOW_MS is 15000', () => {
      expect(DECISION_OPERATION_WINDOW_MS).toBe(15_000);
    });

    it('default limit 1: strict serialization, one busy other blocks', () => {
      const agents = [idle('a:1'), busy('a:2')];
      expect(canStartAgentDecision(agents, NOW, 'a:1', 1)).toBe(false);
      // Default limit resolves to 1 when env is unset.
      const saved = process.env.MAX_PARALLEL_DECISIONS;
      try {
        delete process.env.MAX_PARALLEL_DECISIONS;
        expect(canStartAgentDecision(agents, NOW, 'a:1')).toBe(false);
      } finally {
        if (saved !== undefined) process.env.MAX_PARALLEL_DECISIONS = saved;
      }
      // Alone, the agent may decide.
      expect(canStartAgentDecision([idle('a:1')], NOW, 'a:1')).toBe(true);
    });

    it('limit 3 allows 2 busy others and blocks at 3', () => {
      const two = [idle('a:1'), busy('a:2'), busy('a:3')];
      expect(canStartAgentDecision(two, NOW, 'a:1', 3)).toBe(true);
      const three = [idle('a:1'), busy('a:2'), busy('a:3'), busy('a:4')];
      expect(canStartAgentDecision(three, NOW, 'a:1', 3)).toBe(false);
    });

    it('excludeAgentId ignores the deciding agent own operation', () => {
      const agents = [busy('a:1'), idle('a:2')];
      expect(canStartAgentDecision(agents, NOW, 'a:1', 1)).toBe(true);
      expect(canStartAgentDecision([busy('a:1')], NOW, 'a:1', 1)).toBe(true);
    });

    it('stale operation older than 15s is not counted', () => {
      const stale = [idle('a:1'), busy('a:2', NOW - 15_001)];
      expect(canStartAgentDecision(stale, NOW, 'a:1', 1)).toBe(true);
      const fresh = [idle('a:1'), busy('a:2', NOW - 14_999)];
      expect(canStartAgentDecision(fresh, NOW, 'a:1', 1)).toBe(false);
    });

    it('MAX_PARALLEL_DECISIONS from env raises the limit', () => {
      const saved = process.env.MAX_PARALLEL_DECISIONS;
      try {
        process.env.MAX_PARALLEL_DECISIONS = '3';
        const agents = [idle('a:1'), busy('a:2'), busy('a:3')];
        expect(canStartAgentDecision(agents, NOW, 'a:1')).toBe(true);
        expect(canStartAgentDecision([...agents, busy('a:4')], NOW, 'a:1')).toBe(false);
        process.env.MAX_PARALLEL_DECISIONS = 'garbage';
        expect(canStartAgentDecision(agents, NOW, 'a:1')).toBe(false);
      } finally {
        if (saved === undefined) delete process.env.MAX_PARALLEL_DECISIONS;
        else process.env.MAX_PARALLEL_DECISIONS = saved;
      }
    });
  });
});

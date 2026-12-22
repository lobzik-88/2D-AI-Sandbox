import {
  LLM_FAILURE_THRESHOLD,
  LLM_FAILURE_WINDOW_MS,
  nextLlmFailureState,
} from './llmHealth';

describe('LLM failure soft pause', () => {
  it('pauses only after 3 consecutive failures within the window', () => {
    const t0 = 1_000_000;
    const a = nextLlmFailureState({}, t0);
    expect(a).toEqual({ failures: 1, windowStart: t0, shouldPause: false });
    const b = nextLlmFailureState({ failures: a.failures, windowStart: a.windowStart }, t0 + 10_000);
    expect(b.failures).toBe(2);
    expect(b.shouldPause).toBe(false);
    const c = nextLlmFailureState({ failures: b.failures, windowStart: b.windowStart }, t0 + 20_000);
    expect(c.failures).toBe(LLM_FAILURE_THRESHOLD);
    expect(c.shouldPause).toBe(true);
    expect(c.windowStart).toBe(t0);
  });

  it('forgets old failures outside the window', () => {
    const t0 = 1_000_000;
    const later = t0 + LLM_FAILURE_WINDOW_MS + 1;
    const a = nextLlmFailureState({ failures: 2, windowStart: t0 }, later);
    expect(a).toEqual({ failures: 1, windowStart: later, shouldPause: false });
  });

  it('treats clock going backwards as a fresh window', () => {
    const a = nextLlmFailureState({ failures: 2, windowStart: 1_000_000 }, 900_000);
    expect(a).toEqual({ failures: 1, windowStart: 900_000, shouldPause: false });
  });
});

import { IDLE_WORLD_TIMEOUT } from '../constants';
import { shouldStopInactiveWorld, WORLD_IDLE_STOP_ENABLED } from './idlePolicy';

describe('idle world stop policy', () => {
  const now = 10_000_000;
  const old = now - IDLE_WORLD_TIMEOUT - 60_000;

  it('is disabled by default', () => {
    expect(WORLD_IDLE_STOP_ENABLED).toBe(false);
  });

  it('does not stop a running world whose lastViewed is old or missing', () => {
    expect(shouldStopInactiveWorld({ status: 'running', lastViewed: old }, now)).toBe(false);
    expect(shouldStopInactiveWorld({ status: 'running' }, now)).toBe(false);
    expect(shouldStopInactiveWorld({ status: 'running', lastViewed: now }, now)).toBe(false);
  });

  it('never touches explicitly paused or already inactive worlds', () => {
    expect(shouldStopInactiveWorld({ status: 'stoppedByDeveloper', lastViewed: old }, now)).toBe(false);
    expect(
      shouldStopInactiveWorld({ status: 'stoppedByDeveloper', lastViewed: old }, now, true),
    ).toBe(false);
    expect(shouldStopInactiveWorld({ status: 'inactive', lastViewed: old }, now, true)).toBe(false);
  });

  it('keeps the legacy rule reachable only when explicitly enabled', () => {
    expect(shouldStopInactiveWorld({ status: 'running', lastViewed: old }, now, true)).toBe(true);
    expect(
      shouldStopInactiveWorld({ status: 'running', lastViewed: now - 1_000 }, now, true),
    ).toBe(false);
  });
});

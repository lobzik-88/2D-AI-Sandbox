import {
  FISHING_COOLDOWN_MS,
  FISHING_STREAK_WINDOW_MS,
  fishingCooldownMessage,
  fishingReadyInSec,
  registerFishCatch,
} from './fishing';

describe('fishing spot cooldown', () => {
  it('formats cooldown message with rounded-up minutes', () => {
    const st = { streak: 0, lastCatchAt: 0, cooldownUntil: 600_000 };
    expect(fishingCooldownMessage(st, 0)).toBe(
      'Рыба ушла из этого места — здесь недавно много ловили. Вернитесь через 10 мин.',
    );
    expect(fishingCooldownMessage(st, 540_001)).toContain('через 1 мин.');
    expect(fishingCooldownMessage({ ...st, cooldownUntil: 60_000 }, 0)).toContain('через 1 мин.');
    expect(fishingCooldownMessage(st, 600_000)).toBeNull();
    expect(fishingReadyInSec(st, 540_001)).toBe(60);
    expect(fishingReadyInSec(st, 600_000)).toBeUndefined();
  });

  it('first catch streak=1, second within 3 min triggers 10 min cooldown and resets streak', () => {
    const a = registerFishCatch(undefined, 1_000);
    expect(a.triggerCooldown).toBe(false);
    expect(a.state.streak).toBe(1);
    const b = registerFishCatch(a.state, 1_000 + 60_000);
    expect(b.triggerCooldown).toBe(true);
    expect(b.state.streak).toBe(0);
    expect(b.state.cooldownUntil).toBe(1_000 + 60_000 + FISHING_COOLDOWN_MS);
  });

  it('gap > 3 min resets the previous catch (new catch becomes first)', () => {
    const a = registerFishCatch(undefined, 1_000);
    const b = registerFishCatch(a.state, 1_000 + FISHING_STREAK_WINDOW_MS + 1);
    expect(b.triggerCooldown).toBe(false);
    expect(b.state.streak).toBe(1);
    expect(b.state.cooldownUntil).toBeUndefined();
  });

  it('exactly 3 min gap still counts as within the window', () => {
    const a = registerFishCatch(undefined, 1_000);
    const b = registerFishCatch(a.state, 1_000 + FISHING_STREAK_WINDOW_MS);
    expect(b.triggerCooldown).toBe(true);
  });

  it('after cooldown expires a new series starts at 1', () => {
    const a = registerFishCatch(undefined, 1_000);
    const b = registerFishCatch(a.state, 2_000);
    const nextAt = b.state.cooldownUntil! + 1;
    const c = registerFishCatch(b.state, nextAt);
    expect(c.triggerCooldown).toBe(false);
    expect(c.state.streak).toBe(1);
    expect(c.state.cooldownUntil).toBeUndefined();
  });

  it('registerFishCatch ignores calls while cooldown is active (in-flight guard)', () => {
    const a = registerFishCatch(undefined, 1_000);
    const b = registerFishCatch(a.state, 2_000);
    const c = registerFishCatch(b.state, 3_000);
    expect(c.triggerCooldown).toBe(false);
    expect(c.state).toEqual(b.state);
  });
});

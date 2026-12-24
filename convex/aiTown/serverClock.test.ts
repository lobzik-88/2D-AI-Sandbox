import { applyClockOffset, clockOffsetMs } from './serverClock';

describe('server clock offset (24.12.2026)', () => {
  it('offset = server − client; apply returns server time', () => {
    const offset = clockOffsetMs(1_700_000_010_000, 1_700_000_000_000);
    expect(offset).toBe(10_000);
    expect(applyClockOffset(1_700_000_005_000, offset)).toBe(1_700_000_015_000);
  });

  it('zero offset keeps the client clock; negative offset (client ahead) shifts back', () => {
    expect(applyClockOffset(12_345, 0)).toBe(12_345);
    expect(applyClockOffset(1_700_000_005_000, -3_000)).toBe(1_700_000_002_000);
  });
});

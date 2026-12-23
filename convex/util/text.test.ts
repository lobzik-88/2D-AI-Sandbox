import { safeSlice, stripLoneSurrogates } from './text';
import { shortThought } from '../aiTown/agentPlan';
import { eventJson } from '../aiTown/events';

describe('safe text truncation', () => {
  it('does not split an emoji surrogate pair at the cut boundary', () => {
    const s = 'abc🪨def';
    const cut = safeSlice(s, 4); // would keep high surrogate of 🪨
    expect(cut).toBe('abc');
    expect(stripLoneSurrogates(cut)).toBe(cut);
  });
  it('shortThought keeps emoji intact when truncating to 60', () => {
    const text = 'я иду к камню и думаю, что когда камень тяжёл, 🪨 надо звать Уве и ещё пару рук';
    const out = shortThought(text, 60);
    expect(out.length).toBeLessThanOrEqual(61);
    expect(stripLoneSurrogates(out)).toBe(out);
    expect(out).toContain('…');
  });
  it('eventJson truncation never leaves lone surrogates', () => {
    const payload = eventJson({ text: '🪨'.repeat(3000) }, 200);
    expect(payload.length).toBeLessThanOrEqual(200);
    expect(stripLoneSurrogates(payload)).toBe(payload);
  });
});

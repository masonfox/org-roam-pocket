import { describe, expect, it } from 'vitest';
import { fallbackName, journalRequestProblem, NO_FALLBACK_NAME } from './requests';

describe('a queued fallback the server would refuse is never queued (review round 2, QC)', () => {
  it('a tags-only heading is named from its line', () => {
    expect(fallbackName('', '* :garden:')).toBe(':garden:');
    expect(fallbackName('Kitchen', '** TODO Kitchen :a:')).toBe('Kitchen');
  });

  it('an empty or invalid fallback is refused with a reason', () => {
    const under = { ordinal: 0, line: '* :garden:', baseRev: 'a'.repeat(40), text: 'Q' };
    for (const fallback of ['', '  ', 'two\nlines']) {
      expect(journalRequestProblem({ date: '2026-12-21', under: { ...under, fallback } })).toBe(
        NO_FALLBACK_NAME,
      );
    }
    expect(
      journalRequestProblem({ date: '2026-12-21', under: { ...under, fallback: ':garden:' } }),
    ).toBeNull();
  });
});

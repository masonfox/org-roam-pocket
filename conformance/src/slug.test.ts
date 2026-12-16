import { describe, expect, it } from 'vitest';
import { compareSlugs, readSlugCases } from './slug';

describe('slug conformance (task 8.1)', () => {
  it('the table, the app slug and the oracle answer must all agree', () => {
    const cases = readSlugCases();
    expect(compareSlugs(cases, null)).toEqual([]);
    expect(
      compareSlugs(
        cases,
        cases.map((c) => c.slug),
      ),
    ).toEqual([]);
    const emacs = cases.map((c) => c.slug);
    emacs[1] = 'cafe_notes_and_ideas';
    expect(compareSlugs(cases, emacs)).toEqual([
      {
        title: 'Café: Notes & Ideas',
        expected: 'cafe_notes_ideas',
        app: 'cafe_notes_ideas',
        emacs: 'cafe_notes_and_ideas',
      },
    ]);
  });
});

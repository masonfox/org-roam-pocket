/**
 * Batch 11 round 1, PN: offline search hits name the heading the read view
 * renders at that place (the same Org parse), so Find opens the right one.
 */
import { outlineOf, parseOrgDocument } from '@org-roam-pocket/org';
import { describe, expect, it } from 'vitest';
import { searchCopy } from './local-search';

describe('offline hit ordinals (review round 1, PN)', () => {
  it('a star and a tab is no heading: the hit is under the first rendered heading', () => {
    const text =
      '#+title: Sample beds\n*\tnot a heading\n* First bed\nMulch here.\n* Second bed\nWater.\n';
    const rendered = outlineOf(parseOrgDocument(text)).map((h) => h.text);
    expect(rendered).toEqual(['First bed', 'Second bed']);
    const res = searchCopy(
      [{ id: 'id-beds', title: 'Sample beds', type: 'note', file: 'beds.org', text }],
      'mulch',
      0,
      'rev',
    );
    const [hit] = res.groups[0]?.hits ?? [];
    expect(hit?.headingIx).toBe(0);
    expect(rendered[hit?.headingIx ?? -1]).toBe('First bed');
    expect(hit?.heading).toBe('First bed');
  });
});

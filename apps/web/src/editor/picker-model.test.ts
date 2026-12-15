/**
 * Task 7.1: what the link picker lists. "Recent and related" (spec "Default
 * results", "Empty query") and the typed results, which reuse batch 5's
 * title search (spec "Fuzzy search", "Type filters").
 */
import { describe, expect, it } from 'vitest';
import type { IndexNode } from '../api/client';
import { EDITED_TEXT, NOW, PICKER_NODES } from './picker-fixture';
import {
  linksOfText,
  pickerResults,
  RECENT_RELATED_MAX,
  recentAndRelated,
  yesterdayId,
} from './picker-model';

const base = {
  nodes: PICKER_NODES,
  noteId: 'n-edit',
  file: 'permanent/raised_bed_notes.org',
  text: EDITED_TEXT,
  now: NOW,
};

describe('Recent and related', () => {
  it('spec: Empty query: recent, parent MOC, linked notes, yesterday, in that order', () => {
    const rows = recentAndRelated({
      ...base,
      viewed: [
        { id: 'n-edit', at: 3 },
        { id: 'n-person', at: 2 },
        { id: 'n-book', at: 1 },
      ],
    });
    expect(rows.map((r) => [r.node.id, r.reason])).toEqual([
      ['n-person', 'recent'],
      ['n-book', 'recent'],
      ['n-moc', 'parent'],
      ['n-soil', 'linked'],
      ['n-head', 'linked'],
      ['2026-12-14', 'yesterday'],
    ]);
  });

  it('each note once (a recent note that is also linked keeps its recent place)', () => {
    const rows = recentAndRelated({ ...base, viewed: [{ id: 'n-soil', at: 1 }] });
    expect(rows.map((r) => r.node.id)).toEqual(['n-soil', 'n-moc', 'n-head', '2026-12-14']);
  });

  it(`at most ${RECENT_RELATED_MAX} rows`, () => {
    const many: IndexNode[] = Array.from({ length: 20 }, (_, i) => ({
      ...PICKER_NODES[3]!,
      id: `x-${i}`,
      title: `Placeholder ${i}`,
    }));
    const rows = recentAndRelated({
      ...base,
      nodes: [...PICKER_NODES, ...many],
      viewed: many.map((n, i) => ({ id: n.id, at: i })),
    });
    expect(rows).toHaveLength(RECENT_RELATED_MAX);
    expect(rows.every((r) => r.reason === 'recent')).toBe(true);
  });

  it('unknown IDs and the edited note itself are skipped; no journal yesterday, no row', () => {
    const rows = recentAndRelated({
      ...base,
      text: '#+title: Plain\n',
      viewed: [
        { id: 'gone', at: 1 },
        { id: 'n-edit', at: 2 },
      ],
      now: new Date(2026, 11, 20),
    });
    expect(rows).toEqual([]);
  });

  it('yesterday is the device-local previous day, across month and year ends', () => {
    expect(yesterdayId(new Date(2026, 11, 15, 0, 5))).toBe('2026-12-14');
    expect(yesterdayId(new Date(2027, 0, 1, 23, 59))).toBe('2026-12-31');
    expect(yesterdayId(new Date(2026, 2, 1))).toBe('2026-02-28');
  });

  it('a #+parent line inside a source block is not the parent', () => {
    const text = [
      ':PROPERTIES:',
      ':ID: t-2',
      ':END:',
      '#+title: T',
      '#+begin_src org',
      '#+parent: [[id:in-block][Not the parent]]',
      '#+end_src',
      '',
    ].join('\n');
    expect(linksOfText(text, 'x.org').parent).toBeNull();
    // A roam: parent is not an id link: no parent row.
    expect(linksOfText('#+parent: [[roam:Somewhere]]\n', 'x.org').parent).toBeNull();
  });

  it('links in the text are found with the indexer rules (not in code or comments)', () => {
    const text = [
      ':PROPERTIES:',
      ':ID: t-1',
      ':END:',
      '#+title: T',
      '#+PARENT: [[id:p-1][P]]',
      'A [[id:a-1][A]] and ~[[id:code][no]]~',
      '# [[id:comment][no]]',
      '#+begin_src org',
      '[[id:src][no]]',
      '#+end_src',
      'B [[id:a-1][A again]] [[https://example.invalid][web]]',
    ].join('\n');
    expect(linksOfText(text, 'x.org')).toEqual({ parent: 'p-1', links: ['p-1', 'a-1'] });
  });
});

describe('typed results (batch 5 title search)', () => {
  it('spec: Match through an alias: the row carries the alias', () => {
    const { rows } = pickerResults(PICKER_NODES, 'SN', 'All');
    expect(rows[0]).toMatchObject({ node: { id: 'n-sample' }, alias: 'SN' });
  });

  it('a title match carries no alias; exact and prefix rank first', () => {
    const { rows } = pickerResults(PICKER_NODES, 'soil', 'All');
    expect(rows[0]).toEqual({ node: expect.objectContaining({ id: 'n-soil' }) });
  });

  it('spec: MOC filter: only moc notes', () => {
    const { rows, allCount } = pickerResults(PICKER_NODES, 'a', 'MOCs');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.node.type === 'moc')).toBe(true);
    expect(allCount).toBeGreaterThan(rows.length);
    // With an empty query the chip lists its type A to Z.
    expect(pickerResults(PICKER_NODES, '', 'MOCs').rows.map((r) => r.node.title)).toEqual([
      'Kitchen Garden (MOC)',
      'Pantry Shelf (MOC)',
    ]);
  });

  it('empty query with All lists nothing (Recent and related is shown instead)', () => {
    expect(pickerResults(PICKER_NODES, '  ', 'All').rows).toEqual([]);
  });
});

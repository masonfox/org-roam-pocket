import { describe, expect, it } from 'vitest';
import {
  countByFilter,
  FILTER_TYPES,
  localDayId,
  normalizeForSearch,
  SEARCH_FILTERS,
  searchTitles,
  sortByTitle,
  titleSearch,
  type NoteType,
  type TitleSearchNode,
} from '../src/index';

let seq = 0;
function node(
  title: string,
  opts: { aliases?: string[]; type?: NoteType; level?: number; id?: string } = {},
): TitleSearchNode {
  seq++;
  return {
    id: opts.id ?? `id-${String(seq).padStart(4, '0')}`,
    title,
    aliases: opts.aliases ?? [],
    file: `permanent/${title.toLowerCase().replace(/\W+/g, '_')}.org`,
    level: opts.level ?? 0,
    type: opts.type ?? 'note',
  };
}

const titles = (nodes: readonly { node: TitleSearchNode }[]) => nodes.map((m) => m.node.title);

describe('title search', () => {
  it('spec: Prefix ranks first — query `sam` ranks `Sample Note` above `Seeing Amazing Moments`', () => {
    const nodes = [node('Seeing Amazing Moments'), node('Sample Note')];
    const res = searchTitles(nodes, 'sam');
    expect(titles(res)).toEqual(['Sample Note', 'Seeing Amazing Moments']);
    expect(res[0]!.tier).toBe('prefix');
    expect(res[1]!.tier).toBe('fuzzy');
  });

  it('tiers: exact > prefix > word-start > fuzzy', () => {
    const nodes = [
      node('Nest of Tea'), // scattered subsequence
      node('Keynote Draft'), // substring inside a word
      node('Field Note Archive'), // word start
      node('Field-note Index'), // word start after punctuation
      node('Notebook Ideas'), // prefix
      node('Note'), // exact
      node('Unrelated Topic'),
    ];
    const res = searchTitles(nodes, 'note');
    expect(titles(res)).toEqual([
      'Note',
      'Notebook Ideas',
      'Field-note Index',
      'Field Note Archive',
      'Keynote Draft',
      'Nest of Tea',
    ]);
    expect(res.map((m) => m.tier)).toEqual([
      'exact',
      'prefix',
      'word-start',
      'word-start',
      'fuzzy',
      'fuzzy',
    ]);
    // Scores follow the order; a substring beats a scattered fuzzy match.
    for (let i = 1; i < res.length; i++) {
      expect(res[i - 1]!.score).toBeGreaterThanOrEqual(res[i]!.score);
    }
    expect(res[4]!.score).toBeGreaterThan(res[5]!.score);
  });

  it('alias tier and title preference', () => {
    const titled = node('Planning Board');
    const aliased = node('Other Thing', { aliases: ['Spare Name', 'Plan Draft'] });
    const exactAlias = node('Weekly Review', { aliases: ['Plan'] });
    const both = node('Plan Archive', { aliases: ['Plan Archive Old'] });
    const res = searchTitles([aliased, titled, exactAlias, both], 'plan');

    // An exact alias outranks title prefixes: a node's best match wins.
    expect(res[0]).toMatchObject({
      node: exactAlias,
      tier: 'exact',
      field: 'alias',
      alias: 'Plan',
    });
    // Same tier (prefix): title matches before alias matches, even with a shorter alias.
    expect(titles(res.slice(1))).toEqual(['Plan Archive', 'Planning Board', 'Other Thing']);
    expect(res[1]).toMatchObject({ field: 'title', tier: 'prefix' });
    expect(res[1]!.alias).toBeUndefined();
    expect(res[3]).toMatchObject({
      node: aliased,
      tier: 'prefix',
      field: 'alias',
      alias: 'Plan Draft',
    });
    // Alias tiers rank the same way as title tiers.
    const word = node('Zeta', { aliases: ['Old Plan'] });
    const fuzzy = node('Alpha', { aliases: ['Pale Lantern'] });
    const r2 = searchTitles([fuzzy, word], 'plan');
    expect(r2.map((m) => [m.node.title, m.tier, m.alias])).toEqual([
      ['Zeta', 'word-start', 'Old Plan'],
      ['Alpha', 'fuzzy', 'Pale Lantern'],
    ]);
  });

  it('stable ties', () => {
    const nodes = [
      node('Topic Beta', { id: 'b2' }),
      node('Topic Alpha', { id: 'z9', level: 2 }), // heading node
      node('topic alpha', { id: 'a1' }),
      node('Topic Alpha', { id: 'a0' }),
      node('Topic Longer Name', { id: 'c3' }),
    ];
    const res = searchTitles(nodes, 'topic');
    // Shorter string first; then file nodes before headings; title A–Z (base); then ID.
    expect(res.map((m) => m.node.id)).toEqual(['b2', 'a0', 'a1', 'z9', 'c3']);
    // Same result for any input order, and on repeat.
    const reversed = searchTitles([...nodes].reverse(), 'topic');
    expect(reversed.map((m) => m.node.id)).toEqual(['b2', 'a0', 'a1', 'z9', 'c3']);
    expect(searchTitles(nodes, 'topic')).toEqual(res);
  });

  it('case and diacritics', () => {
    expect(normalizeForSearch('  Café   Crème\tNotes ')).toBe('cafe creme notes');
    expect(normalizeForSearch('ÅNGSTRÖM')).toBe('angstrom');
    const cafe = node('Café Notes', { aliases: ['Crème Ideas'] });
    const plain = node('Plain Notes');
    for (const q of ['cafe', 'CAFÉ', 'Cafe', 'café']) {
      const res = searchTitles([plain, cafe], q);
      expect(res).toHaveLength(1);
      expect(res[0]).toMatchObject({ node: cafe, tier: 'prefix', field: 'title' });
    }
    expect(searchTitles([cafe], 'CREME')[0]).toMatchObject({
      tier: 'prefix',
      field: 'alias',
      alias: 'Crème Ideas',
    });
    expect(searchTitles([cafe], 'café notes')[0]!.tier).toBe('exact');
    expect(searchTitles([cafe], 'cafe  notes')[0]!.tier).toBe('exact');
  });

  it('word starts look at the whole code point before the match', () => {
    // U+10400 is an astral letter: `note` after it is inside the word.
    const inside = node('\u{10400}note keeper');
    // An astral symbol is not a letter: `note` after it starts a word.
    const after = node('\u{1F331}note keeper');
    expect(searchTitles([inside], 'note')[0]).toMatchObject({ tier: 'fuzzy' });
    expect(searchTitles([after], 'note')[0]).toMatchObject({ tier: 'word-start' });
    // The subsequence bonus follows the same boundary.
    const fuzzyInside = searchTitles([node('\u{10400}nxote')], 'nt')[0]!.score;
    const fuzzyAfter = searchTitles([node('\u{1F331}nxote')], 'nt')[0]!.score;
    expect(fuzzyAfter).toBeGreaterThan(fuzzyInside);
  });

  it('no match excluded', () => {
    const nodes = [node('Sample Note', { aliases: ['Example'] }), node('Garden Plan')];
    expect(searchTitles(nodes, 'xyz')).toEqual([]);
    expect(titles(searchTitles(nodes, 'exa'))).toEqual(['Sample Note']);
    // Characters out of order are not a subsequence.
    expect(searchTitles(nodes, 'nalp')).toEqual([]);
    expect(searchTitles(nodes, '')).toEqual([]);
    expect(searchTitles(nodes, '   ')).toEqual([]);
  });

  it('type filter and counts', () => {
    expect(SEARCH_FILTERS).toEqual(['All', 'People', 'MOCs', 'Notes', 'Books', 'Journal']);
    expect(FILTER_TYPES).toEqual({
      People: 'person',
      MOCs: 'moc',
      Notes: 'note',
      Books: 'literature',
      Journal: 'journal',
    });
    const nodes = [
      node('Sample Person', { type: 'person' }),
      node('Other Person', { type: 'person' }),
      node('Topics Map', { type: 'moc' }),
      node('Archive Map', { type: 'moc' }),
      node('Beta Map', { type: 'moc' }),
      node('Sample Idea', { type: 'note' }),
      node('Sample Book', { type: 'literature' }),
      node('2024-01-02', { type: 'journal' }),
    ];

    const all = titleSearch(nodes, 'sample', 'All');
    expect(titles(all.results)).toEqual(['Sample Book', 'Sample Idea', 'Sample Person']);
    expect(all.counts).toEqual({ All: 3, People: 1, MOCs: 0, Notes: 1, Books: 1, Journal: 0 });

    for (const filter of SEARCH_FILTERS) {
      const r = titleSearch(nodes, 'sample', filter);
      // Counts follow the query, not the chosen chip.
      expect(r.counts).toEqual(all.counts);
      if (filter === 'All') continue;
      expect(r.results.every((m) => m.node.type === FILTER_TYPES[filter])).toBe(true);
      expect(r.results).toHaveLength(all.counts[filter]);
    }

    const mapQuery = titleSearch(nodes, 'map', 'MOCs');
    expect(titles(mapQuery.results)).toEqual(['Beta Map', 'Topics Map', 'Archive Map']);
    expect(mapQuery.counts.MOCs).toBe(3);
    expect(mapQuery.counts.People).toBe(0);

    // Empty query: totals; All gives no results (Recent is shown instead).
    const totals = { All: 8, People: 2, MOCs: 3, Notes: 1, Books: 1, Journal: 1 };
    expect(countByFilter(nodes)).toEqual(totals);
    const emptyAll = titleSearch(nodes, '', 'All');
    expect(emptyAll).toEqual({ results: [], counts: totals });

    // Empty query + MOCs: every MOC A to Z.
    const emptyMocs = titleSearch(nodes, '  ', 'MOCs');
    expect(emptyMocs.counts).toEqual(totals);
    expect(titles(emptyMocs.results)).toEqual(['Archive Map', 'Beta Map', 'Topics Map']);
    expect(emptyMocs.results.every((m) => m.tier === 'exact' && m.score === 0)).toBe(true);
    expect(sortByTitle(nodes.filter((n) => n.type === 'person')).map((n) => n.title)).toEqual([
      'Other Person',
      'Sample Person',
    ]);
  });

  it('1,000 nodes under 100 ms', () => {
    // Invented corpus from generic words, deterministic PRNG.
    const words = (
      'alpha beta garden river stone paper window cloud harbor lantern meadow orbit ' +
      'pencil quiet signal timber valley winter amber canyon delta ember forest glacier ' +
      'island journey kettle ladder marble north ocean pillar summit tunnel'
    ).split(' ');
    const types: NoteType[] = ['note', 'person', 'moc', 'literature', 'journal'];
    let s = 42;
    const rand = () => {
      s = (s * 1103515245 + 12345) % 2147483648;
      return s / 2147483648;
    };
    const pick = () => words[Math.floor(rand() * words.length)]!;
    const phrase = () =>
      Array.from({ length: 2 + Math.floor(rand() * 4) }, pick)
        .map((w) => w[0]!.toUpperCase() + w.slice(1))
        .join(' ');
    const spec = Array.from({ length: 1000 }, (_, i) => ({
      title: phrase(),
      aliases: Array.from({ length: Math.floor(rand() * 4) }, phrase),
      type: types[i % types.length]!,
      level: i % 4 === 0 ? 1 : 0,
    }));

    const timings: number[] = [];
    const queries = ['gar', 'river stone', 'mdw', 'a', 'lantern'];
    for (const q of queries) {
      // Fresh node objects each run, so no normalisation is cached from a previous run.
      const nodes = spec.map((x, i) => ({
        id: `bench-${i}`,
        file: `permanent/bench_${i}.org`,
        ...x,
      }));
      const t0 = performance.now();
      const r = titleSearch(nodes, q, 'Notes');
      timings.push(performance.now() - t0);
      expect(r.counts.All).toBeGreaterThan(0);
    }
    timings.sort((a, b) => a - b);
    const median = timings[2]!;
    console.log(`title search median over 1,000 nodes: ${median.toFixed(2)} ms`, timings);
    expect(median).toBeLessThan(100);
  });
});

describe('date text finds journal days (review decision 53)', () => {
  const day = (id: string, title: string) => node(title, { id, type: 'journal' });
  const nodes = [
    day('2026-12-10', 'December, 10 2026 (Thu)'),
    day('2026-12-12', 'December, 12 2026 (Sat)'),
    day('2026-11-30', 'November, 30 2026 (Mon)'),
    node('Notes from 2026-12-10 meeting', { id: 'n-dated' }),
  ];
  const now = new Date(2026, 11, 13, 8, 0);
  const ids = (q: string, filter: 'All' | 'Journal' = 'Journal') =>
    titleSearch(nodes, q, filter, { now }).results.map((m) => m.node.id);

  it('an ISO date or a prefix with the full year matches day IDs', () => {
    expect(ids('2026-12-10')).toEqual(['2026-12-10']);
    expect(ids('2026-12')).toEqual(['2026-12-10', '2026-12-12']);
    // Equal matches keep the usual tie order: title A to Z.
    expect(ids('2026-1')).toEqual(['2026-12-10', '2026-12-12', '2026-11-30']);
    expect(ids('2026-12-10')[0]).toBe('2026-12-10');
    expect(titleSearch(nodes, '2026-12-10', 'All', { now }).results[0]!.tier).toBe('exact');
    // Under All, a note whose title holds the date is still found by its title.
    expect(ids('2026-12-10', 'All')).toEqual(['2026-12-10', 'n-dated']);
    // Not a date (no full year): only titles match, so a day with no 20 in its title is not found.
    const bare = [day('2026-12-10', 'Garden day')];
    expect(titleSearch(bare, '20', 'Journal', { now }).results).toEqual([]);
    expect(titleSearch(bare, '2026', 'Journal', { now }).results).toHaveLength(1);
  });

  it('today and yesterday are device-local days, only when now is given', () => {
    expect(ids('yesterday')).toEqual(['2026-12-12']);
    expect(ids('today')).toEqual([]);
    expect(titleSearch(nodes, 'yesterday', 'Journal').results).toEqual([]);
    expect(localDayId(new Date(2027, 0, 1, 0, 30), -1)).toBe('2026-12-31');
    expect(localDayId(new Date(2026, 11, 13, 23, 59))).toBe('2026-12-13');
  });

  it('only journal nodes match date text', () => {
    const notJournal = [node('Plain', { id: '2026-12-10', type: 'note' })];
    expect(titleSearch(notJournal, '2026-12', 'All', { now }).results).toEqual([]);
  });
});

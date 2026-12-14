import { describe, expect, it } from 'vitest';
import { compare, formatReport, type IndexData } from './compare';

const base = (): IndexData => ({
  files: ['a.org', 'b.org'],
  nodes: [
    {
      id: 'n1',
      title: 'One',
      file: 'a.org',
      level: 0,
      olp: null,
      aliases: ['Uno', 'Eins'],
      tags: ['x', 'y'],
    },
    { id: 'n2', title: 'Two', file: 'b.org', level: 1, olp: ['Top'], aliases: [], tags: [] },
  ],
  links: [
    { source: 'n1', dest: 'n2', type: 'id' },
    { source: 'n1', dest: '//example.com', type: 'https' },
  ],
});

describe('compare', () => {
  it('reports 0 mismatches for equal indexes, ignoring order of tags and aliases', () => {
    const cand = base();
    cand.nodes[0]!.aliases.reverse();
    cand.nodes[0]!.tags.reverse();
    cand.links.reverse();
    expect(compare(base(), cand).mismatches).toBe(0);
  });

  it('counts a dropped link and names its source and destination', () => {
    const cand = base();
    cand.links.pop();
    const r = compare(base(), cand);
    expect(r.mismatches).toBe(1);
    expect(r.links.missing).toEqual([{ source: 'n1', dest: '//example.com', type: 'https' }]);
    expect(formatReport('t', r, { details: true, examples: 5 })).toContain(
      'n1 -> //example.com  (type https)',
    );
  });

  it('treats a link with a different type as missing plus extra', () => {
    const cand = base();
    cand.links[0] = { source: 'n1', dest: 'n2', type: 'fuzzy' };
    expect(compare(base(), cand).mismatches).toBe(2);
  });

  it('counts duplicate links as a multiset', () => {
    const cand = base();
    cand.links.push({ source: 'n1', dest: 'n2', type: 'id' });
    const r = compare(base(), cand);
    expect(r.links.extra).toHaveLength(1);
  });

  it('counts a duplicated node row as extra (and a duplicated truth row as missing)', () => {
    const cand = base();
    cand.nodes.push({ ...cand.nodes[1]! });
    const r = compare(base(), cand);
    expect(r.nodes.extra).toEqual(['n2']);
    expect(r.mismatches).toBe(1);
    const back = compare(cand, base());
    expect(back.nodes.missing).toEqual(['n2']);
    expect(back.mismatches).toBe(1);
  });

  it('reports missing and extra nodes, files and differing fields', () => {
    const cand = base();
    cand.files = ['a.org', 'c.org'];
    cand.nodes[0]!.title = 'Changed';
    cand.nodes[0]!.olp = [];
    cand.nodes[1] = { ...cand.nodes[1]!, id: 'n3' };
    const r = compare(base(), cand);
    expect(r.files.missing).toEqual(['b.org']);
    expect(r.files.extra).toEqual(['c.org']);
    expect(r.nodes.missing).toEqual(['n2']);
    expect(r.nodes.extra).toEqual(['n3']);
    expect(r.fields.map((f) => f.field)).toEqual(['title']); // [] and null olp are equal
    expect(r.mismatches).toBe(5);
  });

  it('counts a changed alias in the alias multiset and the node fields', () => {
    const cand = base();
    cand.nodes[0]!.aliases = ['Uno', 'Other'];
    const r = compare(base(), cand);
    expect(r.aliases.missing).toEqual([['n1', 'Eins']]);
    expect(r.aliases.extra).toEqual([['n1', 'Other']]);
    expect(r.fields.map((f) => f.field)).toEqual(['aliases']);
    expect(r.mismatches).toBe(3);
  });

  it('counts a dropped tag in the tag multiset and the node fields', () => {
    const cand = base();
    cand.nodes[0]!.tags = ['x'];
    const r = compare(base(), cand);
    expect(r.tags.missing).toEqual([['n1', 'y']]);
    expect(r.tags.extra).toEqual([]);
    expect(r.fields.map((f) => f.field)).toEqual(['tags']);
    expect(r.mismatches).toBe(2);
  });

  it('prints counts only without details', () => {
    const cand = base();
    cand.links.pop();
    const text = formatReport('t', compare(base(), cand), { details: false, examples: 5 });
    expect(text).toContain('TOTAL mismatches: 1');
    expect(text).not.toContain('example.com');
    expect(text).not.toContain('n1');
    expect(text).not.toContain('a.org');
  });

  it('prints only fixed link type labels without details', () => {
    const cand = base();
    const odd = 'secret\ntype';
    const truth = base();
    truth.links.push(
      { source: 'n1', dest: 'n2', type: odd },
      { source: 'n2', dest: 'n1', type: 'zzz' },
    );
    cand.links.push({ source: 'n1', dest: 'n2', type: odd });
    const r = compare(truth, cand);
    expect(r.mismatches).toBe(1);
    const text = formatReport('t', r, { details: false, examples: 5 });
    expect(text).not.toContain('secret');
    expect(text).not.toContain('zzz');
    expect(text).toMatch(/type=other\s+2\s+1\s+1\s+1\s+0/);
    expect(text).toContain('type=https');
    expect(formatReport('t', r, { details: true, examples: 5 })).toContain('type=zzz');
  });
});

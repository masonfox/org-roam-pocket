/**
 * Task 5.2: the full-text query sanitiser (search spec "Full-text query
 * handling"; decision record AC11). Every input, however hostile, becomes
 * plain quoted words or "too short"; FTS5 syntax never gets through.
 */
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { sanitizeQuery } from '../src/search/query';

interface Case {
  name: string;
  q: string;
  words: string[];
  match: string | null;
}

const CASES: Case[] = [
  { name: 'double quote', q: '"', words: [], match: null },
  { name: 'star', q: '*', words: [], match: null },
  { name: 'NEAR', q: 'NEAR', words: ['near'], match: '"near"*' },
  {
    name: 'NEAR group',
    q: 'NEAR(roadmap bed, 2)',
    words: ['near', 'roadmap', 'bed', '2'],
    match: '"near" "roadmap" "bed" "2"*',
  },
  { name: 'minus', q: '-', words: [], match: null },
  { name: 'negated word', q: '-roadmap', words: ['roadmap'], match: '"roadmap"*' },
  { name: 'colon', q: ':', words: [], match: null },
  {
    name: 'column filter',
    q: 'body:roadmap',
    words: ['body', 'roadmap'],
    match: '"body" "roadmap"*',
  },
  { name: 'unbalanced quotes', q: '"roadmap', words: ['roadmap'], match: '"roadmap"*' },
  {
    name: 'AND OR NOT',
    q: 'roadmap AND bed OR NOT corner',
    words: ['roadmap', 'and', 'bed', 'or', 'not', 'corner'],
    match: '"roadmap" "and" "bed" "or" "not" "corner"*',
  },
  { name: 'parentheses', q: '(roadmap)', words: ['roadmap'], match: '"roadmap"*' },
  { name: 'caret and plus', q: '^road + map', words: ['road', 'map'], match: '"road" "map"*' },
  { name: 'empty', q: '', words: [], match: null },
  { name: 'whitespace only', q: ' \t\n ', words: [], match: null },
  { name: 'one character', q: 'r', words: ['r'], match: null },
  { name: 'two one-letter words', q: 'a b', words: ['a', 'b'], match: '"a" "b"*' },
  {
    name: 'quotes and colon',
    q: '"no-dig" corner: March',
    words: ['no', 'dig', 'corner', 'march'],
    match: '"no" "dig" "corner" "march"*',
  },
  {
    name: 'full-width letters (NFKC)',
    q: 'ＲＯＡＤＭＡＰ',
    words: ['roadmap'],
    match: '"roadmap"*',
  },
  { name: 'diacritics kept for the tokenizer', q: 'Café', words: ['café'], match: '"café"*' },
  {
    name: 'private-use sentinels dropped',
    q: '\uE000road\uE001map',
    words: ['road', 'map'],
    match: '"road" "map"*',
  },
];

describe('sanitizeQuery', () => {
  it.each(CASES.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const s = sanitizeQuery(c.q);
    expect(s.words).toEqual(c.words);
    expect(s.match).toBe(c.match);
    expect(s.tooShort).toBe(c.match === null);
  });

  it('17 words are cut to the first 16, and 1,000 characters to 200', () => {
    const seventeen = Array.from({ length: 17 }, (_, i) => `w${i + 1}`);
    const s = sanitizeQuery(seventeen.join(' '));
    expect(s.words).toEqual(seventeen.slice(0, 16));
    const long = sanitizeQuery('x'.repeat(1000));
    expect(long.words).toEqual(['x'.repeat(200)]);
  });

  it('every sanitised expression is valid FTS5 syntax', () => {
    const db = new DatabaseSync(':memory:');
    db.exec("CREATE VIRTUAL TABLE t USING fts5(a, tokenize = 'unicode61 remove_diacritics 2')");
    db.prepare('INSERT INTO t (a) VALUES (?)').run('roadmap near the bed and corner');
    const inputs = [...CASES.map((c) => c.q), 'x'.repeat(1000), '"'.repeat(1000), 'a"b*c:d(e)f^g'];
    for (const q of inputs) {
      const { match } = sanitizeQuery(q);
      if (match === null) continue;
      expect(() => db.prepare('SELECT count(*) FROM t WHERE t MATCH ?').get(match)).not.toThrow();
    }
    db.close();
  });
});

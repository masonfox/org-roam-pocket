import { describe, expect, it } from 'vitest';
import { BRACKET_SRC, linkDisplayFormat } from '../src/links';

/** org-link-display-format as the regular expression computes it (the reference). */
function byRegex(s: string): string {
  return s.replace(
    new RegExp(BRACKET_SRC, 'gu'),
    (_m, link: string, desc: string | undefined) => desc ?? link,
  );
}

describe('linkDisplayFormat (review finding security-1: a linear scan)', () => {
  it('reduces bracket links to their description, or their path', () => {
    expect(linkDisplayFormat('See [[id:a][Compost]] and [[https://example.invalid]].')).toBe(
      'See Compost and https://example.invalid.',
    );
    expect(linkDisplayFormat('[[a\\]b][d]]')).toBe('d');
    expect(linkDisplayFormat('[[a]] [[b][]]')).toBe('a [[b][]]'); // an empty description: no link
    expect(linkDisplayFormat('no link [[here')).toBe('no link [[here');
  });

  it('gives what the regular expression gives, on every short string of link characters', () => {
    // Every string of up to 8 characters over [ ] \ a, each with "[[" in front.
    const alphabet = ['[', ']', '\\', 'a'];
    let tails = [''];
    let checked = 0;
    for (let len = 0; len <= 8; len++) {
      for (const tail of tails) {
        for (const s of [`[[${tail}`, `x[[${tail}]]`, `[[${tail}][d]]`]) {
          expect(linkDisplayFormat(s), JSON.stringify(s)).toBe(byRegex(s));
          checked++;
        }
      }
      tails = tails.flatMap((t) => alphabet.map((c) => t + c));
    }
    expect(checked).toBeGreaterThan(200_000);
  });

  it('gives what the regular expression gives on random longer strings', () => {
    // mulberry32: a small seeded generator whose output bits are all usable.
    let seed = 12345;
    const rand = (n: number) => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % n;
    };
    const parts = ['[[', ']]', '][', '[', ']', '\\', '\\\\', '\\\\\\', 'a', ' ', 'é', '\u{1F33F}'];
    const seen = new Array<number>(parts.length).fill(0);
    for (let t = 0; t < 5000; t++) {
      let s = '';
      for (let i = rand(12); i >= 0; i--) {
        const k = rand(parts.length);
        seen[k] = (seen[k] as number) + 1;
        s += parts[k];
      }
      expect(linkDisplayFormat(s), JSON.stringify(s)).toBe(byRegex(s));
    }
    // Every fragment occurs, the two-unit one included.
    expect(Math.min(...seen)).toBeGreaterThan(1000);
  });

  it('a description that starts with a surrogate pair (two UTF-16 units)', () => {
    for (const s of [
      '[[a][\u{1F33F}x]]',
      '[[a][\u{1F33F}]]',
      '[[a][\u{1F33F}]]]',
      'x [[id:1][\u{1F33F}]] y [[b][\u{1F33F}\u{1F33F}]]',
      '[[\u{1F33F}]]',
    ]) {
      expect(linkDisplayFormat(s), JSON.stringify(s)).toBe(byRegex(s));
    }
    expect(linkDisplayFormat('[[a][\u{1F33F}x]]')).toBe('\u{1F33F}x');
    expect(linkDisplayFormat('[[a][\u{1F33F}]]')).toBe('\u{1F33F}');
  });

  it('malformed selected text with long backslash runs is read in one pass', () => {
    const run = '\\'.repeat(20_000);
    // Unterminated links: no link, the text as it is.
    for (const s of [`[[a${run}b`, `[[${run}`, `[[a${run}[`, `[[${run}]x`, `x [[${run}][`]) {
      expect(linkDisplayFormat(s)).toBe(s);
    }
    // Links whose path is a long run: the path (an even run ends before ']]').
    expect(linkDisplayFormat(`[[${run}]]`)).toBe(run);
    expect(linkDisplayFormat(`[[${run}\\]]]`)).toBe(`${run}\\]`);
    expect(linkDisplayFormat(`[[a${run}][desc]] tail`)).toBe('desc tail');
  });
});

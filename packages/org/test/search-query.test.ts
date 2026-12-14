import { describe, expect, it } from 'vitest';
import { MAX_QUERY_CHARS, MAX_WORDS, searchQueryWords } from '../src/index';

describe('searchQueryWords (shared full-text eligibility)', () => {
  it('normalises compatibility forms before counting', () => {
    // U+FB03 (ffi ligature) and U+33CB (squared HP) expand under NFKC.
    expect(searchQueryWords('\uFB03')).toEqual({ words: ['ffi'], tooShort: false });
    expect(searchQueryWords('\u33CB')).toEqual({ words: ['hp'], tooShort: false });
  });

  it('counts letters and digits only, after the character cut', () => {
    expect(searchQueryWords('a!').tooShort).toBe(true);
    expect(searchQueryWords('a b').tooShort).toBe(false);
    const past = `a${' '.repeat(MAX_QUERY_CHARS - 1)}b`;
    expect(searchQueryWords(past)).toEqual({ words: ['a'], tooShort: true });
    const at = `a${' '.repeat(MAX_QUERY_CHARS - 2)}b`;
    expect(searchQueryWords(at)).toEqual({ words: ['a', 'b'], tooShort: false });
  });

  it('keeps at most MAX_WORDS words', () => {
    const words = Array.from({ length: MAX_WORDS + 1 }, (_, i) => `w${i}`);
    expect(searchQueryWords(words.join(' ')).words).toHaveLength(MAX_WORDS);
  });
});

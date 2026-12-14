/**
 * Full-text query sanitiser (task 5.2; search spec "Full-text query handling").
 *
 * The user's text is never passed to FTS5 as syntax. It is NFKC-normalised,
 * cut to {@link MAX_QUERY_CHARS} characters, split on anything that is not a
 * letter or a digit, lower-cased and capped at {@link MAX_WORDS} words. Each
 * word becomes a double-quoted FTS5 string (the last one a prefix term, so a
 * partly typed word still matches); the words are ANDed. Quotes, `*`, `-`,
 * `:`, `^`, parentheses and the operators `NEAR`, `AND`, `OR`, `NOT` are
 * therefore either dropped (punctuation) or searched as plain words.
 */

/** Characters of the query that are considered at all; the rest is ignored. */
export const MAX_QUERY_CHARS = 200;
/** Words kept from the query; the rest is ignored. */
export const MAX_WORDS = 16;
/** A query whose words total fewer characters than this is "too short". */
export const MIN_QUERY_CHARS = 2;

export interface SanitizedQuery {
  /** The words searched for, lower-cased, in query order. */
  words: string[];
  /** The FTS5 MATCH expression, or null when the query is too short. */
  match: string | null;
  tooShort: boolean;
}

export function sanitizeQuery(raw: string): SanitizedQuery {
  const cut = Array.from(raw.normalize('NFKC')).slice(0, MAX_QUERY_CHARS).join('');
  const words = cut
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== '')
    .map((w) => w.toLowerCase())
    .slice(0, MAX_WORDS);
  const chars = words.reduce((n, w) => n + Array.from(w).length, 0);
  if (chars < MIN_QUERY_CHARS) return { words, match: null, tooShort: true };
  // Words hold only letters and digits, so they never contain a double quote.
  const match = words.map((w, i) => (i === words.length - 1 ? `"${w}"*` : `"${w}"`)).join(' ');
  return { words, match, tooShort: false };
}

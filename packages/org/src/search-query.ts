/**
 * Full-text query words and eligibility (search spec "Full-text query
 * handling"), shared by the server sanitiser and the Find screen so both agree
 * on which queries are searched.
 *
 * The query is NFKC-normalised, cut to {@link MAX_QUERY_CHARS} characters,
 * split on anything that is not a letter or a digit, lower-cased and capped at
 * {@link MAX_WORDS} words. It is too short when those words total fewer than
 * {@link MIN_QUERY_CHARS} characters. Building the FTS5 expression stays in
 * the API.
 */

/** Characters of the query that are considered at all; the rest is ignored. */
export const MAX_QUERY_CHARS = 200;
/** Words kept from the query; the rest is ignored. */
export const MAX_WORDS = 16;
/** A query whose words total fewer characters than this is "too short". */
export const MIN_QUERY_CHARS = 2;

export interface QueryWords {
  /** The words searched for, lower-cased, in query order. */
  words: string[];
  tooShort: boolean;
}

export function searchQueryWords(raw: string): QueryWords {
  const cut = Array.from(raw.normalize('NFKC')).slice(0, MAX_QUERY_CHARS).join('');
  const words = cut
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== '')
    .map((w) => w.toLowerCase())
    .slice(0, MAX_WORDS);
  const chars = words.reduce((n, w) => n + Array.from(w).length, 0);
  return { words, tooShort: chars < MIN_QUERY_CHARS };
}

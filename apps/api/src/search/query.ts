/**
 * Full-text query sanitiser (task 5.2; search spec "Full-text query handling").
 *
 * The user's text is never passed to FTS5 as syntax. Its words come from the
 * shared {@link searchQueryWords} (NFKC-normalised, cut to
 * MAX_QUERY_CHARS characters, split on anything that is not a letter
 * or a digit, lower-cased, capped at MAX_WORDS words), so the Find
 * screen gates on the same rule. Each word becomes a double-quoted FTS5 string
 * (the last one a prefix term, so a partly typed word still matches); the
 * words are ANDed. Quotes, `*`, `-`, `:`, `^`, parentheses and the operators
 * `NEAR`, `AND`, `OR`, `NOT` are therefore either dropped (punctuation) or
 * searched as plain words.
 */
import { searchQueryWords } from '@org-roam-pocket/org';

export interface SanitizedQuery {
  /** The words searched for, lower-cased, in query order. */
  words: string[];
  /** The FTS5 MATCH expression, or null when the query is too short. */
  match: string | null;
  tooShort: boolean;
}

export function sanitizeQuery(raw: string): SanitizedQuery {
  const { words, tooShort } = searchQueryWords(raw);
  if (tooShort) return { words, match: null, tooShort: true };
  // Words hold only letters and digits, so they never contain a double quote.
  const match = words.map((w, i) => (i === words.length - 1 ? `"${w}"*` : `"${w}"`)).join(' ');
  return { words, match, tooShort: false };
}

import { pySplit } from './pycompat';

/**
 * Emacs `split-string-and-unquote` as the spike implemented it: Python
 * `shlex.split(s, posix=True)`, falling back to `s.split()` when shlex raises
 * (unbalanced quote or a trailing escape).
 */
export function splitStringAndUnquote(s: string): string[] {
  try {
    return shlexSplitPosix(s);
  } catch {
    return pySplit(s);
  }
}

const WHITESPACE = ' \t\r\n';
const QUOTES = `'"`;
const ESCAPE = '\\';
const ESCAPED_QUOTES = '"';

/** Port of CPython `shlex.split(s, comments=False, posix=True)`. Throws on unbalanced input. */
export function shlexSplitPosix(s: string): string[] {
  const chars = [...s];
  let pos = 0;
  let state: string | null = ' ';
  const tokens: string[] = [];

  const readToken = (): string | null => {
    let quoted = false;
    let escapedState = ' ';
    let token = '';
    for (;;) {
      const next = pos < chars.length ? (chars[pos++] as string) : '';
      if (state === null) {
        token = '';
        break;
      } else if (state === ' ') {
        if (!next) {
          state = null;
          break;
        } else if (WHITESPACE.includes(next)) {
          if (token || quoted) break;
          continue;
        } else if (ESCAPE.includes(next)) {
          escapedState = 'a';
          state = next;
        } else if (QUOTES.includes(next)) {
          state = next;
        } else {
          token = next;
          state = 'a';
        }
      } else if (QUOTES.includes(state)) {
        quoted = true;
        if (!next) throw new Error('No closing quotation');
        if (next === state) {
          state = 'a';
        } else if (ESCAPE.includes(next) && ESCAPED_QUOTES.includes(state)) {
          escapedState = state;
          state = next;
        } else {
          token += next;
        }
      } else if (ESCAPE.includes(state)) {
        if (!next) throw new Error('No escaped character');
        // Within quotes only the quote itself or the escape character may be escaped.
        if (QUOTES.includes(escapedState) && next !== state && next !== escapedState) {
          token += state;
        }
        token += next;
        state = escapedState;
      } else {
        // state 'a'
        if (!next) {
          state = null;
          break;
        } else if (WHITESPACE.includes(next)) {
          state = ' ';
          if (token || quoted) break;
          continue;
        } else if (QUOTES.includes(next)) {
          state = next;
        } else if (ESCAPE.includes(next)) {
          escapedState = 'a';
          state = next;
        } else {
          token += next;
        }
      }
    }
    if (!quoted && token === '') return null;
    return token;
  };

  for (;;) {
    const t = readToken();
    if (t === null) return tokens;
    tokens.push(t);
  }
}

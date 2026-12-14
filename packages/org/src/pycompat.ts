/**
 * Python `str` / `re` semantics the indexer depends on. The indexer is a 1:1
 * port of the spike's Python indexer, so character classes and string helpers
 * follow CPython, not JavaScript:
 *
 * - `\s` / `str.isspace()` / `str.strip()` / `str.split()` use Python's
 *   whitespace set (includes U+001C..U+001F and U+0085, excludes U+FEFF).
 * - `\w` is Unicode-aware (letters, numbers, underscore).
 * - `.` matches any code point except `\n` (JavaScript's `.` also stops at `\r`).
 * - `\b` is a Unicode word boundary (JavaScript's `\b` is ASCII-only).
 */

/** Characters for which Python's `str.isspace()` is true (as a regex class body). */
export const WS =
  '\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
/** Python `\s`. */
export const S = `[${WS}]`;
/** Python `\S`. */
export const NS = `[^${WS}]`;
/** Python `\w` class body (use inside `[...]`). */
export const W_BODY = '\\p{L}\\p{N}_';
/** Python `\w`. */
export const W = `[${W_BODY}]`;
/** Python `.` without DOTALL. */
export const DOT = '[^\\n]';
/** Python `\b` (Unicode word boundary). */
export const WORD_BOUNDARY = `(?:(?<=${W})(?!${W})|(?<!${W})(?=${W}))`;

const WS_RE = new RegExp(S, 'u');
const LEADING_WS_RE = new RegExp(`^${S}+`, 'u');
const TRAILING_WS_RE = new RegExp(`${S}+$`, 'u');
const WS_RUN_RE = new RegExp(`${S}+`, 'u');

export function isSpace(ch: string): boolean {
  return WS_RE.test(ch);
}

/** Python `s.strip()`. */
export function pyStrip(s: string): string {
  return s.replace(LEADING_WS_RE, '').replace(TRAILING_WS_RE, '');
}

/** Python `s.strip(chars)` for an explicit set of characters. */
export function pyStripChars(s: string, chars: string): string {
  const cps = [...s];
  let a = 0;
  let b = cps.length;
  while (a < b && chars.includes(cps[a] as string)) a++;
  while (b > a && chars.includes(cps[b - 1] as string)) b--;
  return cps.slice(a, b).join('');
}

/** Python `s.split()` (no separator: runs of whitespace, no empty strings). */
export function pySplit(s: string): string[] {
  return pyStrip(s)
    .split(WS_RUN_RE)
    .filter((p) => p !== '');
}

/** Python `s.split(None, 1)`. */
export function pySplitOnce(s: string): string[] {
  const t = s.replace(LEADING_WS_RE, '');
  if (t === '') return [];
  const m = WS_RUN_RE.exec(t);
  if (!m) return [t];
  const rest = t.slice(m.index + m[0].length);
  return rest === '' ? [t.slice(0, m.index)] : [t.slice(0, m.index), rest];
}

/** Escape text for use as a literal inside a `u`-flag regular expression (Python `re.escape`). */
export function reEscape(s: string): string {
  return s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
}

/** Number of code points (Python `len`). */
export function pyLen(s: string): number {
  return Array.from(s).length;
}

/** Compare strings by code point, like Python's `<` on `str`. */
export function compareCodePoints(a: string, b: string): number {
  if (a === b) return 0;
  const ia = a[Symbol.iterator]();
  const ib = b[Symbol.iterator]();
  for (;;) {
    const x = ia.next();
    const y = ib.next();
    if (x.done) return y.done ? 0 : -1;
    if (y.done) return 1;
    const cx = x.value.codePointAt(0) as number;
    const cy = y.value.codePointAt(0) as number;
    if (cx !== cy) return cx < cy ? -1 : 1;
  }
}

/** Compare tuples of strings element-wise by code point. */
export function compareTuples(a: readonly string[], b: readonly string[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const c = compareCodePoints(a[i] as string, b[i] as string);
    if (c !== 0) return c;
  }
  return a.length - b.length;
}

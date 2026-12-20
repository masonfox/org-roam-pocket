import { DOT, NS, W_BODY, WS } from './pycompat';

/**
 * Link syntax as org 9.8 / org-roam 2.3 see it in a Doom Emacs session
 * (ported from the spike's plain indexer).
 */

/**
 * Link types registered in a Doom (org-modules = nil) + org 9.8 + org-roam
 * session. Anything else in a bracket link becomes a `fuzzy` link
 * (org-element-link-parser behaviour).
 */
export const LINK_TYPES: readonly string[] = [
  'id',
  'roam',
  'https',
  'http',
  'file',
  'file+sys',
  'file+emacs',
  'mailto',
  'ftp',
  'news',
  'shell',
  'elisp',
  'doi',
  'help',
  'info',
  'attachment',
  'data',
];

/** Doom's `org-link-abbrev-alist` (string templates only); expanded before typing. */
export const LINK_ABBREVS: ReadonlyMap<string, string> = new Map([
  ['github', 'https://github.com/'],
  ['youtube', 'https://youtube.com/watch?v=%s'],
  ['google', 'https://google.com/search?q=%s'],
  ['gimages', 'https://google.com/images?q=%s'],
  ['gmap', 'https://maps.google.com/maps?q=%s'],
  ['kagi', 'https://kagi.com/search?q=%s'],
  ['duckduckgo', 'https://duckduckgo.com/?q=%s'],
  ['wikipedia', 'https://en.wikipedia.org/wiki/%s'],
  ['wolfram', 'https://wolframalpha.com/input/?i=%s'],
]);

// Longest first; equal lengths keep list order (Python's stable sort).
const TYPES_RE = [...LINK_TYPES]
  .sort((a, b) => b.length - a.length)
  .map((t) => t.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'))
  .join('|');

export const BRACKET_SRC = String.raw`\[\[((?:[^\]\[\\]|\\(?:\\\\)*[\[\]]|\\+[^\]\[])+)\](?:\[([\s\S]+?)\])?\]`;
export const ANGLE_SRC = `<(${TYPES_RE}):([^>\\n]*(?:\\n[ \\t]*[^> \\t\\n][^>\\n]*)*)>`;
// org-link-plain-re (org 9.8), simplified: path may contain balanced (...) and
// must not end in punctuation.
export const PLAIN_SRC =
  `(?<![${W_BODY}])(${TYPES_RE}):` +
  String.raw`((?:[^\]\[ \t\n()<>]|\((?:[^\]\[ \t\n()<>]|\([^\]\[ \t\n()<>]*\))*\))+` +
  `(?<![,.;:!?"']))`;

export const BRACKET_RE = new RegExp(BRACKET_SRC, 'u');
export const ANY_LINK_RE_G = new RegExp(
  `(?:${BRACKET_SRC})|(?:${ANGLE_SRC})|(?:${PLAIN_SRC})`,
  'gu',
);
export const BRACKET_AT_START = new RegExp(`^(?:${BRACKET_SRC})`, 'u');
export const ANGLE_AT_START = new RegExp(`^(?:${ANGLE_SRC})`, 'u');
export const PLAIN_AT_START = new RegExp(`^(?:${PLAIN_SRC})`, 'u');

/** `=verbatim=` and `~code~` hide links from org-element. */
export const VERBATIM_RE_G = new RegExp(
  `(?:(?<=^)|(?<=[${WS}\\-('"{]))([=~])(${NS}|${NS}${DOT}*?${NS})\\1(?=[${WS}\\-.,;:!?')}"\\\\\\[]|$)`,
  'gu',
);

/** A bracket link found by `bracketLinkAt`: its end and its groups. */
interface BracketMatch {
  end: number;
  link: string;
  desc: string | undefined;
}

/**
 * The bracket link that `BRACKET_SRC` matches at `start` (where `s` has
 * `[[`), or null; the same match the regular expression finds, without its
 * backtracking. In the path a run of k backslashes before a bracket may escape
 * it (k odd, or k >= 4) or end the path before a `]` (k >= 2, or no run); the
 * regex tries the ends of the path in a fixed order: an end before which the
 * run is even (k >= 4) before going on, the first end it cannot go past (k = 0
 * or 2), then the ends with an odd run (k >= 3), latest first. For each end it
 * tries a description (lazily, up to the first `]]`) before none. `nextClose(i)`
 * is the first `]]` at or after i (-1 if none). Each character of the path is
 * looked at once.
 */
function bracketLinkAt(
  s: string,
  start: number,
  nextClose: (i: number) => number,
): BracketMatch | null {
  const evens: number[] = [];
  const odds: number[] = [];
  let terminal = -1;
  const n = s.length;
  let i = start + 2;
  while (i < n) {
    const c = s[i];
    if (c === '\\') {
      let j = i;
      while (j < n && s[j] === '\\') j++;
      const k = j - i;
      if (j >= n) break; // the path never closes
      const next = s[j];
      if (next === '[') {
        if (k === 2) break; // cannot escape it, and a path cannot end before '['
      } else if (next === ']') {
        if (k === 2) {
          terminal = j;
          break;
        }
        if (k >= 3) (k % 2 === 1 ? odds : evens).push(j);
      }
      i = j + 1; // the run and the character after it (escaped, or ordinary)
    } else if (c === ']') {
      if (i > start + 2) terminal = i; // an empty path does not match
      break;
    } else if (c === '[') {
      break;
    } else {
      i += 1;
    }
  }
  const ends = [...evens, ...(terminal >= 0 ? [terminal] : []), ...odds.reverse()];
  for (const p of ends) {
    if (s[p + 1] === '[') {
      // A description of at least one character (one code point), then ']]'.
      const first = s.codePointAt(p + 2);
      const min = p + 2 + (first !== undefined && first > 0xffff ? 2 : 1);
      const q = min < n ? nextClose(min) : -1;
      if (q >= 0) return { end: q + 2, link: s.slice(start + 2, p), desc: s.slice(p + 2, q) };
    }
    if (s[p + 1] === ']') return { end: p + 2, link: s.slice(start + 2, p), desc: undefined };
  }
  return null;
}

/**
 * org-link-display-format: `[[l][d]]` -> `d`, `[[l]]` -> `l`. The links are the
 * matches of `BRACKET_SRC` (as `String.replace` with it would find them), found
 * by a linear scan: selected text with long backslash runs cannot make it
 * backtrack.
 */
export function linkDisplayFormat(s: string): string {
  if (!s.includes('[[')) return s;
  // closes[i]: the first ']]' at or after i.
  const closes = new Int32Array(s.length + 1).fill(-1);
  for (let i = s.length - 2; i >= 0; i--) {
    closes[i] = s[i] === ']' && s[i + 1] === ']' ? i : (closes[i + 1] as number);
  }
  const nextClose = (i: number) => (i < s.length ? (closes[i] as number) : -1);
  let out = '';
  let pos = 0;
  for (let at = s.indexOf('[[', pos); at !== -1; at = s.indexOf('[[', pos)) {
    const m = bracketLinkAt(s, at, nextClose);
    if (m) {
      out += s.slice(pos, at) + (m.desc ?? m.link);
      pos = m.end;
    } else {
      out += s.slice(pos, at + 1);
      pos = at + 1;
    }
  }
  return out + s.slice(pos);
}

/** A bracket link found by {@link linkAt}: its range in the text and its parts. */
export interface LinkAtMatch {
  /** Offset of the first `[` and just past the last `]`. */
  from: number;
  to: number;
  /** The link path, unescaped (`org-link-unescape`): `id:<ID>`, a URL, ... */
  path: string;
  /** The description as written (`null` for `[[path]]`). */
  description: string | null;
}

/**
 * The bracket link (`[[path]]` or `[[path][description]]`, any type) that
 * contains the cursor or selection, or null. A cursor (`start === end`) must
 * be strictly inside the link; a selection may also span the whole link. Only
 * the line holding `start` is looked at (a link is never found across a line
 * break), and `=verbatim=` / `~code~` spans hide links as they do in
 * org-element. Found by the same linear scan as {@link linkDisplayFormat}.
 */
export function linkAt(text: string, start: number, end: number = start): LinkAtMatch | null {
  if (start < 0 || end < start || end > text.length) return null;
  const lineStart = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
  const breakAt = text.slice(start).search(/[\r\n]/u);
  const lineEnd = breakAt === -1 ? text.length : start + breakAt;
  if (end > lineEnd) return null;
  const line = text.slice(lineStart, lineEnd);
  const masked = maskVerbatim(line);
  if (!masked.includes('[[')) return null;
  const closes = new Int32Array(masked.length + 1).fill(-1);
  for (let i = masked.length - 2; i >= 0; i--) {
    closes[i] = masked[i] === ']' && masked[i + 1] === ']' ? i : (closes[i + 1] as number);
  }
  const nextClose = (i: number) => (i < masked.length ? (closes[i] as number) : -1);
  const a = start - lineStart;
  const b = end - lineStart;
  let pos = 0;
  for (let at = masked.indexOf('[[', pos); at !== -1; at = masked.indexOf('[[', pos)) {
    const m = bracketLinkAt(masked, at, nextClose);
    if (!m) {
      pos = at + 1;
      continue;
    }
    if (at > b) break;
    const inside = a === b ? at < a && a < m.end : at <= a && b <= m.end;
    if (inside) {
      // Read the parts from the real line: masking only blanked verbatim spans.
      const desc = m.desc === undefined ? null : line.slice(m.end - 2 - m.desc.length, m.end - 2);
      return {
        from: lineStart + at,
        to: lineStart + m.end,
        path: unescapeBracketPath(line.slice(at + 2, at + 2 + m.link.length)),
        description: desc,
      };
    }
    pos = m.end;
  }
  return null;
}

/** org-link-unescape for a bracket link path; newlines and surrounding blanks collapse to one space. */
export function unescapeBracketPath(raw: string): string {
  const out = raw.replace(/(\\+)(?=[[\]]|$)/gu, (_m, run: string) =>
    '\\'.repeat(Math.floor(run.length / 2)),
  );
  return out.replace(/[ \t]*\n[ \t]*/gu, ' ');
}

const ABBREV_RE = new RegExp(`^([\\-${W_BODY}]+)(?::([\\s\\S]*))?$`, 'u');
const TYPED_RE = new RegExp(`^(${TYPES_RE}):([\\s\\S]*)$`, 'u');
const DRIVE_RE = /^[A-Za-z]:[/\\]/u;
const CODEREF_RE = new RegExp(`^\\(${DOT}+\\)$`, 'u');

/** Return `[type, path]` like org-element-link-parser for a bracket link's (unescaped) path. */
export function classifyLink(rawPath: string): [type: string, path: string] {
  let raw = rawPath;
  const am = ABBREV_RE.exec(raw);
  if (am) {
    const tmpl = LINK_ABBREVS.get(am[1] as string);
    if (tmpl !== undefined) {
      const tag = am[2] ?? '';
      raw = tmpl.includes('%s') ? tmpl.replaceAll('%s', tag) : tmpl + tag;
    }
  }
  const m = TYPED_RE.exec(raw);
  if (m) return [m[1] as string, m[2] as string];
  if (
    raw.startsWith('./') ||
    raw.startsWith('../') ||
    raw.startsWith('/') ||
    raw.startsWith('~/') ||
    DRIVE_RE.test(raw)
  ) {
    return ['file', raw];
  }
  if (raw.startsWith('#')) return ['custom-id', raw.slice(1)];
  if (CODEREF_RE.test(raw)) return ['coderef', raw.slice(1, -1)];
  return ['fuzzy', raw];
}

/**
 * Mask `=verbatim=` / `~code~` spans with spaces, one per UTF-16 unit, so
 * link offsets in the masked line are offsets into the original line.
 */
export function maskVerbatim(line: string): string {
  return line.replace(VERBATIM_RE_G, (m) => ' '.repeat(m.length));
}

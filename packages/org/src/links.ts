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
const BRACKET_RE_G = new RegExp(BRACKET_SRC, 'gu');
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

/** org-link-display-format: `[[l][d]]` -> `d`, `[[l]]` -> `l`. */
export function linkDisplayFormat(s: string): string {
  return s.replace(BRACKET_RE_G, (_m, link: string, desc: string | undefined) => desc ?? link);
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

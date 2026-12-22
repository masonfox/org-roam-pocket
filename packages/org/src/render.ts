/**
 * Org-to-view parser for the read view (task 4.1; read-view spec "Rendered org
 * body", "Links in the body"). Pure: it turns a note's text into a small view
 * tree the PWA renders. It never changes the text and is not an org exporter.
 *
 * Supported: headings (TODO keyword, priority, tags), planning lines,
 * paragraphs, plain / ordered / description lists with checkboxes, tables,
 * quote / center / verse / special blocks, src / example / export / comment
 * blocks, fixed-width lines, comment lines, drawers, horizontal rules, and
 * inline emphasis, verbatim, code, links (bracket, angle, plain) and
 * timestamps. `#+keyword:` lines are hidden, not rendered,
 * except those listed in `KEYWORDS_SHOWN_IN_BODY`.
 *
 * Nothing is dropped: every source line belongs to exactly one top-level block
 * (`from`/`to`), to a hidden range (property drawers, the header keywords
 * shown in the note header, and other `#+key:` lines), or is blank; and
 * every inline node keeps its source, so `inlineSource(parseInline(s)) === s`.
 * Anything the parser does not recognise stays as literal text.
 */
import { ANGLE_SRC, BRACKET_SRC, PLAIN_SRC, classifyLink, unescapeBracketPath } from './links';
import { TODO_KEYWORDS, parseTags } from './indexer';

// ---------------------------------------------------------------------------
// View tree

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'bold' | 'italic' | 'underline' | 'strike'; marker: string; c: Inline[] }
  | { t: 'verbatim' | 'code'; marker: string; v: string }
  | {
      t: 'link';
      /** Link type as org-element types it (`id`, `roam`, `https`, `fuzzy`, ...). */
      linkType: string;
      /** Path after the type (search option kept, see `target`). */
      path: string;
      /** For `id` links: the ID without a `::search` option; otherwise `path`. */
      target: string;
      /** Description objects, or null for a link without one. */
      desc: Inline[] | null;
      /** The link exactly as written. */
      raw: string;
    }
  | { t: 'timestamp'; active: boolean; v: string };

export interface ListItem {
  bullet: string;
  /** `' '`, `'X'` or `'-'` for a checkbox, else null. */
  checkbox: string | null;
  /** Description-list term (`- term :: text`), else null. */
  term: Inline[] | null;
  /** The item's first paragraph. */
  c: Inline[];
  /** Everything after the first paragraph (nested lists, more paragraphs, ...). */
  children: Block[];
}

export interface PlanningItem {
  keyword: string;
  ts: Inline[];
}

interface Range {
  /** First source line (0-based). */
  from: number;
  /** One past the last source line. */
  to: number;
}

export type Block = Range &
  (
    | {
        t: 'heading';
        level: number;
        keyword: string | null;
        priority: string | null;
        title: Inline[];
        /** Title as plain text (for the outline). */
        text: string;
        tags: string[];
        /** `:ID:` from the heading's property drawer (never displayed). */
        id: string | null;
        /** A stable DOM anchor for the outline. */
        anchor: string;
      }
    | { t: 'paragraph'; c: Inline[] }
    | { t: 'list'; ordered: boolean; items: ListItem[] }
    | { t: 'table'; rows: (Inline[][] | 'rule')[] }
    | { t: 'quote' | 'center'; c: Block[] }
    | { t: 'special'; name: string; c: Block[] }
    | { t: 'verse'; lines: Inline[][] }
    | { t: 'src'; lang: string; v: string }
    | { t: 'example' | 'export' | 'comment-block' | 'fixed' | 'comment'; v: string }
    | { t: 'planning'; items: PlanningItem[] }
    | { t: 'drawer'; name: string; v: string }
    | { t: 'keyword'; key: string; value: Inline[] }
    | { t: 'rule' }
    /** Fallback: shown exactly as written. */
    | { t: 'literal'; v: string }
  );

export interface HiddenRange extends Range {
  reason: 'properties' | 'header' | 'keyword';
}

export interface OrgDoc {
  /** The text split into lines (CRLF and CR normalised); line numbers index this. */
  lines: string[];
  /** File-level properties (the drawer before the first heading), upper-cased keys. */
  fileProps: Map<string, string>;
  /** `#+title` values joined by a space ("" when there is none). */
  title: string;
  /** Raw `#+created` value, or null. */
  created: string | null;
  /** `#+filetags`, in order. */
  fileTags: string[];
  /** `#+parent` value parsed as inline objects, or null. */
  parent: Inline[] | null;
  blocks: Block[];
  hidden: HiddenRange[];
}

/** Keywords shown in the note header rather than the body. */
export const HEADER_KEYWORDS: ReadonlySet<string> = new Set([
  'TITLE',
  'CREATED',
  'FILETAGS',
  'PARENT',
]);

// ---------------------------------------------------------------------------
// Line patterns

const HEADING_RE = /^(\*+) [ \t]*(.*?)[ \t]*$/u;
/**
 * `#+key:` lines that stay visible in the read view (upper-case keys). All
 * other keywords are hidden as file metadata; these carry body content.
 * `#+transclude:` shows the link to the note it pulls in.
 */
const KEYWORDS_SHOWN_IN_BODY: ReadonlySet<string> = new Set(['TRANSCLUDE']);

const KEYWORD_RE = /^[ \t]*#\+([^:\s]+):[ \t]*(.*?)[ \t]*$/u;
const BLOCK_BEGIN_RE = /^[ \t]*#\+begin_(\S+)(?:[ \t]+(.*?))?[ \t]*$/iu;
const DBLOCK_BEGIN_RE = /^[ \t]*#\+begin:/iu;
const DBLOCK_END_RE = /^[ \t]*#\+end:?[ \t]*$/iu;
const DRAWER_RE = /^[ \t]*:([-\w]+):[ \t]*$/u;
const DRAWER_END_RE = /^[ \t]*:END:[ \t]*$/iu;
const PROPS_RE = /^[ \t]*:PROPERTIES:[ \t]*$/iu;
const PROP_RE = /^[ \t]*:([^:\s]+):(?:[ \t]+(.*?))?[ \t]*$/u;
const PLANNING_RE = /^[ \t]*(?:SCHEDULED|DEADLINE|CLOSED):/u;
const PLANNING_ITEM_RE = /(SCHEDULED|DEADLINE|CLOSED):[ \t]*/gu;
const COMMENT_RE = /^[ \t]*#(?: |$)/u;
const FIXED_RE = /^[ \t]*:(?: |$)/u;
const TABLE_RE = /^[ \t]*\|/u;
/** A table.el border line (`+---+---+`). */
const TABLE_EL_RE = /^[ \t]*\+-[-+]*\+?[ \t]*$/u;
const RULE_RE = /^[ \t]*-{5,}[ \t]*$/u;
/** A list bullet; `*` only when indented (at column 0 it is a heading). No alphabetical bullets (org default). */
const ITEM_RE = /^([ \t]*)((?<=[ \t])\*|[-+]|\d+[.)])([ \t]+|$)/u;
/** For dedented lines (indented in the source, so never headings): `*` at column 0 is a bullet. */
const DEDENTED_ITEM_RE = /^([ \t]*)(\*|[-+]|\d+[.)])([ \t]+|$)/u;
const itemRe = (dedented: boolean) => (dedented ? DEDENTED_ITEM_RE : ITEM_RE);
const CHECKBOX_RE = /^\[([ X-])\](?:[ \t]+|$)/u;
const TERM_RE = /^(.*?)[ \t]+::(?:[ \t]+|$)/u;
const PRIORITY_RE = /^\[#([A-Za-z0-9])\][ \t]*/u;
const TAGS_RE = /[ \t]+(:[\p{L}\p{N}_@#%:]+:)$/u;

const isBlank = (s: string) => /^[ \t]*$/u.test(s);
const indentOf = (s: string) => /^[ \t]*/u.exec(s)?.[0].length ?? 0;

// ---------------------------------------------------------------------------
// Inline objects

const BRACKET_Y = new RegExp(BRACKET_SRC, 'uy');
const ANGLE_Y = new RegExp(ANGLE_SRC, 'uy');
const PLAIN_Y = new RegExp(PLAIN_SRC, 'uy');
const TS_ONE = String.raw`(?:<\d{4}-\d{2}-\d{2}(?: [^>\n]*?)?>|\[\d{4}-\d{2}-\d{2}(?: [^\]\n]*?)?\])`;
const TIMESTAMP_Y = new RegExp(`${TS_ONE}(?:--${TS_ONE})?`, 'uy');

const EMPHASIS: Record<string, 'bold' | 'italic' | 'underline' | 'strike' | 'verbatim' | 'code'> = {
  '*': 'bold',
  '/': 'italic',
  _: 'underline',
  '+': 'strike',
  '=': 'verbatim',
  '~': 'code',
};
/** `org-emphasis-regexp-components`: allowed before the opening and after the closing marker. */
const PRE_OK = /[\s\-('"{]/u;
const POST_OK = /[\s\-.,;:!?')}"\\[]/u;

function pushText(out: Inline[], v: string): void {
  if (!v) return;
  const last = out[out.length - 1];
  if (last && last.t === 'text') last.v += v;
  else out.push({ t: 'text', v });
}

function linkNode(raw: string, rawPath: string, desc: string | null): Inline {
  const [linkType, path] = classifyLink(rawPath);
  const target = linkType === 'id' ? (path.split('::')[0] ?? path) : path;
  return {
    t: 'link',
    linkType,
    path,
    target,
    desc: desc === null ? null : parseInline(desc),
    raw,
  };
}

/**
 * Positions in one string that can close an emphasis (per marker, ascending),
 * and its line breaks: built once per `parseInline` call, so openers without a
 * closer cost a binary search rather than a scan of the rest of the text.
 */
interface EmphasisIndex {
  closers: Map<string, number[]>;
  newlines: number[];
}

function emphasisIndex(s: string): EmphasisIndex {
  const closers = new Map<string, number[]>();
  const newlines: number[] = [];
  for (let j = 0; j < s.length; j++) {
    const ch = s[j] as string;
    if (ch === '\n') newlines.push(j);
    if (!(ch in EMPHASIS) || j === 0 || /\s/u.test(s[j - 1] as string)) continue;
    const after = s[j + 1];
    if (after !== undefined && !POST_OK.test(after)) continue;
    const list = closers.get(ch);
    if (list) list.push(j);
    else closers.set(ch, [j]);
  }
  return { closers, newlines };
}

/** The first index in ascending `xs` whose value is at least `v`. */
function lowerBound(xs: readonly number[], v: number): number {
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((xs[mid] as number) < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Try an emphasis object at `i`; returns it and its end, or null. */
function emphasisAt(
  s: string,
  i: number,
  idx: EmphasisIndex,
): { node: Inline; end: number } | null {
  const marker = s[i] as string;
  const kind = EMPHASIS[marker];
  if (!kind) return null;
  if (i > 0 && !PRE_OK.test(s[i - 1] as string)) return null;
  const first = s[i + 1];
  if (first === undefined || /\s/u.test(first)) return null;
  // The first valid closer after the opener's first character.
  const closers = idx.closers.get(marker) ?? [];
  const j = closers[lowerBound(closers, i + 2)];
  if (j === undefined) return null;
  // At most one line break inside an emphasis (org's default).
  const nl = lowerBound(idx.newlines, i + 1);
  const second = idx.newlines[nl + 1];
  if (second !== undefined && second < j) return null;
  const inner = s.slice(i + 1, j);
  if (kind === 'verbatim' || kind === 'code') {
    return { node: { t: kind, marker, v: inner }, end: j + 1 };
  }
  return { node: { t: kind, marker, c: parseInline(inner) }, end: j + 1 };
}

/** Parse inline objects. Unrecognised syntax stays as text, so `inlineSource` round-trips. */
export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let i = 0;
  let text = '';
  let idx: EmphasisIndex | null = null;
  const flush = () => {
    pushText(out, text);
    text = '';
  };
  while (i < s.length) {
    const ch = s[i] as string;
    if (ch === '[') {
      BRACKET_Y.lastIndex = i;
      const m = BRACKET_Y.exec(s);
      if (m) {
        flush();
        const rawPath = unescapeBracketPath(m[1] as string);
        out.push(linkNode(m[0], rawPath, m[2] ?? null));
        i += m[0].length;
        continue;
      }
    }
    if (ch === '<' || ch === '[') {
      TIMESTAMP_Y.lastIndex = i;
      const m = TIMESTAMP_Y.exec(s);
      if (m) {
        flush();
        out.push({ t: 'timestamp', active: ch === '<', v: m[0] });
        i += m[0].length;
        continue;
      }
    }
    if (ch === '<') {
      ANGLE_Y.lastIndex = i;
      const m = ANGLE_Y.exec(s);
      if (m) {
        flush();
        out.push(linkNode(m[0], `${m[1] as string}:${m[2] as string}`, null));
        i += m[0].length;
        continue;
      }
    }
    if (/[\p{L}]/u.test(ch)) {
      PLAIN_Y.lastIndex = i;
      const m = PLAIN_Y.exec(s);
      if (m) {
        flush();
        out.push(linkNode(m[0], `${m[1] as string}:${m[2] as string}`, null));
        i += m[0].length;
        continue;
      }
    }
    if (ch in EMPHASIS) {
      idx ??= emphasisIndex(s);
      const e = emphasisAt(s, i, idx);
      if (e) {
        flush();
        out.push(e.node);
        i = e.end;
        continue;
      }
    }
    text += ch;
    i += 1;
  }
  flush();
  return out;
}

/** The source text of inline objects: `inlineSource(parseInline(s)) === s`. */
export function inlineSource(nodes: readonly Inline[]): string {
  return nodes
    .map((n) => {
      switch (n.t) {
        case 'text':
          return n.v;
        case 'verbatim':
        case 'code':
          return n.marker + n.v + n.marker;
        case 'link':
          return n.raw;
        case 'timestamp':
          return n.v;
        default:
          return n.marker + inlineSource(n.c) + n.marker;
      }
    })
    .join('');
}

/** Plain display text of inline objects (link descriptions, no markers). */
export function inlineText(nodes: readonly Inline[]): string {
  return nodes
    .map((n) => {
      switch (n.t) {
        case 'text':
        case 'verbatim':
        case 'code':
        case 'timestamp':
          return n.v;
        case 'link':
          return n.desc ? inlineText(n.desc) : n.raw.replace(/^\[\[|\]\]$/gu, '');
        default:
          return inlineText(n.c);
      }
    })
    .join('');
}

// ---------------------------------------------------------------------------
// Headings

export interface HeadingParts {
  keyword: string | null;
  priority: string | null;
  title: string;
  tags: string[];
}

/** Split a heading's text (after the stars) into keyword, priority, title and tags. */
export function splitHeading(raw: string): HeadingParts {
  let text = raw;
  let tags: string[] = [];
  const m = TAGS_RE.exec(text);
  if (m) {
    tags = parseTags(m[1] as string);
    text = text.slice(0, m.index);
  } else if (/^:[\p{L}\p{N}_@#%:]+:$/u.test(text)) {
    // A heading that is only tags.
    tags = parseTags(text);
    text = '';
  }
  let keyword: string | null = null;
  const word = /^(\S+)(?:[ \t]+|$)/u.exec(text);
  if (word && /^[A-Z]+$/u.test(word[1] as string) && TODO_KEYWORDS.has(word[1] as string)) {
    keyword = word[1] as string;
    text = text.slice(word[0].length);
  }
  let priority: string | null = null;
  const p = PRIORITY_RE.exec(text);
  if (p) {
    priority = p[1] as string;
    text = text.slice(p[0].length);
  }
  return { keyword, priority, title: text.trim(), tags };
}

/** Keywords that mean "done" (styled as done rather than todo). */
export const DONE_KEYWORDS: ReadonlySet<string> = new Set(['DONE', 'KILL', 'OKAY', 'YES', 'NO']);

// ---------------------------------------------------------------------------
// Blocks

/** A property drawer at `i`: its properties and the line after `:END:`, else null. */
function propertyDrawer(
  lines: readonly string[],
  i: number,
): { props: Map<string, string>; end: number } | null {
  if (!PROPS_RE.test(lines[i] ?? '')) return null;
  const props = new Map<string, string>();
  for (let j = i + 1; j < lines.length; j++) {
    const line = lines[j] as string;
    if (DRAWER_END_RE.test(line)) return { props, end: j + 1 };
    const m = PROP_RE.exec(line);
    if (!m) return null;
    const key = (m[1] as string).toUpperCase();
    const val = m[2] ?? '';
    if (key.endsWith('+')) {
      const base = key.slice(0, -1);
      props.set(base, `${props.get(base) ?? ''} ${val}`.trim());
    } else props.set(key, val);
  }
  return null;
}

/** Any `#+end_NAME` line; the capture is exactly the text a closer for NAME matches. */
const END_ANY_RE = /^[ \t]*#\+end_(\S+)[ \t]*$/iu;

/** Simple case folds that upper- then lower-casing one code point misses. */
const FOLD_EXTRA = new Map([
  ['\u1FD3', '\u0390'],
  ['\u1FE3', '\u03B0'],
  ['\uFB05', '\uFB06'],
]);

const oneCodePoint = (s: string) =>
  s.length === 1 || (s.length === 2 && (s.codePointAt(0) ?? 0) > 0xffff);

/** Escapes regex syntax characters for a `u`-mode pattern. */
const escapeRe = (s: string) => s.replace(/[\\^$.*+?()[\]{}|]/gu, '\\$&');

const foldMemo = new Map<string, string>();

/** How many code points the fold memo holds. Test-only. */
export const foldMemoSize = () => foldMemo.size;

/**
 * One code point's key: its upper case's lower case where each is one code
 * point, kept only if an `iu` match pairs it with the code point, else the
 * code point itself. A key is therefore always `iu`-equal to its source, so
 * code points sharing a key are `iu`-equal to each other. Exported for tests.
 */
export function foldChar(c: string): string {
  let key = foldMemo.get(c);
  if (key !== undefined) return key;
  let k = FOLD_EXTRA.get(c);
  if (!k) {
    const upper = c.toUpperCase();
    const base = oneCodePoint(upper) ? upper : c;
    const lower = base.toLowerCase();
    k = oneCodePoint(lower) ? lower : base;
  }
  // A code point always matches itself, so an identity key needs no check and
  // no memo entry: the memo only grows for code points that case-map.
  if (k === c) return c;
  key = new RegExp(`^${escapeRe(c)}$`, 'iu').test(k) ? k : c;
  foldMemo.set(c, key);
  return key;
}

/**
 * A grouping key for block names: names a case-insensitive (`iu`) match can
 * pair always share it (simple case folding keeps the code point count, and
 * each code point's key is shared by everything it matches), and names that
 * share it are `iu`-equal code point by code point. Group members are still
 * checked exactly. Exported for tests.
 */
export const foldKey = (name: string) => Array.from(name, foldChar).join('');

/**
 * Where headings and closers are in one run of lines, built once per run so
 * an opener without a closer costs a lookup instead of a scan of the rest of
 * the note.
 */
interface LineIndex {
  lines: readonly string[];
  /** `nextHeading[j]`: the first heading line at or after `j` (`lines.length` if none). */
  nextHeading: Int32Array;
  drawerEnds: number[];
  dblockEnds: number[];
  /** `#+end_` lines by `foldKey` of their name. */
  endGroups: Map<string, number[]>;
  /** Closer lines per `foldKey` of a block name, filled on first use. */
  blockEnds: Map<string, number[]>;
}

/**
 * `dedented`: the lines were indented in the source, so none is a heading
 * there (a `*` at column 0 is a bullet) and none bounds a closer search.
 */
function lineIndex(lines: readonly string[], dedented: boolean): LineIndex {
  const nextHeading = new Int32Array(lines.length + 1);
  nextHeading[lines.length] = lines.length;
  for (let j = lines.length - 1; j >= 0; j--) {
    nextHeading[j] =
      !dedented && HEADING_RE.test(lines[j] as string) ? j : (nextHeading[j + 1] as number);
  }
  const drawerEnds: number[] = [];
  const dblockEnds: number[] = [];
  const endGroups = new Map<string, number[]>();
  for (let j = 0; j < lines.length; j++) {
    const line = lines[j] as string;
    if (DRAWER_END_RE.test(line)) drawerEnds.push(j);
    if (DBLOCK_END_RE.test(line)) dblockEnds.push(j);
    const e = END_ANY_RE.exec(line);
    if (e) {
      const key = foldKey(e[1] as string);
      const group = endGroups.get(key);
      if (group) group.push(j);
      else endGroups.set(key, [j]);
    }
  }
  return { lines, nextHeading, drawerEnds, dblockEnds, endGroups, blockEnds: new Map() };
}

/** The first of `ends` after line `i` and before the next heading, or -1. */
function nextEnd(idx: LineIndex, ends: readonly number[], i: number): number {
  const j = ends[lowerBound(ends, i + 1)];
  return j !== undefined && j < (idx.nextHeading[i + 1] as number) ? j : -1;
}

/** The line index of a block's closer (`#+end_NAME`), or -1. Stops at a heading. */
function findBlockEnd(idx: LineIndex, i: number, name: string): number {
  const key = foldKey(name);
  let ends = idx.blockEnds.get(key);
  if (!ends) {
    const re = new RegExp(`^[ \\t]*#\\+end_${escapeRe(name)}[ \\t]*$`, 'iu');
    ends = (idx.endGroups.get(key) ?? []).filter((j) => re.test(idx.lines[j] as string));
    idx.blockEnds.set(key, ends);
  }
  return nextEnd(idx, ends, i);
}

/** Remove up to `n` columns of leading indentation from every line. */
function dedent(lines: readonly string[], n: number): string[] {
  return lines.map((l) => l.replace(new RegExp(`^[ \\t]{0,${n}}`, 'u'), ''));
}

function minIndent(lines: readonly string[]): number {
  let min = -1;
  for (const l of lines) {
    if (isBlank(l)) continue;
    const n = indentOf(l);
    if (min < 0 || n < min) min = n;
  }
  return min < 0 ? 0 : min;
}

/** Append without spreading into arguments (no call-stack limit on huge notes). */
function pushAll<T>(out: T[], items: readonly T[]): void {
  for (const x of items) out.push(x);
}

/** True when line `i` starts something other than a paragraph line. */
function startsBlock(idx: LineIndex, i: number, top: boolean, dedented: boolean): boolean {
  const line = idx.lines[i] as string;
  if (isBlank(line)) return true;
  if (top && HEADING_RE.test(line)) return true;
  if (itemRe(dedented).test(line)) return true;
  if (
    TABLE_RE.test(line) ||
    TABLE_EL_RE.test(line) ||
    RULE_RE.test(line) ||
    COMMENT_RE.test(line) ||
    FIXED_RE.test(line)
  ) {
    return true;
  }
  const b = BLOCK_BEGIN_RE.exec(line);
  if (b && findBlockEnd(idx, i, b[1] as string) >= 0) return true;
  if (DBLOCK_BEGIN_RE.test(line) && nextEnd(idx, idx.dblockEnds, i) >= 0) return true;
  if (DRAWER_RE.test(line) && nextEnd(idx, idx.drawerEnds, i) >= 0) return true;
  if (KEYWORD_RE.test(line)) return true;
  return false;
}

interface ParseState {
  hidden: HiddenRange[];
  /** Every anchor emitted so far. */
  anchors: Set<string>;
  /** Per base anchor, the last suffix tried (so repeats stay linear). */
  anchorSuffix: Map<string, number>;
  /** Header keywords are only lifted out of the top level before the first heading. */
  headerOpen: boolean;
  header: {
    title: string[];
    created: string | null;
    fileTags: string[];
    parent: Inline[] | null;
  };
}

function anchorFor(state: ParseState, text: string): string {
  const base =
    `h-${text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/gu, '')}`.replace(/-$/u, '') || 'h';
  let n = state.anchorSuffix.get(base) ?? 1;
  let anchor = n === 1 ? base : `${base}-${n}`;
  while (state.anchors.has(anchor)) {
    n += 1;
    anchor = `${base}-${n}`;
  }
  state.anchorSuffix.set(base, n);
  state.anchors.add(anchor);
  return anchor;
}

/** Parse list items starting at `i` (all at the indentation of the first bullet). */
function parseList(
  lines: readonly string[],
  i: number,
  offset: number,
  state: ParseState,
  dedented: boolean,
): { block: Block; end: number } {
  const ITEM = itemRe(dedented);
  const first = ITEM.exec(lines[i] as string) as RegExpExecArray;
  const indent = (first[1] as string).length;
  const ordered = /^\d/u.test(first[2] as string);
  const items: ListItem[] = [];
  let j = i;
  while (j < lines.length) {
    const m = ITEM.exec(lines[j] as string);
    if (!m || (m[1] as string).length !== indent) break;
    // The item runs until a non-blank line at or left of the bullet, or two blank lines.
    let k = j + 1;
    let blanks = 0;
    let last = j;
    while (k < lines.length) {
      const line = lines[k] as string;
      if (isBlank(line)) {
        blanks += 1;
        if (blanks >= 2) break;
        k += 1;
        continue;
      }
      if (indentOf(line) <= indent || HEADING_RE.test(line)) break;
      blanks = 0;
      last = k;
      k += 1;
    }
    const bulletWidth = (m[0] as string).length;
    let rest = (lines[j] as string).slice(bulletWidth);
    let checkbox: string | null = null;
    const cb = CHECKBOX_RE.exec(rest);
    if (cb) {
      checkbox = cb[1] as string;
      rest = rest.slice(cb[0].length);
    }
    let term: Inline[] | null = null;
    if (!ordered) {
      const t = TERM_RE.exec(rest);
      if (t) {
        term = parseInline(t[1] as string);
        rest = rest.slice(t[0].length);
      }
    }
    const body = lines.slice(j + 1, last + 1);
    const contentIndent = Math.min(bulletWidth, minIndent(body) || bulletWidth);
    const bodyLines = dedent(body, contentIndent);
    // The first paragraph: the bullet line plus following paragraph lines.
    let p = 0;
    const para = [rest];
    const bodyIdx = lineIndex(bodyLines, true);
    while (p < bodyLines.length && !startsBlock(bodyIdx, p, false, true)) {
      para.push(bodyLines[p] as string);
      p += 1;
    }
    const childLines = bodyLines.slice(p);
    const children = parseBlocks(childLines, offset + j + 1 + p, state, false, true);
    items.push({
      bullet: m[2] as string,
      checkbox,
      term,
      c: parseInline(para.join('\n').replace(/\n+$/u, '')),
      children,
    });
    j = last + 1;
    // Blank lines between items of the same list.
    let b = j;
    while (b < lines.length && isBlank(lines[b] as string)) b += 1;
    if (b - j >= 2) break;
    const next = ITEM.exec(lines[b] ?? '');
    if (b < lines.length && next && (next[1] as string).length === indent) j = b;
    else break;
  }
  return { block: { t: 'list', ordered, items, from: offset + i, to: offset + j }, end: j };
}

function parseTableRow(line: string): Inline[][] | 'rule' {
  const body = line.trim();
  if (/^\|-/u.test(body)) return 'rule';
  const cells = body.replace(/^\|/u, '').replace(/\|$/u, '').split('|');
  return cells.map((c) => parseInline(c.trim()));
}

/**
 * Parse a run of lines into blocks. `offset` maps local line indexes to file
 * lines; `top` is true for the document level (headings are recognised only there);
 * `dedented` is true when the lines were indented in the source, so a `*` at
 * column 0 here is a list bullet, not a heading or text.
 */
function parseBlocks(
  lines: readonly string[],
  offset: number,
  state: ParseState,
  top: boolean,
  dedented = false,
): Block[] {
  const out: Block[] = [];
  const idx = lineIndex(lines, dedented);
  let i = 0;
  const at = (n: number) => offset + n;
  while (i < lines.length) {
    const line = lines[i] as string;
    if (isBlank(line)) {
      i += 1;
      continue;
    }

    // Headings (document level only), with planning and property drawer.
    const h = top ? HEADING_RE.exec(line) : null;
    if (h) {
      state.headerOpen = false;
      const parts = splitHeading(h[2] as string);
      const block: Block = {
        t: 'heading',
        level: (h[1] as string).length,
        keyword: parts.keyword,
        priority: parts.priority,
        title: parseInline(parts.title),
        text: '',
        tags: parts.tags,
        id: null,
        anchor: '',
        from: at(i),
        to: at(i + 1),
      };
      block.text = inlineText(block.title);
      block.anchor = anchorFor(state, block.text);
      out.push(block);
      i += 1;
      if (i < lines.length && PLANNING_RE.test(lines[i] as string)) {
        out.push(planning(lines[i] as string, at(i)));
        i += 1;
      }
      const d = propertyDrawer(lines, i);
      if (d) {
        block.id = d.props.get('ID')?.trim() || null;
        state.hidden.push({ reason: 'properties', from: at(i), to: at(d.end) });
        i = d.end;
      }
      continue;
    }

    // Property drawers anywhere else are metadata too: hidden.
    const pd = propertyDrawer(lines, i);
    if (pd) {
      state.hidden.push({ reason: 'properties', from: at(i), to: at(pd.end) });
      i = pd.end;
      continue;
    }

    if (PLANNING_RE.test(line)) {
      out.push(planning(line, at(i)));
      i += 1;
      continue;
    }

    // Greater and lesser blocks with a closer.
    const b = BLOCK_BEGIN_RE.exec(line);
    if (b) {
      const end = findBlockEnd(idx, i, b[1] as string);
      if (end >= 0) {
        const name = (b[1] as string).toLowerCase();
        const inner = lines.slice(i + 1, end);
        const range = { from: at(i), to: at(end + 1) };
        const raw = dedent(inner, minIndent(inner)).join('\n');
        if (name === 'src')
          out.push({ t: 'src', lang: (b[2] ?? '').split(/\s/u)[0] ?? '', v: raw, ...range });
        else if (name === 'example') out.push({ t: 'example', v: raw, ...range });
        else if (name === 'export') out.push({ t: 'export', v: raw, ...range });
        else if (name === 'comment') out.push({ t: 'comment-block', v: raw, ...range });
        else if (name === 'verse') {
          out.push({ t: 'verse', lines: inner.map((l) => parseInline(l)), ...range });
        } else {
          const n = minIndent(inner);
          const c = parseBlocks(dedent(inner, n), at(i + 1), state, false, dedented || n > 0);
          if (name === 'quote' || name === 'center') out.push({ t: name, c, ...range });
          else out.push({ t: 'special', name, c, ...range });
        }
        i = end + 1;
        continue;
      }
    }

    // Dynamic blocks: shown literally.
    if (DBLOCK_BEGIN_RE.test(line)) {
      const end = nextEnd(idx, idx.dblockEnds, i);
      if (end >= 0) {
        out.push({
          t: 'literal',
          v: lines.slice(i, end + 1).join('\n'),
          from: at(i),
          to: at(end + 1),
        });
        i = end + 1;
        continue;
      }
    }

    // Other drawers (LOGBOOK, ...): shown collapsed with their raw text.
    const dr = DRAWER_RE.exec(line);
    if (dr && !DRAWER_END_RE.test(line)) {
      const end = nextEnd(idx, idx.drawerEnds, i);
      if (end >= 0) {
        out.push({
          t: 'drawer',
          name: dr[1] as string,
          v: dedent(lines.slice(i + 1, end), minIndent(lines.slice(i + 1, end))).join('\n'),
          from: at(i),
          to: at(end + 1),
        });
        i = end + 1;
        continue;
      }
    }

    const k = KEYWORD_RE.exec(line);
    if (k) {
      const key = (k[1] as string).toUpperCase();
      const value = k[2] as string;
      if (top && state.headerOpen && HEADER_KEYWORDS.has(key)) {
        if (key === 'TITLE') state.header.title.push(value);
        else if (key === 'CREATED') state.header.created ??= value;
        else if (key === 'FILETAGS') pushAll(state.header.fileTags, parseTags(value));
        else if (key === 'PARENT') state.header.parent ??= parseInline(value);
        state.hidden.push({ reason: 'header', from: at(i), to: at(i + 1) });
      } else if (KEYWORDS_SHOWN_IN_BODY.has(key)) {
        out.push({
          t: 'keyword',
          key: k[1] as string,
          value: parseInline(value),
          from: at(i),
          to: at(i + 1),
        });
      } else {
        // Every other `#+key: value` line is file metadata, never body text
        // (`#+source:`, `#+startup:`, `#+roam_*`, ...): kept out of the read
        // view, still in the file and the editor.
        state.hidden.push({ reason: 'keyword', from: at(i), to: at(i + 1) });
      }
      i += 1;
      continue;
    }

    if (COMMENT_RE.test(line) || FIXED_RE.test(line)) {
      const re = COMMENT_RE.test(line) ? COMMENT_RE : FIXED_RE;
      let j = i;
      while (j < lines.length && re.test(lines[j] as string)) j += 1;
      const v = lines
        .slice(i, j)
        .map((l) => l.replace(re === COMMENT_RE ? /^[ \t]*# ?/u : /^[ \t]*: ?/u, ''))
        .join('\n');
      out.push({ t: re === COMMENT_RE ? 'comment' : 'fixed', v, from: at(i), to: at(j) });
      i = j;
      continue;
    }

    if (TABLE_EL_RE.test(line)) {
      // table.el tables are not rendered: shown exactly as written.
      let j = i;
      while (
        j < lines.length &&
        (TABLE_RE.test(lines[j] as string) || TABLE_EL_RE.test(lines[j] as string))
      )
        j += 1;
      out.push({ t: 'literal', v: lines.slice(i, j).join('\n'), from: at(i), to: at(j) });
      i = j;
      continue;
    }

    if (TABLE_RE.test(line)) {
      let j = i;
      while (j < lines.length && TABLE_RE.test(lines[j] as string)) j += 1;
      out.push({ t: 'table', rows: lines.slice(i, j).map(parseTableRow), from: at(i), to: at(j) });
      i = j;
      continue;
    }

    if (RULE_RE.test(line)) {
      out.push({ t: 'rule', from: at(i), to: at(i + 1) });
      i += 1;
      continue;
    }

    if (itemRe(dedented).test(line)) {
      const { block, end } = parseList(lines, i, offset, state, dedented);
      out.push(block);
      i = end;
      continue;
    }

    // Paragraph: until a blank line or another block starts.
    let j = i + 1;
    while (j < lines.length && !startsBlock(idx, j, top, dedented)) j += 1;
    out.push({
      t: 'paragraph',
      c: parseInline(lines.slice(i, j).join('\n')),
      from: at(i),
      to: at(j),
    });
    i = j;
  }
  return out;
}

function planning(line: string, n: number): Block {
  const items: PlanningItem[] = [];
  const re = new RegExp(PLANNING_ITEM_RE.source, 'gu');
  const marks: { keyword: string; start: number; end: number }[] = [];
  for (let m = re.exec(line); m; m = re.exec(line)) {
    marks.push({ keyword: m[1] as string, start: m.index, end: m.index + m[0].length });
  }
  for (const [idx, mk] of marks.entries()) {
    const stop = marks[idx + 1]?.start ?? line.length;
    items.push({ keyword: mk.keyword, ts: parseInline(line.slice(mk.end, stop).trim()) });
  }
  return { t: 'planning', items, from: n, to: n + 1 };
}

/** Parse a note's text into its view tree. Pure; the text is never modified. */
export function parseOrgDocument(text: string): OrgDoc {
  const lines = text.replace(/\r\n?/gu, '\n').split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  const state: ParseState = {
    hidden: [],
    anchors: new Set(),
    anchorSuffix: new Map(),
    headerOpen: true,
    header: { title: [], created: null, fileTags: [], parent: null },
  };
  // The file-level property drawer: only comments or blank lines before it.
  let fileProps = new Map<string, string>();
  let start = 0;
  while (
    start < lines.length &&
    (isBlank(lines[start] as string) || COMMENT_RE.test(lines[start] as string))
  ) {
    start += 1;
  }
  const d = propertyDrawer(lines, start);
  const blocks: Block[] = [];
  if (d) {
    fileProps = d.props;
    // Leading comments stay visible.
    pushAll(blocks, parseBlocks(lines.slice(0, start), 0, state, true));
    state.hidden.push({ reason: 'properties', from: start, to: d.end });
    pushAll(blocks, parseBlocks(lines.slice(d.end), d.end, state, true));
  } else {
    pushAll(blocks, parseBlocks(lines, 0, state, true));
  }
  const { title, created, fileTags, parent } = state.header;
  return {
    lines,
    fileProps,
    title: title.join(' '),
    created,
    fileTags,
    parent,
    blocks,
    hidden: state.hidden.sort((a, b) => a.from - b.from),
  };
}

/** Headings of a document in order, for the outline. */
export function outlineOf(doc: OrgDoc): Extract<Block, { t: 'heading' }>[] {
  return doc.blocks.filter((b): b is Extract<Block, { t: 'heading' }> => b.t === 'heading');
}

// ---------------------------------------------------------------------------
// Dates

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A `#+created` value (`[2026-12-13 Sun]`, `[2026-12-13 Sun 10:00]`, or a bare
 * date) as `Dec 13, 2026`; the raw value when it is not a date.
 */
export function formatCreated(raw: string): string {
  const m = /(\d{4})-(\d{2})-(\d{2})/u.exec(raw);
  if (!m) return raw.trim();
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return raw.trim();
  return `${month} ${Number(m[3])}, ${m[1]}`;
}

// ---------------------------------------------------------------------------
// MOC entries

export interface MocEntry {
  /** The linked node ID. */
  id: string;
  /** The link's description as written (fallback title). */
  label: string;
  /** Text after the link on the same item, if any. */
  note: string;
}

/** A list in a MOC's Notes section and which of its items are entries. */
export interface MocList {
  list: Extract<Block, { t: 'list' }>;
  /**
   * Indexes into `list.items` of the items taken as entries, in order. An
   * entry item's `children` (nested content) are not part of the entry.
   */
  entryItems: number[];
}

/**
 * An entry item: starts with an `id:` link; no checkbox or term. Nested
 * content does not stop it being an entry: the caller keeps that in the body.
 */
function isMocEntryItem(it: ListItem): boolean {
  return (
    it.c[0]?.t === 'link' && it.c[0].linkType === 'id' && it.checkbox === null && it.term === null
  );
}

/**
 * The entries of a MOC's `* Notes` heading (read-view spec, "MOC read view"):
 * every list item directly under the first level-1 `Notes` heading, before
 * any sub-heading and across all its lists, whose text starts with an `id:`
 * link. A note listed more than once is one entry, at its first place (review
 * decision 3, 2026-12-15); a later duplicate item is still an entry item, so it
 * leaves the body too. `lists` says, per list with at least one entry, which
 * items are entries, so the caller can keep every other item in the body.
 */
export function mocEntries(
  doc: OrgDoc,
  heading = 'Notes',
): { heading: Block | null; entries: MocEntry[]; lists: MocList[] } {
  const idx = doc.blocks.findIndex(
    (b) => b.t === 'heading' && b.level === 1 && b.text === heading && b.keyword === null,
  );
  if (idx < 0) return { heading: null, entries: [], lists: [] };
  const entries: MocEntry[] = [];
  const lists: MocList[] = [];
  const seen = new Set<string>();
  for (let i = idx + 1; i < doc.blocks.length; i++) {
    const b = doc.blocks[i] as Block;
    if (b.t === 'heading') break;
    if (b.t !== 'list') continue;
    const entryItems: number[] = [];
    b.items.forEach((it, n) => {
      if (!isMocEntryItem(it)) return;
      entryItems.push(n);
      const link = it.c[0] as Extract<Inline, { t: 'link' }>;
      if (seen.has(link.target)) return;
      seen.add(link.target);
      entries.push({
        id: link.target,
        label: link.desc ? inlineText(link.desc) : link.target,
        note: inlineText(it.c.slice(1)).trim(),
      });
    });
    if (entryItems.length > 0) lists.push({ list: b, entryItems });
  }
  return { heading: doc.blocks[idx] as Block, entries, lists };
}

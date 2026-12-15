/**
 * Task 6.1: the editor's small org language mode (design D8). A pure line
 * tokenizer (`tokenizeOrgLine`) labels ranges of a line and never changes text;
 * a CodeMirror `StreamLanguage` replays those ranges, and `orgHighlightStyle`
 * colours them with the existing org tokens only (no new colour token).
 */
import { DONE_KEYWORDS, TODO_KEYWORDS } from '@org-roam-pocket/org';
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import type { TagStyle } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { Tag } from '@lezer/highlight';

/** What a range of an org line is. `null` ranges are plain text. */
export type OrgTokenType =
  | 'heading' // stars and title of a heading (see `level`)
  | 'todo' // a not-done TODO keyword on a heading
  | 'done' // a done keyword (DONE, KILL, ...)
  | 'priority' // a priority cookie `[#A]`
  | 'tag' // heading tags `:a:b:`
  | 'link' // `[[target]]`, `[[target][desc]]`, plain `https:` / `mailto:` URLs
  | 'drawer' // `:PROPERTIES:`, `:END:`, `:LOGBOOK:` lines
  | 'property' // the `:KEY:` of a property line
  | 'planning' // `SCHEDULED:` / `DEADLINE:` / `CLOSED:`
  | 'timestamp' // `<2026-12-16 Wed>` and `[2026-12-01 Tue 16:05]`
  | 'keyword' // the `#+key:` of a keyword line
  | 'block' // `#+begin_...` / `#+end_...` delimiter lines
  | 'comment' // `# ...` comment lines
  | 'code'; // the body of a src / example / export / comment block

export interface OrgToken {
  from: number;
  to: number;
  type: OrgTokenType | null;
  /** Heading level (number of stars), on `heading` tokens only. */
  level?: number;
}

/** Tokenizer state carried from one line to the next. */
export interface OrgLineState {
  /** Lower-cased name of the open raw block (src, example, export, comment), if any. */
  rawBlock: string | null;
}

export const initialOrgLineState = (): OrgLineState => ({ rawBlock: null });

const RAW_BLOCKS: ReadonlySet<string> = new Set(['src', 'example', 'export', 'comment']);
/** `org-element-headline-re`: stars then a literal space (a bare `*` is not a heading). */
const HEADING_RE = /^(\*+) /u;
const PRIORITY_RE = /^\[#.\]/u;
const TAGS_RE = /[ \t]+(:[\p{L}\p{N}_@#%:]+:)[ \t]*$/u;
const BLOCK_BEGIN_RE = /^[ \t]*#\+begin_(\S+)/iu;
const BLOCK_END_RE = /^[ \t]*#\+end_(\S+)/iu;
const KEYWORD_RE = /^([ \t]*#\+[^:\s]+:)/u;
const COMMENT_RE = /^[ \t]*#( |$)/u;
const DRAWER_RE = /^[ \t]*:[-_\p{L}\p{N}]+:[ \t]*$/u;
const PROPERTY_RE = /^([ \t]*:[^:\s]+:)(?=[ \t]|$)/u;
const PLANNING_LINE_RE = /^[ \t]*(?:SCHEDULED|DEADLINE|CLOSED):/u;
/** Inline objects: bracket links, timestamps, plain URLs, planning keywords. */
const INLINE_RE =
  /\[\[[^\]\n]+\](?:\[[^\]\n]*\])?\]|[<[]\d{4}-\d{2}-\d{2}[^>\]\n]*[>\]]|(?:https?|mailto):[^\s<>[\]"]+|\b(?:SCHEDULED|DEADLINE|CLOSED):/gu;

/** Adds tokens for `text[from, to)` with inline objects; gaps are plain text. */
function pushInline(
  out: OrgToken[],
  line: string,
  from: number,
  to: number,
  planning: boolean,
): void {
  const re = new RegExp(INLINE_RE.source, 'gu');
  re.lastIndex = from;
  let pos = from;
  const part = line.slice(0, to);
  for (let m = re.exec(part); m; m = re.exec(part)) {
    const text = m[0];
    let type: OrgTokenType;
    if (text.startsWith('[[') || /^(?:https?|mailto):/u.test(text)) type = 'link';
    else if (text.endsWith(':')) {
      if (!planning) continue;
      type = 'planning';
    } else type = 'timestamp';
    if (m.index > pos) out.push({ from: pos, to: m.index, type: null });
    out.push({ from: m.index, to: m.index + text.length, type });
    pos = m.index + text.length;
  }
  if (to > pos) out.push({ from: pos, to, type: null });
}

function tokenizeHeading(line: string, end: number, stars: number, out: OrgToken[]): void {
  const level = stars;
  let pos = stars;
  // Trailing tags first, so the title ends before them.
  const tm = TAGS_RE.exec(line.slice(0, end));
  const titleEnd = tm ? tm.index + tm[0].indexOf(tm[1] as string) : end;
  // Stars plus following spaces.
  while (pos < titleEnd && line[pos] === ' ') pos++;
  out.push({ from: 0, to: pos, type: 'heading', level });
  const word = /^([A-Z]+)(?= |$)/u.exec(line.slice(pos, titleEnd));
  if (word && TODO_KEYWORDS.has(word[1] as string)) {
    const w = word[1] as string;
    out.push({ from: pos, to: pos + w.length, type: DONE_KEYWORDS.has(w) ? 'done' : 'todo' });
    pos += w.length;
    const sp = pos;
    while (pos < titleEnd && line[pos] === ' ') pos++;
    if (pos > sp) out.push({ from: sp, to: pos, type: 'heading', level });
  }
  const pm = PRIORITY_RE.exec(line.slice(pos, titleEnd));
  if (pm) {
    out.push({ from: pos, to: pos + pm[0].length, type: 'priority' });
    pos += pm[0].length;
  }
  // Title: inline links and timestamps keep their own colour; the rest is heading text.
  const inline: OrgToken[] = [];
  pushInline(inline, line, pos, titleEnd, false);
  for (const t of inline) out.push(t.type === null ? { ...t, type: 'heading', level } : t);
  if (tm) {
    out.push({ from: titleEnd, to: titleEnd + (tm[1] as string).length, type: 'tag' });
    if (end > titleEnd + (tm[1] as string).length) {
      out.push({ from: titleEnd + (tm[1] as string).length, to: end, type: null });
    }
  }
}

/**
 * Label the ranges of one line. The ranges cover the line exactly, in order and
 * without gaps (`null` = plain text). A trailing `\r` (CRLF files: the editor
 * splits lines on `\n` only) is kept as a plain-text range of its own.
 */
export function tokenizeOrgLine(
  line: string,
  state: OrgLineState,
): { tokens: OrgToken[]; state: OrgLineState } {
  const end = line.endsWith('\r') ? line.length - 1 : line.length;
  const body = line.slice(0, end);
  const out: OrgToken[] = [];
  let next: OrgLineState = state;

  const heading = HEADING_RE.exec(body);
  if (heading) {
    // A heading always ends a block (org-element), so the raw block closes.
    next = { rawBlock: null };
    tokenizeHeading(line, end, (heading[1] as string).length, out);
  } else if (state.rawBlock !== null) {
    const em = BLOCK_END_RE.exec(body);
    if (em && (em[1] as string).toLowerCase() === state.rawBlock) {
      out.push({ from: 0, to: end, type: 'block' });
      next = { rawBlock: null };
    } else if (end > 0) out.push({ from: 0, to: end, type: 'code' });
  } else if (BLOCK_BEGIN_RE.test(body)) {
    const name = (BLOCK_BEGIN_RE.exec(body)?.[1] as string).toLowerCase();
    out.push({ from: 0, to: end, type: 'block' });
    if (RAW_BLOCKS.has(name)) next = { rawBlock: name };
  } else if (BLOCK_END_RE.test(body)) {
    out.push({ from: 0, to: end, type: 'block' });
  } else if (KEYWORD_RE.test(body)) {
    const k = (KEYWORD_RE.exec(body)?.[1] as string).length;
    out.push({ from: 0, to: k, type: 'keyword' });
    pushInline(out, line, k, end, false);
  } else if (COMMENT_RE.test(body)) {
    out.push({ from: 0, to: end, type: 'comment' });
  } else if (DRAWER_RE.test(body)) {
    out.push({ from: 0, to: end, type: 'drawer' });
  } else if (PROPERTY_RE.test(body)) {
    const k = (PROPERTY_RE.exec(body)?.[1] as string).length;
    out.push({ from: 0, to: k, type: 'property' });
    pushInline(out, line, k, end, false);
  } else {
    pushInline(out, line, 0, end, PLANNING_LINE_RE.test(body));
  }
  if (end < line.length) out.push({ from: end, to: line.length, type: null });
  return { tokens: out.filter((t) => t.to > t.from), state: next };
}

// ---- CodeMirror wiring ------------------------------------------------------

/** Highlight tags of the org mode (one per token type; headings by level). */
export const orgTags = {
  heading1: Tag.define(),
  heading2: Tag.define(),
  heading3: Tag.define(),
  todo: Tag.define(),
  done: Tag.define(),
  priority: Tag.define(),
  tag: Tag.define(),
  link: Tag.define(),
  drawer: Tag.define(),
  property: Tag.define(),
  planning: Tag.define(),
  timestamp: Tag.define(),
  keyword: Tag.define(),
  block: Tag.define(),
  comment: Tag.define(),
  code: Tag.define(),
};
type OrgTagName = keyof typeof orgTags;

function tokenName(t: OrgToken): OrgTagName | null {
  if (t.type === null) return null;
  if (t.type === 'heading') {
    const level = t.level ?? 1;
    return level === 1 ? 'heading1' : level === 2 ? 'heading2' : 'heading3';
  }
  return t.type;
}

interface StreamState {
  line: OrgLineState;
  pending: OrgToken[];
}

/** The org `StreamLanguage`, replaying `tokenizeOrgLine` ranges. */
export const orgStreamLanguage = StreamLanguage.define<StreamState>({
  name: 'org',
  startState: () => ({ line: initialOrgLineState(), pending: [] }),
  copyState: (s) => ({ line: { ...s.line }, pending: s.pending }),
  token(stream, state) {
    if (stream.sol()) {
      const res = tokenizeOrgLine(stream.string, state.line);
      state.line = res.state;
      state.pending = res.tokens;
    }
    const tok = state.pending.find((t) => t.to > stream.pos);
    if (!tok) {
      stream.skipToEnd();
      return null;
    }
    stream.pos = tok.to;
    return tokenName(tok);
  },
  tokenTable: orgTags,
});

/** Highlight rules: colours only from the org tokens, `--ink` and `--muted`; headings get weight. */
export const orgHighlightSpecs: readonly TagStyle[] = [
  { tag: orgTags.heading1, color: 'var(--ink)', fontWeight: '700' },
  { tag: orgTags.heading2, color: 'var(--ink)', fontWeight: '650' },
  { tag: orgTags.heading3, color: 'var(--ink)', fontWeight: '600' },
  { tag: orgTags.todo, color: 'var(--org-todo)', fontWeight: '600' },
  { tag: orgTags.done, color: 'var(--org-done)', fontWeight: '600' },
  { tag: orgTags.priority, color: 'var(--org-meta)' },
  { tag: orgTags.tag, color: 'var(--org-tag)' },
  { tag: orgTags.link, color: 'var(--org-link)', textDecoration: 'underline' },
  { tag: orgTags.drawer, color: 'var(--org-meta)' },
  { tag: orgTags.property, color: 'var(--org-meta)' },
  { tag: orgTags.planning, color: 'var(--org-meta)' },
  { tag: orgTags.timestamp, color: 'var(--org-date)' },
  { tag: orgTags.keyword, color: 'var(--org-meta)' },
  { tag: orgTags.block, color: 'var(--org-meta)' },
  { tag: orgTags.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: orgTags.code, color: 'var(--ink)' },
];

export const orgHighlightStyle = HighlightStyle.define(orgHighlightSpecs);

/** The org language plus its highlighting, as one extension. */
export function orgLanguage(): Extension {
  return [orgStreamLanguage, syntaxHighlighting(orgHighlightStyle)];
}

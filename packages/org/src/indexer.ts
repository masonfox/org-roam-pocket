/**
 * Plain (non-Emacs) org-roam indexer: a 1:1 TypeScript port of the spike's
 * Python indexer. Pure functions; callers supply file text.
 *
 * Re-implements the subset of org-roam 2.3.x (`org-roam-db-update-file`)
 * indexing rules needed to reproduce the `nodes`, `aliases`, `tags` and
 * `links` tables:
 *
 * - files: every `*.org` under the root; hidden directories and files are
 *   skipped (like Doom's `fd`). See {@link isIndexableDirName} / {@link isIndexableFileName}.
 * - file node: property drawer at the top of the file (only blank lines or
 *   comments before it) with a non-empty `:ID:` and no `:ROAM_EXCLUDE:`.
 *   title = all `#+title` values joined by " " ("" if none: org-roam quirk).
 *   tags = `#+filetags`.
 * - heading node: heading (stars then a space) whose property drawer (right after the heading line,
 *   optionally after a planning line) has `:ID:` and no `:ROAM_EXCLUDE:`.
 *   title = heading text minus TODO keyword, priority and tags (`COMMENT` is
 *   kept). tags = file tags + ancestors' tags + own, minus tags excluded from
 *   inheritance (`crypt`). A heading node with an empty title is not a node,
 *   and links under it are dropped.
 * - aliases: `:ROAM_ALIASES:` split with Emacs `split-string-and-unquote`
 *   semantics (only double quotes group words). This is the one deliberate
 *   deviation from the spike's Python indexer, which used `shlex`; see aliases.ts.
 * - links: everything `org-link-any-re` finds, kept only where org-element
 *   would return a link object, or inside a keyword / node property (except
 *   `#+transclude` and `:ROAM_REFS:`). Skipped: src / example / export /
 *   comment blocks, fixed-width lines, comment lines, `=verbatim=` / `~code~`.
 *   A block needs a whole-line `#+end_NAME` (any case) inside its section and
 *   immediate parent block, drawer or dynamic block, else its opener is a
 *   paragraph line (likewise a drawer's `:END:` and a dynamic block's
 *   `#+end:`); quote / center / special blocks, drawers and dynamic blocks
 *   parse nested elements, verse blocks parse objects only.
 *   `file+sys` / `file+emacs` are stored as `file`.
 *   `::search` options are stripped from the path. source = nearest enclosing
 *   node (heading chain, then the file node); links with no enclosing node are
 *   dropped (as org-roam does).
 */
import {
  ANY_LINK_RE_G,
  ANGLE_AT_START,
  BRACKET_AT_START,
  PLAIN_AT_START,
  classifyLink,
  linkDisplayFormat,
  maskVerbatim,
  unescapeBracketPath,
} from './links';
import {
  DOT,
  NS,
  WS,
  W_BODY,
  compareCodePoints,
  compareTuples,
  pySplitOnce,
  pyStrip,
  pyStripChars,
} from './pycompat';
import { splitStringAndUnquote } from './aliases';
import { EMACS_WORD_BODY } from './emacs-syntax';

/**
 * Doom Emacs defaults (modules/lang/org/config.el): they decide what counts as
 * a TODO keyword when stripping heading titles.
 */
export const TODO_KEYWORDS: ReadonlySet<string> = new Set([
  'TODO',
  'PROJ',
  'LOOP',
  'STRT',
  'WAIT',
  'HOLD',
  'IDEA',
  'DONE',
  'KILL',
  '[ ]',
  '[-]',
  '[?]',
  '[X]',
  'OKAY',
  'YES',
  'NO',
]);
/** `org-tags-exclude-from-inheritance` (Doom adds "crypt"). */
export const TAGS_EXCLUDE_FROM_INHERITANCE: ReadonlySet<string> = new Set(['crypt']);
/** Blocks whose contents org-element does not parse for objects. */
const RAW_BLOCKS: ReadonlySet<string> = new Set(['src', 'example', 'export', 'comment']);
/**
 * `file` link variants that org-element-link-parser stores as type `file`
 * (the variant becomes the link's `:application`).
 */
const FILE_LINK_VARIANTS: ReadonlySet<string> = new Set(['file+sys', 'file+emacs']);
/** Blocks whose contents are objects only (no nested elements). */
const OBJECT_BLOCKS: ReadonlySet<string> = new Set(['verse']);

/** `org-element-headline-re`: stars then a literal space (a bare `*` or `*<TAB>` is not one). */
const HEADING_RE = new RegExp(`^(\\*+) [ \\t]*(${DOT}*?)[ \\t]*$`, 'u');
const KEYWORD_RE = new RegExp(`^[ \\t]*#\\+([^:${WS}]+):[ \\t]*(${DOT}*)$`, 'u');
const PROP_RE = new RegExp(`^[ \\t]*:([^:${WS}]+):(?:[ \\t]+(${DOT}*?))?[ \\t]*$`, 'u');
/**
 * Characters with whitespace syntax in an Org buffer (Emacs `\s-`, not Python's
 * set): `org-property-drawer-re` matches property names with `\S-+`.
 */
const EMACS_WS = '\\t\\n\\f\\r \\xa0\\u2000-\\u200b\\u202f\\u205f\\u3000';
const PROPS_START_RE = /^[ \t]*:PROPERTIES:[ \t]*$/iu;
/** A line `org-property-drawer-re` accepts between `:PROPERTIES:` and `:END:`. */
const DRAWER_LINE_RE = new RegExp(`^[ \\t]*:[^${EMACS_WS}]+:(?:[ \\t]${DOT}*)?$`, 'u');
const PLANNING_RE = /^[ \t]*(SCHEDULED|DEADLINE|CLOSED):/u;
const BLOCK_BEGIN_RE = new RegExp(`^[ \\t]*#\\+begin_(${NS}+)`, 'iu');
const BLOCK_END_RE = new RegExp(`^[ \\t]*#\\+end_(${NS}+)[ \\t]*$`, 'iu');
/**
 * `org-element-drawer-re`: a drawer's opening line (`:END:` closes it). Names
 * are `-`, `_` and characters with word syntax in an Org buffer.
 */
const DRAWER_RE = new RegExp(`^[ \\t]*:[-_${EMACS_WORD_BODY}]+:[ \\t]*$`, 'u');
const DRAWER_END_RE = /^[ \t]*:END:[ \t]*$/iu;
/**
 * A dynamic block (`#+BEGIN: name`), closed by `#+END:` or `#+END`. The name
 * starts with a character that is not Org whitespace (`\S-` in an Org buffer).
 */
const DBLOCK_BEGIN_RE = new RegExp(`^[ \\t]*#\\+begin:[ \\t]*[^${EMACS_WS}]`, 'iu');
const DBLOCK_END_RE = /^[ \t]*#\+end:?[ \t]*$/iu;
/** Closer keys for drawers and dynamic blocks (a space never occurs in a block name). */
const DRAWER = ' drawer';
const DBLOCK = ' dblock';
const TAGS_RE = new RegExp(`[ \\t]+(:[${W_BODY}@#%:]+:)$`, 'u');
const PRIORITY_RE = new RegExp(`^\\[#${DOT}\\][ \\t]*`, 'u');
const COMMENT_LINE_RE = /^[ \t]*#( |$)/u;
const FIXED_WIDTH_RE = /^[ \t]*:( |$)/u;
const SEARCH_OPTION_RE = /::([\s\S]*)$/u;

/** A node as org-roam stores it (the shape the conformance suite compares). */
export interface RoamNode {
  id: string;
  title: string;
  aliases: string[];
  /** Path relative to the notes root, `/`-separated. */
  file: string;
  /** 0 for a file node, the heading level otherwise. */
  level: number;
  /** Outline path of ancestor heading titles, or null for none. */
  olp: string[] | null;
  tags: string[];
}

/** A link as org-roam stores it. */
export interface RoamLink {
  source: string;
  dest: string;
  type: string;
}

/** A link plus where it occurs, for backlinks and snippets. */
export interface LinkOccurrence extends RoamLink {
  file: string;
  /** 0-based line index in the file (after newline normalisation). */
  line: number;
  /** The full source line the link was found on. */
  lineText: string;
  /** UTF-16 offsets of the link within `lineText`. */
  start: number;
  end: number;
}

export interface FileIndex {
  file: string;
  /** `#+filetags` of the file, in order (duplicates kept). */
  fileTags: string[];
  /**
   * 0-based line numbers of the `#+filetags` lines `fileTags` was read from, in
   * order (CRLF, CR and LF each end a line; lines below headings included).
   */
  fileTagLines: number[];
  /** ID of the file node, or null if the file has none. */
  fileNodeId: string | null;
  nodes: RoamNode[];
  links: LinkOccurrence[];
}

interface Heading {
  level: number;
  title: string;
  tags: string[];
  props: Map<string, string> | null;
  parent: Heading | null;
}

type LineKind = 'text' | 'raw' | 'keyword' | 'prop';

/** Directory names the indexer descends into (hidden directories are skipped). */
export function isIndexableDirName(name: string): boolean {
  return !name.startsWith('.');
}

/** File names the indexer reads: `*.org`, not hidden. */
export function isIndexableFileName(name: string): boolean {
  return name.endsWith('.org') && !name.startsWith('.');
}

export function parseTags(s: string): string[] {
  return pyStripChars(pyStrip(s), ':')
    .split(':')
    .filter((t) => t !== '');
}

/** Split a heading's text (after the stars) into its node title and tags. */
export function parseHeading(raw: string): { title: string; tags: string[] } {
  let text = raw;
  let tags: string[] = [];
  const m = TAGS_RE.exec(text);
  if (m) {
    tags = parseTags(m[1] as string);
    text = text.slice(0, m.index);
  }
  const parts = pySplitOnce(text);
  if (parts.length > 0 && TODO_KEYWORDS.has(parts[0] as string)) {
    text = parts[1] ?? '';
  } else if (['[ ] ', '[-] ', '[?] ', '[X] '].some((p) => text.startsWith(p))) {
    text = text.slice(4);
  }
  text = text.replace(PRIORITY_RE, '');
  // org-heading-components keeps a leading "COMMENT" in the title.
  return { title: pyStrip(text), tags };
}

/**
 * If `lines[i]` opens a `:PROPERTIES:` drawer, return its properties and the
 * index after `:END:`. Like `org-property-drawer-re`, every line before
 * `:END:` must be a property line: a heading, blank line or prose ends the scan
 * and the drawer is not a property drawer.
 */
function readDrawer(
  lines: readonly string[],
  i: number,
): { props: Map<string, string> | null; end: number } {
  if (i >= lines.length || !PROPS_START_RE.test(lines[i] as string)) {
    return { props: null, end: i };
  }
  const props = new Map<string, string>();
  for (let j = i + 1; j < lines.length; j++) {
    const line = lines[j] as string;
    if (DRAWER_END_RE.test(line)) return { props, end: j + 1 };
    if (!DRAWER_LINE_RE.test(line)) break;
    const m = PROP_RE.exec(line);
    if (m) {
      let key = (m[1] as string).toUpperCase();
      const val = m[2] ?? '';
      if (key.endsWith('+')) {
        key = key.slice(0, -1);
        props.set(key, pyStrip(`${props.get(key) ?? ''} ${val}`));
      } else {
        props.set(key, val);
      }
    }
  }
  return { props: null, end: i }; // an unterminated or damaged drawer is not a drawer
}

function isNode(props: Map<string, string> | null): props is Map<string, string> {
  return (
    props !== null &&
    props.size > 0 &&
    pyStrip(props.get('ID') ?? '') !== '' &&
    !props.has('ROAM_EXCLUDE')
  );
}

function isHeadingLine(line: string): boolean {
  return HEADING_RE.test(line);
}

/** Index of the first line that is not blank or a comment: where a file-level drawer may start. */
function fileDrawerStart(lines: readonly string[]): number {
  let i = 0;
  while (
    i < lines.length &&
    (pyStrip(lines[i] as string) === '' || COMMENT_LINE_RE.test(lines[i] as string))
  )
    i++;
  return i;
}

/** Where the file-level property drawer sits, as line indices. */
export interface FileIdDrawer {
  /** The `:PROPERTIES:` line. */
  start: number;
  /** The `:END:` line. */
  end: number;
  /** Every property line in the drawer whose key is `ID` (or `ID+`), in order. */
  idLines: number[];
}

/**
 * The file-level property drawer exactly as `indexFile` finds it (only blank and
 * comment lines before it; every line up to `:END:` a property line), when it
 * gives the file a non-empty `:ID:`; otherwise null. `lines` are the file's
 * lines without line terminators.
 */
export function findFileIdDrawer(lines: readonly string[]): FileIdDrawer | null {
  return idDrawerAt(lines, fileDrawerStart(lines));
}

/** The property drawer opening at line `start`, when it gives a non-empty `:ID:`; otherwise null. */
function idDrawerAt(lines: readonly string[], start: number): FileIdDrawer | null {
  const top = readDrawer(lines, start);
  if (top.props === null || pyStrip(top.props.get('ID') ?? '') === '') return null;
  const idLines: number[] = [];
  for (let k = start + 1; k < top.end - 1; k++) {
    const key = PROP_RE.exec(lines[k] as string)?.[1]?.toUpperCase();
    if (key === 'ID' || key === 'ID+') idLines.push(k);
  }
  return { start, end: top.end - 1, idLines };
}

/** A heading's property drawer that gives it a non-empty `:ID:`, as line indices. */
export interface HeadingIdDrawer extends FileIdDrawer {
  /** The heading line. */
  heading: number;
  /** The drawer's `:ID:` value. */
  id: string;
}

/**
 * Every heading's property drawer with a non-empty `:ID:`, exactly as
 * `indexFile` reads heading drawers: the drawer starts on the line after the
 * heading, or after its planning line (`SCHEDULED:` / `DEADLINE:` /
 * `CLOSED:`), and every line up to `:END:` is a property line. (A heading
 * line is never inside a block for the indexer: a block must close before the
 * next heading.) `lines` are the file's lines without line terminators.
 */
export function findHeadingIdDrawers(lines: readonly string[]): HeadingIdDrawer[] {
  const out: HeadingIdDrawer[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!isHeadingLine(lines[i] as string)) continue;
    let j = i + 1;
    if (j < lines.length && PLANNING_RE.test(lines[j] as string)) j++;
    const drawer = idDrawerAt(lines, j);
    if (!drawer) continue;
    const id = pyStrip(readDrawer(lines, j).props?.get('ID') ?? '');
    out.push({ heading: i, id, ...drawer });
    i = drawer.end;
  }
  return out;
}

/** A block, drawer or dynamic block with a valid closer: its name and the closer's line index. */
interface OpenBlock {
  name: string;
  end: number;
}

/** Index one file's text. `file` is its path relative to the notes root. */
export function indexFile(text: string, file: string): FileIndex {
  // Universal newlines, as the spike read files in Python text mode: CRLF and a
  // lone CR both end a line.
  const lines = text.replace(/\r\n?/gu, '\n').split('\n');

  // ---- pass 1: structure ---------------------------------------------------
  const lineKind: LineKind[] = new Array<LineKind>(lines.length).fill('text');
  const lineOwner: (Heading | null)[] = new Array<Heading | null>(lines.length).fill(null);
  const headings: Heading[] = [];
  const titles: string[] = [];
  const fileTags: string[] = [];
  const fileTagLines: number[] = [];
  let fileProps: Map<string, string> | null = null;

  // File-level property drawer: only blank lines / comments may precede it.
  let i = fileDrawerStart(lines);
  for (let k = 0; k < i; k++) lineKind[k] = 'raw';
  const top = readDrawer(lines, i);
  let start = 0;
  if (top.props !== null) {
    fileProps = top.props;
    for (let k = i; k < top.end; k++) lineKind[k] = 'prop';
    lineKind[i] = 'raw';
    lineKind[top.end - 1] = 'raw'; // :PROPERTIES: / :END:
    start = top.end;
  }

  // Block closers by lower-cased name (ascending line indices; drawers and
  // dynamic blocks under DRAWER / DBLOCK), and the index of the next heading at
  // or after each line: a block, drawer or dynamic block counts only when its
  // first closer lies inside the current section and immediate parent element
  // (org-element); otherwise the opener is a paragraph line.
  const closers = new Map<string, number[]>();
  // Forward-only cursor into each name's closers: openers are visited in line
  // order, so each closer is skipped at most once (linear overall).
  const cursors = new Map<string, number>();
  const nextCloser = (name: string, after: number): number | undefined => {
    const at = closers.get(name);
    if (!at) return undefined;
    let c = cursors.get(name) ?? 0;
    while (c < at.length && (at[c] as number) <= after) c++;
    cursors.set(name, c);
    return at[c];
  };
  const nextHeading = new Array<number>(lines.length + 1).fill(lines.length);
  for (let k = lines.length - 1; k >= 0; k--) {
    const line = lines[k] as string;
    nextHeading[k] = isHeadingLine(line) ? k : (nextHeading[k + 1] as number);
  }
  lines.forEach((line, k) => {
    const em = BLOCK_END_RE.exec(line);
    const name = em
      ? (em[1] as string).toLowerCase()
      : DRAWER_END_RE.test(line)
        ? DRAWER
        : DBLOCK_END_RE.test(line)
          ? DBLOCK
          : null;
    if (name === null) return;
    const at = closers.get(name);
    if (at) at.push(k);
    else closers.set(name, [k]);
  });

  let current: Heading | null = null;
  const stack: Heading[] = [];
  // Open blocks, innermost last. Quote, center and special blocks, drawers and
  // dynamic blocks parse nested elements; verse parses objects only; raw
  // blocks do not recurse.
  const blocks: OpenBlock[] = [];
  i = start;
  while (i < lines.length) {
    const line = lines[i] as string;
    const inner = blocks[blocks.length - 1];
    if (inner) {
      if (i === inner.end) {
        lineOwner[i] = current;
        lineKind[i] = 'raw';
        blocks.pop();
        i++;
        continue;
      }
      if (RAW_BLOCKS.has(inner.name) || OBJECT_BLOCKS.has(inner.name)) {
        lineOwner[i] = current;
        if (RAW_BLOCKS.has(inner.name)) lineKind[i] = 'raw';
        i++;
        continue;
      }
    }
    const hm = HEADING_RE.exec(line);
    if (hm) {
      const level = (hm[1] as string).length;
      const { title, tags } = parseHeading(hm[2] as string);
      while (stack.length > 0 && (stack[stack.length - 1] as Heading).level >= level) stack.pop();
      const h: Heading = {
        level,
        title,
        tags,
        props: null,
        parent: stack[stack.length - 1] ?? null,
      };
      stack.push(h);
      headings.push(h);
      current = h;
      lineOwner[i] = h;
      let j = i + 1;
      if (j < lines.length && PLANNING_RE.test(lines[j] as string)) {
        lineOwner[j] = h;
        lineKind[j] = 'raw';
        j++;
      }
      const drawer = readDrawer(lines, j);
      if (drawer.props !== null) {
        h.props = drawer.props;
        for (let k = j; k < drawer.end; k++) {
          lineOwner[k] = h;
          lineKind[k] = 'prop';
        }
        lineKind[j] = 'raw';
        lineKind[drawer.end - 1] = 'raw';
        i = drawer.end;
        continue;
      }
      i++;
      continue;
    }
    lineOwner[i] = current;
    const bm = BLOCK_BEGIN_RE.exec(line);
    const name = bm
      ? (bm[1] as string).toLowerCase()
      : DRAWER_RE.test(line)
        ? DRAWER
        : DBLOCK_BEGIN_RE.test(line)
          ? DBLOCK
          : null;
    if (name !== null) {
      const limit = inner ? inner.end : (nextHeading[i] as number);
      const end = nextCloser(name, i);
      if (end !== undefined && end < limit) {
        blocks.push({ name, end });
        lineKind[i] = 'raw';
        i++;
        continue;
      }
      // No closer in bounds: the opener is a paragraph line (text), like Org's
      // fallback to the paragraph parser.
      i++;
      continue;
    }
    const km = KEYWORD_RE.exec(line);
    if (km) {
      const key = (km[1] as string).toLowerCase();
      lineKind[i] = key !== 'transclude' ? 'keyword' : 'raw';
      if (key === 'title') titles.push(pyStrip(km[2] as string));
      else if (key === 'filetags') {
        fileTags.push(...parseTags(km[2] as string));
        fileTagLines.push(i);
      }
      i++;
      continue;
    }
    if (COMMENT_LINE_RE.test(line) || FIXED_WIDTH_RE.test(line)) lineKind[i] = 'raw';
    i++;
  }

  // ---- nodes ---------------------------------------------------------------
  const nodes: RoamNode[] = [];
  let fileId: string | null = null;
  if (isNode(fileProps)) {
    fileId = pyStrip(fileProps.get('ID') as string);
    // org-roam `org-roam-db--file-title`: (string-join nil " ") is "", which is
    // non-nil, so the file-name fallback never fires -> "".
    nodes.push({
      id: fileId,
      title: linkDisplayFormat(titles.join(' ')),
      aliases: splitStringAndUnquote(fileProps.get('ROAM_ALIASES') ?? ''),
      file,
      level: 0,
      olp: null,
      tags: [...fileTags],
    });
  }
  // Heading -> node id, or null for an ID heading that is not a node (empty title).
  const nodeOf = new Map<Heading, string | null>();
  const inheritableFileTags = fileTags.filter((t) => !TAGS_EXCLUDE_FROM_INHERITANCE.has(t));
  for (const h of headings) {
    if (!isNode(h.props)) continue;
    const id = pyStrip(h.props.get('ID') as string);
    if (!h.title) {
      // org-roam skips the node (no title) but `org-roam-id-at-point` still
      // returns its id, so links under it fail the foreign key and are dropped.
      nodeOf.set(h, null);
      continue;
    }
    nodeOf.set(h, id);
    const olp: string[] = [];
    let inherited: string[] = [];
    for (let p = h.parent; p; p = p.parent) {
      olp.unshift(linkDisplayFormat(p.title));
      inherited = [...p.tags.filter((t) => !TAGS_EXCLUDE_FROM_INHERITANCE.has(t)), ...inherited];
    }
    const tags: string[] = [];
    for (const t of [...inheritableFileTags, ...inherited, ...h.tags])
      if (!tags.includes(t)) tags.push(t);
    nodes.push({
      id,
      title: linkDisplayFormat(h.title),
      aliases: splitStringAndUnquote(h.props.get('ROAM_ALIASES') ?? ''),
      file,
      level: h.level,
      olp: olp.length ? olp : null,
      tags,
    });
  }

  const sourceFor = (owner: Heading | null): string | null => {
    for (let o = owner; o; o = o.parent) {
      if (nodeOf.has(o)) return nodeOf.get(o) as string | null;
    }
    return fileId;
  };

  // ---- links ---------------------------------------------------------------
  const links: LinkOccurrence[] = [];
  lines.forEach((line, li) => {
    const kind = lineKind[li];
    if (kind === 'raw') return;
    if (kind === 'prop') {
      const pm = PROP_RE.exec(line);
      if (!pm || (pm[1] as string).toUpperCase() === 'ROAM_REFS') return;
    }
    const masked = kind === 'text' ? maskVerbatim(line) : line;
    const source = sourceFor(lineOwner[li] ?? null);
    for (const m of masked.matchAll(ANY_LINK_RE_G)) {
      const s = m[0];
      let type: string;
      let path: string;
      if (s.startsWith('[[')) {
        const bm = BRACKET_AT_START.exec(s) as RegExpExecArray;
        [type, path] = classifyLink(unescapeBracketPath(bm[1] as string));
      } else if (s.startsWith('<')) {
        const am = ANGLE_AT_START.exec(s) as RegExpExecArray;
        [type, path] = [am[1] as string, am[2] as string];
      } else {
        const pm = PLAIN_AT_START.exec(s) as RegExpExecArray;
        [type, path] = [pm[1] as string, pm[2] as string];
      }
      if (FILE_LINK_VARIANTS.has(type)) type = 'file';
      const opt = SEARCH_OPTION_RE.exec(path); // org-roam strips ::search-option
      if (opt) path = path.slice(0, opt.index);
      if (source && path) {
        links.push({
          source,
          dest: path,
          type,
          file,
          line: li,
          lineText: line,
          start: m.index,
          end: m.index + s.length,
        });
      }
    }
  });

  return { file, fileTags, fileTagLines, fileNodeId: fileId, nodes, links };
}

export interface SourceFile {
  /** Path relative to the notes root, `/`-separated. */
  path: string;
  text: string;
}

export interface NoteIndex {
  files: FileIndex[];
  /** All nodes, sorted by id (code point order). */
  nodes: RoamNode[];
  /** All links, sorted by (source, dest, type). */
  links: LinkOccurrence[];
}

/**
 * Index a corpus. `files` should already be filtered with {@link isIndexableDirName}
 * and {@link isIndexableFileName}, in walk order (directory's files sorted, then
 * its subdirectories sorted).
 */
export function indexCorpus(files: Iterable<SourceFile>): NoteIndex {
  const out: FileIndex[] = [];
  for (const f of files) out.push(indexFile(f.text, f.path));
  const nodes = out.flatMap((f) => f.nodes).sort((a, b) => compareCodePoints(a.id, b.id));
  const links = out
    .flatMap((f) => f.links)
    .sort((a, b) => compareTuples([a.source, a.dest, a.type], [b.source, b.dest, b.type]));
  return { files: out, nodes, links };
}

/** The org-roam-table view of an index (what the conformance suite compares). */
export function toRoamIndex(index: Pick<NoteIndex, 'nodes' | 'links'>): {
  nodes: RoamNode[];
  links: RoamLink[];
} {
  return {
    nodes: index.nodes.map((n) => ({ ...n })),
    links: index.links.map(({ source, dest, type }) => ({ source, dest, type })),
  };
}

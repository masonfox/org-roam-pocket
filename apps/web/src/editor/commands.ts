/**
 * Editing commands for the accessory bar, the inline toolbar and the keymap
 * (decision record 6.3 and 6.6).
 *
 * Every action is a PURE string transform `(doc, selection) => { changes,
 * selection }`: `changes` are in the coordinates of the original document
 * (sorted, non-overlapping, as CodeMirror expects them) and `selection` is in
 * the coordinates of the new document. Lines are split on `\n` only (the editor
 * uses `lineSeparator: "\n"`), so a CRLF line keeps its `\r` in its text: the
 * transforms never drop or move a `\r` and never touch bytes outside the
 * edited spot. New lines copy the line ending of the line next to them.
 *
 * The CodeMirror side is thin: `runTransform` dispatches a transform's result
 * as a `userEvent: 'input'` transaction, so every change filter (the ID lock)
 * still applies.
 */
import { EditorSelection, Prec, type Extension } from '@codemirror/state';
import { keymap, type EditorView } from '@codemirror/view';

export interface Selection {
  anchor: number;
  head: number;
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

export interface TransformResult {
  changes: TextChange[];
  selection: Selection;
}

export type Transform = (doc: string, sel: Selection) => TransformResult;

// ---------------------------------------------------------------------------
// Line helpers

interface Line {
  /** Index of the line (0-based). */
  index: number;
  /** Offset of the first character. */
  from: number;
  /** Text without the trailing `\r` (if any) and without the `\n`. */
  content: string;
  /** Whether the line text ends with `\r` (a CRLF line). */
  cr: boolean;
  /** Offset just after `content` (before the `\r`, if any). */
  contentEnd: number;
  /** Whether a `\n` follows the line (false only for the last line). */
  hasNewline: boolean;
}

function splitLines(doc: string): Line[] {
  const lines: Line[] = [];
  let from = 0;
  let index = 0;
  for (;;) {
    const nl = doc.indexOf('\n', from);
    const end = nl === -1 ? doc.length : nl;
    const raw = doc.slice(from, end);
    const cr = raw.endsWith('\r');
    const content = cr ? raw.slice(0, -1) : raw;
    lines.push({
      index,
      from,
      content,
      cr,
      contentEnd: from + content.length,
      hasNewline: nl !== -1,
    });
    if (nl === -1) return lines;
    from = nl + 1;
    index++;
  }
}

/** `arr[i]`, for indexes known to be in range. */
function get<T>(arr: readonly T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new RangeError(`index ${i} out of range`);
  return v;
}

/** Offset of the line after `line` (only for a line that has a `\n`). */
function nextLineFrom(line: Line): number {
  return line.contentEnd + (line.cr ? 1 : 0) + 1;
}

function lineAt(lines: Line[], pos: number): Line {
  let lo = 0;
  let hi = lines.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (get(lines, mid).from <= pos) lo = mid;
    else hi = mid - 1;
  }
  return get(lines, lo);
}

/** Line ending for a new line placed next to `line`. */
function eol(line: Line | undefined): string {
  return line?.cr ? '\r\n' : '\n';
}

/**
 * Line ending for a new line placed after `line`: its own, or for the last
 * line (which has none) the one of the line above; LF when there is neither.
 */
function eolAfter(lines: Line[], line: Line): string {
  return line.hasNewline ? eol(line) : eol(lines[line.index - 1]);
}

const HEADING = /^(\*+)(?: |$)/;

/** Length of the leading spaces and tabs. */
function indentOf(content: string): number {
  return content.length - content.replace(/^[ \t]+/, '').length;
}

/** Heading level of a line (number of stars), or 0 when it is not a heading. */
export function headingLevel(content: string): number {
  const m = HEADING.exec(content);
  return m?.[1]?.length ?? 0;
}

/** The line itself when it is a heading, else the nearest heading above it. */
function enclosingHeading(lines: Line[], line: Line): Line | undefined {
  for (let i = line.index; i >= 0; i--) {
    const l = get(lines, i);
    if (headingLevel(l.content) > 0) return l;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Applying and mapping

/** Applies changes (original coordinates, sorted, non-overlapping) to a string. */
export function applyChanges(doc: string, changes: readonly TextChange[]): string {
  let out = '';
  let pos = 0;
  for (const c of changes) {
    out += doc.slice(pos, c.from) + c.insert;
    pos = c.to;
  }
  return out + doc.slice(pos);
}

/**
 * Maps a position in the original document through the changes. A position at
 * an insertion point moves after the inserted text (`assoc` 1) or stays before
 * it (`assoc` -1); a position inside a replaced range goes to its edge.
 */
export function mapPos(pos: number, changes: readonly TextChange[], assoc: 1 | -1 = 1): number {
  let delta = 0;
  for (const c of changes) {
    if (pos < c.from) break;
    const len = c.to - c.from;
    if (pos > c.to || (pos === c.to && len > 0)) {
      delta += c.insert.length - len;
      continue;
    }
    if (len === 0) return pos + delta + (assoc > 0 ? c.insert.length : 0);
    if (pos === c.from) return pos + delta;
    return c.from + delta + (assoc > 0 ? c.insert.length : 0);
  }
  return pos + delta;
}

function mapped(changes: TextChange[], sel: Selection, assoc: 1 | -1 = 1): TransformResult {
  return {
    changes,
    selection: {
      anchor: mapPos(sel.anchor, changes, assoc),
      head: mapPos(sel.head, changes, assoc),
    },
  };
}

function unchanged(sel: Selection): TransformResult {
  return { changes: [], selection: { anchor: sel.anchor, head: sel.head } };
}

function cursorAt(changes: TextChange[], pos: number): TransformResult {
  return { changes, selection: { anchor: pos, head: pos } };
}

// ---------------------------------------------------------------------------
// Headings

/**
 * A non-heading line becomes a heading one level below its enclosing heading
 * (level 1 in the preamble); its indentation is replaced by the stars.
 */
function makeHeading(lines: Line[], line: Line, sel: Selection): TransformResult {
  const parent = enclosingHeading(lines, line);
  const level = parent ? headingLevel(parent.content) + 1 : 1;
  const indent = indentOf(line.content);
  return mapped(
    [{ from: line.from, to: line.from + indent, insert: `${'*'.repeat(level)} ` }],
    sel,
  );
}

/** H+ : one star fewer. Level 1 stays as it is. */
export const headingUp: Transform = (doc, sel) => {
  const lines = splitLines(doc);
  const line = lineAt(lines, sel.head);
  const level = headingLevel(line.content);
  if (level === 0) return makeHeading(lines, line, sel);
  if (level === 1) return unchanged(sel);
  return mapped([{ from: line.from, to: line.from + 1, insert: '' }], sel);
};

/** H− : one star more. */
export const headingDown: Transform = (doc, sel) => {
  const lines = splitLines(doc);
  const line = lineAt(lines, sel.head);
  if (headingLevel(line.content) === 0) return makeHeading(lines, line, sel);
  return mapped([{ from: line.from, to: line.from, insert: '*' }], sel);
};

/** Inserts a new line `text` at the end of the document; cursor after `text`. */
function appendLine(doc: string, lines: Line[], text: string): TransformResult {
  const last = get(lines, lines.length - 1);
  const end = doc.length;
  if (doc.length === 0) return cursorAt([{ from: 0, to: 0, insert: text }], text.length);
  if (last.content === '' && !last.cr && lines.length > 1) {
    // The document ends with a line break: the new line goes after it and
    // keeps the final line break.
    const nl = eol(lines[lines.length - 2]);
    return cursorAt([{ from: end, to: end, insert: text + nl }], end + text.length);
  }
  const nl = eolAfter(lines, last);
  return cursorAt([{ from: end, to: end, insert: nl + text }], end + nl.length + text.length);
}

/**
 * `*` : a new heading at the current heading's level after its subtree (before
 * the next heading of the same or a higher level), cursor after the stars.
 * From the preamble: a level-1 heading before the first heading.
 */
export const newSiblingHeading: Transform = (doc, sel) => {
  const lines = splitLines(doc);
  const line = lineAt(lines, sel.head);
  const current = enclosingHeading(lines, line);
  let level: number;
  let before: Line | undefined;
  if (current) {
    level = headingLevel(current.content);
    before = lines.slice(current.index + 1).find((l) => {
      const n = headingLevel(l.content);
      return n > 0 && n <= level;
    });
  } else {
    level = 1;
    before = lines.find((l) => headingLevel(l.content) > 0);
  }
  const text = `${'*'.repeat(level)} `;
  if (!before) return appendLine(doc, lines, text);
  const nl = eol(lines[before.index - 1] ?? before);
  return cursorAt(
    [{ from: before.from, to: before.from, insert: text + nl }],
    before.from + text.length,
  );
};

// ---------------------------------------------------------------------------
// List items

const LIST_ITEM = /^([ \t]*)([-+]|(?<=[ \t])\*|\d+[.)])([ \t]+)(\[[ xX-]\][ \t]+)?/;

/**
 * `-` : on an empty line inserts `- `; on a list item inserts a new item on the
 * next line with the same indent and bullet (numbers count up, a checkbox item
 * gets an empty checkbox); on a heading inserts `- ` on a new line below it; on
 * any other line prefixes `- ` after the indentation.
 */
export const listItem: Transform = (doc, sel) => {
  const lines = splitLines(doc);
  const line = lineAt(lines, sel.head);
  if (line.content.trim() === '') {
    return cursorAt(
      [{ from: line.contentEnd, to: line.contentEnd, insert: '- ' }],
      line.contentEnd + 2,
    );
  }
  const item = LIST_ITEM.exec(line.content);
  const heading = headingLevel(line.content) > 0;
  if (item || heading) {
    let prefix = '- ';
    if (item) {
      const [, indent = '', bullet = '-', space = ' ', box] = item;
      const num = /^(\d+)([.)])$/.exec(bullet);
      const next = num ? `${Number(num[1]) + 1}${num[2] ?? '.'}` : bullet;
      prefix = `${indent}${next}${space}${box ? '[ ] ' : ''}`;
    }
    if (line.hasNewline) {
      const at = nextLineFrom(line);
      return cursorAt([{ from: at, to: at, insert: prefix + eol(line) }], at + prefix.length);
    }
    const nl = eolAfter(lines, line);
    const end = doc.length;
    return cursorAt([{ from: end, to: end, insert: nl + prefix }], end + nl.length + prefix.length);
  }
  const indent = indentOf(line.content);
  return mapped([{ from: line.from + indent, to: line.from + indent, insert: '- ' }], sel);
};

// ---------------------------------------------------------------------------
// TODO

/**
 * TODO : cycles the current (or enclosing) heading `* Task` → `* TODO Task` →
 * `* DONE Task` → `* Task`; priority cookies and tags are not touched. Only the
 * default TODO and DONE keywords. Does nothing in the preamble.
 */
export const cycleTodo: Transform = (doc, sel) => {
  const lines = splitLines(doc);
  const heading = enclosingHeading(lines, lineAt(lines, sel.head));
  if (!heading) return unchanged(sel);
  const m = /^(\*+)( +)?(.*)$/.exec(heading.content);
  if (!m) return unchanged(sel);
  const [, stars = '', spaces, rest = ''] = m;
  if (!spaces) {
    // `*` with nothing after it.
    const at = heading.from + stars.length;
    return mapped([{ from: at, to: at, insert: ' TODO' }], sel);
  }
  const at = heading.from + stars.length + spaces.length;
  const kw = /^(TODO|DONE)(?=[ \t]|$)([ \t]*)/.exec(rest);
  if (!kw) {
    return mapped([{ from: at, to: at, insert: rest === '' ? 'TODO' : 'TODO ' }], sel);
  }
  if (kw[1] === 'TODO') return mapped([{ from: at, to: at + 4, insert: 'DONE' }], sel);
  // DONE: remove the keyword and one following space.
  const len = 4 + Math.min(kw[2]?.length ?? 0, 1);
  return mapped([{ from: at, to: at + len, insert: '' }], sel);
};

// ---------------------------------------------------------------------------
// Tags

/** Keeps only org's tag characters (letters, digits, `_`, `@`, `#`, `%`). */
export function sanitizeTag(tag: string): string {
  return tag.replace(/[^\p{L}\p{N}_@#%]/gu, '');
}

const HEADING_TAGS = /[ \t](:[\p{L}\p{N}_@#%:]+:)[ \t]*$/u;

function tagList(tags: string): string[] {
  return tags.split(':').filter(Boolean);
}

/**
 * `:#:` : appends `tag` in org syntax at the end of the current (or enclosing)
 * heading (`* Topic` → `* Topic :tag:`, `* Topic :a:` → `* Topic :a:tag:`). In
 * the preamble it goes into `#+filetags:` (appended; or a new line after
 * `#+title:`, else after the file property drawer, else at the top). Tags are
 * not re-aligned; characters outside org's tag set are removed; a tag that is
 * already there is not added again.
 */
export function addTag(rawTag: string, opts: { headingOnly?: boolean } = {}): Transform {
  return (doc, sel) => {
    const tag = sanitizeTag(rawTag);
    if (!tag) return unchanged(sel);
    const lines = splitLines(doc);
    const heading = enclosingHeading(lines, lineAt(lines, sel.head));
    if (heading) {
      const m = HEADING_TAGS.exec(heading.content);
      const tags = m?.[1];
      if (m && tags) {
        if (tagList(tags).includes(tag)) return unchanged(sel);
        const at = heading.from + m.index + 1 + tags.length;
        return mapped([{ from: at, to: at, insert: `${tag}:` }], sel);
      }
      const at = heading.contentEnd;
      const space = /[ \t]$/.test(heading.content) ? '' : ' ';
      return mapped([{ from: at, to: at, insert: `${space}:${tag}:` }], sel);
    }
    // A section field holds one heading's text, never the file's preamble:
    // with its heading line gone there is nowhere a tag may go.
    if (opts.headingOnly) return unchanged(sel);
    return addFileTag(doc, lines, tag, sel);
  };
}

function addFileTag(doc: string, lines: Line[], tag: string, sel: Selection): TransformResult {
  const firstHeading = lines.find((l) => headingLevel(l.content) > 0);
  const preamble = lines.slice(0, firstHeading ? firstHeading.index : lines.length);
  const filetags = preamble.find((l) => /^#\+filetags:/i.test(l.content));
  if (filetags) {
    const value = filetags.content.slice('#+filetags:'.length);
    if (value.split(/[:\s]+/).includes(tag)) return unchanged(sel);
    const trimmed = value.replace(/[ \t]+$/, '');
    const start = filetags.from + '#+filetags:'.length;
    if (trimmed === '') {
      // Empty value: write after any spaces already there.
      const at = start + value.length;
      return mapped([{ from: at, to: at, insert: `${value ? '' : ' '}:${tag}:` }], sel);
    }
    const at = start + trimmed.length;
    const insert = trimmed.endsWith(':') ? `${tag}:` : ` :${tag}:`;
    return mapped([{ from: at, to: at, insert }], sel);
  }
  const text = `#+filetags: :${tag}:`;
  const title = preamble.find((l) => /^#\+title:/i.test(l.content));
  const drawerEnd = /^[ \t]*:PROPERTIES:[ \t]*$/i.test(preamble[0]?.content ?? '')
    ? preamble.find((l) => /^[ \t]*:END:[ \t]*$/i.test(l.content))
    : undefined;
  const after = title ?? drawerEnd;
  if (!after) {
    if (doc.length === 0) return mapped([{ from: 0, to: 0, insert: text }], sel);
    return mapped([{ from: 0, to: 0, insert: text + eol(lines[0]) }], sel);
  }
  if (after.hasNewline) {
    const at = nextLineFrom(after);
    return mapped([{ from: at, to: at, insert: text + eol(after) }], sel);
  }
  // Appended at the very end: a cursor there stays on its own line.
  return mapped(
    [{ from: doc.length, to: doc.length, insert: eolAfter(lines, after) + text }],
    sel,
    -1,
  );
}

// ---------------------------------------------------------------------------
// Actions metadata (accessory bar, inline toolbar, tooltips)

export type ActionId = 'link' | 'headingDown' | 'headingUp' | 'sibling' | 'list' | 'todo' | 'tag';

export interface ActionMeta {
  id: ActionId;
  /** Short visible label. */
  label: string;
  /** Accessible name. */
  name: string;
  /** CodeMirror key name of the shortcut, if any. */
  key?: string;
}

/** The seven actions, in bar order: link, H−, H+, `*`, `-`, TODO, `:#:`. */
export const ACTIONS: readonly ActionMeta[] = [
  { id: 'link', label: '[[ ]]', name: 'Insert link', key: 'Mod-k' },
  { id: 'headingDown', label: 'H−', name: 'H−, heading level down', key: 'Alt-ArrowRight' },
  { id: 'headingUp', label: 'H+', name: 'H+, heading level up', key: 'Alt-ArrowLeft' },
  { id: 'sibling', label: '*', name: 'New sibling heading', key: 'Mod-Enter' },
  { id: 'list', label: '-', name: 'List item' },
  { id: 'todo', label: 'TODO', name: 'Toggle TODO', key: 'Mod-Alt-t' },
  { id: 'tag', label: ':#:', name: 'Add tag' },
];

/** Whether shortcuts should be shown with Mac symbols. */
export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform ?? '');
}

const KEY_TEXT: Record<string, [mac: string, other: string]> = {
  Mod: ['⌘', 'Ctrl'],
  Alt: ['⌥', 'Alt'],
  Shift: ['⇧', 'Shift'],
  Ctrl: ['⌃', 'Ctrl'],
  ArrowLeft: ['←', '←'],
  ArrowRight: ['→', '→'],
  Enter: ['↩', 'Enter'],
};

/** Readable shortcut text: `Mod-k` → `⌘K` on a Mac, `Ctrl+K` elsewhere. */
export function shortcutText(key: string, mac = isMacPlatform()): string {
  const parts = key.split('-').map((p) => {
    const known = KEY_TEXT[p];
    if (known) return known[mac ? 0 : 1];
    return p.length === 1 ? p.toUpperCase() : p;
  });
  return parts.join(mac ? '' : '+');
}

/** The actions a heading's section field offers (no heading moves: the field is one heading's text). */
export const SECTION_ACTIONS: readonly ActionId[] = ['link', 'list', 'todo', 'tag'];

/** The actions of `ACTIONS` that `ids` names (all of them when `ids` is undefined). */
export function actionsFor(ids?: readonly ActionId[]): readonly ActionMeta[] {
  return ids ? ACTIONS.filter((a) => ids.includes(a.id)) : ACTIONS;
}

/** Pure transform of each text action (link and tag open a sheet instead). */
export const TRANSFORMS: Partial<Record<ActionId, Transform>> = {
  headingDown,
  headingUp,
  sibling: newSiblingHeading,
  list: listItem,
  todo: cycleTodo,
};

// ---------------------------------------------------------------------------
// CodeMirror wrappers

/**
 * Runs a transform on the editor's main selection and dispatches the result
 * as a `userEvent: 'input'` transaction (so change filters such as the ID lock
 * apply). Does nothing on a read-only editor (after a conflict). Always returns
 * true, so a key bound to it never falls through to the browser (Alt-ArrowLeft
 * would otherwise go Back).
 */
export function runTransform(view: EditorView, fn: Transform): boolean {
  if (view.state.readOnly) return true;
  const { main } = view.state.selection;
  const result = fn(view.state.doc.toString(), { anchor: main.anchor, head: main.head });
  if (result.changes.length === 0) return true;
  view.dispatch({
    changes: result.changes,
    selection: EditorSelection.single(result.selection.anchor, result.selection.head),
    userEvent: 'input',
    scrollIntoView: true,
  });
  return true;
}

export interface ActionHandlers {
  /** Link button, `Mod-k`: open the link picker. */
  onLink: () => void;
  /** `:#:` button: open the tag prompt (then call `runTransform(view, addTag(tag))`). */
  onTag?: () => void;
}

/** Runs one bar or toolbar action on the editor. */
export function runAction(view: EditorView, id: ActionId, handlers: ActionHandlers): boolean {
  if (id === 'link') {
    handlers.onLink();
    return true;
  }
  if (id === 'tag') {
    handlers.onTag?.();
    return true;
  }
  const fn = TRANSFORMS[id];
  return fn ? runTransform(view, fn) : true;
}

export interface KeymapHandlers {
  onLink: () => void;
  onSave: () => void;
  /** The actions whose shortcuts are bound (all when omitted); the rest keep CodeMirror's keys. */
  actions?: readonly ActionId[] | undefined;
}

/**
 * The editor shortcuts (decision record 6.6), at high precedence so they win
 * over CodeMirror's default bindings for the same keys: `Mod-k` link,
 * `Alt-ArrowLeft` H+, `Alt-ArrowRight` H−, `Mod-Enter` new sibling heading,
 * `Mod-Alt-t` TODO, `Mod-s` save.
 */
export function editorKeymap(handlers: KeymapHandlers): Extension {
  const all: { id: ActionId; key: string; fn: Transform }[] = [
    { id: 'headingUp', key: 'Alt-ArrowLeft', fn: headingUp },
    { id: 'headingDown', key: 'Alt-ArrowRight', fn: headingDown },
    { id: 'sibling', key: 'Mod-Enter', fn: newSiblingHeading },
    { id: 'todo', key: 'Mod-Alt-t', fn: cycleTodo },
  ];
  const bindings = all
    .filter((b) => handlers.actions === undefined || handlers.actions.includes(b.id))
    .map((b) => ({
      key: b.key,
      preventDefault: true,
      run: (v: EditorView) => runTransform(v, b.fn),
    }));
  return Prec.high(
    keymap.of([
      {
        key: 'Mod-k',
        preventDefault: true,
        run: () => {
          handlers.onLink();
          return true;
        },
      },
      ...bindings,
      {
        key: 'Mod-s',
        preventDefault: true,
        run: () => {
          handlers.onSave();
          return true;
        },
      },
    ]),
  );
}

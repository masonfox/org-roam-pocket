/**
 * Task 6.2: the file-level `:ID:` is locked (specs/note-editor "ID is locked"),
 * and so is every heading-level `:ID:` (review decision 22, 2026-12-15).
 *
 * The property drawers are found with the indexer's own rules
 * (`findFileIdDrawer` and `findHeadingIdDrawers` from packages/org): a drawer
 * whose `:ID:` has a value. Its `:PROPERTIES:` line, its `:ID:` line(s) and
 * its `:END:` line, each with its line break, are protected by an
 * `EditorState.changeFilter`: CodeMirror drops the parts of a change inside
 * them and keeps the rest. Other properties in a drawer stay editable.
 *
 * Two refinements keep each ID intact where range filtering alone cannot:
 * - the line break just before the `:PROPERTIES:` line and before each other
 *   protected line is protected too, so a deletion that ends at a protected
 *   line cannot glue it to the line above;
 * - after filtering, every locked drawer must still be there, byte for byte,
 *   as the same kind of drawer (the file's, or a heading's: directly under its
 *   own heading line, or that heading's planning line); otherwise the whole
 *   transaction is refused (for example text typed in front of a
 *   `:PROPERTIES:` line at the very start of the file, a prose line inserted
 *   above the file drawer, a line or another heading inserted between a heading
 *   and its drawer, a heading line removed on its own so its drawer would pass
 *   to the heading above, or a heading's stars removed).
 *
 * One exception (decision 22, option B): a heading drawer is released when one
 * change removes its whole heading line together with its whole drawer (from
 * the heading line's start to the end of its `:END:` line): the heading and
 * its node go, as when the section is deleted in Emacs. Links to that ID are
 * left as they are (dangling, as in Emacs; no warning). So select all and
 * delete (or paste) removes heading sections and keeps only the file drawer.
 *
 * Undo and redo dispatch with `filter: false`, which skips change filters, so
 * history commands are wrapped (`lockHistory`, `lockedHistoryKeymap` and the
 * native `historyUndo` / `historyRedo` input events): a history step that would
 * change the locked lines is refused as a whole.
 *
 * Transactions annotated with `REMOTE` (server text folded in, task 6.4)
 * bypass the lock. Lines end as the indexer ends them: at `\r\n`, a lone `\r`
 * or `\n`. The editor itself splits lines on `\n` only (so bytes survive), so
 * the lock splits each editor line again and keeps the original offsets.
 */
import { findFileIdDrawer, findHeadingIdDrawers } from '@org-roam-pocket/org';
import type { FileIdDrawer } from '@org-roam-pocket/org';
import { redo, redoSelection, undo, undoSelection } from '@codemirror/commands';
import { Annotation, EditorSelection, EditorState, Prec, StateField } from '@codemirror/state';
import type {
  ChangeSet,
  Extension,
  StateCommand,
  Text,
  Transaction,
  TransactionSpec,
} from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import type { Command, DecorationSet, KeyBinding } from '@codemirror/view';

/** A locked line: `from` is its start, `to` is after its line break (or the document end). */
export interface LockedLine {
  from: number;
  to: number;
  kind: 'properties' | 'id' | 'end';
}

/** Marks a transaction as server text folded into the editor: the ID lock lets it through. */
export const REMOTE = Annotation.define<boolean>();

/** A locked line with the end of its text (before its line break). */
interface Locked extends LockedLine {
  textTo: number;
}

/** A line as the indexer sees it: its text, its start, the end of its text and its end after the break. */
interface OrgLine {
  text: string;
  from: number;
  textTo: number;
  to: number;
}

/**
 * The lines of a document given as its `\n`-separated pieces, split the way
 * the indexer splits a file (`\r\n`, a lone `\r` and `\n` each end a line),
 * with offsets into the original text.
 */
function* orgLines(pieces: Iterable<string>, docLength: number): Generator<OrgLine> {
  let start = 0;
  for (const piece of pieces) {
    const lf = start + piece.length < docLength; // a `\n` follows this piece
    let a = 0;
    for (let k = piece.indexOf('\r'); k !== -1; k = piece.indexOf('\r', a)) {
      if (lf && k === piece.length - 1) break; // the `\r` of a `\r\n`
      yield { text: piece.slice(a, k), from: start + a, textTo: start + k, to: start + k + 1 };
      a = k + 1;
    }
    const textEnd = lf && piece.endsWith('\r') ? piece.length - 1 : piece.length;
    yield {
      text: piece.slice(a, textEnd),
      from: start + a,
      textTo: start + textEnd,
      to: start + piece.length + (lf ? 1 : 0),
    };
    start += piece.length + 1;
  }
}

/*
 * When to stop reading lines. `findFileIdDrawer` looks only at the leading
 * blank and comment lines, then at a `:PROPERTIES:` line and the lines up to
 * the first `:END:` or the first line that cannot be in a drawer. These tests
 * are deliberately looser than the indexer's (a superset of blank, comment,
 * `:PROPERTIES:` and drawer lines), so reading may go on a line longer than
 * needed but never stops early; `:END:` is the indexer's exact closer.
 * `findFileIdDrawer` itself still decides on the lines read.
 */
/** True for every line Python's `str.strip()` empties (and a few more): JS whitespace plus U+001C..U+001F and U+0085. */
function maybeBlank(text: string): boolean {
  for (const c of text.replace(/\s+/gu, '')) {
    if (c !== '\u0085' && (c < '\u001c' || c > '\u001f')) return false;
  }
  return true;
}
const MAYBE_COMMENT_RE = /^[ \t]*#/u;
const MAYBE_PROPERTIES_RE = /:PROPERTIES:/iu;
const MAYBE_DRAWER_LINE_RE = /^[ \t]*:/u;
const DRAWER_END_RE = /^[ \t]*:END:[ \t]*$/iu;

/**
 * Locked lines from the document's leading lines: only as many lines are
 * read as the leading drawer needs (it is complete, or it cannot be there).
 */
function lockFromLines(lines: Iterable<OrgLine>): Locked[] {
  const collected: OrgLine[] = [];
  let state: 'lead' | 'drawer' = 'lead';
  for (const line of lines) {
    collected.push(line);
    const { text } = line;
    if (state === 'lead') {
      if (maybeBlank(text) || MAYBE_COMMENT_RE.test(text)) continue;
      if (!MAYBE_PROPERTIES_RE.test(text)) break; // a first content line that cannot open a drawer
      state = 'drawer';
    } else if (DRAWER_END_RE.test(text) || !MAYBE_DRAWER_LINE_RE.test(text)) {
      break; // the drawer is closed, or this line ends it unclosed
    }
  }
  const drawer = findFileIdDrawer(collected.map((l) => l.text));
  if (!drawer) return [];
  const lineRange = (i: number, kind: LockedLine['kind']): Locked => {
    const { from, textTo, to } = collected[i] as OrgLine;
    return { from, to, kind, textTo };
  };
  return [
    lineRange(drawer.start, 'properties'),
    ...drawer.idLines.map((i) => lineRange(i, 'id')),
    lineRange(drawer.end, 'end'),
  ];
}

function* splitLf(doc: string): Generator<string> {
  let a = 0;
  for (let k = doc.indexOf('\n'); k !== -1; k = doc.indexOf('\n', a)) {
    yield doc.slice(a, k);
    a = k + 1;
  }
  yield doc.slice(a);
}

/**
 * `fileIdLockRanges` for a document given as its `\n`-separated pieces (read
 * lazily, and only as far as needed) and its length.
 */
export function fileIdLockRangesOf(pieces: Iterable<string>, docLength: number): LockedLine[] {
  return lockFromLines(orgLines(pieces, docLength)).map(({ from, to, kind }) => ({
    from,
    to,
    kind,
  }));
}

/** The file-level `:PROPERTIES:`, `:ID:` and `:END:` lines of `doc` (empty when the file has no file-level ID). */
export function fileIdLockRanges(doc: string): LockedLine[] {
  return fileIdLockRangesOf(splitLf(doc), doc.length);
}

function* textLines(doc: Text): Generator<string> {
  for (const it = doc.iterLines(); !it.next().done;) yield it.value;
}

/** A locked drawer: the file's or a heading's, with its locked lines in order. */
interface LockedDrawer {
  owner: 'file' | 'heading';
  lines: Locked[];
  /** A heading drawer: the start of its heading line (-1 for the file's). */
  headingFrom: number;
}

/** Every locked drawer of `lines` (the file's first, then headings' in order). */
function drawersFromLines(lines: readonly OrgLine[]): LockedDrawer[] {
  const texts = lines.map((l) => l.text);
  const at = (i: number, kind: LockedLine['kind']): Locked => {
    const { from, textTo, to } = lines[i] as OrgLine;
    return { from, to, kind, textTo };
  };
  const linesOf = (d: FileIdDrawer): Locked[] => [
    at(d.start, 'properties'),
    ...d.idLines.map((i) => at(i, 'id')),
    at(d.end, 'end'),
  ];
  const out: LockedDrawer[] = [];
  const file = findFileIdDrawer(texts);
  if (file) out.push({ owner: 'file', lines: linesOf(file), headingFrom: -1 });
  for (const h of findHeadingIdDrawers(texts)) {
    out.push({
      owner: 'heading',
      lines: linesOf(h),
      headingFrom: (lines[h.heading] as OrgLine).from,
    });
  }
  return out;
}

/**
 * The drawers of each document already scanned. A `Text` never changes, so
 * its drawers are found once: the start document of an edit was scanned when
 * it became the editor's document (its decorations), and the document an edit
 * produces is scanned by the lock and reused by the decorations and the next
 * edit. A plain keystroke so scans the note once.
 */
const scanned = new WeakMap<Text, LockedDrawer[]>();
let scans = 0;

/** How many full document scans the lock has made (tests count them per edit). */
export function idLockScanCount(): number {
  return scans;
}

function drawersOf(doc: Text): LockedDrawer[] {
  let drawers = scanned.get(doc);
  if (!drawers) {
    scans += 1;
    drawers = drawersFromLines([...orgLines(textLines(doc), doc.length)]);
    scanned.set(doc, drawers);
  }
  return drawers;
}

/** Whether two change sets are the same changes. */
function sameChanges(a: ChangeSet, b: ChangeSet): boolean {
  if (a.length !== b.length || a.newLength !== b.newLength) return false;
  return JSON.stringify(a.toJSON()) === JSON.stringify(b.toJSON());
}

function lockedLinesOf(doc: Text): Locked[] {
  return drawersOf(doc).flatMap((d) => d.lines);
}

/**
 * Every locked line of `doc`: the file-level drawer's and each heading
 * drawer's `:PROPERTIES:`, `:ID:` and `:END:` lines (decision 22).
 */
export function idLockRanges(doc: string): LockedLine[] {
  return drawersFromLines([...orgLines(splitLf(doc), doc.length)])
    .flatMap((d) => d.lines)
    .map(({ from, to, kind }) => ({ from, to, kind }));
}

/**
 * What must not change in a locked line: its text and its `\r` if it has one
 * (a trailing `\n` alone may come or go, as when text is added after an
 * `:END:` that ends the file).
 */
function lineText(doc: Text, l: Locked): string {
  const to = l.to > l.textTo && doc.sliceString(l.to - 1, l.to) === '\n' ? l.to - 1 : l.to;
  return doc.sliceString(l.from, to);
}

/** Whether the character before `pos` ends a line (`\n`, or `\r` as a lone CR or in `\r\n`). */
function afterBreak(doc: Text, pos: number): boolean {
  const ch = doc.sliceString(pos - 1, pos);
  return ch === '\n' || ch === '\r';
}

/**
 * What CodeMirror keeps of `changes` when a change filter returns `ranges`.
 * `ChangeSet.filter` is the very method `EditorState` applies to a filter's
 * ranges; it is marked internal in the typings, hence the narrow cast.
 */
function filterChanges(changes: ChangeSet, ranges: readonly number[]): ChangeSet {
  const set = changes as unknown as { filter(r: readonly number[]): { changes: ChangeSet } };
  return set.filter(ranges).changes;
}

/** Runs of consecutive locked lines, as `[from, to]` pairs in document order. */
function lockedBlocks(locked: readonly LockedLine[]): [number, number][] {
  const out: [number, number][] = [];
  for (const l of locked) {
    const last = out.at(-1);
    if (last && l.from <= last[1]) last[1] = Math.max(last[1], l.to);
    else out.push([l.from, l.to]);
  }
  return out;
}

/** Flat `[from, to, ...]` ranges for `ChangeSet.filter`, touching ranges merged. */
function flatRanges(blocks: readonly [number, number][]): number[] {
  const out: number[] = [];
  for (const [from, to] of blocks) {
    if (out.length > 0 && from <= (out[out.length - 1] as number)) out[out.length - 1] = to;
    else out.push(from, to);
  }
  return out;
}

/**
 * Whether a heading drawer of `after` (`n`) is still under the heading that
 * owned it in `before` (`d`): the new heading line starts where the old one
 * maps to (a pure insertion at the old start may go either side of it; a range
 * replaced around it maps to that range). So a heading line removed on its own
 * (the drawer would pass to the heading above) or a heading inserted between a
 * heading and its drawer is refused, while the title, level, TODO keyword,
 * priority, tags and planning line stay editable (decision 22).
 */
function sameHeading(d: LockedDrawer, n: LockedDrawer, changes: ChangeSet): boolean {
  if (d.owner !== 'heading') return true;
  const lo = changes.mapPos(d.headingFrom, -1);
  const hi = changes.mapPos(d.headingFrom, 1);
  return n.headingFrom >= lo && n.headingFrom <= hi;
}

/**
 * Whether every drawer of `locked` (drawers of `before`) is still in `after`
 * (`before` changed by `changes`): at its mapped place, the same kind of
 * drawer, a heading drawer under its own heading, with the same locked lines
 * byte for byte. New drawers in `after` (an ID typed or pasted) are fine.
 */
function sameLock(
  before: Text,
  locked: readonly LockedDrawer[],
  changes: ChangeSet,
  after: Text,
): boolean {
  if (locked.length === 0) return true;
  const now = new Map(drawersOf(after).map((d) => [(d.lines[0] as Locked).from, d]));
  return locked.every((d) => {
    const n = now.get(changes.mapPos((d.lines[0] as Locked).from, 1));
    return (
      n !== undefined &&
      n.owner === d.owner &&
      sameHeading(d, n, changes) &&
      n.lines.length === d.lines.length &&
      n.lines.every((l, i) => {
        const old = d.lines[i] as Locked;
        // A line that ended the document may gain a line break (\n, or \r\n in
        // a CRLF file): its text must stay; otherwise its \r too.
        const same =
          old.to === old.textTo
            ? after.sliceString(l.from, l.textTo) === before.sliceString(old.from, old.textTo)
            : lineText(after, l) === lineText(before, old);
        return l.kind === old.kind && same;
      })
    );
  });
}

/**
 * The drawers `changes` must keep: all but heading drawers that one change
 * removes whole, from the start of the heading line to the end of the
 * `:END:` line's text (decision 22, option B). Changes are taken one by one:
 * two adjacent changes (the heading line, then the drawer) do not release it.
 */
function keptDrawers(drawers: readonly LockedDrawer[], changes: ChangeSet): LockedDrawer[] {
  const removed: [number, number][] = [];
  changes.iterChangedRanges((fromA, toA) => removed.push([fromA, toA]), true);
  return drawers.filter((d) => {
    if (d.owner !== 'heading') return true;
    const end = (d.lines.at(-1) as Locked).textTo;
    return !removed.some(([from, to]) => from <= d.headingFrom && to >= end);
  });
}

const lockFilter = EditorState.changeFilter.of((tr) => {
  if (!tr.docChanged || tr.annotation(REMOTE)) return true;
  const start = tr.startState.doc;
  const drawers = keptDrawers(drawersOf(start), tr.changes);
  const locked = drawers.flatMap((d) => d.lines);
  if (locked.length === 0) return true;
  const blocks = lockedBlocks(locked);
  const extended = blocks.map(() => false);
  // Protect the locked lines; when what is left of a change would glue a locked
  // line to the end of the line above, protect that line break too and retry.
  for (;;) {
    const ranges = flatRanges(blocks);
    const kept = filterChanges(tr.changes, ranges);
    // Nothing protected was touched: check the transaction's own document, so
    // the scan is cached for the state CodeMirror builds from it.
    const untouched = sameChanges(kept, tr.changes);
    const after = untouched ? tr.newDoc : kept.apply(start);
    if (sameLock(start, drawers, kept, after)) return untouched ? true : ranges;
    let retry = false;
    blocks.forEach((block, i) => {
      if (extended[i] || block[0] === 0) return;
      const pos = kept.mapPos(block[0], 1);
      if (!afterBreak(after, pos)) {
        block[0] -= 1;
        extended[i] = true;
        retry = true;
      }
    });
    if (!retry) return false;
  }
});

/** Whether `tr` leaves the locked lines of its start document as they were (or none were locked). */
function keepsLock(tr: Transaction): boolean {
  if (!tr.docChanged || tr.annotation(REMOTE)) return true;
  const start = tr.startState.doc;
  return sameLock(start, keptDrawers(drawersOf(start), tr.changes), tr.changes, tr.newDoc);
}

/**
 * `command` (undo, redo, ...) with the ID lock applied to what it dispatches:
 * when a resulting transaction would change the locked lines, nothing is
 * dispatched (the command still counts as handled).
 */
export function lockHistory(command: StateCommand): StateCommand {
  return ({ state, dispatch }) => {
    const out: Transaction[] = [];
    if (!command({ state, dispatch: (tr) => out.push(tr) })) return false;
    if (out.every(keepsLock)) for (const tr of out) dispatch(tr);
    return true;
  };
}

const HISTORY_COMMANDS: readonly StateCommand[] = [undo, redo, undoSelection, redoSelection];

/** A history command wrapped by `lockHistory`; any other command is a setup error. */
function lockedCommand(command: Command): Command {
  const known = HISTORY_COMMANDS.find((c) => (c as unknown) === command);
  if (!known) throw new Error('lockedHistoryKeymap: not a history command');
  return lockHistory(known);
}

/** `bindings` (`historyKeymap`) with every history command wrapped by `lockHistory`. */
export function lockedHistoryKeymap(bindings: readonly KeyBinding[]): KeyBinding[] {
  return bindings.map((b) => ({
    ...b,
    ...(b.run ? { run: lockedCommand(b.run) } : {}),
    ...(b.shift ? { shift: lockedCommand(b.shift) } : {}),
  }));
}

/** Native undo / redo (`beforeinput` historyUndo / historyRedo), ahead of `history()`'s own handler. */
const lockedHistoryInput = Prec.highest(
  EditorView.domEventHandlers({
    beforeinput(e, view) {
      const command =
        e.inputType === 'historyUndo' ? undo : e.inputType === 'historyRedo' ? redo : null;
      if (!command) return false;
      e.preventDefault();
      return lockHistory(command)(view);
    },
  }),
);

class IdLockedWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }
  override toDOM(): HTMLElement {
    const label = document.createElement('span');
    label.className = 'cm-org-id-lock-label';
    label.textContent = 'ID locked';
    label.title = 'The note ID cannot be edited';
    label.setAttribute('aria-label', 'ID locked, read-only');
    return label;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

const idLineMark = Decoration.line({ class: 'cm-org-id-locked' });
const idLabel = Decoration.widget({ widget: new IdLockedWidget(), side: 1 });

function lockDecorations(doc: Text): DecorationSet {
  // The label goes at the end of the ID's text (before its `\r` or `\r\n`); the
  // mark on the editor line that holds it (one editor line can hold several
  // lines split by a lone `\r`).
  const marked = new Set<number>();
  const ranges = lockedLinesOf(doc)
    .filter((l) => l.kind === 'id')
    .flatMap((l) => {
      const lineFrom = doc.lineAt(l.from).from;
      const label = idLabel.range(l.textTo);
      if (marked.has(lineFrom)) return [label];
      marked.add(lineFrom);
      return [idLineMark.range(lineFrom), label];
    });
  return Decoration.set(ranges, true);
}

const lockDecorationField = StateField.define<DecorationSet>({
  create: (state) => lockDecorations(state.doc),
  update: (deco, tr) => (tr.docChanged ? lockDecorations(tr.state.doc) : deco),
  provide: (field) => EditorView.decorations.from(field),
});

const lockTheme = EditorView.baseTheme({
  '.cm-org-id-locked': { color: 'var(--muted)' },
  '.cm-org-id-lock-label': {
    color: 'var(--muted)',
    fontSize: '0.8em',
    marginLeft: '1ch',
    userSelect: 'none',
  },
});

/**
 * A paste over a selection that covers the file drawer's `:END:` line (select
 * all, then paste) puts the pasted text just below the drawer, instead of
 * losing it (review decision 35, 2026-12-15). The rest of the selection is
 * deleted as usual: the lock keeps the locked lines, other properties in the
 * drawer go. Null when a plain paste already keeps the text (the ordinary
 * paste then runs), when there is no file drawer or the selection does not
 * cover its `:END:` line, or when the lock would still drop the text.
 */
export function pasteBelowDrawer(state: EditorState, text: string): TransactionSpec | null {
  if (!text || state.selection.ranges.length !== 1) return null;
  const { from, to } = state.selection.main;
  const plain = state.update({ changes: { from, to, insert: text } });
  if (plain.newDoc.eq(state.doc.replace(from, to, state.toText(text)))) return null;
  const file = drawersOf(state.doc).find((d) => d.owner === 'file');
  if (!file) return null;
  const props = file.lines[0] as Locked;
  const end = file.lines.at(-1) as Locked;
  if (from > end.from || to < end.textTo) return null;
  // Right after the `:END:` line's break; when it has none in the selection
  // (the drawer ends the file), after its text with a break like the drawer's.
  const below = end.to > end.textTo && end.to <= to;
  const at = below ? end.to : end.textTo;
  const insert = below ? text : (state.doc.sliceString(props.textTo, props.to) || '\n') + text;
  const changes = [...(from < end.from ? [{ from, to: end.from }] : []), { from: at, to, insert }];
  const spec: TransactionSpec = {
    changes,
    // In the document as if nothing were locked; the lock maps it onto what it keeps.
    selection: EditorSelection.cursor(from + (at - end.from) + insert.length),
    userEvent: 'input.paste',
    scrollIntoView: true,
  };
  const tail = state.doc.sliceString(to);
  const tr = state.update(spec);
  const done = tr.newDoc.sliceString(tr.newDoc.length - tail.length - insert.length);
  return done === insert + tail ? spec : null;
}

/** Native paste (keyboard, menu, iOS callout) goes through `pasteBelowDrawer` first. */
const pasteBelow = Prec.highest(
  EditorView.domEventHandlers({
    paste(e, view) {
      if (view.state.readOnly) return false;
      const text = e.clipboardData?.getData('text/plain');
      const spec = text ? pasteBelowDrawer(view.state, text) : null;
      if (!spec) return false;
      e.preventDefault();
      view.dispatch(spec);
      return true;
    },
  }),
);

/**
 * The ID lock: change filter, native undo / redo guard, paste below the file
 * drawer, muted ID lines and their "ID locked" label. Key bindings for history
 * commands go through `lockedHistoryKeymap`.
 */
export function idLock(): Extension {
  return [lockFilter, lockedHistoryInput, pasteBelow, lockDecorationField, lockTheme];
}

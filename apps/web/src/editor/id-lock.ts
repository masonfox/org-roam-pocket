/**
 * Task 6.2: the file-level `:ID:` is locked (specs/note-editor "ID is locked").
 *
 * The file-level property drawer is found with the indexer's own rules
 * (`findFileIdDrawer` from packages/org). Its `:PROPERTIES:` line, its `:ID:`
 * line(s) and its `:END:` line, each with its line break, are protected by an
 * `EditorState.changeFilter`: CodeMirror drops the parts of a change inside
 * them and keeps the rest. Other properties in the drawer stay editable;
 * heading-level IDs are not locked.
 *
 * Two refinements keep the ID intact where range filtering alone cannot:
 * - the line break just before the `:PROPERTIES:` line and before each other
 *   protected line is protected too, so a deletion that ends at a protected
 *   line cannot glue it to the line above;
 * - after filtering, the resulting document must still have the same locked
 *   lines, byte for byte, as its file-level drawer; otherwise the whole
 *   transaction is refused (for example text typed in front of a
 *   `:PROPERTIES:` line at the very start of the file, or a prose line
 *   inserted above the drawer, which would stop it being file-level).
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
import { findFileIdDrawer } from '@org-roam-pocket/org';
import { redo, redoSelection, undo, undoSelection } from '@codemirror/commands';
import { Annotation, EditorState, Prec, StateField } from '@codemirror/state';
import type { ChangeSet, Extension, StateCommand, Text, Transaction } from '@codemirror/state';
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

function lockedLinesOf(doc: Text): Locked[] {
  return lockFromLines(orgLines(textLines(doc), doc.length));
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

function sameLock(before: Text, locked: readonly Locked[], after: Text): boolean {
  const now = lockedLinesOf(after);
  return (
    now.length === locked.length &&
    now.every(
      (l, i) =>
        l.kind === (locked[i] as Locked).kind &&
        lineText(after, l) === lineText(before, locked[i] as Locked),
    )
  );
}

const lockFilter = EditorState.changeFilter.of((tr) => {
  if (!tr.docChanged || tr.annotation(REMOTE)) return true;
  const start = tr.startState.doc;
  const locked = lockedLinesOf(start);
  if (locked.length === 0) return true;
  const blocks = lockedBlocks(locked);
  const extended = blocks.map(() => false);
  // Protect the locked lines; when what is left of a change would glue a locked
  // line to the end of the line above, protect that line break too and retry.
  for (;;) {
    const ranges = flatRanges(blocks);
    const kept = filterChanges(tr.changes, ranges);
    const after = kept.apply(start);
    if (sameLock(start, locked, after)) return ranges;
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
  const locked = lockedLinesOf(start);
  return locked.length === 0 || sameLock(start, locked, tr.newDoc);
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
 * The ID lock: change filter, native undo / redo guard, muted ID line and its
 * "ID locked" label. Key bindings for history commands go through `lockedHistoryKeymap`.
 */
export function idLock(): Extension {
  return [lockFilter, lockedHistoryInput, lockDecorationField, lockTheme];
}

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
 * bypass the lock. Lines may end in `\r\n`: the editor splits lines on `\n`
 * only, so a trailing `\r` is part of the line text and is accepted here.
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

const HEADING_LINE_RE = /^\*+ /u;

/**
 * Locked lines from the document's leading lines (stopping at the first
 * heading: a file-level drawer always comes before it).
 */
function lockFromLines(lines: Iterable<string>, docLength: number): LockedLine[] {
  const texts: string[] = [];
  const starts: number[] = [];
  let pos = 0;
  for (const line of lines) {
    if (HEADING_LINE_RE.test(line)) break;
    starts.push(pos);
    texts.push(line.endsWith('\r') ? line.slice(0, -1) : line);
    pos += line.length + 1;
  }
  const drawer = findFileIdDrawer(texts);
  if (!drawer) return [];
  const lineRange = (i: number, kind: LockedLine['kind']): LockedLine => {
    const from = starts[i] as number;
    const next = starts[i + 1];
    return { from, to: next ?? Math.min(docLength, pos), kind };
  };
  // After the last collected line, `pos` is the next line's start (a heading) or
  // the document length + 1 (no line break after the last line).
  return [
    lineRange(drawer.start, 'properties'),
    ...drawer.idLines.map((i) => lineRange(i, 'id')),
    lineRange(drawer.end, 'end'),
  ];
}

/** The file-level `:PROPERTIES:`, `:ID:` and `:END:` lines of `doc` (empty when the file has no file-level ID). */
export function fileIdLockRanges(doc: string): LockedLine[] {
  return lockFromLines(doc.split('\n'), doc.length);
}

function* textLines(doc: Text): Generator<string> {
  for (const it = doc.iterLines(); !it.next().done;) yield it.value;
}

function lockedLinesOf(doc: Text): LockedLine[] {
  return lockFromLines(textLines(doc), doc.length);
}

/** A line's text without its line break. */
function lineText(doc: Text, l: LockedLine): string {
  const to = l.to > l.from && doc.sliceString(l.to - 1, l.to) === '\n' ? l.to - 1 : l.to;
  return doc.sliceString(l.from, to);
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

function sameLock(before: Text, locked: readonly LockedLine[], after: Text): boolean {
  const now = lockedLinesOf(after);
  return (
    now.length === locked.length &&
    now.every(
      (l, i) =>
        l.kind === (locked[i] as LockedLine).kind &&
        lineText(after, l) === lineText(before, locked[i] as LockedLine),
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
      if (after.sliceString(pos - 1, pos) !== '\n') {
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
  const ranges = lockedLinesOf(doc)
    .filter((l) => l.kind === 'id')
    .flatMap((l) => {
      const line = doc.lineAt(l.from);
      return [idLineMark.range(line.from), idLabel.range(line.to)];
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

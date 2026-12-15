/**
 * A `\r\n` line ending stays whole (AC17, specs/note-editor "Untouched text is
 * byte-identical"). The editor splits lines on `\n` only, so the `\r` of a
 * CRLF ending is an invisible last character of its line and the position
 * between it and the `\n` (a "split point") is reachable. Nothing typed or
 * deleted may separate the two:
 *
 * - a cursor or selection end at a split point is placed before the `\r`; a
 *   cursor moved one step forward from before the `\r` goes on to the next
 *   line instead (so arrow keys cross the ending in one step);
 * - an insertion at a split point goes before the `\r`;
 * - Backspace from a split point deletes the character before the `\r`;
 * - a deletion that removes only the `\r` or only the `\n` of an ending
 *   removes both (the lines are joined); a replaced range that ends at a split
 *   point keeps the ending.
 *
 * `REMOTE` transactions (server text) are untouched. An adjusted transaction
 * is built again with filtering on, so the ID lock still applies to it.
 */
import {
  Annotation,
  ChangeSet,
  EditorSelection,
  EditorState,
  StateEffect,
  findClusterBreak,
} from '@codemirror/state';
import type { ChangeSpec, Extension, Text, Transaction, TransactionSpec } from '@codemirror/state';
import {
  cursorLineBoundaryForward,
  cursorLineBoundaryRight,
  cursorLineEnd,
  selectLineBoundaryForward,
  selectLineBoundaryRight,
  selectLineEnd,
} from '@codemirror/commands';
import type { Command, KeyBinding } from '@codemirror/view';
import { REMOTE } from './id-lock';

/** Marks a transaction this filter has already adjusted. */
const ADJUSTED = Annotation.define<boolean>();

/** Whether `pos` lies between the `\r` and the `\n` of a CRLF ending. */
export function isSplitPoint(doc: Text, pos: number): boolean {
  return pos > 0 && pos < doc.length && doc.sliceString(pos - 1, pos + 1) === '\r\n';
}

/** Set while a move-to-line-end command runs: its cursor stays on its line. */
let lineEndMoves = 0;

const LINE_END_COMMANDS: readonly Command[] = [
  cursorLineBoundaryForward,
  cursorLineBoundaryRight,
  cursorLineEnd,
  selectLineBoundaryForward,
  selectLineBoundaryRight,
  selectLineEnd,
];

function lineEndMove(command: Command): Command {
  if (!LINE_END_COMMANDS.includes(command)) return command;
  return (view) => {
    lineEndMoves++;
    try {
      return command(view);
    } finally {
      lineEndMoves--;
    }
  };
}

/**
 * `bindings` (for example `defaultKeymap`) with the move-to-line-end commands
 * marked, so End at the end of a CRLF line does not go on to the next line.
 */
export function crlfKeymap(bindings: readonly KeyBinding[]): KeyBinding[] {
  return bindings.map((b) => ({
    ...b,
    ...(b.run ? { run: lineEndMove(b.run) } : {}),
    ...(b.shift ? { shift: lineEndMove(b.shift) } : {}),
  }));
}

/** The start of the line break before `pos` (a line start), or null at the document start. */
function breakBefore(doc: Text, pos: number): number | null {
  if (pos === 0) return null;
  return pos >= 2 && doc.sliceString(pos - 2, pos) === '\r\n' ? pos - 2 : pos - 1;
}

/** Backspace with the cursor at split point `at`: what to delete instead of the `\r`. */
function backspaceBeforeCr(doc: Text, at: number): ChangeSpec | null {
  const cr = at - 1;
  const line = doc.lineAt(cr);
  if (cr > line.from) {
    return { from: line.from + findClusterBreak(line.text, cr - line.from, false), to: cr };
  }
  // A lone `\r` at the start of its editor line: join with the line above.
  const from = breakBefore(doc, cr);
  return from === null ? null : { from, to: cr };
}

/** The changes of `tr` with every CRLF ending kept whole, or null when nothing needs adjusting. */
function adjustChanges(tr: Transaction): ChangeSpec[] | null {
  const doc = tr.startState.doc;
  const backspace =
    tr.isUserEvent('delete.backward') &&
    tr.startState.selection.ranges.some((r) => r.empty && isSplitPoint(doc, r.head));
  const out: ChangeSpec[] = [];
  let adjusted = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    let from = fromA;
    let to = toA;
    if (from === to) {
      if (isSplitPoint(doc, from)) from = to = from - 1;
    } else if (
      backspace &&
      inserted.length === 0 &&
      to === from + 1 &&
      isSplitPoint(doc, to) &&
      tr.startState.selection.ranges.some((r) => r.empty && r.head === to)
    ) {
      const instead = backspaceBeforeCr(doc, to);
      adjusted = true;
      if (instead) out.push(instead);
      return;
    } else {
      if (isSplitPoint(doc, to)) {
        // Only the `\r` removed: remove the `\n` too (join). A longer range
        // that ends after the `\r` (for example a selection to the line end
        // that is replaced): keep the ending.
        to = from === to - 1 && inserted.length === 0 ? to + 1 : to - 1;
      }
      if (isSplitPoint(doc, from)) from -= 1; // the `\n` removed: remove the `\r` too
    }
    if (from !== fromA || to !== toA) adjusted = true;
    if (from < to || inserted.length > 0) out.push({ from, to, insert: inserted });
  });
  return adjusted ? out : null;
}

/** `sel` with every end at a split point of `doc` moved off it. */
function settleSelection(
  doc: Text,
  sel: EditorSelection,
  before: EditorSelection | null,
): EditorSelection {
  let changed = false;
  const ranges = sel.ranges.map((r, i) => {
    let { anchor, head } = r;
    if (isSplitPoint(doc, head)) {
      const old = before?.ranges[i];
      // The same range moved one step forward from before the `\r` (not by a
      // move-to-line-end key, see `crlfKeymap`): on to the next line.
      // Anything else: back before the `\r`.
      const stepForward =
        old !== undefined &&
        old.head === head - 1 &&
        (r.empty ? old.empty : old.anchor === r.anchor) &&
        lineEndMoves === 0;
      head = stepForward ? head + 1 : head - 1;
    }
    if (isSplitPoint(doc, anchor)) anchor = r.empty ? head : anchor - 1;
    if (anchor === r.anchor && head === r.head) return r;
    changed = true;
    return anchor === head ? EditorSelection.cursor(head) : EditorSelection.range(anchor, head);
  });
  return changed ? EditorSelection.create(ranges, sel.mainIndex) : sel;
}

/** The transaction's annotations (internal field, read the way `EditorState.update` reads a spec). */
function annotationsOf(tr: Transaction): readonly Annotation<unknown>[] {
  return (tr as unknown as { annotations: readonly Annotation<unknown>[] }).annotations;
}

const crlfFilter = EditorState.transactionFilter.of((tr) => {
  if (tr.annotation(REMOTE) || tr.annotation(ADJUSTED)) return tr;
  const changes = tr.docChanged ? adjustChanges(tr) : null;
  if (!changes) {
    const pointer = tr.isUserEvent('select.pointer');
    const before = tr.docChanged || pointer ? null : tr.startState.selection;
    const sel = settleSelection(tr.newDoc, tr.newSelection, before);
    if (sel === tr.newSelection) return tr;
    return [tr, { selection: sel, sequential: true }] as TransactionSpec[];
  }
  const set = ChangeSet.of(changes, tr.startState.doc.length);
  const back = tr.changes.invertedDesc;
  const newDoc = set.apply(tr.startState.doc);
  const selection = settleSelection(newDoc, tr.newSelection.map(back).map(set), null);
  // Built again with filters on: the ID lock judges the adjusted change. If the
  // lock keeps only part of it (which could split an ending again), nothing
  // happens.
  const out = tr.startState.update({
    changes: set,
    selection,
    effects: StateEffect.mapEffects(StateEffect.mapEffects(tr.effects, back), set),
    annotations: [...annotationsOf(tr), ADJUSTED.of(true)],
    scrollIntoView: tr.scrollIntoView,
  });
  return JSON.stringify(out.changes.toJSON()) === JSON.stringify(set.toJSON()) ? out : {};
});

/** Keeps every `\r\n` line ending whole while editing. */
export function crlfLineBreaks(): Extension {
  return crlfFilter;
}

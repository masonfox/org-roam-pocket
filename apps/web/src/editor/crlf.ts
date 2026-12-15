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
 *   point keeps the ending;
 * - line moves, line copies and Ctrl-T (`crlfKeymap`) work on whole endings,
 *   and change nothing if the ID lock would keep only part of them.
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
  copyLineDown,
  copyLineUp,
  cursorLineBoundaryForward,
  cursorLineBoundaryRight,
  cursorLineEnd,
  moveLineDown,
  moveLineUp,
  selectLineBoundaryForward,
  selectLineBoundaryRight,
  selectLineEnd,
  transposeChars,
} from '@codemirror/commands';
import type { Line, SelectionRange, StateCommand } from '@codemirror/state';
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

// --- line and character moves on whole line endings ---------------------------

/** A line as content plus its ending (`\r\n`, `\n`, or none for the last line). */
interface WholeLine {
  from: number;
  /** End of the content: before the `\r` of a CRLF ending. */
  contentEnd: number;
  /** After the ending (the next line's start), or the document end. */
  end: number;
}

function wholeLine(doc: Text, line: Line): WholeLine {
  const last = line.to === doc.length;
  const crlf = !last && line.to > line.from && doc.sliceString(line.to - 1, line.to) === '\r';
  return {
    from: line.from,
    contentEnd: crlf ? line.to - 1 : line.to,
    end: last ? line.to : line.to + 1,
  };
}

/** The ending a copy or move of the (unterminated) last line takes: the one before it. */
function lastEnding(doc: Text): string {
  const last = doc.line(doc.lines);
  if (last.from === 0) return '\n';
  const prev = wholeLine(doc, doc.lineAt(last.from - 1));
  return doc.sliceString(prev.contentEnd, prev.end);
}

/** The selected lines, adjacent ones merged (as CodeMirror's own line commands do). */
function lineBlocks(state: EditorState) {
  const doc = state.doc;
  const blocks: { first: WholeLine; last: WholeLine; ranges: SelectionRange[] }[] = [];
  let upto = -1;
  for (const range of state.selection.ranges) {
    const startLine = doc.lineAt(range.from);
    let endLine = doc.lineAt(range.to);
    if (!range.empty && range.to === endLine.from) endLine = doc.lineAt(range.to - 1);
    const prev = blocks[blocks.length - 1];
    if (prev && upto >= startLine.number) {
      prev.last = wholeLine(doc, endLine);
      prev.ranges.push(range);
    } else {
      blocks.push({
        first: wholeLine(doc, startLine),
        last: wholeLine(doc, endLine),
        ranges: [range],
      });
    }
    upto = endLine.number + 1;
  }
  return blocks;
}

/**
 * Dispatches `spec` with the `intended` changes only if the filters (the ID
 * lock above all) keep all of them, as CodeMirror's own line commands leave
 * the document unchanged when the lock refuses them: a line move kept only in
 * part would drop or duplicate a line. Returns true either way (the key is
 * taken).
 */
function dispatchWhole(
  state: EditorState,
  dispatch: (tr: Transaction) => void,
  intended: ChangeSet,
  spec: TransactionSpec,
): boolean {
  const tr = state.update({ ...spec, changes: intended });
  if (JSON.stringify(tr.changes.toJSON()) === JSON.stringify(intended.toJSON())) dispatch(tr);
  return true;
}

/**
 * Alt-Up / Alt-Down: the selected lines swap with the line above or below,
 * each line keeping its own ending; only the document's last line, which has
 * none, swaps endings with the line that takes its place. No change touches a
 * position between a `\r` and its `\n`.
 */
function moveLines(forward: boolean): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const doc = state.doc;
    const changes: ChangeSpec[] = [];
    const ranges: SelectionRange[] = [];
    for (const { first, last, ranges: rs } of lineBlocks(state)) {
      // Nothing past the last line (a final empty line still counts as a line).
      if (forward ? last.contentEnd === doc.length : first.from === 0) continue;
      let shift: number;
      let clampTo = Infinity;
      if (forward) {
        const next = wholeLine(doc, doc.lineAt(last.end));
        if (next.end > next.contentEnd) {
          const moved = doc.sliceString(next.from, next.end);
          changes.push({ from: first.from, insert: moved }, { from: next.from, to: next.end });
          shift = moved.length;
        } else {
          // The next line is the last: it takes this block's last ending.
          const insert =
            doc.sliceString(next.from, next.end) + doc.sliceString(last.contentEnd, last.end);
          changes.push({ from: first.from, insert }, { from: last.contentEnd, to: next.end });
          shift = insert.length;
          clampTo = last.contentEnd;
        }
      } else {
        const prev = wholeLine(doc, doc.lineAt(first.from - 1));
        const moved = doc.sliceString(prev.from, prev.end);
        changes.push({ from: prev.from, to: prev.end });
        if (last.end > last.contentEnd) changes.push({ from: last.end, insert: moved });
        else {
          // This block holds the last line: the moved line becomes the last.
          const ending = doc.sliceString(prev.contentEnd, prev.end);
          changes.push({
            from: last.end,
            insert: ending + doc.sliceString(prev.from, prev.contentEnd),
          });
        }
        shift = -moved.length;
      }
      const at = (pos: number) => Math.min(pos, clampTo) + shift;
      for (const r of rs) ranges.push(EditorSelection.range(at(r.anchor), at(r.head)));
    }
    if (changes.length === 0) return false;
    return dispatchWhole(state, dispatch, state.changes(changes), {
      selection: EditorSelection.create(ranges, state.selection.mainIndex),
      scrollIntoView: true,
      userEvent: 'move.line',
    });
  };
}

/**
 * Shift-Alt-Up / Shift-Alt-Down: a copy of the selected lines with their own
 * endings, the selection in the top copy (up) or the bottom one (down). A
 * copy of the last line gets the ending of the line before it.
 */
function copyLines(forward: boolean): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const doc = state.doc;
    const changes: ChangeSpec[] = lineBlocks(state).map(({ first, last }) => {
      // Where CodeMirror puts it: before the block (down) or after its last
      // line's content, before the ending (up), so the selection maps the same.
      const content = doc.sliceString(first.from, last.contentEnd);
      const ending =
        last.end > last.contentEnd ? doc.sliceString(last.contentEnd, last.end) : lastEnding(doc);
      return forward
        ? { from: first.from, insert: content + ending }
        : { from: last.contentEnd, insert: ending + content };
    });
    const set = state.changes(changes);
    return dispatchWhole(state, dispatch, set, {
      selection: state.selection.map(set, forward ? 1 : -1),
      scrollIntoView: true,
      userEvent: 'input.copyline',
    });
  };
}

/**
 * Ctrl-T (macOS): as CodeMirror's, with a CRLF ending as one character. At
 * the end of a CRLF line the two characters before the cursor swap (nothing
 * happens with fewer); at the start of a line after a CRLF ending, the first
 * character moves before the whole ending.
 */
const crlfTransposeChars: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const doc = state.doc;
  // A key taken at a CRLF ending with nothing to swap: no browser fallback.
  let consumed = false;
  const changes = state.changeByRange((range) => {
    if (!range.empty || range.from === 0 || range.from === doc.length) return { range };
    const pos = range.from;
    const line = doc.lineAt(pos);
    const whole = wholeLine(doc, line);
    const cluster = (at: number, forward: boolean) =>
      line.from + findClusterBreak(line.text, at - line.from, forward);
    if (pos === whole.contentEnd && whole.end - whole.contentEnd === 2) {
      const a = pos === line.from ? pos : cluster(pos, false);
      if (a === line.from) {
        consumed = true;
        return { range };
      }
      const b = cluster(a, false);
      return {
        changes: { from: b, to: pos, insert: doc.sliceString(a, pos) + doc.sliceString(b, a) },
        range: EditorSelection.cursor(pos),
      };
    }
    if (pos === line.from && isSplitPoint(doc, pos - 1)) {
      const to = cluster(pos, true);
      return {
        changes: { from: pos - 2, to, insert: doc.sliceString(pos, to) + '\r\n' },
        range: EditorSelection.cursor(to),
      };
    }
    // CodeMirror's own transposition.
    const from = pos === line.from ? pos - 1 : cluster(pos, false);
    const to = pos === line.to ? pos + 1 : cluster(pos, true);
    return {
      changes: { from, to, insert: doc.sliceString(pos, to) + doc.sliceString(from, pos) },
      range: EditorSelection.cursor(to),
    };
  });
  if (changes.changes.empty) return consumed;
  return dispatchWhole(state, dispatch, changes.changes, {
    selection: changes.selection,
    effects: changes.effects,
    scrollIntoView: true,
    userEvent: 'move.character',
  });
};

/** CodeMirror's commands that would split a CRLF ending, and what runs instead. */
const CRLF_COMMANDS = new Map<Command, Command>([
  [moveLineUp, moveLines(false)],
  [moveLineDown, moveLines(true)],
  [copyLineUp, copyLines(false)],
  [copyLineDown, copyLines(true)],
  [transposeChars, crlfTransposeChars],
]);

function crlfCommand(command: Command): Command {
  return lineEndMove(CRLF_COMMANDS.get(command) ?? command);
}

/**
 * `bindings` (for example `defaultKeymap`) with the move-to-line-end commands
 * marked, so End at the end of a CRLF line does not go on to the next line,
 * and the line move, line copy and transpose commands replaced by ones that
 * keep CRLF endings whole.
 */
export function crlfKeymap(bindings: readonly KeyBinding[]): KeyBinding[] {
  return bindings.map((b) => ({
    ...b,
    ...(b.run ? { run: crlfCommand(b.run) } : {}),
    ...(b.shift ? { shift: crlfCommand(b.shift) } : {}),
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

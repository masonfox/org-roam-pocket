/**
 * @vitest-environment jsdom
 */
import {
  cursorCharLeft,
  cursorCharRight,
  cursorLineBoundaryForward,
  cursorLineEnd,
  deleteCharBackward,
  deleteCharForward,
  insertNewlineAndIndent,
  selectAll,
  selectLineBoundaryForward,
  undo,
} from '@codemirror/commands';
import { EditorState, Transaction, type Extension } from '@codemirror/state';
import { EditorView, keymap, runScopeHandlers } from '@codemirror/view';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { crlfKeymap, isSplitPoint } from './crlf';
import { REMOTE } from './id-lock';
import { editorExtensions } from './setup';

// jsdom has no layout: line-boundary moves with line wrapping ask for client rects.
beforeAll(() => {
  const empty = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
  Range.prototype.getClientRects ??= empty;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
});

const views: EditorView[] = [];
afterEach(() => {
  for (const v of views.splice(0)) {
    v.dom.parentElement?.remove();
    v.destroy();
  }
});

/** cursorLineEnd on F2, through crlfKeymap as the app's End key is. */
const F2_LINE_END = keymap.of(crlfKeymap([{ key: 'F2', run: cursorLineEnd }]));

function makeView(doc: string, cursor = 0, extra: Extension = []): EditorView {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const view = new EditorView({
    // EditorState.create is not filtered: the cursor may start at a split point.
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: editorExtensions({ extra }),
    }),
    parent,
  });
  views.push(view);
  return view;
}

const text = (v: EditorView) => v.state.doc.toString();
const head = (v: EditorView) => v.state.selection.main.head;

function typeText(v: EditorView, s: string): void {
  v.dispatch(v.state.replaceSelection(s), { userEvent: 'input.type' });
}

function key(v: EditorView, k: string): boolean {
  return runScopeHandlers(v, new KeyboardEvent('keydown', { key: k }), 'editor');
}

const DOC = 'abc\r\nxyz\r\n\r\nlast';
const B = 4; // between the first \r and \n

describe('CRLF endings stay whole', () => {
  it('a cursor at a split point is placed before the \\r', () => {
    const v = makeView(DOC);
    v.dispatch({ selection: { anchor: B } });
    expect(head(v)).toBe(B - 1);
    v.dispatch({ selection: { anchor: 1, head: B } });
    expect(v.state.selection.main).toMatchObject({ anchor: 1, head: B - 1 });
    v.dispatch({ selection: { anchor: B, head: 1 } });
    expect(v.state.selection.main).toMatchObject({ anchor: B - 1, head: 1 });
  });

  it('End (key, cursorLineEnd, cursorLineBoundaryForward) then typing puts text before the \\r', () => {
    for (const run of [cursorLineEnd, cursorLineBoundaryForward]) {
      const v = makeView(DOC);
      run(v);
      expect(head(v)).toBe(B - 1);
      typeText(v, 'Z');
      expect(text(v)).toBe('abcZ\r\nxyz\r\n\r\nlast');
    }
    // The End key goes before the \r.
    const k = makeView(DOC);
    expect(key(k, 'End')).toBe(true);
    expect(head(k)).toBe(B - 1);
    typeText(k, 'Z');
    expect(text(k)).toBe('abcZ\r\nxyz\r\n\r\nlast');
    // A move-to-line-end key pressed again at the end of the line stays on the
    // line (jsdom has no layout, so cursorLineEnd stands in for End here).
    const e = makeView(DOC, 0, F2_LINE_END);
    expect(key(e, 'F2')).toBe(true);
    expect(head(e)).toBe(B - 1);
    expect(key(e, 'F2')).toBe(true);
    expect(head(e)).toBe(B - 1);
    // Shift-End selects to before the \r; typing replaces and keeps the ending.
    const v = makeView(DOC, 1);
    selectLineBoundaryForward(v);
    expect(v.state.selection.main).toMatchObject({ anchor: 1, head: B - 1 });
    typeText(v, 'Q');
    expect(text(v)).toBe('aQ\r\nxyz\r\n\r\nlast');
  });

  it('an insertion at a split point goes before the \\r', () => {
    const v = makeView(DOC, B);
    typeText(v, 'Z');
    expect(text(v)).toBe('abcZ\r\nxyz\r\n\r\nlast');
    expect(head(v)).toBe(B);
    v.dispatch({ changes: { from: B, insert: 'P' }, userEvent: 'input.paste' });
    expect(text(v)).toBe('abcZP\r\nxyz\r\n\r\nlast');
    // Enter at a split point: the new line break goes before the \r.
    const w = makeView(DOC, B);
    insertNewlineAndIndent(w);
    expect(text(w)).toBe('abc\n\r\nxyz\r\n\r\nlast');
  });

  it('Backspace at a split point deletes the character before the \\r', () => {
    const v = makeView(DOC, B);
    deleteCharBackward(v);
    expect(text(v)).toBe('ab\r\nxyz\r\n\r\nlast');
    expect(head(v)).toBe(2);
    // On an empty CRLF line: the line is joined to the one above.
    const empty = DOC.indexOf('\r\n\r\n') + 3;
    const w = makeView(DOC, empty);
    deleteCharBackward(w);
    expect(text(w)).toBe('abc\r\nxyz\r\nlast');
  });

  it('a deletion of only the \\r or only the \\n removes the whole ending', () => {
    // Delete at the end of the line (before the \r): the lines are joined.
    const v = makeView(DOC, B - 1);
    deleteCharForward(v);
    expect(text(v)).toBe('abcxyz\r\n\r\nlast');
    expect(head(v)).toBe(B - 1);
    // Delete with the cursor at a split point.
    const w = makeView(DOC, B);
    deleteCharForward(w);
    expect(text(w)).toBe('abcxyz\r\n\r\nlast');
    // Backspace at the start of the next line.
    const x = makeView(DOC, B + 1);
    deleteCharBackward(x);
    expect(text(x)).toBe('abcxyz\r\n\r\nlast');
    expect(head(x)).toBe(B - 1);
    // A raw change of only the \n, or only the \r.
    const y = makeView(DOC);
    y.dispatch({ changes: { from: B, to: B + 1 } });
    expect(text(y)).toBe('abcxyz\r\n\r\nlast');
    y.dispatch({ changes: { from: 6, to: 7 } });
    expect(text(y)).toBe('abcxyz\r\nlast');
  });

  it('arrow keys cross an ending in one step', () => {
    const v = makeView(DOC, B - 1);
    cursorCharRight(v);
    expect(head(v)).toBe(B + 1);
    cursorCharLeft(v);
    expect(head(v)).toBe(B - 1);
    cursorCharLeft(v);
    expect(head(v)).toBe(B - 2);
  });

  it('paste over a range to the line end keeps the ending; undo restores exact bytes', () => {
    const v = makeView(DOC);
    v.dispatch({
      changes: { from: 1, to: B, insert: 'P' },
      selection: { anchor: 2 },
      userEvent: 'input.paste',
    });
    expect(text(v)).toBe('aP\r\nxyz\r\n\r\nlast');
    undo(v);
    expect(text(v)).toBe(DOC);
    // Join, then undo.
    const w = makeView(DOC, B - 1);
    deleteCharForward(w);
    undo(w);
    expect(text(w)).toBe(DOC);
  });

  it('a mixed file: LF and lone-CR endings are left as they are', () => {
    const mixed = 'one\ntwo\r\nthree\rfour';
    const v = makeView(mixed, 3);
    deleteCharForward(v);
    expect(text(v)).toBe('onetwo\r\nthree\rfour');
    const w = makeView(mixed, mixed.indexOf('\rfour') + 1);
    deleteCharBackward(w);
    expect(text(w)).toBe('one\ntwo\r\nthreefour');
    const x = makeView(mixed, 7, F2_LINE_END);
    key(x, 'F2');
    typeText(x, 'Z');
    expect(text(x)).toBe('one\ntwoZ\r\nthree\rfour');
  });

  it('REMOTE transactions are untouched', () => {
    const v = makeView(DOC);
    v.dispatch({
      changes: { from: B, insert: 'R' },
      annotations: [REMOTE.of(true), Transaction.addToHistory.of(false)],
    });
    expect(text(v)).toBe('abc\rR\nxyz\r\n\r\nlast');
  });

  it('the ID lock still applies to an adjusted change', () => {
    const doc = ':PROPERTIES:\r\n:ID: abc-1\r\n:END:\r\nBody\r\n';
    const idEnd = doc.indexOf('\r\n:END:');
    // Delete at the end of the ID line would join it with :END:: refused.
    const v = makeView(doc, idEnd);
    deleteCharForward(v);
    expect(text(v)).toBe(doc);
    // Typing at the ID line's split point would go into the ID: refused.
    const w = makeView(doc, idEnd + 1);
    typeText(w, 'x');
    expect(text(w)).toBe(doc);
    // The body stays editable.
    const body = doc.indexOf('Body') + 4;
    const x = makeView(doc, body + 1);
    typeText(x, '!');
    expect(text(x)).toBe(doc.replace('Body', 'Body!'));
    expect(isSplitPoint(x.state.doc, head(x))).toBe(false);
    // Select all and delete, Delete at the end of a comment above the drawer:
    // the locked lines stay with whole endings.
    const s = makeView(`# c\r\n${doc}`);
    selectAll(s);
    deleteCharBackward(s);
    expect(text(s)).toBe(':PROPERTIES:\r\n:ID: abc-1\r\n:END:\r\n');
    const c = makeView(`# c\r\n${doc}`, 3);
    deleteCharForward(c);
    expect(text(c)).toBe(`# c\r\n${doc}`);
  });

  it('isSplitPoint', () => {
    const v = makeView(DOC);
    expect([0, 3, 4, 5, 9].map((p) => isSplitPoint(v.state.doc, p))).toEqual([
      false,
      false,
      true,
      false,
      true,
    ]);
  });
});

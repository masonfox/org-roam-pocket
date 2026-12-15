/**
 * @vitest-environment jsdom
 */
import {
  copyLineDown,
  copyLineUp,
  cursorCharLeft,
  cursorCharRight,
  cursorLineBoundaryForward,
  cursorLineEnd,
  deleteCharBackward,
  defaultKeymap,
  deleteCharForward,
  insertNewlineAndIndent,
  moveLineDown,
  moveLineUp,
  selectAll,
  selectLineBoundaryForward,
  transposeChars,
  undo,
} from '@codemirror/commands';
import { EditorSelection, EditorState, Transaction, type Extension } from '@codemirror/state';
import { EditorView, keymap, runScopeHandlers } from '@codemirror/view';
import type { Command } from '@codemirror/view';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { crlfKeymap, crlfLineBreaks, isSplitPoint } from './crlf';
import { REMOTE, idLock } from './id-lock';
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

describe('line moves, line copies and transpose keep CRLF endings whole', () => {
  /** Presses `k` with modifiers through the app's keymap; returns the text and selection. */
  function press(doc: string, anchor: number, k: string, mods: KeyboardEventInit, head = anchor) {
    const v = makeView(doc);
    v.dispatch({ selection: { anchor, head } });
    expect(runScopeHandlers(v, new KeyboardEvent('keydown', { key: k, ...mods }), 'editor')).toBe(
      true,
    );
    const { anchor: a, head: h } = v.state.selection.main;
    return [text(v), a, h];
  }
  const up = { altKey: true };
  const copy = { altKey: true, shiftKey: true };
  const CRLF = 'abc\r\ndef\r\nghi';

  it('Alt-Up / Alt-Down on a CRLF file, the last line included', () => {
    expect(press(CRLF, 6, 'ArrowUp', up)).toEqual(['def\r\nabc\r\nghi', 1, 1]);
    expect(press(CRLF, 11, 'ArrowUp', up)).toEqual(['abc\r\nghi\r\ndef', 6, 6]);
    expect(press(CRLF, 1, 'ArrowDown', up)).toEqual(['def\r\nabc\r\nghi', 6, 6]);
    expect(press(CRLF, 6, 'ArrowDown', up)).toEqual(['abc\r\nghi\r\ndef', 11, 11]);
    // A selection of the whole first line, ending included.
    expect(press(CRLF, 0, 'ArrowDown', up, 5)).toEqual(['def\r\nabc\r\nghi', 5, 10]);
    // At the edges: nothing to move past, as CodeMirror does.
    const edge = makeView(CRLF, 1);
    expect(
      runScopeHandlers(edge, new KeyboardEvent('keydown', { key: 'ArrowUp', ...up }), 'editor'),
    ).toBe(false);
    expect(text(edge)).toBe(CRLF);
  });

  it('Alt-Up / Alt-Down on a mixed file: each line keeps its ending, the last line has none', () => {
    const mixed = 'abc\ndef\r\nghi\n';
    expect(press(mixed, 5, 'ArrowUp', up)).toEqual(['def\r\nabc\nghi\n', 1, 1]);
    expect(press(mixed, 5, 'ArrowDown', up)).toEqual(['abc\nghi\ndef\r\n', 9, 9]);
    expect(press('a\r\nb\nc', 6, 'ArrowUp', up)).toEqual(['a\r\nc\nb', 4, 4]);
    expect(press('a\nb\r\nc', 3, 'ArrowDown', up)).toEqual(['a\nc\r\nb', 6, 6]);
    expect(press('a\nb\r\nc', 5, 'ArrowUp', up)).toEqual(['a\nc\r\nb', 2, 2]);
  });

  it('Shift-Alt-Up / Shift-Alt-Down copy whole lines with their endings', () => {
    expect(press(CRLF, 3, 'ArrowUp', copy)).toEqual(['abc\r\nabc\r\ndef\r\nghi', 3, 3]);
    expect(press(CRLF, 3, 'ArrowDown', copy)).toEqual(['abc\r\nabc\r\ndef\r\nghi', 8, 8]);
    // The last line: its copy takes the ending of the line before it.
    expect(press(CRLF, 12, 'ArrowUp', copy)).toEqual(['abc\r\ndef\r\nghi\r\nghi', 12, 12]);
    expect(press(CRLF, 12, 'ArrowDown', copy)).toEqual(['abc\r\ndef\r\nghi\r\nghi', 17, 17]);
    expect(press('a\r\nb\nc', 6, 'ArrowDown', copy)).toEqual(['a\r\nb\nc\nc', 8, 8]);
    expect(press('a\nb\r\nc', 2, 'ArrowUp', copy)).toEqual(['a\nb\r\nb\r\nc', 2, 2]);
  });

  it('Ctrl-T (macOS) never splits an ending', () => {
    const binding = crlfKeymap(defaultKeymap).find((b) => b.mac === 'Ctrl-t');
    const ctrlT = (doc: string, at: number) => {
      const v = makeView(doc);
      v.dispatch({ selection: { anchor: at } });
      const handled = binding!.run!(v);
      return [text(v), head(v), handled];
    };
    // At the end of a CRLF line: the two characters before the cursor swap.
    expect(ctrlT(CRLF, 3)).toEqual(['acb\r\ndef\r\nghi', 3, true]);
    // At the start of a line after a CRLF ending: its first character goes before the ending.
    expect(ctrlT(CRLF, 5)).toEqual(['abcd\r\nef\r\nghi', 6, true]);
    // Nothing to swap on that line: the key is taken, nothing changes.
    expect(ctrlT('a\r\nb', 1)).toEqual(['a\r\nb', 1, true]);
    expect(ctrlT('a\r\n\r\nb', 3)).toEqual(['a\r\n\r\nb', 3, true]);
    // Elsewhere, and on LF lines, as CodeMirror does.
    expect(ctrlT(CRLF, 1)).toEqual(['bac\r\ndef\r\nghi', 2, true]);
    expect(ctrlT('abc\ndef', 3)).toEqual(['ab\ncdef', 4, true]);
    expect(ctrlT('abc\ndef', 4)).toEqual(['abcd\nef', 5, true]);
  });
});

describe('line moves, line copies and transpose are all or nothing under the ID lock', () => {
  const COMMANDS = { moveLineUp, moveLineDown, copyLineUp, copyLineDown, transposeChars };
  type Name = keyof typeof COMMANDS;
  /** Runs `name` as the app's keymap does (through crlfKeymap), with or without the lock. */
  function run(name: Name, doc: string, at: number, lock = true): string {
    const state = EditorState.create({
      doc,
      selection: { anchor: at },
      extensions: [EditorState.lineSeparator.of('\n'), lock ? idLock() : [], crlfLineBreaks()],
    });
    let out = doc;
    const command = crlfKeymap([{ run: COMMANDS[name] }])[0]!.run as Command;
    const target = { state, dispatch: (tr: Transaction) => (out = tr.newDoc.toString()) };
    command(target as unknown as EditorView);
    return out;
  }

  for (const [label, eol] of [
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ] as const) {
    const doc = [':PROPERTIES:', ':ID: abc-1', ':KEY: value', ':END:', 'Body', 'Tail'].join(eol);
    const lineStart = (s: string) => doc.indexOf(s);
    const lineEnd = (s: string) => doc.indexOf(eol, doc.indexOf(s));

    it(`${label}: a change the lock would keep only in part changes nothing`, () => {
      const unchanged: [Name, number][] = [
        ['moveLineDown', lineStart(':PROPERTIES:')],
        ['moveLineDown', lineStart(':ID:')],
        ['moveLineUp', lineStart(':ID:')],
        ['moveLineUp', lineStart(':KEY:')],
        ['moveLineDown', lineStart(':KEY:')],
        ['moveLineDown', lineStart(':END:')],
        ['moveLineUp', lineStart('Body')],
        ['copyLineUp', lineStart(':ID:')],
        ['transposeChars', lineStart('Body')],
        ['transposeChars', lineStart(':END:')],
        ['transposeChars', lineEnd(':ID:')],
      ];
      for (const [name, at] of unchanged)
        expect([name, at, run(name, doc, at)]).toEqual([name, at, doc]);
    });

    it(`${label}: every command on every line applies all of its change or none`, () => {
      const locked = `:PROPERTIES:${eol}:ID: abc-1${eol}`;
      for (const name of Object.keys(COMMANDS) as Name[]) {
        for (const line of [':PROPERTIES:', ':ID:', ':KEY:', ':END:', 'Body', 'Tail']) {
          for (const at of [lineStart(line), lineStart(line) + 1, lineEnd(line)]) {
            if (at < 0) continue;
            const out = run(name, doc, at);
            expect([doc, run(name, doc, at, false)], `${name} at ${at}`).toContain(out);
            // The editable property is never lost (Ctrl-T may edit its value).
            expect(out, `${name} at ${at}`).toContain(':KEY: val');
            expect(out, `${name} at ${at}`).toContain(locked);
          }
        }
      }
    });
  }
});

describe('line moves past a final empty line, and LF files exactly as CodeMirror', () => {
  const COMMANDS = { moveLineUp, moveLineDown, copyLineUp, copyLineDown, transposeChars };
  type Name = keyof typeof COMMANDS;
  type Sel = { anchor: number; head?: number }[];
  /** Runs `command` without the lock; returns whether it was handled, the text and the selection. */
  function run(command: Command, doc: string, ranges: Sel) {
    const state = EditorState.create({
      doc,
      selection: EditorSelection.create(
        ranges.map((r) => EditorSelection.range(r.anchor, r.head ?? r.anchor)),
      ),
      extensions: [
        EditorState.lineSeparator.of('\n'),
        EditorState.allowMultipleSelections.of(true),
        crlfLineBreaks(),
      ],
    });
    let out = state;
    const target = { state, dispatch: (tr: Transaction) => (out = tr.state) };
    const handled = command(target as unknown as EditorView);
    return [handled, out.doc.toString(), out.selection.ranges.map((r) => [r.anchor, r.head])];
  }
  const ours = (name: Name) => crlfKeymap([{ run: COMMANDS[name] }])[0]!.run as Command;

  it('Alt-Down moves the last content line past a final empty line; Alt-Up moves it back', () => {
    expect(run(ours('moveLineDown'), 'Body\n', [{ anchor: 2 }])).toEqual([
      true,
      '\nBody',
      [[3, 3]],
    ]);
    expect(run(ours('moveLineDown'), 'Body\r\n', [{ anchor: 2 }])).toEqual([
      true,
      '\r\nBody',
      [[4, 4]],
    ]);
    expect(run(ours('moveLineUp'), 'Body\n', [{ anchor: 5 }])).toEqual([true, '\nBody', [[0, 0]]]);
    expect(run(ours('moveLineUp'), 'Body\r\n', [{ anchor: 6 }])).toEqual([
      true,
      '\r\nBody',
      [[0, 0]],
    ]);
    // With a drawer above, and on the final empty line itself.
    const lf = ':PROPERTIES:\n:ID: abc-1\n:END:\nBody\n';
    expect(run(ours('moveLineDown'), lf, [{ anchor: lf.indexOf('Body') }])[1]).toBe(
      ':PROPERTIES:\n:ID: abc-1\n:END:\n\nBody',
    );
    const crlf = lf.replace(/\n/g, '\r\n');
    expect(run(ours('moveLineDown'), crlf, [{ anchor: crlf.indexOf('Body') }])[1]).toBe(
      ':PROPERTIES:\r\n:ID: abc-1\r\n:END:\r\n\r\nBody',
    );
    expect(run(ours('moveLineDown'), 'Body\r\n', [{ anchor: 6 }])).toEqual([
      false,
      'Body\r\n',
      [[6, 6]],
    ]);
  });

  it('on LF files every command does exactly what CodeMirror does', () => {
    const docs = ['', 'a', 'abc\ndef\nghi', 'abc\ndef\n', '\n', '\n\n', 'a\n\nb\n', 'é\nxy\n\n'];
    for (const doc of docs) {
      const sels: Sel[] = [];
      for (let p = 0; p <= doc.length; p++) {
        sels.push([{ anchor: p }]);
        for (let q = p + 1; q <= doc.length; q++) sels.push([{ anchor: p, head: q }]);
      }
      if (doc.length >= 4) sels.push([{ anchor: 0 }, { anchor: doc.length }]);
      for (const sel of sels) {
        for (const name of Object.keys(COMMANDS) as Name[]) {
          expect(run(ours(name), doc, sel), `${name} ${JSON.stringify([doc, sel])}`).toEqual(
            run(COMMANDS[name] as Command, doc, sel),
          );
        }
      }
    }
  });
});

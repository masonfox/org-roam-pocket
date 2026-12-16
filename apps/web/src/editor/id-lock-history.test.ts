/**
 * @vitest-environment jsdom
 */
import { isolateHistory, redo, undo } from '@codemirror/commands';
import { Transaction } from '@codemirror/state';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { afterEach, describe, expect, it } from 'vitest';
import { REMOTE, fileIdLockRanges, pasteBelowDrawer } from './id-lock';
import { createEditorState } from './setup';

/** Undo and redo must not change the file-level locked lines (history skips change filters). */

const EMPTY = ':PROPERTIES:\n:ID:\n:END:\n#+title: T\nBody.\n';
const VALUE = ' abc-123';

const views: EditorView[] = [];
afterEach(() => {
  for (const v of views.splice(0)) {
    v.dom.parentElement?.remove();
    v.destroy();
  }
});

function makeView(doc: string): EditorView {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const view = new EditorView({ state: createEditorState(doc), parent });
  views.push(view);
  return view;
}

const text = (v: EditorView) => v.state.doc.toString();

function edit(v: EditorView, from: number, to: number, insert: string, userEvent = 'input.paste') {
  v.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    userEvent,
    annotations: isolateHistory.of('full'),
  });
}

function key(v: EditorView, k: string, shift = false): boolean {
  const event = new KeyboardEvent('keydown', { key: k, ctrlKey: true, shiftKey: shift });
  return runScopeHandlers(v, event, 'editor');
}

function nativeHistory(v: EditorView, inputType: 'historyUndo' | 'historyRedo'): boolean {
  const event = new InputEvent('beforeinput', { inputType, cancelable: true, bubbles: true });
  v.contentDOM.dispatchEvent(event);
  return event.defaultPrevented;
}

const filled = EMPTY.replace(':ID:\n', `:ID:${VALUE}\n`);

describe('ID lock and history', () => {
  it('filling an empty :ID: cannot be undone by key, command or native input', () => {
    const v = makeView(EMPTY);
    edit(v, EMPTY.indexOf(':ID:') + 4, EMPTY.indexOf(':ID:') + 4, VALUE);
    expect(text(v)).toBe(filled);
    expect(fileIdLockRanges(filled)).toHaveLength(3);

    expect(key(v, 'z')).toBe(true);
    expect(text(v)).toBe(filled);
    expect(nativeHistory(v, 'historyUndo')).toBe(true);
    expect(text(v)).toBe(filled);
    // The raw command is what the guard wraps: it would remove the ID.
    const raw = v.state.update({}).state;
    let undone = '';
    undo({ state: raw, dispatch: (tr) => (undone = tr.newDoc.toString()) });
    expect(undone).toBe(EMPTY);
    expect(v.contentDOM.querySelectorAll('.cm-org-id-lock-label')).toHaveLength(1);
  });

  it('undo across lock creation is refused; redo into a locked file is refused', () => {
    const doc = `Prose\n${filled}`;
    const v = makeView(doc);
    expect(fileIdLockRanges(doc)).toEqual([]);
    // Deleting the prose line makes the drawer file-level: the ID is now locked.
    edit(v, 0, 6, '', 'delete');
    expect(text(v)).toBe(filled);
    expect(key(v, 'z')).toBe(true);
    expect(text(v)).toBe(filled);
    expect(nativeHistory(v, 'historyUndo')).toBe(true);
    expect(text(v)).toBe(filled);

    // Redo: an edit undone while the file was unlocked, replayed after the
    // server made the drawer file-level, would put text in front of it.
    const w = makeView(doc);
    edit(w, 5, 5, 'y', 'input.type');
    expect(key(w, 'z')).toBe(true);
    expect(text(w)).toBe(doc);
    w.dispatch({
      changes: { from: 0, to: 6 },
      annotations: [REMOTE.of(true), Transaction.addToHistory.of(false)],
    });
    expect(text(w)).toBe(filled);
    let redone = '';
    redo({ state: w.state, dispatch: (tr) => (redone = tr.newDoc.toString()) });
    expect(redone).toBe(`y${filled}`);
    expect(key(w, 'y')).toBe(true);
    expect(text(w)).toBe(filled);
    expect(nativeHistory(w, 'historyRedo')).toBe(true);
    expect(text(w)).toBe(filled);
    expect(key(w, 'z', true)).toBe(true);
    expect(text(w)).toBe(filled);
  });

  it('normal undo and redo of body edits still work, grouped edits too', () => {
    const v = makeView(filled);
    const body = filled.indexOf('Body.') + 5;
    v.dispatch({ changes: { from: body, insert: 'a' }, userEvent: 'input.type' });
    v.dispatch({ changes: { from: body + 1, insert: 'b' }, userEvent: 'input.type' });
    const typed = filled.replace('Body.', 'Body.ab');
    expect(text(v)).toBe(typed);
    expect(key(v, 'z')).toBe(true);
    expect(text(v)).toBe(filled);
    expect(key(v, 'y')).toBe(true);
    expect(text(v)).toBe(typed);
    expect(nativeHistory(v, 'historyUndo')).toBe(true);
    expect(text(v)).toBe(filled);
    expect(nativeHistory(v, 'historyRedo')).toBe(true);
    expect(text(v)).toBe(typed);
    // Commands without the guard are not used by the editor, but undo depth is intact.
    expect(undo(v)).toBe(true);
    expect(redo(v)).toBe(true);
    expect(text(v)).toBe(typed);
  });

  it('a file with an empty ID keeps ordinary undo of the ID line', () => {
    const v = makeView(EMPTY);
    const at = EMPTY.indexOf(':ID:') + 4;
    edit(v, at, at, ' ', 'input.type');
    expect(key(v, 'z')).toBe(true);
    expect(text(v)).toBe(EMPTY);
  });

  it('decision 22: a heading ID filled in cannot be undone; a deleted ID heading comes back with undo', () => {
    const doc = `${filled}* Heading\n:PROPERTIES:\n:ID:\n:END:\nHeading body.\n`;
    const v = makeView(doc);
    const at = doc.lastIndexOf(':ID:') + 4;
    edit(v, at, at, ' heading-id-1');
    const withId = doc.slice(0, at) + ' heading-id-1' + doc.slice(at);
    expect(text(v)).toBe(withId);
    // Undo would empty the heading's locked ID: refused, by key and natively.
    expect(key(v, 'z')).toBe(true);
    expect(nativeHistory(v, 'historyUndo')).toBe(true);
    expect(text(v)).toBe(withId);
    // Deleting the whole heading section (option B), then undo and redo.
    const heading = withId.indexOf('* Heading');
    edit(v, heading, withId.length, '', 'delete');
    expect(text(v)).toBe(withId.slice(0, heading));
    expect(key(v, 'z')).toBe(true);
    expect(text(v)).toBe(withId);
    expect(key(v, 'y')).toBe(true);
    expect(text(v)).toBe(withId.slice(0, heading));
  });

  it('undo after select all then paste below a drawer that ended the file (LF and CRLF)', () => {
    for (const nl of ['\n', '\r\n']) {
      const doc = [':PROPERTIES:', ':ID: f', ':END:'].join(nl);
      const v = makeView(doc);
      v.dispatch({ selection: { anchor: 0, head: doc.length } });
      const spec = pasteBelowDrawer(v.state, 'P');
      expect(spec).not.toBeNull();
      v.dispatch({ ...spec, annotations: isolateHistory.of('full') });
      expect(text(v)).toBe(`${doc}${nl}P`);
      expect(key(v, 'z')).toBe(true);
      expect(text(v)).toBe(doc);
      expect(key(v, 'y')).toBe(true);
      expect(text(v)).toBe(`${doc}${nl}P`);
      // An :END: that keeps a break it had stays as strict as before.
      expect(fileIdLockRanges(text(v))).toHaveLength(3);
    }
  });
});

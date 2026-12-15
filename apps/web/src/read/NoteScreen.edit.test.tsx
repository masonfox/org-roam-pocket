/** @vitest-environment jsdom */
/**
 * The note screen around an edit session (batch 6 review fixes): connectivity
 * changes while the editor is open, and entering Edit again with a stored draft.
 * In-memory API; the editor is the real lazy-loaded EditorScreen.
 */
import { EditorView } from '@codemirror/view';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse, NotesApi, SaveRequest, SaveResult } from '../api/client';
import { installDialogPolyfill } from '../test-utils';
import { NoteScreen } from './NoteScreen';
import { NOTE, lookup } from './note-fixture';

let restoreDialog: () => void;
beforeAll(() => {
  // jsdom has no layout: CodeMirror measures ranges when scrolling the cursor into view.
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect() as DOMRect;
});
beforeEach(() => {
  localStorage.clear();
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

/** An in-memory server for one note: saves bump the revision. */
function memoryApi(initial: NoteResponse = NOTE) {
  let note = initial;
  let n = 1;
  const state = { offline: false };
  const saves: SaveRequest[] = [];
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    search: () => Promise.reject(new Error('unused')),
    getNote: () =>
      state.offline ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(note),
    saveNote: (_id, body): Promise<SaveResult> => {
      saves.push(body);
      if (state.offline) return Promise.reject(new TypeError('Failed to fetch'));
      note = { ...note, rev: `r${++n}`, text: body.text };
      return Promise.resolve({ kind: 'saved', rev: note.rev, changed: true });
    },
  };
  return { api, saves, state, current: () => note };
}

async function editorView(): Promise<EditorView> {
  const content = await screen.findByRole('textbox', { name: 'Note text' });
  const view = EditorView.findFromDOM(content);
  if (!view) throw new Error('no editor');
  return view;
}

function setOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  act(() => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });
}

describe('connection drops mid-edit', () => {
  it('the open editor stays mounted offline; back online it retries once', async () => {
    const mem = memoryApi();
    render(<NoteScreen id="note-1" api={mem.api} lookup={lookup} onOpen={() => undefined} />);
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    const view = await editorView();
    act(() => {
      view.focus();
      view.dispatch({
        changes: { from: view.state.doc.length, insert: '\nTyped online.' },
        userEvent: 'input.type',
      });
    });
    mem.state.offline = true;
    setOnline(false);
    // Same editor, same text; more typing offline, then Mod-s fails offline.
    expect(await editorView()).toBe(view);
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: '\nTyped offline.' },
        userEvent: 'input.type',
      });
    });
    fireEvent.keyDown(view.contentDOM, { key: 's', ctrlKey: true });
    await waitFor(() => expect(mem.saves).toHaveLength(1));
    expect(await screen.findByText(/No connection/u)).toBeTruthy();
    expect(screen.queryByText('Editing needs a connection')).toBeNull();
    const typed = view.state.doc.toString();
    expect(typed).toContain('Typed offline.');

    mem.state.offline = false;
    setOnline(true);
    await waitFor(() => expect(mem.current().text).toBe(typed));
    expect(mem.saves).toHaveLength(2);
    expect(await editorView()).toBe(view);
    expect(view.state.doc.toString()).toBe(typed);
    expect(view.hasFocus).toBe(true);
  });

  it('entering Edit offline still needs a connection', async () => {
    const mem = memoryApi();
    render(<NoteScreen id="note-1" api={mem.api} lookup={lookup} onOpen={() => undefined} />);
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    setOnline(false);
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    expect(screen.getByText('Editing needs a connection')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Note text' })).toBeNull();
  });
});

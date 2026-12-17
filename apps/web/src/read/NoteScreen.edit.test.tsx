/** @vitest-environment jsdom */
/**
 * The note screen around an edit session (batch 6 review fixes): connectivity
 * changes while the editor is open, and entering Edit again with a stored draft.
 * In-memory API; the editor is the real lazy-loaded EditorScreen.
 */
import { EditorView } from '@codemirror/view';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse, NotesApi, SaveRequest, SaveResult } from '../api/client';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { CONFLICT_PLACEHOLDER } from '../editor/EditorScreen';
import { readDraft, writeDraft } from '../editor/drafts';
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
  const state: {
    offline: boolean;
    /** Answer saves with this instead of accepting them (a promise: when it settles). */
    answer: SaveResult | Promise<SaveResult> | null;
    /** Hold refreshes (GETs) until released. */
    hold: boolean;
  } = { offline: false, answer: null, hold: false };
  const held: (() => void)[] = [];
  const saves: SaveRequest[] = [];
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    getNote: () => {
      if (state.offline) return Promise.reject(new TypeError('Failed to fetch'));
      if (!state.hold) return Promise.resolve(note);
      return new Promise((resolve) => held.push(() => resolve(note)));
    },
    saveNote: (_id, body): Promise<SaveResult> => {
      saves.push(body);
      if (state.offline) return Promise.reject(new TypeError('Failed to fetch'));
      if (state.answer) return Promise.resolve(state.answer);
      note = { ...note, rev: `r${++n}`, text: body.text };
      return Promise.resolve({ kind: 'saved', rev: note.rev, changed: true });
    },
  };
  const releaseGets = () => {
    for (const r of held.splice(0)) r();
  };
  return { api, saves, state, current: () => note, releaseGets };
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
    // Offline it starts no write (review round 1, PE): Not synced, the text kept.
    expect(await screen.findByText(/No connection/u)).toBeTruthy();
    expect(mem.saves).toHaveLength(0);
    expect(screen.queryByText('Editing needs a connection')).toBeNull();
    const typed = view.state.doc.toString();
    expect(typed).toContain('Typed offline.');

    mem.state.offline = false;
    setOnline(true);
    await waitFor(() => expect(mem.current().text).toBe(typed));
    expect(mem.saves).toHaveLength(1);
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

describe('entering Edit again keeps a stored draft', () => {
  /** Opens the note, types, and taps Done; refreshes after that are held when `pending`. */
  async function editAndSave(mem: ReturnType<typeof memoryApi>, pending: boolean) {
    render(<NoteScreen id="note-1" api={mem.api} lookup={lookup} onOpen={() => undefined} />);
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    mem.state.hold = pending;
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    const view = await editorView();
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: '\nTyped here.' },
        userEvent: 'input.type',
      });
    });
    const typed = view.state.doc.toString();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    return typed;
  }

  const readOnly = async () => (await editorView()).state.facet(EditorView.editable) === false;

  for (const pending of [false, true]) {
    it(`409: Back to Read, then Edit is still the read-only conflict${pending ? ' (refresh pending)' : ''}`, async () => {
      const mem = memoryApi();
      mem.state.answer = { kind: 'conflict', conflictId: 'c-1' };
      const typed = await editAndSave(mem, pending);
      expect(await screen.findByText(CONFLICT_PLACEHOLDER)).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Back to Read' }));
      expect((screen.getByRole('radio', { name: 'Read' }) as HTMLInputElement).checked).toBe(true);
      await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
      expect(await screen.findByText(CONFLICT_PLACEHOLDER)).toBeTruthy();
      expect((await editorView()).state.doc.toString()).toBe(typed);
      expect(await readOnly()).toBe(true);
      // Done without typing keeps the conflict draft.
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));
      cleanup();
      mem.releaseGets();
      const draft = readDraft(localStorage, NOTE.id);
      expect(draft?.text).toBe(typed);
      expect(draft?.conflictId).toBe('c-1');
      expect(mem.saves).toHaveLength(1);
    });
  }

  for (const pending of [false, true]) {
    it(`403: Edit again restores the refused text${pending ? ' (refresh pending)' : ''}`, async () => {
      const mem = memoryApi();
      mem.state.answer = { kind: 'refused', status: 403, message: 'Writes disabled' };
      const typed = await editAndSave(mem, pending);
      // Not synced: back to Read, the text kept as a draft.
      await waitFor(() =>
        expect((screen.getByRole('radio', { name: 'Read' }) as HTMLInputElement).checked).toBe(
          true,
        ),
      );
      expect(readDraft(localStorage, NOTE.id)?.text).toBe(typed);
      await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
      const view = await editorView();
      expect(view.state.doc.toString()).toBe(typed);
      expect(screen.getByRole('region', { name: 'Unsaved changes' })).toBeTruthy();
      // Done without typing tries again (the typed text) and keeps the draft.
      const before = mem.saves.length;
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(mem.saves.length).toBeGreaterThan(before));
      expect(mem.saves.every((b) => b.text === typed)).toBe(true);
      mem.releaseGets();
      await waitFor(() => expect(readDraft(localStorage, NOTE.id)?.text).toBe(typed));
    });
  }

  it('403, refresh pending: Discard waits for the verified note, then restores it', async () => {
    const mem = memoryApi();
    mem.state.answer = { kind: 'refused', status: 403, message: 'Writes disabled' };
    const typed = await editAndSave(mem, true);
    await waitFor(() =>
      expect((screen.getByRole('radio', { name: 'Read' }) as HTMLInputElement).checked).toBe(true),
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    const view = await editorView();
    expect(view.state.doc.toString()).toBe(typed);
    // The refused text is not the server's: no Discard until a GET says what is.
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    mem.state.hold = false;
    act(() => mem.releaseGets());
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(view.state.doc.toString()).toBe(NOTE.text);
    expect(readDraft(localStorage, NOTE.id)).toBeNull();
    // A later edit is based on the verified note and carries none of the discarded text.
    mem.state.answer = null;
    const before = mem.saves.length;
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: '\nAfter discard.' },
        userEvent: 'input.type',
      });
    });
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mem.saves.length).toBe(before + 1));
    const last = mem.saves[before];
    expect(last?.baseRev).toBe(NOTE.rev);
    expect(last?.text).toBe(`${NOTE.text}\nAfter discard.`);
    expect(mem.saves.slice(before).some((b) => b.text.includes('Typed here.'))).toBe(false);
  });
});

describe('a stored conflict draft', () => {
  for (const same of [false, true]) {
    it(`opens read-only with the conflict placeholder only (${same ? 'same' : 'other'} text)`, async () => {
      const text = same ? NOTE.text : `${NOTE.text}\nKept after a conflict.`;
      writeDraft(localStorage, {
        v: 1,
        noteId: NOTE.id,
        file: NOTE.file,
        baseRev: NOTE.rev,
        baseText: NOTE.text,
        text,
        updatedAt: Date.now(),
        conflictId: 'c-1',
      });
      const mem = memoryApi();
      render(<NoteScreen id="note-1" api={mem.api} lookup={lookup} onOpen={() => undefined} />);
      for (let round = 0; round < 2; round++) {
        expect(await screen.findByText(CONFLICT_PLACEHOLDER)).toBeTruthy();
        const view = await editorView();
        expect(view.state.doc.toString()).toBe(text);
        expect(view.state.facet(EditorView.editable)).toBe(false);
        expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
        // Back to Read, then Edit again: the same.
        await userEvent.click(screen.getByRole('button', { name: 'Back to Read' }));
        await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
      }
      expect(readDraft(localStorage, NOTE.id)?.conflictId).toBe('c-1');
      expect(mem.saves).toHaveLength(0);
    });
  }
});

describe('a restored ordinary draft that conflicts', () => {
  const triggers = {
    Done: () => userEvent.click(screen.getByRole('button', { name: 'Done' })),
    'the Read toggle': () => userEvent.click(screen.getByRole('radio', { name: 'Read' })),
    'Mod-s': async () => {
      fireEvent.keyDown((await editorView()).contentDOM, { key: 's', ctrlKey: true });
    },
  };
  for (const [name, trigger] of Object.entries(triggers)) {
    it(`${name} -> 409: no Save or Discard; the text and the conflict draft survive Back to Read`, async () => {
      const text = `${NOTE.text}\nDraft line.`;
      writeDraft(localStorage, {
        v: 1,
        noteId: NOTE.id,
        file: NOTE.file,
        baseRev: NOTE.rev,
        baseText: `${NOTE.text}\nOlder base.`,
        text,
        updatedAt: Date.now(),
      });
      const mem = memoryApi();
      mem.state.answer = { kind: 'conflict', conflictId: 'c-1' };
      render(<NoteScreen id="note-1" api={mem.api} lookup={lookup} onOpen={() => undefined} />);
      expect(await screen.findByRole('region', { name: 'Unsaved changes' })).toBeTruthy();
      await trigger();
      expect(await screen.findByText(CONFLICT_PLACEHOLDER)).toBeTruthy();
      expect(mem.saves).toHaveLength(1);
      expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
      expect((await editorView()).state.doc.toString()).toBe(text);
      await userEvent.click(screen.getByRole('button', { name: 'Back to Read' }));
      const draft = readDraft(localStorage, NOTE.id);
      expect(draft?.text).toBe(text);
      expect(draft?.conflictId).toBe('c-1');
      expect(mem.saves).toHaveLength(1);
    });
  }
});

describe('a conflict while a sheet is open', () => {
  it('closes the tag prompt; a late pick, shortcuts and Mod-k change nothing', async () => {
    const mem = memoryApi();
    let answer!: (r: SaveResult) => void;
    mem.state.answer = new Promise<SaveResult>((r) => (answer = r));
    render(
      <NoteScreen
        id="note-1"
        api={mem.api}
        lookup={lookup}
        onOpen={() => undefined}
        tags={['pond']}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    const view = await editorView();
    const heading = view.state.doc.toString().indexOf('* Plants');
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: '\nTyped here.' },
        selection: { anchor: heading + 3 },
        userEvent: 'input.type',
      });
    });
    const typed = view.state.doc.toString();
    // A save in flight, then the tag prompt opens.
    fireEvent.keyDown(view.contentDOM, { key: 's', ctrlKey: true });
    await waitFor(() => expect(mem.saves).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    const dialog = await screen.findByRole('dialog');
    const pick = within(dialog).getByRole('button', { name: /pond/u });
    // The save comes back as a conflict: the prompt closes.
    await act(async () => {
      answer({ kind: 'conflict', conflictId: 'c-1' });
      await Promise.resolve();
    });
    expect(await screen.findByText(CONFLICT_PLACEHOLDER)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    // A pick that still lands, the heading shortcuts and Mod-k: nothing changes.
    fireEvent.click(pick);
    fireEvent.keyDown(view.contentDOM, { key: 'ArrowRight', altKey: true });
    fireEvent.keyDown(view.contentDOM, { key: 'Enter', ctrlKey: true });
    fireEvent.keyDown(view.contentDOM, { key: 'k', ctrlKey: true });
    expect(view.state.doc.toString()).toBe(typed);
    expect(screen.queryByRole('dialog', { name: 'Insert link' })).toBeNull();
    const draft = readDraft(localStorage, NOTE.id);
    expect(draft?.text).toBe(typed);
    expect(draft?.conflictId).toBe('c-1');
  });
});

describe('focus after switching Read and Edit', () => {
  const radio = (name: 'Read' | 'Edit') => screen.getByRole('radio', { name });

  async function open(mem: ReturnType<typeof memoryApi>) {
    render(
      <>
        <button type="button">Elsewhere</button>
        <NoteScreen id="note-1" api={mem.api} lookup={lookup} onOpen={() => undefined} />
      </>,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
  }

  it('arrow keys and Done land on the selected radio once the new mode is in place', async () => {
    const mem = memoryApi();
    await open(mem);
    act(() => radio('Read').focus());
    await userEvent.keyboard('{ArrowRight}');
    const view = await editorView();
    await waitFor(() => expect(document.activeElement).toBe(radio('Edit')));
    // Back with the arrow key, then Edit again and Done from the editor text.
    await userEvent.keyboard('{ArrowLeft}');
    await waitFor(() => expect(document.activeElement).toBe(radio('Read')));
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => expect(document.activeElement).toBe(radio('Edit')));
    expect(await editorView()).not.toBe(view);
    act(() => (EditorView.findFromDOM(screen.getByRole('textbox')) as EditorView).focus());
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(radio('Read')).toHaveProperty('checked', true));
    expect(document.activeElement).toBe(radio('Read'));
  });

  it('a slow Done keeps focus the user moved elsewhere meanwhile', async () => {
    const mem = memoryApi();
    let answer!: (r: SaveResult) => void;
    mem.state.answer = new Promise<SaveResult>((r) => (answer = r));
    await open(mem);
    await userEvent.click(radio('Edit'));
    const view = await editorView();
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: '\nx' },
        userEvent: 'input.type',
      });
    });
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mem.saves).toHaveLength(1));
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    act(() => elsewhere.focus());
    await act(async () => {
      answer({ kind: 'saved', rev: 'r9', changed: true });
      await Promise.resolve();
    });
    await waitFor(() => expect(radio('Read')).toHaveProperty('checked', true));
    expect(document.activeElement).toBe(elsewhere);
  });

  it('a 409 on Done stays in Edit; its Back to Read lands on the Read radio', async () => {
    const mem = memoryApi();
    mem.state.answer = { kind: 'conflict', conflictId: 'c-1' };
    await open(mem);
    await userEvent.click(radio('Edit'));
    const view = await editorView();
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: '\nx' },
        userEvent: 'input.type',
      });
    });
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByText(CONFLICT_PLACEHOLDER)).toBeTruthy();
    expect(radio('Edit')).toHaveProperty('checked', true);
    expect(document.activeElement).not.toBe(radio('Edit'));
    await userEvent.click(screen.getByRole('button', { name: 'Back to Read' }));
    expect(document.activeElement).toBe(radio('Read'));
  });

  it('offline: Back to Read from "Editing needs a connection" lands on the Read radio', async () => {
    const mem = memoryApi();
    await open(mem);
    setOnline(false);
    await userEvent.click(radio('Edit'));
    expect(document.activeElement).toBe(radio('Edit'));
    await userEvent.click(screen.getByRole('button', { name: 'Back to Read' }));
    expect(document.activeElement).toBe(radio('Read'));
  });
});

describe('focus on a conflict', () => {
  const region = () => screen.getByRole('region', { name: CONFLICT_PLACEHOLDER });
  let scrolled: Element[];
  beforeEach(() => {
    scrolled = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  async function typeInEditor(mem: ReturnType<typeof memoryApi>) {
    render(
      <>
        <button type="button">Elsewhere</button>
        <NoteScreen id="note-1" api={mem.api} lookup={lookup} onOpen={() => undefined} />
      </>,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    const view = await editorView();
    act(() => view.focus());
    return view;
  }

  it('an idle 409 focuses the labelled explanation once and scrolls it into view', async () => {
    const mem = memoryApi();
    mem.state.answer = { kind: 'conflict', conflictId: 'c-1' };
    const view = await typeInEditor(mem);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: '\nTyped here.' },
        userEvent: 'input.type',
      });
    });
    await act(async () => {
      vi.advanceTimersByTime(5000);
      await Promise.resolve();
    });
    vi.useRealTimers();
    await waitFor(() => expect(document.activeElement).toBe(region()));
    expect(region().tabIndex).toBe(-1);
    expect(region().getAttribute('aria-live')).toBeNull();
    const back = screen.getByRole('button', { name: 'Back to Read' });
    expect(region().getAttribute('aria-describedby')).toBe(back.id);
    expect(scrolled).toEqual([region()]);
    // Once: a later render keeps focus where the user puts it.
    act(() => view.focus());
    act(() => view.dispatch({ selection: { anchor: 0 } }));
    expect(document.activeElement).toBe(view.contentDOM);
    // Keyboard: Tab from the explanation reaches Open the conflict (batch 10),
    // then Back to Read; Enter goes back to Read.
    act(() => region().focus());
    await userEvent.tab();
    const open = screen.getByRole('link', { name: 'Open the conflict' });
    expect(document.activeElement).toBe(open);
    expect(open.getAttribute('href')).toBe('#/conflict/c-1');
    await userEvent.tab();
    expect(document.activeElement).toBe(back);
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('radio', { name: 'Read' })).toHaveProperty('checked', true);
  });

  it('a conflict with the tag prompt open focuses the explanation after the prompt closes', async () => {
    const mem = memoryApi();
    let answer!: (r: SaveResult) => void;
    mem.state.answer = new Promise<SaveResult>((r) => (answer = r));
    const view = await typeInEditor(mem);
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: '\nTyped here.' },
        userEvent: 'input.type',
      });
    });
    fireEvent.keyDown(view.contentDOM, { key: 's', ctrlKey: true });
    await waitFor(() => expect(mem.saves).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    await screen.findByRole('dialog');
    await act(async () => {
      answer({ kind: 'conflict', conflictId: 'c-1' });
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(region());
  });

  it('focus the user moved outside the editor is not taken', async () => {
    const mem = memoryApi();
    let answer!: (r: SaveResult) => void;
    mem.state.answer = new Promise<SaveResult>((r) => (answer = r));
    const view = await typeInEditor(mem);
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: '\nTyped here.' },
        userEvent: 'input.type',
      });
    });
    fireEvent.keyDown(view.contentDOM, { key: 's', ctrlKey: true });
    await waitFor(() => expect(mem.saves).toHaveLength(1));
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    act(() => elsewhere.focus());
    await act(async () => {
      answer({ kind: 'conflict', conflictId: 'c-1' });
      await Promise.resolve();
    });
    expect(await screen.findByText(CONFLICT_PLACEHOLDER)).toBeTruthy();
    expect(document.activeElement).toBe(elsewhere);
  });

  it('a restored conflict draft: focused on open; entering Edit again keeps the Edit radio', async () => {
    writeDraft(localStorage, {
      v: 1,
      noteId: NOTE.id,
      file: NOTE.file,
      baseRev: NOTE.rev,
      baseText: NOTE.text,
      text: `${NOTE.text}\nKept after a conflict.`,
      updatedAt: Date.now(),
      conflictId: 'c-1',
    });
    const mem = memoryApi();
    render(<NoteScreen id="note-1" api={mem.api} lookup={lookup} onOpen={() => undefined} />);
    expect(await screen.findByText(CONFLICT_PLACEHOLDER)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(region()));
    await userEvent.click(screen.getByRole('button', { name: 'Back to Read' }));
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Read' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    expect(await screen.findByText(CONFLICT_PLACEHOLDER)).toBeTruthy();
    await editorView();
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Edit' }));
  });
});

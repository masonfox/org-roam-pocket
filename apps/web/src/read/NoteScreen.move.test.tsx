/** @vitest-environment jsdom */
/**
 * move-note on the note screen: "Move to…" sits in the header's "…" menu after
 * the MOC links, the move reads the note again (its file changed) and the
 * menu says why it waits offline.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse, NotesApi } from '../api/client';
import { CONFLICT_PLACEHOLDER } from '../editor/EditorScreen';
import { writeDraft, type Draft } from '../editor/drafts';
import { beginSave } from '../editor/pending-saves';
import { MOVE_DRAFT_WAITS, MOVE_IN_CONFLICT } from '../move/useMoveNote';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { NOTE, lookup } from './note-fixture';
import { NoteScreen } from './NoteScreen';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

const REV = 'b'.repeat(40);

function setup() {
  let current: NoteResponse = NOTE;
  const getNote = vi.fn(() => Promise.resolve(current));
  const moveNote = vi.fn((_id: string, body: { folder: string }) => {
    current = { ...NOTE, file: `${body.folder}/sample_pond.org`, rev: REV };
    return Promise.resolve({
      kind: 'moved' as const,
      rev: REV,
      from: NOTE.file,
      to: current.file,
      type: { from: 'note' as const, to: 'note' as const },
    });
  });
  const api = {
    getIndex: () => Promise.reject(new Error('unused')),
    getNote,
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    saveNote: () => Promise.reject(new Error('unused')),
    listFolders: () => Promise.resolve({ rev: REV, folders: ['archive', 'permanent'] }),
    moveNote,
    // With the link route present, "Link to MOC" is enabled online: the menu note is Move's alone.
    linkToMoc: () => Promise.reject(new Error('unused')),
  } as unknown as NotesApi;
  return { api, getNote, moveNote };
}

async function renderIt(api: NotesApi) {
  render(<NoteScreen id="note-1" api={api} lookup={lookup} onOpen={() => undefined} />);
  await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
}

describe('Move to… on the note screen', () => {
  it('is in the "…" menu, moves the note, reads it again and offers Undo', async () => {
    const { api, getNote, moveNote } = setup();
    await renderIt(api);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'Link to MOC',
      'Move to…',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to…' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('list', { name: 'Folders' });
    expect(dialog.querySelector('[data-move-subtitle]')!.textContent).toBe(
      'Sample Pond · now in permanent',
    );
    const loads = getNote.mock.calls.length;
    fireEvent.click(dialog.querySelector('[data-folder="archive"]')!);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to archive' }));
    await screen.findByText('Moved to archive');
    expect(moveNote.mock.calls[0]![0]).toBe('note-1');
    expect(moveNote.mock.calls[0]![1]).toMatchObject({ folder: 'archive' });
    // The note is read again from the server (its file is the new one).
    await waitFor(() => expect(getNote.mock.calls.length).toBeGreaterThan(loads));
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
  });

  it('offline: the item is disabled and the menu gives both reasons', async () => {
    const { api } = setup();
    await renderIt(api);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const item = screen.getByRole('menuitem', { name: 'Move to…' });
    expect(item.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText(/Moving needs a connection/u)).toBeTruthy();
    fireEvent.click(item);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Move to… waits while this device holds unsynced text of the note', () => {
  beforeAll(() => {
    const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect = () => rect() as DOMRect;
  });
  beforeEach(() => localStorage.clear());

  const draftOf = (extra: Partial<Draft> = {}): Draft => ({
    v: 1,
    noteId: NOTE.id,
    file: NOTE.file,
    baseRev: NOTE.rev,
    baseText: NOTE.text,
    text: NOTE.text.replace('* Wildlife', '* Wildlife\nHerons.'),
    updatedAt: Date.now(),
    ...extra,
  });
  const disabledWith = (reason: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const item = screen.getByRole('menuitem', { name: 'Move to…' });
    expect(item.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(item.getAttribute('aria-describedby')!)?.textContent).toBe(
      reason,
    );
    fireEvent.click(item);
    expect(screen.queryByRole('dialog')).toBeNull();
  };
  const WAIT = { timeout: 4000 };

  it('a draft the note’s editor keeps: "Sync your changes before moving this note."', async () => {
    writeDraft(localStorage, draftOf());
    const { api } = setup();
    render(<NoteScreen id="note-1" api={api} lookup={lookup} onOpen={() => undefined} />);
    await screen.findByRole('textbox', { name: 'Note text' }, WAIT);
    await userEvent.click(screen.getByRole('radio', { name: 'Read' }));
    await waitFor(
      () => expect(document.querySelector('[data-section-notice]')).not.toBeNull(),
      WAIT,
    );
    disabledWith(MOVE_DRAFT_WAITS);
  });

  it('a draft that came from a conflict: "This note has an unresolved sync conflict."', async () => {
    writeDraft(localStorage, draftOf({ conflictId: 'c-1' }));
    const { api } = setup();
    render(<NoteScreen id="note-1" api={api} lookup={lookup} onOpen={() => undefined} />);
    await screen.findByText(CONFLICT_PLACEHOLDER, undefined, WAIT);
    await userEvent.click(screen.getByRole('button', { name: 'Back to Read' }));
    await waitFor(
      () => expect(document.querySelector('[data-section-notice]')).not.toBeNull(),
      WAIT,
    );
    disabledWith(MOVE_IN_CONFLICT);
  });

  it('a save of the note in flight', async () => {
    const { api } = setup();
    await renderIt(api);
    const end = beginSave(NOTE.id);
    try {
      disabledWith(MOVE_DRAFT_WAITS);
    } finally {
      end();
    }
  });

  it('only the device’s copy on screen (from cache)', async () => {
    const { api } = setup();
    const cached = {
      ...api,
      readNote: () => Promise.resolve({ ...NOTE, fromCache: new Date().toISOString() }),
    } as NotesApi;
    await renderIt(cached);
    disabledWith(MOVE_DRAFT_WAITS);
  });
});

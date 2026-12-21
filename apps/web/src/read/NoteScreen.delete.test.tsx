/** @vitest-environment jsdom */
/**
 * delete-note (read-view "Delete note"): the last item of the note header's
 * "…" menu, the confirmation, the write and its refusals. In-memory API; the
 * toast with Undo and going back belong to the shell (see
 * `shell/delete-note.test.tsx`), so here the screen's `onDeleted` is a spy.
 */
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BacklinkRowData,
  DeleteResult,
  IndexSnapshot,
  NoteResponse,
  NotesApi,
} from '../api/client';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { NoteScreen } from './NoteScreen';
import { buildLookup } from './lookup';
import { NOTE } from './note-fixture';
import { DELETE_NEEDS_CONNECTION } from './useDeleteNote';

let restoreDialog: () => void;
beforeEach(() => {
  localStorage.clear();
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

const row = (n: number): BacklinkRowData => ({
  sourceId: `src-${n}`,
  sourceTitle: `Source ${n}`,
  sourceType: 'note',
  snippet: 'See Sample Pond.',
});
const withBacklinks = (n: number): NoteResponse => ({
  ...NOTE,
  backlinks: Array.from({ length: n }, (_, i) => row(i + 1)),
});

const DONE: DeleteResult = {
  kind: 'done',
  rev: 'd'.repeat(40),
  paths: ['permanent/sample_pond.org'],
};

function indexOf(root: string | null): IndexSnapshot {
  return { rev: 'r1', builtAt: '', nodes: [NOTE], links: [], root };
}

interface Setup {
  note?: NoteResponse;
  root?: string | null;
  del?: NotesApi['deleteNote'] | null;
  getNote?: NotesApi['getNote'];
  /** The screen's note id when it is not `note.id` (a heading node), and the nodes the lookup knows. */
  screenId?: string;
  nodes?: NoteResponse[];
}

async function renderIt({
  note = NOTE,
  root = 'some-other-root',
  del,
  getNote,
  screenId,
  nodes,
}: Setup = {}) {
  const deleteNote = vi.fn<NonNullable<NotesApi['deleteNote']>>(
    del ?? (() => Promise.resolve(DONE)),
  );
  const onDeleted = vi.fn();
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    getNote: getNote ?? (() => Promise.resolve(note)),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    saveNote: () => Promise.reject(new Error('unused')),
    ...(del === null ? {} : { deleteNote }),
  };
  render(
    <NoteScreen
      id={screenId ?? note.id}
      api={api}
      lookup={buildLookup({ nodes: nodes ?? [note] })}
      index={indexOf(root)}
      onOpen={() => undefined}
      onDeleted={onDeleted}
    />,
  );
  await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
  const user = userEvent.setup();
  const more = screen.getByRole('button', { name: 'More actions' });
  return { user, more, deleteNote, onDeleted, api };
}

const dialog = () => screen.findByRole('dialog', { name: 'Delete Sample Pond?' });

describe('Delete note: the menu item', () => {
  it('is the last item, in the danger colour, after the MOC actions', async () => {
    const { user, more } = await renderIt();
    await user.click(more);
    const items = screen.getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['Link to MOC', 'Delete note']);
    const del = items.at(-1)!;
    expect(del.hasAttribute('data-destructive')).toBe(true);
    expect(del.className).toContain('text-status-error');
    // A 44px target, like every item.
    expect(del.className).toContain('min-h-11');
    expect(items[0]!.hasAttribute('data-destructive')).toBe(false);
  });

  it('root note has no Delete note item', async () => {
    const { user, more } = await renderIt({ root: NOTE.id });
    await user.click(more);
    expect(screen.queryByRole('menuitem', { name: 'Delete note' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Link to MOC' })).toBeTruthy();
  });

  it('offline: disabled, announced with "Deleting needs a connection.", and it does nothing', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { user, more, deleteNote } = await renderIt();
    await user.click(more);
    const del = screen.getByRole('menuitem', { name: 'Delete note' });
    expect(del.getAttribute('aria-disabled')).toBe('true');
    const why = document.getElementById(del.getAttribute('aria-describedby')!)!;
    expect(why.textContent).toBe(DELETE_NEEDS_CONNECTION);
    expect(DELETE_NEEDS_CONNECTION).toBe('Deleting needs a connection.');
    await user.click(del);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(deleteNote).not.toHaveBeenCalled();
  });

  it('online: the item is not disabled and carries no reason', async () => {
    const { user, more } = await renderIt();
    await user.click(more);
    const del = screen.getByRole('menuitem', { name: 'Delete note' });
    expect(del.getAttribute('aria-disabled')).toBeNull();
    expect(del.getAttribute('aria-describedby')).toBeNull();
  });
});

describe('Delete note: the confirmation', () => {
  it('names the note and says how many notes link to it (3)', async () => {
    const { user, more } = await renderIt({ note: withBacklinks(3) });
    await user.click(more);
    await user.click(screen.getByRole('menuitem', { name: 'Delete note' }));
    const d = await dialog();
    expect(within(d).getByRole('heading', { name: 'Delete Sample Pond?' })).toBeTruthy();
    expect(within(d).getByText('3 notes link here and will show a missing link.')).toBeTruthy();
  });

  it('says it in the singular for one note, and for none', async () => {
    const one = await renderIt({ note: withBacklinks(1) });
    await one.user.click(one.more);
    await one.user.click(screen.getByRole('menuitem', { name: 'Delete note' }));
    expect(
      within(await dialog()).getByText('1 note links here and will show a missing link.'),
    ).toBeTruthy();
    cleanup();
    const none = await renderIt({ note: withBacklinks(0) });
    await none.user.click(none.more);
    await none.user.click(screen.getByRole('menuitem', { name: 'Delete note' }));
    expect(within(await dialog()).getByText('No other notes link here.')).toBeTruthy();
  });

  it('Cancel has focus; Delete is the only destructive button', async () => {
    const { user, more } = await renderIt();
    await user.click(more);
    await user.click(screen.getByRole('menuitem', { name: 'Delete note' }));
    const d = await dialog();
    const cancel = within(d).getByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(document.activeElement).toBe(cancel));
    const del = within(d).getByRole('button', { name: 'Delete' });
    expect(del.className).toContain('text-status-error');
    expect(cancel.className).not.toContain('text-status-error');
    // 44px targets.
    for (const b of [cancel, del]) expect(b.className).toContain('min-h-11');
  });

  it('Cancel deletes nothing and returns focus to "…"', async () => {
    const { user, more, deleteNote } = await renderIt();
    await user.click(more);
    await user.click(screen.getByRole('menuitem', { name: 'Delete note' }));
    await user.click(within(await dialog()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(deleteNote).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(more);
  });

  it('Escape deletes nothing and returns focus to "…"', async () => {
    const { user, more, deleteNote, onDeleted } = await renderIt();
    await user.click(more);
    await user.click(screen.getByRole('menuitem', { name: 'Delete note' }));
    // jsdom does not turn Escape into the dialog's `cancel` event, as a browser does
    // (the real key is exercised in e2e/delete-note.spec.ts).
    act(() => {
      (screen.getByRole('dialog') as HTMLDialogElement).dispatchEvent(
        new Event('cancel', { cancelable: true }),
      );
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(deleteNote).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(more);
  });
});

describe('Delete note: keyboard only', () => {
  it('Enter on "…", End to the last item, Enter opens the dialog on Cancel; Tab reaches Delete, Enter deletes', async () => {
    const { user, more, deleteNote, onDeleted } = await renderIt({ note: withBacklinks(2) });
    more.focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{End}');
    expect(document.activeElement?.textContent).toBe('Delete note');
    await user.keyboard('{Enter}');
    const d = await dialog();
    // Focus order inside the dialog: Close, Cancel, Delete.
    expect(
      within(d)
        .getAllByRole('button')
        .map((b) => b.textContent || b.getAttribute('aria-label')),
    ).toEqual(['Close', 'Cancel', 'Delete']);
    const cancel = within(d).getByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(document.activeElement).toBe(cancel));
    await user.tab();
    expect(document.activeElement).toBe(within(d).getByRole('button', { name: 'Delete' }));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce());
    expect(deleteNote).toHaveBeenCalledOnce();
  });

  it('Enter on Cancel closes the dialog and focus is on "…"', async () => {
    const { user, more } = await renderIt();
    more.focus();
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement?.textContent).toBe('Delete note');
    await user.keyboard('{Enter}');
    await dialog();
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Cancel'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(more);
  });
});

describe('Delete note: the write', () => {
  it('sends the revision the screen showed and hands the note on, with the deleting commit', async () => {
    const { user, more, deleteNote, onDeleted } = await renderIt();
    await user.click(more);
    await user.click(screen.getByRole('menuitem', { name: 'Delete note' }));
    await user.click(within(await dialog()).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce());
    expect(deleteNote).toHaveBeenCalledWith(
      'note-1',
      expect.objectContaining({ baseRev: 'r1', device: expect.any(String) }),
    );
    expect(onDeleted).toHaveBeenCalledWith({
      id: 'note-1',
      title: 'Sample Pond',
      path: 'permanent/sample_pond.org',
      text: NOTE.text,
      rev: 'd'.repeat(40),
    });
  });

  it('waits on the answer: both buttons are disabled and Delete reads "Deleting…"', async () => {
    let answer: (r: DeleteResult) => void = () => undefined;
    const { user, more, onDeleted } = await renderIt({
      del: () => new Promise<DeleteResult>((r) => (answer = r)),
    });
    await user.click(more);
    await user.click(screen.getByRole('menuitem', { name: 'Delete note' }));
    const d = await dialog();
    await user.click(within(d).getByRole('button', { name: 'Delete' }));
    const busy = await within(d).findByRole('button', { name: 'Deleting…' });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    expect((within(d).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(onDeleted).not.toHaveBeenCalled();
    answer(DONE);
    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce());
  });

  it('changed since opened (409): the server sentence shows, nothing is handed on, the note is read again', async () => {
    const changed = { ...NOTE, rev: 'r2', text: `${NOTE.text}\nAdded elsewhere.` };
    let current = NOTE;
    const getNote = vi.fn<NotesApi['getNote']>(() => Promise.resolve(current));
    const { user, more, onDeleted } = await renderIt({
      getNote,
      del: () => {
        current = changed;
        return Promise.resolve({
          kind: 'refused',
          status: 409,
          code: 'changed',
          message: 'This note changed since you opened it. Nothing was deleted.',
        });
      },
    });
    const before = getNote.mock.calls.length;
    await user.click(more);
    await user.click(screen.getByRole('menuitem', { name: 'Delete note' }));
    await user.click(within(await dialog()).getByRole('button', { name: 'Delete' }));
    expect(
      await screen.findByText('This note changed since you opened it. Nothing was deleted.'),
    ).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onDeleted).not.toHaveBeenCalled();
    await waitFor(() => expect(getNote.mock.calls.length).toBeGreaterThan(before));
    await screen.findByText('Added elsewhere.');
  });

  it.each<[string, DeleteResult, string]>([
    [
      'refused (503 restarting)',
      {
        kind: 'refused',
        status: 503,
        code: 'restarting',
        message: 'The server is restarting. Nothing was deleted.',
      },
      'The server is restarting. Nothing was deleted.',
    ],
    ['uncertain (504)', { kind: 'uncertain', message: 'Could not confirm.' }, 'Could not confirm.'],
    ['no answer', { kind: 'offline' }, DELETE_NEEDS_CONNECTION],
  ])('%s: the sentence shows and nothing is handed on', async (_name, result, sentence) => {
    const { user, more, onDeleted } = await renderIt({ del: () => Promise.resolve(result) });
    await user.click(more);
    await user.click(screen.getByRole('menuitem', { name: 'Delete note' }));
    await user.click(within(await dialog()).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(sentence)).toBeTruthy();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it('a heading screen deletes its file: the count is read from the file note', async () => {
    const file = withBacklinks(2);
    const heading: NoteResponse = { ...file, id: 'h-1', level: 1, backlinks: [], title: 'Plants' };
    const { user, more, deleteNote } = await renderIt({
      note: heading,
      screenId: 'h-1',
      nodes: [file, heading],
      getNote: (id) => Promise.resolve(id === 'h-1' ? heading : file),
    });
    await user.click(more);
    await user.click(screen.getByRole('menuitem', { name: 'Delete note' }));
    const d = await dialog();
    expect(
      await within(d).findByText('2 notes link here and will show a missing link.'),
    ).toBeTruthy();
    await user.click(within(d).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteNote).toHaveBeenCalledOnce());
    expect(deleteNote.mock.calls[0]![0]).toBe('note-1');
  });
});

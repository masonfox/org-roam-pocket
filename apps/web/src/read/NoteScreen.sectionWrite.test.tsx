/** @vitest-environment jsdom */
/**
 * After a heading is deleted or moved (and after that delete is undone), the
 * screen reads the server's copy again, so Delete note and the other note
 * actions work without a reload instead of answering "still saving".
 */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexSnapshot, NotesApi } from '../api/client';
import { beginSave, NOTE_STILL_SAVING } from '../editor/pending-saves';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import type { ToastRequest } from '../tasks/completion';
import { buildLookup } from './lookup';
import { NOTE } from './note-fixture';
import { NoteScreen } from './NoteScreen';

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

const WAIT = { timeout: 4000 };
const pause = () => new Promise((resolve) => setTimeout(resolve, 300));

async function setup(push: 'pushed' | 'push pending' = 'pushed') {
  let note = NOTE;
  let commits = 1;
  const unused = () => Promise.reject(new Error('unused'));
  // As on a slow connection: once held, one more read answers (a save's own
  // read-back), and the screen's reads after it wait.
  let release: () => void = () => undefined;
  let held: Promise<void> = Promise.resolve();
  let free = Infinity;
  const hold = () => {
    free = 1;
    held = new Promise((resolve) => (release = resolve));
  };
  const deleteNote = vi.fn<NonNullable<NotesApi['deleteNote']>>(() =>
    Promise.resolve({ kind: 'refused', status: 403, code: null, message: 'Writes disabled' }),
  );
  const api = {
    getIndex: unused,
    getNote: () => (free-- > 0 ? Promise.resolve(note) : held.then(() => note)),
    search: unused,
    createNote: unused,
    saveNote: (_id: string, body: { text: string }) => {
      note = { ...note, rev: `r${++commits}`, text: body.text };
      return Promise.resolve(
        push === 'pushed'
          ? { kind: 'saved' as const, rev: note.rev, changed: false }
          : { kind: 'not-synced' as const, rev: note.rev, message: 'Not pushed.' },
      );
    },
    listFolders: unused,
    moveNote: unused,
    deleteNote,
    linkToMoc: unused,
  } as unknown as NotesApi;
  const lookup = buildLookup({ nodes: [note] });
  const index = { rev: note.rev, root: 'another-note', nodes: [note] } as unknown as IndexSnapshot;
  const toasts: ToastRequest[] = [];
  render(
    <NoteScreen
      id="note-1"
      api={api}
      lookup={lookup}
      index={index}
      onOpen={() => undefined}
      showToast={(t) => toasts.push(t)}
    />,
  );
  await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
  return {
    toasts,
    deleteNote,
    text: () => note.text,
    rev: () => note.rev,
    hold,
    release: () => release(),
  };
}

async function headingAction(name: string, label: string) {
  fireEvent.click(screen.getByRole('button', { name: `More actions for “${name}”` }));
  const item =
    screen.queryByRole('menuitem', { name: label }) ??
    (await screen.findByRole('button', { name: label }));
  fireEvent.click(item);
}

/** "Delete note" asks and sends the server's current revision. */
async function deletesNote({ deleteNote, rev }: Awaited<ReturnType<typeof setup>>) {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete note' }));
  const current = rev();
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(deleteNote).toHaveBeenCalledOnce(), WAIT);
  expect(deleteNote.mock.calls[0]![1].baseRev).toBe(current);
}

describe('the note’s actions after a heading is deleted or moved', () => {
  it('after a heading Delete', async () => {
    const made = await setup();
    await headingAction('Wildlife', 'Delete');
    await waitFor(() => expect(made.text()).not.toContain('* Wildlife'), WAIT);
    await pause();
    await deletesNote(made);
  });

  it('before that read answers, Delete note says "still saving" and opens nothing', async () => {
    const made = await setup();
    made.hold();
    await headingAction('Wildlife', 'Delete');
    await waitFor(() => expect(made.text()).not.toContain('* Wildlife'), WAIT);
    await pause();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete note' }));
    expect(screen.getByText(NOTE_STILL_SAVING)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => made.release());
    await pause();
    await deletesNote(made);
  });

  it('after a heading Delete not pushed yet: waits for the push, then sends the commit', async () => {
    const made = await setup('push pending');
    await headingAction('Wildlife', 'Delete');
    await waitFor(() => expect(made.text()).not.toContain('* Wildlife'), WAIT);
    await pause();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const item = screen.getByRole('menuitem', { name: 'Delete note' });
    expect(item.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    // The push lands: the kept draft goes, and the screen looks again once a save settles.
    localStorage.clear();
    let end: () => void = () => undefined;
    act(() => {
      end = beginSave('note-1');
    });
    act(() => end());
    await pause();
    await deletesNote(made);
  });

  it('after that Delete is undone', async () => {
    const made = await setup();
    const { toasts, text } = made;
    await headingAction('Wildlife', 'Delete');
    await waitFor(() => expect(toasts.some((t) => t.action)).toBe(true), WAIT);
    await pause();
    act(() => toasts.find((t) => t.action)!.action!.onAction());
    await waitFor(() => expect(text()).toContain('* Wildlife'), WAIT);
    await pause();
    await deletesNote(made);
  });

  it('after a heading Move', async () => {
    const made = await setup();
    const { text } = made;
    await headingAction('Wildlife', 'Move');
    fireEvent.click(screen.getByRole('button', { name: 'Move “Wildlife” up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(
      () => expect(text().indexOf('* Wildlife')).toBeLessThan(text().indexOf('* Plants')),
      WAIT,
    );
    await pause();
    await deletesNote(made);
  });
});

/** @vitest-environment jsdom */
/**
 * delete-note, the shell's half of the flow: after a delete the app returns to
 * the previous screen, drops the note's draft and offline copy, and shows
 * "Deleted <title>" with Undo for 4 seconds; Undo puts the file back at its
 * path with the text shown (POST /api/restore, `restorePath`).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DeleteResult,
  IndexSnapshot,
  NoteResponse,
  NotesApi,
  ResolveResult,
} from '../api/client';
import { App, createApp } from '../App';
import { draftKey, writeDraft } from '../editor/drafts';
import { queryKeys } from '../api/queries';
import { OfflineCache } from '../offline/cache';
import { NOTE } from '../read/note-fixture';
import {
  appReady,
  installDialogPolyfill,
  installMatchMedia,
  type FakeDarkQuery,
} from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import { markOpenedEntry } from './history';

const REV = 'd'.repeat(40);
const INDEX: IndexSnapshot = {
  rev: 'r1',
  builtAt: '2026-12-14T00:00:00.000Z',
  nodes: [NOTE],
  links: [],
  root: 'root-note',
};

let mq: FakeDarkQuery;
let restoreDialog: () => void;
beforeEach(() => {
  window.localStorage.clear();
  mq = installMatchMedia(false);
  restoreDialog = installDialogPolyfill();
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  mq.restore();
  restoreDialog();
  window.history.replaceState(null, '', '#');
});

function setup(restore?: NotesApi['restorePath']) {
  const deleteNote = vi.fn<NonNullable<NotesApi['deleteNote']>>(() =>
    Promise.resolve({ kind: 'done', rev: REV, paths: [NOTE.file] } satisfies DeleteResult),
  );
  const restorePath = vi.fn<NonNullable<NotesApi['restorePath']>>(
    restore ??
      (() =>
        Promise.resolve({
          kind: 'resolved',
          rev: 'e'.repeat(40),
          changed: true,
          noteId: NOTE.id,
        } satisfies ResolveResult)),
  );
  const api: NotesApi = {
    getIndex: () => Promise.resolve(INDEX),
    getNote: (id) => Promise.resolve(id === NOTE.id ? NOTE : ({ ...NOTE, id } as NoteResponse)),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    saveNote: () => Promise.reject(new Error('unused')),
    deleteNote,
    restorePath,
  };
  const cache = new OfflineCache();
  const forget = vi.spyOn(cache, 'forgetNote').mockResolvedValue(undefined);
  return { api, deleteNote, restorePath, cache, forget };
}

/** Opens Today, then the note (an in-app step, so Back stays in the app). */
async function openNote(s: ReturnType<typeof setup>) {
  window.history.replaceState(null, '', '#/today');
  markOpenedEntry();
  const app = createApp(s.api, undefined, false, { cache: s.cache });
  render(
    <ThemeProvider>
      <App app={app} />
    </ThemeProvider>,
  );
  await appReady();
  act(() => {
    window.location.hash = '#/note/note-1';
  });
  await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
  return app;
}

async function deleteIt(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'More actions' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Delete note' }));
  const d = await screen.findByRole('dialog', { name: 'Delete Sample Pond?' });
  await user.click(within(d).getByRole('button', { name: 'Delete' }));
}

describe('delete-note: after the delete', () => {
  it('returns to the previous screen with the toast "Deleted <title>" and Undo', async () => {
    const s = setup();
    await openNote(s);
    const user = userEvent.setup();
    await deleteIt(user);
    const toast = await screen.findByText('Deleted Sample Pond');
    expect(
      within(toast.closest('[role="status"]') as HTMLElement).getByRole('button', { name: 'Undo' }),
    ).toBeTruthy();
    await waitFor(() => expect(window.location.hash).toBe('#/today'));
    expect(screen.queryByRole('heading', { level: 1, name: 'Sample Pond' })).toBeNull();
    expect(s.deleteNote).toHaveBeenCalledWith('note-1', expect.objectContaining({ baseRev: 'r1' }));
  });

  it("drops the note's draft and offline copy", async () => {
    const s = setup();
    await openNote(s);
    // A draft equal to the server's text (nothing unsaved) is the case that stays on the device.
    writeDraft(window.localStorage, {
      v: 1,
      noteId: NOTE.id,
      file: NOTE.file,
      baseRev: 'r1',
      baseText: NOTE.text,
      text: NOTE.text,
      updatedAt: 1,
    });
    expect(window.localStorage.getItem(draftKey(NOTE.id))).not.toBeNull();
    await deleteIt(userEvent.setup());
    await screen.findByText('Deleted Sample Pond');
    expect(window.localStorage.getItem(draftKey(NOTE.id))).toBeNull();
    expect(s.forget).toHaveBeenCalledWith(NOTE.id, NOTE.file);
  });

  it('Undo is there at 3999 ms and gone at 4000 ms', async () => {
    const s = setup();
    await openNote(s);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete note' }));
    const d = await screen.findByRole('dialog', { name: 'Delete Sample Pond?' });
    const del = within(d).getByRole('button', { name: 'Delete' });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => {
      fireEvent.click(del);
      // The stub's answer, the shell's navigation and the toast's render.
      for (let i = 0; i < 30; i++) await Promise.resolve();
    });
    expect(screen.getByText('Deleted Sample Pond')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(3999);
    });
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText('Deleted Sample Pond')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(s.restorePath).not.toHaveBeenCalled();
  });

  it('Undo restores the file at its path with the text shown, bound to the deleting commit', async () => {
    const s = setup();
    await openNote(s);
    const user = userEvent.setup();
    await deleteIt(user);
    await screen.findByText('Deleted Sample Pond');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(s.restorePath).toHaveBeenCalledOnce());
    expect(s.restorePath).toHaveBeenCalledWith({
      path: NOTE.file,
      text: NOTE.text,
      theirsRev: REV,
      device: expect.any(String),
    });
    expect(await screen.findByText('Restored Sample Pond')).toBeTruthy();
    expect(screen.queryByText('Deleted Sample Pond')).toBeNull();
  });

  it('Undo that the server refuses says so and keeps no false "Restored"', async () => {
    const s = setup(() =>
      Promise.resolve({ kind: 'refused', status: 400, message: 'The note could not be restored.' }),
    );
    const app = await openNote(s);
    const invalidate = vi.spyOn(app.queryClient, 'invalidateQueries');
    const user = userEvent.setup();
    await deleteIt(user);
    await screen.findByText('Deleted Sample Pond');
    // The delete itself read the index again; only the Undo's own read counts here.
    invalidate.mockClear();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('The note could not be restored.')).toBeTruthy();
    expect(screen.queryByText('Restored Sample Pond')).toBeNull();
    // Whatever came back, the index is read again: it may know the note after all.
    expect(invalidate).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: queryKeys.index, exact: true }),
    );
  });
});

/** @vitest-environment jsdom */
/**
 * tasks.md 3.6: the merge editor's own code wait. A failed import of
 * `MergeEditor` must not leave the action dock stuck on "Opening merge
 * editor…" forever: it shows a plain failure message with a working Retry,
 * keeps both versions visible, and offers Cancel back to the Keep
 * mine/Merge by hand/Keep theirs choices.
 */
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConflictRecord, NotesApi } from '../api/client';
import { renderWithQuery } from '../test-utils';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.doUnmock('./MergeEditor');
  vi.resetModules();
});

const MINE = 'Title\r\nshared one\r\nshared two\r\nmy line\r\nshared three\r\n';
const THEIRS = 'Title\r\nshared one\r\nshared two\r\ntheir line\r\nshared three\r\n';
const RECORD: ConflictRecord = {
  id: 'c1',
  path: 'permanent/sample_idea.org',
  createdAt: '2026-12-14T09:45:00.000Z',
  theirsSubject: '#desktop: UPDATE sample_idea.org - 2026-12-14 09:41 AM',
  theirsTime: new Date(2026, 11, 14, 9, 41).toISOString(),
  noteId: 'n1',
  title: 'Sample Idea',
  base: 'Title\r\n',
  mine: MINE,
  theirs: THEIRS,
  theirsRev: 'theirs-rev',
};

const api = (): NotesApi =>
  ({
    getConflict: async () => RECORD,
    resolveNote: async () => ({ kind: 'resolved', rev: 'new', changed: true }),
  }) as unknown as NotesApi;

describe('merge editor code wait (F1: dead end after a failed import)', () => {
  it('a failed import shows a plain message with a working Retry, both versions stay, and Cancel returns to the choices', async () => {
    vi.doMock('./MergeEditor', () => {
      throw new Error('chunk failed');
    });
    vi.resetModules();
    const { ConflictScreen: FreshConflictScreen } = await import('./ConflictScreen');
    const user = userEvent.setup();
    renderWithQuery(
      <FreshConflictScreen
        api={api()}
        id="c1"
        now={() => new Date(2026, 11, 14, 12, 0)}
        onResolved={vi.fn()}
        onConflictAgain={vi.fn()}
        onKeepTheirs={vi.fn()}
        onSettled={vi.fn()}
      />,
    );
    await user.click(await screen.findByRole('button', { name: 'Merge by hand' }));

    // Not stuck on "Opening merge editor…" forever: the failure shows.
    await waitFor(() => expect(screen.getByText('Could not load the merge editor.')).toBeTruthy());
    expect(screen.queryByText('Opening merge editor…')).toBeNull();

    // Both versions remain visible underneath the failure.
    expect(screen.getByText(/my line/)).toBeTruthy();
    expect(screen.getByText(/their line/)).toBeTruthy();

    // A way back to the choices without touching the server.
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('button', { name: 'Keep mine' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Merge by hand' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Keep Emacs · desktop' })).toBeTruthy();

    // Opening it again and using Retry (still failing, same mock): the same
    // local message, not a crash or a stuck dock.
    await user.click(screen.getByRole('button', { name: 'Merge by hand' }));
    await waitFor(() => expect(screen.getByText('Could not load the merge editor.')).toBeTruthy());
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText('Could not load the merge editor.')).toBeTruthy());
    expect(screen.getAllByText('Could not load the merge editor.')).toHaveLength(1);
  });
});

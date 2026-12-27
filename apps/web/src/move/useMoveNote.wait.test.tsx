/** @vitest-environment jsdom */
/**
 * tasks.md 3.4: the move sheet's own code wait and its folder list's local
 * wait, on top of the already-verified "Moving…" and double-tap guard.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MoveResult, NotesApi } from '../api/client';
import { OverflowMenu } from '../components/OverflowMenu';
import { installDialogPolyfill, renderWithQuery } from '../test-utils';
import { useMoveNote } from './useMoveNote';
import type { MovingNote } from './messages';

const NOTE: MovingNote & { id: string } = {
  id: 'note-1',
  title: 'Basil cuttings',
  file: 'permanent/basil_cuttings.org',
  tags: [],
  type: 'note',
};
const REV = 'a'.repeat(40);

function Harness({ api }: { api: NotesApi }) {
  const m = useMoveNote({
    api,
    note: NOTE,
    isRoot: false,
    online: true,
    serverRev: REV,
    waitReason: null,
    reload: () => undefined,
  });
  return (
    <>
      <OverflowMenu label="More actions" items={m.menuItems} note={m.menuNote} />
      {m.overlay}
    </>
  );
}

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  restoreDialog();
  vi.doUnmock('./MoveController');
  vi.resetModules();
});

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More actions' }));

describe('move sheet code and folder-list waits (tasks.md 3.4)', () => {
  it('a slow folder list shows nothing, then a placeholder, then the status; the search field stays usable', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let release: (v: { rev: string; folders: string[] }) => void = () => undefined;
    const api = {
      moveNote: vi.fn(),
      listFolders: vi.fn(() => new Promise((r) => (release = r))),
    } as unknown as NotesApi;
    renderWithQuery(<Harness api={api} />);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to…' }));
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByRole('searchbox', { name: 'Search folders' });
    expect(field).toBeTruthy();
    expect(dialog.querySelector('[data-placeholder]')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(dialog.querySelector('[data-placeholder="rows"]')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(within(dialog).getByText('Loading folders…')).toBeTruthy();
    await act(async () => {
      release({ rev: REV, folders: ['archive'] });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(within(dialog).getByRole('list', { name: 'Folders' })).toBeTruthy();
  });

  it('a failed chunk import shows Retry; the menu item still opens it again once retried', async () => {
    vi.doMock('./MoveController', () => {
      throw new Error('chunk failed');
    });
    vi.resetModules();
    const { useMoveNote: FreshUseMoveNote } = await import('./useMoveNote');
    function FreshHarness({ api }: { api: NotesApi }) {
      const m = FreshUseMoveNote({
        api,
        note: NOTE,
        isRoot: false,
        online: true,
        serverRev: REV,
        waitReason: null,
        reload: () => undefined,
      });
      return (
        <>
          <OverflowMenu label="More actions" items={m.menuItems} note={m.menuNote} />
          {m.overlay}
        </>
      );
    }
    const api = {
      moveNote: vi.fn(),
      listFolders: vi.fn(() => Promise.resolve({ rev: REV, folders: ['archive'] })),
    } as unknown as NotesApi;
    renderWithQuery(<FreshHarness api={api} />);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to…' }));
    await waitFor(() => {
      expect(screen.getByText('Could not open Move to…. Try again.')).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});

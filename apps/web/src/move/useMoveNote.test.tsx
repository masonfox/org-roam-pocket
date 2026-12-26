/** @vitest-environment jsdom */
/**
 * move-note UI (design variant B): the "Move to…" menu item, the folder sheet
 * and the result toast, against a stub API (no git; the server's own answers
 * are tested in apps/api/test/move-api.test.ts).
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MoveRequest, MoveResult, NotesApi } from '../api/client';
import { ApiError } from '../api/client';
import { OverflowMenu } from '../components/OverflowMenu';
import { installDialogPolyfill, renderWithQuery } from '../test-utils';
import { MOVE_DRAFT_WAITS, MOVE_IN_CONFLICT, moveWaitReason, useMoveNote } from './useMoveNote';
import { beginSave, NOTE_STILL_SAVING } from '../editor/pending-saves';
import {
  MOVE_FOLDERS_FAILED,
  MOVE_NEEDS_CONNECTION,
  MOVE_NO_MATCH,
  MOVE_ONE_AT_A_TIME,
  type MovingNote,
} from './messages';

const FOLDERS = [
  'archive',
  'archive/2026',
  'archive/2026/q4',
  'literature',
  'maps',
  'permanent',
  'projects/website-redesign-2027/research-notes/interviews-and-transcripts-long-name',
];
const NOTE: MovingNote & { id: string } = {
  id: 'note-1',
  title: 'Basil cuttings',
  file: 'permanent/basil_cuttings.org',
  tags: [],
  type: 'note',
};
const REV = 'a'.repeat(40);
const moved = (to: string, type: 'note' | 'moc' = 'note'): MoveResult => ({
  kind: 'moved',
  rev: REV,
  from: NOTE.file,
  to,
  type: { from: 'note', to: type },
});
const refused = (status: number, code: string, message: string): MoveResult => ({
  kind: 'refused',
  status,
  code,
  message,
});

type Send = (id: string, body: MoveRequest) => Promise<MoveResult>;
function makeApi(send: Send = (_id, body) => Promise.resolve(moved(`${body.folder}/b.org`))) {
  const moveNote = vi.fn(send);
  const listFolders = vi.fn(() => Promise.resolve({ rev: REV, folders: FOLDERS }));
  const api = { moveNote, listFolders } as unknown as NotesApi;
  return { api, moveNote, listFolders };
}

interface HarnessProps {
  api: NotesApi;
  online?: boolean;
  isRoot?: boolean;
  waitReason?: string | null;
  note?: (MovingNote & { id: string }) | null;
  reload?: () => void;
}
function Harness({
  api,
  online = true,
  isRoot = false,
  waitReason = null,
  note = NOTE,
  reload = () => undefined,
}: HarnessProps) {
  const m = useMoveNote({ api, note, isRoot, online, serverRev: REV, waitReason, reload });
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
});

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
async function openSheet() {
  openMenu();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Move to…' }));
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByRole('list', { name: 'Folders' });
  return dialog;
}
const row = (dialog: HTMLElement, folder: string) =>
  dialog.querySelector<HTMLButtonElement>(`[data-folder="${folder}"]`)!;

describe('the menu item (AC14)', () => {
  it('is "Move to…", enabled online, and opens the sheet with the note and its folder', async () => {
    const { api } = makeApi();
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    expect(within(dialog).getByRole('heading', { name: 'Move to…' })).toBeTruthy();
    expect(dialog.querySelector('[data-move-subtitle]')!.textContent).toBe(
      'Basil cuttings · now in permanent',
    );
  });

  it('is disabled offline, with the reason in the menu note', () => {
    const { api } = makeApi();
    renderWithQuery(<Harness api={api} online={false} />);
    openMenu();
    const item = screen.getByRole('menuitem', { name: 'Move to…' });
    expect(item.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText(MOVE_NEEDS_CONNECTION)).toBeTruthy();
    fireEvent.click(item);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  for (const reason of [MOVE_DRAFT_WAITS, MOVE_IN_CONFLICT]) {
    it(`is disabled while "${reason}"`, () => {
      const { api } = makeApi();
      renderWithQuery(<Harness api={api} waitReason={reason} />);
      openMenu();
      const item = screen.getByRole('menuitem', { name: 'Move to…' });
      expect(item.getAttribute('aria-disabled')).toBe('true');
      expect(item.getAttribute('aria-describedby')).toBeTruthy();
      expect(screen.getByText(reason)).toBeTruthy();
      fireEvent.click(item);
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  }

  it('is not offered for the root note, without a move API, or before the note loads', () => {
    const { api } = makeApi();
    const { unmount } = renderWithQuery(<Harness api={api} isRoot />);
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    unmount();
    const bare = renderWithQuery(<Harness api={{} as NotesApi} />);
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    bare.unmount();
    renderWithQuery(<Harness api={api} note={null} />);
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });
});

describe('the folder picker (variant B)', () => {
  it('lists the notes root and every folder, name large and parent below; the current folder is disabled', async () => {
    const { api } = makeApi();
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    const rows = [...dialog.querySelectorAll<HTMLButtonElement>('[data-folder]')];
    expect(rows.map((r) => r.dataset.folder)).toEqual(['', ...FOLDERS]);
    // The accessible names read as words, not run together ("q4archive/2026").
    const names = (f: string) => within(dialog).getByRole('button', { name: f });
    expect(names('Notes root')).toBe(row(dialog, ''));
    expect(names('q4 archive/2026')).toBe(row(dialog, 'archive/2026/q4'));
    expect(names('archive in the notes root')).toBe(row(dialog, 'archive'));
    const current = row(dialog, 'permanent');
    expect(names('permanent in the notes root Current')).toBe(current);
    expect(current.getAttribute('aria-disabled')).toBe('true');
    // A deeply nested, long name: the leaf is the name, the whole path is kept in the title.
    const long = row(dialog, FOLDERS.at(-1)!);
    expect(long.textContent).toContain('interviews-and-transcripts-long-name');
    expect(long.querySelector('[title]')!.getAttribute('title')).toBe(
      'projects/website-redesign-2027/research-notes',
    );
  });

  it('picking only selects: the button names the destination, the current folder cannot be picked', async () => {
    const { api, moveNote } = makeApi();
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    const go = within(dialog).getByRole('button', { name: 'Choose a folder' });
    expect((go as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(row(dialog, 'permanent'));
    expect(within(dialog).getByRole('button', { name: 'Choose a folder' })).toBeTruthy();
    fireEvent.click(row(dialog, 'archive/2026'));
    expect(row(dialog, 'archive/2026').getAttribute('aria-pressed')).toBe('true');
    expect(dialog.textContent).toContain('To archive/2026/basil_cuttings.org');
    expect(within(dialog).getByRole('button', { name: 'Move to 2026' })).toBeTruthy();
    expect(moveNote).not.toHaveBeenCalled();
  });

  it('search narrows the list; no match says so; the notes root is a destination named "Notes root"', async () => {
    const { api, moveNote } = makeApi();
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    const field = within(dialog).getByRole('searchbox', { name: 'Search folders' });
    expect(document.activeElement).toBe(field);
    await userEvent.type(field, 'ARCH 2026');
    expect(
      [...dialog.querySelectorAll<HTMLElement>('[data-folder]')].map((r) => r.dataset.folder),
    ).toEqual(['archive/2026', 'archive/2026/q4']);
    await userEvent.clear(field);
    await userEvent.type(field, 'zzz');
    expect(within(dialog).getByText(MOVE_NO_MATCH)).toBeTruthy();
    await userEvent.clear(field);
    await userEvent.type(field, 'notes root');
    fireEvent.click(row(dialog, ''));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to Notes root' }));
    await waitFor(() => expect(moveNote).toHaveBeenCalledOnce());
    expect(moveNote.mock.calls[0]![1].folder).toBe('');
  });

  it('warns before a move that changes the type, and not for one that keeps it', async () => {
    const { api } = makeApi();
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'maps'));
    const warning = dialog.querySelector('[data-move-type-warning]')!;
    expect(warning.textContent).toBe(
      'Moving into maps makes this a MOC in Pocket (its type follows the top-level folder). The file itself does not change.',
    );
    fireEvent.click(row(dialog, 'archive'));
    // archive/ is no type folder: the note stays a note.
    expect(dialog.querySelector('[data-move-type-warning]')).toBeNull();
    fireEvent.click(row(dialog, ''));
    expect(dialog.querySelector('[data-move-type-warning]')).toBeNull();
  });

  it('a file tag outranks the folder: no warning when the tag already decides the type', async () => {
    const { api } = makeApi();
    const tagged: MovingNote & { id: string } = { ...NOTE, tags: ['moc'], type: 'moc' };
    renderWithQuery(<Harness api={api} note={tagged} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'literature'));
    expect(dialog.querySelector('[data-move-type-warning]')).toBeNull();
  });

  it('a folder list that cannot be read shows an error with Retry', async () => {
    const { api, listFolders } = makeApi();
    listFolders.mockRejectedValueOnce(new ApiError(500, 'GET /api/folders failed'));
    renderWithQuery(<Harness api={api} />);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to…' }));
    const dialog = await screen.findByRole('dialog');
    expect((await within(dialog).findByRole('alert')).textContent).toBe(MOVE_FOLDERS_FAILED);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
    await within(dialog).findByRole('list', { name: 'Folders' });
    expect(listFolders).toHaveBeenCalledTimes(2);
  });
});

describe('moving', () => {
  it('sends the folder and the device, closes the sheet, reloads the note and offers Undo', async () => {
    const reload = vi.fn();
    const { api, moveNote } = makeApi(() =>
      Promise.resolve(moved('maps/basil_cuttings.org', 'moc')),
    );
    renderWithQuery(<Harness api={api} reload={reload} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'maps'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to maps' }));
    await screen.findByText('Moved to maps');
    expect(moveNote).toHaveBeenCalledOnce();
    expect(moveNote.mock.calls[0]![0]).toBe('note-1');
    expect(moveNote.mock.calls[0]![1]).toMatchObject({ folder: 'maps', baseRev: REV });
    expect(typeof moveNote.mock.calls[0]![1].device).toBe('string');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
  });

  it('shows Moving… while the request is out and ignores a second press', async () => {
    let finish: (r: MoveResult) => void = () => undefined;
    const { api, moveNote } = makeApi(() => new Promise((r) => (finish = r)));
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'archive'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to archive' }));
    const busy = await within(dialog).findByRole('button', { name: 'Moving…' });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(row(dialog, 'literature'));
    expect(row(dialog, 'literature').getAttribute('aria-pressed')).toBe('false');
    await act(async () => finish(moved('archive/basil_cuttings.org')));
    expect(moveNote).toHaveBeenCalledOnce();
  });

  it('Undo moves the note back to the folder it came from, and says so', async () => {
    const { api, moveNote } = makeApi();
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'archive/2026'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to 2026' }));
    await screen.findByText('Moved to archive/2026');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await screen.findByText('Moved back to permanent');
    expect(moveNote).toHaveBeenCalledTimes(2);
    expect(moveNote.mock.calls[1]![1].folder).toBe('permanent');
    // The Undo leaves no second Undo behind.
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('Undo from a note that started in the notes root names "Notes root"', async () => {
    const { api, moveNote } = makeApi();
    renderWithQuery(<Harness api={api} note={{ ...NOTE, file: 'basil_cuttings.org' }} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'maps'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to maps' }));
    await screen.findByText('Moved to maps');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await screen.findByText('Moved back to Notes root');
    expect(moveNote.mock.calls[1]![1].folder).toBe('');
  });

  it('Undo is there at 3999 ms and gone at 4000 ms', async () => {
    const { api } = makeApi();
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'archive'));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Move to archive' }));
      for (let i = 0; i < 8; i++) await Promise.resolve();
    });
    expect(screen.getByText('Moved to archive')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(3999);
    });
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.queryByText('Moved to archive')).toBeNull();
  });

  it('"unchanged" closes the sheet with a plain toast and no Undo', async () => {
    const { api } = makeApi(() =>
      Promise.resolve({ kind: 'unchanged', rev: REV, path: NOTE.file }),
    );
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'archive'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to archive' }));
    await screen.findByText('Already in archive');
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });
});

describe('refusals keep the sheet open and show the server’s words', () => {
  const collision =
    'A note file named like this already exists in that folder (archive/2026/basil_cuttings.org). Nothing was overwritten or moved.';

  it('a name collision (409 exists): the message, "Pick another folder.", the selection kept, no toast', async () => {
    const { api } = makeApi(() => Promise.resolve(refused(409, 'exists', collision)));
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'archive/2026'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to 2026' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toBe(`${collision} Pick another folder.`);
    expect(row(dialog, 'archive/2026').getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText(/^Moved/u)).toBeNull();
    // Picking another folder clears the message and the move can be sent again.
    fireEvent.click(row(dialog, 'archive'));
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(
      (within(dialog).getByRole('button', { name: 'Move to archive' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it('a folder that is gone (404): the message, the list refreshed, the selection cleared', async () => {
    const message =
      'There is no folder “archive/2026” in the notes, and Pocket does not create folders. Nothing was moved.';
    const { api, listFolders } = makeApi(() =>
      Promise.resolve(refused(404, 'folder-not-found', message)),
    );
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'archive/2026'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to 2026' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toBe(`${message} The list has been refreshed.`);
    await waitFor(() => expect(listFolders).toHaveBeenCalledTimes(2));
    await within(dialog).findByRole('list', { name: 'Folders' });
    expect(within(dialog).getByRole('button', { name: 'Choose a folder' })).toBeTruthy();
  });

  for (const [name, res] of [
    ['a note in conflict (409 conflicted)', refused(409, 'conflicted', MOVE_IN_CONFLICT)],
    [
      'a note that changed (409 changed)',
      refused(409, 'changed', 'This note is no longer where it was.'),
    ],
    [
      'a repository that is busy (503)',
      refused(503, 'busy', 'The notes repository kept changing.'),
    ],
    ['an unreachable remote (502)', refused(502, 'unreachable', 'Could not reach the remote.')],
    [
      'an unknown outcome (504)',
      { kind: 'uncertain', message: 'Could not confirm whether the note was moved.' } as MoveResult,
    ],
  ] as const) {
    it(`${name}: the server's message, sheet open`, async () => {
      const { api } = makeApi(() => Promise.resolve(res));
      renderWithQuery(<Harness api={api} />);
      const dialog = await openSheet();
      fireEvent.click(row(dialog, 'archive'));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Move to archive' }));
      const alert = await within(dialog).findByRole('alert');
      expect(alert.textContent).toBe(
        res.kind === 'refused' || res.kind === 'uncertain' ? res.message : '',
      );
      expect(screen.getByRole('dialog')).toBeTruthy();
    });
  }

  it('going offline between opening and sending: "Moving needs a connection." and nothing is sent', async () => {
    const { api, moveNote } = makeApi(() => Promise.resolve({ kind: 'offline' }));
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'archive'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to archive' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toBe(MOVE_NEEDS_CONNECTION);
    expect(moveNote).toHaveBeenCalledOnce();
  });

  it('a throwing API is an ordinary refusal, not a crash', async () => {
    const { api } = makeApi(() => Promise.reject(new Error('boom')));
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'archive'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to archive' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Could not move the note. Nothing was moved.',
    );
  });

  it('a failed Undo says what the server said', async () => {
    let n = 0;
    const { api } = makeApi(() =>
      Promise.resolve(n++ === 0 ? moved('archive/b.org') : refused(409, 'exists', 'Taken back.')),
    );
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'archive'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to archive' }));
    await screen.findByText('Moved to archive');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await screen.findByText('Taken back.');
  });
});

describe('while a save of the note is out', () => {
  it('a save that starts after the sheet opened refuses the move, claims no status and shows why', async () => {
    const { api, moveNote } = makeApi();
    const claim = vi.fn(() => ({}) as never);
    function Claimed() {
      const m = useMoveNote({
        api,
        note: NOTE,
        isRoot: false,
        online: true,
        serverRev: REV,
        waitReason: null,
        claimStatus: claim,
        reload: () => undefined,
      });
      return (
        <>
          <OverflowMenu label="More actions" items={m.menuItems} note={m.menuNote} />
          {m.overlay}
        </>
      );
    }
    renderWithQuery(<Claimed />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'archive'));
    const end = beginSave(NOTE.id);
    try {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Move to archive' }));
      expect((await within(dialog).findByRole('alert')).textContent).toBe(NOTE_STILL_SAVING);
    } finally {
      end();
    }
    expect(moveNote).not.toHaveBeenCalled();
    // Nothing was claimed, so nothing is left claimed.
    expect(claim).not.toHaveBeenCalled();
  });
});

describe('Cancel', () => {
  it('waits while a move is out (the move cannot be called back) and closes the sheet otherwise', async () => {
    let finish: (r: MoveResult) => void = () => undefined;
    const { api } = makeApi(() => new Promise((r) => (finish = r)));
    renderWithQuery(<Harness api={api} />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'archive'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to archive' }));
    const cancel = await within(dialog).findByRole('button', { name: 'Cancel' });
    expect((cancel as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish(moved('archive/basil_cuttings.org')));
    await screen.findByText('Moved to archive');
    // Opened again, Cancel closes without a request.
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to…' }));
    const again = await screen.findByRole('dialog');
    fireEvent.click(within(again).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('moveWaitReason', () => {
  const none = {
    draft: null,
    sectionNotice: false,
    fieldOpen: false,
    saving: false,
    fromCache: false,
  } as const;
  it('is null when nothing waits on this device', () => {
    expect(moveWaitReason(none)).toBeNull();
  });
  it('names a conflict first, and every kind of unsynced text', () => {
    expect(moveWaitReason({ ...none, draft: 'conflict' })).toBe(MOVE_IN_CONFLICT);
    expect(moveWaitReason({ ...none, draft: 'conflict', saving: true })).toBe(MOVE_IN_CONFLICT);
    for (const waits of [
      { draft: 'elsewhere' },
      { draft: 'unsaved' },
      { sectionNotice: true },
      { fieldOpen: true },
      { saving: true },
      { fromCache: true },
    ] as const) {
      expect(moveWaitReason({ ...none, ...waits })).toBe(MOVE_DRAFT_WAITS);
    }
  });
});

describe('one write at a time', () => {
  it('another write holding the status refuses the move without sending it', async () => {
    const { api, moveNote } = makeApi();
    const claim = vi.fn(() => null);
    function Claimed() {
      const m = useMoveNote({
        api,
        note: NOTE,
        isRoot: false,
        online: true,
        serverRev: REV,
        waitReason: null,
        claimStatus: claim,
        reload: () => undefined,
      });
      return (
        <>
          <OverflowMenu label="More actions" items={m.menuItems} note={m.menuNote} />
          {m.overlay}
        </>
      );
    }
    renderWithQuery(<Claimed />);
    const dialog = await openSheet();
    fireEvent.click(row(dialog, 'archive'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move to archive' }));
    await screen.findByText(MOVE_ONE_AT_A_TIME);
    expect(moveNote).not.toHaveBeenCalled();
  });
});

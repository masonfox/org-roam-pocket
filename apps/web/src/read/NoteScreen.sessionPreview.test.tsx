/** @vitest-environment jsdom */
/**
 * Session previews in `NoteScreen` (design.md decision 4; session-preview
 * spec). Task 6.2 (render apart from `verified`), 6.4 (hold every
 * note-writing control) and 6.5 (every outcome of the check).
 */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type NoteResponse, type NotesApi } from '../api/client';
import { PreviewMemory, noteViewKey } from '../api/preview-memory';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { CHECKING_FOR_CHANGES, CHECK_FAILED, NOTE_NOT_FOUND, NoteScreen } from './NoteScreen';
import { NOTE, lookup } from './note-fixture';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

const KEY = noteViewKey('note-1');

/** A memory already holding a left preview of `note` for note-1 (design 2). */
function memoryWith(note: NoteResponse = NOTE): PreviewMemory<NoteResponse> {
  const memory = new PreviewMemory<NoteResponse>();
  memory.offer(KEY, note, memory.currentGeneration());
  memory.leave(KEY, null);
  return memory;
}

function heldApi(): {
  api: NotesApi;
  release: (n: NoteResponse) => void;
  getNote: ReturnType<typeof vi.fn>;
} {
  let resolve!: (n: NoteResponse) => void;
  const getNote = vi.fn<NotesApi['getNote']>(() => new Promise((r) => (resolve = r)));
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    getNote,
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    saveNote: () => Promise.reject(new Error('unused')),
  };
  return { api, getNote, release: (n) => resolve(n) };
}

describe('session preview (6.2): first frame and remount', () => {
  it('shows the preview text at once, still sends the GET, and onLoaded waits for it', async () => {
    const memory = memoryWith(NOTE);
    const { api, getNote, release } = heldApi();
    const onLoaded = vi.fn();
    render(
      <NoteScreen
        id="note-1"
        api={api}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
        onLoaded={onLoaded}
      />,
    );
    // First frame: the preview, not a placeholder, not "Loading note…".
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    expect(screen.queryByText('Loading note…')).toBeNull();
    expect(getNote).toHaveBeenCalledTimes(1);
    expect(onLoaded).not.toHaveBeenCalled();
    await act(async () => release(NOTE));
    await waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(CHECKING_FOR_CHANGES)).toBeNull();
  });

  it('an identical answer remounts nothing: the body node stays the same element', async () => {
    const memory = memoryWith(NOTE);
    const { api, release } = heldApi();
    render(
      <NoteScreen
        id="note-1"
        api={api}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    const body = document.querySelector('[data-note-body]');
    expect(body).not.toBeNull();
    await act(async () => release(NOTE));
    await waitFor(() => expect(screen.queryByText(CHECKING_FOR_CHANGES)).toBeNull());
    expect(document.querySelector('[data-note-body]')).toBe(body);
  });
});

describe('session preview (6.4): every note-writing control waits', () => {
  it('Edit does nothing and says "Checking for changes…"; re-enabled once verified', async () => {
    const memory = memoryWith(NOTE);
    const { api, release } = heldApi();
    vi.useFakeTimers();
    try {
      render(
        <NoteScreen
          id="note-1"
          api={api}
          lookup={lookup}
          onOpen={() => undefined}
          previewMemory={memory}
        />,
      );
      screen.getByRole('heading', { level: 1, name: 'Sample Pond' });
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(screen.getByText(CHECKING_FOR_CHANGES)).toBeTruthy();
      fireEvent.click(screen.getByRole('radio', { name: 'Edit' }));
      expect(screen.queryByRole('textbox', { name: 'Note text' })).toBeNull();
      await act(async () => {
        release(NOTE);
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(document.querySelector('[data-note-checking]')).toBeNull();
      expect(screen.getByRole('radio', { name: 'Edit' }).hasAttribute('disabled')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('defect fix: a fast check never dims a control or shows "Checking for changes…"', async () => {
    const memory = memoryWith(NOTE);
    const { api, release } = heldApi();
    render(
      <NoteScreen
        id="note-1"
        api={api}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    // Still well inside the 200 ms grace period: no ambient text, controls look normal.
    expect(screen.queryByText(CHECKING_FOR_CHANGES)).toBeNull();
    const pencil = screen.getByRole('button', { name: 'Edit “Plants”' });
    expect(pencil.hasAttribute('disabled')).toBe(false);
    await act(async () => release(NOTE));
    await waitFor(() => expect(document.querySelector('[data-note-checking]')).toBeNull());
    expect(screen.queryByText(CHECKING_FOR_CHANGES)).toBeNull();
  });

  it('defect fix: a tap during the quiet grace period still writes nothing, saying why', async () => {
    // CHECKING_FOR_CHANGES only shows once useWait's 200 ms placeholder
    // boundary passes (a real Date.now() clock, not reset by the tap).
    // Fake timers + an explicit advance make that deterministic instead of
    // racing a real 200 ms sleep against findByText's poll.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const memory = memoryWith(NOTE);
      const { api, release } = heldApi();
      render(
        <NoteScreen
          id="note-1"
          api={api}
          lookup={lookup}
          onOpen={() => undefined}
          previewMemory={memory}
        />,
      );
      await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
      const pencil = screen.getByRole('button', { name: 'Edit “Plants”' });
      expect(pencil.hasAttribute('disabled')).toBe(false);
      await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(pencil);
      expect(screen.queryByRole('textbox')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(screen.getAllByText(CHECKING_FOR_CHANGES).length).toBeGreaterThan(0);
      await act(async () => release(NOTE));
    } finally {
      vi.useRealTimers();
    }
  });

  it('a heading pencil opens nothing while checking (disabled, same as every other write wait)', async () => {
    const memory = memoryWith(NOTE);
    const { api } = heldApi();
    vi.useFakeTimers();
    try {
      render(
        <NoteScreen
          id="note-1"
          api={api}
          lookup={lookup}
          onOpen={() => undefined}
          previewMemory={memory}
        />,
      );
      screen.getByRole('heading', { level: 1, name: 'Sample Pond' });
      act(() => {
        vi.advanceTimersByTime(200);
      });
      const pencil = screen.getByRole('button', { name: 'Edit “Plants”' });
      expect(pencil).toHaveProperty('disabled', true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the overflow menu (Move/Delete/Link) shows disabled items saying "Checking for changes…"', async () => {
    // Same 200 ms useWait boundary as above: advance the fake clock
    // explicitly rather than racing a real sleep against findByText's poll.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const memory = memoryWith(NOTE);
      const { api } = heldApi();
      render(
        <NoteScreen
          id="note-1"
          api={api}
          lookup={lookup}
          onOpen={() => undefined}
          previewMemory={memory}
        />,
      );
      await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
      await userEvent
        .setup({ advanceTimers: vi.advanceTimersByTime })
        .click(screen.getByRole('button', { name: 'More actions' }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(screen.getAllByText(CHECKING_FOR_CHANGES).length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('session preview (6.5): outcomes of the check', () => {
  it('changed elsewhere: the new text replaces the preview without user action', async () => {
    const memory = memoryWith(NOTE);
    const { api, release } = heldApi();
    render(
      <NoteScreen
        id="note-1"
        api={api}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    const changed: NoteResponse = { ...NOTE, rev: 'r2', text: `${NOTE.text}\n** New\n` };
    await act(async () => release(changed));
    await waitFor(() => expect(document.querySelector('[data-note-checking]')).toBeNull());
    expect(screen.getAllByText('New').length).toBeGreaterThan(0);
    // Verified: Edit now opens for real.
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    await screen.findByRole('textbox', { name: 'Note text' });
  });

  it('404: the preview is dropped and the usual not-found state is shown', async () => {
    const memory = memoryWith(NOTE);
    const getNote = vi.fn<NotesApi['getNote']>().mockRejectedValue(new ApiError(404, 'not found'));
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      getNote,
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    render(
      <NoteScreen
        id="note-1"
        api={api}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
      />,
    );
    // The preview shows first (the check has not settled yet).
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    await screen.findByText(NOTE_NOT_FOUND);
    expect(screen.queryByRole('heading', { level: 1, name: 'Sample Pond' })).toBeNull();
    expect(memory.take(KEY)).toBeNull();
  });

  it('any other failure: the preview stays, read-only, with "Could not check for changes." and Retry', async () => {
    const memory = memoryWith(NOTE);
    const getNote = vi
      .fn<NotesApi['getNote']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(NOTE);
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      getNote,
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    render(
      <NoteScreen
        id="note-1"
        api={api}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    await screen.findByText(CHECK_FAILED);
    // Still read-only.
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    expect(screen.queryByRole('textbox', { name: 'Note text' })).toBeNull();
    const retryButton = screen.getByRole('button', { name: 'Retry' });
    retryButton.focus();
    await userEvent.click(retryButton);
    await waitFor(() => expect(document.querySelector('[data-note-check-failed]')).toBeNull());
    expect(getNote).toHaveBeenCalledTimes(2);
    // Removing the focused Retry button must not drop focus to <body>
    // (loading-feedback spec).
    expect(document.activeElement).not.toBe(document.body);
  });

  it('fromCache: the device copy takes the preview\'s place, "From cache" shown, editing disabled', async () => {
    const memory = memoryWith(NOTE);
    const cached: NoteResponse = { ...NOTE, fromCache: '2026-12-20T00:00:00.000Z' };
    const getNote = vi.fn<NotesApi['getNote']>().mockResolvedValue(cached);
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      getNote,
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    render(
      <NoteScreen
        id="note-1"
        api={api}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    await screen.findByText(/From cache/u);
    // Editing stays disabled on the device copy: switching to Edit shows the
    // offline empty state, not the editor (existing "From cache" behaviour).
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    expect(screen.queryByRole('textbox', { name: 'Note text' })).toBeNull();
    expect(screen.getByText('Editing needs a connection')).toBeTruthy();
  });

  it('a late answer after moving to another note never reaches the screen now shown', async () => {
    const memory = memoryWith(NOTE);
    const { api, release } = heldApi();
    const { rerender } = render(
      <NoteScreen
        key="note-1"
        id="note-1"
        api={api}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    const other: NoteResponse = {
      ...NOTE,
      id: 'note-2',
      title: 'Other Pond',
      text: NOTE.text.replace('#+title: Sample Pond', '#+title: Other Pond'),
    };
    const otherApi: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      getNote: () => Promise.resolve(other),
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    rerender(
      <NoteScreen
        key="note-2"
        id="note-2"
        api={otherApi}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Other Pond' });
    // The first screen's GET settles after leaving: nothing of it reaches note-2's screen.
    await act(async () => release(NOTE));
    expect(screen.getByRole('heading', { level: 1, name: 'Other Pond' })).toBeTruthy();
  });
});

describe('6.1 interplay: a reason to skip the preview still runs the cold path', () => {
  it('"Open as note" (editOnOpen) never shows a preview, even with one stored', async () => {
    const memory = memoryWith(NOTE);
    const { api, release } = heldApi();
    render(
      <NoteScreen
        id="note-1"
        api={api}
        lookup={lookup}
        onOpen={() => undefined}
        previewMemory={memory}
        editOnOpen
      />,
    );
    // Cold load: the placeholder/no-content state, not the preview's heading.
    expect(screen.queryByRole('heading', { level: 1, name: 'Sample Pond' })).toBeNull();
    await act(async () => release(NOTE));
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
  });
});

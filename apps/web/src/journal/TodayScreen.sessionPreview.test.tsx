/** @vitest-environment jsdom */
/**
 * Session previews in `TodayScreen` (design.md decision 4; session-preview
 * spec). Task 6.3 (render by date and node id), 6.4 (hold every
 * note-writing control) and 6.5 (every outcome of the check).
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  type IndexNode,
  type IndexSnapshot,
  type NoteResponse,
  type NotesApi,
} from '../api/client';
import { createQueryClient } from '../api/queries';
import { PreviewMemory, dayViewKey } from '../api/preview-memory';
import { buildLookup } from '../read/lookup';
import { CHECKING_FOR_CHANGES, CHECK_FAILED } from '../read/preview-rules';
import { installDialogPolyfill } from '../test-utils';
import { TodayScreen, type TodayScreenProps } from './TodayScreen';
import type { Clock } from './clock';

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
const DAY_A = '2026-12-20';
const DAY_B = '2026-12-21';
const NODE_A: IndexNode = {
  id: 'day-a',
  title: 'Day A',
  aliases: [],
  file: `journal/${DAY_A}.org`,
  level: 0,
  olp: null,
  tags: [],
  type: 'journal',
};
const NODE_B: IndexNode = {
  id: 'day-b',
  title: 'Day B',
  aliases: [],
  file: `journal/${DAY_B}.org`,
  level: 0,
  olp: null,
  tags: [],
  type: 'journal',
};
const NOTE_A: NoteResponse = { ...NODE_A, rev: 'ra1', text: '* Frost\n* Beds\n', backlinks: [] };
const NOTE_B: NoteResponse = { ...NODE_B, rev: 'rb1', text: '* Walk\n', backlinks: [] };
const INDEX: IndexSnapshot = {
  rev: 'r1',
  builtAt: '',
  nodes: [NODE_A, NODE_B],
  links: [],
  root: null,
};
const clock: Clock = () => new Date(`${DAY_A}T12:00:00`);

/** A memory already holding a left preview of `note` for `key` (design 2). */
function memoryWith(key: string, note: NoteResponse): PreviewMemory<NoteResponse> {
  const memory = new PreviewMemory<NoteResponse>();
  memory.offer(key, note, memory.currentGeneration());
  memory.leave(key, null);
  return memory;
}

function heldApi(): {
  api: NotesApi;
  release: (id: string, n: NoteResponse) => void;
  getNote: ReturnType<typeof vi.fn>;
} {
  const resolvers = new Map<string, (n: NoteResponse) => void>();
  const getNote = vi.fn<NotesApi['getNote']>((id) => new Promise((r) => resolvers.set(id, r)));
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    getNote,
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    saveNote: () => Promise.reject(new Error('unused')),
  };
  return {
    api,
    getNote,
    release: (id, n) => resolvers.get(id)?.(n),
  };
}

function renderToday(
  over: Partial<TodayScreenProps> & { api: NotesApi },
  date: string | null = DAY_A,
) {
  const client = createQueryClient();
  const result = render(
    <QueryClientProvider client={client}>
      <TodayScreen
        date={date}
        clock={clock}
        index={INDEX}
        indexError={false}
        lookup={buildLookup(INDEX)}
        onOpen={() => undefined}
        onDay={() => undefined}
        onRetryIndex={() => undefined}
        {...over}
      />
    </QueryClientProvider>,
  );
  return {
    ...result,
    goTo: (
      nextDate: string | null,
      nextOver: Partial<TodayScreenProps> & { api: NotesApi } = over,
    ) =>
      result.rerender(
        <QueryClientProvider client={client}>
          <TodayScreen
            date={nextDate}
            clock={clock}
            index={INDEX}
            indexError={false}
            lookup={buildLookup(INDEX)}
            onOpen={() => undefined}
            onDay={() => undefined}
            onRetryIndex={() => undefined}
            {...nextOver}
          />
        </QueryClientProvider>,
      ),
  };
}

describe('session preview (6.3): first frame and remount', () => {
  it('shows the day preview text at once and still sends the GET', async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const { api, getNote } = heldApi();
    renderToday({ api, previewMemory: memory });
    await screen.findByText('Frost');
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(getNote.mock.calls[0]?.[0]).toBe('day-a');
  });

  it('an identical answer remounts nothing: the body node stays the same element', async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const { api, release } = heldApi();
    renderToday({ api, previewMemory: memory });
    await screen.findByText('Frost');
    const body = document.querySelector('[data-day-body]');
    expect(body).not.toBeNull();
    await act(async () => release('day-a', NOTE_A));
    await waitFor(() => expect(document.querySelector('[data-day-checking]')).toBeNull());
    expect(document.querySelector('[data-day-body]')).toBe(body);
  });
});

describe('session preview (6.3): matches exactly', () => {
  it('no index yet shows no preview', async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const { api } = heldApi();
    renderToday({ api, previewMemory: memory, index: null });
    expect(screen.queryByText('Frost')).toBeNull();
  });

  it("day stepping with a slow answer never shows the first day's text under the second", async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    memory.offer(dayViewKey(DAY_B), NOTE_B, memory.currentGeneration());
    memory.leave(dayViewKey(DAY_B), null);
    const { api } = heldApi();
    const { goTo } = renderToday({ api, previewMemory: memory });
    await screen.findByText('Frost');
    goTo(DAY_B, { api, previewMemory: memory });
    await screen.findByText('Walk');
    expect(screen.queryByText('Frost')).toBeNull();
  });

  it("the day's note changed (a different index entry): no preview", async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const { api } = heldApi();
    const otherNode: IndexNode = { ...NODE_A, id: 'day-a-renamed' };
    const index: IndexSnapshot = { ...INDEX, nodes: [otherNode, NODE_B] };
    renderToday({ api, previewMemory: memory, index });
    expect(screen.queryByText('Frost')).toBeNull();
  });

  it("the day's note is gone (no index entry for the date): no preview", async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const { api } = heldApi();
    const index: IndexSnapshot = { ...INDEX, nodes: [NODE_B] };
    renderToday({ api, previewMemory: memory, index });
    expect(screen.queryByText('Frost')).toBeNull();
  });
});

describe('session preview (6.3): queue and Quick Add during the check', () => {
  it('Quick Add keeps working while the day is being checked', async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const { api } = heldApi();
    renderToday({ api, previewMemory: memory });
    await screen.findByText('Frost');
    const field = screen.getByRole('textbox', { name: 'New topic for today' });
    expect(field).not.toHaveProperty('disabled', true);
    fireEvent.change(field, { target: { value: 'New entry' } });
    expect((field as HTMLTextAreaElement).value).toBe('New entry');
  });

  it('a live queued card is shown from the queue, not held back by the preview', async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const { api } = heldApi();
    renderToday({
      api,
      previewMemory: memory,
      queueState: {
        loaded: true,
        loadError: null,
        sending: null,
        persistence: 'granted',
        entries: [
          {
            v: 1,
            id: 'q1',
            capturedAt: `${DAY_A}T09:00:00`,
            date: DAY_A,
            target: 'journal-new-topic',
            text: 'Queued topic',
            device: 'test-device',
            order: 1,
          },
        ],
      },
    });
    await screen.findByText('Frost');
    expect(screen.getByText('Queued topic')).toBeTruthy();
  });
});

describe('session preview (6.4): every note-writing control waits', () => {
  it('a heading pencil opens nothing while checking and says why via the toast host', async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const { api } = heldApi();
    const showToast = vi.fn();
    renderToday({ api, previewMemory: memory, showToast });
    await screen.findByText('Frost');
    const pencil = screen.getByRole('button', { name: 'Edit “Frost”' });
    fireEvent.click(pencil);
    expect(screen.queryByRole('textbox', { name: 'Edit “Frost”' })).toBeNull();
    expect(showToast).toHaveBeenCalledWith({ message: CHECKING_FOR_CHANGES });
  });

  it('defect fix: a fast check never dims the pencil or shows "Checking for changes…"', async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const { api, release } = heldApi();
    renderToday({ api, previewMemory: memory });
    await screen.findByText('Frost');
    expect(screen.queryByText(CHECKING_FOR_CHANGES)).toBeNull();
    const pencil = screen.getByRole('button', { name: 'Edit “Frost”' });
    expect(pencil.hasAttribute('disabled')).toBe(false);
    await act(async () => release('day-a', NOTE_A));
    await waitFor(() => expect(document.querySelector('[data-day-checking]')).toBeNull());
  });

  it('after 200 ms the pencil is dimmed and disabled while checking', async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const { api } = heldApi();
    vi.useFakeTimers();
    try {
      renderToday({ api, previewMemory: memory });
      screen.getByText('Frost');
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(screen.getByText(CHECKING_FOR_CHANGES)).toBeTruthy();
      const pencil = screen.getByRole('button', { name: 'Edit “Frost”' });
      expect(pencil).toHaveProperty('disabled', true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('session preview (6.5): outcomes of the check', () => {
  it('changed elsewhere: the new text replaces the preview without user action', async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const { api, release } = heldApi();
    renderToday({ api, previewMemory: memory });
    await screen.findByText('Frost');
    const changed: NoteResponse = { ...NOTE_A, rev: 'ra2', text: `${NOTE_A.text}* New\n` };
    await act(async () => release('day-a', changed));
    await waitFor(() => expect(document.querySelector('[data-day-checking]')).toBeNull());
    expect(screen.getByText('New')).toBeTruthy();
    const pencil = screen.getByRole('button', { name: 'Edit “Frost”' });
    expect(pencil.hasAttribute('disabled')).toBe(false);
  });

  it('404: the preview is dropped and the usual not-found state is shown', async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const getNote = vi.fn<NotesApi['getNote']>().mockRejectedValue(new ApiError(404, 'not found'));
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      getNote,
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    renderToday({ api, previewMemory: memory });
    // The preview shows first (the check has not settled yet).
    await screen.findByText('Frost');
    await waitFor(() => expect(screen.queryByText('Frost')).toBeNull(), WAIT);
    expect(screen.getByText('Could not load this day.')).toBeTruthy();
    expect(memory.take(dayViewKey(DAY_A))).toBeNull();
  });

  it('any other failure: the preview stays, read-only, with "Could not check for changes." and Retry', async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const getNote = vi
      .fn<NotesApi['getNote']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(NOTE_A);
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      getNote,
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    renderToday({ api, previewMemory: memory });
    await screen.findByText('Frost');
    await screen.findByText(CHECK_FAILED);
    // Still read-only.
    const pencil = screen.getByRole('button', { name: 'Edit “Frost”' });
    expect(pencil).toHaveProperty('disabled', true);
    const retryButton = screen.getByRole('button', { name: 'Retry' });
    retryButton.focus();
    fireEvent.click(retryButton);
    await waitFor(() => expect(document.querySelector('[data-day-check-failed]')).toBeNull());
    expect(getNote).toHaveBeenCalledTimes(2);
    // Removing the focused Retry button must not drop focus to <body>
    // (loading-feedback spec).
    expect(document.activeElement).not.toBe(document.body);
  });

  it("fromCache: the device copy takes the preview's place and the check is no longer active", async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const cached: NoteResponse = { ...NOTE_A, fromCache: '2026-12-20T00:00:00.000Z' };
    const getNote = vi.fn<NotesApi['getNote']>().mockResolvedValue(cached);
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      getNote,
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    renderToday({
      api,
      previewMemory: memory,
      queueState: {
        loaded: true,
        loadError: null,
        sending: null,
        persistence: 'granted',
        entries: [],
      },
    });
    await screen.findByText('Frost');
    await waitFor(() => expect(document.querySelector('[data-day-checking]')).toBeNull());
    expect(screen.queryByText(CHECKING_FOR_CHANGES)).toBeNull();
    expect(getNote).toHaveBeenCalled();
  });

  it('a late answer after moving to another day never reaches the screen now shown', async () => {
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A);
    const { api, release } = heldApi();
    const { goTo } = renderToday({ api, previewMemory: memory });
    await screen.findByText('Frost');
    goTo(DAY_B, { api, previewMemory: memory });
    // The first day's own slow GET settles after leaving: nothing of it reaches day B's screen.
    await act(async () => release('day-a', NOTE_A));
    expect(screen.queryByText('Frost')).toBeNull();
  });
});

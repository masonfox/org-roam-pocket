/** @vitest-environment jsdom */
/**
 * Server data through TanStack Query (design.md D14), with the behaviour the
 * hand-written loading had: a failed index shows the failure and Retry (also
 * offline, where Query would otherwise wait), a note opened again loads again,
 * and the save flow's reload after Done updates the note's cache entry.
 */
import { EditorView } from '@codemirror/view';
import {
  focusManager,
  onlineManager,
  QueryClientProvider,
  QueryObserver,
} from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { NOTE, lookup } from '../read/note-fixture';
import { NoteScreen } from '../read/NoteScreen';
import { markOpenedEntry } from '../shell/history';
import {
  appReady,
  flushQueued,
  installDialogPolyfill,
  installMatchMedia,
  type FakeDarkQuery,
} from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import {
  httpApi,
  type IndexSnapshot,
  type NoteResponse,
  type NotesApi,
  type SaveResult,
  type Task,
  type TasksSnapshot,
} from './client';
import { NOTE_STILL_SAVING } from '../editor/pending-saves';
import { createQueryClient, queryKeys, tasksQuery } from './queries';

const INDEX: IndexSnapshot = {
  rev: 'r1',
  builtAt: '2026-12-14T00:00:00.000Z',
  nodes: [{ ...NOTE, level: 0 }],
  links: [],
};

let mq: FakeDarkQuery;
let restoreDialog: () => void;
beforeAll(() => {
  // jsdom has no layout: CodeMirror measures ranges when scrolling the cursor into view.
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect() as DOMRect;
});
beforeEach(() => {
  window.localStorage.clear();
  mq = installMatchMedia(false);
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  mq.restore();
  restoreDialog();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '#');
});

async function openApp(hash: string, api: NotesApi) {
  window.history.replaceState(null, '', hash);
  markOpenedEntry();
  render(
    <ThemeProvider>
      <App api={api} />
    </ThemeProvider>,
  );
  await appReady();
}

const unused = () => Promise.reject(new Error('unused'));
/** Text on screen, not its copy in the screen-reader status line. */
const ON_SCREEN = { ignore: 'script, style, [role="status"]' };

describe('the index query', () => {
  it('a failed index shows the failure and Retry on Find; Retry loads it', async () => {
    const getIndex = vi
      .fn<NotesApi['getIndex']>()
      .mockRejectedValueOnce(new Error('index down'))
      .mockResolvedValueOnce(INDEX);
    await openApp('#/find', {
      getIndex,
      getNote: unused,
      search: unused,
      saveNote: unused,
      createNote: unused,
    });
    const main = document.getElementById('main')!;
    expect(await within(main).findByText('Could not load the note list.', ON_SCREEN)).toBeTruthy();
    await userEvent.click(within(main).getByRole('button', { name: 'Retry' }));
    expect(await within(main).findByRole('button', { name: /Sample Pond/u })).toBeTruthy();
    expect(getIndex).toHaveBeenCalledTimes(2);
  });

  it('offline, a failed index still shows the failure and Retry (no waiting for a connection)', async () => {
    // Query's own idea of the connection (it does not read navigator.onLine).
    onlineManager.setOnline(false);
    try {
      const getIndex = vi.fn<NotesApi['getIndex']>(() => Promise.reject(new TypeError('offline')));
      await openApp('#/find', {
        getIndex,
        getNote: unused,
        search: unused,
        saveNote: unused,
        createNote: unused,
      });
      const main = document.getElementById('main')!;
      expect(
        await within(main).findByText('Could not load the note list.', ON_SCREEN),
      ).toBeTruthy();
      expect(within(main).getByRole('button', { name: 'Retry' })).toBeTruthy();
      expect(getIndex).toHaveBeenCalledTimes(1);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  /** Opens Find on an index that keeps failing: a query the defaults would refetch. */
  async function failedIndex() {
    const getIndex = vi.fn<NotesApi['getIndex']>(() => Promise.reject(new Error('index down')));
    await openApp('#/find', {
      getIndex,
      getNote: unused,
      search: unused,
      saveNote: unused,
      createNote: unused,
    });
    await within(document.getElementById('main')!).findByText(
      'Could not load the note list.',
      ON_SCREEN,
    );
    expect(getIndex).toHaveBeenCalledTimes(1);
    return getIndex;
  }

  it('is not refetched when the window regains focus', async () => {
    const getIndex = await failedIndex();
    try {
      act(() => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
      await flushQueued();
      expect(getIndex).toHaveBeenCalledTimes(1);
    } finally {
      focusManager.setFocused(undefined);
    }
  });

  it('is not refetched when the device reconnects', async () => {
    const getIndex = await failedIndex();
    try {
      act(() => {
        onlineManager.setOnline(false);
        onlineManager.setOnline(true);
      });
      await flushQueued();
      expect(getIndex).toHaveBeenCalledTimes(1);
    } finally {
      onlineManager.setOnline(true);
    }
  });
});

describe('the note query', () => {
  it('a note opened again shows a read-only preview at once, and sends a second GET', async () => {
    // "Checking for changes…" only shows once the wait's 200 ms placeholder
    // boundary passes (loading/useWait PLACEHOLDER_MS, a real Date.now()
    // clock). Fake timers + an explicit advance make that boundary
    // deterministic instead of racing a real 200 ms sleep against
    // findByText's poll (see NoteScreen/TodayScreen sessionPreview tests
    // and QuickSearch.indexWait.test.tsx for the same pattern).
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      let release!: () => void;
      const getNote = vi
        .fn<NotesApi['getNote']>()
        .mockResolvedValueOnce(NOTE)
        .mockReturnValueOnce(new Promise((resolve) => (release = () => resolve(NOTE))));
      await openApp('#/note/note-1', {
        getIndex: () => Promise.resolve(INDEX),
        getNote,
        search: unused,
        createNote: unused,
        saveNote: unused,
      });
      await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
      const tabBar = screen
        .getAllByRole('navigation', { name: 'Primary' })
        .find((n) => n.closest('aside') === null)!;
      await user.click(within(tabBar).getByRole('link', { name: 'Find' }));
      await user.click(
        await within(document.getElementById('main')!).findByRole('button', {
          name: /Sample Pond/u,
        }),
      );
      // The session preview (loading-continuity): the last server copy shows at
      // once, read-only, while the second GET is still sent and awaited.
      await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
      await waitFor(() => expect(getNote).toHaveBeenCalledTimes(2));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(screen.getByText('Checking for changes…')).toBeTruthy();
      await act(async () => {
        release();
        await vi.advanceTimersByTimeAsync(0);
      });
      await flushQueued();
      await waitFor(() => expect(screen.queryByText('Checking for changes…')).toBeNull());
      await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
      expect(screen.getByRole('radio', { name: 'Edit' }).hasAttribute('disabled')).toBe(false);
      expect(getNote).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('after Done, the save flow reload puts the server note in the cache', async () => {
    let note: NoteResponse = NOTE;
    const api: NotesApi = {
      getIndex: unused,
      search: unused,
      createNote: unused,
      getNote: () => Promise.resolve(note),
      saveNote: (_id, body): Promise<SaveResult> => {
        note = { ...note, rev: 'r2', text: body.text };
        return Promise.resolve({ kind: 'saved', rev: 'r2', changed: true });
      },
    };
    const client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <NoteScreen id="note-1" api={api} lookup={lookup} onOpen={() => undefined} />
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    expect(client.getQueryData<NoteResponse>(queryKeys.note('note-1'))?.rev).toBe('r1');
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    const content = await screen.findByRole('textbox', { name: 'Note text' });
    const view = EditorView.findFromDOM(content)!;
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: '\nTyped here.' },
        userEvent: 'input.type',
      });
    });
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() =>
      expect(client.getQueryData<NoteResponse>(queryKeys.note('note-1'))?.rev).toBe('r2'),
    );
    expect(client.getQueryData<NoteResponse>(queryKeys.note('note-1'))?.text).toContain(
      'Typed here.',
    );
  });

  /**
   * One note on a server whose GETs answer with the note as it was when the
   * request was made, optionally held until released, and whose saves can be
   * held too. `gets` counts GETs; `saves` has one promise per save, settled
   * once the save has answered.
   */
  function gatedServer() {
    let note: NoteResponse = NOTE;
    let n = 1;
    const held: (() => void)[] = [];
    const saves: Promise<unknown>[] = [];
    const state = { holdGets: false, saveGate: null as Promise<void> | null, gets: 0 };
    const api: NotesApi = {
      getIndex: unused,
      search: unused,
      createNote: unused,
      getNote: () => {
        state.gets += 1;
        const snapshot = note;
        if (!state.holdGets) return Promise.resolve(snapshot);
        return new Promise((resolve) => held.push(() => resolve(snapshot)));
      },
      saveNote: (_id, body): Promise<SaveResult> => {
        const save = (async (): Promise<SaveResult> => {
          if (state.saveGate) await state.saveGate;
          note = { ...note, rev: `r${++n}`, text: body.text };
          return { kind: 'saved', rev: note.rev, changed: true };
        })();
        saves.push(save.then(settle, settle));
        return save;
      },
    };
    /** The server's note changes (another device saved it). */
    const setNote = (next: NoteResponse) => (note = next);
    return { api, state, held, saves, setNote };
  }
  const settle = () => undefined;

  async function typeInEditor(line: string) {
    const content = await screen.findByRole('textbox', { name: 'Note text' });
    const view = EditorView.findFromDOM(content)!;
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: `\n${line}` },
        userEvent: 'input.type',
      });
    });
  }

  const cached = (client: ReturnType<typeof createQueryClient>) =>
    client.getQueryData<NoteResponse>(queryKeys.note('note-1'));

  it('each Done reloads with its own request: a later save is not answered by an earlier reload', async () => {
    const server = gatedServer();
    const client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <NoteScreen id="note-1" api={server.api} lookup={lookup} onOpen={() => undefined} />
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    server.state.holdGets = true;
    // Done without a change: its reload (of r1) is held.
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    await screen.findByRole('textbox', { name: 'Note text' });
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(server.held).toHaveLength(1));
    // Edit again and save r2; its reload must be a request of its own.
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    await typeInEditor('Second visit.');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    // The save flow reads the note after saving (held second); once that
    // answers, the editor exits and this exit's reload (r2) must be a request
    // of its own, not the first reload still in flight.
    await waitFor(() => expect(server.held).toHaveLength(2));
    act(() => server.held[1]!());
    await waitFor(() => expect(server.held).toHaveLength(3));
    // The newer reload answers first, the first one (r1) last.
    act(() => server.held[2]!());
    act(() => server.held[0]!());
    await flushQueued();
    await waitFor(() => expect(cached(client)?.rev).toBe('r2'));
    expect(screen.getByText(/Second visit\./u)).toBeTruthy();
  });

  /** The note screen for note-1, or nothing; `key` makes each a new screen. */
  const noteScreen = (
    client: ReturnType<typeof createQueryClient>,
    api: NotesApi,
    key: string | null,
  ) => (
    <QueryClientProvider client={client}>
      {key !== null && (
        <NoteScreen key={key} id="note-1" api={api} lookup={lookup} onOpen={() => undefined} />
      )}
    </QueryClientProvider>
  );

  /** Closes the note and waits until its cache entry is gone, so opening it again loads it. */
  async function closeNote(
    rerender: (ui: React.ReactElement) => void,
    client: ReturnType<typeof createQueryClient>,
    api: NotesApi,
  ) {
    rerender(noteScreen(client, api, null));
    await waitFor(() => expect(cached(client)).toBeUndefined());
  }

  const NEWER: NoteResponse = {
    ...NOTE,
    rev: 'r9',
    text: `${NOTE.text}\nSaved on another device.\n`,
  };

  it('a save that settles after the note was closed and reopened leaves the reopened note alone', async () => {
    const server = gatedServer();
    const client = createQueryClient();
    const { rerender } = render(noteScreen(client, server.api, 'first'));
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    let releaseSave!: () => void;
    server.state.saveGate = new Promise((r) => (releaseSave = r));
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    await typeInEditor('Typed before leaving.');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(server.saves).toHaveLength(1));
    // Leave while the save is pending; once the note is evicted, open it
    // again: a fresh GET loads the server's newer revision. The unsent text
    // stays that save's until it settles: no editor opens on it meanwhile
    // (one owner per note, round 2 GC).
    await closeNote(rerender, client, server.api);
    server.setNote(NEWER);
    const gets = server.state.gets;
    rerender(noteScreen(client, server.api, 'second'));
    await screen.findByText(NOTE_STILL_SAVING);
    expect(screen.queryByRole('textbox', { name: 'Note text' })).toBeNull();
    expect(server.state.gets).toBe(gets + 1);
    expect(cached(client)).toEqual(NEWER);
    // The first screen's save settles now: nothing it does reaches the reopened note.
    releaseSave();
    await act(async () => server.saves[0]);
    // The save flow reads the note once the save has answered; the exit follows it.
    await waitFor(() => expect(server.state.gets).toBe(gets + 2));
    await flushQueued();
    // Neither its text nor its reload replaced the reopened note's.
    expect(cached(client)).toEqual(NEWER);
  });

  it('a reload started before the note was closed leaves the note opened again alone', async () => {
    const server = gatedServer();
    const client = createQueryClient();
    const { rerender } = render(noteScreen(client, server.api, 'first'));
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    // Done: its reload (of r1) starts while the screen is open, and is held.
    server.state.holdGets = true;
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    await screen.findByRole('textbox', { name: 'Note text' });
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(server.held).toHaveLength(1));
    // Close the note, then open it again at a newer revision.
    await closeNote(rerender, client, server.api);
    server.state.holdGets = false;
    server.setNote(NEWER);
    rerender(noteScreen(client, server.api, 'second'));
    await screen.findByText(/Saved on another device\./u);
    expect(cached(client)).toEqual(NEWER);
    // The old reload answers now (with r1): the reopened note keeps r9.
    act(() => server.held[0]!());
    await flushQueued();
    expect(cached(client)).toEqual(NEWER);
    expect(screen.getByText(/Saved on another device\./u)).toBeTruthy();
  });
});

describe('tasks query', () => {
  const task = (title: string): Task => ({
    noteId: 'note-1',
    noteTitle: 'Sample Pond',
    journal: false,
    file: 'sample_pond.org',
    ordinal: 0,
    line: `* TODO ${title}`,
    keyword: 'TODO',
    priority: null,
    title,
    tags: [],
    scheduled: null,
    deadline: { date: '2026-12-24' },
    closed: null,
    path: [],
  });
  const snap = (title: string): TasksSnapshot => ({
    rev: 'r1',
    builtAt: '2026-12-20T00:00:00.000Z',
    tasks: [task(title)],
  });
  const apiWith = (getTasks?: NotesApi['getTasks']): NotesApi => ({
    getIndex: unused,
    getNote: unused,
    search: unused,
    saveNote: unused,
    createNote: unused,
    ...(getTasks ? { getTasks } : {}),
  });

  it('fetches the list through getTasks under the tasks key', async () => {
    const getTasks = vi
      .fn<NonNullable<NotesApi['getTasks']>>()
      .mockResolvedValue(snap('Order seed potatoes'));
    const client = createQueryClient();
    const got = await client.fetchQuery(tasksQuery(apiWith(getTasks)));
    expect(got.tasks.map((t) => t.title)).toEqual(['Order seed potatoes']);
    expect(client.getQueryData(queryKeys.tasks)).toEqual(got);
    expect(getTasks).toHaveBeenCalledTimes(1);
    // The abort signal reaches the request.
    expect(getTasks.mock.calls[0]![0]).toBeInstanceOf(AbortSignal);
  });

  it('is read again on every mount, showing the last list meanwhile', async () => {
    const getTasks = vi
      .fn<NonNullable<NotesApi['getTasks']>>()
      .mockResolvedValueOnce(snap('First list'))
      .mockResolvedValueOnce(snap('Second list'));
    const client = createQueryClient();
    const options = tasksQuery(apiWith(getTasks));
    const first = new QueryObserver(client, options);
    const stop = first.subscribe(() => undefined);
    await waitFor(() => expect(first.getCurrentResult().data?.tasks[0]?.title).toBe('First list'));
    stop();
    // A second mount: the old list is there at once, and the server's answer replaces it.
    const second = new QueryObserver(client, options);
    expect(second.getCurrentResult().data?.tasks[0]?.title).toBe('First list');
    const stop2 = second.subscribe(() => undefined);
    await waitFor(() =>
      expect(second.getCurrentResult().data?.tasks[0]?.title).toBe('Second list'),
    );
    stop2();
    expect(getTasks).toHaveBeenCalledTimes(2);
  });

  it('fails plainly on an API that cannot list tasks, and a failure is not retried', async () => {
    const client = createQueryClient();
    await expect(client.fetchQuery(tasksQuery(apiWith()))).rejects.toThrow(/cannot list tasks/u);
    const getTasks = vi
      .fn<NonNullable<NotesApi['getTasks']>>()
      .mockRejectedValue(new Error('down'));
    await expect(client.fetchQuery(tasksQuery(apiWith(getTasks)))).rejects.toThrow('down');
    expect(getTasks).toHaveBeenCalledTimes(1);
  });

  it('httpApi reads GET /api/tasks and throws an ApiError on an HTTP error', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify(snap('Over the wire')), { status: 200 }));
    const api = httpApi('http://example.invalid', fetchImpl);
    const got = await (api.getTasks as NonNullable<NotesApi['getTasks']>)();
    expect(got.tasks[0]?.title).toBe('Over the wire');
    expect(fetchImpl.mock.calls[0]![0]).toBe('http://example.invalid/api/tasks');
    expect(fetchImpl.mock.calls[0]![1]).toMatchObject({ method: 'GET' });
    fetchImpl.mockResolvedValue(new Response(JSON.stringify({ error: 'stale' }), { status: 503 }));
    await expect((api.getTasks as NonNullable<NotesApi['getTasks']>)()).rejects.toMatchObject({
      status: 503,
      code: 'stale',
    });
  });
});

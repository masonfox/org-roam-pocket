/** @vitest-environment jsdom */
/**
 * Server data through TanStack Query (design.md D14), with the behaviour the
 * hand-written loading had: a failed index shows the failure and Retry (also
 * offline, where Query would otherwise wait), a note opened again loads again,
 * and the save flow's reload after Done updates the note's cache entry.
 */
import { EditorView } from '@codemirror/view';
import { focusManager, onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { NOTE, lookup } from '../read/note-fixture';
import { NoteScreen } from '../read/NoteScreen';
import { markOpenedEntry } from '../shell/history';
import {
  appReady,
  installDialogPolyfill,
  installMatchMedia,
  type FakeDarkQuery,
} from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import type { IndexSnapshot, NoteResponse, NotesApi, SaveResult } from './client';
import { createQueryClient, queryKeys } from './queries';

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
    await openApp('#/find', { getIndex, getNote: unused, search: unused, saveNote: unused });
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
      await openApp('#/find', { getIndex, getNote: unused, search: unused, saveNote: unused });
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
    await openApp('#/find', { getIndex, getNote: unused, search: unused, saveNote: unused });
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
      await act(async () => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(getIndex).toHaveBeenCalledTimes(1);
    } finally {
      focusManager.setFocused(undefined);
    }
  });

  it('is not refetched when the device reconnects', async () => {
    const getIndex = await failedIndex();
    try {
      await act(async () => {
        onlineManager.setOnline(false);
        onlineManager.setOnline(true);
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(getIndex).toHaveBeenCalledTimes(1);
    } finally {
      onlineManager.setOnline(true);
    }
  });
});

describe('the note query', () => {
  it('a note opened again is loaded again (no cached copy shown first)', async () => {
    const user = userEvent.setup();
    let release!: () => void;
    const getNote = vi
      .fn<NotesApi['getNote']>()
      .mockResolvedValueOnce(NOTE)
      .mockReturnValueOnce(new Promise((resolve) => (release = () => resolve(NOTE))));
    await openApp('#/note/note-1', {
      getIndex: () => Promise.resolve(INDEX),
      getNote,
      search: unused,
      saveNote: unused,
    });
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    const tabBar = screen
      .getAllByRole('navigation', { name: 'Primary' })
      .find((n) => n.closest('aside') === null)!;
    await user.click(within(tabBar).getByRole('link', { name: 'Find' }));
    await user.click(
      await within(document.getElementById('main')!).findByRole('button', { name: /Sample Pond/u }),
    );
    expect(await screen.findByText('Loading note…')).toBeTruthy();
    act(() => release());
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    expect(getNote).toHaveBeenCalledTimes(2);
  });

  it('after Done, the save flow reload puts the server note in the cache', async () => {
    let note: NoteResponse = NOTE;
    const api: NotesApi = {
      getIndex: unused,
      search: unused,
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
   * held too.
   */
  function gatedServer() {
    let note: NoteResponse = NOTE;
    let n = 1;
    const held: (() => void)[] = [];
    const state = { holdGets: false, saveGate: null as Promise<void> | null };
    const api: NotesApi = {
      getIndex: unused,
      search: unused,
      getNote: () => {
        const snapshot = note;
        if (!state.holdGets) return Promise.resolve(snapshot);
        return new Promise((resolve) => held.push(() => resolve(snapshot)));
      },
      saveNote: async (_id, body): Promise<SaveResult> => {
        if (state.saveGate) await state.saveGate;
        note = { ...note, rev: `r${++n}`, text: body.text };
        return { kind: 'saved', rev: note.rev, changed: true };
      },
    };
    return { api, state, held };
  }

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
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(cached(client)?.rev).toBe('r2');
    expect(screen.getByText(/Second visit\./u)).toBeTruthy();
  });

  it('a save that settles after the note was closed and reopened leaves the reopened note alone', async () => {
    const server = gatedServer();
    const client = createQueryClient();
    const screenFor = (key: string) => (
      <QueryClientProvider client={client}>
        <NoteScreen
          key={key}
          id="note-1"
          api={server.api}
          lookup={lookup}
          onOpen={() => undefined}
        />
      </QueryClientProvider>
    );
    const { rerender } = render(screenFor('first'));
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    let releaseSave!: () => void;
    server.state.saveGate = new Promise((r) => (releaseSave = r));
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    await typeInEditor('Typed before leaving.');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    // Leave while the save is pending, then open the note again (it loads r1).
    rerender(<QueryClientProvider client={client}>{null}</QueryClientProvider>);
    rerender(screenFor('second'));
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    const reopened = cached(client);
    expect(reopened?.rev).toBe('r1');
    // The first screen's save settles now: nothing it does reaches the reopened note.
    await act(async () => {
      releaseSave();
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(cached(client)).toBe(reopened);
    expect(screen.queryByText(/Typed before leaving\./u, { ignore: '.cm-content *' })).toBeNull();
  });
});

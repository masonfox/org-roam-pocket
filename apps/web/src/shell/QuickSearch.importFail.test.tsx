/** @vitest-environment jsdom */
/**
 * Multi Review (t_8717d38c): Quick search also loaded through a bare
 * `React.lazy`, with no error boundary — a failed import crashed the app
 * instead of showing a plain message with Retry.
 */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import { NOTE } from '../read/note-fixture';
import {
  appReady,
  installDialogPolyfill,
  installMatchMedia,
  type FakeDarkQuery,
} from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import { markOpenedEntry } from './history';

const INDEX: IndexSnapshot = {
  rev: 'r1',
  builtAt: '2026-12-14T00:00:00.000Z',
  nodes: [NOTE],
  links: [],
  root: 'root-note',
};

const api: NotesApi = {
  getIndex: () => Promise.resolve(INDEX),
  getNote: (id) => Promise.resolve(id === NOTE.id ? NOTE : ({ ...NOTE, id } as NoteResponse)),
  search: () => Promise.reject(new Error('unused')),
  createNote: () => Promise.reject(new Error('unused')),
  saveNote: () => Promise.reject(new Error('unused')),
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
  mq.restore();
  restoreDialog();
  window.history.replaceState(null, '', '#');
  vi.restoreAllMocks();
  vi.doUnmock('./QuickSearch');
  vi.resetModules();
});

it('a failed import of Quick search shows a plain message with Retry, not a crash', async () => {
  vi.doMock('./QuickSearch', () => {
    throw new Error('chunk failed');
  });
  vi.resetModules();
  const { App, createApp } = await import('../App');
  window.history.replaceState(null, '', '#/today');
  markOpenedEntry();
  const app = createApp(api, undefined, false, {});
  render(
    <ThemeProvider>
      <App app={app} />
    </ThemeProvider>,
  );
  await appReady();
  const user = userEvent.setup();
  await act(async () => {
    await user.click(screen.getByRole('button', { name: /Search notes/ }));
  });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy());
});

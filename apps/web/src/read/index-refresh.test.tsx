/** @vitest-environment jsdom */
/**
 * The note and the index load side by side: links are not labelled missing
 * until an index at the note's revision has been checked, and a failed or
 * older index is refetched once per note load, whichever settles first.
 */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexNode, IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import { installMatchMedia, type FakeDarkQuery } from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';

const node = (id: string, title: string): IndexNode => ({
  id,
  title,
  aliases: [],
  file: `permanent/${id}.org`,
  level: 0,
  olp: null,
  tags: [],
  type: 'note',
});

const indexAt = (rev: string): IndexSnapshot => ({
  rev,
  builtAt: '2026-12-14T00:00:00.000Z',
  nodes: [node('src', 'Source Meadow'), node('dst', 'Target Orchard')],
  links: [],
});

const noteAt = (rev: string): NoteResponse => ({
  ...node('src', 'Source Meadow'),
  rev,
  text:
    '#+title: Source Meadow\n\n' +
    'Walk on to [[id:dst][the orchard]], past [[roam:Target Orchard]] to [[roam:Far Hedge]].\n',
  backlinks: [],
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let mq: FakeDarkQuery;
beforeEach(() => {
  window.localStorage.clear();
  mq = installMatchMedia(false);
  window.history.replaceState(null, '', '#/note/src');
});
afterEach(() => {
  cleanup();
  mq.restore();
  window.history.replaceState(null, '', '#');
});

async function renderApp(api: Omit<NotesApi, 'search' | 'saveNote' | 'createNote'>) {
  const { App } = await import('../App');
  const search: NotesApi['search'] = () => Promise.reject(new Error('unused'));
  render(
    <ThemeProvider>
      <App
        api={{
          ...api,
          search,
          saveNote: () => Promise.reject(new Error('unused')),
          createNote: () => Promise.reject(new Error('unused')),
        }}
      />
    </ThemeProvider>,
  );
}

const missingButtons = () => document.querySelectorAll('[data-link="missing"]');

describe('index loading alongside the note', () => {
  it('renders the note before the index resolves, with links followable and none missing', async () => {
    const getIndex = vi.fn<NotesApi['getIndex']>(() => new Promise(() => undefined));
    await renderApp({ getIndex, getNote: () => Promise.resolve(noteAt('r1')) });

    expect(await screen.findByRole('heading', { level: 1, name: 'Source Meadow' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'the orchard' }).getAttribute('href')).toBe(
      '#/note/dst',
    );
    expect(missingButtons()).toHaveLength(0);
    expect(document.querySelectorAll('[data-link="unresolved"]')).toHaveLength(2);
    expect(getIndex).toHaveBeenCalledTimes(1);
  });

  it('a failed index labels nothing missing, and the refetch on note load resolves the links', async () => {
    const first = deferred<IndexSnapshot>();
    const second = deferred<IndexSnapshot>();
    const note = deferred<NoteResponse>();
    const getIndex = vi
      .fn<NotesApi['getIndex']>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await renderApp({ getIndex, getNote: () => note.promise });

    await act(async () => first.reject(new Error('index down')));
    await act(async () => note.resolve(noteAt('r1')));
    expect(await screen.findByRole('heading', { level: 1, name: 'Source Meadow' })).toBeTruthy();
    expect(getIndex).toHaveBeenCalledTimes(2);
    expect(missingButtons()).toHaveLength(0);
    expect(screen.getByRole('link', { name: 'the orchard' }).getAttribute('href')).toBe(
      '#/note/dst',
    );

    await act(async () => second.resolve(indexAt('r1')));
    await waitFor(() => expect(missingButtons()).toHaveLength(1));
    expect(missingButtons()[0]!.textContent).toContain('Far Hedge');
    expect(
      within(document.getElementById('main')!)
        .getByRole('link', { name: 'Target Orchard' })
        .getAttribute('href'),
    ).toBe('#/note/dst');
    expect(getIndex).toHaveBeenCalledTimes(2);
  });

  it('a note newer than the index triggers exactly one index refetch', async () => {
    const getIndex = vi.fn<NotesApi['getIndex']>(() => Promise.resolve(indexAt('r1')));
    const note = deferred<NoteResponse>();
    await renderApp({ getIndex, getNote: () => note.promise });

    await waitFor(() => expect(getIndex).toHaveBeenCalledTimes(1));
    await act(async () => undefined); // let the index snapshot settle first
    await act(async () => note.resolve(noteAt('r2')));
    expect(await screen.findByRole('heading', { level: 1, name: 'Source Meadow' })).toBeTruthy();
    await waitFor(() => expect(getIndex).toHaveBeenCalledTimes(2));
    // The refetched index still has the old rev: no further requests.
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(getIndex).toHaveBeenCalledTimes(2);
  });

  it('a note at the index revision does not refetch the index', async () => {
    const getIndex = vi.fn<NotesApi['getIndex']>(() => Promise.resolve(indexAt('r1')));
    const note = deferred<NoteResponse>();
    await renderApp({ getIndex, getNote: () => note.promise });

    await waitFor(() => expect(getIndex).toHaveBeenCalledTimes(1));
    await act(async () => undefined); // let the index snapshot settle first
    await act(async () => note.resolve(noteAt('r1')));
    expect(await screen.findByRole('heading', { level: 1, name: 'Source Meadow' })).toBeTruthy();
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(getIndex).toHaveBeenCalledTimes(1);
  });
  it('a note that loads before the index fails refetches the index once, then resolves links', async () => {
    const first = deferred<IndexSnapshot>();
    const second = deferred<IndexSnapshot>();
    const getIndex = vi
      .fn<NotesApi['getIndex']>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await renderApp({ getIndex, getNote: () => Promise.resolve(noteAt('r2')) });

    expect(await screen.findByRole('heading', { level: 1, name: 'Source Meadow' })).toBeTruthy();
    expect(getIndex).toHaveBeenCalledTimes(1);
    await act(async () => first.reject(new Error('index down')));
    await waitFor(() => expect(getIndex).toHaveBeenCalledTimes(2));
    expect(missingButtons()).toHaveLength(0);

    await act(async () => second.resolve(indexAt('r2')));
    await waitFor(() => expect(missingButtons()).toHaveLength(1));
    expect(missingButtons()[0]!.textContent).toContain('Far Hedge');
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(getIndex).toHaveBeenCalledTimes(2);
  });

  it('a note that loads before an older index refetches once and labels nothing missing meanwhile', async () => {
    const first = deferred<IndexSnapshot>();
    const second = deferred<IndexSnapshot>();
    const getIndex = vi
      .fn<NotesApi['getIndex']>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await renderApp({ getIndex, getNote: () => Promise.resolve(noteAt('r2')) });

    expect(await screen.findByRole('heading', { level: 1, name: 'Source Meadow' })).toBeTruthy();
    await act(async () => first.resolve(indexAt('r1')));
    await waitFor(() => expect(getIndex).toHaveBeenCalledTimes(2));
    // The older snapshot resolves what it knows but labels nothing missing.
    expect(
      within(document.getElementById('main')!)
        .getByRole('link', { name: 'Target Orchard' })
        .getAttribute('href'),
    ).toBe('#/note/dst');
    expect(missingButtons()).toHaveLength(0);

    await act(async () => second.resolve(indexAt('r2')));
    await waitFor(() => expect(missingButtons()).toHaveLength(1));
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(getIndex).toHaveBeenCalledTimes(2);
  });

  it('labels nothing missing while a stale index refreshes, nor when the refresh returns the same old rev', async () => {
    const second = deferred<IndexSnapshot>();
    const getIndex = vi
      .fn<NotesApi['getIndex']>()
      .mockReturnValueOnce(Promise.resolve(indexAt('r1')))
      .mockReturnValueOnce(second.promise);
    const note = deferred<NoteResponse>();
    await renderApp({ getIndex, getNote: () => note.promise });

    await waitFor(() => expect(getIndex).toHaveBeenCalledTimes(1));
    await act(async () => undefined); // let the index snapshot settle first
    await act(async () => note.resolve(noteAt('r2')));
    expect(await screen.findByRole('heading', { level: 1, name: 'Source Meadow' })).toBeTruthy();
    await waitFor(() => expect(getIndex).toHaveBeenCalledTimes(2));
    expect(missingButtons()).toHaveLength(0);
    expect(document.querySelectorAll('[data-link="unresolved"]')).toHaveLength(1);

    await act(async () => second.resolve(indexAt('r1')));
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(missingButtons()).toHaveLength(0);
    expect(
      within(document.getElementById('main')!)
        .getByRole('link', { name: 'Target Orchard' })
        .getAttribute('href'),
    ).toBe('#/note/dst');
    expect(getIndex).toHaveBeenCalledTimes(2);
  });
});

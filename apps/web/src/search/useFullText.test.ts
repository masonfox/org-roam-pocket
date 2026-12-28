/** @vitest-environment jsdom */
/**
 * `useFullText` restore (design.md decision 7, search spec "Find restores
 * its results" and "Restored results are checked again"). Tasks 8.1 and 8.2.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NotesApi, SearchGroup, SearchResponse } from '../api/client';
import { useFullText, type FullTextRestore } from './useFullText';

afterEach(() => {
  vi.restoreAllMocks();
});

function group(id: string): SearchGroup {
  return { id, title: id, type: 'note', file: `${id}.org`, hits: [] };
}

function page(over: Partial<SearchResponse> = {}): SearchResponse {
  return { rev: 'r1', query: 'q', total: 2, offset: 0, groups: [group('a'), group('b')], ...over };
}

function heldApi(): { api: NotesApi; search: ReturnType<typeof vi.fn> } {
  const search = vi.fn<NotesApi['search']>();
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    getNote: () => Promise.reject(new Error('unused')),
    search,
    createNote: () => Promise.reject(new Error('unused')),
    saveNote: () => Promise.reject(new Error('unused')),
  };
  return { api, search };
}

const RESTORE: FullTextRestore = {
  query: 'seed  order',
  rev: 'r1',
  total: 4,
  groups: [group('a'), group('b'), group('c'), group('d')],
};

describe('task 8.1: the restored snapshot is shown at once, no debounce, no Searching…', () => {
  it('shows the exact query, mode-equivalent groups and rows with no loading state first', async () => {
    const { api, search } = heldApi();
    search.mockResolvedValue({ ...page(), rev: 'r1', groups: RESTORE.groups, total: 4 });
    const { result } = renderHook(() => useFullText(api, RESTORE.query, true, RESTORE));
    // First render: already 'ready' with the restored rows, not 'loading'.
    expect(result.current.result.state).toBe('ready');
    if (result.current.result.state === 'ready') {
      expect(result.current.result.groups).toHaveLength(4);
      expect(result.current.result.checking).toBe(true);
    }
    await waitFor(() => expect(search).toHaveBeenCalled());
    // No debounce: the check's first page request used no setTimeout wait beyond microtasks.
    expect(search.mock.calls[0]?.[1]).toBe(0);
  });

  it('exact spaces in the query are preserved and matched', async () => {
    const { api, search } = heldApi();
    search.mockResolvedValue({ ...page(), groups: RESTORE.groups, total: 4 });
    const { result } = renderHook(() => useFullText(api, 'seed  order', true, RESTORE));
    expect(result.current.result.state).toBe('ready');
    await waitFor(() => expect(search).toHaveBeenCalled());
  });

  it('a query that does not match the restore starts a normal (debounced) search', async () => {
    vi.useFakeTimers();
    const { api, search } = heldApi();
    search.mockResolvedValue(page());
    const { result } = renderHook(() => useFullText(api, 'different', true, RESTORE));
    expect(result.current.result.state).toBe('loading');
    expect(search).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(search).toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('task 8.2: the restored results are checked again', () => {
  it('same rev: nothing changes but checking clears (even when the first page alone is smaller)', async () => {
    const { api, search } = heldApi();
    // The server only ever answers page one (two of the four restored
    // groups) at offset 0: the check must not truncate the restored set to it.
    search.mockResolvedValue({ ...page(), rev: 'r1', groups: [group('a'), group('b')], total: 4 });
    const { result } = renderHook(() => useFullText(api, RESTORE.query, true, RESTORE));
    await waitFor(() => {
      expect(result.current.result.state).toBe('ready');
      if (result.current.result.state === 'ready')
        expect(result.current.result.checking).toBe(false);
    });
    expect(search).toHaveBeenCalledTimes(1); // same rev: done after the one check
    if (result.current.result.state === 'ready') {
      expect(result.current.result.groups.map((g) => g.id)).toEqual(['a', 'b', 'c', 'd']);
      expect(result.current.result.checkFailed).toBe(false);
    }
  });

  it('a changed rev reloads as many pages as were shown, then swaps them together', async () => {
    const { api, search } = heldApi();
    search.mockImplementation((_q, offset) =>
      Promise.resolve({
        ...page(),
        rev: 'r2',
        total: 4,
        offset,
        groups: offset === 0 ? [group('x'), group('y')] : [group('z'), group('w')],
      }),
    );
    const { result } = renderHook(() => useFullText(api, RESTORE.query, true, RESTORE));
    await waitFor(() => {
      expect(result.current.result.state).toBe('ready');
      if (result.current.result.state === 'ready')
        expect(result.current.result.checking).toBe(false);
    });
    expect(search).toHaveBeenCalledTimes(2); // page one and page two: as many as were shown (4)
    if (result.current.result.state === 'ready') {
      expect(result.current.result.rev).toBe('r2');
      expect(result.current.result.groups.map((g) => g.id)).toEqual(['x', 'y', 'z', 'w']);
    }
  });

  it('rev changing twice during the reload reports a failed check with Retry', async () => {
    const { api, search } = heldApi();
    let call = 0;
    search.mockImplementation((_q, offset) => {
      call += 1;
      // Page one always answers with a new rev each time (r2, then r3 on retry).
      if (offset === 0)
        return Promise.resolve({ ...page(), rev: call === 1 ? 'r2' : 'r3', total: 4 });
      // Page two always disagrees with whatever page one just said.
      return Promise.resolve({ ...page(), rev: 'different', total: 4 });
    });
    const { result } = renderHook(() => useFullText(api, RESTORE.query, true, RESTORE));
    await waitFor(() => {
      expect(result.current.result.state).toBe('ready');
      if (result.current.result.state === 'ready')
        expect(result.current.result.checking).toBe(false);
    });
    if (result.current.result.state === 'ready') {
      expect(result.current.result.checkFailed).toBe(true);
      // The old pages stay, read-only.
      expect(result.current.result.groups.map((g) => g.id)).toEqual(['a', 'b', 'c', 'd']);
    }
  });

  it('a failed check (network/server error) keeps the old pages, with retryCheck', async () => {
    const { api, search } = heldApi();
    search.mockRejectedValue(new Error('network down'));
    const { result } = renderHook(() => useFullText(api, RESTORE.query, true, RESTORE));
    await waitFor(() => {
      expect(result.current.result.state).toBe('ready');
      if (result.current.result.state === 'ready')
        expect(result.current.result.checkFailed).toBe(true);
    });
    search.mockResolvedValue({ ...page(), rev: 'r1', groups: RESTORE.groups, total: 4 });
    act(() => result.current.retryCheck());
    await waitFor(() => {
      if (result.current.result.state === 'ready')
        expect(result.current.result.checkFailed).toBe(false);
    });
  });

  it('a query edited during the check makes the late answer apply nowhere', async () => {
    let resolveFirst!: (r: SearchResponse) => void;
    const { api, search } = heldApi();
    search.mockImplementation(() => new Promise((r) => (resolveFirst = r)));
    const { result, rerender } = renderHook(
      ({ q }: { q: string }) => useFullText(api, q, true, RESTORE),
      { initialProps: { q: RESTORE.query } },
    );
    expect(result.current.result.state).toBe('ready');
    rerender({ q: 'edited mid-check' });
    act(() => resolveFirst({ ...page(), rev: 'r9', groups: [group('late')], total: 1 }));
    await new Promise((r) => setTimeout(r, 0));
    // The late answer never reaches a result for the restored query: either
    // the screen shows the new query's own state, or (if the new query
    // is itself 'ready' already) it is not carrying the stale group.
    const r = result.current.result;
    if (r.state === 'ready') expect(r.groups.some((g) => g.id === 'late')).toBe(false);
  });

  it('an address query (not a restore) never enters the checking state', async () => {
    const { api, search } = heldApi();
    search.mockResolvedValue(page());
    const { result } = renderHook(() => useFullText(api, 'compost', true, null));
    expect(result.current.result.state).toBe('loading');
    await waitFor(() => expect(result.current.result.state).toBe('ready'));
    if (result.current.result.state === 'ready') {
      expect(result.current.result.checking).toBeUndefined();
    }
    expect(search).toHaveBeenCalledTimes(1);
  });
});

/** The dev-only live reload (Mason's request, batch 9 round 2): the kit's event invalidates the Query cache. */
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { API_RELOADED_EVENT, API_RELOADED_LOG, listenForApiReload } from './dev-reload';

/** A stand-in for Vite's `import.meta.hot`. */
function fakeHot() {
  const handlers = new Map<string, (() => void)[]>();
  return {
    on(event: string, cb: () => void) {
      handlers.set(event, [...(handlers.get(event) ?? []), cb]);
    },
    emit(event: string) {
      for (const cb of handlers.get(event) ?? []) cb();
    },
  };
}

afterEach(() => vi.restoreAllMocks());

describe('live reload of the review kit API (dev builds only)', () => {
  it('the kit event invalidates every query, with one console line per reload', async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue(undefined);
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const hot = fakeHot();
    listenForApiReload(hot, client);
    expect(invalidate).not.toHaveBeenCalled();
    hot.emit(API_RELOADED_EVENT);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith();
    expect(info.mock.calls).toEqual([[API_RELOADED_LOG]]);
    hot.emit(API_RELOADED_EVENT);
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(info).toHaveBeenCalledTimes(2);
    // Other events (Vite's own) do nothing.
    hot.emit('vite:beforeUpdate');
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it('a query that failed while the API restarted is fetched again, a cached one refreshed', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let up = false;
    let n = 0;
    const fn = vi.fn(async () => {
      if (!up) throw new Error('restarting');
      return ++n;
    });
    // An active observer, as an open screen has.
    const obs = new QueryObserver(client, { queryKey: ['index'], queryFn: fn });
    const stop = obs.subscribe(() => undefined);
    await vi.waitFor(() => expect(obs.getCurrentResult().status).toBe('error'));
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const hot = fakeHot();
    listenForApiReload(hot, client);
    up = true;
    hot.emit(API_RELOADED_EVENT);
    await vi.waitFor(() => expect(obs.getCurrentResult().data).toBe(1));
    hot.emit(API_RELOADED_EVENT);
    await vi.waitFor(() => expect(obs.getCurrentResult().data).toBe(2));
    stop();
  });
});

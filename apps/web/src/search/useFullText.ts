import { searchQueryWords } from '@org-roam-pocket/org';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { NotesApi, SearchGroup } from '../api/client';

/** Wait after the last keystroke before asking the server (decision record: about 200 ms). */
export const DEBOUNCE_MS = 200;

export type FullText =
  /** Off (Titles mode), empty query, or offline: nothing requested. */
  | { state: 'idle' }
  /**
   * Fewer than two letters or digits after normalisation (the rule the server
   * applies, shared from the org package); `query` is set when the server
   * said so for that query.
   */
  | { state: 'too-short'; query?: string }
  | { state: 'loading' }
  | {
      state: 'ready';
      /** The query these results answer. */
      query: string;
      /** The index revision the loaded pages come from (null: no index yet). */
      rev: string | null;
      total: number;
      groups: SearchGroup[];
      /** A "Show more" request is in flight, or the last one failed. */
      more: 'idle' | 'loading' | 'error';
      /** Searched in this device's copy (batch 11): when it was saved. */
      fromCache?: string;
      /**
       * Restored results (search spec "Restored results are checked
       * again", design 7) are being asked for again; the pages above stay
       * on screen meanwhile, with no "Searching…".
       */
      checking?: boolean;
      /** The check failed; `retryCheck` tries again. The pages above stay. */
      checkFailed?: boolean;
    }
  /** `notCached`: offline with no copy of the notes on this device (batch 11). */
  | { state: 'error'; query: string; unavailable: boolean; notCached?: boolean };

/** A results snapshot to start from (design 7); the shell keeps the one in FindState. */
export interface FullTextRestore {
  /** The exact query the snapshot answers (already trimmed, matched against). */
  query: string;
  rev: string | null;
  total: number;
  groups: SearchGroup[];
  fromCache?: string;
}

/** The check found a different `rev` partway through reloading the shown pages. */
class RevChanged extends Error {}

/**
 * Server full-text search for the Find screen: debounced, the stale request
 * aborted when the query changes, at least two letters or digits. `showMore`
 * fetches the next page (offset = groups loaded so far) and appends it; if
 * the index was rebuilt meanwhile (another revision), offsets no longer line
 * up, so it loads page one again and replaces the results instead.
 *
 * `restore` (design 7, task 8.1-8.2): when it matches the starting query,
 * the restored pages are shown at once, with no debounce and no
 * "Searching…", while the first page is asked for again. Same `rev`: done.
 * Different: as many pages as were shown are reloaded at the new `rev` and
 * swapped in together; a `rev` that changes again during that reload starts
 * the reload over once (inside the one effect run, via a local loop), then
 * reports a failed check, which `retryCheck` tries again. A query edited
 * meanwhile (or `enabled` turning off, a mode or chip change) makes the
 * restored query stop matching for good: a one-way latch, set during render
 * like the derived states below it (never inside an effect — `setState`
 * inside a bare `useEffect` is its own lint error here), so it never
 * applies again to a query typed back to the exact same text.
 *
 * The `react-hooks/preserve-manual-memoization` disable below is not a
 * correctness escape hatch: every dependency array here is exhaustive and
 * every hooks rule is satisfied (confirmed by bisection — see PR history).
 * The React Compiler still declines to auto-memoize `showMore`/`retry`/
 * `retryCheck` specifically because this hook has two `useEffect`s that
 * both call `setResult`, which the compiler cannot currently reconcile with
 * three manually-memoized callbacks in the same hook; it is a missed
 * optimization opportunity, not a bug. Our own `useCallback` dependency
 * arrays are correct and still take effect at runtime without the compiler.
 */
export function useFullText(
  api: NotesApi,
  query: string,
  enabled: boolean,
  restore?: FullTextRestore | null,
): { result: FullText; showMore: () => void; retry: () => void; retryCheck: () => void } {
  const q = query.trim();
  const [everDiverged, setEverDiverged] = useState(false);
  if (!everDiverged && restore && (!enabled || q !== restore.query)) setEverDiverged(true);
  const isRestoredQuery = Boolean(restore) && enabled && q === restore?.query && !everDiverged;

  const [result, setResult] = useState<FullText>(() => {
    if (!restore || !enabled || restore.query !== q) return { state: 'idle' };
    return {
      state: 'ready',
      query: restore.query,
      rev: restore.rev,
      total: restore.total,
      groups: restore.groups,
      more: 'idle',
      checking: true,
      ...(restore.fromCache ? { fromCache: restore.fromCache } : {}),
    };
  });
  const [attempt, setAttempt] = useState(0);
  const tooShort = searchQueryWords(q).tooShort;
  const more = useRef<AbortController | null>(null);

  // Derived states are set during render (no cascading effect update).
  const wanted: FullText['state'] = !enabled || !q ? 'idle' : tooShort ? 'too-short' : 'loading';
  if (wanted !== 'loading' && result.state !== wanted) {
    setResult({ state: wanted });
  }

  useEffect(() => {
    if (!enabled || !q || tooShort) return;
    if (isRestoredQuery) return; // the check effect below owns this query
    const ctl = new AbortController();
    const timer = window.setTimeout(() => {
      api.search(q, 0, ctl.signal).then(
        (res) => {
          if (ctl.signal.aborted) return;
          if (res.tooShort) {
            setResult({ state: 'too-short', query: q });
            return;
          }
          setResult({
            state: 'ready',
            query: q,
            rev: res.rev,
            total: res.total,
            groups: res.groups,
            more: 'idle',
            ...(res.fromCache ? { fromCache: res.fromCache } : {}),
          });
        },
        (err: unknown) => {
          if (ctl.signal.aborted) return;
          const status = (err as { status?: unknown } | null)?.status;
          const notCached = err instanceof Error && err.name === 'NotCachedError';
          setResult({ state: 'error', query: q, unavailable: status === 503, notCached });
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      ctl.abort();
      more.current?.abort();
      more.current = null;
    };
  }, [api, q, enabled, tooShort, attempt, isRestoredQuery]);

  // The restored-results check (design 7, task 8.2): no debounce, the first
  // page is asked for at once; same `rev` just clears `checking`. A `rev`
  // that changes again partway through the reload starts the reload over
  // once within this single effect run (a local loop, not a second counter
  // state, which the comment above explains).
  useEffect(() => {
    if (!isRestoredQuery || !restore) return;
    const ctl = new AbortController();
    const forQuery = restore.query;
    const wantedRev = restore.rev;
    const shown = restore.groups.length;
    const settle = (patch: Partial<Extract<FullText, { state: 'ready' }>>) =>
      setResult((cur) =>
        cur.state === 'ready' && cur.query === forQuery ? { ...cur, ...patch } : cur,
      );
    const loadShownPages = async () => {
      const first = await api.search(forQuery, 0, ctl.signal);
      if (first.rev === wantedRev) {
        // Nothing changed: the restored pages stay exactly as they were.
        return null;
      }
      let groups = first.groups;
      const rev = first.rev;
      const total = first.total;
      while (groups.length < shown && groups.length < total) {
        const next = await api.search(forQuery, groups.length, ctl.signal);
        if (next.rev !== rev) throw new RevChanged();
        groups = [...groups, ...next.groups];
      }
      return { rev, total, groups };
    };
    void (async () => {
      for (let pass = 0; pass < 2; pass += 1) {
        try {
          const loaded = await loadShownPages();
          if (ctl.signal.aborted) return;
          settle(
            loaded === null
              ? { checking: false, checkFailed: false }
              : { ...loaded, checking: false, checkFailed: false },
          );
          return;
        } catch (err) {
          if (ctl.signal.aborted) return;
          if (!(err instanceof RevChanged) || pass === 1) {
            settle({ checking: false, checkFailed: true });
            return;
          }
          // pass 0 hit a rev that kept moving: start the reload over once.
        }
      }
    })();
    return () => ctl.abort();
  }, [api, restore, isRestoredQuery, attempt]);

  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- see function doc comment
  const showMore = useCallback(() => {
    if (result.state !== 'ready' || result.more === 'loading') return;
    // Results kept on screen for an earlier query: its cleanup already ran, so
    // a page for it now would outlive the new query's request.
    if (!enabled || result.query !== q) return;
    if (result.groups.length >= result.total) return;
    const ctl = new AbortController();
    more.current?.abort();
    more.current = ctl;
    const { query: forQuery, groups, rev } = result;
    setResult({ ...result, more: 'loading' });
    const current = (r: FullText): r is Extract<FullText, { state: 'ready' }> =>
      r.state === 'ready' && r.query === forQuery && r.rev === rev;
    void (async () => {
      try {
        const res = await api.search(forQuery, groups.length, ctl.signal);
        if (ctl.signal.aborted) return;
        if (res.rev === rev) {
          setResult((r) =>
            current(r)
              ? { ...r, total: res.total, groups: [...r.groups, ...res.groups], more: 'idle' }
              : r,
          );
          return;
        }
        // Another index revision: start over from page one.
        const first = await api.search(forQuery, 0, ctl.signal);
        if (ctl.signal.aborted) return;
        setResult((r) =>
          current(r)
            ? { ...r, rev: first.rev, total: first.total, groups: first.groups, more: 'idle' }
            : r,
        );
      } catch {
        if (ctl.signal.aborted) return;
        setResult((r) => (current(r) ? { ...r, more: 'error' } : r));
      }
    })();
  }, [api, result, enabled, q]);

  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- see function doc comment
  const retry = useCallback(() => {
    setResult({ state: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- see function doc comment
  const retryCheck = useCallback(() => {
    setResult((r) => (r.state === 'ready' ? { ...r, checking: true, checkFailed: false } : r));
    setAttempt((n) => n + 1);
  }, []);

  // Until the first answer for this query arrives it is loading; results for
  // an earlier query stay on screen meanwhile (the screen marks them busy).
  const shown: FullText =
    wanted === 'loading' &&
    (result.state === 'idle' ||
      (result.state === 'too-short' && result.query !== q) ||
      (result.state === 'error' && result.query !== q))
      ? { state: 'loading' }
      : result;
  return { result: shown, showMore, retry, retryCheck };
}

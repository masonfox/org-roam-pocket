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
    }
  /** `notCached`: offline with no copy of the notes on this device (batch 11). */
  | { state: 'error'; query: string; unavailable: boolean; notCached?: boolean };

/**
 * Server full-text search for the Find screen: debounced, the stale request
 * aborted when the query changes, at least two letters or digits. `showMore`
 * fetches the next page (offset = groups loaded so far) and appends it; if
 * the index was rebuilt meanwhile (another revision), offsets no longer line
 * up, so it loads page one again and replaces the results instead.
 */
export function useFullText(
  api: NotesApi,
  query: string,
  enabled: boolean,
): { result: FullText; showMore: () => void; retry: () => void } {
  const [result, setResult] = useState<FullText>({ state: 'idle' });
  const [attempt, setAttempt] = useState(0);
  const q = query.trim();
  const tooShort = searchQueryWords(q).tooShort;
  const more = useRef<AbortController | null>(null);

  // Derived states are set during render (no cascading effect update).
  const wanted: FullText['state'] = !enabled || !q ? 'idle' : tooShort ? 'too-short' : 'loading';
  if (wanted !== 'loading' && result.state !== wanted) setResult({ state: wanted });

  useEffect(() => {
    if (!enabled || !q || tooShort) return;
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
  }, [api, q, enabled, tooShort, attempt]);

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

  const retry = useCallback(() => {
    setResult({ state: 'loading' });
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
  return { result: shown, showMore, retry };
}

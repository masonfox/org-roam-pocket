import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { parseLocation, type AppLocation, type Route } from './nav';

/**
 * Each history entry records how many in-app steps lead to it, in
 * history.state: the entry the app was opened on is 0, and every hash change
 * onto a new entry is one more than the entry it came from. Back and Forward
 * restore an entry's own depth, so Back stays in the app only when the
 * current entry has an in-app predecessor, even after returning to the
 * deep-linked entry via Back.
 */
const DEPTH_KEY = 'orpDepth';

function entryDepth(): number | null {
  const state: unknown = window.history.state;
  if (state !== null && typeof state === 'object' && DEPTH_KEY in state) {
    const depth = (state as Record<string, unknown>)[DEPTH_KEY];
    if (typeof depth === 'number') return depth;
  }
  return null;
}

function recordDepth(depth: number): void {
  const state: unknown = window.history.state;
  const base = state !== null && typeof state === 'object' ? state : {};
  window.history.replaceState({ ...base, [DEPTH_KEY]: depth }, '');
}

/** Depth of the entry the app is on, to number the next new entry. */
let currentDepth = 0;
if (typeof window !== 'undefined') {
  currentDepth = entryDepth() ?? 0;
  if (entryDepth() === null) recordDepth(currentDepth);
  window.addEventListener('hashchange', () => {
    const depth = entryDepth();
    if (depth === null) {
      currentDepth += 1;
      recordDepth(currentDepth);
    } else {
      currentDepth = depth;
    }
  });
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/**
 * Minimal hash routing until the app needs a router: `#/find` for an area,
 * `#/note/<id>` for a note. Every change is a history entry, so the browser's
 * Back returns to the previous note (read-view "Follow a resolved link").
 */
export function useHashRoute(): [AppLocation, (route: Route) => void] {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const location = useMemo(() => parseLocation(hash), [hash]);
  const navigate = useCallback((next: Route) => {
    window.location.hash = `#/${next}`;
  }, []);
  return [location, navigate];
}

/** Back within the app when this entry has an in-app predecessor, else to Today. */
export function goBack(): void {
  if ((entryDepth() ?? 0) > 0) window.history.back();
  else window.location.hash = '#/today';
}

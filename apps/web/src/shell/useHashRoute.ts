import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { parseLocation, type AppLocation, type Route } from './nav';

/** Hash changes seen since the app loaded: Back stays in the app only when there is one. */
let inAppSteps = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    inAppSteps += 1;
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

/** Back within the app when there is history to go back to, else to Today. */
export function goBack(): void {
  if (inAppSteps > 0) window.history.back();
  else window.location.hash = '#/today';
}

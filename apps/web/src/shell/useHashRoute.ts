import { useCallback, useSyncExternalStore } from 'react';
import { parseRoute, type Route } from './nav';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/** Minimal hash routing (`#/find`) until the app needs a router. */
export function useHashRoute(): [Route, (route: Route) => void] {
  const route = useSyncExternalStore(subscribe, () => parseRoute(window.location.hash));
  const navigate = useCallback((next: Route) => {
    window.location.hash = `#/${next}`;
  }, []);
  return [route, navigate];
}

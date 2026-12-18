import { parseHref } from '@tanstack/history';
import { createBrowserHistory, type RouterHistory } from '@tanstack/react-router';
import { routerPath } from './nav';

/**
 * The app's one hash history (TanStack Router's), plus the in-app Back rule.
 *
 * Each history entry records how many in-app steps lead to it, in
 * history.state: the entry the app was opened on is 0, and every new entry
 * is one more than the entry it came from. Back and Forward restore an
 * entry's own depth, so Back stays in the app only when the current entry has
 * an in-app predecessor, even after returning to the deep-linked entry via
 * Back.
 *
 * New entries come two ways: the router's own pushes (tab bar, opening a
 * note), and plain hash changes (a link's `href`, `location.hash = ...`),
 * which the router follows through popstate. Both are numbered here.
 *
 * A hash history like TanStack's `createHashHistory`, except that each hash
 * reaches the router through the app's own parser (`routerPath`: unchanged
 * when already in the router's form, else canonical), and the page's `?query`
 * (before the `#`) is ignored, as before.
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

/** Merges the depth into the entry's state, keeping the router's keys. */
function recordDepth(depth: number): void {
  const state: unknown = window.history.state;
  const base = state !== null && typeof state === 'object' ? state : {};
  window.history.replaceState({ ...base, [DEPTH_KEY]: depth }, '');
}

let history: RouterHistory | null = null;
/** Depth of the entry the app is on, to number the next new entry. */
let currentDepth = 0;
// From page load, as before the router: the entry the app opens on is 0.
if (typeof window !== 'undefined') appHistory();

/** The page's hash history, created on first use and kept for the page's life. */
export function appHistory(): RouterHistory {
  if (history) return history;
  // Read before the router's history replaces a state without its own keys.
  const opened = entryDepth();
  const h = createBrowserHistory({
    parseLocation: () => parseHref(routerPath(window.location.hash), window.history.state),
    createHref: (href) => `${window.location.pathname}${window.location.search}#${href}`,
  });
  history = h;
  currentDepth = opened ?? 0;
  recordDepth(currentDepth);
  // Back and Forward (also between entries with the same hash, which fire no
  // hashchange) return to an entry's own depth.
  window.addEventListener('popstate', () => {
    const depth = entryDepth();
    if (depth !== null) currentDepth = depth;
  });
  window.addEventListener('hashchange', () => {
    const depth = entryDepth();
    if (depth === null) {
      currentDepth += 1;
      recordDepth(currentDepth);
      numbered(currentDepth);
    } else {
      currentDepth = depth;
    }
  });
  h.subscribe(({ action }) => {
    if (action.type !== 'PUSH') return;
    // The router writes its push to the browser in a microtask; write it now
    // so the depth lands on the new entry, not the one before it.
    h.flush();
    currentDepth += 1;
    recordDepth(currentDepth);
  });
  return h;
}

/**
 * Treats the current entry as the one the app was opened on (depth 0), as a
 * fresh page load does. For tests that reuse one page for several "launches".
 */
export function markOpenedEntry(): void {
  appHistory();
  currentDepth = 0;
  recordDepth(0);
}

/**
 * The current entry's depth. An entry not numbered yet (a plain hash change
 * the router rendered from popstate, before hashchange numbers it) will be
 * one more than the entry the app was on.
 */
function depthNow(): number {
  return entryDepth() ?? currentDepth + 1;
}

/**
 * True when this entry has an in-app predecessor (Back stays in the app),
 * also for an entry not numbered yet: it came from the entry the app was on.
 */
export function hasInAppBack(): boolean {
  appHistory();
  return depthNow() > 0;
}

/**
 * What each in-app depth last showed, as the app recorded it (`rememberEntry`),
 * so Back can name the screen it returns to (C25). Kept for the page's life;
 * a reload starts empty, and Back is then named plainly.
 */
const shown = new Map<number, unknown>();
/**
 * A record made before its entry was numbered: a plain hash change reaches
 * the router (popstate) before it is numbered here (hashchange, just after).
 */
let unnumbered: { value: unknown } | null = null;

/** Gives the record waiting for its entry's number that number (the new entry's). */
function numbered(depth: number): void {
  if (!unnumbered) return;
  shown.set(depth, unnumbered.value);
  unnumbered = null;
}

/** Records what the current entry shows. */
export function rememberEntry(value: unknown): void {
  appHistory();
  const depth = entryDepth();
  if (depth === null) unnumbered = { value };
  else shown.set(depth, value);
}

/**
 * What the entry Back returns to showed, when this page saw it: the entry
 * before this one, or undefined (none recorded, or Back leaves for Today).
 * An entry not numbered yet comes right after the one the app was on.
 */
export function previousEntry(): unknown {
  appHistory();
  const depth = entryDepth();
  if (depth === null) return shown.get(currentDepth);
  return depth > 0 ? shown.get(depth - 1) : undefined;
}

/**
 * Back within the app when this entry has an in-app predecessor (an entry not
 * numbered yet has one), else to Today.
 */
export function goBack(): void {
  appHistory();
  if (depthNow() > 0) window.history.back();
  else window.location.hash = '#/today';
}

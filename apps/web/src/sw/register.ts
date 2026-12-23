/**
 * Batch 11, task 11.1: registering the service worker and the update rule.
 *
 * Update rule (decision record): a new deploy's worker installs in the
 * background (the browser checks `/sw.js`, served no-cache, on every open,
 * and the app asks again when it returns to the foreground). It does not take
 * over a page that is open: the page shows "A new version is ready" with
 * Reload, which tells the waiting worker to take over and reloads once it
 * has. A page opened later (the next open of the home-screen app) gets the
 * new worker on its own once no old page is left. Page loads are network
 * first, so an online open always runs the server's current shell; only an
 * open with no network runs the cached one.
 *
 * Only the tab where Reload was chosen reloads (review round 1, PB): the
 * worker takes over every open tab, and the others keep their offer (their
 * Reload then reloads at once). A tab never reloads while it holds text that
 * is not on the device yet or a write is out (`holdReload`): Reload says why
 * and nothing happens.
 *
 * Never in dev or the review kit (`import.meta.env.PROD` is false there), and
 * never on the story page.
 */
import { useSyncExternalStore } from 'react';

let waiting: ServiceWorker | null = null;
/** This tab chose Reload (only it reloads when the new worker takes over). */
let requested = false;
/** What keeps this tab from reloading now (null: nothing). */
const holds = new Set<() => string | null>();
let reloadPage: () => void = () => window.location.reload();
const listeners = new Set<() => void>();
const changed = () => {
  for (const fn of [...listeners]) fn();
};

/** True once a new version's worker is installed and waiting. */
export function updateReady(): boolean {
  return waiting !== null;
}

export function useUpdateReady(): boolean {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    updateReady,
    () => false,
  );
}

/**
 * Keeps this tab from reloading while `why()` gives a reason (unsent
 * composer text, a write out). Returns the function that lets go.
 */
export function holdReload(why: () => string | null): () => void {
  holds.add(why);
  return () => holds.delete(why);
}

/** Why this tab cannot reload now, or null. */
export function reloadHeld(): string | null {
  for (const why of holds) {
    const reason = why();
    if (reason) return reason;
  }
  return null;
}

/**
 * Reload into the new version: the waiting worker takes over, then this tab
 * (only) reloads. Returns why it cannot yet (nothing happens), else null.
 */
export function applyUpdate(): string | null {
  const held = reloadHeld();
  if (held) return held;
  // No worker waiting any more (another tab's Reload activated it): reload now.
  if (!waiting || waiting.state !== 'installed') {
    reloadPage();
    return null;
  }
  requested = true;
  waiting.postMessage('skip-waiting');
  return null;
}

function watch(reg: ServiceWorkerRegistration, container: ServiceWorkerContainer): void {
  const offer = (w: ServiceWorker | null) => {
    // Only an update: the first install has no page to replace. WebKit can show
    // the first worker as `installed` after it has claimed the page, so the
    // worker in control is never the offer.
    if (w && container.controller && w !== container.controller) {
      waiting = w;
      changed();
    }
  };
  offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w?.addEventListener('statechange', () => {
      if (w.state === 'installed') offer(w);
    });
  });
}

/** Registers `/sw.js` (production builds only; the tests pass a fake container and reload). */
export function registerServiceWorker(
  container: ServiceWorkerContainer | undefined = 'serviceWorker' in navigator
    ? navigator.serviceWorker
    : undefined,
  reload?: () => void,
): void {
  if (!container) return;
  if (reload) reloadPage = reload;
  let reloading = false;
  container.addEventListener('controllerchange', () => {
    // Only the tab that chose Reload (a first install, or another tab's
    // Reload, also changes the controller), and never over held text.
    if (!requested || reloading) return;
    if (reloadHeld() !== null) {
      requested = false;
      return;
    }
    reloading = true;
    reloadPage();
  });
  void container
    .register('/sw.js', { scope: '/' })
    .then((reg) => {
      watch(reg, container);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void reg.update().catch(() => undefined);
      });
    })
    .catch(() => {
      // No worker (private mode, an insecure origin over --lan): the app works online only.
    });
}

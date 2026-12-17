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
 * Never in dev or the review kit (`import.meta.env.PROD` is false there), and
 * never on the story page.
 */
import { useSyncExternalStore } from 'react';

let waiting: ServiceWorker | null = null;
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

/** Reload into the new version: the waiting worker takes over, then the page reloads. */
export function applyUpdate(): void {
  if (!waiting) {
    window.location.reload();
    return;
  }
  waiting.postMessage('skip-waiting');
}

function watch(reg: ServiceWorkerRegistration): void {
  const offer = (w: ServiceWorker | null) => {
    // Only an update: the first install has no page to replace.
    if (w && navigator.serviceWorker.controller) {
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

/** Registers `/sw.js` (production builds only). */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Only after the user chose Reload (a first install also changes the controller).
    if (waiting && !reloading) {
      reloading = true;
      window.location.reload();
    }
  });
  void navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then((reg) => {
      watch(reg);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void reg.update().catch(() => undefined);
      });
    })
    .catch(() => {
      // No worker (private mode, an insecure origin over --lan): the app works online only.
    });
}

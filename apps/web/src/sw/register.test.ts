/** @vitest-environment jsdom */
/**
 * Batch 11 round 1, PB: a new version's Reload reloads only the tab that
 * chose it. Two controlled pages (two copies of the module, each with its own
 * fake worker container), one waiting worker shared by both.
 */
import { describe, expect, it, vi } from 'vitest';

type Register = typeof import('./register');

/** The waiting worker both pages see; activating it changes both pages' controller. */
function sharedWorker() {
  const pages: EventTarget[] = [];
  const worker = Object.assign(new EventTarget(), {
    state: 'installed' as ServiceWorkerState,
    postMessage: (msg: unknown) => {
      if (msg !== 'skip-waiting') return;
      worker.state = 'activated';
      for (const c of pages) c.dispatchEvent(new Event('controllerchange'));
    },
  });
  return {
    worker,
    /** A page controlled by the old worker, with the new one waiting. */
    container: () => {
      const reg = Object.assign(new EventTarget(), {
        waiting: worker,
        installing: null,
        update: () => Promise.resolve(),
      });
      const c = Object.assign(new EventTarget(), {
        controller: {},
        register: () => Promise.resolve(reg),
      });
      pages.push(c);
      return c as unknown as ServiceWorkerContainer;
    },
  };
}

async function page(
  container: ServiceWorkerContainer,
): Promise<{ sw: Register; reloads: number[] }> {
  vi.resetModules();
  const sw = await import('./register');
  const reloads: number[] = [];
  sw.registerServiceWorker(container, () => reloads.push(1));
  await new Promise<void>((r) => setTimeout(r, 0));
  return { sw, reloads };
}

describe('update reload (review round 1, PB)', () => {
  it('Reload in one tab reloads only that tab; the other keeps its offer and its text', async () => {
    const shared = sharedWorker();
    const a = await page(shared.container());
    const b = await page(shared.container());
    expect(a.sw.updateReady()).toBe(true);
    expect(b.sw.updateReady()).toBe(true);
    // B holds text in a composer.
    let unsent = 'A topic not added yet';
    b.sw.holdReload(() => (unsent ? 'held' : null));

    expect(a.sw.applyUpdate()).toBeNull();
    expect(a.reloads).toHaveLength(1);
    expect(b.reloads).toHaveLength(0);
    expect(b.sw.updateReady()).toBe(true);

    // B's own Reload waits while it holds text, then reloads at once.
    expect(b.sw.applyUpdate()).toBe('held');
    expect(b.reloads).toHaveLength(0);
    unsent = '';
    expect(b.sw.applyUpdate()).toBeNull();
    expect(b.reloads).toHaveLength(1);
  });

  it('the tab that chose Reload never reloads over text it holds', async () => {
    const shared = sharedWorker();
    const a = await page(shared.container());
    a.sw.holdReload(() => 'held');
    expect(a.sw.applyUpdate()).toBe('held');
    expect(shared.worker.state).toBe('installed');
    expect(a.reloads).toHaveLength(0);
  });
});

/**
 * WebKit, first visit: the first worker claims the page (`clients.claim`) while
 * the page's copy of it still reads `installed`, so it is both `controller` and
 * `waiting`/`installing`. That is no new version.
 */
describe('first install is not an update', () => {
  const claimed = () =>
    Object.assign(new EventTarget(), { state: 'installed' as ServiceWorkerState });

  const containerFor = (controller: EventTarget, reg: EventTarget) =>
    Object.assign(new EventTarget(), {
      controller,
      register: () => Promise.resolve(reg),
    }) as unknown as ServiceWorkerContainer;

  it('no offer when the waiting worker is the one in control', async () => {
    const worker = claimed();
    const reg = Object.assign(new EventTarget(), { waiting: worker, installing: null });
    const a = await page(containerFor(worker, reg));
    expect(a.sw.updateReady()).toBe(false);
  });

  it('no offer when the installing worker is in control by the time it reports installed', async () => {
    const worker = claimed();
    const reg = Object.assign(new EventTarget(), { waiting: null, installing: worker });
    const a = await page(containerFor(worker, reg));
    reg.dispatchEvent(new Event('updatefound'));
    worker.dispatchEvent(new Event('statechange'));
    expect(a.sw.updateReady()).toBe(false);
  });

  it('no offer while no worker is in control yet', async () => {
    const reg = Object.assign(new EventTarget(), { waiting: claimed(), installing: null });
    const container = Object.assign(new EventTarget(), {
      controller: null,
      register: () => Promise.resolve(reg),
    }) as unknown as ServiceWorkerContainer;
    const a = await page(container);
    expect(a.sw.updateReady()).toBe(false);
  });

  it('offers a worker installed beside the one in control', async () => {
    const next = claimed();
    const reg = Object.assign(new EventTarget(), { waiting: null, installing: next });
    const a = await page(containerFor(claimed(), reg));
    reg.dispatchEvent(new Event('updatefound'));
    next.dispatchEvent(new Event('statechange'));
    expect(a.sw.updateReady()).toBe(true);
  });
});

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

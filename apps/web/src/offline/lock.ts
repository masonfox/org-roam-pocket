/**
 * Batch 11 round 1 (PA): one lock shared by every Pocket tab of this origin.
 * `navigator.locks` where the browser has it (a lock held by a tab is let go
 * when the tab closes); otherwise a lock shared by everything in this page,
 * which still keeps two queues of one page apart (the tests' "two tabs").
 */

const chains = new Map<string, Promise<void>>();

/** Runs `fn` while holding the lock `name` (first come, first served). */
export function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (locks && typeof locks.request === 'function') {
    return locks.request(name, { mode: 'exclusive' }, () => fn()) as Promise<T>;
  }
  const before = chains.get(name) ?? Promise.resolve();
  const run = before.then(fn);
  chains.set(
    name,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

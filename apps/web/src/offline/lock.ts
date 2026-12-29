/**
 * Batch 11 round 1 (PA): one lock shared by every Pocket tab of this origin.
 * `navigator.locks` where the browser has it (a lock held by a tab is let go
 * when the tab closes); otherwise a lock shared by everything in this page,
 * which still keeps two queues of one page apart (the tests' "two tabs").
 */

const chains = new Map<string, Promise<void>>();
/** Fallback-only (no `navigator.locks`): names currently held, for `tryLock`. */
const busyFallback = new Set<string>();

/** Runs `fn` while holding the lock `name` (first come, first served). */
export function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (locks && typeof locks.request === 'function') {
    return locks.request(name, { mode: 'exclusive' }, () => fn()) as Promise<T>;
  }
  const before = chains.get(name) ?? Promise.resolve();
  busyFallback.add(name);
  const run = before.then(fn);
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  chains.set(name, settled);
  void settled.then(() => {
    if (chains.get(name) === settled) busyFallback.delete(name);
  });
  return run;
}

/**
 * Runs `fn` only if the lock `name` is free right now; otherwise resolves to
 * `'busy'` at once, without waiting for the holder. Used where a caller must
 * never block on another tab's in-flight work (the send lock, from
 * `remove`): the answer is a live snapshot, not a queued turn.
 */
export function tryLock<T>(name: string, fn: () => Promise<T>): Promise<T | 'busy'> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (locks && typeof locks.request === 'function') {
    return locks.request(name, { mode: 'exclusive', ifAvailable: true }, (lock) =>
      lock ? fn() : Promise.resolve('busy' as const),
    ) as Promise<T | 'busy'>;
  }
  if (busyFallback.has(name)) return Promise.resolve('busy' as const);
  return withLock(name, fn);
}

/**
 * Test-only: forgets every fallback lock's queue. A test that deliberately
 * leaves a `send()` unresolved (proving `add`/`remove` never wait on it)
 * would otherwise leave that lock name permanently busy in the no-Web-Locks
 * fallback, since nothing ever settles it, starving every later test in the
 * same file that takes the same lock.
 */
export function resetLocksForTests(): void {
  chains.clear();
  busyFallback.clear();
}

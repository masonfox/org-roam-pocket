/** @vitest-environment jsdom */
/**
 * Task 4.1 of `queue-first-journal-adds` (design decisions 1 and 2;
 * offline-queue "Every add is stored first", "Wait for the server when the
 * device cannot store"): the pure decision `fallbackAfterStoreFailure` that
 * `TodayScreen`'s composers use once `queue.add` has thrown or there is no
 * queue at all. The composer-level wiring (store, close, flush; the direct
 * send fallback) is covered by `TodayScreen.composer.test.tsx` and the e2e
 * suite (tasks.md 5.1); this file isolates the one branch that decides
 * whether a storage failure may still be sent directly.
 */
import { describe, expect, it } from 'vitest';
import { fallbackAfterStoreFailure } from './TodayScreen';

describe('AC1/AC7: fallbackAfterStoreFailure (task 4.1)', () => {
  it('sends directly online with nothing else waiting', () => {
    expect(fallbackAfterStoreFailure(true, 0)).toBe('direct');
  });

  it('AC7 "Storage refused with entries waiting": never overtakes a waiting entry', () => {
    expect(fallbackAfterStoreFailure(true, 1)).toBe('keep');
    expect(fallbackAfterStoreFailure(true, 3)).toBe('keep');
  });

  it('AC7 "Storage refused online" implies the device is online; offline always keeps the text', () => {
    expect(fallbackAfterStoreFailure(false, 0)).toBe('keep');
    expect(fallbackAfterStoreFailure(false, 2)).toBe('keep');
  });
});

/**
 * Batch 11: the queue in React. `useQueueState` follows the device's queue;
 * `useQueueFlush` replays it on the spec's triggers (offline-queue "Flush
 * triggers": when the app opens, when connectivity returns, when the app
 * returns to the foreground; never Background Sync), and also when another
 * write ends while the queue's first entry has not failed (so an entry
 * waiting only for that write goes at once). Nothing retries on a timer: an
 * entry that failed waits for the next trigger or Retry. A trigger or Retry
 * that found another write out is not lost: it goes when that write ends,
 * failed head or not (round 2, QF; only a new entry never retries one, PH).
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { NotesApi } from '../api/client';
import { queryKeys } from '../api/queries';
import { useWritesOutExcept } from '../editor/pending-saves';
import { syncKeys } from '../sync/useSync';
import type { FlushOutcome, JournalQueue, QueueState } from './queue';

export function useQueueState(queue: JournalQueue): QueueState {
  return useSyncExternalStore(queue.subscribe, queue.snapshot, queue.snapshot);
}

/** Replays the queue on its triggers; returns a flush function for Retry and new entries. */
export function useQueueFlush(
  queue: JournalQueue,
  api: NotesApi,
): (from?: 'add') => Promise<FlushOutcome> {
  const queryClient = useQueryClient();
  // A lifecycle trigger or Retry that waited for another write (QF).
  const deferred = useRef(false);
  const flush = useCallback(
    async (from?: 'add'): Promise<FlushOutcome> => {
      // The browser knows it is offline: nothing to try (the `online` event flushes).
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return { sent: 0, failed: null, offline: true, otherConflictIds: [] };
      }
      const out = await queue.flush(api);
      if (from !== 'add') deferred.current = out.deferred === true;
      if (out.sent > 0) {
        // The days written: the index (a day may be new) and any open day refetch.
        await queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
        await queryClient.invalidateQueries({ queryKey: ['note'] });
      }
      if (out.sent > 0 || out.failed || out.otherConflictIds.length > 0) {
        void queryClient.invalidateQueries({ queryKey: syncKeys.details });
        void queryClient.invalidateQueries({ queryKey: syncKeys.conflicts });
      }
      return out;
    },
    [queue, api, queryClient],
  );
  const latest = useRef(flush);
  useEffect(() => {
    latest.current = flush;
  });

  // On open (once the entries are read), on `online`, on returning to the foreground.
  useEffect(() => {
    void queue.load().then(() => latest.current());
    const onOnline = () => void latest.current();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void latest.current();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [queue]);

  // Another write ended: an entry that only waited for it goes now.
  const writeOut = useWritesOutExcept('queue');
  const wasOut = useRef(writeOut);
  useEffect(() => {
    const ended = wasOut.current && !writeOut;
    wasOut.current = writeOut;
    if (!ended) return;
    const first = queue.snapshot().entries[0];
    if (!first || queue.snapshot().sending !== null) return;
    if (deferred.current || !first.failure) void latest.current();
  }, [writeOut, queue]);

  return flush;
}

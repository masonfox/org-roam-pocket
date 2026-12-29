/**
 * Batch 11: the queue in React. `useQueueState` follows the device's queue;
 * `useQueueFlush` replays it on the spec's triggers (offline-queue "Flush
 * triggers": when the app opens, when connectivity returns, when the app
 * returns to the foreground; never Background Sync), on the retry timer
 * (task 3.2), and also when another write ends while the queue's head has
 * not failed (so an entry waiting only for that write goes at once). A
 * trigger or Retry that found another write out is not lost: it goes when
 * that write ends, failed head or not (round 2, QF; only a new entry never
 * retries one, PH).
 *
 * `useQueueFlush` is also the hook point task 3.3 asks for: once a flush
 * marks entries `sent` (or finds ones left over from a previous session,
 * never finalized — a failed read, or the app closed before it ran), it
 * reads each one's day's note and offers a screen the result through
 * `onSentNote`, called synchronously right before `queue.finalizeSent` for
 * that entry: a screen that calls `queryClient.setQueryData` for the note
 * from inside `onSentNote`, with nothing awaited after, gets that write and
 * the entry's removal from the queue (which `finalizeSent` applies at
 * once, synchronously) into the same React commit — no frame shows the sent
 * card and the new note together, or neither (design decision 3). A screen
 * that does not care can leave `onSentNote` unset; the entry is still
 * finalized once its note is read (or left `sent` again when the read
 * fails, to try on the next trigger).
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { NotesApi } from '../api/client';
import { queryKeys } from '../api/queries';
import { useWritesOutExcept } from '../editor/pending-saves';
import { syncKeys } from '../sync/useSync';
import {
  pendingSentEntries,
  type FlushOutcome,
  type JournalQueue,
  type QueueEntry,
  type QueueState,
  type SentInfo,
} from './queue';

export function useQueueState(queue: JournalQueue): QueueState {
  return useSyncExternalStore(queue.subscribe, queue.snapshot, queue.snapshot);
}

/**
 * The retry timer's backoff (task 3.2, offline-queue "Failures that may
 * clear retry on a timer"): 5 s, 15 s, 60 s, then every 5 min. Index 0 is
 * the delay before the *first* retry attempt.
 */
export const RETRY_DELAYS_MS = [5_000, 15_000, 60_000];
export const RETRY_STEADY_MS = 5 * 60_000;

function retryDelay(attempt: number): number {
  return RETRY_DELAYS_MS[attempt] ?? RETRY_STEADY_MS;
}

/** True while the retry timer may run at all (task 3.2's gating). */
function retryAllowed(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;
  return true;
}

/** The head entry the timer watches: may-clear only, never server-wide (403, task 3.2). */
function mayClearHead(entries: readonly QueueEntry[]): QueueEntry | null {
  const head = entries.find((e) => !e.sent && !e.refused);
  return head?.failure && !head.failure.serverWide ? head : null;
}

const EMPTY_OUTCOME: FlushOutcome = {
  sent: 0,
  failed: null,
  offline: false,
  otherConflictIds: [],
  refused: [],
  sentEntries: [],
};

/**
 * Replays the queue on its triggers and the retry timer; returns a flush
 * function for Retry and new entries. `onSentNote` is the hook point for
 * task 3.3 (see the module comment).
 */
export function useQueueFlush(
  queue: JournalQueue,
  api: NotesApi,
  onSentNote?: (info: SentInfo, note: Awaited<ReturnType<NotesApi['getNote']>>) => void,
): (from?: 'add') => Promise<FlushOutcome> {
  const queryClient = useQueryClient();
  // A lifecycle trigger or Retry that waited for another write (QF).
  const deferred = useRef(false);
  // The retry timer's backoff position and its pending timeout (task 3.2).
  const attempt = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearRetryTimer = useCallback(() => {
    if (retryTimer.current !== null) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
  }, []);

  // Always the current `flush` (defined below), so a timer or a listener
  // set up on an earlier render still calls the latest closure. Declared
  // before `scheduleRetry` and `flush` on purpose: both reference it
  // through `.current` only, at call time, never during render, so there
  // is no temporal-dead-zone or stale-closure risk either way, but keeping
  // the ref itself declared first satisfies the lint that otherwise reads
  // this as a forward reference.
  const latest = useRef<(from?: 'add' | 'timer') => Promise<FlushOutcome>>(() =>
    Promise.resolve(EMPTY_OUTCOME),
  );

  /**
   * (Re)arms the retry timer for the queue's current may-clear head, if any
   * (task 3.2): not for a server-wide (403) head, and only while visible
   * and online. Cancels any timer already running first, so a state change
   * (a new failure, success, visibility or connectivity) never leaves two
   * timers racing. Declared before `flush` so `flush` can call it with no
   * forward reference.
   */
  const scheduleRetry = useCallback(() => {
    clearRetryTimer();
    if (!mayClearHead(queue.snapshot().entries)) return;
    if (!retryAllowed()) return;
    const delay = retryDelay(attempt.current);
    retryTimer.current = setTimeout(() => {
      attempt.current += 1;
      void latest.current('timer');
    }, delay);
  }, [queue, clearRetryTimer]);

  /**
   * Reads each newly- or still-sent entry's day note and offers it to
   * `onSentNote`, then finalizes it (task 3.3). One entry at a time, in
   * order: a screen relying on the same-render swap sees them one at a
   * time too, never two at once. A failed read leaves the entry `sent`
   * for the next trigger to try again (never resent to the server).
   */
  const settleSent = useCallback(
    async (infos: readonly SentInfo[]): Promise<void> => {
      for (const info of infos) {
        if (info.noteId === null) {
          // Nothing to read (the server did not name the day's note):
          // finalized at once, the index invalidation below is this day's
          // only signal to re-render.
          queue.finalizeSent(info.entryId);
          continue;
        }
        let note: Awaited<ReturnType<NotesApi['getNote']>>;
        try {
          note = await api.getNote(info.noteId);
        } catch {
          // Left `sent`: the next trigger (or this one, for the entries
          // left over from a previous session) tries the read again.
          continue;
        }
        // No `await` between here and `finalizeSent`: the Query cache
        // write and the queue's own update land in the same React commit.
        onSentNote?.(info, note);
        queryClient.setQueryData(queryKeys.note(info.noteId), note);
        queue.finalizeSent(info.entryId);
      }
    },
    [queue, api, queryClient, onSentNote],
  );

  const flush = useCallback(
    async (from?: 'add' | 'timer'): Promise<FlushOutcome> => {
      // The browser knows it is offline: nothing to try (the `online` event flushes).
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return { ...EMPTY_OUTCOME, offline: true };
      }
      // A lifecycle trigger (including Retry and a new entry) restarts the
      // backoff at 5 s; only the timer's own call keeps advancing it.
      if (from !== 'timer') attempt.current = 0;
      const out = await queue.flush(api);
      if (from !== 'add') deferred.current = out.deferred === true;
      if (out.sent > 0) {
        // The days written: the index (a day may be new) and any open day
        // refetch. The sent entries' own notes are excluded here (design
        // decision 3): `settleSent` below reads and sets each one paired
        // with `finalizeSent`, in the same React commit, so the sent card
        // and the new heading swap atomically. Refetching one here first
        // would update `note.data` through React Query's own, unpaired
        // commit, landing before `finalizeSent` runs and showing the card
        // and the heading together for a frame (found while writing
        // queue-first-adds.spec.ts's AC2 frame-level test).
        const settlingIds = new Set(
          out.sentEntries.map((s) => s.noteId).filter((id): id is string => id !== null),
        );
        await queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
        await queryClient.invalidateQueries({
          queryKey: ['note'],
          predicate: (q) => !settlingIds.has(String(q.queryKey[1] ?? '')),
        });
      }
      if (out.sent > 0 || out.failed || out.refused.length > 0 || out.otherConflictIds.length > 0) {
        void queryClient.invalidateQueries({ queryKey: syncKeys.details });
        void queryClient.invalidateQueries({ queryKey: syncKeys.conflicts });
      }
      // A send that settled (sent or failed) resets the backoff too, so a
      // run of successes between two failures never leaves it advanced.
      if (out.sent > 0) attempt.current = 0;
      // Entries left `sent` from a previous session (a failed read, or the
      // app closed before this ran) are retried on every trigger, not only
      // the timer, alongside whatever this flush just sent.
      const leftOver = pendingSentEntries(queue.snapshot().entries).filter(
        (e) => !out.sentEntries.some((s) => s.entryId === e.id),
      );
      await settleSent([
        ...out.sentEntries,
        ...leftOver.map((e): SentInfo => ({
          entryId: e.id,
          date: e.date,
          noteId: e.sent?.id ?? null,
          path: e.sent?.id !== null ? (e.sent?.path ?? null) : null,
        })),
      ]);
      scheduleRetry();
      return out;
    },
    [queue, api, queryClient, settleSent, scheduleRetry],
  );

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

  // The retry timer itself: (re)armed whenever the queue's mirror changes
  // (a new failure, one that cleared, a delete), and whenever visibility or
  // connectivity might change whether it is currently allowed to run.
  useEffect(() => queue.subscribe(scheduleRetry), [queue, scheduleRetry]);
  useEffect(() => {
    scheduleRetry();
    return clearRetryTimer;
  }, [scheduleRetry, clearRetryTimer]);
  useEffect(() => {
    // Re-evaluated on every visibility change, in both directions:
    // `scheduleRetry` itself clears any running timer first and only
    // re-arms one when `retryAllowed()` says so, so going hidden or
    // offline stops a countdown already in flight, not only new ones.
    const onVisible = () => scheduleRetry();
    const onOffline = () => clearRetryTimer();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', scheduleRetry);
    window.addEventListener('offline', onOffline);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', scheduleRetry);
      window.removeEventListener('offline', onOffline);
    };
  }, [scheduleRetry, clearRetryTimer]);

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

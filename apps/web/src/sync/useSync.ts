/**
 * The shell's sync state (batch 10, tasks 10.1 and 10.3): the server's sync
 * details and open conflicts as queries, the periodic pull, Sync now / Retry,
 * and the inputs of the status state machine (`model.ts`).
 *
 * Pull (design.md D14 rule 5, decided here): a query whose function is
 * `POST /api/sync { push: false }`, so Query's own refetch hooks drive it: on
 * open (mount), on returning to the foreground (`refetchOnWindowFocus:
 * 'always'`, which Query ties to `visibilitychange`), and every 60 s while
 * visible (`refetchInterval`, not in the background). It is disabled while a
 * write is out (the status shows Saving), so a pull never runs beside a save,
 * a create or a journal write. A pull sends nothing: an unpushed commit waits
 * for Retry, Sync now or the next save (rule 7, no silent retry).
 *
 * `live: false` (tests of earlier batches, the story page) turns all of it
 * off: no request is made and only the writers' own reports count.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { NotesApi, SyncDetails, SyncOutcome } from '../api/client';
import { queryKeys } from '../api/queries';
import { defaultStorage, deleteDraftIf, onlyAwaitedPush } from '../editor/drafts';
import { confirmPushed } from '../editor/push-confirmed';
import { beginWrite, queueSettled, useAnyWriteOut } from '../editor/pending-saves';
import {
  deriveStatus,
  deviceDrafts,
  draftConditions,
  NO_QUEUE,
  type QueueReport,
  type SyncInputs,
} from './model';
import type { SyncStatus } from './status';

/** The pull interval while visible (sync-and-conflict "Pull on open and on a schedule"). */
export const PULL_INTERVAL_MS = 60_000;

export const syncKeys = {
  details: ['sync', 'details'] as const,
  pull: ['sync', 'pull'] as const,
  conflicts: ['conflicts'] as const,
  conflict: (id: string) => ['conflict', id] as const,
};

/** The toast after a failed push (sync-and-conflict "Error toast with retry"). */
export const PUSH_FAILED = "Couldn't push to the repo.";

export interface SyncState {
  status: SyncStatus;
  details: SyncDetails | null;
  /**
   * The details query's own state (tasks.md 4.1, design 11): Settings and
   * the Not synced screen use these for their own text, independent of
   * `deriveStatus` and the status chip (unchanged below).
   */
  checking: boolean;
  failed: boolean;
  /** The last successfully fetched details, kept through a later failed check. */
  known: SyncDetails | null;
  /** Open server conflicts (ids, oldest first), minus those being discarded. */
  serverConflicts: string[];
  /** Drafts on this device kept as a conflict or with a save owed. */
  device: ReturnType<typeof draftConditions>;
  /** Pull and push now; resolves with the outcome. */
  syncNow: () => Promise<SyncOutcome | null>;
  syncing: boolean;
  /** Re-reads the device's drafts (after the conflict view changed one). */
  rescan: () => void;
  /** Ids whose record is being discarded (Keep the other side, during its Undo). */
  hideConflict: (id: string, hidden: boolean) => void;
}

export function useSync({
  api,
  live,
  activity,
  onPushFailed,
  onPushConfirmed,
  queue = NO_QUEUE,
}: {
  api: NotesApi;
  live: boolean;
  activity: SyncStatus;
  /** The offline queue's count, failures and send (batch 11). */
  queue?: QueueReport;
  onPushFailed: () => void;
  /**
   * The server has no unpushed commit left (round 1, JD): every save flow
   * reconciled what it committed; `owed` is true when one still owes a save.
   */
  onPushConfirmed?: (owed: boolean) => void;
}): SyncState {
  const queryClient = useQueryClient();
  const on = live && !!api.syncDetails && !!api.sync;
  // Any write out (a save, a create, a journal write, a conflict resolution,
  // Sync now: the shared in-flight state, round 1 JH): no pull beside it.
  const writeOut = useAnyWriteOut();
  const writing = activity.kind === 'saving' || writeOut;

  const details = useQuery({
    queryKey: syncKeys.details,
    queryFn: ({ signal }) => (api.syncDetails as NonNullable<NotesApi['syncDetails']>)(signal),
    enabled: on,
  });
  const conflicts = useQuery({
    queryKey: syncKeys.conflicts,
    queryFn: ({ signal }) => (api.listConflicts as NonNullable<NotesApi['listConflicts']>)(signal),
    enabled: on && !!api.listConflicts,
  });
  const [scan, setScan] = useState(0);
  const after = useCallback(
    (res: SyncOutcome) => {
      if (res.kind === 'offline') return;
      if (res.details) queryClient.setQueryData(syncKeys.details, res.details);
      if (res.details && res.details.unpushed === 0) {
        // Every commit a 202 answered is on the remote (round 1, JD): the
        // live save flows reconcile theirs, and a stored draft that only
        // waited for that push owes nothing more.
        const owed = confirmPushed();
        const storage = defaultStorage();
        for (const d of deviceDrafts(storage as Storage | null)) {
          if (onlyAwaitedPush(d)) deleteDraftIf(storage, d);
          else if (d.conflictId === undefined && d.unverified?.sent === d.text) {
            // A 202 whose follow-up read failed (round 2, MD): owed nothing
            // once the note is that commit with exactly the text sent.
            const { rev, sent } = d.unverified;
            void api
              .getNote(d.noteId)
              .then((note) => {
                if (note.rev === rev && note.text === sent && deleteDraftIf(storage, d)) {
                  setScan((n) => n + 1);
                }
              })
              .catch(() => undefined);
          }
        }
        setScan((n) => n + 1);
        onPushConfirmed?.(owed);
      }
      if (res.kind === 'conflict' || (res.details?.conflicts ?? 0) > 0) {
        void queryClient.invalidateQueries({ queryKey: syncKeys.conflicts });
      }
      if (res.kind !== 'not-synced' || res.details) {
        // The index follows the pulled HEAD (the open note in Read follows `details.head`).
        void queryClient.invalidateQueries({ queryKey: queryKeys.index });
      }
    },
    [api, queryClient, onPushConfirmed],
  );
  useQuery({
    queryKey: syncKeys.pull,
    queryFn: async () => {
      const res = await (api.sync as NonNullable<NotesApi['sync']>)({ push: false });
      after(res);
      return res;
    },
    enabled: on && !writing,
    refetchInterval: PULL_INTERVAL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: 'always',
    staleTime: PULL_INTERVAL_MS - 5_000,
  });

  // After a write settles, the server's standing state may have changed.
  const [lastActivity, setLastActivity] = useState(activity.kind);
  if (lastActivity !== activity.kind) {
    setLastActivity(activity.kind);
    if (on && lastActivity === 'saving') {
      void queryClient.invalidateQueries({ queryKey: syncKeys.details });
      void queryClient.invalidateQueries({ queryKey: syncKeys.conflicts });
    }
  }

  const [syncing, setSyncing] = useState(false);
  const syncNow = useCallback(async () => {
    if (!api.sync) return null;
    setSyncing(true);
    const end = beginWrite('sync');
    const settled = queueSettled();
    if (settled) await settled;
    try {
      const res = await api.sync({ push: true });
      after(res);
      if (res.kind === 'not-synced' && (res.details?.unpushed ?? 0) > 0) onPushFailed();
      return res;
    } finally {
      end();
      setSyncing(false);
    }
  }, [api, after, onPushFailed]);

  // Device drafts: read again whenever the status moves, the window gets a
  // storage event (another tab), or a screen asks.
  const rescan = useCallback(() => setScan((n) => n + 1), []);
  useEffect(() => {
    const onStorage = () => rescan();
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [rescan]);
  const device = useMemo(
    () => draftConditions(live ? deviceDrafts(defaultStorage() as Storage | null) : []),
    // Re-read on each status change and explicit rescan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activity, scan],
  );

  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const hideConflict = useCallback((id: string, hide: boolean) => {
    setHidden((s) => {
      const next = new Set(s);
      if (hide) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const serverConflicts = useMemo(
    () => (conflicts.data ?? []).map((c) => c.id).filter((id) => !hidden.has(id)),
    [conflicts.data, hidden],
  );
  const deviceConflictIds = new Set(device.conflicts.map((d) => d.conflictId));
  const inputs: SyncInputs = {
    activity,
    serverUnpushed: details.data?.unpushed ?? 0,
    // A server conflict whose draft is on this device counts once.
    serverConflicts: serverConflicts.filter((id) => !deviceConflictIds.has(id)).length,
    deviceConflicts: device.conflicts.filter((d) => !hidden.has(d.conflictId ?? '')).length,
    deviceNotSynced: device.notSynced.length,
    ...queue,
  };
  return {
    status: deriveStatus(inputs),
    details: details.data ?? null,
    checking: details.isFetching,
    failed: details.isError,
    known: details.data ?? null,
    serverConflicts,
    device,
    syncNow,
    syncing,
    rescan,
    hideConflict,
  };
}

/**
 * `api` with every save reported: a save the server committed but could not
 * push (202, Not synced) calls `onPushFailed` (the error toast with Retry);
 * a plain save says nothing (sync-and-conflict "Plain saves do not toast").
 */
export function withPushToast(api: NotesApi, onPushFailed: () => void): NotesApi {
  return {
    ...api,
    saveNote: async (...a) => {
      const res = await api.saveNote(...a);
      if (res.kind === 'not-synced') onPushFailed();
      return res;
    },
  };
}

/**
 * add-tasks-tab group 5/6: completing a task from the Tasks screen
 * (`specs/tasks/spec.md` "Complete a task", "Undo names the task",
 * "Completion is disabled, not hidden", "A conflict stays in the row";
 * `specs/sync-and-conflict/spec.md` "A task completion is a note save";
 * `specs/offline-queue/spec.md` "Completing a task needs a connection";
 * design.md D4/D5).
 *
 * The edit is never a draft and never opens an editor: it reads the note at
 * its current revision, finds the heading by `{ordinal, line}`
 * (`findSection`), splices the completion (`completionEdit`) and saves
 * through the same `POST /api/notes/:id/save` path the section editor uses
 * (`useSaveFlow`, `SectionEditor.tsx`), with the usual `baseRev` and device
 * label. `useCompleteTask` holds nothing about one note's text across calls:
 * every tap, retry and undo re-reads the note fresh.
 *
 * `TasksWithCompletion` composes the hook with `TasksScreen`, taking from
 * the shell exactly what Today's `SectionEditor` save path takes: the
 * online state, the read-only (blocked-checkout) message, the status
 * reporter, the toast host and a way to open the conflict view.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  completionEdit,
  findSection,
  headingSections,
  journalFileDay,
  sectionText,
  undoCompletion,
  type Task,
} from '@org-roam-pocket/org';
import type { NotesApi, SaveResult } from '../api/client';
import { queryKeys, tasksQuery } from '../api/queries';
import { currentDevice } from '../editor/device';
import { beginSave } from '../editor/pending-saves';
import type { Clock } from '../journal/clock';
import { dayHasPendingAdd, type QueueEntry } from '../offline/queue';
import type { StatusUpdate } from '../sync/status';
import TasksScreen, { taskKey, type RowState, type TasksScreenProps } from './TasksScreen';

/** The row's reason when the heading moved under it (AC "The heading moved"). */
export const REFRESH_REASON = 'This task changed. Refresh and try again.';
/** The row's reason offline (`offline-queue` "Completing a task needs a connection"). */
export const OFFLINE_REASON = 'Completing needs a connection.';
/**
 * The row's reason in read-only mode. Always this fixed sentence: the
 * server's own blocked-checkout message (`readOnlyMessage`) belongs only to
 * the shell's banner (`AppFrame.tsx`), never to the checkbox's reason.
 */
export const READ_ONLY_REASON = "Saving is paused, so tasks can't be completed.";
/**
 * The row's reason while that day has a pending add (task 4.6,
 * offline-queue "Task checkboxes wait for pending adds", decision 6): the
 * same sentence Today's pencils use, `NOTE_STILL_SAVING`, never the queue's
 * own wording (consistent with every other hold of a note's edits).
 */
export const TASK_STILL_SAVING = 'This note is still saving. Try again in a moment.';
/** Undo's toast when the section no longer holds the bytes the completion wrote. */
export const UNDO_REFUSED = "Couldn't undo: this task changed.";
/** How long a completed row lingers before it leaves (spec "Complete a task"). */
export const LINGER_MS = 4000;

/** What the toast host (the shell's single toast) takes. */
export interface ToastRequest {
  message: string;
  action?: { label: string; onAction: () => void };
}

type Edit = NonNullable<ReturnType<typeof completionEdit>>;

interface Conflict {
  review: () => void;
  retry: () => void;
}

interface PerTask {
  lingering?: true;
  conflict?: Conflict;
  /** The heading moved under this task (B1): shown in the row until the next refetch. */
  headingMoved?: true;
}

export interface UseCompleteTaskOptions {
  api: NotesApi;
  clock: Clock;
  /** `useOnline()` at the call site. */
  online: boolean;
  /** The server's checkout is blocked (writes disabled): the shell's `sync.details?.blocked`. */
  readOnly: boolean;
  /**
   * The server's own sentence for the blocked checkout, when it has one.
   * Not used for the row's reason (B2): that is always {@link READ_ONLY_REASON}.
   * Kept here only so callers may pass it through to their own banner; this
   * hook itself never reads it for the checkbox's text.
   */
  readOnlyMessage?: string | null;
  /**
   * The device's queue entries (task 4.6, offline-queue "Task checkboxes
   * wait for pending adds"): a journal task whose day has a pending add
   * waits, same as that day's pencils (decision 6). Defaults to none, so a
   * caller that does not pass it behaves exactly as before this task.
   */
  queueEntries?: readonly QueueEntry[];
  /** The shell's one toast host (batch 10's `showToast`), reused rather than a second mechanism. */
  showToast: (t: ToastRequest) => void;
  /** Opens the conflict view for a routeId (the shell's `openConflict`). */
  openConflict: (routeId: string) => void;
  /** Reports Saving / Saved / Conflict to the shell's status dot, as every other writer does. */
  onStatus?: ((status: StatusUpdate, message: string | null) => void) | undefined;
  /** Milliseconds a completed row lingers before it leaves; 4 s by default (tests may shorten it). */
  lingerMs?: number;
}

/**
 * The section `completionEdit` wrote to, found again at the same ordinal
 * (never by its old line: a completion changes the keyword, so the line the
 * task started from no longer matches once it has landed).
 */
function sectionAfterCompletion(text: string, ordinal: number): ReturnType<typeof findSection> {
  return headingSections(text)[ordinal] ?? null;
}

/** The whole-section bytes `completionEdit` last wrote, read back after a completion with no answer. */
function landed(noteText: string, section: ReturnType<typeof findSection>, edit: Edit): boolean {
  return section !== null && sectionText(noteText, section) === edit.after;
}

export function useCompleteTask(opts: UseCompleteTaskOptions) {
  const { api, clock, online, readOnly, showToast, openConflict, onStatus } = opts;
  const optQueueEntries = opts.queueEntries;
  const queueEntries = useMemo(() => optQueueEntries ?? [], [optQueueEntries]);
  const lingerMs = opts.lingerMs ?? LINGER_MS;
  const queryClient = useQueryClient();
  const [perTask, setPerTask] = useState<Record<string, PerTask>>({});
  /** The latest `complete`, so a retry closure never calls a stale one (no self-reference). */
  const completeRef = useRef<(task: Task) => void>(() => undefined);
  /** Tasks with a save in flight right now (NB "double tap saves once"): checked synchronously. */
  const pendingRef = useRef<Set<string>>(new Set());
  /** `perTask`, readable from `complete`'s closure without being in its deps. */
  const perTaskRef = useRef(perTask);
  useEffect(() => {
    perTaskRef.current = perTask;
  }, [perTask]);
  /** One linger timer per task (NB1): cleared on unmount and when the task toggles again. */
  const timersRef = useRef<Map<string, number>>(new Map());

  useEffect(
    () => () => {
      for (const id of timersRef.current.values()) window.clearTimeout(id);
      timersRef.current.clear();
    },
    [],
  );

  const setTask = useCallback((key: string, patch: PerTask | null) => {
    setPerTask((cur) => {
      if (patch === null) {
        if (!(key in cur)) return cur;
        return Object.fromEntries(Object.entries(cur).filter(([k]) => k !== key));
      }
      return { ...cur, [key]: { ...cur[key], ...patch } };
    });
  }, []);

  /** Clears `key`'s pending linger timer (if any) and its per-task row state (NB1). */
  const clearTask = useCallback(
    (key: string) => {
      const id = timersRef.current.get(key);
      if (id !== undefined) {
        window.clearTimeout(id);
        timersRef.current.delete(key);
      }
      setTask(key, null);
    },
    [setTask],
  );

  /** Arms (or re-arms) `key`'s linger timer, replacing any still running for it (NB1). */
  const armLinger = useCallback(
    (key: string, onElapsed: () => void) => {
      const existing = timersRef.current.get(key);
      if (existing !== undefined) window.clearTimeout(existing);
      const id = window.setTimeout(() => {
        timersRef.current.delete(key);
        onElapsed();
      }, lingerMs);
      timersRef.current.set(key, id);
    },
    [lingerMs],
  );

  const refetchTasks = useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.tasks, exact: true }),
    [queryClient],
  );

  const globalReason = !online ? OFFLINE_REASON : readOnly ? READ_ONLY_REASON : null;

  const rowState = useMemo<Readonly<Record<string, RowState>>>(
    () =>
      new Proxy(
        {},
        {
          get(_target, prop: string | symbol): RowState | undefined {
            if (typeof prop !== 'string') return undefined;
            const st = perTask[prop];
            if (st?.conflict) {
              return { conflict: true, onReview: st.conflict.review, onRetry: st.conflict.retry };
            }
            if (st?.lingering) return { lingering: true };
            if (st?.headingMoved) return { movedReason: REFRESH_REASON };
            return globalReason ? { disabledReason: globalReason } : undefined;
          },
        },
      ) as Readonly<Record<string, RowState>>,
    [perTask, globalReason],
  );

  const runUndo = useCallback(
    async (task: Task, edit: Edit) => {
      const key = taskKey(task);
      const note = await api.getNote(task.noteId);
      const section = sectionAfterCompletion(note.text, task.ordinal);
      const text = section ? undoCompletion(note.text, section, edit) : null;
      if (!text) {
        showToast({ message: UNDO_REFUSED });
        return;
      }
      // Registered like every other writer (B3), so periodic pull and the
      // editor see this note is saving.
      const end = beginSave(task.noteId);
      let res: SaveResult;
      try {
        res = await api.saveNote(task.noteId, {
          text,
          baseRev: note.rev,
          device: currentDevice(),
        });
      } finally {
        end();
      }
      if (res.kind === 'saved') {
        clearTask(key);
        void refetchTasks();
      }
    },
    [api, showToast, clearTask, refetchTasks],
  );

  const complete = useCallback(
    (task: Task) => {
      // Defence in depth: the row already disables the checkbox offline and
      // read-only, so this never fires then, but a direct call must still
      // write nothing (AC "offline tap writes and queues nothing").
      if (!online || readOnly) return;
      // Task 4.6, offline-queue "Task checkboxes wait for pending adds"
      // (decision 6): a task of a day with an entry on its way in writes
      // nothing either, same defence in depth. `TasksWithCompletion` below
      // already disables the row for this; this only guards a direct call.
      if (task.journal) {
        const pendingDay = journalFileDay(task.file);
        if (pendingDay && dayHasPendingAdd(queueEntries, pendingDay, online)) return;
      }
      const key = taskKey(task);
      // Double-tap guard (B3): a tap on a task already completing or
      // lingering is ignored, one save per task.
      if (pendingRef.current.has(key) || perTaskRef.current[key]?.lingering) return;
      pendingRef.current.add(key);
      void (async () => {
        try {
          const note = await api.getNote(task.noteId);
          const section = findSection(note.text, { ordinal: task.ordinal, line: task.line });
          if (!section) {
            // The heading moved: nothing is written; the row says so and the
            // list reloads (spec "Complete a task", "The heading moved").
            setTask(key, { headingMoved: true });
            await refetchTasks();
            setTask(key, null);
            return;
          }
          const edit = completionEdit(note.text, section, clock());
          // Repeating tasks refuse the edit (Emacs shifts the date instead); the
          // row already disables the checkbox for these, so this is unreached in
          // the app, but never writes if it somehow is.
          if (!edit) return;
          onStatus?.({ kind: 'saving' }, null);
          // Registered like every other writer (B3), so periodic pull and the
          // editor see this note is saving.
          const end = beginSave(task.noteId);
          let res: SaveResult;
          try {
            res = await api.saveNote(task.noteId, {
              text: edit.text,
              baseRev: note.rev,
              device: currentDevice(),
            });
          } finally {
            end();
          }
          if (res.kind === 'saved') {
            onStatus?.({ kind: 'saved' }, null);
            setTask(key, { lingering: true });
            let settled = false;
            showToast({
              message: `Marked DONE: ${task.title}`,
              action: {
                label: 'Undo',
                onAction: () => {
                  if (settled) return;
                  settled = true;
                  void runUndo(task, edit);
                },
              },
            });
            armLinger(key, () => {
              settled = true;
              setTask(key, null);
              void refetchTasks();
            });
            return;
          }
          if (res.kind === 'conflict') {
            const conflictId = res.conflictId;
            setTask(key, {
              conflict: {
                review: () => openConflict(conflictId),
                retry: () => {
                  setTask(key, null);
                  completeRef.current(task);
                },
              },
            });
            onStatus?.({ kind: 'conflict' }, null);
            return;
          }
          if (res.kind === 'offline') {
            // No response at all (D4): re-read and decide from the heading's
            // own bytes, never from a queue id.
            const note2 = await api.getNote(task.noteId).catch(() => null);
            const section2 = note2 ? sectionAfterCompletion(note2.text, task.ordinal) : null;
            if (note2 && landed(note2.text, section2, edit)) {
              setTask(key, { lingering: true });
              armLinger(key, () => {
                setTask(key, null);
                void refetchTasks();
              });
            }
            // Else: it had not landed. Nothing changes, so the checkbox is
            // offered again exactly as before the tap.
          }
          // `refused` / `not-synced`: nothing in the spec names a row state for
          // these; the task stays open and the checkbox is offered again.
        } finally {
          pendingRef.current.delete(key);
        }
      })();
    },
    [
      api,
      clock,
      online,
      readOnly,
      queueEntries,
      onStatus,
      showToast,
      openConflict,
      setTask,
      refetchTasks,
      armLinger,
      runUndo,
    ],
  );
  useLayoutEffect(() => {
    completeRef.current = complete;
  });

  return { rowState, complete };
}

export interface TasksWithCompletionProps
  extends
    Pick<
      TasksScreenProps,
      'api' | 'clock' | 'onOpenTask' | 'query' | 'hideHeader' | 'onReady' | 'fallbackFocusRef'
    >,
    Omit<UseCompleteTaskOptions, 'api' | 'clock'> {}

/** `TasksScreen` wired to the real completion hook: what `AppFrame` renders for `#/tasks`. */
export function TasksWithCompletion({
  api,
  clock,
  onOpenTask,
  query,
  hideHeader,
  onReady,
  fallbackFocusRef,
  ...hookOpts
}: TasksWithCompletionProps) {
  const { rowState, complete } = useCompleteTask({ api, clock, ...hookOpts });
  // Task 4.6: the checkbox's own disabled reason for a task of a day with a
  // pending add, merged in at this screen only — the hook's `rowState`
  // keys by `taskKey` alone (no file), while the query's own snapshot
  // (`TasksFrame`'s, shared with this screen) has every task's file.
  // Conflict, lingering and "the heading moved" always take priority.
  const queueEntries = useMemo(() => hookOpts.queueEntries ?? [], [hookOpts.queueEntries]);
  const online = hookOpts.online;
  // Task 4.6: `query` is only given from `TasksFrame`'s own observer; a
  // direct render (tests, or a caller with no query of its own) still
  // needs the task list to know which rows to hold, so this reads the
  // same cached query `TasksScreen` would, disabled whenever `query` is
  // already given (never a second network call).
  const ownQuery = useQuery({ ...tasksQuery(api), enabled: query === undefined });
  const tasks = useMemo(() => (query ?? ownQuery).data?.tasks ?? [], [query, ownQuery]);
  const mergedRowState = useMemo(() => {
    if (queueEntries.length === 0 || tasks.length === 0) return rowState;
    const extra = new Map<string, RowState>();
    for (const t of tasks) {
      if (!t.journal) continue;
      const pendingDay = journalFileDay(t.file);
      if (!pendingDay || !dayHasPendingAdd(queueEntries, pendingDay, online)) continue;
      const key = taskKey(t);
      const st = rowState[key];
      if (st?.conflict || st?.lingering || st?.movedReason) continue;
      extra.set(key, { disabledReason: TASK_STILL_SAVING });
    }
    if (extra.size === 0) return rowState;
    // A new Proxy, not a spread: `rowState` has no own keys (its behaviour
    // lives entirely in its `get` trap, including the offline/read-only
    // fallback for every key), so this falls through to it for every task
    // this loop did not just hold.
    return new Proxy(
      {},
      {
        get(_target, prop: string | symbol): RowState | undefined {
          if (typeof prop !== 'string') return undefined;
          return extra.get(prop) ?? rowState[prop];
        },
      },
    ) as Readonly<Record<string, RowState>>;
  }, [rowState, tasks, queueEntries, online]);
  return (
    <TasksScreen
      api={api}
      clock={clock}
      onOpenTask={onOpenTask}
      rowState={mergedRowState}
      onComplete={complete}
      {...(query ? { query } : {})}
      {...(hideHeader !== undefined ? { hideHeader } : {})}
      {...(onReady ? { onReady } : {})}
      {...(fallbackFocusRef ? { fallbackFocusRef } : {})}
    />
  );
}

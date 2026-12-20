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
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  completionEdit,
  findSection,
  headingSections,
  sectionText,
  undoCompletion,
  type Task,
} from '@org-roam-pocket/org';
import type { NotesApi } from '../api/client';
import { queryKeys } from '../api/queries';
import { currentDevice } from '../editor/device';
import type { Clock } from '../journal/clock';
import type { StatusUpdate } from '../sync/status';
import TasksScreen, { taskKey, type RowState, type TasksScreenProps } from './TasksScreen';

/** The row's reason when the heading moved under it (AC "The heading moved"). */
export const REFRESH_REASON = 'This task changed. Refresh and try again.';
/** The row's reason offline (`offline-queue` "Completing a task needs a connection"). */
export const OFFLINE_REASON = 'Completing needs a connection.';
/** The row's reason in read-only mode, when the server gave none of its own. */
export const READ_ONLY_REASON = "Saving is paused, so tasks can't be completed.";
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
}

export interface UseCompleteTaskOptions {
  api: NotesApi;
  clock: Clock;
  /** `useOnline()` at the call site. */
  online: boolean;
  /** The server's checkout is blocked (writes disabled): the shell's `sync.details?.blocked`. */
  readOnly: boolean;
  /** The server's own sentence for the blocked checkout, when it has one. */
  readOnlyMessage?: string | null;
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
  const { api, clock, online, readOnly, readOnlyMessage, showToast, openConflict, onStatus } = opts;
  const lingerMs = opts.lingerMs ?? LINGER_MS;
  const queryClient = useQueryClient();
  const [perTask, setPerTask] = useState<Record<string, PerTask>>({});
  /** The latest `complete`, so a retry closure never calls a stale one (no self-reference). */
  const completeRef = useRef<(task: Task) => void>(() => undefined);

  const setTask = useCallback((key: string, patch: PerTask | null) => {
    setPerTask((cur) => {
      if (patch === null) {
        if (!(key in cur)) return cur;
        return Object.fromEntries(Object.entries(cur).filter(([k]) => k !== key));
      }
      return { ...cur, [key]: { ...cur[key], ...patch } };
    });
  }, []);

  const refetchTasks = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: queryKeys.tasks, exact: true }),
    [queryClient],
  );

  const globalReason = !online
    ? OFFLINE_REASON
    : readOnly
      ? readOnlyMessage || READ_ONLY_REASON
      : null;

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
      const res = await api.saveNote(task.noteId, {
        text,
        baseRev: note.rev,
        device: currentDevice(),
      });
      if (res.kind === 'saved') {
        setTask(key, null);
        refetchTasks();
      }
    },
    [api, showToast, setTask, refetchTasks],
  );

  const complete = useCallback(
    (task: Task) => {
      // Defence in depth: the row already disables the checkbox offline and
      // read-only, so this never fires then, but a direct call must still
      // write nothing (AC "offline tap writes and queues nothing").
      if (!online || readOnly) return;
      const key = taskKey(task);
      void (async () => {
        const note = await api.getNote(task.noteId);
        const section = findSection(note.text, { ordinal: task.ordinal, line: task.line });
        if (!section) {
          // The heading moved: nothing is written; a toast says so and the
          // list reloads (spec "Complete a task", "The heading moved").
          showToast({ message: REFRESH_REASON });
          refetchTasks();
          return;
        }
        const edit = completionEdit(note.text, section, clock());
        // Repeating tasks refuse the edit (Emacs shifts the date instead); the
        // row already disables the checkbox for these, so this is unreached in
        // the app, but never writes if it somehow is.
        if (!edit) return;
        onStatus?.({ kind: 'saving' }, null);
        const res = await api.saveNote(task.noteId, {
          text: edit.text,
          baseRev: note.rev,
          device: currentDevice(),
        });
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
          window.setTimeout(() => {
            settled = true;
            setTask(key, null);
            refetchTasks();
          }, lingerMs);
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
            window.setTimeout(() => {
              setTask(key, null);
              refetchTasks();
            }, lingerMs);
          }
          // Else: it had not landed. Nothing changes, so the checkbox is
          // offered again exactly as before the tap.
        }
        // `refused` / `not-synced`: nothing in the spec names a row state for
        // these; the task stays open and the checkbox is offered again.
      })();
    },
    [
      api,
      clock,
      online,
      readOnly,
      onStatus,
      showToast,
      openConflict,
      setTask,
      refetchTasks,
      lingerMs,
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
    Pick<TasksScreenProps, 'api' | 'clock' | 'onOpenTask'>,
    Omit<UseCompleteTaskOptions, 'api' | 'clock'> {}

/** `TasksScreen` wired to the real completion hook: what `AppFrame` renders for `#/tasks`. */
export function TasksWithCompletion({
  api,
  clock,
  onOpenTask,
  ...hookOpts
}: TasksWithCompletionProps) {
  const { rowState, complete } = useCompleteTask({ api, clock, ...hookOpts });
  return (
    <TasksScreen
      api={api}
      clock={clock}
      onOpenTask={onOpenTask}
      rowState={rowState}
      onComplete={complete}
    />
  );
}

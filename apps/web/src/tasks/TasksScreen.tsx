/**
 * Tasks (OpenSpec `add-tasks-tab`, tasks.md 4.2 to 4.6): the Agenda | Backlog
 * screen, lazy-loaded by the shell (`AppFrame.tsx`). Built only from the
 * app's own components and tokens (SegmentedControl, Chip, Sheet,
 * EmptyState, Button, Toast, TypeLabel, TodoKeyword, the shell's eyebrow
 * row): no new colour literal, no new token (design D8). Ported from the
 * prototype's `TasksScreen.tsx` (decisions-v3), onto build 1's real
 * `Task`/`TaskDate` types and this screen's own model (`./model.ts`).
 *
 * Completion (tasks.md group 5/6) is real: the checkbox calls `onComplete`,
 * wired by `tasks/completion.tsx`'s `useCompleteTask` (through `AppFrame`,
 * the same way Today's `SectionEditor` save path is wired). `rowState` is
 * the hook's escape hatch so it can mark a task lingering, disabled or
 * conflicted without this file restructuring its rows. There is no local,
 * save-less preview any more: a screen with no `onComplete` simply does not
 * write (used only by tests that do not exercise completion).
 */
import {
  Fragment,
  useMemo,
  useRef,
  useLayoutEffect,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { Task } from '@org-roam-pocket/org';
import type { NotesApi, TasksSnapshot } from '../api/client';
import { tasksQuery } from '../api/queries';
import type { Clock } from '../journal/clock';
import { Button } from '../components/Button';
import { Chip } from '../components/Chip';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/icons';
import { SegmentedControl } from '../components/SegmentedControl';
import { Sheet } from '../components/Sheet';
import { TypeLabel } from '../components/TypeLabel';
import { Placeholder, WaitStatus } from '../loading/Placeholder';
import { useWait } from '../loading/useWait';
import { TodoKeyword } from '../read/OrgView';
import { ScreenRow, ShellStatus } from '../shell/chrome';
import { relativeTime } from '../search/relative-time';
import {
  CAP,
  GROUPS,
  OPEN_KEYWORD_ORDER,
  backlogLinkLabel,
  dueOffset,
  groupOf,
  groupTasks,
  isRepeating,
  notesByOpenCountThenTitle,
  plan,
  viewOf,
  type GroupId,
  type View,
} from './model';

/** The checkbox explains why it does nothing, instead of writing (design D8, V1.11). */
const REPEAT_TEXT = 'Repeating task. Complete it in Emacs.';
const DONE_LIST_CAP = 50;

/** `noteId:ordinal`: unique and stable within one task list (no heading ID, D2). */
export function taskKey(t: Task): string {
  return `${t.noteId}:${t.ordinal}`;
}

const OPEN_KEYWORD_SET = new Set(OPEN_KEYWORD_ORDER);
const isOpen = (t: Task) => OPEN_KEYWORD_SET.has(t.keyword);
const noop = () => undefined;

/** Per-task UI state a completion hook (group 5/6) can set without this file's rows changing shape. */
export interface RowState {
  /** Struck through, DONE, no relative wording (AC7, AC12). */
  lingering?: boolean;
  /** Shown instead of the checkbox's default reason; null disables with no stated reason yet. */
  disabledReason?: string | null;
  /** "Not completed: this note changed on another device." (AC16). */
  conflict?: boolean;
  /** Conflict row actions: Review opens the conflict view, Try again repeats the completion. */
  onReview?: () => void;
  onRetry?: () => void;
  /**
   * The heading moved under the task (spec "The heading moved"): shown in
   * the row like the conflict reason, until the next refetch clears it.
   */
  movedReason?: string | null;
}

export interface TasksScreenProps {
  api: NotesApi;
  clock: Clock;
  /** Opens the note at the task's heading (`?h=<ordinal>`; the shell resolves the route). */
  onOpenTask: (noteId: string, ordinal: number) => void;
  /** Per-task overrides from a real completion hook (group 5); keyed by {@link taskKey}. */
  rowState?: Readonly<Record<string, RowState>>;
  /** Called when the checkbox is tapped and the task is not disabled. */
  onComplete?: (task: Task) => void;
  /**
   * The tasks query, owned by `TasksFrame` (design 8, tasks.md 2.1): when
   * given, this screen reads it instead of starting its own observer, so
   * code and data load in parallel with one `getTasks` call, not two
   * (`refetchOnMount: 'always'` would otherwise fetch again here). Omitted
   * by tests that render this screen on its own.
   */
  query?: UseQueryResult<TasksSnapshot, Error>;
  /** `TasksFrame` draws the real header instead; this screen's own is skipped. */
  hideHeader?: boolean;
  /**
   * B6's last resort when `hideHeader` is set (tasks.md gap fix): this
   * screen has no heading of its own then, so the owner (`TasksFrame`)
   * passes a ref to the real header it drew instead. Focus must never drop
   * to `body`.
   */
  fallbackFocusRef?: React.RefObject<HTMLElement | null>;
  /**
   * Called once this screen's code has actually rendered (tasks.md 2.1):
   * `TasksFrame` uses it to know when to stop including the code's own
   * loading time in its one combined wait.
   */
  onReady?: () => void;
}

/**
 * The task's checkbox: the read view's list checkbox, in a 44px target
 * (design D8). Its accessible name is "Mark done: <title>" when enabled, or
 * "Not available: <title>" when disabled, with the reason attached as its
 * description (spec "Tasks screen accessibility and layout").
 */
function TaskCheckbox({
  done,
  closed,
  repeating,
  disabled,
  title,
  reasonId,
  onPress,
}: {
  done: boolean;
  /** The task is closed in the notes (DONE/KILL), not just completed this session. */
  closed: boolean;
  repeating: boolean;
  disabled: boolean;
  title: string;
  /** The id of the element holding the disabled reason, when there is one. */
  reasonId?: string | undefined;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      data-checkbox-button
      aria-label={
        closed && !disabled
          ? `Done: ${title}`
          : disabled
            ? `Not available: ${title}`
            : `Mark done: ${title}`
      }
      aria-describedby={disabled ? reasonId : undefined}
      aria-pressed={done}
      aria-disabled={disabled || undefined}
      onClick={onPress}
      className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center border-0 bg-transparent p-0"
    >
      <span
        data-checkbox={done ? 'done' : 'open'}
        className={`inline-flex size-5 items-center justify-center rounded-sm border border-solid font-code text-[0.75em] leading-none ${
          done
            ? 'border-org-done bg-sunken text-org-done'
            : `border-muted text-muted ${repeating ? 'border-2 border-dashed' : ''}`
        } ${disabled && !done ? 'opacity-50' : ''} ${
          disabled && !done && !repeating
            ? 'forced-colors:opacity-100 forced-colors:outline forced-colors:outline-1 forced-colors:outline-dotted forced-colors:outline-offset-1'
            : ''
        }`}
      >
        {done ? '✓' : ''}
      </span>
    </button>
  );
}

interface RowProps {
  task: Task;
  today: Date;
  lingering: boolean;
  /** Under its note in the Backlog: line 2 is the heading path, not the note. */
  inNote: boolean;
  disabledReason: string | null;
  conflict: boolean;
  /** The heading moved under the task (spec "The heading moved"); shown until the next refetch. */
  movedReason: string | null;
  explain: boolean;
  onOpen: () => void;
  onComplete: () => void;
  onExplain: () => void;
  onReview: () => void;
  onRetry: () => void;
  /**
   * Called when this row unmounts while focus was inside it (B6): the next
   * row's checkbox, else the previous one, else the view switch or the
   * screen heading. Never called when focus was elsewhere (the user moved on).
   */
  onFocusFallback: () => void;
}

/**
 * A task row, two lines (AC6). Line 1: checkbox, keyword, title. Line 2:
 * priority cookie, where it lives (the note, or the heading path inside an
 * expanded Backlog note), then the date phrase. Tags never show on a row
 * (decisions-v3, Open Question 1). Only the checkbox opens `onComplete`;
 * everything else in the row opens the note (AC6, V1.1).
 */
function TaskRow({
  task,
  today,
  lingering,
  inNote,
  disabledReason,
  conflict,
  movedReason,
  explain,
  onOpen,
  onComplete,
  onExplain,
  onReview,
  onRetry,
  onFocusFallback,
}: RowProps) {
  const liRef = useRef<HTMLLIElement>(null);
  const onFocusFallbackRef = useRef(onFocusFallback);
  useLayoutEffect(() => {
    onFocusFallbackRef.current = onFocusFallback;
  });
  // B6: when this row leaves (completed and lingered out, or filtered away)
  // while focus was inside it, move focus to a neighbouring row's checkbox,
  // else the fallback (the view switch or the screen heading). Never steal
  // focus when it was not in this row at the time (the user moved on).
  useLayoutEffect(
    () => () => {
      const li = liRef.current;
      if (!li || typeof document === 'undefined' || !li.contains(document.activeElement)) return;
      const list = li.parentElement;
      const siblings = list
        ? [...list.children].filter(
            (el): el is HTMLElement => el instanceof HTMLElement && el.hasAttribute('data-task'),
          )
        : [];
      const idx = siblings.indexOf(li);
      const next = siblings[idx + 1];
      const prev = idx > 0 ? siblings[idx - 1] : undefined;
      const target = (next ?? prev)?.querySelector<HTMLElement>('[data-checkbox-button]');
      if (target) {
        target.focus();
        return;
      }
      onFocusFallbackRef.current();
    },
    [],
  );
  const repeating = isRepeating(task);
  // A closed task (DONE/KILL, listed under the Done chip) is already complete:
  // its box renders checked and pressing it does nothing (no reopen in this version).
  const closedTask = !isOpen(task);
  const checked = lingering || closedTask;
  const disabled = repeating || disabledReason !== null;
  const when = plan(task, today, lingering);
  const offset = dueOffset(task, today);
  const parts: ReactNode[] = [];
  if (inNote) {
    if (task.path.length > 0) parts.push(<span key="p">{task.path.join(' › ')}</span>);
  } else {
    parts.push(
      <span key="n">
        {task.journal && <TypeLabel type="journal" className="mr-2 align-baseline" />}
        {task.noteTitle}
      </span>,
    );
  }
  if (when) {
    parts.push(
      <span
        key="w"
        data-when
        className={`inline-block max-w-full overflow-x-auto align-bottom whitespace-nowrap [scrollbar-width:none] ${
          when.overdue ? 'text-status-conflict' : ''
        } ${!lingering && offset === 0 ? 'font-semibold' : ''}`}
      >
        {when.label}
      </span>,
    );
  }
  if (repeating) {
    parts.push(
      <span key="r" data-repeat className="font-code text-[0.9em] whitespace-nowrap text-org-meta">
        repeats {task.scheduled?.repeater ?? task.deadline?.repeater ?? 'LOOP'}
      </span>,
    );
  }
  const reasonText = repeating ? REPEAT_TEXT : disabledReason;
  const reasonId = disabled ? `${taskKey(task)}-reason` : undefined;
  return (
    <li ref={liRef} className="list-none" data-task={taskKey(task)}>
      <div className="flex min-h-11 w-full items-start gap-1 border-0 border-b border-solid border-border bg-transparent pr-1">
        <TaskCheckbox
          done={checked}
          closed={closedTask}
          repeating={repeating}
          disabled={disabled}
          title={task.title}
          reasonId={reasonId}
          onPress={closedTask ? noop : disabled ? onExplain : onComplete}
        />
        {disabled && reasonText && !explain && (
          <span id={reasonId} className="sr-only">
            {reasonText}
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-2.5 pb-2">
          <button
            type="button"
            onClick={onOpen}
            data-row-open
            className="grid min-w-0 grid-cols-[calc(40*var(--type-unit))_minmax(0,1fr)] items-baseline gap-x-1 gap-y-0.5 border-0 bg-transparent p-0 text-left no-underline hover:bg-sunken"
          >
            {/* Line 1: the keyword has a column of its own (as a note row's type
                label does), so a title that wraps keeps one left edge. */}
            <span data-row-keyword className="leading-none">
              <TodoKeyword keyword={lingering ? 'DONE' : task.keyword} />
            </span>
            <span
              data-row-title
              className={`type-ui fs-17 leading-snug wrap-anywhere ${
                checked ? 'text-org-done line-through' : 'text-ink'
              }`}
            >
              {task.title}
            </span>
            {/* Line 2, from the keyword's edge: the priority cookie, where the
                task lives, its date with the relative wording merged in. */}
            {(parts.length > 0 || task.priority) && (
              <span data-row-meta className="col-span-2 type-ui fs-14 text-muted wrap-anywhere">
                {task.priority && (
                  <>
                    <span data-priority className="font-code text-[0.9em] text-org-meta">
                      [#{task.priority}]
                    </span>{' '}
                  </>
                )}
                {/* The separator travels with the item after it, so a line never ends
                    with "·"; the only break opportunity is the space before it. */}
                {parts.map((p, i) =>
                  i === 0 ? (
                    <span key={i}>{p}</span>
                  ) : (
                    <Fragment key={i}>
                      {' '}
                      <span data-meta-item className="whitespace-nowrap">
                        <span aria-hidden="true">·&nbsp;</span>
                        {p}
                      </span>
                    </Fragment>
                  ),
                )}
              </span>
            )}
          </button>
          {explain && repeating && (
            <p role="note" id={reasonId} className="m-0 type-ui text-muted">
              {REPEAT_TEXT}
            </p>
          )}
          {explain && !repeating && disabledReason && (
            <p role="note" id={reasonId} className="m-0 type-ui text-muted">
              {disabledReason}
            </p>
          )}
          {conflict && (
            <div className="flex flex-col gap-2">
              <p role="alert" className="m-0 type-ui text-status-conflict">
                Not completed: this note changed on another device.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={onReview}>Review</Button>
                <Button variant="quiet" onClick={onRetry}>
                  Try again
                </Button>
              </div>
            </div>
          )}
          {!conflict && movedReason && (
            <p role="alert" className="m-0 type-ui text-status-conflict">
              {movedReason}
            </p>
          )}
        </div>
      </div>
    </li>
  );
}

/** A group heading that stays pinned at the top of the screen while its rows scroll (AC8, D8). */
const PINNED =
  'type-label sticky top-[env(safe-area-inset-top,0px)] z-[5] m-0 bg-surface py-2 text-muted uppercase lg:top-[65px]';

function groupHead(label: string, n: number) {
  return (
    <h2 className={PINNED}>
      {label}
      <span aria-hidden="true"> · </span>
      <span data-count>{n}</span>
    </h2>
  );
}

function flip(set: Set<string>, key: string): Set<string> {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

export default function TasksScreen({
  api,
  clock,
  onOpenTask,
  rowState,
  onComplete,
  query: ownedQuery,
  hideHeader = false,
  onReady,
  fallbackFocusRef,
}: TasksScreenProps) {
  // Tells `TasksFrame` this screen's code is ready (tasks.md 2.1), once.
  useEffect(() => {
    onReady?.();
  }, [onReady]);
  const containerRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** B6: next-row / previous-row focus already tried; this is the last resort. */
  const focusFallback = useCallback(() => {
    const radio = containerRef.current?.querySelector<HTMLElement>('input[type="radio"]:checked');
    (radio ?? headingRef.current ?? fallbackFocusRef?.current)?.focus();
  }, [fallbackFocusRef]);
  const today = useMemo(() => {
    const n = clock();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  }, [clock]);

  // `TasksFrame` owns the real query so code and data load in parallel
  // (design 8); this observer stays disabled then, so it never fetches a
  // second time (tasksQuery's `refetchOnMount: 'always'` would otherwise).
  // Tests that render this screen alone get the previous behaviour.
  const localQuery = useQuery({ ...tasksQuery(api), enabled: ownedQuery === undefined });
  const query = ownedQuery ?? localQuery;
  const snapshot = query.data;
  const allTasks = snapshot?.tasks ?? [];

  // Component state (design D7, Q9/Q18): view, filters, expanded notes and
  // "Show N more" reset whenever the screen leaves and remounts (no persistence).
  const [view, setView] = useState<View>('agenda');
  const [keyword, setKeyword] = useState<string>('All');
  const [tags, setTags] = useState<string[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState<Set<string>>(() => new Set());
  const [showAll, setShowAll] = useState<Set<string>>(() => new Set());
  const [explain, setExplain] = useState<string | null>(null);

  const open = allTasks.filter(isOpen);
  const closed = allTasks.filter((t) => !isOpen(t));

  const inView = open.filter((t) => viewOf(t, today) === view);
  const lingeringOf = (t: Task) => rowState?.[taskKey(t)]?.lingering ?? false;
  const liveInView = inView.filter((t) => !lingeringOf(t));
  const counts = new Map<string, number>();
  for (const t of liveInView) counts.set(t.keyword, (counts.get(t.keyword) ?? 0) + 1);
  const allTagsCounts = new Map<string, number>();
  for (const t of liveInView)
    for (const tg of t.tags) allTagsCounts.set(tg, (allTagsCounts.get(tg) ?? 0) + 1);
  const allTags = [...allTagsCounts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );

  const matches = (t: Task) =>
    (keyword === 'All' || keyword === 'Done' || keyword === t.keyword) &&
    tags.every((tg) => t.tags.includes(tg));
  const shown = keyword === 'Done' ? [] : inView.filter(matches);
  const filtering = keyword !== 'All' || tags.length > 0;
  const byGroup = groupTasks(shown, today);

  // The other view and Done, for the Agenda foot link and the keyword chips.
  const backlogAll = open.filter((t) => viewOf(t, today) === 'backlog');
  const laterN = open.filter((t) => groupOf(t, today) === 'later' && matches(t)).length;
  const undatedN = open.filter((t) => groupOf(t, today) === 'unscheduled' && matches(t)).length;

  const live = (g: GroupId) => (byGroup.get(g) ?? []).filter((t) => !lingeringOf(t)).length;

  const complete = (t: Task) => {
    onComplete?.(t);
  };

  const kwChips: string[] = [
    'All',
    ...OPEN_KEYWORD_ORDER.filter((k) => (counts.get(k) ?? 0) > 0),
    'Done',
  ];
  const total = [...counts.values()].reduce((a, b) => a + b, 0);

  const rowFor = (t: Task, inNote = false) => {
    const key = taskKey(t);
    const state = rowState?.[key];
    return (
      <TaskRow
        key={key}
        task={t}
        today={today}
        lingering={lingeringOf(t)}
        inNote={inNote}
        disabledReason={state?.disabledReason ?? null}
        conflict={state?.conflict ?? false}
        movedReason={state?.movedReason ?? null}
        explain={explain === key}
        onOpen={() => onOpenTask(t.noteId, t.ordinal)}
        onComplete={() => complete(t)}
        onExplain={() => {
          if (isRepeating(t) || (state?.disabledReason ?? null) !== null) setExplain(key);
        }}
        onReview={() => state?.onReview?.()}
        onRetry={() => state?.onRetry?.()}
        onFocusFallback={focusFallback}
      />
    );
  };

  /** At most CAP rows, then "Show N more" (a group one over the cap shows all, AC8). */
  const capped = (key: string, list: Task[], inNote = false) => {
    const showingAll = showAll.has(key) || list.length <= CAP + 1;
    const rows = showingAll ? list : list.slice(0, CAP);
    const hidden = list.length - rows.length;
    return (
      <>
        <ul className="m-0 list-none border-0 border-t border-solid border-border p-0">
          {rows.map((t) => rowFor(t, inNote))}
        </ul>
        {hidden > 0 && (
          <button
            type="button"
            onClick={() => setShowAll((cur) => flip(cur, key))}
            className="-ml-1 flex min-h-11 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1 pr-3 type-ui text-accent hover:bg-sunken"
          >
            Show {hidden} more
          </button>
        )}
        {showingAll && list.length > CAP + 1 && (
          <button
            type="button"
            onClick={() => setShowAll((cur) => flip(cur, key))}
            className="-ml-1 flex min-h-11 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1 pr-3 type-ui text-accent hover:bg-sunken"
          >
            Show fewer
          </button>
        )}
      </>
    );
  };

  // Undated tasks (Backlog "Unscheduled"), grouped by source note.
  const undated = byGroup.get('unscheduled') ?? [];
  const notes = notesByOpenCountThenTitle(undated);
  const notesShown = showAll.has('notes') || notes.length <= CAP + 1 ? notes : notes.slice(0, CAP);

  // The Done list: flat, newest first by CLOSED, 50 at most (AC10).
  const doneList = [...closed]
    .sort((a, b) => {
      const ac = a.closed ? `${a.closed.date}T${a.closed.time ?? '00:00'}` : '';
      const bc = b.closed ? `${b.closed.date}T${b.closed.time ?? '00:00'}` : '';
      return bc.localeCompare(ac);
    })
    .slice(0, DONE_LIST_CAP);

  const empty = allTasks.length === 0;
  const viewEmpty = !empty && inView.length === 0;
  const fromCache = snapshot?.fromCache;
  // One wait for the first load only (design 9, tasks.md 2.2): once a list
  // has ever been shown, a failed refresh gets its own inline message
  // instead, and the list it already has stays on screen.
  const firstLoadWaiting = query.status === 'pending';
  const wait = useWait(firstLoadWaiting, 'tasks');
  const refreshFailed = query.status === 'error' && snapshot !== undefined;

  return (
    <div data-tasks ref={containerRef}>
      {!hideHeader && (
        <ScreenRow>
          <h1 ref={headingRef} tabIndex={-1} className="type-label m-0 text-muted uppercase">
            Tasks
          </h1>
          <ShellStatus />
        </ScreenRow>
      )}
      {fromCache && (
        <p data-from-cache className="type-ui m-0 mt-2 text-muted">
          Offline. From cache, updated {relativeTime(new Date(fromCache), new Date())}. Completing
          needs a connection.
        </p>
      )}

      {refreshFailed && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p role="alert" className="type-ui m-0 text-status-error">
            Could not refresh tasks.
          </p>
          <Button
            variant="quiet"
            onClick={() => {
              void query.refetch();
              // Same reason as the first-load Retry above.
              focusFallback();
            }}
          >
            Retry
          </Button>
        </div>
      )}

      {firstLoadWaiting && !hideHeader && wait !== 'quiet' && (
        <div className="mt-4">
          <Placeholder variant="tasks" />
        </div>
      )}
      {firstLoadWaiting && !hideHeader && (
        <WaitStatus show={wait === 'status'} text="Loading tasks…" />
      )}

      {query.status === 'error' && !snapshot && (
        <div className="mt-4">
          <EmptyState
            message="Could not load tasks."
            action={
              <Button
                onClick={() => {
                  void query.refetch();
                  // The button it was on unmounts once tasks load; same
                  // last resort as B6's row focus, never <body>.
                  focusFallback();
                }}
              >
                Retry
              </Button>
            }
          />
        </div>
      )}

      {snapshot && (
        <>
          {!empty && (
            <div className="mt-2">
              <SegmentedControl
                label="Tasks view"
                options={[
                  { value: 'agenda', label: 'Agenda' },
                  { value: 'backlog', label: 'Backlog' },
                ]}
                value={view}
                onChange={(v) => setView(v)}
              />
            </div>
          )}
          {!empty && !viewEmpty && keyword !== 'Done' && (
            <div
              role="group"
              aria-label="Task filters"
              data-chips
              className="-mx-4 mt-2 flex flex-nowrap gap-x-2 overflow-x-auto px-4 whitespace-nowrap [scrollbar-width:none] *:shrink-0 lg:mx-0 lg:px-0"
            >
              <Chip selected={tags.length > 0} onToggle={() => setSheetOpen(true)}>
                Tags
              </Chip>
              {tags.map((tg) => (
                <Chip
                  key={tg}
                  selected
                  onToggle={() => setTags((cur) => cur.filter((c) => c !== tg))}
                >
                  {tg} ×
                </Chip>
              ))}
              {kwChips.map((k) => (
                <Chip
                  key={k}
                  selected={keyword === k}
                  onToggle={() => setKeyword(k)}
                  count={k === 'All' ? total : k === 'Done' ? closed.length : (counts.get(k) ?? 0)}
                >
                  {k}
                </Chip>
              ))}
            </div>
          )}
          {/*
           * No open task anywhere (not just in this view): there is no
           * other view to switch to for Done, so a lone Done chip stays the
           * way in (distinct from "Agenda empty but Backlog not", where the
           * spec calls for no chips at all: switching view is the way in).
           */}
          {!empty && open.length === 0 && keyword !== 'Done' && (
            <div
              role="group"
              aria-label="Task filters"
              data-chips
              className="-mx-4 mt-2 flex flex-nowrap gap-x-2 overflow-x-auto px-4 whitespace-nowrap [scrollbar-width:none] *:shrink-0 lg:mx-0 lg:px-0"
            >
              <Chip
                selected={keyword === 'Done'}
                onToggle={() => setKeyword('Done')}
                count={closed.length}
              >
                Done
              </Chip>
            </div>
          )}
          {empty && (
            <div className="mt-6">
              <EmptyState
                message="No tasks yet"
                detail={
                  <>
                    Start a heading with TODO in any note and it shows up here after the next sync,
                    like{' '}
                    <code className="font-code text-[0.9em] whitespace-nowrap text-ink">
                      * TODO Order seed potatoes
                    </code>
                    .
                  </>
                }
              />
            </div>
          )}

          {keyword === 'Done' && (
            <section className="mt-4" data-group="done">
              {groupHead('Done', closed.length)}
              {doneList.length === 0 ? (
                <p className="type-ui m-0 border-0 border-t border-solid border-border py-3 text-muted">
                  No completed tasks yet.
                </p>
              ) : (
                <ul className="m-0 list-none border-0 border-t border-solid border-border p-0">
                  {doneList.map((t) => rowFor(t))}
                </ul>
              )}
            </section>
          )}

          {!empty && viewEmpty && keyword !== 'Done' && view === 'agenda' && (
            <div className="mt-6">
              <EmptyState
                message="Nothing due"
                detail={`Nothing overdue, today or in the next 7 days. ${backlogAll.length} in Backlog.`}
                action={<Button onClick={() => setView('backlog')}>Open Backlog</Button>}
              />
            </div>
          )}
          {!empty && viewEmpty && keyword !== 'Done' && view === 'backlog' && (
            <div className="mt-6">
              <EmptyState
                message="Backlog is empty"
                detail="Tasks without a date, or dated more than 7 days ahead, show up here."
              />
            </div>
          )}

          {!empty && !viewEmpty && keyword !== 'Done' && shown.length === 0 && filtering && (
            <div className="mt-6">
              <EmptyState
                message="No tasks match these filters"
                detail="Try another keyword or tag."
                action={
                  <Button
                    block
                    onClick={() => {
                      setKeyword('All');
                      setTags([]);
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            </div>
          )}

          {keyword !== 'Done' &&
            shown.length > 0 &&
            view === 'agenda' &&
            GROUPS.filter((g) => g.view === 'agenda').map(({ id, label }) => {
              const list = byGroup.get(id) ?? [];
              if (
                list.length === 0 &&
                !(id === 'today' && live('overdue') + live('today') === 0 && !filtering)
              )
                return null;
              return (
                <section key={id} className="mt-4" data-group={id}>
                  {groupHead(label, live(id))}
                  {list.length === 0 ? (
                    <p className="type-ui m-0 border-0 border-t border-solid border-border py-3 text-muted">
                      Nothing due today.
                    </p>
                  ) : (
                    capped(id, list)
                  )}
                </section>
              );
            })}

          {keyword !== 'Done' && shown.length > 0 && view === 'agenda' && laterN + undatedN > 0 && (
            <button
              type="button"
              data-backlog-link
              onClick={() => setView('backlog')}
              className="mt-4 -ml-1 flex min-h-11 w-full cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1 text-left type-ui text-muted hover:bg-sunken hover:text-ink"
            >
              <span className="flex-1">{backlogLinkLabel(laterN, undatedN)}</span>
              <Icon name="chevron" size={16} />
            </button>
          )}

          {keyword !== 'Done' && shown.length > 0 && view === 'backlog' && (
            <>
              {(byGroup.get('later') ?? []).length > 0 && (
                <section className="mt-4" data-group="later">
                  {groupHead('Later', live('later'))}
                  {capped('later', byGroup.get('later') ?? [])}
                </section>
              )}
              {undated.length > 0 && (
                <section className="mt-4" data-group="unscheduled">
                  {groupHead('Unscheduled', live('unscheduled'))}
                  <ul className="m-0 list-none border-0 border-t border-solid border-border p-0">
                    {notesShown.map((g) => {
                      const noteOpen = notesOpen.has(g.noteId);
                      return (
                        <li key={g.noteId} className="list-none" data-note={g.noteId}>
                          <button
                            type="button"
                            aria-expanded={noteOpen}
                            onClick={() => setNotesOpen((cur) => flip(cur, g.noteId))}
                            className="flex min-h-11 w-full cursor-pointer items-center gap-1 border-0 border-b border-solid border-border bg-transparent py-1 pr-1 text-left type-ui text-ink hover:bg-sunken"
                          >
                            <span className="flex size-11 shrink-0 items-center justify-center text-muted">
                              <Icon
                                name="chevron"
                                size={16}
                                className={noteOpen ? 'rotate-90' : undefined}
                              />
                            </span>
                            <span className="min-w-0 flex-1 font-semibold wrap-anywhere">
                              {g.journal && (
                                <TypeLabel type="journal" className="mr-2 align-baseline" />
                              )}
                              {g.noteTitle}
                            </span>
                            <span className="pl-2 text-muted" data-count>
                              {g.tasks.length}
                            </span>
                          </button>
                          {noteOpen && (
                            <div className="ml-3">{capped(`note:${g.noteId}`, g.tasks, true)}</div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {notes.length > notesShown.length && (
                    <button
                      type="button"
                      onClick={() => setShowAll((cur) => flip(cur, 'notes'))}
                      className="-ml-1 flex min-h-11 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1 pr-3 type-ui text-accent hover:bg-sunken"
                    >
                      Show {notes.length - notesShown.length} more notes
                    </button>
                  )}
                </section>
              )}
            </>
          )}

          <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Tags" adaptive>
            <ul className="m-0 mb-4 list-none p-0 px-4">
              {allTags.map(([tg, n]) => {
                const on = tags.includes(tg);
                return (
                  <li key={tg}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setTags((cur) =>
                          cur.includes(tg) ? cur.filter((c) => c !== tg) : [...cur, tg],
                        )
                      }
                      className="flex min-h-11 w-full cursor-pointer items-center gap-3 border-0 border-b border-solid border-border bg-transparent px-1 text-left type-ui text-ink"
                    >
                      <span className="inline-flex size-5 shrink-0 items-center justify-center text-accent">
                        {on && <Icon name="check" size={18} />}
                      </span>
                      <span className="flex-1">{tg}</span>
                      <span className="text-muted">{n}</span>
                    </button>
                  </li>
                );
              })}
              {allTags.length === 0 && (
                <li className="type-ui py-3 text-muted">No tags on tasks in this view.</li>
              )}
            </ul>
          </Sheet>
        </>
      )}
    </div>
  );
}

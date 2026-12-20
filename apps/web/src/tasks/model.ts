/**
 * Tasks (OpenSpec `add-tasks-tab`, tasks.md 4.1, design D6): the Agenda and
 * Backlog model over build 1's real `Task`/`TaskDate` types
 * (`@org-roam-pocket/org`). Ported from the prototype's `model.ts`
 * (`decisions-v3.md`), not its fixtures. "today" is always the device's
 * local calendar date, read from the injected clock at the call site (never
 * from here): callers pass `today` as a `Date` at local midnight.
 *
 * Offsets are calendar-day differences (UTC day numbers of the Y-M-D triple,
 * so a DST change in the device's zone never moves a date, design D6): a
 * date is "N days from today" by the calendar, never by elapsed milliseconds.
 */
import { OPEN_TASK_KEYWORDS, type Task, type TaskDate } from '@org-roam-pocket/org';

export type GroupId = 'overdue' | 'today' | 'next7' | 'later' | 'unscheduled';
export type View = 'agenda' | 'backlog';

export const GROUPS: { id: GroupId; label: string; view: View }[] = [
  { id: 'overdue', label: 'Overdue', view: 'agenda' },
  { id: 'today', label: 'Today', view: 'agenda' },
  { id: 'next7', label: 'Next 7 days', view: 'agenda' },
  { id: 'later', label: 'Later', view: 'backlog' },
  { id: 'unscheduled', label: 'Unscheduled', view: 'backlog' },
];

/** A group shows this many rows, then "Show N more". A group one over the cap shows all. */
export const CAP = 5;

/** The calendar day number of a `YYYY-MM-DD` date (independent of time zone or DST). */
function dayNumber(dateIso: string): number {
  const [y, m, d] = dateIso.split('-').map(Number) as [number, number, number];
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** The calendar day number of `today` (a `Date` built from local Y/M/D, as every caller does). */
function todayDayNumber(today: Date): number {
  return Math.round(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 86_400_000);
}

/** Days from `today` to `date`, by the calendar (warning periods and time of day never move it). */
function offsetOf(date: TaskDate, today: Date): number {
  return dayNumber(date.date) - todayDayNumber(today);
}

/**
 * The date a task is grouped by: the earlier of its deadline and its
 * schedule, a deadline winning a tie (AC3, Q19). Undefined when it has
 * neither. A range counts by its start (`TaskDate.date` already is the
 * start; `end` is display-only).
 */
export function dueOffset(task: Task, today: Date): number | undefined {
  const scheduled = task.scheduled ? offsetOf(task.scheduled, today) : undefined;
  const deadline = task.deadline ? offsetOf(task.deadline, today) : undefined;
  if (deadline === undefined) return scheduled;
  if (scheduled === undefined) return deadline;
  return deadline <= scheduled ? deadline : scheduled;
}

/** Whether `dueOffset` was decided by the deadline (for the date phrase's "Due" vs "Sched"). */
function dueIsDeadline(task: Task, today: Date, offset: number): boolean {
  return (
    task.deadline !== undefined &&
    task.deadline !== null &&
    offsetOf(task.deadline, today) === offset
  );
}

export function groupOf(task: Task, today: Date): GroupId {
  const d = dueOffset(task, today);
  if (d === undefined) return 'unscheduled';
  if (d < 0) return 'overdue';
  if (d === 0) return 'today';
  if (d <= 7) return 'next7';
  return 'later';
}

export function viewOf(task: Task, today: Date): View {
  const g = groupOf(task, today);
  return g === 'later' || g === 'unscheduled' ? 'backlog' : 'agenda';
}

/** A repeater on either date, or the LOOP keyword (AC3, decisions-v1 #7). */
export function isRepeating(task: Task): boolean {
  return (
    task.scheduled?.repeater !== undefined ||
    task.deadline?.repeater !== undefined ||
    task.keyword === 'LOOP'
  );
}

/** `Dec 15`: the date `offset` days from `today`. */
export function shortDate(today: Date, offset: number): string {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** Relative wording: `2 days overdue`, `today`, `tomorrow`, `in 3 days`, `in 3 weeks`, `in 3 months`. */
export function relative(offset: number): string {
  if (offset === 0) return 'today';
  if (offset === 1) return 'tomorrow';
  if (offset === -1) return '1 day overdue';
  if (offset < 0) return `${-offset} days overdue`;
  if (offset < 14) return `in ${offset} days`;
  if (offset < 60) return `in ${Math.round(offset / 7)} weeks`;
  return `in ${Math.round(offset / 30)} months`;
}

export interface PlanPhrase {
  label: string;
  overdue: boolean;
}

/**
 * Line 2's date: the date the task is grouped by, its kind ("Due" for a
 * deadline, "Sched" for a schedule) and the relative wording merged in:
 * `Due Dec 15 · 5 days overdue`, `Sched today`, `Due Dec 24 · in 4 days`. A
 * completed (or lingering) task keeps the date and drops the relative
 * wording (AC7, "a lingering row drops the relative wording").
 */
export function plan(task: Task, today: Date, done: boolean): PlanPhrase | null {
  const d = dueOffset(task, today);
  if (d === undefined) return null;
  const kind = dueIsDeadline(task, today, d) ? 'Due ' : 'Sched ';
  const date = shortDate(today, d);
  if (done) return { label: `${kind}${date}`, overdue: false };
  if (d === 0) return { label: `${kind}today`, overdue: false };
  if (d === 1) return { label: `${kind}tomorrow`, overdue: false };
  return { label: `${kind}${date} · ${relative(d)}`, overdue: d < 0 };
}

/** The open task keywords present in `tasks`, Doom's own order (for the keyword chips). */
export const OPEN_KEYWORD_ORDER = [...OPEN_TASK_KEYWORDS];

/** "Backlog · N later · M undated": a zero part is dropped entirely (AC4, Q15). */
export function backlogLinkLabel(laterN: number, undatedN: number): string {
  const parts: string[] = [];
  if (laterN > 0) parts.push(`${laterN} later`);
  if (undatedN > 0) parts.push(`${undatedN} undated`);
  return parts.length > 0 ? `Backlog · ${parts.join(' · ')}` : 'Backlog';
}

export interface NoteGroup {
  noteId: string;
  noteTitle: string;
  journal: boolean;
  tasks: Task[];
}

/** Undated (Backlog "Unscheduled") tasks grouped by source note, most open tasks first then title (AC5, Q17). */
export function notesByOpenCountThenTitle(tasks: Task[]): NoteGroup[] {
  const byNote = new Map<string, NoteGroup>();
  for (const t of tasks) {
    const g = byNote.get(t.noteId);
    if (g) g.tasks.push(t);
    else
      byNote.set(t.noteId, {
        noteId: t.noteId,
        noteTitle: t.noteTitle,
        journal: t.journal,
        tasks: [t],
      });
  }
  return [...byNote.values()].sort(
    (a, b) => b.tasks.length - a.tasks.length || a.noteTitle.localeCompare(b.noteTitle),
  );
}

/** Tasks of `group`, sorted by date ascending within the group (AC4: "ordered by date"). */
export function sortedByDate(tasks: Task[], today: Date): Task[] {
  return [...tasks].sort((a, b) => (dueOffset(a, today) ?? 0) - (dueOffset(b, today) ?? 0));
}

/** Every open-or-closed task grouped by `groupOf`, agenda groups sorted by date. */
export function groupTasks(tasks: Task[], today: Date): Map<GroupId, Task[]> {
  const byGroup = new Map<GroupId, Task[]>();
  for (const t of tasks) {
    const g = groupOf(t, today);
    byGroup.set(g, [...(byGroup.get(g) ?? []), t]);
  }
  for (const [g, list] of byGroup) {
    if (g !== 'unscheduled') byGroup.set(g, sortedByDate(list, today));
  }
  return byGroup;
}

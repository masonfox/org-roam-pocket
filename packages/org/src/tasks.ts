/**
 * Tasks (OpenSpec `add-tasks-tab`, design D1 to D3): every heading with a TODO
 * keyword, read from a note's text with the read view's parser (so a task's
 * ordinal is the one `?h=`, `findSection` and search's `headingIx` use), and
 * the two writes the Tasks tab makes: completing a task and undoing it. Pure
 * functions over text; nothing here touches a file.
 *
 * Completion writes what Org itself writes for `org-todo 'done` with
 * `org-log-done 'time` (design D3, proved against the pinned oracle by
 * `conformance/src/tasks.ts`): the keyword becomes DONE and a
 * `CLOSED: [YYYY-MM-DD Dow HH:MM]` item is the FIRST item of the planning
 * line. The one difference that stays: Emacs re-pads a heading's tags, this
 * code never touches bytes it was not asked to change.
 */
import { TAGS_EXCLUDE_FROM_INHERITANCE } from './indexer';
import { dayOutline, headingSections, type Section } from './journal';
import { outlineOf } from './render';

// ---------------------------------------------------------------------------
// Keywords

/** Open task keywords (Doom's first sequence before the bar). */
export const OPEN_TASK_KEYWORDS: ReadonlySet<string> = new Set([
  'TODO',
  'PROJ',
  'LOOP',
  'STRT',
  'WAIT',
  'HOLD',
  'IDEA',
]);

/** Closed task keywords (Doom's first sequence after the bar). OKAY, YES and NO are not tasks. */
export const CLOSED_TASK_KEYWORDS: ReadonlySet<string> = new Set(['DONE', 'KILL']);

// ---------------------------------------------------------------------------
// Timestamps

/** A parsed planning timestamp. Only the date is needed to group a task; the rest is kept for display. */
export interface TaskDate {
  /** `YYYY-MM-DD`. */
  date: string;
  /** `HH:MM` of the start, when the stamp has a time of day. */
  time?: string;
  /** The repeater as written, e.g. `+1w`, `.+1d`, `++1m`. */
  repeater?: string;
  /** The warning period as written, e.g. `-2d`, `--3w`. */
  warning?: string;
  /** For a range (`<a>--<b>`), the end's date. A range counts by its start. */
  end?: string;
}

const STAMP_RE = /^([<[])(\d{4})-(\d{2})-(\d{2})((?:[ \t][^\]>\n]*)?)([>\]])$/u;
const TIME_RE = /^(\d{1,2}):(\d{2})(?:-(\d{1,2}):(\d{2}))?$/u;
const REPEATER_RE = /^(?:\+\+|\.\+|\+)\d+[hdwmy](?:\/\d+[hdwmy])?$/u;
const WARNING_RE = /^--?\d+[hdwmy]$/u;
const DAY_NAME_RE = /^[\p{L}.]+$/u;

function validDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= last;
}

function parseOneStamp(raw: string): Omit<TaskDate, 'end'> | null {
  const m = STAMP_RE.exec(raw);
  if (!m) return null;
  if ((m[1] === '<') !== (m[6] === '>')) return null;
  const y = Number(m[2]);
  const mo = Number(m[3]);
  const d = Number(m[4]);
  if (!validDate(y, mo, d)) return null;
  const out: Omit<TaskDate, 'end'> = { date: `${m[2]}-${m[3]}-${m[4]}` };
  for (const tok of (m[5] as string).split(/[ \t]+/u).filter(Boolean)) {
    const t = TIME_RE.exec(tok);
    if (t) {
      const h = Number(t[1]);
      const mi = Number(t[2]);
      if (h > 23 || mi > 59) return null;
      out.time ??= `${String(h).padStart(2, '0')}:${t[2]}`;
    } else if (REPEATER_RE.test(tok)) out.repeater ??= tok;
    else if (WARNING_RE.test(tok)) out.warning ??= tok;
    else if (!DAY_NAME_RE.test(tok)) return null;
  }
  return out;
}

/**
 * Parse an Org timestamp: `<2026-12-20 Sun 09:00 +1w -2d>`, the inactive
 * `[...]` form, or a range `<a>--<b>` (read by its start; the end's date is
 * kept as `end`). Returns null for anything malformed; never throws.
 */
export function parseOrgTimestamp(raw: string): TaskDate | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  const sep = s.indexOf('--<') >= 0 ? s.indexOf('--<') : s.indexOf('--[');
  if (sep > 0) {
    const a = parseOneStamp(s.slice(0, sep));
    const b = parseOneStamp(s.slice(sep + 2));
    return a && b ? { ...a, end: b.date } : null;
  }
  return parseOneStamp(s);
}

// ---------------------------------------------------------------------------
// Extraction

/** The note a task belongs to (its file node). */
export interface TaskNote {
  id: string;
  title: string;
  journal: boolean;
}

export interface Task {
  noteId: string;
  noteTitle: string;
  journal: boolean;
  file: string;
  /** 0-based ordinal among the file's headings, as `?h=` and search's `headingIx` number them. */
  ordinal: number;
  /** The heading line exactly as written (no line break). */
  line: string;
  keyword: string;
  priority: string | null;
  /** The title as the read view shows it (no stars, keyword, priority or tags). */
  title: string;
  /** File tags, ancestors' tags (`crypt` excluded from both), then the heading's own, de-duplicated. */
  tags: string[];
  scheduled: TaskDate | null;
  deadline: TaskDate | null;
  closed: TaskDate | null;
  /** Ancestor headings' titles, outermost first. */
  path: string[];
}

/** A line that starts like a task heading (a superset of what the parser accepts). */
const MAYBE_TASK_RE = new RegExp(
  `^\\*+[ \\t]+(?:${[...OPEN_TASK_KEYWORDS, ...CLOSED_TASK_KEYWORDS].join('|')})(?![A-Za-z])`,
  'mu',
);
const PLANNING_LINE_RE = /^[ \t]*(?:SCHEDULED|DEADLINE|CLOSED):/u;
const ONE_STAMP_SRC = String.raw`(?:<[^>\n]*>|\[[^\]\n]*\])`;
const PLANNING_ITEM_G = new RegExp(
  String.raw`(SCHEDULED|DEADLINE|CLOSED):[ \t]*(${ONE_STAMP_SRC}(?:--${ONE_STAMP_SRC})?)`,
  'gu',
);

/** The SCHEDULED, DEADLINE and CLOSED items of a planning line (an unparsable one is null). */
function planningDates(line: string): Pick<Task, 'scheduled' | 'deadline' | 'closed'> {
  const out = { scheduled: null, deadline: null, closed: null } as Pick<
    Task,
    'scheduled' | 'deadline' | 'closed'
  >;
  for (const m of line.matchAll(PLANNING_ITEM_G)) {
    const ts = parseOrgTimestamp(m[2] as string);
    if (m[1] === 'SCHEDULED') out.scheduled ??= ts;
    else if (m[1] === 'DEADLINE') out.deadline ??= ts;
    else out.closed ??= ts;
  }
  return out;
}

/**
 * Every task of a note, open and closed, in file order. `file` is the note's
 * path; `note` is its file node. Headings are found as the read view finds
 * them, so a `* TODO` line inside a block is no task.
 */
export function extractTasks(text: string, file: string, note: TaskNote): Task[] {
  // Most notes hold no task: skip the parse when no line even starts like one.
  if (!MAYBE_TASK_RE.test(text)) return [];
  const outline = dayOutline(text);
  const headings = outlineOf(outline.doc);
  const lines = outline.doc.lines;
  const fileTags = outline.doc.fileTags.filter((t) => !TAGS_EXCLUDE_FROM_INHERITANCE.has(t));
  const out: Task[] = [];
  // Open ancestors, outermost first.
  const stack: { level: number; tags: string[]; text: string }[] = [];
  for (const [ordinal, h] of headings.entries()) {
    while (stack.length > 0 && (stack.at(-1) as { level: number }).level >= h.level) stack.pop();
    const head = outline.heads[ordinal];
    if (h.keyword && (OPEN_TASK_KEYWORDS.has(h.keyword) || CLOSED_TASK_KEYWORDS.has(h.keyword))) {
      const inherited = stack.flatMap((a) =>
        a.tags.filter((t) => !TAGS_EXCLUDE_FROM_INHERITANCE.has(t)),
      );
      const tags: string[] = [];
      for (const t of [...fileTags, ...inherited, ...h.tags]) if (!tags.includes(t)) tags.push(t);
      const next = lines[h.from + 1];
      const dates =
        next !== undefined && PLANNING_LINE_RE.test(next)
          ? planningDates(next)
          : { scheduled: null, deadline: null, closed: null };
      out.push({
        noteId: note.id,
        noteTitle: note.title,
        journal: note.journal,
        file,
        ordinal,
        line: head?.line ?? '',
        keyword: h.keyword,
        priority: h.priority,
        title: h.text,
        tags,
        ...dates,
        path: stack.map((a) => a.text),
      });
    }
    stack.push({ level: h.level, tags: h.tags, text: h.text });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Completion

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const pad2 = (n: number) => String(n).padStart(2, '0');

/** `[2026-12-20 Sun 13:42]`: the device's local time, 24-hour, English day name. */
export function closedStamp(now: Date): string {
  return (
    `[${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ` +
    `${DAY_NAMES[now.getDay()]} ${pad2(now.getHours())}:${pad2(now.getMinutes())}]`
  );
}

/** A completion: the whole new text and the section's text before and after, for Undo. */
export interface CompletionEdit {
  text: string;
  /** The section's text before (as `sectionText` gives it): what Undo writes back. */
  before: string;
  /** The section's text as the completion wrote it: what Undo checks is still there. */
  after: string;
}

const LINE_BREAK_G = /\r\n|\r|\n/gu;
const OPEN_HEADING_RE = /^(\*+[ \t]+)([A-Z]+)(?=[ \t]|$)/u;
const PLANNING_SPLIT_RE = /^([ \t]*)(.*)$/su;
/** A CLOSED item with the whitespace before it, so removing it leaves one gap, not two. */
const CLOSED_ITEM_G = new RegExp(
  String.raw`[ \t]*CLOSED:[ \t]*${ONE_STAMP_SRC}(?:--${ONE_STAMP_SRC})?`,
  'gu',
);

/**
 * Complete the task at `section` (a section of `text`, as `findSection` gives
 * it): the keyword becomes DONE and a CLOSED stamp goes first on the planning
 * line (design D3). Null when the heading's keyword is not an open task
 * keyword, or when SCHEDULED or DEADLINE carries a repeater (Emacs shifts the
 * date of such a task instead of completing it). Every byte outside the heading line and the planning line is kept.
 */
export function completionEdit(text: string, section: Section, now: Date): CompletionEdit | null {
  LINE_BREAK_G.lastIndex = section.from;
  const brk = LINE_BREAK_G.exec(text);
  const headEnd = brk ? brk.index : text.length;
  const headLine = text.slice(section.from, headEnd);
  const kw = OPEN_HEADING_RE.exec(headLine);
  if (!kw || !OPEN_TASK_KEYWORDS.has(kw[2] as string)) return null;
  const newHead = `${kw[1]}DONE${headLine.slice((kw[1] as string).length + (kw[2] as string).length)}`;
  const stamp = `CLOSED: ${closedStamp(now)}`;
  // The heading's own break; a last line without one takes the file's first (CRLF, CR or LF).
  const eol = brk ? brk[0] : (/\r\n|\r|\n/u.exec(text)?.[0] ?? '\n');
  const afterHead = headEnd + (brk ? brk[0].length : 0);

  let result: string;
  const planEnd = (() => {
    LINE_BREAK_G.lastIndex = afterHead;
    const b = brk ? LINE_BREAK_G.exec(text) : null;
    return b ? b.index : text.length;
  })();
  const planLine = brk ? text.slice(afterHead, planEnd) : '';
  if (brk && afterHead < section.to && PLANNING_LINE_RE.test(planLine)) {
    // Emacs does not complete a repeating task: it shifts the date and keeps the keyword (design
    // D3, last rows). Nothing here may pretend otherwise, so a repeater refuses the write.
    const dates = planningDates(planLine);
    if (dates.scheduled?.repeater || dates.deadline?.repeater) return null;
    const [, indent = '', rest = ''] = PLANNING_SPLIT_RE.exec(planLine) as RegExpExecArray;
    const kept = rest.replace(CLOSED_ITEM_G, '').replace(/^[ \t]+/u, '');
    // Items keep their own spacing; the stamp is followed by one space.
    const body = kept.length > 0 && !/^[ \t]*$/u.test(kept) ? `${stamp} ${kept}` : stamp;
    result = text.slice(0, section.from) + newHead + eol + indent + body + text.slice(planEnd);
  } else if (brk) {
    result = text.slice(0, section.from) + newHead + eol + stamp + eol + text.slice(afterHead);
  } else {
    result = text.slice(0, section.from) + newHead + eol + stamp;
  }
  const done = headingSections(result)[section.ordinal];
  if (!done) return null;
  return {
    text: result,
    before: text.slice(section.from, section.end),
    after: result.slice(done.from, done.end),
  };
}

/** {@link completionEdit}'s new text, or null. */
export function completeTask(text: string, section: Section, now: Date): string | null {
  return completionEdit(text, section, now)?.text ?? null;
}

/**
 * Undo a completion: write `edit.before` back over the section, but only
 * while the section still holds exactly what the completion wrote
 * (`edit.after`), so an edit made in between (here or in Emacs) is never
 * overwritten. Null when it does not.
 */
export function undoCompletion(
  text: string,
  section: Section,
  edit: Pick<CompletionEdit, 'before' | 'after'>,
): string | null {
  if (text.slice(section.from, section.end) !== edit.after) return null;
  return text.slice(0, section.from) + edit.before + text.slice(section.end);
}

/**
 * Journal days (task 9.1; `journal-today` spec; design D12). Pure: no I/O, no
 * clock. The caller passes the day (the device's local date, captured when
 * the user acted) and the text.
 *
 * A day is `journal/<YYYY-MM-DD>.org`: the ID drawer with the date as ID,
 * `#+title: <Month>, <DD> <YYYY> (<Ddd>)`, `#+filetags: :journal:daily:`, a
 * blank line, then one `* ` heading per topic. The journal is not a row of
 * the batch 8 template table (`templates.ts`): its file name is the date, not
 * the slug of its title; its ID is the date, not a UUID; its title is
 * computed, never typed; and it is no card on the New tab, which the table's
 * order drives. So it has these small functions of its own, sharing
 * `idDrawer` and `weekday` with the templates.
 *
 * Byte rules for appends (batch9-decision.md, open items 1 to 5):
 *
 * - Nothing already in the file changes. A topic is appended after the last
 *   byte; a file without a final line break gets one first. Trailing blank
 *   lines stay where they are (Emacs' org-capture would delete them; see the
 *   decision record).
 * - A new block (topic, subtopic, fallback topic, a new day's topic) has a
 *   blank line before its heading and one after its last line, also at the end
 *   of the file. A blank (or whitespace-only) line already there counts, so
 *   none is doubled and none is removed. This reverses batch9's "No blank line
 *   is added before an appended topic" (Mason, 2026-12-23: entries added one
 *   after another ran into each other; see
 *   openspec/changes/quick-add-blank-lines/decision.md).
 * - "Add under" a topic writes a subtopic (Mason's decision, 2026-12-16): a
 *   child heading one level below the topic (`** ` under a `* ` topic) whose
 *   text is the first typed line, with the further lines as its body. It goes
 *   at the end of the topic's subtree, after the last non-blank line of the
 *   topic's body and its subheadings, before any existing blank lines and the next
 *   heading of the same or a higher level; existing children keep their order.
 * - New lines use the file's line ending: CRLF when the file's first line
 *   break is CRLF, else LF.
 * - A line of the new text that would change what is already in the file is
 *   refused, not escaped: a heading shallower than the entry's own heading,
 *   and a keyword or block line (`#+` after optional indentation) that is not
 *   part of a complete quote block with no heading inside; so is an `:ID:`
 *   line anywhere in the entry.
 */
import { parseOrgDocument, type OrgDoc } from './render';
import { idDrawer, weekday } from './templates';

/** The journal folder under the notes root, with a trailing slash. */
export const JOURNAL_FOLDER = 'journal/';
/** `#+filetags` of a new day. */
export const JOURNAL_FILETAGS = ':journal:daily:';

/** A calendar day. */
export interface Day {
  year: number;
  /** 1 to 12. */
  month: number;
  /** 1 to 31. */
  day: number;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Reads `YYYY-MM-DD`; null when malformed or not a real date. */
export function parseDayId(s: string): Day | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(s);
  if (!m) return null;
  const [year, month, day] = m.slice(1).map(Number) as [number, number, number];
  if (year < 1000 || month < 1 || month > 12) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return { year, month, day };
}

export function isDayId(s: unknown): s is string {
  return typeof s === 'string' && parseDayId(s) !== null;
}

/** `2026-12-05`. */
export function formatDayId(d: Day): string {
  return `${d.year}-${pad2(d.month)}-${pad2(d.day)}`;
}

/**
 * The device-local day of `now`, `YYYY-MM-DD` (the zone of the device
 * running this). The server never calls this: the client sends the day.
 */
export function dayIdOf(now: Date): string {
  return formatDayId({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
}

/** The day `n` days after `dayId` (negative: before). Calendar arithmetic, no zone. */
export function addDays(dayId: string, n: number): string {
  const d = parseDayId(dayId);
  if (!d) throw new Error('invalid day');
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day + n));
  return formatDayId({ year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() });
}

/**
 * The journal title, as the Emacs template's `%B, %d %Y (%a)` in an English
 * locale: `December, 05 2026 (Sat)`. The comma after the month is correct.
 */
export function journalTitle(day: Day | string): string {
  const d = typeof day === 'string' ? parseDayId(day) : day;
  if (!d) throw new Error('invalid day');
  return `${MONTHS[d.month - 1] as string}, ${pad2(d.day)} ${d.year} (${weekday(d)})`;
}

/** `journal/2026-12-05.org`. */
export function journalPath(dayId: string): string {
  if (!isDayId(dayId)) throw new Error('invalid day');
  return `${JOURNAL_FOLDER}${dayId}.org`;
}

/**
 * The day `file` is (the inverse of `journalPath`), or null when `file` is
 * not a journal day's file (offline-queue "Task checkboxes wait for
 * pending adds", task 4.6): a tasks row carries only its note's `file`, not
 * the date id, so this is how a task is matched against the queue's
 * `dayHasPendingAdd` by date.
 */
export function journalFileDay(file: string): string | null {
  if (!file.startsWith(JOURNAL_FOLDER) || !file.endsWith('.org')) return null;
  const dayId = file.slice(JOURNAL_FOLDER.length, -'.org'.length);
  return isDayId(dayId) ? dayId : null;
}

/**
 * The ID a link to `node` uses (Mason's decision on Q108): a journal day,
 * the file at `journal/<date>.org`, is always linked by its date, also while
 * its file still has a UUID ID (the link shows as missing until Emacs's hook
 * repairs that ID); any other node by its own ID. Reading, opening and
 * resolving a day are unchanged (by path, and by the date ID when present).
 */
export function linkIdOf(node: { id: string; file: string; level: number }): string {
  if (node.level !== 0 || !node.file.startsWith(JOURNAL_FOLDER)) return node.id;
  const day = node.file.slice(JOURNAL_FOLDER.length, -'.org'.length);
  return node.file.endsWith('.org') && isDayId(day) ? day : node.id;
}

// ---------------------------------------------------------------------------
// What the user typed

/** A new topic: its heading text and optional body lines. */
export interface TopicEntry {
  heading: string;
  body?: string;
}

export type JournalProblem =
  'empty-heading' | 'heading-line-break' | 'control' | 'empty-text' | 'structure';

export const JOURNAL_PROBLEMS: Readonly<Record<JournalProblem, string>> = {
  'empty-heading': 'Type a topic.',
  'heading-line-break': 'The topic must be on one line. Put more lines in the text below it.',
  control: 'The text cannot hold control characters.',
  'empty-text': 'Type a subtopic.',
  structure:
    'A heading above this entry’s level, or a “#+” line outside a whole quote block, would change the outline of the day. Nothing was added.',
};

/**
 * The journal route's length limits (`POST /api/journal`'s schema uses
 * these), in characters (code points, as the schema counts). The app checks
 * a request against them before sending or queuing it (review round 1, PI):
 * an entry the server would always refuse never blocks the queue.
 */
export const JOURNAL_LIMITS = {
  /** A new topic's heading (its first line). */
  heading: 1000,
  /** A new topic's text below its heading. */
  body: 200_000,
  /** The line of the heading a subtopic goes under. */
  line: 4000,
  /** A subtopic's text, heading line included. */
  under: 200_000,
  /** A queued subtopic's fallback topic name. */
  fallback: 1000,
} as const;

const chars = (s: string) => [...s].length;
const count = (n: number) => n.toLocaleString('en-US');

/** Why the journal route would refuse these parts for their length, or null. */
export function journalLengthProblem(parts: {
  heading?: string;
  body?: string;
  line?: string;
  under?: string;
  fallback?: string;
}): string | null {
  const L = JOURNAL_LIMITS;
  if (parts.heading !== undefined && chars(parts.heading) > L.heading)
    return `The first line is too long: at most ${count(L.heading)} characters. Nothing was added.`;
  if (parts.body !== undefined && chars(parts.body) > L.body)
    return `The text is too long: at most ${count(L.body)} characters. Nothing was added.`;
  if (parts.under !== undefined && chars(parts.under) > L.under)
    return `The text is too long: at most ${count(L.under)} characters. Nothing was added.`;
  if (
    (parts.line !== undefined && chars(parts.line) > L.line) ||
    (parts.fallback !== undefined && chars(parts.fallback) > L.fallback)
  )
    return 'The heading it goes under is too long to add below. Nothing was added.';
  return null;
}

// eslint-disable-next-line no-control-regex -- control characters never belong in a heading
const HEADING_CONTROL = /[\u0000-\u001f\u007f]/u;
// eslint-disable-next-line no-control-regex -- tabs are fine in body text, other controls are not
const BODY_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/u;
/** A line the parser reads as a heading (stars, then a space). */
const HEADING_LINE = /^(\*+) /u;
/** A keyword, block or dynamic-block line. */
const KEYWORD_LINE = /^[ \t]*#\+/u;
const BEGIN_QUOTE = /^[ \t]*#\+begin_quote[ \t]*$/iu;
const END_QUOTE = /^[ \t]*#\+end_quote[ \t]*$/iu;
/** A property that gives the heading above it an ID. */
const ID_LINE = /^[ \t]*:ID\+?:/iu;

/**
 * The typed text as lines: line breaks normalised (any of CRLF, CR, LF),
 * blank lines at the start and the end dropped, everything else as typed.
 */
export function entryLines(text: string): string[] {
  const lines = text.split(/\r\n|\r|\n/u);
  while (lines.length > 0 && (lines[0] as string).trim() === '') lines.shift();
  while (lines.length > 0 && (lines[lines.length - 1] as string).trim() === '') lines.pop();
  return lines;
}

/** The heading as written: trimmed. */
export function cleanHeading(heading: string): string {
  return heading.trim();
}

/** `level` is the entry's own heading level: deeper or equal headings may follow it. */
function bodyProblem(lines: readonly string[], level: number): JournalProblem | null {
  let quoting = false;
  for (const l of lines) {
    if (BODY_CONTROL.test(l)) return 'control';
    const stars = HEADING_LINE.exec(l)?.[1]?.length;
    if (stars !== undefined && (quoting || stars < level)) return 'structure';
    // A new entry never brings an ID with it: it could repeat another note's.
    if (ID_LINE.test(l)) return 'structure';
    if (!KEYWORD_LINE.test(l)) continue;
    if (!(quoting ? END_QUOTE : BEGIN_QUOTE).test(l)) return 'structure';
    quoting = !quoting;
  }
  return quoting ? 'structure' : null;
}

/** Why a new heading of `level` stars cannot be added, or null when it can. */
export function topicProblem(entry: TopicEntry, level = 1): JournalProblem | null {
  if (/[\r\n\u2028\u2029]/u.test(entry.heading.trim())) return 'heading-line-break';
  const h = cleanHeading(entry.heading);
  // Stars alone, or a typed heading as the first line, name nothing.
  if (h === '' || /^\*+(?: |$)/u.test(h)) return 'empty-heading';
  if (HEADING_CONTROL.test(h)) return 'control';
  return bodyProblem(entryLines(entry.body ?? ''), level);
}

/**
 * The subtopic a text typed for "Add under" stands for: its first line is the
 * heading, the further lines its body.
 */
export function subtopicOf(text: string): TopicEntry {
  const [heading = '', ...body] = entryLines(text);
  return { heading, body: body.join('\n') };
}

/**
 * Why a subtopic of `level` stars cannot be added, or null when it can. The
 * default, 2, is the shallowest a subtopic can be.
 */
export function underProblem(text: string, level = 2): JournalProblem | null {
  if (entryLines(text).length === 0) return 'empty-text';
  return topicProblem(subtopicOf(text), level);
}

// ---------------------------------------------------------------------------
// File text

/** The line ending a file uses for new lines: its first line break's. */
export function lineEndingOf(text: string): '\r\n' | '\n' {
  const i = text.search(/\r\n|\r|\n/u);
  return i >= 0 && text.startsWith('\r\n', i) ? '\r\n' : '\n';
}

/** A heading of `level` stars for `entry`, then its body lines. */
function topicLines(entry: TopicEntry, level = 1): string[] {
  return [`${'*'.repeat(level)} ${cleanHeading(entry.heading)}`, ...entryLines(entry.body ?? '')];
}

/**
 * A new day's whole text: the drawer with the date as ID, title, filetags, a
 * blank line, then the topic. Throws when the day or the entry is invalid.
 */
export function newJournalText(dayId: string, entry: TopicEntry): string {
  if (!isDayId(dayId)) throw new Error('invalid day');
  const problem = topicProblem(entry);
  if (problem) throw new Error(`invalid entry: ${problem}`);
  return (
    `${idDrawer(dayId)}#+title: ${journalTitle(dayId)}\n#+filetags: ${JOURNAL_FILETAGS}\n\n` +
    // The header already ends in the blank line before the topic.
    [...topicLines(entry), ''].map((l) => `${l}\n`).join('')
  );
}

/**
 * `lines` written with `eol` between `before` and `after`, with a blank line
 * on each side. A line break is added to `before` when it lacks one. A blank
 * line that `before` ends with or `after` starts with counts; an empty
 * `before` gets none.
 */
function insertBlock(before: string, lines: readonly string[], eol: string, after = ''): string {
  let head = before === '' || /[\r\n]$/u.test(before) ? before : before + eol;
  // An LF right after a lone CR makes one CRLF break, not two: one more LF.
  if (head.endsWith('\r') && eol === '\n') head += eol;
  const last = sourceLines(head).at(-1);
  if (last && last.text.trim() !== '') head += eol;
  const next = sourceLines(after)[0];
  const tail = next && next.text.trim() === '' ? '' : eol;
  return head + lines.map((l) => l + eol).join('') + tail + after;
}

/** Appends a topic at the end of an existing day. Every earlier byte is kept. */
export function appendTopic(text: string, entry: TopicEntry): string {
  const problem = topicProblem(entry);
  if (problem) throw new Error(`invalid entry: ${problem}`);
  return insertBlock(text, topicLines(entry), lineEndingOf(text));
}

/**
 * Batch 11 (offline-queue "Under-topic target is gone"): a queued subtopic
 * whose topic can no longer take it is appended as a new topic named after
 * the original topic, with the queued text as its subtopic: `* <name>` at the
 * end of the day (or a new day, `dayId`, when `text` is null), then the
 * subtopic one level below it. Built from `appendTopic` / `newJournalText`
 * and `appendUnderTopic`, so every earlier byte is kept exactly as they keep
 * it. Null when the parser does not read the appended line as the day's last
 * heading (the day ends inside an open block): nothing is guessed. Throws
 * when the name or the text is invalid.
 */
export function appendFallbackTopic(
  text: string | null,
  dayId: string,
  name: string,
  add: string,
): string | null {
  const problem = underProblem(add);
  if (problem) throw new Error(`invalid entry: ${problem}`);
  const topic: TopicEntry = { heading: name };
  const withTopic = text === null ? newJournalText(dayId, topic) : appendTopic(text, topic);
  const heads = journalHeadings(withTopic);
  const last = heads[heads.length - 1];
  const lines = sourceLines(withTopic);
  if (
    !last ||
    last.level !== 1 ||
    last.line !== `* ${cleanHeading(name)}` ||
    lines.slice(last.lineNo + 1).some((l) => l.text.trim() !== '')
  ) {
    return null;
  }
  return appendUnderTopic(withTopic, { ordinal: last.ordinal, line: last.line }, add);
}

/** A line of the file with its byte range (the line break excluded from `text`). */
export interface SourceLine {
  text: string;
  /** Offset of the first character. */
  start: number;
  /** Offset after the line break (or the end of the file). */
  end: number;
}

/** The file's lines, split as the parser splits them (CRLF, CR or LF). */
export function sourceLines(text: string): SourceLine[] {
  const out: SourceLine[] = [];
  const re = /\r\n|\r|\n/gu;
  let start = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out.push({ text: text.slice(start, m.index), start, end: m.index + m[0].length });
    start = m.index + m[0].length;
  }
  if (start < text.length) out.push({ text: text.slice(start), start, end: text.length });
  return out;
}

/** A heading of the day, as the client names it for "add under". */
export interface TopicTarget {
  /** 0-based ordinal of the heading among all headings of the file (as search's `headingIx`). */
  ordinal: number;
  /** The heading line exactly as in the file, without its line break. */
  line: string;
}

/** A heading of the file, with the line range of its subtree. */
export interface TopicSite extends TopicTarget {
  level: number;
  /** Its line number (0-based). */
  lineNo: number;
  /** One past the last line of its subtree (the next heading of the same or a higher level). */
  endLine: number;
}

/**
 * Every heading of the file in order, as the read view's parser finds them
 * (a `* ` line inside a block is no heading), with its subtree's extent.
 */
export function journalHeadings(text: string): TopicSite[] {
  return dayOutline(text).heads;
}

/** A day's text read once: its parse, its headings (with names) and their sections. */
export interface DayOutline {
  doc: OrgDoc;
  heads: TopicSite[];
  sections: Section[];
  /** Each heading's text as the read view shows it (no stars, keyword or tags), by ordinal. */
  names: string[];
}

/**
 * One parse of `text` and one pass over its headings: each subtree ends at
 * the next heading of the same or a higher level (a stack of the open ones),
 * each section at the next heading of any level. Linear in the headings.
 */
export function dayOutline(text: string): DayOutline {
  const doc = parseOrgDocument(text);
  const lines = sourceLines(text);
  const blocks = doc.blocks.filter((b) => b.t === 'heading');
  const heads: TopicSite[] = blocks.map((h, i) => ({
    ordinal: i,
    line: lines[h.from]?.text ?? '',
    level: h.level,
    lineNo: h.from,
    endLine: doc.lines.length,
  }));
  const open: TopicSite[] = [];
  for (const h of heads) {
    while (open.length > 0 && (open.at(-1) as TopicSite).level >= h.level) {
      (open.pop() as TopicSite).endLine = h.lineNo;
    }
    open.push(h);
  }
  const sections = heads.map((h, i): Section => {
    const next = heads[i + 1];
    const from = (lines[h.lineNo] as SourceLine).start;
    const to = next ? (lines[next.lineNo] as SourceLine).start : text.length;
    const brk = /\r\n$|\r$|\n$/u.exec(text.slice(from, to));
    return {
      ordinal: h.ordinal,
      line: h.line,
      level: h.level,
      from,
      end: to - (brk?.[0].length ?? 0),
      to,
    };
  });
  return { doc, heads, sections, names: blocks.map((b) => b.text) };
}

/** The heading `target` names: the same ordinal and the same line, else null. */
export function findTopic(text: string, target: TopicTarget): TopicSite | null {
  const site = journalHeadings(text)[target.ordinal];
  return site && site.line === target.line ? site : null;
}

/**
 * The lines of the headings `heads[i]` sits under, outermost first (design
 * decision 8, review round 1 finding 5): two headings that share a line
 * (e.g. two `** Notes` under different topics) are told apart by this, not
 * by the order they appear in or their position in the file, which an
 * earlier add can shift.
 */
export function ancestry(heads: readonly TopicSite[], i: number): string[] {
  const out: string[] = [];
  let level = (heads[i] as TopicSite).level;
  for (let j = i - 1; j >= 0 && level > 1; j--) {
    const h = heads[j] as TopicSite;
    if (h.level < level) {
      out.unshift(h.line);
      level = h.level;
    }
  }
  return out;
}

/**
 * Where `target` (read in `base`) is in `current`: the one heading whose
 * path (its line and the lines of the headings it sits under) is the
 * target's, or null when it cannot be told for certain. Heading paths that
 * repeat, in `base` or in `current`, are never told apart by their order
 * (review round 2, QB): two `* Plot` subtrees reordered, or one `* Tasks`
 * deleted and another added, keep every count and every ancestry, and the
 * nth match is then a guess. The caller falls back (a new topic).
 */
export function relocateTopic(
  base: string,
  current: string,
  target: TopicTarget,
): TopicTarget | null {
  const before = journalHeadings(base);
  const site = before[target.ordinal];
  if (!site || site.line !== target.line) return null;
  const path = (heads: readonly TopicSite[], h: TopicSite) =>
    [...ancestry(heads, h.ordinal), h.line].join('\n');
  const want = path(before, site);
  if (before.filter((h) => h.line === site.line && path(before, h) === want).length !== 1) {
    return null;
  }
  const now = journalHeadings(current);
  const found = now.filter((h) => h.line === site.line && path(now, h) === want);
  return found.length === 1 ? { ordinal: (found[0] as TopicSite).ordinal, line: site.line } : null;
}

/**
 * Adds `text` under the topic `target` names, as a subtopic: a heading one
 * level below the topic (the first line of `text`) with the further lines as
 * its body, after the last non-blank line of the topic's subtree (or its
 * heading line when it has nothing beneath), so it comes after the existing
 * children, with a blank line on each side. Null when the file has no such topic. Every other byte is kept.
 */
export function appendUnderTopic(text: string, target: TopicTarget, add: string): string | null {
  const site = findTopic(text, target);
  if (!site) return null;
  const problem = underProblem(add, site.level + 1);
  if (problem) throw new Error(`invalid entry: ${problem}`);
  const lines = sourceLines(text);
  let last = site.lineNo;
  for (let n = site.endLine - 1; n > site.lineNo; n--) {
    if ((lines[n]?.text ?? '').trim() !== '') {
      last = n;
      break;
    }
  }
  const at = (lines[last] as SourceLine).end;
  const sub = topicLines(subtopicOf(add), site.level + 1);
  return insertBlock(text.slice(0, at), sub, lineEndingOf(text), text.slice(at));
}

/**
 * The source text of the topic `target` names and its subtree, from its
 * heading line to the end of the last non-blank line beneath it, without
 * that line's break (`appendUnderTopic` adds after it), or null when the file has no such topic. Two
 * texts whose subtree reads the same byte for byte give a subtopic the same
 * place (batch 11: a queued subtopic replayed after other changes).
 */
export function topicSubtree(text: string, target: TopicTarget): string | null {
  const site = findTopic(text, target);
  if (!site) return null;
  const lines = sourceLines(text);
  let last = site.lineNo;
  for (let n = site.endLine - 1; n > site.lineNo; n--) {
    if ((lines[n]?.text ?? '').trim() !== '') {
      last = n;
      break;
    }
  }
  const end = lines[last] as SourceLine;
  return text.slice((lines[site.lineNo] as SourceLine).start, end.start + end.text.length);
}

/**
 * Whether `current` only gained whole lines at its end since `base` (batch
 * 11.1, offline-queue design decision 7, AC8): `base` is an exact, whole-line
 * prefix of `current`, so nothing already in `base` changed and whatever
 * follows starts on a fresh line, never a continuation of `base`'s last
 * line. Used to decide whether a queued subtopic's topic, as a whole subtree
 * (`topicSubtree`), only grew since the subtopic was typed: if so, it is
 * placed directly at the end of the subtree now, even though other text in
 * the file changed meanwhile (a new topic, including this device's own
 * queued one, or another writer's append).
 */
export function isPureAppend(base: string, current: string): boolean {
  if (!current.startsWith(base)) return false;
  if (current.length === base.length) return true;
  return /[\r\n]/u.test(current[base.length] as string);
}

/** The file-level `:ID:` of an org file, or null. */
export function fileIdOf(text: string): string | null {
  return parseOrgDocument(text).fileProps.get('ID') ?? null;
}

/** The index fields a day lookup needs. */
export interface DayCandidate {
  id: string;
  file: string;
  level: number;
}

/**
 * The file node of a day: the file at `journal/<date>.org` (whatever its ID),
 * else a file whose ID is the date. Null when the day has no file.
 */
export function dayNodeOf<N extends DayCandidate>(nodes: readonly N[], dayId: string): N | null {
  const path = `${JOURNAL_FOLDER}${dayId}.org`;
  return (
    nodes.find((n) => n.level === 0 && n.file === path) ??
    nodes.find((n) => n.level === 0 && n.id === dayId) ??
    null
  );
}

// ---------------------------------------------------------------------------
// Sections: a heading edited in place on Today (Mason, 2026-12-16)

/**
 * A heading's section: its line and its own text, up to the next heading of
 * any level (its first child, or the next heading of the same or a higher
 * level). Children are sections of their own. Offsets into the file's text.
 */
export interface Section extends TopicTarget {
  level: number;
  /** Start of the heading line. */
  from: number;
  /** End of the editable text: `to` without the line break that ends the section. */
  end: number;
  /** Start of the next heading line, or the end of the file. */
  to: number;
}

/** Every heading's section, in file order (headings as the read view's parser finds them). */
export function headingSections(text: string): Section[] {
  return dayOutline(text).sections;
}

/** The section of the heading `target` names (same ordinal, same line), else null. */
export function findSection(text: string, target: TopicTarget): Section | null {
  const s = headingSections(text)[target.ordinal];
  return s && s.line === target.line ? s : null;
}

/** The text of a section as the field shows it: without the line break that ends it. */
export function sectionText(text: string, section: Section): string {
  return text.slice(section.from, section.end);
}

/**
 * The file with `section`'s text replaced by `field`, saved as typed. Every
 * byte outside the section, the line break that ends it included, is kept.
 */
export function spliceSection(text: string, section: Section, field: string): string {
  return text.slice(0, section.from) + field + text.slice(section.end);
}

/**
 * The section of `base` that `edited` differs from it in, with that section's
 * edited text: the first section whose bytes before and after are the same in
 * both. Null when no single section holds every difference (or none differ).
 */
export function editedSection(
  base: string,
  edited: string,
): { section: Section; field: string } | null {
  if (base === edited) return null;
  for (const section of headingSections(base)) {
    const before = base.slice(0, section.from);
    const after = base.slice(section.end);
    if (
      edited.length >= before.length + after.length &&
      edited.startsWith(before) &&
      edited.endsWith(after)
    ) {
      return { section, field: edited.slice(before.length, edited.length - after.length) };
    }
  }
  return null;
}

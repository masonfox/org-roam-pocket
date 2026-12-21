/**
 * Pure comparison logic for task conformance (tasks.md 7.2, `ci-pipeline`
 * "Task conformance versus the Emacs oracle"): every heading of every
 * extraction note (task or not) and the bytes of every completion case,
 * versus the Emacs oracle (`conformance/sidecar/sidecar.el`'s `sidecar-tasks`
 * and `sidecar-complete`). No Docker, no file I/O: unit-testable on its own.
 */
import {
  extractTasks,
  headingSections,
  outlineOf,
  parseOrgDocument,
  JOURNAL_FOLDER,
  OPEN_TASK_KEYWORDS,
  CLOSED_TASK_KEYWORDS,
  type Task,
  type TaskDate,
} from '@org-roam-pocket/org';

/** One heading as the oracle dumps it (`sidecar-tasks`). */
export interface OracleHeading {
  ordinal: number;
  level: number;
  keyword: string | null;
  priority: string | null;
  title: string;
  tags: string[];
  scheduled: TaskDate | null;
  deadline: TaskDate | null;
  closed: TaskDate | null;
}

export interface OracleFile {
  path: string;
  headings: OracleHeading[];
}

/** The whole-corpus dump `sidecar-tasks` writes. */
export interface OracleTasksDump {
  files: OracleFile[];
}

/** A note with a file-level node: everything `extractTasks` needs plus its path. */
export interface NoteFile {
  path: string;
  text: string;
  id: string;
  title: string;
}

export interface Mismatch {
  category: 'headings' | 'tags' | 'dates';
  file: string;
  detail: string;
}

export interface ExtractionReport {
  mismatches: Mismatch[];
  counts: { headings: number; tags: number; dates: number };
}

/** Keywords the app treats as a task, open or closed (design D1, `tasks.ts`). */
const TASK_KEYWORDS: ReadonlySet<string> = new Set([
  ...OPEN_TASK_KEYWORDS,
  ...CLOSED_TASK_KEYWORDS,
]);

function sameTagSet(a: readonly string[], b: readonly string[]): boolean {
  const as = [...a].sort();
  const bs = [...b].sort();
  return as.length === bs.length && as.every((v, i) => v === bs[i]);
}

function sameDate(a: TaskDate | null, b: TaskDate | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.date === b.date &&
    (a.time ?? null) === (b.time ?? null) &&
    (a.repeater ?? null) === (b.repeater ?? null) &&
    (a.warning ?? null) === (b.warning ?? null) &&
    (a.end ?? null) === (b.end ?? null)
  );
}

/**
 * Compare every note's full heading list and task fields with the oracle's
 * dump. `notes` must hold every file with a file-level node (the app's
 * definition of a note, `note-index`); `oracleDump` is the whole corpus
 * (every `.org` file, task-having or not). A file in one but not the other
 * is a `headings` mismatch.
 */
export function compareExtraction(
  notes: readonly NoteFile[],
  oracleDump: OracleTasksDump,
): ExtractionReport {
  const mismatches: Mismatch[] = [];
  let headingsCompared = 0;
  let tagsCompared = 0;
  let datesCompared = 0;

  const oracleByPath = new Map(oracleDump.files.map((f) => [f.path, f]));

  for (const note of notes) {
    const oracleFile = oracleByPath.get(note.path);
    if (!oracleFile) {
      mismatches.push({
        category: 'headings',
        file: note.path,
        detail: 'oracle has no dump for this note file',
      });
      continue;
    }
    const doc = parseOrgDocument(note.text);
    const appHeadings = outlineOf(doc);
    const tasks = extractTasks(note.text, note.path, {
      id: note.id,
      title: note.title,
      journal: note.path.startsWith(JOURNAL_FOLDER),
    });
    const tasksByOrdinal = new Map(tasks.map((t) => [t.ordinal, t]));

    const maxOrdinal = Math.max(appHeadings.length, oracleFile.headings.length);
    headingsCompared += maxOrdinal;
    for (let ord = 0; ord < maxOrdinal; ord++) {
      const a = appHeadings[ord];
      const o = oracleFile.headings[ord];
      if (!a || !o) {
        mismatches.push({
          category: 'headings',
          file: note.path,
          detail: `ordinal ${ord}: app=${a ? 'present' : 'missing'} oracle=${o ? 'present' : 'missing'}`,
        });
        continue;
      }
      if (a.level !== o.level) {
        mismatches.push({
          category: 'headings',
          file: note.path,
          detail: `ordinal ${ord}: level app=${a.level} oracle=${o.level}`,
        });
      }
      const oracleIsTask = o.keyword !== null && TASK_KEYWORDS.has(o.keyword);
      const appIsTask = tasksByOrdinal.has(ord);
      if (oracleIsTask !== appIsTask) {
        mismatches.push({
          category: 'headings',
          file: note.path,
          detail: `ordinal ${ord}: task-ness differs (app=${appIsTask} oracle=${oracleIsTask}, keyword=${JSON.stringify(o.keyword)})`,
        });
        continue;
      }
      if (!oracleIsTask) continue;
      // Keyword, priority and title are compared for task headings only: the
      // app's heading parser does not recognise every keyword Org's
      // `org-todo-keywords` can (the checkbox sequence `[ ]`/`[X]`/...), by
      // design (D11 "Checkbox keywords ... are not tasks"); that divergence
      // on non-task headings is expected and not compared here.
      if (
        (a.keyword ?? null) !== (o.keyword ?? null) ||
        (a.priority ?? null) !== (o.priority ?? null) ||
        a.text !== o.title
      ) {
        mismatches.push({
          category: 'headings',
          file: note.path,
          detail:
            `ordinal ${ord}: app=${JSON.stringify({ keyword: a.keyword, priority: a.priority, title: a.text })} ` +
            `oracle=${JSON.stringify({ keyword: o.keyword, priority: o.priority, title: o.title })}`,
        });
      }
      const task = tasksByOrdinal.get(ord) as Task;
      tagsCompared += 1;
      if (!sameTagSet(task.tags, o.tags)) {
        mismatches.push({
          category: 'tags',
          file: note.path,
          detail: `ordinal ${ord}: app=${JSON.stringify(task.tags)} oracle=${JSON.stringify(o.tags)}`,
        });
      }
      for (const field of ['scheduled', 'deadline', 'closed'] as const) {
        datesCompared += 1;
        if (!sameDate(task[field], o[field])) {
          mismatches.push({
            category: 'dates',
            file: note.path,
            detail: `ordinal ${ord} ${field}: app=${JSON.stringify(task[field])} oracle=${JSON.stringify(o[field])}`,
          });
        }
      }
    }
  }
  return {
    mismatches,
    counts: { headings: headingsCompared, tags: tagsCompared, dates: datesCompared },
  };
}

// ---------------------------------------------------------------------------
// Completion

/**
 * Collapse the whitespace between a heading's title and its tags on one
 * heading line to a single space: the one normalisation design D3 allows
 * (Emacs re-pads a heading's tags column; the app never touches bytes it
 * was not asked to change). Nothing else on the line, and no other line, is
 * touched.
 */
const TAG_PAD_RE = /[ \t]+(:[^ \t:]+(?::[^ \t:]+)*:)[ \t]*$/u;
export function collapseTagPadding(line: string): string {
  return line.replace(TAG_PAD_RE, ' $1');
}

export interface CompletionResult {
  ok: boolean;
  detail?: string;
}

/**
 * Compare the app's completion of a file's first open task with the
 * oracle's bytes for the same file: identical, or identical after
 * `collapseTagPadding` on the one heading line the completion changed.
 * More than one differing heading line, or a difference the normalisation
 * does not close, fails.
 */
export function compareCompletion(appResult: string, oracleResult: string): CompletionResult {
  if (appResult === oracleResult) return { ok: true };
  const appSections = headingSections(appResult);
  const oracleSections = headingSections(oracleResult);
  if (appSections.length !== oracleSections.length) {
    return {
      ok: false,
      detail: `heading count differs: app=${appSections.length} oracle=${oracleSections.length}`,
    };
  }
  const diffIdx: number[] = [];
  for (let i = 0; i < appSections.length; i++) {
    if (
      (appSections[i] as (typeof appSections)[number]).line !==
      (oracleSections[i] as (typeof oracleSections)[number]).line
    ) {
      diffIdx.push(i);
    }
  }
  if (diffIdx.length !== 1) {
    return {
      ok: false,
      detail: `app=${JSON.stringify(appResult)} oracle=${JSON.stringify(oracleResult)}`,
    };
  }
  const i = diffIdx[0] as number;
  const a = appSections[i] as (typeof appSections)[number];
  const o = oracleSections[i] as (typeof oracleSections)[number];
  const an = collapseTagPadding(a.line);
  const on = collapseTagPadding(o.line);
  const normApp = appResult.slice(0, a.from) + an + appResult.slice(a.from + a.line.length);
  const normOracle =
    oracleResult.slice(0, o.from) + on + oracleResult.slice(o.from + o.line.length);
  if (normApp === normOracle) return { ok: true };
  return {
    ok: false,
    detail: `app=${JSON.stringify(appResult)} oracle=${JSON.stringify(oracleResult)}`,
  };
}

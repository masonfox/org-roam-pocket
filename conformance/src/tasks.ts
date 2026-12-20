/**
 * Task conformance runner (tasks.md 7.2, `ci-pipeline` "Task conformance
 * versus the Emacs oracle"): extraction versus `sidecar-tasks`'s dump over
 * `fixtures/tasks/notes/extraction`, and `completeTask` versus
 * `sidecar-complete`'s bytes over `fixtures/tasks/notes/completion`.
 *
 *   tsx --tsconfig conformance/tsconfig.json conformance/src/tasks.ts [options]
 *
 * Options
 *   --notes-dir <dir>    fixtures root, holding extraction/ and completion/
 *                        (default: fixtures/tasks/notes)
 *   --image <tag>        oracle image tag (default: org-roam-pocket-oracle:local)
 *   --no-build           use --image as is instead of building conformance/sidecar
 *   --oracle-dir <dir>   already-produced oracle output (tasks.json and a
 *                        completion/ tree) instead of running Docker
 *   --details            print mismatching cases with both byte strings
 *
 * Exit status: 0 when every comparison has 0 mismatches, 1 on a mismatch, 2
 * on usage errors and Docker/oracle failures (mirrors `run.ts`).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  completeTask,
  extractTasks,
  headingSections,
  indexCorpus,
  OPEN_TASK_KEYWORDS,
  type RoamNode,
  type SourceFile,
} from '@org-roam-pocket/org';
import { readCorpus } from './corpus';
import { ConformanceError, isImageArg } from './run';
import {
  compareCompletion,
  compareExtraction,
  type NoteFile,
  type OracleTasksDump,
} from './tasks-compare';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const sidecarDir = join(repoRoot, 'conformance', 'sidecar');

/** The instant design D3 and the fixtures pin: 2026-12-20 13:42, local. */
export const COMPLETION_INSTANT = new Date(2026, 11, 20, 13, 42);

function docker(args: string[]): { status: number; stdout: string; stderr: string } {
  const r = spawnSync('docker', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) throw new ConformanceError('could not run docker', r.error.message);
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

function buildImage(image: string): void {
  const b = docker(['build', '--quiet', '-t', image, sidecarDir]);
  if (b.status !== 0) throw new ConformanceError('oracle image build failed', b.stderr);
}

/** Run `sidecar-tasks` over `extractionDir`, returning its JSON dump. */
export function oracleTasksDump(extractionDir: string, image: string): OracleTasksDump {
  const out = mkdtempSync(join(tmpdir(), 'orp-tasks-'));
  try {
    const r = docker([
      'run',
      '--rm',
      '--network',
      'none',
      '--mount',
      `type=bind,source=${extractionDir},target=/notes,readonly`,
      '--mount',
      `type=bind,source=${out},target=/out`,
      '-e',
      'OUT=/out/tasks.json',
      '--entrypoint',
      'emacs',
      '--',
      image,
      '--batch',
      '-Q',
      '-l',
      '/opt/sidecar.el',
      '-f',
      'sidecar-tasks',
    ]);
    if (r.status !== 0) {
      throw new ConformanceError(`tasks oracle exited with status ${r.status}`, r.stderr);
    }
    return JSON.parse(readFileSync(join(out, 'tasks.json'), 'utf8')) as OracleTasksDump;
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/** Run `sidecar-complete` over `completionDir`, returning the output directory's path. */
export function oracleComplete(completionDir: string, image: string): string {
  const out = mkdtempSync(join(tmpdir(), 'orp-complete-'));
  const r = docker([
    'run',
    '--rm',
    '--network',
    'none',
    '--mount',
    `type=bind,source=${completionDir},target=/notes,readonly`,
    '--mount',
    `type=bind,source=${out},target=/out`,
    '-e',
    'COMPLETE_DIR=/notes',
    '-e',
    'OUT_DIR=/out',
    '--entrypoint',
    'emacs',
    '--',
    image,
    '--batch',
    '-Q',
    '-l',
    '/opt/sidecar.el',
    '-f',
    'sidecar-complete',
  ]);
  if (r.status !== 0) {
    rmSync(out, { recursive: true, force: true });
    throw new ConformanceError(`completion oracle exited with status ${r.status}`, r.stderr);
  }
  return out;
}

/** This corpus's file-level nodes (`note-index`'s definition of a note), by path. */
function fileNodesOf(corpus: readonly SourceFile[]): Map<string, RoamNode> {
  const nodes = indexCorpus(corpus).nodes.filter((n) => n.level === 0);
  return new Map(nodes.map((n) => [n.file, n]));
}

/** The note files of `extractionDir`, as `compareExtraction` needs them. */
export function extractionNotes(extractionDir: string): NoteFile[] {
  const corpus = readCorpus(extractionDir);
  const fileNodes = fileNodesOf(corpus);
  const out: NoteFile[] = [];
  for (const f of corpus) {
    const node = fileNodes.get(f.path);
    if (!node) continue; // no file-level node: not a note (`note-index`)
    out.push({ path: f.path, text: f.text, id: node.id, title: node.title });
  }
  return out;
}

/** The first open task's section of `text` (the one `completeTask` targets), or null. */
export function firstOpenSection(
  text: string,
  file: string,
  note: { id: string; title: string; journal: boolean },
) {
  const tasks = extractTasks(text, file, note).filter((t) => OPEN_TASK_KEYWORDS.has(t.keyword));
  if (tasks.length === 0) return null;
  const ordinal = Math.min(...tasks.map((t) => t.ordinal));
  return headingSections(text)[ordinal] ?? null;
}

export interface TasksRunOptions {
  notesDir: string;
  image: string;
  noBuild: boolean;
  oracleDir?: string | undefined;
  details: boolean;
}

export interface TasksRunResult {
  exitCode: number;
  summary: string;
}

export function runTasksConformance(opts: TasksRunOptions): TasksRunResult {
  const extractionDir = join(opts.notesDir, 'extraction');
  const completionDir = join(opts.notesDir, 'completion');
  if (!existsSync(extractionDir) || !existsSync(completionDir)) {
    throw new ConformanceError('--notes-dir must hold extraction/ and completion/');
  }

  let dump: OracleTasksDump;
  let completionOut: string;
  let cleanupCompletionOut = false;
  if (opts.oracleDir) {
    dump = JSON.parse(readFileSync(join(opts.oracleDir, 'tasks.json'), 'utf8')) as OracleTasksDump;
    completionOut = join(opts.oracleDir, 'completion');
  } else {
    if (!opts.noBuild) buildImage(opts.image);
    dump = oracleTasksDump(extractionDir, opts.image);
    completionOut = oracleComplete(completionDir, opts.image);
    cleanupCompletionOut = true;
  }

  try {
    const notes = extractionNotes(extractionDir);
    const extraction = compareExtraction(notes, dump);

    const completionCorpus = readCorpus(completionDir);
    const completionFileNodes = fileNodesOf(completionCorpus);
    const completionMismatches: { file: string; detail: string }[] = [];
    for (const f of completionCorpus) {
      const node = completionFileNodes.get(f.path);
      if (!node) continue;
      const section = firstOpenSection(f.text, f.path, {
        id: node.id,
        title: node.title,
        journal: false,
      });
      const appResult = section ? completeTask(f.text, section, COMPLETION_INSTANT) : f.text;
      const oraclePath = join(completionOut, f.path);
      if (!existsSync(oraclePath)) {
        completionMismatches.push({
          file: f.path,
          detail: 'oracle produced no output for this file',
        });
        continue;
      }
      const oracleResult = readFileSync(oraclePath, 'utf8');
      const result = compareCompletion(appResult ?? f.text, oracleResult);
      if (!result.ok) completionMismatches.push({ file: f.path, detail: result.detail ?? '' });
    }

    // A comparison over nothing is not a pass: an emptied corpus or an empty oracle dump must fail.
    const empty: string[] = [];
    if (extraction.counts.headings === 0) empty.push('no headings compared');
    if (completionCorpus.length === 0) empty.push('no completion cases');
    if (empty.length > 0) {
      throw new ConformanceError(`nothing to compare: ${empty.join(', ')}`);
    }
    const totalMismatches = extraction.mismatches.length + completionMismatches.length;
    const lines: string[] = [];
    if (opts.details) {
      for (const m of extraction.mismatches) lines.push(`[${m.category}] ${m.file}: ${m.detail}`);
      for (const m of completionMismatches) lines.push(`[completions] ${m.file}: ${m.detail}`);
    }
    const summary =
      `${lines.join('\n')}${lines.length ? '\n' : ''}` +
      `tasks conformance: headings=${extraction.counts.headings} tags=${extraction.counts.tags} ` +
      `dates=${extraction.counts.dates} completions=${completionCorpus.length} mismatches=${totalMismatches} ` +
      `${totalMismatches === 0 ? 'PASS' : 'FAIL'}`;
    return { exitCode: totalMismatches === 0 ? 0 : 1, summary };
  } finally {
    if (cleanupCompletionOut) rmSync(completionOut, { recursive: true, force: true });
  }
}

export function main(argv = process.argv.slice(2)): number {
  const { values } = parseArgs({
    args: argv,
    options: {
      'notes-dir': { type: 'string' },
      image: { type: 'string' },
      'no-build': { type: 'boolean', default: false },
      'oracle-dir': { type: 'string' },
      details: { type: 'boolean', default: false },
    },
    strict: true,
  });
  const notesDir = resolve(values['notes-dir'] ?? join(repoRoot, 'fixtures', 'tasks', 'notes'));
  const image = values.image ?? 'org-roam-pocket-oracle:local';
  if (!isImageArg(image)) throw new ConformanceError('--image is not a valid image reference');
  const result = runTasksConformance({
    notesDir,
    image,
    noBuild: values['no-build'],
    oracleDir: values['oracle-dir'] ? resolve(values['oracle-dir']) : undefined,
    details: values.details,
  });
  console.log(result.summary);
  return result.exitCode;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    process.exit(main());
  } catch (err) {
    if (err instanceof ConformanceError) {
      console.error(`tasks conformance: ${err.message}`);
      if (process.argv.includes('--details') && err.detail) console.error(err.detail);
    } else {
      console.error(err);
    }
    process.exit(2);
  }
}

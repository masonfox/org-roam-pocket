/**
 * Conformance runner: the TypeScript indexer versus the Emacs org-roam oracle.
 *
 *   npm run conformance                       fixtures/edge-notes, details on mismatch
 *   tsx conformance/src/run.ts [options]
 *
 * Options
 *   --notes-dir <dir>   notes to index (default: fixtures/edge-notes)
 *   --db <file>         also compare both indexes with an existing org-roam.db
 *                       (opened read-only), e.g. the one Emacs keeps
 *   --db-root <dir>     org-roam-directory recorded in --db (default: common dir of its files)
 *   --image <tag>       oracle image tag (default: org-roam-pocket-oracle:local)
 *   --no-build          use --image as is instead of building conformance/sidecar
 *   --no-oracle         skip the Emacs oracle (only with --db)
 *   --details           print mismatching ids, paths and link targets (fixtures only)
 *   --examples <n>      items per mismatch section with --details (default 20)
 *
 * Without --details the output is counts only: no titles, ids, paths or link
 * targets, so it is safe to run over a private notes checkout. The notes
 * directory is mounted read-only; Emacs indexes a copy inside the container.
 * Exit status: 0 when every comparison has 0 mismatches, 1 otherwise, 2 on usage
 * errors and oracle or Docker failures. Failure messages are fixed text; raw
 * Docker output is printed only with --details.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { indexCorpus, toRoamIndex } from '@org-roam-pocket/org';
import { compare, formatReport, type IndexData } from './compare';
import { readCorpus } from './corpus';
import { loadRoamDb } from './roamdb';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const sidecarDir = join(repoRoot, 'conformance', 'sidecar');
const ORACLE_NOTES_DIR = '/work/notes/';

/**
 * A usage or infrastructure failure. `message` is fixed text, safe to print in
 * counts-only mode; `detail` (raw Docker output) is printed only with --details.
 * Thrown rather than exiting so `finally` blocks (temporary directories) run;
 * the CLI boundary maps it to exit status 2.
 */
export class ConformanceError extends Error {
  constructor(
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'ConformanceError';
  }
}

function fail(msg: string): never {
  throw new ConformanceError(msg);
}

/** An option-shaped (leading `-`), whitespace or control character. */
const UNSAFE_IMAGE_ARG = /^-|[\s\p{Cc}]/u;

/**
 * Precheck for --image: rejects only empty, option-shaped (leading `-`) values
 * and values holding whitespace or control characters. Docker validates the
 * reference grammar itself (bracketed IPv6 registries included); `--` before
 * the image keeps it out of option parsing either way.
 */
export function isImageArg(image: string): boolean {
  return image !== '' && !UNSAFE_IMAGE_ARG.test(image);
}

function docker(
  args: string[],
  opts: { quiet?: boolean } = {},
): { status: number; stdout: string; stderr: string } {
  const r = spawnSync('docker', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', opts.quiet ? 'pipe' : 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) throw new ConformanceError('could not run docker', r.error.message);
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

/** Index `notesDir` with the TypeScript indexer. */
export function tsIndex(notesDir: string): IndexData {
  const corpus = readCorpus(notesDir);
  const roam = toRoamIndex(indexCorpus(corpus));
  return { files: corpus.map((f) => f.path), nodes: roam.nodes, links: roam.links };
}

/** Run the oracle container over `notesDir` and load the org-roam.db it writes. */
export function oracleIndex(notesDir: string, image: string): IndexData {
  const out = mkdtempSync(join(tmpdir(), 'orp-oracle-'));
  try {
    const r = docker(
      [
        'run',
        '--rm',
        '--network',
        'none',
        '--mount',
        `type=bind,source=${notesDir},target=/notes,readonly`,
        '--mount',
        `type=bind,source=${out},target=/out`,
        '-e',
        'DB=/out/oracle.db',
        '-e',
        'TIMING=/out/timing.json',
        '--',
        image,
      ],
      { quiet: true },
    );
    if (r.status !== 0) {
      // Emacs output may quote note content: only the exit status is fixed text.
      throw new ConformanceError(`oracle container exited with status ${r.status}`, r.stderr);
    }
    const db = loadRoamDb(join(out, 'oracle.db'), ORACLE_NOTES_DIR);
    return { files: db.files, nodes: db.nodes, links: db.links };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

export function main(argv = process.argv.slice(2)): number {
  const { values } = parseArgs({
    args: argv,
    options: {
      'notes-dir': { type: 'string' },
      db: { type: 'string' },
      'db-root': { type: 'string' },
      image: { type: 'string' },
      'no-build': { type: 'boolean', default: false },
      'no-oracle': { type: 'boolean', default: false },
      details: { type: 'boolean', default: false },
      examples: { type: 'string', default: '20' },
    },
    strict: true,
  });
  const notesDir = resolve(values['notes-dir'] ?? join(repoRoot, 'fixtures', 'edge-notes'));
  if (!existsSync(notesDir) || !statSync(notesDir).isDirectory())
    fail('--notes-dir is not a directory');
  if (values.db !== undefined && !existsSync(values.db)) fail('--db file not found');
  if (values['no-oracle'] && values.db === undefined) fail('--no-oracle needs --db');
  const image = values.image ?? 'org-roam-pocket-oracle:local';
  if (!isImageArg(image))
    fail(
      '--image must be non-empty, not start with "-", and hold no whitespace or control characters',
    );
  const opts = { details: values.details, examples: Number.parseInt(values.examples, 10) || 20 };

  const t0 = performance.now();
  const ts = tsIndex(notesDir);
  const tsMs = performance.now() - t0;
  console.log(
    `typescript indexer: files=${ts.files.length} nodes=${ts.nodes.length} links=${ts.links.length} index_ms=${tsMs.toFixed(1)}`,
  );

  let oracle: IndexData | null = null;
  if (!values['no-oracle']) {
    if (!values['no-build']) {
      console.log(
        `building oracle image${values.details ? ` ${image}` : ''} from conformance/sidecar ...`,
      );
      const b = docker(['build', '--quiet', '-t', image, sidecarDir], { quiet: true });
      if (b.status !== 0) throw new ConformanceError('oracle image build failed', b.stderr);
    }
    const t1 = performance.now();
    oracle = oracleIndex(notesDir, image);
    console.log(
      `emacs oracle: files=${oracle.files.length} nodes=${oracle.nodes.length} links=${oracle.links.length} wall_ms=${(performance.now() - t1).toFixed(0)}`,
    );
  }

  const reports: [string, ReturnType<typeof compare>][] = [];
  if (oracle) reports.push(['typescript indexer vs emacs oracle', compare(oracle, ts)]);
  if (values.db !== undefined) {
    const truth = loadRoamDb(resolve(values.db), values['db-root']);
    const truthData: IndexData = { files: truth.files, nodes: truth.nodes, links: truth.links };
    console.log(
      `org-roam.db: files=${truth.files.length} nodes=${truth.nodes.length} links=${truth.links.length}`,
    );
    reports.push(['typescript indexer vs org-roam.db', compare(truthData, ts)]);
    if (oracle) reports.push(['emacs oracle vs org-roam.db', compare(truthData, oracle)]);
  }

  let total = 0;
  for (const [name, r] of reports) {
    console.log(`\n${formatReport(name, r, opts)}`);
    total += r.mismatches;
  }
  console.log(
    `\nconformance: ${total === 0 ? 'PASS' : 'FAIL'} (${total} mismatch${total === 1 ? '' : 'es'})`,
  );
  return total === 0 ? 0 : 1;
}

/** True when this module is the entry point, comparing real paths (symlinks, case). */
function isEntryPoint(): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  const real = (p: string) => {
    try {
      return realpathSync.native(p);
    } catch {
      return resolve(p);
    }
  };
  return real(arg) === real(fileURLToPath(import.meta.url));
}

if (isEntryPoint()) {
  const details = process.argv.includes('--details');
  try {
    process.exit(main());
  } catch (err) {
    if (err instanceof ConformanceError) {
      console.error(`conformance: ${err.message}`);
      if (details && err.detail) console.error(err.detail);
    } else {
      // Counts-only runs may point at private notes: error messages can quote
      // paths, so print only the error's code or name unless --details is set.
      const e = err as NodeJS.ErrnoException;
      console.error(`conformance: error ${details ? String(e.stack ?? e) : (e.code ?? e.name)}`);
    }
    process.exit(2);
  }
}

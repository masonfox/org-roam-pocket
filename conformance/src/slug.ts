/**
 * Slug conformance (task 8.1): the app's `slug` versus org-roam's own
 * `org-roam-node-slug`, run in the Emacs oracle over the invented titles in
 * `fixtures/templates/slug-cases.json` (accents, punctuation, CJK, emoji,
 * digits, leading and trailing symbols, all punctuation). The table's `slug`
 * column is what Emacs returned when the table was written; all three must agree.
 *
 *   tsx --tsconfig conformance/tsconfig.json conformance/src/slug.ts [--image <tag>] [--no-build]
 *
 * Exit status: 0 when every title agrees, 1 on a mismatch, 2 on Docker failures.
 * The titles are invented fixtures, so mismatches are printed in full.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { slug } from '@org-roam-pocket/org';
import { ConformanceError, isImageArg } from './run';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
export const SLUG_CASES = join(repoRoot, 'fixtures', 'templates', 'slug-cases.json');

export interface SlugCase {
  title: string;
  slug: string;
}

export function readSlugCases(file = SLUG_CASES): SlugCase[] {
  return JSON.parse(readFileSync(file, 'utf8')) as SlugCase[];
}

export interface SlugMismatch {
  title: string;
  expected: string;
  app: string;
  emacs: string | null;
}

/** Titles where the table, the app's slug and (when given) Emacs' slug disagree. */
export function compareSlugs(
  cases: readonly SlugCase[],
  emacs: readonly string[] | null,
): SlugMismatch[] {
  const out: SlugMismatch[] = [];
  cases.forEach((c, i) => {
    const app = slug(c.title);
    const e = emacs ? (emacs[i] ?? null) : null;
    if (app !== c.slug || (emacs && e !== c.slug)) {
      out.push({ title: c.title, expected: c.slug, app, emacs: e });
    }
  });
  return out;
}

/** org-roam's `org-roam-node-slug` of each title, from the oracle image. */
export function oracleSlugs(titles: readonly string[], image: string): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'orp-slug-'));
  try {
    writeFileSync(join(dir, 'titles.json'), JSON.stringify(titles));
    const r = spawnSync(
      'docker',
      [
        'run',
        '--rm',
        '--network',
        'none',
        '--mount',
        `type=bind,source=${dir},target=/io`,
        '-e',
        'SLUG_IN=/io/titles.json',
        '-e',
        'SLUG_OUT=/io/slugs.json',
        '--entrypoint',
        'emacs',
        '--',
        image,
        '--batch',
        '-Q',
        '-l',
        '/opt/sidecar.el',
        '-f',
        'sidecar-slug',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    if (r.error) throw new ConformanceError('could not run docker', r.error.message);
    if (r.status !== 0) {
      throw new ConformanceError(`slug oracle exited with status ${r.status}`, r.stderr);
    }
    return JSON.parse(readFileSync(join(dir, 'slugs.json'), 'utf8')) as string[];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function main(argv = process.argv.slice(2)): number {
  const { values } = parseArgs({
    args: argv,
    options: {
      image: { type: 'string' },
      'no-build': { type: 'boolean', default: false },
    },
    strict: true,
  });
  const image = values.image ?? 'org-roam-pocket-oracle:local';
  if (!isImageArg(image)) throw new ConformanceError('--image is not a valid image reference');
  if (!values['no-build']) {
    const b = spawnSync(
      'docker',
      ['build', '--quiet', '-t', image, join(repoRoot, 'conformance', 'sidecar')],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    if (b.status !== 0) throw new ConformanceError('oracle image build failed', b.stderr);
  }
  const cases = readSlugCases();
  const emacs = oracleSlugs(
    cases.map((c) => c.title),
    image,
  );
  const bad = compareSlugs(cases, emacs);
  for (const m of bad) console.log(`slug mismatch: ${JSON.stringify(m)}`);
  console.log(
    `\nslug conformance: ${bad.length === 0 ? 'PASS' : 'FAIL'} (${cases.length} titles, ${bad.length} mismatch${bad.length === 1 ? '' : 'es'})`,
  );
  return bad.length === 0 ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    process.exit(main());
  } catch (err) {
    if (err instanceof ConformanceError) {
      console.error(`slug conformance: ${err.message}`);
      if (err.detail) console.error(err.detail);
    } else console.error(err);
    process.exit(2);
  }
}

/**
 * ci-pipeline spec, "Required checks" (batch 13 adds `e2e`): the CI workflow
 * has a job for each required check name, each named exactly its id, and the
 * README lists the same eight.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const ciText = () => readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');

/** The body of one job in ci.yml, without its `  <id>:` line. */
const jobBody = (name: string) =>
  new RegExp(`^ {2}${name}:\\n([\\s\\S]*?)(?=^ {2}[a-z0-9-]+:\\n|(?![\\s\\S]))`, 'mu').exec(
    ciText(),
  )?.[1] ?? '';

const E2E_RUN =
  'run: bash scripts/playwright-container.sh run npm run e2e -w @org-roam-pocket/web -- ';

const REQUIRED = [
  'lint',
  'typecheck',
  'unit',
  'conformance',
  'contrast',
  'hygiene',
  'docker-build',
  'e2e',
];

it('spec: Check names', () => {
  const ci = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const jobs = [...ci.matchAll(/^ {2}([a-z0-9-]+):\n {4}name: ([a-z0-9-]+)$/gmu)].map((m) => [
    m[1],
    m[2],
  ]);
  for (const name of REQUIRED) expect(jobs).toContainEqual([name, name]);
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  expect(readme).toContain(
    REQUIRED.slice(0, -1)
      .map((n) => `\`${n}\``)
      .join(', ') + ' and `e2e`',
  );
});

it('the e2e shards run the Playwright suite, and every test is in one lane', () => {
  const job = jobBody('e2e-shard');
  expect(job).toContain(`${E2E_RUN}\${{ matrix.args }}\n`);
  expect(job).toContain('\n      fail-fast: false\n');
  // Each `args` is a quoted file filter (a regular expression on the path, as
  // Playwright reads it) followed by options.
  const lanes = [...job.matchAll(/^ {12}args: "'([^']+)' (.+)"$/gmu)].map((m) => ({
    filter: m[1]!,
    options: m[2]!,
  }));
  expect(lanes.length).toBe([...job.matchAll(/^ {10}- lane: /gmu)].length);
  const filters = [...new Set(lanes.map((l) => l.filter))];
  // Every spec file matches exactly one filter: none is left out or run by two sets.
  const specs = readdirSync(join(ROOT, 'apps', 'web', 'e2e'), { recursive: true })
    .map((f) => `/repo/apps/web/e2e/${String(f).replaceAll('\\', '/')}`)
    .filter((f) => f.endsWith('.spec.ts'));
  for (const spec of [...specs, '/repo/apps/web/e2e/keyboard-a11y.spec.ts']) {
    expect(
      filters.filter((f) => new RegExp(f, 'iu').test(spec)),
      spec,
    ).toHaveLength(1);
  }
  expect(specs.some((s) => s.endsWith('/e2e/a11y.spec.ts'))).toBe(true);
  // Without --fully-parallel, one a11y shard would take the whole file.
  for (const { filter, options } of lanes) {
    expect(options.includes('--fully-parallel'), filter).toBe(
      filter.endsWith('/a11y[.]spec[.]ts$'),
    );
  }
  // And each filter's shards are 1..n of n, so each of its tests runs once.
  for (const filter of filters) {
    const shards = lanes
      .filter((l) => l.filter === filter)
      .map((l) => /--shard=(\S+)$/u.exec(l.options)?.[1]);
    expect(shards).toEqual(shards.map((_, i) => `${i + 1}/${shards.length}`));
  }
});

it.each(['e2e-shard', 'web-shell-shard'])('%s cannot pass over a failed step', (name) => {
  expect(jobBody(name)).not.toContain('continue-on-error');
  expect(jobBody(name)).toContain('\n      fail-fast: false\n');
});

it.each(['e2e', 'web-shell'])('the %s gate fails unless every shard passed', (name) => {
  // The whole job, so no condition or setting can slip in around the comparison.
  expect(jobBody(name).replace(/(\n\s*(#.*)?)+$/u, '')).toBe(
    [
      `    name: ${name}`,
      `    needs: [${name}-shard]`,
      '    if: always()',
      '    runs-on: ubuntu-24.04',
      '    timeout-minutes: 5',
      '    steps:',
      `      - name: Every ${name} shard passed`,
      '        env:',
      `          RESULT: \${{ needs.${name}-shard.result }}`,
      '        run: |',
      `          echo "${name}-shard: $RESULT"`,
      '          test "$RESULT" = success',
    ].join('\n'),
  );
});

it('every screenshot script runs in exactly one web-shell group', () => {
  const web = join(ROOT, 'apps', 'web');
  const { scripts } = JSON.parse(readFileSync(join(web, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  const groups = /^ {8}group: \[([0-9, ]+)\]$/mu.exec(jobBody('web-shell-shard'))?.[1] ?? '';
  const ids = groups.split(',').map((g) => g.trim());
  const names = Object.keys(scripts).filter((k) => /^screenshots:\d+$/u.test(k));
  expect(ids.map((g) => `screenshots:${g}`)).toEqual(names);
  expect(scripts.screenshots).toBe(
    ['build', ...ids].map((g) => `npm run screenshots:${g}`).join(' && '),
  );
  const run = names.flatMap((n) => scripts[n]!.split(' && '));
  const files = readdirSync(join(web, 'scripts'))
    .filter((f) => /^screenshots.*\.ts$/u.test(f))
    .map((f) => `tsx scripts/${f}`);
  expect([...run].sort()).toEqual(files.sort());
  // The workflow builds the stories, then runs the matrix group, and no other.
  expect(
    [...jobBody('web-shell-shard').matchAll(/run npm run (screenshots\S*) (.*)$/gmu)].map((m) => [
      m[1],
      m[2],
    ]),
  ).toEqual([
    ['screenshots:build', '-w @org-roam-pocket/web'],
    ['screenshots:${{', 'matrix.group }} -w @org-roam-pocket/web'],
  ]);
});

it('spec: a failed e2e run keeps its screenshots and error context', () => {
  const job = jobBody('e2e-shard');
  const upload = job.slice(job.indexOf(E2E_RUN));
  expect(upload).toMatch(/if: failure\(\)\n\s+uses: actions\/upload-artifact@[0-9a-f]{40} /u);
  // One name per shard and attempt: artifacts of one run cannot share a name.
  expect(upload).toContain('name: e2e-test-results-${{ matrix.id }}-${{ github.run_attempt }}\n');
  const ids = [...job.matchAll(/^ {12}id: (\S+)$/gmu)].map((m) => m[1]);
  expect(new Set(ids).size).toBe([...job.matchAll(/^ {10}- lane: /gmu)].length);
  expect(upload).toContain('path: apps/web/test-results/\n');
  expect(upload).toContain('retention-days: 14\n');
  // A job that failed before any test ran has no files, and must not fail twice.
  expect(upload).toContain('if-no-files-found: ignore\n');
  const config = readFileSync(join(ROOT, 'apps', 'web', 'playwright.config.ts'), 'utf8');
  expect(config).toContain("screenshot: 'only-on-failure',\n");
  expect(config).toContain("trace: 'off',\n");
  // With the config's trace off, this flag is what still records one.
  const repeat = readFileSync(join(ROOT, '.github', 'workflows', 'e2e-repeat.yml'), 'utf8');
  expect(repeat).toContain(' --trace=retain-on-failure ');
});

it('spec: the image tag is the locked @playwright/test version, pinned by digest', () => {
  const ci = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8')) as {
    packages: Record<string, { version: string }>;
  };
  const { version } = lock.packages['node_modules/@playwright/test']!;
  const image = /^ {2}PLAYWRIGHT_IMAGE: (\S+)$/mu.exec(ci)?.[1] ?? '';
  const [ref, digest] = image.split('@');
  expect(ref).toBe(`mcr.microsoft.com/playwright:v${version}-noble`);
  expect(digest).toMatch(/^sha256:[0-9a-f]{64}$/u);
});

it('spec: browser jobs pull the image under a step time limit and install nothing', () => {
  const ci = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  // Comments may name what the steps must not do.
  expect(ci.replace(/^\s*#.*$/gmu, '')).not.toMatch(
    /playwright install|install-deps|\bapt(-get)?\b/u,
  );
  for (const name of ['e2e-shard', 'web-shell-shard']) {
    const job = jobBody(name);
    expect(job).toContain(
      '        timeout-minutes: 8\n        run: bash scripts/playwright-container.sh pull\n',
    );
    expect(job).toContain('run: bash scripts/playwright-container.sh run npm run ');
    // Room for a worst-case pull plus the run itself.
    expect(job).toContain('\n    timeout-minutes: 20\n');
  }
});

it('publish runs only after every other job, and only for a push to main', () => {
  const ci = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const jobs = [...ci.matchAll(/^ {2}([a-z0-9-]+):\n {4}name: /gmu)].map((m) => m[1]);
  const job = /^ {2}publish:\n([\s\S]*?)(?=^ {2}[a-z0-9-]+:\n|(?![\s\S]))/mu.exec(ci)?.[1] ?? '';
  const list = /^ {4}needs: \[([^\]]*)\]$/mu.exec(job)?.[1] ?? '';
  const needs = list.split(',').map((s) => s.trim());
  expect(jobs).toContain('publish');
  // Directly, or through a gate (the gate tests above): a shard is behind its gate.
  const behindGates = needs.flatMap((n) =>
    (/^ {4}needs: \[([^\]]*)\]$/mu.exec(jobBody(n))?.[1] ?? '').split(',').filter(Boolean),
  );
  expect(new Set([...needs, ...behindGates])).toEqual(new Set(jobs.filter((j) => j !== 'publish')));
  expect(job).toContain("if: github.event_name == 'push' && github.ref == 'refs/heads/main'");
  expect(existsSync(join(ROOT, '.github', 'workflows', 'publish.yml'))).toBe(false);
});

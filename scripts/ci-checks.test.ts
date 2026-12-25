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
  const lanes = [...job.matchAll(/^ {12}args: (.+)$/gmu)].map((m) => m[1]!);
  const shards = (prefix: string) => {
    const found = lanes.filter((a) => a.startsWith(prefix)).map((a) => a.slice(prefix.length));
    expect(found.length).toBeGreaterThan(0);
    expect(found).toEqual(found.map((_, i) => ` --shard=${i + 1}/${found.length}`));
    return found.length;
  };
  // One lane set for a11y.spec.ts and one for exactly every other file.
  const a11y = shards('e2e/a11y.spec.ts --fully-parallel');
  const rest = shards('--grep-invert=a11y.spec.ts');
  expect(a11y + rest).toBe(lanes.length);
  expect(existsSync(join(ROOT, 'apps', 'web', 'e2e', 'a11y.spec.ts'))).toBe(true);
  // No other file may match the filter that takes a11y.spec.ts out of `rest`.
  const matching = readdirSync(join(ROOT, 'apps', 'web', 'e2e')).filter((f) =>
    /a11y.spec.ts/u.test(f),
  );
  expect(matching).toEqual(['a11y.spec.ts']);
});

it.each(['e2e', 'web-shell'])('the %s gate fails unless every shard passed', (name) => {
  const gate = jobBody(name);
  expect(gate).toContain(`\n    needs: [${name}-shard]\n    if: always()\n`);
  expect(gate).toContain(`RESULT: \${{ needs.${name}-shard.result }}\n`);
  expect(gate).toMatch(/\n {10}test "\$RESULT" = success\n/u);
  expect(gate).not.toContain('continue-on-error');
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

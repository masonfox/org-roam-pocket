/**
 * ci-pipeline spec, "Required checks" (batch 13 adds `e2e`): the CI workflow
 * has a job for each required check name, each named exactly its id, and the
 * README lists the same eight.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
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

it('the e2e job runs the Playwright suite', () => {
  const ci = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const job = /^ {2}e2e:\n([\s\S]*?)(?=^ {2}[a-z0-9-]+:\n|(?![\s\S]))/mu.exec(ci)?.[1] ?? '';
  expect(job).toContain('run: bash scripts/playwright-container.sh run npm run e2e\n');
});

it('spec: a failed e2e run keeps its screenshots and error context', () => {
  const ci = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const job = /^ {2}e2e:\n([\s\S]*?)(?=^ {2}[a-z0-9-]+:\n|(?![\s\S]))/mu.exec(ci)?.[1] ?? '';
  const upload = job.slice(job.indexOf('run npm run e2e\n'));
  expect(upload).toMatch(/if: failure\(\)\n\s+uses: actions\/upload-artifact@[0-9a-f]{40} /u);
  expect(upload).toContain('name: e2e-test-results-${{ github.run_attempt }}\n');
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
  for (const name of ['e2e', 'web-shell']) {
    const job =
      new RegExp(`^ {2}${name}:\\n([\\s\\S]*?)(?=^ {2}[a-z0-9-]+:\\n|(?![\\s\\S]))`, 'mu').exec(
        ci,
      )?.[1] ?? '';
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
  expect(new Set(needs)).toEqual(new Set(jobs.filter((j) => j !== 'publish')));
  expect(job).toContain("if: github.event_name == 'push' && github.ref == 'refs/heads/main'");
  expect(existsSync(join(ROOT, '.github', 'workflows', 'publish.yml'))).toBe(false);
});

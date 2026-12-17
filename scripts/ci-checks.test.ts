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
  expect(job).toContain('npx playwright install --with-deps chromium');
  expect(job).toContain('run: npm run e2e');
});

it('publish runs only after every other job, and only for a push to main', () => {
  const ci = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const jobs = [...ci.matchAll(/^ {2}([a-z0-9-]+):\n {4}name: /gmu)].map((m) => m[1]);
  const job = /^ {2}publish:\n([\s\S]*?)(?=^ {2}[a-z0-9-]+:\n|(?![\s\S]))/mu.exec(ci)?.[1] ?? '';
  const needs =
    /^ {4}needs: \[([^\]]*)\]$/mu
      .exec(job)?.[1]
      .split(',')
      .map((s) => s.trim()) ?? [];
  expect(jobs).toContain('publish');
  expect(new Set(needs)).toEqual(new Set(jobs.filter((j) => j !== 'publish')));
  expect(job).toContain("if: github.event_name == 'push' && github.ref == 'refs/heads/main'");
  expect(existsSync(join(ROOT, '.github', 'workflows', 'publish.yml'))).toBe(false);
});

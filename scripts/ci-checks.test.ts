/**
 * ci-pipeline spec, "Required checks" (batch 13 adds `e2e`): the CI workflow
 * has a job for each required check name, each named exactly its id, and the
 * README lists the same eight.
 */
import { readFileSync } from 'node:fs';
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

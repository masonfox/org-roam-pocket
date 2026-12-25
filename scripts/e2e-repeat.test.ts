/**
 * ci-pipeline spec, "Repeat one e2e test on demand": the inputs are refused or
 * narrowed by scripts/e2e-repeat.mjs, and the workflow can only read.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { imageFrom, summarize, validate } from './e2e-repeat.mjs';

const ROOT = join(import.meta.dirname, '..');
const SCRIPT = join(import.meta.dirname, 'e2e-repeat.mjs');
const read = (...path: string[]) => readFileSync(join(ROOT, ...path), 'utf8');
const spec = 'e2e/date-picker.spec.ts';

describe('validate', () => {
  it('accepts either path form and defaults repeat to 50', () => {
    for (const path of [spec, `apps/web/${spec}`]) {
      expect(validate({ spec: path })).toEqual({
        spec: '/e2e/date-picker\\.spec\\.ts$',
        path: spec,
        repeat: '50',
        pattern: '',
      });
    }
    expect(validate({ spec, repeat: '500' }).repeat).toBe('500');
  });

  it.each([
    '',
    'e2e',
    'e2e/app-harness.ts',
    'e2e/../../../scripts/hygiene.test.ts',
    'apps/web/test/x.spec.ts',
    '/e2e/a.spec.ts',
    'e2e/.hidden.spec.ts',
    'e2e/a.spec.ts --update-snapshots',
    'e2e/a.spec.ts\nimage=x',
  ])('refuses the spec %j', (bad) => {
    expect(() => validate({ spec: bad })).toThrow(/spec must be/u);
  });

  it.each(['0', '501', '-1', '1.5', '1e2', 'ten', ' 5', '05'])('refuses repeat %j', (repeat) => {
    expect(() => validate({ spec, repeat })).toThrow(/repeat must be/u);
  });

  it.each(['refs/pull/1/head', 'pull/1/head', '--upload-pack=x'])('refuses the ref %j', (ref) => {
    expect(() => validate({ spec, ref })).toThrow(/ref must be/u);
  });

  it('matches project and grep as literal text, both at once', () => {
    const { pattern } = validate({ spec, project: 'Pixel 7 Chromium', grep: 'tap (a day)' });
    const re = new RegExp(pattern);
    expect(re.test('date-picker.spec.ts Pixel 7 Chromium a tap (a day) opens')).toBe(true);
    expect(re.test('date-picker.spec.ts iPhone 15 WebKit a tap (a day) opens')).toBe(false);
    expect(re.test('date-picker.spec.ts Pixel 7 Chromium a tap a day opens')).toBe(false);
  });

  it('refuses a line break in the free-text inputs', () => {
    expect(() => validate({ spec, grep: 'a\nimage=x' })).toThrow(/single line/u);
    expect(() => validate({ spec, project: 'a\rb' })).toThrow(/single line/u);
  });
});

it('the script exits 1 with an error annotation and writes no output on bad input', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-repeat-'));
  const out = join(dir, 'out');
  writeFileSync(out, '');
  const run = spawnSync(process.execPath, [SCRIPT, 'validate'], {
    env: { INPUT_SPEC: spec, INPUT_REPEAT: '9999', GITHUB_OUTPUT: out },
    encoding: 'utf8',
  });
  const written = readFileSync(out, 'utf8');
  rmSync(dir, { recursive: true });
  expect(run.status).toBe(1);
  expect(run.stdout).toMatch(/^::error::repeat must be/u);
  expect(written).toBe('');
});

it('prepare refuses a spec that the ref under test does not have', () => {
  const run = spawnSync(process.execPath, [SCRIPT, 'prepare'], {
    cwd: ROOT,
    env: { SPEC_PATH: 'e2e/no-such.spec.ts' },
    encoding: 'utf8',
  });
  expect(run.status).toBe(1);
  expect(run.stdout).toContain('::error::apps/web/e2e/no-such.spec.ts does not exist');
});

it("takes the image from the tested ref's ci.yml, only if digest-pinned", () => {
  expect(imageFrom(read('.github', 'workflows', 'ci.yml'))).toMatch(
    /^mcr\.microsoft\.com\/playwright:v[\d.]+-noble@sha256:[0-9a-f]{64}$/u,
  );
  expect(() => imageFrom('  PLAYWRIGHT_IMAGE: evil/image:latest\n')).toThrow();
});

describe('summarize', () => {
  const run = (status: string) => ({ status });
  it('counts failures per test, across device groups', () => {
    const text = summarize({
      stats: { expected: 3, unexpected: 1, skipped: 1 },
      errors: [],
      suites: [
        {
          title: 'e2e/a.spec.ts',
          suites: [
            {
              title: 'Pixel 7',
              specs: [
                { title: 'opens | closes', tests: [run('expected')] },
                { title: 'opens | closes', tests: [run('unexpected')] },
                { title: 'other', tests: [run('skipped')] },
              ],
            },
          ],
        },
      ],
    });
    expect(text).toContain('## 1 failed / 4 runs (1 skipped or not run)\n');
    expect(text).toContain('| Pixel 7 › opens \\| closes | 1 | 2 |');
    expect(text).not.toContain('other');
  });

  it('shows errors outside tests, such as no match', () => {
    const text = summarize({ stats: {}, errors: [{ message: 'Error: No tests found\nmore' }] });
    expect(text).toContain('## 0 failed / 0 runs');
    expect(text).toContain('- Error: No tests found');
  });

  it('keeps a title or error with line breaks on one line', () => {
    const text = summarize({
      stats: { unexpected: 1 },
      errors: [{ message: 'a\tb' }],
      suites: [{ specs: [{ title: 'two\nlines', tests: [run('unexpected')] }] }],
    });
    expect(text).toContain('- a b\n');
    expect(text).toContain('| two lines | 1 | 1 |');
  });

  it('says so when there is no report', () => {
    expect(summarize(null)).toContain('No result');
  });
});

it('the workflow is manual, read-only, and publishes, pushes and caches nothing', () => {
  const yml = read('.github', 'workflows', 'e2e-repeat.yml').replace(/^\s*#.*$/gmu, '');
  expect(/^on:\n([\s\S]*?)^permissions:/mu.exec(yml)![1]).toMatch(/^ {2}workflow_dispatch:\n/u);
  expect(yml.match(/^ {2}[a-z_]+:$/gmu)).not.toContain('  push:');
  expect(yml.match(/permissions:/gu)).toHaveLength(1);
  expect(yml).toMatch(/^permissions:\n {2}contents: read\n\n/mu);
  expect(yml).not.toMatch(/secrets\.|github\.token|: write|docker (push|login)|git push|\bgh /u);
  expect(yml).not.toMatch(/^\s+cache:|actions\/cache/mu);
  expect(yml.match(/persist-credentials: false/gu)).toHaveLength(2);
  // Inputs never reach a shell through expression expansion.
  for (const block of yml.matchAll(/run: \|\n((?: {10}.*\n)+)/gu)) {
    expect(block[1]).not.toContain('${{');
  }
});

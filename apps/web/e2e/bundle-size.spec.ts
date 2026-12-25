/**
 * theme-families AC13: highlighting adds under 2 KB gz to the entry chunk and
 * all language chunks together are under 30 KB gz. Reads the BUILT dist/ (the
 * e2e job builds first). The entry baseline is the `main-*.js` gz size before
 * slice 3, gzipped with node's zlib as below (main at 3dc6fa0: 174,498 B; Vite's
 * own report says 176.50 kB for the same file, it counts a little differently).
 * The limit and the per-feature allowances: bundle-budget.ts and bundle-allowances/.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { ENTRY_BASELINE_GZ, assertEntryWithinBudget } from './bundle-budget';

const ASSETS = join(fileURLToPath(new URL('..', import.meta.url)), 'dist', 'assets');
const gz = (file: string): number => gzipSync(readFileSync(join(ASSETS, file))).length;
const chunks = (prefix: string): string[] =>
  readdirSync(ASSETS).filter((f) => f.startsWith(`${prefix}-`) && f.endsWith('.js'));

// The legacy-modes chunks: named after their module by the bundler.
const MODES = [
  'commonlisp',
  'scheme',
  'clojure',
  'shell',
  'python',
  'javascript',
  'yaml',
  'css',
  'xml',
];

test('the entry chunk grows by under 2 KB gz', () => {
  const found = chunks('main');
  expect(found).toHaveLength(1);
  const entry = found[0] ?? '';
  const size = gz(entry);
  console.log(`entry ${entry}: ${size} B gz, ${size - ENTRY_BASELINE_GZ} B over the baseline`);
  assertEntryWithinBudget(size);
});

test('all language chunks together are under 30 KB gz', () => {
  let total = 0;
  for (const mode of MODES) {
    const found = chunks(mode);
    expect(found, mode).toHaveLength(1);
    const size = gz(found[0] ?? '');
    console.log(`${mode}: ${size} B gz`);
    total += size;
  }
  for (const f of chunks('engine')) total += gz(f);
  console.log(`languages + tokenizer: ${total} B gz`);
  expect(total).toBeLessThan(30_000);
});

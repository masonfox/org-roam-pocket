// Writes subtree-golden.json: what Emacs does with every case (run by hand
// after a reviewed change to subtree-cases.ts; needs Emacs with org:
// `npx tsx packages/org/test/write-subtree-golden.ts`, or EMACS=/path/to/emacs).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ORACLE_STEPS, SUBTREE_CASES } from './subtree-cases';

const here = fileURLToPath(new URL('./', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'subtree-golden-'));
try {
  const request = join(dir, 'request.json');
  const result = join(dir, 'result.json');
  writeFileSync(request, JSON.stringify({ steps: ORACLE_STEPS, cases: SUBTREE_CASES }));
  execFileSync(
    process.env.EMACS ?? 'emacs',
    ['-Q', '--batch', '-l', `${here}subtree-oracle.el`, request, result],
    { stdio: 'inherit' },
  );
  const golden = JSON.parse(readFileSync(result, 'utf8')) as unknown;
  writeFileSync(`${here}subtree-golden.json`, `${JSON.stringify(golden, null, 2)}\n`);
  console.log('wrote packages/org/test/subtree-golden.json');
} finally {
  rmSync(dir, { recursive: true, force: true });
}

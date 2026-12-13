#!/usr/bin/env node
// Run a stdlib-only Python script with the first interpreter found:
// python3, python, then `uv run --no-project python` (hosts without a system Python).
// Usage: node scripts/run-python.mjs <script.py> [args...]
import { spawnSync } from 'node:child_process';

const candidates = [['python3'], ['python'], ['uv', 'run', '--no-project', '--quiet', 'python']];

function works([cmd, ...pre]) {
  const r = spawnSync(
    cmd,
    [...pre, '-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)'],
    {
      stdio: 'ignore',
    },
  );
  return r.status === 0;
}

const found = candidates.find(works);
if (!found) {
  console.error('run-python: no Python 3 interpreter found (tried python3, python, uv)');
  process.exit(127);
}
const [cmd, ...pre] = found;
const r = spawnSync(cmd, [...pre, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(r.status ?? 1);

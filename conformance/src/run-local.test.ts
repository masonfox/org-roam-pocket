/**
 * Regression test for the local counts-only entry point (conformance/run-local.sh).
 *
 * The script must load the runner's whole module graph (including the
 * @org-roam-pocket/org workspace package) from any cwd. Each case stops at
 * argument validation, after every import has resolved, so no oracle or
 * Docker is needed; a resolution failure would exit 1 with ERR_MODULE_NOT_FOUND.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sidecarDir = fileURLToPath(new URL('../sidecar/', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

function runLocal(cwd: string, script: string, args: string[]) {
  const r = spawnSync('bash', [script, ...args], { cwd, encoding: 'utf8', timeout: 60_000 });
  return { status: r.status, stderr: r.stderr ?? '' };
}

describe('run-local.sh entry point', () => {
  it('loads the runner from a cwd other than the repository root', () => {
    // A relative script path works for every bash on Windows too (Git Bash, WSL).
    const r = runLocal(sidecarDir, '../run-local.sh', ['--no-oracle']);
    expect(r.stderr).not.toContain('ERR_MODULE_NOT_FOUND');
    expect(r.stderr).toContain('--no-oracle needs --db');
    expect(r.status).toBe(2);
  });

  it('resolves a relative --notes-dir against the caller cwd', () => {
    const r = runLocal(repoRoot, 'conformance/run-local.sh', [
      '--notes-dir',
      'fixtures/edge-notes',
      '--no-oracle',
    ]);
    expect(r.stderr).toContain('--no-oracle needs --db');
    const missing = runLocal(sidecarDir, '../run-local.sh', [
      '--notes-dir',
      'fixtures/edge-notes',
      '--no-oracle',
    ]);
    expect(missing.stderr).toContain('--notes-dir is not a directory');
    expect(missing.status).toBe(2);
  });

  it('refuses --details (counts only)', () => {
    const r = runLocal(repoRoot, 'conformance/run-local.sh', ['--details']);
    expect(r.stderr).toContain('--details is not allowed');
    expect(r.status).toBe(2);
  });
});

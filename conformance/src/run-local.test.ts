/**
 * Regression test for the local counts-only entry point (conformance/run-local.sh).
 *
 * The script must load the runner's whole module graph (including the
 * @org-roam-pocket/org workspace package) from any cwd. Each case stops at
 * argument validation, after every import has resolved, so no oracle or
 * Docker is needed; a resolution failure would exit 1 with ERR_MODULE_NOT_FOUND.
 */
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sidecarDir = fileURLToPath(new URL('../sidecar/', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

function runLocal(cwd: string, script: string, args: string[]) {
  const r = spawnSync('bash', [script, ...args], { cwd, encoding: 'utf8', timeout: 60_000 });
  return { status: r.status, stderr: r.stderr ?? '' };
}

/**
 * A copy of the runner's sources in a temporary directory whose node_modules
 * links every installed package except the @org-roam-pocket workspace scope,
 * so the workspace package is reachable only through the tsconfig paths
 * mapping. The real node_modules is never modified: only links to its entries
 * are created, and they are unlinked before the directory is removed.
 */
function withIsolatedLayout(fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'orp-run-local-'));
  const links: string[] = [];
  try {
    const copy = (rel: string) => cpSync(join(repoRoot, rel), join(dir, rel), { recursive: true });
    copy('tsconfig.base.json');
    copy('conformance/run-local.sh');
    copy('conformance/tsconfig.json');
    copy('conformance/package.json'); // "type": "module" for the runner's sources
    mkdirSync(join(dir, 'conformance/src'), { recursive: true });
    for (const f of readdirSync(join(repoRoot, 'conformance/src'))) {
      if (f.endsWith('.ts')) copy(`conformance/src/${f}`);
    }
    copy('packages/org/package.json');
    copy('packages/org/src');
    mkdirSync(join(dir, 'fixtures/edge-notes'), { recursive: true }); // default --notes-dir
    mkdirSync(join(dir, 'node_modules'));
    for (const name of readdirSync(join(repoRoot, 'node_modules'))) {
      if (name.startsWith('.') || name === '@org-roam-pocket') continue;
      const link = join(dir, 'node_modules', name);
      symlinkSync(join(repoRoot, 'node_modules', name), link, 'junction');
      links.push(link);
    }
    fn(dir);
  } finally {
    for (const link of links) unlinkSync(link);
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('run-local.sh entry point', () => {
  it('resolves the workspace package through tsconfig paths, not node_modules', () => {
    withIsolatedLayout((dir) => {
      // Control: plain tsx without --tsconfig cannot find the package here,
      // so this layout really has no reachable workspace link.
      const plain = spawnSync(
        process.execPath,
        [join(dir, 'node_modules/tsx/dist/cli.mjs'), join(dir, 'conformance/src/run.ts')],
        { cwd: dir, encoding: 'utf8', timeout: 60_000 },
      );
      expect(plain.stderr).toContain('ERR_MODULE_NOT_FOUND');
      expect(plain.status).not.toBe(0);

      const r = runLocal(dir, 'conformance/run-local.sh', ['--no-oracle']);
      expect(r.stderr).not.toContain('ERR_MODULE_NOT_FOUND');
      expect(r.stderr).toContain('--no-oracle needs --db');
      expect(r.status).toBe(2);
    });
  });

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

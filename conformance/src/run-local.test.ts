/**
 * Regression test for the local counts-only entry point (conformance/run-local.sh).
 *
 * The script must load the runner's whole module graph (including the
 * @org-roam-pocket/org workspace package) from any cwd. The entry-point cases
 * stop at argument validation, after every import has resolved; the --db case
 * compares a synthetic org-roam.db with --no-oracle. No oracle or Docker is
 * needed; a resolution failure would exit 1 with ERR_MODULE_NOT_FOUND.
 */
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sidecarDir = fileURLToPath(new URL('../sidecar/', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

function runLocal(cwd: string, script: string, args: string[], env?: NodeJS.ProcessEnv) {
  const r = spawnSync('bash', [script, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
    ...(env ? { env } : {}),
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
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

  // Regression (macOS report): spawnSync({ cwd }) keeps the parent's PWD, and
  // bash trusts an inherited $PWD that names the same directory as its cwd, so
  // a plain `pwd` in the script returned the caller's logical path (through a
  // symlink, or a differently cased path on a case-insensitive disk). The
  // runner's entry-point check then compared that path with the real path in
  // import.meta.url, saw no match, and exited 0 without running: empty stderr.
  it('runs when the inherited PWD names the repository through a symlink', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orp-run-local-pwd-'));
    const link = join(dir, 'repo-link');
    try {
      symlinkSync(repoRoot, link, 'junction');
      const r = runLocal(repoRoot, 'conformance/run-local.sh', ['--no-oracle'], {
        ...process.env,
        PWD: link,
      });
      expect(r.stderr).toContain('--no-oracle needs --db');
      expect(r.status).toBe(2);
    } finally {
      unlinkSync(link);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses --details (counts only)', () => {
    const r = runLocal(repoRoot, 'conformance/run-local.sh', ['--details']);
    expect(r.stderr).toContain('--details is not allowed');
    expect(r.status).toBe(2);
  });
});

/** Elisp string literal, as emacsql stores text in org-roam.db. */
const el = (v: string) => `"${v.replace(/[\\"]/g, '\\$&')}"`;

describe('run-local.sh with --db (synthetic org-roam.db)', () => {
  it('exits 0 when the db matches, 1 with counts only when it diverges', () => {
    // Every synthetic value carries this random marker or a random id, so the
    // output can be checked for any of them.
    const mark = randomUUID().replaceAll('-', '').slice(0, 12);
    const [fileId, headingId] = [randomUUID(), randomUUID()];
    const v = {
      file: `n${mark}.org`,
      title: `Title ${mark}`,
      heading: `Heading ${mark}`,
      alias: `Alias ${mark}`,
      tag: `t${mark}`,
      dest: `//h${mark}.example.test/p`,
      type: `x${mark}`,
    };
    const dir = mkdtempSync(join(tmpdir(), 'orp-run-local-db-'));
    try {
      mkdirSync(join(dir, 'notes'));
      mkdirSync(join(dir, 'db'));
      writeFileSync(
        join(dir, 'notes', v.file),
        [
          ':PROPERTIES:',
          `:ID: ${fileId}`,
          `:ROAM_ALIASES: "${v.alias}"`,
          ':END:',
          `#+title: ${v.title}`,
          `#+filetags: :${v.tag}:`,
          '',
          `See [[id:${headingId}][the heading]] and [[https:${v.dest}][web]].`,
          '',
          `* ${v.heading}`,
          ':PROPERTIES:',
          `:ID: ${headingId}`,
          ':END:',
          '',
        ].join('\n'),
      );
      const dbPath = join(dir, 'db', 'roam.db');
      const db = new DatabaseSync(dbPath);
      try {
        db.exec(`
          create table files (file);
          create table nodes (id, file, level, title, olp);
          create table aliases (node_id, alias);
          create table tags (node_id, tag);
          create table links (source, dest, type);`);
        const file = el(`/roam/${v.file}`);
        db.prepare('insert into files values (?)').run(file);
        const node = db.prepare('insert into nodes values (?, ?, ?, ?, null)');
        node.run(el(fileId), file, 0, el(v.title));
        node.run(el(headingId), file, 1, el(v.heading));
        db.prepare('insert into aliases values (?, ?)').run(el(fileId), el(v.alias));
        const tag = db.prepare('insert into tags values (?, ?)');
        tag.run(el(fileId), el(v.tag));
        tag.run(el(headingId), el(v.tag));
        const link = db.prepare('insert into links values (?, ?, ?)');
        link.run(el(fileId), el(headingId), el('id'));
        link.run(el(fileId), el(v.dest), el('https'));
      } finally {
        db.close();
      }

      // Relative paths, resolved by the runner against a cwd other than the
      // repository root. The script path stays a short relative one: Git Bash
      // mounts the temp directory at /tmp, so a path climbing out of it fails.
      const cwd = sidecarDir;
      const rel = (p: string) => relative(cwd, p).replaceAll('\\', '/');
      const args = ['--notes-dir', rel(join(dir, 'notes')), '--db', rel(dbPath), '--no-oracle'];
      const script = '../run-local.sh';
      const secrets = [fileId, headingId, ...Object.values(v), mark];
      const leaks = (out: string) => secrets.filter((x) => out.includes(x));

      const ok = runLocal(cwd, script, args);
      expect(ok.stderr).toBe('');
      expect(ok.stdout).toContain('TOTAL mismatches: 0');
      expect(ok.stdout).toContain('conformance: PASS');
      expect(ok.status).toBe(0);

      const edit = new DatabaseSync(dbPath);
      try {
        edit
          .prepare('update nodes set title = ? where id = ?')
          .run(el(`Other ${mark}`), el(headingId));
        edit
          .prepare('insert into links values (?, ?, ?)')
          .run(el(fileId), el(`//o${mark}.example.test`), el(v.type));
      } finally {
        edit.close();
      }
      const bad = runLocal(cwd, script, args);
      expect(bad.stdout).toMatch(/TOTAL mismatches: [1-9]/);
      expect(bad.stdout).toContain('conformance: FAIL');
      expect(bad.status).toBe(1);
      expect(leaks(bad.stdout + bad.stderr)).toEqual([]);
      expect(leaks(ok.stdout + ok.stderr)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

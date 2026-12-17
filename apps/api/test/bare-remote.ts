/**
 * Test helper: a LOCAL BARE REMOTE built at test time from fixtures/edge-notes
 * in a temporary directory, plus a second clone standing in for Emacs (commits
 * tagged `#desktop:`). No network, no keys, no real notes.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runGit } from '../src/git/exec';

// A path join, not `new URL()`: under jsdom (web tests) URL resolves against http://localhost.
export const FIXTURES = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'edge-notes');
export const BRANCH = 'main';
export const APP_AUTHOR = { name: 'org-roam-pocket test', email: 'pocket@example.com' };
export const EMACS_AUTHOR = { name: 'emacs test', email: 'emacs@example.com' };

const identity = (a: { name: string; email: string }) => ({
  GIT_AUTHOR_NAME: a.name,
  GIT_AUTHOR_EMAIL: a.email,
  GIT_COMMITTER_NAME: a.name,
  GIT_COMMITTER_EMAIL: a.email,
});

/** Runs git and throws with its stderr on failure; returns trimmed stdout. */
export async function git(
  cwd: string,
  args: string[],
  author = EMACS_AUTHOR,
  input?: string,
): Promise<string> {
  const r = await runGit(args, {
    cwd,
    extra: identity(author),
    ...(input === undefined ? {} : { input }),
  });
  if (r.code !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

export interface Remote {
  root: string;
  /** Path of the bare repository (usable as a remote URL). */
  bare: string;
  /** Where the app clone goes (not created yet). */
  appDir: string;
  /** A second clone, acting as Emacs. */
  emacs: Emacs;
  cleanup(): void;
}

export interface Emacs {
  dir: string;
  /** Writes `text` to `path`, commits with a `#desktop:` message and pushes. Returns the commit. */
  commit(path: string, text: string, subject?: string): Promise<string>;
  read(path: string): string;
  pull(): Promise<void>;
  /** Deletes `path`, commits with a `#desktop:` message and pushes. Returns the commit. */
  remove(path: string): Promise<string>;
}

/** Head commit of the bare remote's branch. */
export function remoteHead(r: Remote): Promise<string> {
  return git(r.bare, ['rev-parse', `refs/heads/${BRANCH}`]);
}

/**
 * A fixture remote seeded from `fixtures` (default: fixtures/edge-notes), or
 * from several directories copied in order.
 * `onRoot` is called with the temporary root right after it is created, before
 * anything else can fail, so a caller can register it for cleanup on a signal.
 * When construction throws (including in `onRoot`), the root is removed before
 * the error is rethrown.
 */
export async function makeRemote(
  fixtures: string | readonly string[] = FIXTURES,
  onRoot?: (root: string) => void,
): Promise<Remote> {
  const root = mkdtempSync(join(tmpdir(), 'orp-remote-'));
  try {
    onRoot?.(root);
    return await buildRemote(root, fixtures);
  } catch (err) {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    throw err;
  }
}

async function buildRemote(root: string, fixtures: string | readonly string[]): Promise<Remote> {
  const bare = join(root, 'notes.git');
  const seed = join(root, 'seed');
  await git(root, ['init', '--quiet', '--bare', '--initial-branch', BRANCH, bare]);
  mkdirSync(seed);
  await git(seed, ['init', '--quiet', '--initial-branch', BRANCH]);
  // Several directories are layered in order (the review kit adds journal days).
  for (const dir of typeof fixtures === 'string' ? [fixtures] : fixtures) {
    cpSync(dir, seed, { recursive: true });
  }
  await git(seed, ['add', '--all']);
  await git(seed, ['commit', '--quiet', '-m', '#desktop: seed from fixtures']);
  await git(seed, ['push', '--quiet', bare, `${BRANCH}:${BRANCH}`]);
  rmSync(seed, { recursive: true, force: true });

  const emacsDir = join(root, 'emacs');
  await git(root, ['clone', '--quiet', '--branch', BRANCH, bare, emacsDir]);
  const emacs: Emacs = {
    dir: emacsDir,
    async commit(path, text, subject = `#desktop: UPDATE ${path.split('/').pop()}`) {
      await git(emacsDir, ['pull', '--quiet', '--rebase', 'origin', BRANCH]);
      const abs = join(emacsDir, ...path.split('/'));
      mkdirSync(join(abs, '..'), { recursive: true });
      writeFileSync(abs, text);
      await git(emacsDir, ['add', '--', path]);
      await git(emacsDir, ['commit', '--quiet', '-m', subject]);
      await git(emacsDir, ['push', '--quiet', 'origin', `${BRANCH}:${BRANCH}`]);
      return git(emacsDir, ['rev-parse', 'HEAD']);
    },
    read(path) {
      return readFileSync(join(emacsDir, ...path.split('/')), 'utf8');
    },
    async pull() {
      await git(emacsDir, ['pull', '--quiet', '--rebase', 'origin', BRANCH]);
    },
    async remove(path) {
      await git(emacsDir, ['pull', '--quiet', '--rebase', 'origin', BRANCH]);
      await git(emacsDir, ['rm', '--quiet', '--', path]);
      await git(emacsDir, ['commit', '--quiet', '-m', `#desktop: DELETE ${path.split('/').pop()}`]);
      await git(emacsDir, ['push', '--quiet', 'origin', `${BRANCH}:${BRANCH}`]);
      return git(emacsDir, ['rev-parse', 'HEAD']);
    },
  };
  return {
    root,
    bare,
    appDir: join(root, 'app', 'notes'),
    emacs,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

/** `%an <%ae>|%cn <%ce>|%s` of a commit in the bare remote. */
export async function commitInfo(r: Remote, rev: string) {
  const out = await git(r.bare, [
    'log',
    '-1',
    '--format=%an%x00%ae%x00%cn%x00%ce%x00%s%x00%P',
    rev,
  ]);
  const [an, ae, cn, ce, subject, parents] = out.split('\0');
  return {
    author: `${an} <${ae}>`,
    committer: `${cn} <${ce}>`,
    subject,
    parents: (parents ?? '').split(' '),
  };
}

/** True when `a` is an ancestor of (or equal to) `b` in the bare remote. */
export async function isAncestor(r: Remote, a: string, b: string): Promise<boolean> {
  const res = await runGit(['merge-base', '--is-ancestor', a, b], { cwd: r.bare });
  return res.code === 0;
}

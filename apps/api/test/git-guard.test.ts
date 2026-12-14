/**
 * Task 2.3: the forbidden-flag guard. Unit tests on the argument checker, a
 * scan of the git layer's sources for forbidden flags, and integration-level
 * tests showing a force request is rejected before git runs, leaving the bare
 * remote untouched.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runGit } from '../src/git/exec';
import { assertSafeGitArgs, ForbiddenGitCommandError, splitSubcommand } from '../src/git/guard';
import { NotesRepo } from '../src/git/repo';
import { APP_AUTHOR, BRANCH, git, makeRemote, remoteHead, type Remote } from './bare-remote';

const rejects = (args: string[]) =>
  expect(() => assertSafeGitArgs(args)).toThrow(ForbiddenGitCommandError);
const allows = (args: string[]) => expect(() => assertSafeGitArgs(args)).not.toThrow();

describe('forbidden-flag guard (unit)', () => {
  it.each([
    ['push', '--force', 'origin', 'main'],
    ['push', '-f', 'origin', 'main'],
    ['push', '-uf', 'origin', 'main'],
    ['push', '-fu', 'origin', 'main'],
    ['push', '--force-with-lease', 'origin', 'main'],
    ['push', '--force-with-lease=main:abc', 'origin', 'main'],
    ['push', '--force-if-includes', 'origin', 'main'],
    ['push', '--mirror', 'origin'],
    ['push', '--delete', 'origin', 'main'],
    ['push', '-d', 'origin', 'main'],
    ['push', '--prune', 'origin', 'refs/heads/*:refs/heads/*'],
    ['push', 'origin', '+main'],
    ['push', 'origin', '+refs/heads/main:refs/heads/main'],
    ['push', 'origin', ':refs/heads/main'],
    ['push', 'origin', '--', '+main'],
    ['-c', 'core.x=y', 'push', '--force', 'origin'],
    ['-C', '/some/dir', 'push', '-f'],
  ])('rejects %j', (...args) => rejects(args));

  it.each([
    ['reset', '--hard'],
    ['reset', '--hard', 'HEAD~1'],
    ['reset', '--hard', 'origin/main'],
    ['reset', '--keep', 'origin/main'],
    ['reset', '--soft', 'refs/remotes/origin/main'],
    ['reset', 'origin/main'],
    ['reset', '--merge', '@{upstream}'],
    ['reset', '--mixed', 'main@{u}'],
  ])('rejects %j', (...args) => rejects(args));

  it.each([
    ['push', '--porcelain', 'origin', 'refs/heads/main:refs/heads/main'],
    ['push', '--quiet', 'origin', 'main'],
    ['push', '-o', 'ci.skip', 'origin', 'main'], // -o takes a value: not -f/-d
    ['push', '-ofd', 'origin', 'main'], // the "fd" is -o's value
    ['fetch', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'],
    ['reset', '--keep', '0123456789abcdef0123456789abcdef01234567'],
    ['rebase', 'origin/main'],
    ['merge', '--ff-only', 'origin/main'],
    ['commit', '--file=-'],
    ['log', '--format=%s', '--force-with-lease'], // not a push
  ])('allows %j', (...args) => allows(args));

  it('finds the subcommand after global options', () => {
    expect(splitSubcommand(['-c', 'a=b', '-C', 'dir', '--no-pager', 'push', '-f'])).toEqual({
      sub: 'push',
      rest: ['-f'],
    });
  });
});

describe('git layer sources never ask for force or a hard reset', () => {
  it('no forbidden flag appears in the command-building code', () => {
    const dir = fileURLToPath(new URL('../src/git/', import.meta.url));
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.ts') && n !== 'guard.ts')) {
      const src = readFileSync(`${dir}${f}`, 'utf8');
      for (const bad of [
        "'--force",
        "'-f'",
        "'--hard'",
        "'+refs/",
        '--mirror',
        'force-with-lease',
      ]) {
        expect(src.includes(bad), `${f} contains ${bad}`).toBe(false);
      }
    }
  });
});

describe('force requests are rejected at the git layer (bare remote)', () => {
  let r: Remote;
  beforeEach(async () => {
    r = await makeRemote();
  });
  afterEach(() => r.cleanup());

  /** A repo subclass that tries to issue raw commands through the guarded runner. */
  class RawRepo extends NotesRepo {
    raw(args: string[]) {
      return this.git(args);
    }
  }

  it('a force push of a diverged branch is refused before git runs; the remote head is unchanged', async () => {
    const app = new RawRepo({ dir: r.appDir, remote: r.bare, branch: BRANCH, author: APP_AUTHOR });
    await app.ensureClone();
    // Diverge: Emacs pushes, the app has its own local commit on the old base.
    await r.emacs.commit('maps/sample_topic.org', '#+title: Emacs rewrite\n');
    await git(r.appDir, ['commit', '--quiet', '--allow-empty', '-m', 'local only'], APP_AUTHOR);
    const before = await remoteHead(r);

    for (const args of [
      ['push', '--force', 'origin', `${BRANCH}:${BRANCH}`],
      ['push', '-f', 'origin', BRANCH],
      ['push', '--force-with-lease', 'origin', BRANCH],
      ['push', 'origin', `+${BRANCH}:${BRANCH}`],
      ['reset', '--hard', `origin/${BRANCH}`],
    ]) {
      await expect(app.raw(args)).rejects.toBeInstanceOf(ForbiddenGitCommandError);
    }
    expect(await remoteHead(r)).toBe(before);

    // Control: the same push without force reaches git and is rejected as non-fast-forward.
    const plain = await app.raw(['push', '--porcelain', 'origin', `${BRANCH}:${BRANCH}`]);
    expect(plain.code).not.toBe(0);
    expect(`${plain.stdout}${plain.stderr}`).toMatch(/rejected/);
    expect(await remoteHead(r)).toBe(before);
  });

  it('runGit itself refuses a force push from any caller', async () => {
    await expect(
      runGit(['push', '--force', r.bare, `${BRANCH}:${BRANCH}`], { cwd: r.emacs.dir }),
    ).rejects.toThrow(/forbidden git command: push --force/);
  });
});

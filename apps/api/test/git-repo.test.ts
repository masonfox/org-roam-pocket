/**
 * Task 2.2: the git layer against a LOCAL BARE REMOTE built at test time from
 * fixtures/edge-notes. Covers clone, fetch, commit identity and `#pocket:`
 * message, the serialized write queue, rebase onto a concurrent remote commit
 * with a fast-forward push, push retries, and an unpushed commit surviving a
 * restart.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer, type Socket } from 'node:net';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formatCommitTime, commitMessage, commitTag, finalTrailers } from '../src/git/message';
import {
  assertNotePath,
  classifyFailure,
  GitError,
  isRetryablePushFailure,
  MemoryConflictSink,
  NotesRepo,
  PathError,
  type NotesRepoOptions,
} from '../src/git/repo';
import { GIT_TIMED_OUT, runGit } from '../src/git/exec';
import { SerialQueue } from '../src/git/queue';
import {
  APP_AUTHOR,
  BRANCH,
  commitInfo,
  git,
  isAncestor,
  makeRemote,
  remoteHead,
  type Remote,
} from './bare-remote';

const IDEA = 'permanent/sample_idea.org';
const TOPIC = 'maps/sample_topic.org';
const NOW = new Date(2026, 11, 13, 9, 41); // local time: 2026-12-13 09:41 AM
const SUBJECT = (file: string) => `#pocket: UPDATE ${file} - 2026-12-13 09:41 AM`;

let r: Remote;
beforeEach(async () => {
  r = await makeRemote();
});
afterEach(() => r.cleanup());

function appRepo(extra: Partial<NotesRepoOptions> = {}): NotesRepo {
  return new NotesRepo({
    dir: r.appDir,
    remote: r.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    now: () => NOW,
    ...extra,
  });
}

async function clonedApp(extra: Partial<NotesRepoOptions> = {}) {
  const app = appRepo(extra);
  await app.ensureClone();
  return app;
}

/** A TCP listener that accepts connections and never answers (a stalled remote). */
async function hangingServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}/x.git`,
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        // Give git's HTTP helper (which outlives a killed git on Windows) time
        // to see the reset and exit before the test removes its directories.
        server.close(() => setTimeout(resolve, 500));
      }),
  };
}

const appText = (path: string) => readFileSync(join(r.appDir, ...path.split('/')), 'utf8');
const appended = (path: string, line: string) => `${appText(path)}${line}\n`;

describe('commit message format', () => {
  it('matches the spec example', () => {
    expect(commitMessage(['sample_note.org'], new Date(2026, 11, 13, 9, 41))).toBe(
      '#pocket: UPDATE sample_note.org - 2026-12-13 09:41 AM\n',
    );
  });
  it('uses a 12-hour clock and names every file', () => {
    expect(formatCommitTime(new Date(2026, 0, 2, 0, 5))).toBe('2026-01-02 12:05 AM');
    expect(formatCommitTime(new Date(2026, 0, 2, 12, 0))).toBe('2026-01-02 12:00 PM');
    expect(formatCommitTime(new Date(2026, 0, 2, 23, 59))).toBe('2026-01-02 11:59 PM');
    expect(commitMessage(['maps/a.org', 'b.org'], NOW)).toMatch(
      /^#pocket: UPDATE a\.org, b\.org - /,
    );
  });
  it('spec: Message format: CREATE for a commit that creates a file (Q113), the same names and time', () => {
    expect(
      commitMessage(
        ['permanent/new.org', 'maps/m.org'],
        new Date(2026, 11, 13, 9, 41),
        {},
        'CREATE',
      ),
    ).toBe('#pocket: CREATE new.org, m.org - 2026-12-13 09:41 AM\n');
    // Queue ids stay in the body, whatever the verb (batch 11's replay reads them there).
    expect(commitMessage(['j.org'], NOW, { queueId: 'q1' }, 'CREATE')).toMatch(
      /^#pocket: CREATE j\.org - [^\n]+\n\nPocket-Queue-Id: q1\n$/u,
    );
  });
  it('adds one-line trailers', () => {
    expect(commitMessage(['a.org'], NOW, { device: 'iPhone\nX', queueId: 'q1' })).toBe(
      `${SUBJECT('a.org')}\n\nPocket-Queue-Id: q1\nPocket-Device: iPhone X\n`,
    );
  });
  it('strips Unicode line separators from a trailer value (batch 12 round 1, KD)', () => {
    expect(
      commitMessage(['a.org'], NOW, { device: 'x\u2028Pocket-Action: link\u2029\u0085y' }),
    ).toBe(`${SUBJECT('a.org')}\n\nPocket-Device: x Pocket-Action: link y\n`);
  });
  it('reads only the final trailer block, strictly (batch 12 round 1, KD)', () => {
    const msg = commitMessage(['a.org', 'b.org'], NOW, {
      action: 'link',
      linkPaths: ['a.org', 'maps/b.org'],
    });
    expect(finalTrailers(msg)).toEqual(
      new Map([
        ['Pocket-Action', ['link']],
        ['Pocket-Link-Note', ['a.org']],
        ['Pocket-Link-Moc', ['maps/b.org']],
      ]),
    );
    // A trailer-like line in the body, not in the last paragraph, or a last
    // paragraph with any other line: no trailers.
    expect(finalTrailers('s\n\nPocket-Action: link\n\nprose\n')).toBeNull();
    expect(finalTrailers('s\n\nprose\nPocket-Action: link\n')).toBeNull();
    expect(finalTrailers('Pocket-Action: link\n')).toBeNull();
    // A path that would break a line is not written (that link cannot be undone).
    expect(
      commitMessage(['a.org'], NOW, { action: 'link', linkPaths: ['a\u2028.org', 'b.org'] }),
    ).toBe(`${SUBJECT('a.org')}\n\nPocket-Action: link\n`);
  });
  it('reads the tag of a subject', () => {
    expect(commitTag('#desktop: UPDATE x.org')).toBe('desktop');
    expect(commitTag('plain subject')).toBeNull();
  });
});

describe('note paths and failure causes', () => {
  it.each([
    '../x.org',
    '/abs.org',
    'a/../b.org',
    '.git/x.org',
    'a\\b.org',
    'x.txt',
    '',
    'C:/x.org',
  ])('rejects %j', (p) => expect(() => assertNotePath(p)).toThrow());
  it('accepts a plain relative path', () => expect(() => assertNotePath(IDEA)).not.toThrow());
  it('classifies git stderr', () => {
    expect(classifyFailure(' ! [rejected]        main -> main (fetch first)')).toBe('rejected');
    expect(classifyFailure('git@github.com: Permission denied (publickey).')).toBe(
      'authentication',
    );
    expect(classifyFailure('ssh: Could not resolve host: github.com')).toBe('network');
    expect(classifyFailure("fatal: '/x' does not appear to be a git repository")).toBe(
      'repository unavailable',
    );
  });
  it('kills a git that runs past its time limit and reports a network failure', async () => {
    // hash-object --stdin waits for stdin, which stays open: git hangs until killed.
    // It runs in a folder of its own, deleted (no retries) as soon as runGit
    // resolves: that works only once the killed git has really exited, which
    // runGit waits for (before, this raced the cleanup: EPERM under load).
    const cwd = mkdtempSync(join(tmpdir(), 'orp-remote-kill-'));
    try {
      const started = Date.now();
      const res = await runGit(['hash-object', '--stdin'], {
        cwd,
        timeoutMs: 200,
        keepStdinOpen: true,
      });
      expect(res).toMatchObject({ code: -1, stderr: GIT_TIMED_OUT });
      expect(classifyFailure(res.stderr)).toBe('network');
      expect(Date.now() - started).toBeLessThan(10_000);
      rmSync(cwd, { recursive: true });
      expect(existsSync(cwd)).toBe(false);
    } finally {
      rmSync(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
  it('times out a fetch from a remote that never answers', async () => {
    // git's HTTP helper outlives a killed git and holds its stderr open.
    const server = await hangingServer();
    try {
      const started = Date.now();
      const res = await runGit(['fetch', server.url], { cwd: r.bare, timeoutMs: 1500 });
      expect(res).toMatchObject({ code: -1, stderr: GIT_TIMED_OUT });
      expect(classifyFailure(res.stderr)).toBe('network');
      expect(Date.now() - started).toBeLessThan(8_000);
    } finally {
      await server.close();
    }
  }, 15_000);

  it('retries a non-fast-forward push and a remote ref-update race, not other rejections', () => {
    expect(
      isRetryablePushFailure('!\trefs/heads/main:refs/heads/main\t[rejected] (fetch first)'),
    ).toBe(true);
    expect(
      isRetryablePushFailure(
        '!\trefs/heads/main:refs/heads/main\t[remote rejected] (failed to update ref)',
      ),
    ).toBe(true);
    expect(
      isRetryablePushFailure(
        "error: cannot lock ref 'refs/heads/main': is at abc but expected def\n" +
          '!\trefs/heads/main:refs/heads/main\t[remote rejected] (failed to lock)',
      ),
    ).toBe(true);
    expect(
      isRetryablePushFailure(
        '!\trefs/heads/main:refs/heads/main\t[remote rejected] (pre-receive hook declined)',
      ),
    ).toBe(false);
    expect(isRetryablePushFailure('git@github.com: Permission denied (publickey).')).toBe(false);
  });
});

describe('serial queue', () => {
  it('runs tasks one at a time in order and survives a failing task', async () => {
    const q = new SerialQueue();
    const log: string[] = [];
    const task =
      (name: string, ms: number, fail = false) =>
      () =>
        new Promise<string>((res, rej) => {
          log.push(`start ${name}`);
          setTimeout(() => {
            log.push(`end ${name}`);
            if (fail) rej(new Error(name));
            else res(name);
          }, ms);
        });
    const results = await Promise.allSettled([
      q.run(task('a', 30)),
      q.run(task('b', 5, true)),
      q.run(task('c', 1)),
    ]);
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
    expect(results.map((x) => x.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    expect(q.size).toBe(0);
  });
});

describe('git layer against a local bare remote (fixtures/edge-notes)', () => {
  it('clones the remote on first start and reads the fixture notes', async () => {
    const app = await clonedApp();
    expect(app.cloned).toBe(true);
    expect(await app.head()).toBe(await remoteHead(r));
    expect(appText(IDEA)).toBe(r.emacs.read(IDEA));
    await app.ensureClone(); // idempotent on later starts
  });

  it('leaves no partial clone behind when the clone times out', async () => {
    const server = await hangingServer();
    try {
      const app = appRepo({ remote: server.url, networkTimeoutMs: 1500 });
      await expect(app.ensureClone()).rejects.toThrow('git clone failed');
      expect(app.cloned).toBe(false);
      expect(existsSync(r.appDir)).toBe(false);
      expect(readdirSync(dirname(r.appDir)).filter((n) => n.includes('.clone-'))).toEqual([]);
    } finally {
      await server.close();
    }
  }, 15_000);

  it('refuses to clone over a non-empty directory without downloading anything', async () => {
    mkdirSync(r.appDir, { recursive: true });
    writeFileSync(join(r.appDir, 'stray.txt'), 'left here by hand\n');
    // A remote that never answers: starting the clone would stall past the test timeout.
    const server = await hangingServer();
    try {
      const app = appRepo({ remote: server.url });
      const err: unknown = await app.ensureClone().then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(GitError); // server.ts maps GitError to 502
      expect((err as GitError).failure).toBe('repository unavailable');
      expect(app.lastError?.cause).toBe('repository unavailable');
      expect(app.cloned).toBe(false);
      expect(readFileSync(join(r.appDir, 'stray.txt'), 'utf8')).toBe('left here by hand\n');
      expect(readdirSync(dirname(r.appDir)).filter((n) => n.includes('.clone-'))).toEqual([]);
    } finally {
      await server.close();
    }
  });

  it('commits as the app identity with a #pocket: message and pushes as a fast-forward', async () => {
    const app = await clonedApp();
    const before = await remoteHead(r);
    const res = await app.save(IDEA, appended(IDEA, 'A line from the phone.'), {
      device: 'iPhone',
    });
    expect(res).toMatchObject({ status: 'saved', changed: true });
    const after = await remoteHead(r);
    expect(res.status === 'saved' && res.rev).toBe(after);
    const info = await commitInfo(r, after);
    expect(info.subject).toBe(SUBJECT('sample_idea.org'));
    expect(info.author).toBe(`${APP_AUTHOR.name} <${APP_AUTHOR.email}>`);
    expect(info.committer).toBe(`${APP_AUTHOR.name} <${APP_AUTHOR.email}>`);
    expect(info.parents).toEqual([before]);
    expect(await git(r.bare, ['log', '-1', '--format=%b', after])).toContain(
      'Pocket-Device: iPhone',
    );
    await r.emacs.pull();
    expect(r.emacs.read(IDEA)).toMatch(/A line from the phone\.\n$/);
  });

  it('saving unchanged text makes no commit', async () => {
    const app = await clonedApp();
    const before = await remoteHead(r);
    const res = await app.save(IDEA, appText(IDEA));
    expect(res).toMatchObject({ status: 'saved', changed: false, rev: before });
    expect(await remoteHead(r)).toBe(before);
  });

  it('rebases onto a concurrent remote commit and pushes fast-forward, keeping both commits (bare remote, concurrent remote commit)', async () => {
    const app = await clonedApp();
    const draft = appended(IDEA, 'Phone edit after the last pull.');
    // Emacs pushes a commit to another file after the app's last pull.
    const emacsCommit = await r.emacs.commit(TOPIC, `${r.emacs.read(TOPIC)}- Emacs entry\n`);
    expect(await app.head()).not.toBe(emacsCommit);

    const res = await app.save(IDEA, draft);
    expect(res.status).toBe('saved');
    const head = await remoteHead(r);
    const info = await commitInfo(r, head);
    // Fast-forward: the remote's previous head (Emacs's commit) is the parent.
    expect(info.parents).toEqual([emacsCommit]);
    expect(await isAncestor(r, emacsCommit, head)).toBe(true);
    expect(info.subject).toBe(SUBJECT('sample_idea.org'));
    const subjects = (await git(r.bare, ['log', '--format=%s', '-2', head])).split('\n');
    expect(subjects).toEqual([SUBJECT('sample_idea.org'), '#desktop: UPDATE sample_topic.org']);
    await r.emacs.pull();
    expect(r.emacs.read(TOPIC)).toMatch(/- Emacs entry\n$/);
    expect(r.emacs.read(IDEA)).toMatch(/Phone edit after the last pull\.\n$/);
  });

  it('when the remote moves between rebase and push, fetches, rebases and pushes again', async () => {
    let emacsCommit = '';
    const app = await clonedApp({
      hooks: {
        beforePush: async (attempt) => {
          if (attempt === 0) {
            emacsCommit = await r.emacs.commit(TOPIC, `${r.emacs.read(TOPIC)}- racing entry\n`);
          }
        },
      },
    });
    const res = await app.save(IDEA, appended(IDEA, 'Raced edit.'));
    expect(res.status).toBe('saved');
    const head = await remoteHead(r);
    expect((await commitInfo(r, head)).parents).toEqual([emacsCommit]);
    expect(await app.unpushedCount()).toBe(0);
  });

  it('reports Not synced after three rejected retries and keeps the commit for the next sync', async () => {
    let n = 0;
    const racing = {
      beforePush: async () => {
        n++;
        await r.emacs.commit(TOPIC, `${r.emacs.read(TOPIC)}- race ${n}\n`);
      },
    };
    const app = await clonedApp({ hooks: racing });
    const res = await app.save(IDEA, appended(IDEA, 'Never lands first time.'));
    expect(res).toMatchObject({ status: 'not-synced', cause: 'rejected' });
    expect(n).toBe(4); // first push plus three retries
    expect(await app.unpushedCount()).toBe(1);
    expect(app.lastError?.cause).toBe('rejected');

    const calm = appRepo();
    const synced = await calm.sync();
    expect(synced.status).toBe('synced');
    const head = await remoteHead(r);
    expect((await commitInfo(r, head)).subject).toBe(SUBJECT('sample_idea.org'));
    expect(await calm.unpushedCount()).toBe(0);
  });

  it('serializes two saves that arrive within 100 ms; both appear in history', async () => {
    const app = await clonedApp();
    const [a, b] = await Promise.all([
      app.save(IDEA, appended(IDEA, 'First quick save.')),
      app.save(TOPIC, appended(TOPIC, '- Second quick save')),
    ]);
    expect(a.status).toBe('saved');
    expect(b.status).toBe('saved');
    const subjects = (await git(r.bare, ['log', '--format=%s', '-2', BRANCH])).split('\n');
    expect(subjects).toEqual([SUBJECT('sample_topic.org'), SUBJECT('sample_idea.org')]);
  });

  it('keeps a commit made while the remote is unreachable and pushes it after a restart', async () => {
    const app = await clonedApp();
    const before = await remoteHead(r);
    await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
    const res = await app.save(IDEA, appended(IDEA, 'Written offline.'));
    expect(res).toMatchObject({ status: 'not-synced', cause: 'repository unavailable' });
    expect(await remoteHead(r)).toBe(before);
    expect(await app.unpushedCount()).toBe(1);

    // "Restart": a new instance over the same clone, with the remote back.
    await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);
    const restarted = appRepo();
    await restarted.ensureClone();
    expect(await restarted.sync()).toMatchObject({ status: 'synced' });
    const head = await remoteHead(r);
    expect((await commitInfo(r, head)).parents).toEqual([before]);
    expect(await restarted.unpushedCount()).toBe(0);
  });

  it('read-only (canPush false): a clone one commit ahead keeps its commit and pushes nothing', async () => {
    const writer = await clonedApp();
    const before = await remoteHead(r);
    await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
    expect((await writer.save(IDEA, appended(IDEA, 'Pending.'))).status).toBe('not-synced');
    await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);
    const local = await writer.head();
    const emacsCommit = await r.emacs.commit(TOPIC, `${r.emacs.read(TOPIC)}- remote entry\n`);

    // Startup-style: ensureClone then sync, with writes disabled.
    const ro = appRepo({ canPush: false });
    await ro.ensureClone();
    const res = await ro.sync();
    expect(res).toMatchObject({
      status: 'not-synced',
      rev: local,
      cause: 'read-only',
      message: 'Writes are disabled; local commits are kept.',
    });
    expect(await remoteHead(r)).toBe(emacsCommit);
    expect((await commitInfo(r, emacsCommit)).parents).toEqual([before]);
    expect(await ro.head()).toBe(local);
    expect(await git(r.appDir, ['rev-list', '--count', `${local}..HEAD`])).toBe('0');
    await expect(ro.save(IDEA, 'x\n')).rejects.toThrow(/writes are disabled/);
  });

  it('read-only (canPush false): with nothing unpushed, sync still fast-forwards', async () => {
    const ro = await clonedApp({ canPush: false });
    const emacsCommit = await r.emacs.commit(TOPIC, `${r.emacs.read(TOPIC)}- remote entry\n`);
    expect(await ro.sync()).toMatchObject({ status: 'synced', rev: emacsCommit, changed: true });
  });

  it('sync fast-forwards to remote commits and reports the change', async () => {
    const app = await clonedApp();
    const emacsCommit = await r.emacs.commit('permanent/new_note.org', '#+title: New\n');
    const res = await app.sync();
    expect(res).toMatchObject({ status: 'synced', rev: emacsCommit, changed: true });
    expect(appText('permanent/new_note.org')).toBe('#+title: New\n');
    expect(app.lastPullAt).toEqual(NOW);
  });
});

describe('saves never write through a symlink from the remote', () => {
  /** Emacs replaces `path` (a file or a directory) with a symlink to `target`, pushed. */
  async function pushSymlink(path: string, target: string) {
    const e = r.emacs.dir;
    await r.emacs.pull();
    await git(e, ['rm', '-r', '--quiet', '--cached', '--', path]);
    const blob = await git(e, ['hash-object', '-w', '--stdin'], undefined, target);
    await git(e, ['update-index', '--add', '--cacheinfo', `120000,${blob},${path}`]);
    await git(e, ['commit', '--quiet', '-m', `#desktop: LINK ${path}`]);
    await git(e, ['push', '--quiet', 'origin', `${BRANCH}:${BRANCH}`]);
  }

  // On Windows the clone checks a symlink out as a plain file, which is refused too.
  it('refuses a save when a parent directory became a symlink to an outside directory', async () => {
    const outside = join(r.root, 'outside');
    mkdirSync(outside);
    const app = await clonedApp();
    await pushSymlink('permanent', outside);
    const before = await remoteHead(r);
    await expect(app.save('permanent/escaped.org', 'x\n')).rejects.toBeInstanceOf(PathError);
    expect(readdirSync(outside)).toEqual([]);
    expect(await remoteHead(r)).toBe(before);
  });

  it('captures an unpushed note as a conflict when its directory became a symlink upstream', async () => {
    const outside = join(r.root, 'outside');
    mkdirSync(outside);
    const conflicts = new MemoryConflictSink();
    const app = await clonedApp({ conflicts });
    // An offline save leaves a new note in permanent/ unpushed.
    const NEW = 'permanent/offline_note.org';
    await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
    expect((await app.save(NEW, '#+title: Offline\n')).status).toBe('not-synced');
    await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);
    await pushSymlink('permanent', outside);
    const remote = await remoteHead(r);

    const res = await app.sync();
    expect(res.status).toBe('conflict');
    expect(conflicts.items.find((c) => c.path === NEW)).toMatchObject({
      mine: '#+title: Offline\n',
      theirs: null,
      base: null,
    });
    expect(await app.head()).toBe(remote);
    expect(await remoteHead(r)).toBe(remote);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
    expect(readdirSync(outside)).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')(
    'refuses a save when the note itself became a symlink to an outside file',
    async () => {
      const outside = join(r.root, 'outside');
      mkdirSync(outside);
      const app = await clonedApp();
      await pushSymlink(IDEA, join(outside, 'target.org'));
      await expect(app.save(IDEA, 'x\n')).rejects.toBeInstanceOf(PathError);
      expect(readdirSync(outside)).toEqual([]);
    },
  );
});

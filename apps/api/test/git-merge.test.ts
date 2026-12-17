/**
 * Task 2.4: three-way merge and conflict capture, against a local bare remote
 * built from fixtures/edge-notes. Disjoint edits merge and push; overlapping
 * edits write a conflict capture (configurable directory) and push NOTHING:
 * the bare remote head stays on the other side's commit.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileConflictStore } from '../src/git/conflicts';
import { NotesRepo, REPLAY_NOT_UTF8, SaveError, type NotesRepoOptions } from '../src/git/repo';
import {
  APP_AUTHOR,
  BRANCH,
  commitInfo,
  git,
  makeRemote,
  remoteHead,
  type Remote,
} from './bare-remote';

const IDEA = 'permanent/sample_idea.org';

let r: Remote;
let conflictsDir: string;
let store: FileConflictStore;
beforeEach(async () => {
  r = await makeRemote();
  // A configurable directory outside the clone (production default: /data/conflicts).
  conflictsDir = join(mkdtempSync(join(tmpdir(), 'orp-conflicts-')), 'conflicts');
  store = new FileConflictStore(conflictsDir);
});
afterEach(() => {
  r.cleanup();
  rmSync(join(conflictsDir, '..'), { recursive: true, force: true });
});

async function clonedApp(extra: Partial<NotesRepoOptions> = {}) {
  const app = new NotesRepo({
    dir: r.appDir,
    remote: r.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    conflicts: store,
    ...extra,
  });
  await app.ensureClone();
  return app;
}

/** Replaces the first line matching `re` in `text`. */
function replaceLine(text: string, re: RegExp, line: string): string {
  const lines = text.split('\n');
  const i = lines.findIndex((l) => re.test(l));
  if (i < 0) throw new Error(`no line matches ${re}`);
  lines[i] = line;
  return lines.join('\n');
}

const appText = (path: string) => readFileSync(join(r.appDir, ...path.split('/')), 'utf8');

describe('three-way merge and conflict capture (bare remote)', () => {
  it('disjoint edits to one file merge into one commit and push; no conflict is captured', async () => {
    const app = await clonedApp();
    const baseRev = await app.head();
    const original = appText(IDEA);
    // Emacs edits the header; the phone edits the last line, from the old base.
    const emacsCommit = await r.emacs.commit(
      IDEA,
      replaceLine(original, /^#\+created:/, '#+created: [2026-12-13 Sun 11:00]'),
    );
    const mine = replaceLine(original, /^#\+end_verse$/, '#+end_verse\nAdded on the phone.');

    const res = await app.save(IDEA, mine, { baseRev });
    expect(res.status).toBe('saved');
    const head = await remoteHead(r);
    expect((await commitInfo(r, head)).parents).toEqual([emacsCommit]);
    await r.emacs.pull();
    const merged = r.emacs.read(IDEA);
    expect(merged).toContain('#+created: [2026-12-13 Sun 11:00]');
    expect(merged).toContain('#+end_verse\nAdded on the phone.');
    expect(await store.list()).toEqual([]);
  });

  it('overlapping edits capture a conflict file and DO NOT push (bare remote head unchanged)', async () => {
    const app = await clonedApp();
    const baseRev = await app.head();
    const original = appText(IDEA);
    const theirs = replaceLine(original, /^#\+title:/, '#+title: Sample Idea (Emacs)');
    const emacsCommit = await r.emacs.commit(IDEA, theirs, '#desktop: UPDATE sample_idea.org');
    const mine = replaceLine(original, /^#\+title:/, '#+title: Sample Idea (phone)');

    const res = await app.save(IDEA, mine, { baseRev, device: 'iPhone' });
    expect(res).toMatchObject({ status: 'conflict', path: IDEA });

    // Nothing pushed, nothing committed locally, the work tree holds the remote text.
    expect(await remoteHead(r)).toBe(emacsCommit);
    expect(await app.head()).toBe(emacsCommit);
    expect(await app.unpushedCount()).toBe(0);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
    expect(appText(IDEA)).toBe(theirs);

    // Both full versions (and the base) are kept in the conflicts directory.
    const ids = await store.list();
    expect(ids).toHaveLength(1);
    const id = ids[0]!;
    expect(res.status === 'conflict' && res.conflictId).toBe(id);
    expect(readdirSync(join(conflictsDir, id)).sort()).toEqual([
      'base',
      'meta.json',
      'mine',
      'theirs',
    ]);
    const c = await store.get(id);
    expect(c).toMatchObject({
      path: IDEA,
      base: original,
      mine,
      theirs,
      baseRev,
      theirsRev: emacsCommit,
      theirsSubject: '#desktop: UPDATE sample_idea.org',
      device: 'iPhone',
    });
    if (process.platform !== 'win32') {
      expect(statSync(join(conflictsDir, id, 'mine')).mode & 0o777).toBe(0o600);
    }
  });

  it('a conflict that appears between merge and push is captured and not pushed', async () => {
    let emacsCommit = '';
    const app = await clonedApp({
      hooks: {
        beforePush: async (attempt) => {
          if (attempt === 0) {
            emacsCommit = await r.emacs.commit(
              IDEA,
              replaceLine(r.emacs.read(IDEA), /^#\+title:/, '#+title: Raced in Emacs'),
            );
          }
        },
      },
    });
    const baseRev = await app.head();
    const mine = replaceLine(appText(IDEA), /^#\+title:/, '#+title: Raced on the phone');

    const res = await app.save(IDEA, mine, { baseRev });
    expect(res.status).toBe('conflict');
    expect(await remoteHead(r)).toBe(emacsCommit);
    expect(await app.head()).toBe(emacsCommit);
    expect(await app.unpushedCount()).toBe(0);
    const [id] = await store.list();
    const c = await store.get(id!);
    expect(c?.mine).toBe(mine);
    expect(c?.theirs).toContain('#+title: Raced in Emacs');
  });

  it('sync with an unpushed commit that overlaps the remote: captures it, keeps the other file, pushes no conflict', async () => {
    const TOPIC = 'maps/sample_topic.org';
    const app = await clonedApp();
    const original = appText(IDEA);
    const topic = `${appText(TOPIC)}- Local-only entry\n`;
    // Offline: one local commit touching two files.
    await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
    const mine = replaceLine(original, /^#\+title:/, '#+title: Offline title');
    expect((await app.save(IDEA, mine)).status).toBe('not-synced');
    expect((await app.save(TOPIC, topic)).status).toBe('not-synced');
    expect(await app.unpushedCount()).toBe(2);
    // Meanwhile Emacs changes the same line.
    const theirs = replaceLine(original, /^#\+title:/, '#+title: Emacs title');
    const emacsCommit = await r.emacs.commit(IDEA, theirs);
    await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);

    const res = await app.sync();
    expect(res.status).toBe('conflict');
    const head = await remoteHead(r);
    // The overlapping file was not pushed; the local-only change was, on top of Emacs.
    expect(await git(r.bare, ['show', `${head}:${IDEA}`])).toBe(theirs.trimEnd());
    expect(await git(r.bare, ['show', `${head}:${TOPIC}`])).toBe(topic.trimEnd());
    expect((await commitInfo(r, head)).parents).toEqual([emacsCommit]);
    expect(await app.unpushedCount()).toBe(0);
    const [id] = await store.list();
    expect(await store.get(id!)).toMatchObject({ path: IDEA, mine, theirs, base: original });
  });

  it('a conflict sync keeps the old local commits under a local refs/pocket/backup ref, never pushed', async () => {
    const app = await clonedApp();
    const original = appText(IDEA);
    await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
    const mine = replaceLine(original, /^#\+title:/, '#+title: Offline title');
    expect((await app.save(IDEA, mine)).status).toBe('not-synced');
    const local = await app.head();
    await r.emacs.commit(IDEA, replaceLine(original, /^#\+title:/, '#+title: Emacs title'));
    await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);

    expect((await app.sync()).status).toBe('conflict');
    const refs = (
      await git(r.appDir, ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/pocket/'])
    ).split('\n');
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatch(
      new RegExp(`^refs/pocket/backup/\\d{8}T\\d{6}Z-${local.slice(0, 12)} ${local}$`),
    );
    expect(await git(r.bare, ['ls-remote', r.bare, 'refs/pocket/*'])).toBe('');
  });

  it('sync after a rebase conflict merges a disjoint edit to a second file and captures only the overlapping one', async () => {
    const TOPIC = 'maps/sample_topic.org';
    const app = await clonedApp();
    const idea = appText(IDEA);
    const topic = appText(TOPIC);
    // Offline: two local commits, A (IDEA) and B (TOPIC).
    await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
    const mineA = replaceLine(idea, /^#\+title:/, '#+title: Offline title');
    const mineB = topic.replace(/(listed twice on purpose\)?)/, '$1\n- Local entry');
    expect((await app.save(IDEA, mineA)).status).toBe('not-synced');
    expect((await app.save(TOPIC, mineB)).status).toBe('not-synced');
    // Upstream: an overlapping edit to A and a disjoint edit to B.
    const theirsA = replaceLine(idea, /^#\+title:/, '#+title: Emacs title');
    await r.emacs.commit(IDEA, theirsA);
    const emacsCommit = await r.emacs.commit(
      TOPIC,
      replaceLine(topic, /^#\+created:/, '#+created: [2026-12-14 Mon 08:00]'),
    );
    await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);

    const res = await app.sync();
    expect(res.status).toBe('conflict');
    const ids = await store.list();
    expect(ids).toHaveLength(1);
    expect(await store.get(ids[0]!)).toMatchObject({ path: IDEA, mine: mineA, theirs: theirsA });
    const head = await remoteHead(r);
    expect((await commitInfo(r, head)).parents).toEqual([emacsCommit]);
    expect(await git(r.bare, ['show', `${head}:${IDEA}`])).toBe(theirsA.trimEnd());
    const mergedB = await git(r.bare, ['show', `${head}:${TOPIC}`]);
    expect(mergedB).toContain('#+created: [2026-12-14 Mon 08:00]');
    expect(mergedB).toContain('- Local entry');
    expect(await app.unpushedCount()).toBe(0);
  });

  describe('a save after an offline edit to A that conflicts upstream', () => {
    const TOPIC = 'maps/sample_topic.org';
    async function offlineConflictOnIdea() {
      const app = await clonedApp();
      const idea = appText(IDEA);
      await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
      const mine = replaceLine(idea, /^#\+title:/, '#+title: Offline title');
      expect((await app.save(IDEA, mine)).status).toBe('not-synced');
      await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);
      const emacsCommit = await r.emacs.commit(
        IDEA,
        replaceLine(idea, /^#\+title:/, '#+title: Emacs title'),
      );
      return { app, mine, emacsCommit };
    }

    it('saving B is saved and names the capture of A in otherConflictIds', async () => {
      const { app, mine } = await offlineConflictOnIdea();
      const res = await app.save(TOPIC, `${appText(TOPIC)}\n- Saved on the phone\n`);
      expect(res.status).toBe('saved');
      const ids = await store.list();
      expect(ids).toHaveLength(1);
      expect(res).toMatchObject({ otherConflictIds: ids });
      expect(await store.get(ids[0]!)).toMatchObject({ path: IDEA, mine });
      expect(await git(r.bare, ['show', `${await remoteHead(r)}:${TOPIC}`])).toContain(
        '- Saved on the phone',
      );
    });

    it('saving A itself captures the saved text as a conflict and commits nothing', async () => {
      const { app, mine, emacsCommit } = await offlineConflictOnIdea();
      const text = replaceLine(appText(IDEA), /^#\+title:/, '#+title: X');
      const res = await app.save(IDEA, text, { device: 'iPhone' });
      const ids = await store.list();
      expect(ids).toHaveLength(2);
      expect(res).toMatchObject({ status: 'conflict', path: IDEA });
      if (res.status !== 'conflict') throw new Error('expected a conflict');
      const earlier = ids.find((id) => id !== res.conflictId)!;
      expect(res.otherConflictIds).toEqual([earlier]);
      expect(await store.get(earlier)).toMatchObject({ path: IDEA, mine });
      expect(await store.get(res.conflictId)).toMatchObject({
        path: IDEA,
        mine: text,
        theirs: r.emacs.read(IDEA),
        device: 'iPhone',
      });
      expect(await remoteHead(r)).toBe(emacsCommit);
      expect(await app.head()).toBe(emacsCommit);
    });

    it('a save of A that conflicts against its baseRev also names a pulled conflict on B', async () => {
      const app = await clonedApp();
      const baseRev = await app.head();
      const idea = appText(IDEA);
      const topic = appText(TOPIC);
      // Offline: an edit to B that will conflict upstream.
      await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
      const mineB = replaceLine(topic, /^#\+title:/, '#+title: Offline topic');
      expect((await app.save(TOPIC, mineB)).status).toBe('not-synced');
      await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);
      // Upstream: overlapping edits to B and to A.
      await r.emacs.commit(TOPIC, replaceLine(topic, /^#\+title:/, '#+title: Emacs topic'));
      const emacsCommit = await r.emacs.commit(
        IDEA,
        replaceLine(idea, /^#\+title:/, '#+title: Emacs title'),
      );

      const text = replaceLine(idea, /^#\+title:/, '#+title: Phone title');
      const res = await app.save(IDEA, text, { baseRev });
      expect(res).toMatchObject({ status: 'conflict', path: IDEA });
      if (res.status !== 'conflict') throw new Error('expected a conflict');
      const ids = await store.list();
      expect(ids).toHaveLength(2);
      const pulledB = ids.find((id) => id !== res.conflictId)!;
      expect(await store.get(pulledB)).toMatchObject({ path: TOPIC, mine: mineB });
      expect(await store.get(res.conflictId)).toMatchObject({ path: IDEA, mine: text });
      expect(res.otherConflictIds).toEqual([pulledB]);
      expect(await remoteHead(r)).toBe(emacsCommit);
    });

    it('a save with no pending conflicts carries no otherConflictIds', async () => {
      const app = await clonedApp();
      const res = await app.save(IDEA, `${appText(IDEA)}tail\n`);
      expect(res.status).toBe('saved');
      expect('otherConflictIds' in res).toBe(false);
    });
  });

  it('a stale save of a note deleted upstream is a conflict and does not re-create it', async () => {
    const app = await clonedApp();
    const baseRev = await app.head();
    const mine = `${appText(IDEA)}Edited on the phone.\n`;
    await r.emacs.pull();
    await git(r.emacs.dir, ['rm', '--quiet', '--', IDEA]);
    await git(r.emacs.dir, ['commit', '--quiet', '-m', '#desktop: DELETE sample_idea.org']);
    await git(r.emacs.dir, ['push', '--quiet', 'origin', `${BRANCH}:${BRANCH}`]);
    const emacsCommit = await remoteHead(r);

    const res = await app.save(IDEA, mine, { baseRev });
    expect(res).toMatchObject({ status: 'conflict', path: IDEA });
    expect(await remoteHead(r)).toBe(emacsCommit);
    expect(await git(r.bare, ['ls-tree', '--name-only', emacsCommit, '--', IDEA])).toBe('');
    const [id] = await store.list();
    expect((await store.get(id!))?.theirs).toBeNull();
  });

  it('an unchanged remote file takes the user text without merging', async () => {
    const app = await clonedApp();
    const baseRev = await app.head();
    const mine = `${appText(IDEA)}tail\n`;
    expect(await app.save(IDEA, mine, { baseRev })).toMatchObject({ status: 'saved' });
    expect(await store.list()).toEqual([]);
  });

  it('rejects an unknown or malformed base revision', async () => {
    const app = await clonedApp();
    await expect(app.save(IDEA, 'x\n', { baseRev: 'HEAD~1' })).rejects.toBeInstanceOf(SaveError);
    await expect(app.save(IDEA, 'x\n', { baseRev: 'f'.repeat(40) })).rejects.toBeInstanceOf(
      SaveError,
    );
  });

  it('mergeText merges disjoint hunks and reports overlapping ones', async () => {
    const app = await clonedApp();
    const base = 'a\nb\nc\nd\ne\nf\ng\n';
    expect(await app.mergeText(base, 'A\nb\nc\nd\ne\nf\ng\n', 'a\nb\nc\nd\ne\nf\nG\n')).toBe(
      'A\nb\nc\nd\ne\nf\nG\n',
    );
    expect(await app.mergeText(base, 'X\nb\nc\nd\ne\nf\ng\n', 'Y\nb\nc\nd\ne\nf\ng\n')).toBeNull();
  });

  it('the conflict store ignores ids that are not its own', async () => {
    expect(await store.get('../etc')).toBeNull();
    await store.remove('../etc');
    expect(existsSync(conflictsDir)).toBe(false);
  });
});

describe('replay byte safety (round 3, HA)', () => {
  const TOPIC = 'maps/sample_topic.org';
  /** Emacs commits `bytes` as they are (a Buffer through the same commit helper). */
  const commitBytes = (path: string, bytes: Buffer) =>
    r.emacs.commit(path, bytes as unknown as string);
  /** The exact bytes of `rev:path` in the repository at `dir`. */
  const bytesAt = (dir: string, rev: string, path: string): Buffer =>
    execFileSync('git', ['-C', dir, 'cat-file', 'blob', `${rev}:${path}`]);
  /** True when `rev:path` holds U+FFFD (a lossy decoding written back). */
  const anyFffd = (dir: string, rev: string, path: string) =>
    bytesAt(dir, rev, path).includes(Buffer.from('\uFFFD', 'utf8'));

  /** A local unpushed save near the top, then Emacs adds a Latin-1 "é" at the end. */
  async function diverged(extraConflict: boolean) {
    const app = await clonedApp();
    const idea = appText(IDEA);
    const topic = appText(TOPIC);
    await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
    const mine = replaceLine(idea, /^#\+title:/, '#+title: Offline title');
    expect((await app.save(IDEA, mine)).status).toBe('not-synced');
    if (extraConflict) {
      const mineB = replaceLine(topic, /^#\+title:/, '#+title: Offline topic');
      expect((await app.save(TOPIC, mineB)).status).toBe('not-synced');
      await r.emacs.commit(TOPIC, replaceLine(topic, /^#\+title:/, '#+title: Emacs topic'));
    }
    const local = await app.head();
    const theirs = Buffer.concat([
      Buffer.from(idea, 'utf8'),
      Buffer.from([0x43, 0x61, 0x66, 0xe9, 0x0a]),
    ]);
    const emacsCommit = await commitBytes(IDEA, theirs);
    await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);
    return { app, idea, local, theirs, emacsCommit };
  }

  async function nothingCorrupted(d: Awaited<ReturnType<typeof diverged>>) {
    // Nothing holds U+FFFD: not the clone's HEAD, not the remote.
    expect(anyFffd(r.appDir, 'HEAD', IDEA)).toBe(false);
    expect(anyFffd(r.bare, await remoteHead(r), IDEA)).toBe(false);
    // The remote keeps Emacs's commit and its raw bytes.
    expect(await remoteHead(r)).toBe(d.emacsCommit);
    expect(bytesAt(r.bare, d.emacsCommit, IDEA).equals(d.theirs)).toBe(true);
    // HEAD is still the local commit, untouched.
    expect(await d.app.head()).toBe(d.local);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
  }

  it('sync with a local unpushed save and a remote Latin-1 byte elsewhere: not synced, nothing rewritten', async () => {
    const d = await diverged(true);
    const res = await d.app.sync();
    await nothingCorrupted(d);
    expect(res).toMatchObject({ status: 'not-synced', message: REPLAY_NOT_UTF8 });
  });

  it('the next save after it: refused as not UTF-8, the local commit kept', async () => {
    const d = await diverged(true);
    const res = await d.app.save(
      IDEA,
      `${replaceLine(d.idea, /^#\+title:/, '#+title: Offline title')}More\n`,
      {
        baseRev: d.local,
      },
    );
    await nothingCorrupted(d);
    expect(res).toMatchObject({ status: 'not-utf8', path: IDEA });
  });

  it('without another conflict too (git rebases the bytes itself)', async () => {
    const d = await diverged(false);
    // Rebased by git byte for byte: never decoded and rewritten.
    expect((await d.app.sync()).status).toBe('synced');
    const head = await remoteHead(r);
    expect(anyFffd(r.bare, head, IDEA)).toBe(false);
    expect(bytesAt(r.bare, head, IDEA).includes(Buffer.from([0x66, 0xe9, 0x0a]))).toBe(true);
    expect(bytesAt(r.bare, head, IDEA).includes(Buffer.from('#+title: Offline title'))).toBe(true);
  });
});

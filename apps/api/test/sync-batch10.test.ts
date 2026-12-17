/**
 * Batch 10 on the server: the sync rebuilt beside the branch (Q93) and its
 * kill test, conflict resolutions (task 10.2), sync details and the periodic
 * pull (10.3, 10.4), a failing remote, and the blocked server serving its
 * notes read-only (Q94). Real git against local bare remotes only.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WriteAccess } from '../src/config';
import { FileConflictStore } from '../src/git/conflicts';
import { MemoryConflictSink, NotesRepo, REPLAY_REF } from '../src/git/repo';
import { ServedIndex } from '../src/notes';
import { FtsStore } from '../src/search/store';
import { buildApp, refreshIndex, startup } from '../src/server';
import { APP_AUTHOR, BRANCH, git, makeRemote, remoteHead, type Remote } from './bare-remote';

const IDEA = 'permanent/sample_idea.org';
const TOPIC = 'maps/sample_topic.org';
const WRITES_ON: WriteAccess = { enabled: true, keyFile: '/run/secrets/notes_deploy_key' };

let r: Remote;
let apps: FastifyInstance[] = [];

beforeEach(async () => {
  r = await makeRemote();
});
afterEach(async () => {
  for (const a of apps) await a.close();
  apps = [];
  r.cleanup();
});

function newRepo(extra: Partial<ConstructorParameters<typeof NotesRepo>[0]> = {}) {
  return new NotesRepo({
    dir: r.appDir,
    remote: r.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    canPush: true,
    ...extra,
  });
}

async function serve(repo: NotesRepo, writes: WriteAccess = WRITES_ON, index = new ServedIndex()) {
  await repo.ensureClone();
  await refreshIndex(repo, index).catch(() => undefined);
  const app = buildApp({ repo, index, writes });
  await app.ready();
  apps.push(app);
  return { app, index };
}

const appText = (path: string) => readFileSync(join(r.appDir, ...path.split('/')), 'utf8');
const blobAt = (rev: string, path: string) => git(r.bare, ['show', `${rev}:${path}`]);

/** A save committed while the remote cannot be reached: it stays local (Not synced). */
async function unpushedSave(repo: NotesRepo, path: string, text: string) {
  await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
  const res = await repo.save(path, text);
  await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);
  expect(res.status).toBe('not-synced');
}

const noMarkers = () =>
  ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD'].every(
    (m) => !existsSync(join(r.appDir, '.git', m)),
  );

describe('Q93: unpushed saves are rebuilt beside the branch, never with git rebase', () => {
  it('replays a local commit onto a moved remote: message and author kept, both commits in history, no rebase state', async () => {
    const repo = newRepo();
    await repo.ensureClone();
    const mine = `${appText(IDEA)}- typed offline\n`;
    await unpushedSave(repo, IDEA, mine);
    const localSubject = await git(r.appDir, ['log', '-1', '--format=%s%x00%an']);
    const emacs = await r.emacs.commit(TOPIC, `${r.emacs.read(TOPIC)}- Emacs entry\n`);
    const res = await repo.sync();
    expect(res.status).toBe('synced');
    const head = await remoteHead(r);
    expect(await git(r.bare, ['log', '-1', '--format=%s%x00%an', head])).toBe(localSubject);
    expect(await git(r.bare, ['rev-parse', `${head}^`])).toBe(emacs);
    expect(await blobAt(head, IDEA)).toBe(mine.trimEnd());
    expect(noMarkers()).toBe(true);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
    expect(await git(r.appDir, ['for-each-ref', REPLAY_REF])).toBe('');
  });

  it('a local commit already on top of the remote is not rebuilt (same commit pushed)', async () => {
    const repo = newRepo();
    await repo.ensureClone();
    await unpushedSave(repo, IDEA, `${appText(IDEA)}- typed offline\n`);
    const local = await git(r.appDir, ['rev-parse', 'HEAD']);
    await repo.sync();
    expect(await remoteHead(r)).toBe(local);
  });

  for (const step of ['rebuilt', 'worktree', 'moved'] as const) {
    it(`kill test: interrupted ${step === 'rebuilt' ? 'after the rebuild' : step === 'worktree' ? 'after the work tree switched, before the ref update' : 'after the ref update, before the push'}: startup recovery ends clean and no save is lost`, async () => {
      const first = newRepo();
      await first.ensureClone();
      const mine = `${appText(IDEA)}- typed offline before the kill\n`;
      await unpushedSave(first, IDEA, mine);
      const theirs = `${r.emacs.read(TOPIC)}- Emacs entry before the kill\n`;
      await r.emacs.commit(TOPIC, theirs);
      const killed = newRepo({
        hooks: {
          syncStep: async (s) => {
            if (s === step) throw new Error(`killed at ${s}`);
          },
        },
      });
      await expect(killed.sync()).rejects.toThrow(`killed at ${step}`);
      expect(noMarkers()).toBe(true);
      // Restart: a new process on the same clone, through the startup path.
      const restarted = newRepo();
      const index = new ServedIndex();
      await startup(restarted, index, () => undefined);
      expect(restarted.worktreeBlocked).toBe(false);
      expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
      expect(noMarkers()).toBe(true);
      expect(await restarted.unpushedCount()).toBe(0);
      const head = await remoteHead(r);
      expect(await blobAt(head, IDEA)).toBe(mine.trimEnd());
      expect(await blobAt(head, TOPIC)).toBe(theirs.trimEnd());
      expect(await git(r.appDir, ['rev-parse', 'HEAD'])).toBe(head);
      expect(index.rev).toBe(head);
      // The save is one commit on the remote, not two.
      const saves = await git(r.bare, ['log', '--format=%s', '--grep=^#pocket:', head]);
      expect(saves.split('\n').filter(Boolean)).toHaveLength(1);
    });
  }

  it('the manual-abort case is gone: a kill mid-move never leaves an operation in progress for a person', async () => {
    const first = newRepo();
    await first.ensureClone();
    await unpushedSave(first, IDEA, `${appText(IDEA)}- typed\n`);
    await r.emacs.commit(TOPIC, `${r.emacs.read(TOPIC)}- Emacs\n`);
    const killed = newRepo({
      hooks: {
        syncStep: async (s) => {
          if (s === 'worktree') throw new Error('killed');
        },
      },
    });
    await expect(killed.sync()).rejects.toThrow('killed');
    const restarted = newRepo();
    await restarted.ensureClone();
    expect(restarted.blockReason).toBeNull();
  });
});

describe('conflict resolution routes (task 10.2)', () => {
  async function conflicted() {
    const repo = newRepo({ conflicts: new MemoryConflictSink() });
    const { app, index } = await serve(repo);
    const base = await git(r.appDir, ['rev-parse', 'HEAD']);
    const original = appText(IDEA);
    const theirs = original.replace('An idea that', 'An Emacs idea that');
    expect(theirs).not.toBe(original);
    await r.emacs.commit(IDEA, theirs, '#desktop: UPDATE sample_idea.org');
    const mine = original.replace('An idea that', 'A phone idea that');
    const id = index.snapshot().nodes.find((n) => n.file === IDEA && n.level === 0)?.id ?? '';
    const res = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/save`,
      payload: { text: mine, baseRev: base, device: 'iPhone' },
    });
    expect(res.statusCode).toBe(409);
    const conflictId = res.json().conflictId as string;
    return { app, repo, index, id, conflictId, mine, theirs, original, base };
  }

  it('round 1, JE: discard and resolve are refused while writes are disabled or the checkout is blocked; the record stays', async () => {
    const c = await conflicted();
    const one = (
      await c.app.inject({ method: 'GET', url: `/api/conflicts/${c.conflictId}` })
    ).json();
    const discard = { path: IDEA, theirsRev: one.theirsRev };
    const resolve = {
      text: c.mine,
      theirsRev: one.theirsRev,
      kind: 'mine',
      conflictId: c.conflictId,
    };
    const disabled = buildApp({
      repo: c.repo,
      index: c.index,
      writes: {
        enabled: false,
        reason: 'no deploy key',
        message: 'Writes disabled: no deploy key',
      },
    });
    await disabled.ready();
    apps.push(disabled);
    const head = await remoteHead(r);
    const d = await disabled.inject({
      method: 'POST',
      url: `/api/conflicts/${c.conflictId}/discard`,
      payload: discard,
    });
    expect(d.statusCode).toBe(403);
    const k = await disabled.inject({
      method: 'POST',
      url: `/api/notes/${c.id}/resolve`,
      payload: resolve,
    });
    expect(k.statusCode).toBe(403);
    // Blocked (Q94): a change in no commit.
    writeFileSync(join(r.appDir, 'permanent', 'stray.org'), '#+title: Stray words\n');
    await c.app.inject({ method: 'POST', url: '/api/sync' });
    expect(c.repo.worktreeBlocked).toBe(true);
    const b = await c.app.inject({
      method: 'POST',
      url: `/api/conflicts/${c.conflictId}/discard`,
      payload: discard,
    });
    expect(b.statusCode).toBe(503);
    expect(b.json().error).toBe('blocked');
    const list = (await c.app.inject({ method: 'GET', url: '/api/conflicts' })).json().conflicts;
    expect(list.map((x: { id: string }) => x.id)).toEqual([c.conflictId]);
    expect(await remoteHead(r)).toBe(head);
  });

  it('round 1, JE: a resolution or discard naming another note or version is refused; that record stays', async () => {
    const c = await conflicted();
    // A second record, on another note.
    const topic = appText(TOPIC);
    await r.emacs.commit(TOPIC, topic.replace('#+title:', '#+title: Emacs'));
    const t = await c.app.inject({
      method: 'POST',
      url: `/api/notes/${c.index.snapshot().nodes.find((n) => n.file === TOPIC && n.level === 0)!.id}/save`,
      payload: { text: topic.replace('#+title:', '#+title: Phone'), baseRev: c.base },
    });
    expect(t.statusCode).toBe(409);
    const other = t.json().conflictId as string;
    const one = (
      await c.app.inject({ method: 'GET', url: `/api/conflicts/${c.conflictId}` })
    ).json();
    const head = await remoteHead(r);
    // Note A's resolution naming B's record: refused before anything is written.
    const res = await c.app.inject({
      method: 'POST',
      url: `/api/notes/${c.id}/resolve`,
      payload: { text: c.mine, theirsRev: one.theirsRev, kind: 'mine', conflictId: other },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('conflict mismatch');
    expect(await remoteHead(r)).toBe(head);
    // A discard of B with A's path, or of A against a revision before its own.
    const wrongPath = await c.app.inject({
      method: 'POST',
      url: `/api/conflicts/${other}/discard`,
      payload: { path: IDEA, theirsRev: one.theirsRev },
    });
    expect(wrongPath.statusCode).toBe(400);
    const older = await c.app.inject({
      method: 'POST',
      url: `/api/conflicts/${c.conflictId}/discard`,
      payload: { path: IDEA, theirsRev: c.base },
    });
    expect(older.statusCode).toBe(400);
    const ids = (await c.app.inject({ method: 'GET', url: '/api/conflicts' })).json().conflicts;
    expect(ids.map((x: { id: string }) => x.id).sort()).toEqual([c.conflictId, other].sort());
  });

  it('GET /api/conflicts lists it; GET /api/conflicts/:id gives both versions, the note and the other commit', async () => {
    const { app, conflictId, mine, theirs, id } = await conflicted();
    const list = (await app.inject({ method: 'GET', url: '/api/conflicts' })).json();
    expect(list.conflicts.map((c: { id: string }) => c.id)).toEqual([conflictId]);
    const one = (await app.inject({ method: 'GET', url: `/api/conflicts/${conflictId}` })).json();
    expect(one).toMatchObject({ path: IDEA, noteId: id, mine, theirs });
    expect(one.theirsSubject).toBe('#desktop: UPDATE sample_idea.org');
    expect((await app.inject({ method: 'GET', url: '/api/conflicts/nope' })).statusCode).toBe(404);
  });

  it('Keep mine: one #pocket: commit with exactly my bytes on top of the latest remote; the record goes', async () => {
    const { app, conflictId, mine, id } = await conflicted();
    const one = (await app.inject({ method: 'GET', url: `/api/conflicts/${conflictId}` })).json();
    const res = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/resolve`,
      payload: { text: mine, theirsRev: one.theirsRev, kind: 'mine', conflictId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'resolved', changed: true });
    const head = await remoteHead(r);
    expect(await git(r.bare, ['log', '-1', '--format=%s', head])).toMatch(
      /^#pocket: UPDATE sample_idea\.org - /,
    );
    expect(await git(r.bare, ['show', `${head}:${IDEA}`])).toBe(mine.trimEnd());
    expect((await app.inject({ method: 'GET', url: '/api/conflicts' })).json().conflicts).toEqual(
      [],
    );
  });

  it('a resolution overtaken by a newer remote change is a conflict again, never merged (even a disjoint change)', async () => {
    const { app, conflictId, mine, id } = await conflicted();
    const one = (await app.inject({ method: 'GET', url: `/api/conflicts/${conflictId}` })).json();
    const before = await r.emacs.commit(IDEA, `${r.emacs.read(IDEA)}- a line far below\n`);
    const res = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/resolve`,
      payload: { text: mine, theirsRev: one.theirsRev, kind: 'mine', conflictId },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('conflict');
    expect(await remoteHead(r)).toBe(before);
    // The replacement holds the choice; the record it replaced is retired (round 1, JF).
    const ids = (await app.inject({ method: 'GET', url: '/api/conflicts' })).json().conflicts;
    expect(ids.map((c: { id: string }) => c.id)).toEqual([res.json().conflictId]);
  });

  it('round 2, MB: a device that never saw the 409 reaches the replacement through the id it still names', async () => {
    const { app, conflictId, id, original } = await conflicted();
    const one = (await app.inject({ method: 'GET', url: `/api/conflicts/${conflictId}` })).json();
    await r.emacs.commit(IDEA, `${r.emacs.read(IDEA)}- a line far below\n`);
    const merged = original.replace('An idea that', 'A merged idea that');
    const lost = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/resolve`,
      payload: { text: merged, theirsRev: one.theirsRev, kind: 'merged', conflictId },
    });
    expect(lost.statusCode).toBe(409);
    const second = lost.json().conflictId as string;
    // The response is lost: the device asks for the old id again.
    const again = await app.inject({ method: 'GET', url: `/api/conflicts/${conflictId}` });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ id: second, mine: merged });
  });

  it('round 1, JF: a resolution whose push is rejected by a newer Emacs edit is Conflict again; resolving the replacement leaves no conflict after a restart', async () => {
    const store = join(r.root, 'conflicts');
    let armed = false;
    let emacsTip = '';
    let theirs2 = '';
    const repo = newRepo({
      conflicts: new FileConflictStore(store),
      hooks: {
        beforePush: async () => {
          if (!armed) return;
          armed = false;
          theirs2 = `${r.emacs.read(IDEA)}- Emacs again, during the push\n`;
          emacsTip = await r.emacs.commit(IDEA, theirs2);
        },
      },
    });
    const { app, index } = await serve(repo);
    const base = await git(r.appDir, ['rev-parse', 'HEAD']);
    const original = appText(IDEA);
    await r.emacs.commit(IDEA, original.replace('An idea that', 'An Emacs idea that'));
    const id = index.snapshot().nodes.find((n) => n.file === IDEA && n.level === 0)!.id;
    const saved = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/save`,
      payload: { text: original.replace('An idea that', 'A phone idea that'), baseRev: base },
    });
    expect(saved.statusCode).toBe(409);
    const first = saved.json().conflictId as string;
    const one = (await app.inject({ method: 'GET', url: `/api/conflicts/${first}` })).json();
    // Merge by hand, then Emacs pushes the same note while ours is on its way.
    const merged = original.replace('An idea that', 'A phone and Emacs idea that');
    armed = true;
    const res = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/resolve`,
      payload: { text: merged, theirsRev: one.theirsRev, kind: 'merged', conflictId: first },
    });
    expect(res.statusCode).toBe(409);
    expect(armed).toBe(false);
    // The new remote tip is untouched, and the replacement holds both exact versions.
    expect(await remoteHead(r)).toBe(emacsTip);
    expect(await blobAt(emacsTip, IDEA)).toBe(theirs2.trimEnd());
    const second = res.json().conflictId as string;
    const two = (await app.inject({ method: 'GET', url: `/api/conflicts/${second}` })).json();
    expect(two.mine).toBe(merged);
    expect(two.theirs).toBe(theirs2);
    const list = (await app.inject({ method: 'GET', url: '/api/conflicts' })).json().conflicts;
    expect(list.map((c: { id: string }) => c.id)).toEqual([second]);
    // Resolve the replacement; after a restart (a new server on the same store) nothing is open.
    const done = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/resolve`,
      payload: { text: merged, theirsRev: two.theirsRev, kind: 'merged', conflictId: second },
    });
    expect(done.statusCode).toBe(200);
    const again = await serve(newRepo({ conflicts: new FileConflictStore(store) }));
    expect((await again.app.inject({ method: 'GET', url: '/api/conflicts' })).json()).toEqual({
      conflicts: [],
    });
  });

  it('round 2, MC: an edit/edit record whose note is deleted upstream after capture is a deletion conflict at the current revision; Restore mine writes exactly mine', async () => {
    const { app, conflictId, mine } = await conflicted();
    await r.emacs.pull();
    await git(r.emacs.dir, ['rm', '--quiet', '--', IDEA]);
    await git(r.emacs.dir, ['commit', '--quiet', '-m', '#desktop: DELETE sample_idea.org']);
    await git(r.emacs.dir, ['push', '--quiet', 'origin', `${BRANCH}:${BRANCH}`]);
    const deleted = await remoteHead(r);
    await app.inject({ method: 'POST', url: '/api/sync', payload: { push: false } });
    const one = (await app.inject({ method: 'GET', url: `/api/conflicts/${conflictId}` })).json();
    expect(one).toMatchObject({ deleted: true, theirs: null, theirsRev: deleted, mine });
    const res = await app.inject({
      method: 'POST',
      url: `/api/conflicts/${conflictId}/restore`,
      payload: { text: mine, theirsRev: one.theirsRev },
    });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect(await git(r.bare, ['rev-parse', `${head}^`])).toBe(deleted);
    expect(await blobAt(head, IDEA)).toBe(mine.trimEnd());
  });

  it('Merge by hand: text still holding a marker line is refused (400), nothing written', async () => {
    const { app, conflictId, id } = await conflicted();
    const one = (await app.inject({ method: 'GET', url: `/api/conflicts/${conflictId}` })).json();
    const head = await remoteHead(r);
    for (const marker of ['<<<<<<< Your edit', '=======', '>>>>>>> Emacs · desktop', '=======\r']) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/notes/${id}/resolve`,
        payload: {
          text: `a\n${marker}\nb\n`,
          theirsRev: one.theirsRev,
          kind: 'merged',
          conflictId,
        },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('markers');
    }
    expect(await remoteHead(r)).toBe(head);
  });

  it('discard (Keep the other side after Undo) removes the record and writes nothing', async () => {
    const { app, conflictId } = await conflicted();
    const head = await remoteHead(r);
    const one = (await app.inject({ method: 'GET', url: `/api/conflicts/${conflictId}` })).json();
    const payload = { path: IDEA, theirsRev: one.theirsRev };
    const res = await app.inject({
      method: 'POST',
      url: `/api/conflicts/${conflictId}/discard`,
      payload,
    });
    expect(res.statusCode).toBe(200);
    expect(await remoteHead(r)).toBe(head);
    expect((await app.inject({ method: 'GET', url: '/api/conflicts' })).json().conflicts).toEqual(
      [],
    );
    expect(
      (await app.inject({ method: 'POST', url: `/api/conflicts/${conflictId}/discard`, payload }))
        .statusCode,
    ).toBe(404);
  });

  it('GET /api/notes/:id/last-change names the note last commit', async () => {
    const { app, id } = await conflicted();
    await app.inject({ method: 'POST', url: '/api/sync' });
    const res = (await app.inject({ method: 'GET', url: `/api/notes/${id}/last-change` })).json();
    expect(res.subject).toBe('#desktop: UPDATE sample_idea.org');
  });
});

describe('sync details and the periodic pull (tasks 10.3, 10.4)', () => {
  it('GET /api/sync: heads, unpushed commits with their files, last error, writes', async () => {
    const repo = newRepo();
    const { app } = await serve(repo);
    await unpushedSave(repo, IDEA, `${appText(IDEA)}- offline\n`);
    const d = (await app.inject({ method: 'GET', url: '/api/sync' })).json();
    expect(d.unpushed).toBe(1);
    expect(d.unpushedCommits[0].files).toEqual([IDEA]);
    expect(d.unpushedCommits[0].subject).toMatch(/^#pocket: UPDATE sample_idea\.org/);
    expect(d.lastError.cause).toBe('repository unavailable');
    expect(d.writes).toEqual({ enabled: true });
    expect(d.head).toBe(await git(r.appDir, ['rev-parse', 'HEAD']));
    expect(d.blocked).toBeNull();
    expect(JSON.stringify(d)).not.toContain('notes_deploy_key');
    expect(JSON.stringify(d)).not.toContain(r.root.replace(/\\/g, '\\\\'));
  });

  it('POST /api/sync { push: false } pulls but sends nothing (no silent retry); a bare POST pushes', async () => {
    const repo = newRepo();
    const { app } = await serve(repo);
    await unpushedSave(repo, IDEA, `${appText(IDEA)}- offline\n`);
    const emacs = await r.emacs.commit(TOPIC, `${r.emacs.read(TOPIC)}- Emacs\n`);
    const pulled = await app.inject({ method: 'POST', url: '/api/sync', payload: { push: false } });
    expect(pulled.statusCode).toBe(200);
    expect(await remoteHead(r)).toBe(emacs);
    expect(pulled.json().details.unpushed).toBe(1);
    expect(appText(TOPIC)).toContain('- Emacs');
    const pushed = await app.inject({ method: 'POST', url: '/api/sync' });
    expect(pushed.statusCode).toBe(200);
    expect(pushed.json().details.unpushed).toBe(0);
    expect(await remoteHead(r)).not.toBe(emacs);
  });

  it('writes disabled: GET /api/sync says why, never the key path or contents', async () => {
    const repo = newRepo({ canPush: false });
    const { app } = await serve(repo, {
      enabled: false,
      reason: 'no deploy key',
      message: 'Writes disabled: no deploy key',
    });
    const d = (await app.inject({ method: 'GET', url: '/api/sync' })).json();
    expect(d.writes).toEqual({
      enabled: false,
      reason: 'no deploy key',
      message: 'Writes disabled: no deploy key',
    });
  });
});

describe('a failing local bare remote (task 10.3)', () => {
  it('rejected push: Not synced with the rejected cause, commit kept', async () => {
    const repo = newRepo();
    const { app } = await serve(repo);
    const hook = join(r.bare, 'hooks', 'pre-receive');
    writeFileSync(hook, '#!/bin/sh\necho "pushes are closed" >&2\nexit 1\n', { mode: 0o755 });
    const res = await repo.save(IDEA, `${appText(IDEA)}- refused\n`);
    expect(res.status).toBe('not-synced');
    const d = (await app.inject({ method: 'GET', url: '/api/sync' })).json();
    expect(d.unpushed).toBe(1);
    expect(d.lastError.cause).toBe('rejected');
    // A pull (sends nothing) keeps the cause while the commit still waits.
    const pull = await app.inject({ method: 'POST', url: '/api/sync', payload: { push: false } });
    expect(pull.statusCode).toBe(200);
    expect(pull.json().details.lastError.cause).toBe('rejected');
    expect(pull.json().details.unpushed).toBe(1);
    const sync = await app.inject({ method: 'POST', url: '/api/sync' });
    expect(sync.statusCode).toBe(502);
    expect(sync.json().cause).toBe('rejected');
  });

  it('unreachable remote: Not synced (repository unavailable), commit kept', async () => {
    const repo = newRepo();
    const { app } = await serve(repo);
    await unpushedSave(repo, IDEA, `${appText(IDEA)}- offline\n`);
    await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
    const sync = await app.inject({ method: 'POST', url: '/api/sync' });
    expect(sync.statusCode).toBe(502);
    expect(sync.json().details.unpushed).toBe(1);
    expect(sync.json().details.lastError.message).toMatch(/unavailable|reached/);
  });

  it('read-only: the commit is kept and Not synced says writes are disabled', async () => {
    const writer = newRepo();
    await writer.ensureClone();
    await unpushedSave(writer, IDEA, `${appText(IDEA)}- offline\n`);
    const repo = newRepo({ canPush: false });
    const { app } = await serve(repo, {
      enabled: false,
      reason: 'key file permissions',
      message: 'Writes disabled: key file permissions',
    });
    const sync = await app.inject({ method: 'POST', url: '/api/sync' });
    expect(sync.statusCode).toBe(502);
    expect(sync.json().cause).toBe('read-only');
    expect(sync.json().details.unpushed).toBe(1);
  });
});

describe('Q94: a blocked server serves its notes read-only from HEAD', () => {
  it('index, note reads and search work; saves, creates, journal writes, resolutions, discards, restores and link writes refuse; /healthz 503', async () => {
    const repo = newRepo();
    // With full-text search, as the server runs (round 1, JJ).
    const { app } = await serve(
      repo,
      WRITES_ON,
      new ServedIndex(FtsStore.open(null, () => undefined)),
    );
    // A change in no commit blocks the checkout (review round 7).
    writeFileSync(join(r.appDir, 'permanent', 'stray.org'), '#+title: Stray draft words\n');
    await writeFileSync(join(r.appDir, ...IDEA.split('/')), 'changed in no commit quinceblossom\n');
    await app.inject({ method: 'POST', url: '/api/sync' });
    expect(repo.worktreeBlocked).toBe(true);
    expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(503);
    const index = await app.inject({ method: 'GET', url: '/api/index' });
    expect(index.statusCode).toBe(200);
    const node = index.json().nodes.find((n: { file: string }) => n.file === IDEA);
    const note = await app.inject({ method: 'GET', url: `/api/notes/${node.id}` });
    expect(note.statusCode).toBe(200);
    expect(note.json().text).not.toContain('changed in no commit');
    // Search answers from HEAD too (round 1, JJ): a committed term is found,
    // a term only the dirty file holds is not.
    const search = async (q: string) => {
      const res = await app.inject({ method: 'GET', url: `/api/search?q=${q}` });
      expect(res.statusCode, q).toBe(200);
      return (res.json() as { groups: { file: string }[] }).groups.map((g) => g.file);
    };
    expect(await search('Zettelkasten')).toContain(IDEA);
    expect(await search('quinceblossom')).toEqual([]);
    const d = (await app.inject({ method: 'GET', url: '/api/sync' })).json();
    expect(d.blocked.error).toBe('blocked');
    const rev = index.json().rev as string;
    const writes = [
      { url: `/api/notes/${node.id}/save`, payload: { text: 'x\n', baseRev: rev } },
      {
        url: '/api/notes',
        payload: { kind: 'note', title: 'Blocked try', now: '2026-12-16T09:00' },
      },
      { url: '/api/journal', payload: { date: '2026-12-16', topic: { heading: 'Blocked try' } } },
      {
        url: `/api/notes/${node.id}/resolve`,
        payload: { text: 'x\n', theirsRev: rev, kind: 'mine' },
      },
      // Keep the other side's discard is a write too (round 1, JE).
      {
        url: '/api/conflicts/20261216T090000Z-0123abcd/discard',
        payload: { path: IDEA, theirsRev: rev },
      },
      {
        url: '/api/conflicts/20261216T090000Z-0123abcd/restore',
        payload: { text: 'x\n', theirsRev: rev },
      },
      // The recordless Restore mine (round 3, NA).
      { url: '/api/restore', payload: { path: IDEA, text: 'x\n', theirsRev: rev } },
      // Batch 12's link writes refuse like every other write (merge of 13aea13).
      { url: '/api/link', payload: { noteId: node.id, mocId: node.id, baseRev: rev } },
      { url: '/api/link/undo', payload: { rev } },
    ];
    for (const w of writes) {
      const res = await app.inject({ method: 'POST', ...w });
      expect(res.statusCode, w.url).toBe(503);
      expect(res.json().error, w.url).toBe('blocked');
    }
    expect(readFileSync(join(r.appDir, ...IDEA.split('/')), 'utf8')).toBe(
      'changed in no commit quinceblossom\n',
    );
  });
});

describe('round 1, JB: replay never joins overlapping edits through merge attributes', () => {
  it('a notes repo with `*.org merge=union`: overlapping edits on both sides end in Conflict, both exact versions kept, nothing joined', async () => {
    await r.emacs.commit('.gitattributes', '*.org merge=union\n', '#desktop: attributes');
    const sink = new MemoryConflictSink();
    const repo = newRepo({ conflicts: sink });
    await repo.ensureClone();
    const original = appText(IDEA);
    const mine = original.replace('An idea that', 'A phone idea that');
    const theirs = original.replace('An idea that', 'An Emacs idea that');
    expect(mine).not.toBe(original);
    await unpushedSave(repo, IDEA, mine);
    const emacs = await r.emacs.commit(IDEA, theirs);
    const res = await repo.sync();
    expect(res.status).toBe('conflict');
    // Nothing joined: the remote keeps Emacs's text, the clone holds no union of both.
    expect(await remoteHead(r)).toBe(emacs);
    expect(await blobAt(emacs, IDEA)).toBe(theirs.trimEnd());
    expect(appText(IDEA)).toBe(theirs);
    expect(sink.items).toHaveLength(1);
    expect(sink.items[0]).toMatchObject({ path: IDEA, mine, theirs, base: original });
  });

  it('the conflict-side text merge (a save on an older base) reads no attributes either', async () => {
    await r.emacs.commit('.gitattributes', '*.org merge=union\n', '#desktop: attributes');
    const sink = new MemoryConflictSink();
    const repo = newRepo({ conflicts: sink });
    await repo.ensureClone();
    const base = await git(r.appDir, ['rev-parse', 'HEAD']);
    const original = appText(IDEA);
    const theirs = original.replace('An idea that', 'An Emacs idea that');
    const emacs = await r.emacs.commit(IDEA, theirs);
    const mine = original.replace('An idea that', 'A phone idea that');
    const res = await repo.save(IDEA, mine, { baseRev: base });
    expect(res.status).toBe('conflict');
    expect(await remoteHead(r)).toBe(emacs);
    expect(sink.items[0]).toMatchObject({ mine, theirs });
  });
});

describe('round 1, JI: interruptions', () => {
  const MIXED = 'permanent/mixed_endings.org';
  const BASE =
    '#+title: Mixed endings\r\nfirst line\r\nmiddle one\nmiddle two\r\nmiddle three\nlast line\r\n';
  const rawAt = (dir: string, rev: string, path: string): Buffer =>
    execFileSync('git', ['-C', dir, 'cat-file', 'blob', `${rev}:${path}`]);

  it('a blob known only through the replay ref (disjoint edits in one mixed-ending note): recovered after a kill at the work tree switch, exact bytes', async () => {
    await r.emacs.commit(MIXED, BASE);
    const first = newRepo();
    await first.ensureClone();
    expect(rawAt(r.bare, await remoteHead(r), MIXED).equals(Buffer.from(BASE))).toBe(true);
    await unpushedSave(first, MIXED, BASE.replace('first line\r\n', 'first line, phone\r\n'));
    await r.emacs.commit(MIXED, BASE.replace('last line\r\n', 'last line, desktop\r\n'));
    const killed = newRepo({
      hooks: {
        syncStep: async (s) => {
          if (s === 'worktree') throw new Error('killed at worktree');
        },
      },
    });
    await expect(killed.sync()).rejects.toThrow('killed at worktree');
    // The checkout holds the merged blob, which only the replay commit has.
    const merged = BASE.replace('first line\r\n', 'first line, phone\r\n').replace(
      'last line\r\n',
      'last line, desktop\r\n',
    );
    expect(readFileSync(join(r.appDir, ...MIXED.split('/'))).equals(Buffer.from(merged))).toBe(
      true,
    );
    const restarted = newRepo();
    await startup(restarted, new ServedIndex(), () => undefined);
    expect(restarted.worktreeBlocked).toBe(false);
    expect(await restarted.unpushedCount()).toBe(0);
    const head = await remoteHead(r);
    expect(rawAt(r.bare, head, MIXED).equals(Buffer.from(merged))).toBe(true);
    expect(rawAt(r.appDir, 'HEAD', MIXED).equals(Buffer.from(merged))).toBe(true);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
  });

  it('an interrupted file-level rebuild repeated at startup with a persistent store: exactly one actionable conflict, exact bytes', async () => {
    await r.emacs.commit(MIXED, BASE);
    const store = join(r.root, 'conflicts');
    const first = newRepo({ conflicts: new FileConflictStore(store) });
    await first.ensureClone();
    const mine = BASE.replace('middle two\r\n', 'middle two, phone\r\n');
    const theirs = BASE.replace('middle two\r\n', 'middle two, desktop\r\n');
    await unpushedSave(first, MIXED, mine);
    const emacs = await r.emacs.commit(MIXED, theirs);
    for (let kill = 0; kill < 2; kill++) {
      const killed = newRepo({
        conflicts: new FileConflictStore(store),
        hooks: {
          syncStep: async (s) => {
            if (s === 'rebuilt') throw new Error('killed at rebuilt');
          },
        },
      });
      await expect(killed.sync()).rejects.toThrow('killed at rebuilt');
    }
    const restarted = newRepo({ conflicts: new FileConflictStore(store) });
    await startup(restarted, new ServedIndex(), () => undefined);
    expect(restarted.worktreeBlocked).toBe(false);
    const ids = await restarted.conflicts.list();
    expect(ids).toHaveLength(1);
    const c = await restarted.conflicts.get(ids[0]!);
    expect(Buffer.from(c!.mine).equals(Buffer.from(mine))).toBe(true);
    expect(Buffer.from(c!.theirs!).equals(Buffer.from(theirs))).toBe(true);
    expect(Buffer.from(c!.base!).equals(Buffer.from(BASE))).toBe(true);
    // Nothing joined: the remote keeps Emacs's commit.
    expect(await remoteHead(r)).toBe(emacs);
  });
});

describe('round 1, JC: a conflict whose note the other side deleted', () => {
  /** Emacs deletes `path` and pushes. */
  async function emacsDeletes(path: string) {
    await r.emacs.pull();
    await git(r.emacs.dir, ['rm', '--quiet', '--', path]);
    await git(r.emacs.dir, ['commit', '--quiet', '-m', `#desktop: DELETE ${path}`]);
    await git(r.emacs.dir, ['push', '--quiet', 'origin', `${BRANCH}:${BRANCH}`]);
    return git(r.emacs.dir, ['rev-parse', 'HEAD']);
  }

  async function deletedConflict() {
    const repo = newRepo({ conflicts: new MemoryConflictSink() });
    const { app } = await serve(repo);
    const mine = `${appText(IDEA)}- typed while pushes failed\n`;
    await unpushedSave(repo, IDEA, mine);
    const deleted = await emacsDeletes(IDEA);
    const pulled = await app.inject({ method: 'POST', url: '/api/sync', payload: { push: false } });
    expect(pulled.statusCode).toBe(409);
    const [id] = (await app.inject({ method: 'GET', url: '/api/conflicts' }))
      .json()
      .conflicts.map((c: { id: string }) => c.id);
    return { app, repo, id: id as string, mine, deleted };
  }

  it('the record opens by id and path with no index node: mine exact, the other side deleted', async () => {
    const { app, id, mine } = await deletedConflict();
    const one = await app.inject({ method: 'GET', url: `/api/conflicts/${id}` });
    expect(one.statusCode).toBe(200);
    expect(one.json()).toMatchObject({ path: IDEA, noteId: null, mine, theirs: null });
  });

  it('Restore mine: one #pocket: CREATE commit (Q113) of exactly mine at the stored path; the record goes', async () => {
    const { app, id, mine, deleted } = await deletedConflict();
    const one = (await app.inject({ method: 'GET', url: `/api/conflicts/${id}` })).json();
    const res = await app.inject({
      method: 'POST',
      url: `/api/conflicts/${id}/restore`,
      payload: { text: mine, theirsRev: one.theirsRev },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().noteId).toBeTruthy();
    const head = await remoteHead(r);
    expect(await git(r.bare, ['rev-parse', `${head}^`])).toBe(deleted);
    expect(await git(r.bare, ['log', '-1', '--format=%s', head])).toMatch(
      /^#pocket: CREATE sample_idea\.org - /u,
    );
    expect(
      execFileSync('git', ['-C', r.bare, 'cat-file', 'blob', `${head}:${IDEA}`]).equals(
        Buffer.from(mine),
      ),
    ).toBe(true);
    expect((await app.inject({ method: 'GET', url: '/api/conflicts' })).json().conflicts).toEqual(
      [],
    );
  });

  it('Restore mine when the path is no longer absent: Conflict again, nothing written', async () => {
    const { app, id, mine } = await deletedConflict();
    const one = (await app.inject({ method: 'GET', url: `/api/conflicts/${id}` })).json();
    const back = await r.emacs.commit(IDEA, '#+title: Written again in Emacs\n');
    const res = await app.inject({
      method: 'POST',
      url: `/api/conflicts/${id}/restore`,
      payload: { text: mine, theirsRev: one.theirsRev },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('conflict');
    expect(await remoteHead(r)).toBe(back);
    const list = (await app.inject({ method: 'GET', url: '/api/conflicts' })).json().conflicts;
    expect(list.map((c: { id: string }) => c.id)).toEqual([res.json().conflictId]);
  });

  it('round 2, ME: Restore mine naming a newer revision that recreated the note is Conflict; the recreated bytes stay, locally and on the remote', async () => {
    const { app, id, mine } = await deletedConflict();
    const recreated = '#+title: Recreated in Emacs\n\nOther bytes.\n';
    const back = await r.emacs.commit(IDEA, recreated);
    const pulled = await app.inject({ method: 'POST', url: '/api/sync', payload: { push: false } });
    expect(pulled.statusCode).toBeLessThan(500);
    expect(appText(IDEA)).toBe(recreated);
    const res = await app.inject({
      method: 'POST',
      url: `/api/conflicts/${id}/restore`,
      payload: { text: mine, theirsRev: back },
    });
    expect(res.statusCode).toBe(409);
    expect(await remoteHead(r)).toBe(back);
    expect(await blobAt(back, IDEA)).toBe(recreated.trimEnd());
    expect(appText(IDEA)).toBe(recreated);
  });

  it('Accept deletion: the record is discarded, nothing written', async () => {
    const { app, id, deleted } = await deletedConflict();
    const one = (await app.inject({ method: 'GET', url: `/api/conflicts/${id}` })).json();
    const res = await app.inject({
      method: 'POST',
      url: `/api/conflicts/${id}/discard`,
      payload: { path: IDEA, theirsRev: one.theirsRev },
    });
    expect(res.statusCode).toBe(200);
    expect(await remoteHead(r)).toBe(deleted);
    expect((await app.inject({ method: 'GET', url: '/api/conflicts' })).json().conflicts).toEqual(
      [],
    );
  });

  /** Emacs deletes IDEA and the server pulls it: no record (a device draft's note). */
  async function deletedNote() {
    const repo = newRepo({ conflicts: new MemoryConflictSink() });
    const { app } = await serve(repo);
    const mine = `${appText(IDEA)}- kept on a device\r\n`;
    const deleted = await emacsDeletes(IDEA);
    await app.inject({ method: 'POST', url: '/api/sync', payload: { push: false } });
    return { app, mine, deleted };
  }

  it('round 3, NA: a path deleted at HEAD answers its deletion; a present or invalid path does not', async () => {
    const { app, deleted } = await deletedNote();
    const one = await app.inject({
      method: 'GET',
      url: `/api/deletion?path=${encodeURIComponent(IDEA)}`,
    });
    expect(one.statusCode).toBe(200);
    expect(one.json()).toMatchObject({ rev: deleted, subject: `#desktop: DELETE ${IDEA}` });
    const back = await r.emacs.commit(IDEA, '#+title: Written again in Emacs\n');
    await app.inject({ method: 'POST', url: '/api/sync', payload: { push: false } });
    expect(
      (await app.inject({ method: 'GET', url: `/api/deletion?path=${encodeURIComponent(IDEA)}` }))
        .statusCode,
    ).toBe(404);
    expect(back).toBeTruthy();
    expect(
      (await app.inject({ method: 'GET', url: '/api/deletion?path=..%2Fescape.org' })).statusCode,
    ).toBe(400);
  });

  it('round 3, NA: Restore mine by path writes exactly mine, one #pocket: CREATE commit (Q113) on the deletion, no record', async () => {
    const { app, mine, deleted } = await deletedNote();
    const res = await app.inject({
      method: 'POST',
      url: '/api/restore',
      payload: { path: IDEA, text: mine, theirsRev: deleted, device: 'Browser' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().noteId).toBeTruthy();
    const head = await remoteHead(r);
    expect(await git(r.bare, ['rev-parse', `${head}^`])).toBe(deleted);
    expect(await git(r.bare, ['log', '-1', '--format=%s', head])).toMatch(
      /^#pocket: CREATE sample_idea\.org - /u,
    );
    expect(
      execFileSync('git', ['-C', r.bare, 'cat-file', 'blob', `${head}:${IDEA}`]).equals(
        Buffer.from(mine),
      ),
    ).toBe(true);
    expect((await app.inject({ method: 'GET', url: '/api/conflicts' })).json().conflicts).toEqual(
      [],
    );
  });

  it('round 3, NA: Restore mine by path when the note is back is Conflict; a revision holding the path is refused; nothing written', async () => {
    const { app, mine, deleted } = await deletedNote();
    const recreated = '#+title: Recreated in Emacs\n\nOther bytes.\n';
    const back = await r.emacs.commit(IDEA, recreated);
    const again = await app.inject({
      method: 'POST',
      url: '/api/restore',
      payload: { path: IDEA, text: mine, theirsRev: deleted },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().error).toBe('conflict');
    const refused = await app.inject({
      method: 'POST',
      url: '/api/restore',
      payload: { path: IDEA, text: mine, theirsRev: back },
    });
    expect(refused.statusCode).toBe(400);
    expect(await remoteHead(r)).toBe(back);
    expect(await blobAt(back, IDEA)).toBe(recreated.trimEnd());
    expect(appText(IDEA)).toBe(recreated);
  });
});

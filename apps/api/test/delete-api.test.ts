/**
 * delete-note: POST /api/notes/:id/delete against a local bare remote built from
 * fixtures/moc-link/before (invented notes; the root note is maps/sample_root.org).
 * A delete goes through the create path's machinery: pull first, one
 * `#pocket: DELETE` commit touching only the note's file, built beside the
 * branch and moved forward only on a confirmed push. A file that changed since
 * the revision the client saw is never deleted.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WriteAccess } from '../src/config';
import { MemoryConflictSink, NotesRepo, type ConflictSink } from '../src/git/repo';
import { ServedIndex } from '../src/notes';
import { buildApp, DELETE_CHANGED, DELETE_ROOT, refreshIndex } from '../src/server';
import {
  APP_AUTHOR,
  BRANCH,
  commitInfo,
  git,
  makeRemote,
  remoteHead,
  type Remote,
} from './bare-remote';

const CORPUS = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'moc-link', 'before');
const ROOT_PATH = 'maps/sample_root.org';
const WRITES_ON: WriteAccess = { enabled: true, keyFile: '/run/secrets/notes_deploy_key' };
const SERVER_TIME = new Date(2027, 0, 2, 3, 4);
const id = (n: string) => `ffffffff-1200-4000-8000-0000000000${n}`;
const ROOT = id('01');
const BASIL = id('11');
const BASIL_PATH = 'permanent/basil_cuttings.org';

let r: Remote;
let app: FastifyInstance;
let repo: NotesRepo;
let index: ServedIndex;

async function start(writes: WriteAccess = WRITES_ON, conflicts?: ConflictSink) {
  repo = new NotesRepo({
    dir: r.appDir,
    remote: r.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    canPush: writes.enabled,
    ...(conflicts ? { conflicts } : {}),
    now: () => SERVER_TIME,
  });
  index = new ServedIndex();
  await repo.ensureClone();
  await refreshIndex(repo, index);
  app = buildApp({ repo, index, writes, rootNotePath: ROOT_PATH, onFatal: vi.fn() });
  await app.ready();
}

beforeEach(async () => {
  r = await makeRemote(CORPUS);
});
afterEach(async () => {
  await app?.close();
  r.cleanup();
});

const del = (noteId: string, payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: `/api/notes/${noteId}/delete`, payload });

async function filesOf(rev: string): Promise<string[]> {
  const out = await git(r.bare, [
    'diff-tree',
    '--no-commit-id',
    '--name-status',
    '-r',
    `${rev}^`,
    rev,
  ]);
  return out.split('\n').filter(Boolean);
}

describe('POST /api/notes/:id/delete', () => {
  it('removes only that file in one #pocket: DELETE commit, pushed, and the index forgets it', async () => {
    await start();
    const before = await remoteHead(r);
    const res = await del(BASIL, { baseRev: before, device: 'iPhone' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ status: 'deleted', paths: [BASIL_PATH] });
    const head = await remoteHead(r);
    expect(body.rev).toBe(head);
    const info = await commitInfo(r, head);
    expect(info.parents).toEqual([before]);
    expect(info.subject).toBe('#pocket: DELETE basil_cuttings.org - 2027-01-02 03:04 AM');
    expect(await filesOf(head)).toEqual([`D\t${BASIL_PATH}`]);
    expect(await git(r.bare, ['log', '-1', '--format=%B', BRANCH])).toContain(
      'Pocket-Device: iPhone',
    );
    // The clone's work tree took the commit; the index no longer has the note.
    expect(await repo.head()).toBe(head);
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
    expect(index.node(BASIL)).toBeNull();
    expect(index.rev).toBe(head);
  });

  it('409 changed when the file changed since baseRev (an Emacs edit): nothing deleted', async () => {
    await start();
    const seen = await remoteHead(r);
    await r.emacs.pull();
    await r.emacs.commit(BASIL_PATH, `${r.emacs.read(BASIL_PATH)}An edit nobody saw.\n`);
    const moved = await remoteHead(r);
    const res = await del(BASIL, { baseRev: seen });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'changed', message: DELETE_CHANGED });
    expect(await remoteHead(r)).toBe(moved);
    expect(await repo.unpushedCount()).toBe(0);
    expect(await git(r.appDir, ['cat-file', '-e', `HEAD:${BASIL_PATH}`])).toBe('');
  });

  it('an unrelated change since baseRev does not block the delete', async () => {
    await start();
    const seen = await remoteHead(r);
    await r.emacs.pull();
    await r.emacs.commit(
      'permanent/mint_runners.org',
      `${r.emacs.read('permanent/mint_runners.org')}More mint.\n`,
    );
    const res = await del(BASIL, { baseRev: seen });
    expect(res.statusCode).toBe(200);
    expect(await filesOf(await remoteHead(r))).toEqual([`D\t${BASIL_PATH}`]);
  });

  it('409 changed when the file was already deleted elsewhere', async () => {
    await start();
    const seen = await remoteHead(r);
    await r.emacs.pull();
    await r.emacs.remove(BASIL_PATH);
    const moved = await remoteHead(r);
    const res = await del(BASIL, { baseRev: seen });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('changed');
    expect(await remoteHead(r)).toBe(moved);
  });

  it('400 for the root note, nothing written', async () => {
    await start();
    const before = await remoteHead(r);
    const res = await del(ROOT, { baseRev: before });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'root note', message: DELETE_ROOT });
    expect(await remoteHead(r)).toBe(before);
  });

  it('404 for an unknown note, 400 for a bad baseRev', async () => {
    await start();
    const before = await remoteHead(r);
    expect((await del('nope', { baseRev: before })).statusCode).toBe(404);
    expect((await del(BASIL, { baseRev: 'abc' })).statusCode).toBe(400);
    expect((await del(BASIL, { baseRev: '0'.repeat(40) })).statusCode).toBe(400);
    expect(await remoteHead(r)).toBe(before);
  });

  it('400 for a heading node: only file-level notes are deletable', async () => {
    const headingId = id('99');
    await r.emacs.pull();
    await r.emacs.commit(
      BASIL_PATH,
      `${r.emacs.read(BASIL_PATH)}* A sub heading\n:PROPERTIES:\n:ID: ${headingId}\n:END:\n`,
    );
    await start();
    const before = await remoteHead(r);
    expect(index.node(headingId)?.level).toBeGreaterThan(0);
    const res = await del(headingId, { baseRev: before });
    expect(res.statusCode).toBe(400);
    expect(await remoteHead(r)).toBe(before);
  });

  it('409 changed when an unpushed local save of the file conflicted upstream: the save is kept as a conflict, nothing deleted', async () => {
    const sink = new MemoryConflictSink();
    await start(WRITES_ON, sink);
    const seen = await remoteHead(r);
    writeFileSync(join(r.appDir, BASIL_PATH), '#+title: Mine\n');
    await git(r.appDir, ['add', '--', BASIL_PATH]);
    await git(r.appDir, [
      '-c',
      'user.name=app',
      '-c',
      'user.email=app@example.com',
      'commit',
      '--quiet',
      '-m',
      '#pocket: UPDATE basil_cuttings.org',
    ]);
    await r.emacs.pull();
    await r.emacs.commit(BASIL_PATH, '#+title: Theirs\n');
    const moved = await remoteHead(r);
    const res = await del(BASIL, { baseRev: seen });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('changed');
    expect(sink.items.map((c) => c.path)).toEqual([BASIL_PATH]);
    expect(await remoteHead(r)).toBe(moved);
  });

  it('403 when writes are disabled', async () => {
    await start({ enabled: false, reason: 'no-key', message: 'Read-only.' } as WriteAccess);
    const res = await del(BASIL, { baseRev: await remoteHead(r) });
    expect(res.statusCode).toBe(403);
  });

  it('a deleted note can be put back at its path by POST /api/restore', async () => {
    await start();
    const seen = await remoteHead(r);
    const text = (await repo.readAt(seen, BASIL_PATH)) as string;
    const res = await del(BASIL, { baseRev: seen });
    const deletedAt = res.json().rev as string;
    const back = await app.inject({
      method: 'POST',
      url: '/api/restore',
      payload: { path: BASIL_PATH, text, theirsRev: deletedAt },
    });
    expect(back.statusCode).toBeLessThan(300);
    expect(await repo.readAt(await remoteHead(r), BASIL_PATH)).toBe(text);
  });
});

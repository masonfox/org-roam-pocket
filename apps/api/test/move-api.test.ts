/**
 * move-note: POST /api/notes/:id/move and GET /api/folders against a local bare
 * remote built from fixtures/moc-link/before (invented notes; the root note is
 * maps/sample_root.org). A move is a git rename built beside the branch by the
 * create path's machinery: one `#pocket: MOVE` commit, the blob byte for byte
 * the same, pushed before the branch moves. Nothing is created, overwritten or
 * left half-done on a refusal.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WriteAccess } from '../src/config';
import { MemoryConflictSink, NotesRepo, type ConflictSink } from '../src/git/repo';
import { ServedIndex } from '../src/notes';
import { buildApp, MOVE_CHANGED, MOVE_CONFLICTED, MOVE_ROOT, refreshIndex } from '../src/server';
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
const BASIL_NAME = 'basil_cuttings.org';
const MINTY = id('12');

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

const move = (noteId: string, payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: `/api/notes/${noteId}/move`, payload });

const blob = (rev: string, path: string) => git(r.bare, ['rev-parse', `${rev}:${path}`]);

async function changesOf(rev: string): Promise<string[]> {
  const out = await git(r.bare, [
    'diff-tree',
    '--no-commit-id',
    '--name-status',
    '-r',
    '-M',
    `${rev}^`,
    rev,
  ]);
  return out.split('\n').filter(Boolean);
}

/** A commit by "Emacs" that adds a file in a folder, so the folder exists. */
const addFile = (path: string, text = '#+title: Filler\n') => r.emacs.commit(path, text);

describe('POST /api/notes/:id/move', () => {
  it('renames the file into the folder in one pushed #pocket: MOVE commit; bytes, :ID: and metadata identical; index follows', async () => {
    await start();
    const before = await remoteHead(r);
    const textBefore = (await repo.readAt(before, BASIL_PATH)) as string;
    const blobBefore = await blob(before, BASIL_PATH);
    const nodeBefore = index.node(BASIL);
    expect(nodeBefore?.file).toBe(BASIL_PATH);

    const res = await move(BASIL, { folder: 'maps', baseRev: before, device: 'iPhone' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      status: 'moved',
      from: BASIL_PATH,
      to: `maps/${BASIL_NAME}`,
      paths: [`maps/${BASIL_NAME}`],
    });

    const head = await remoteHead(r);
    expect(body.rev).toBe(head);
    const info = await commitInfo(r, head);
    expect(info.parents).toEqual([before]);
    expect(info.subject).toBe('#pocket: MOVE basil_cuttings.org - 2027-01-02 03:04 AM');
    expect(await git(r.bare, ['log', '-1', '--format=%B', BRANCH])).toContain(
      'Pocket-Device: iPhone',
    );
    // A pure rename: the old path goes, the same blob comes (R100), nothing else changes.
    expect(await changesOf(head)).toEqual([`R100\t${BASIL_PATH}\tmaps/${BASIL_NAME}`]);
    expect(await blob(head, `maps/${BASIL_NAME}`)).toBe(blobBefore);
    expect(await repo.readAt(head, `maps/${BASIL_NAME}`)).toBe(textBefore);
    expect(await repo.readAt(head, BASIL_PATH)).toBeNull();

    // The clone's work tree took the commit; Emacs sees the same rename.
    expect(await repo.head()).toBe(head);
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
    await r.emacs.pull();
    expect(r.emacs.read(`maps/${BASIL_NAME}`)).toBe(textBefore);

    // Identity kept; only the file changed. Shown in the new folder, absent from the old.
    const after = index.node(BASIL);
    // Everything but the path is as it was; the derived type follows the top-level folder
    // (note-index "Note type classification": `maps/` is a MOC folder), and the answer says so.
    expect(after).toEqual({ ...nodeBefore, file: `maps/${BASIL_NAME}`, type: 'moc' });
    expect(nodeBefore?.type).toBe('note');
    expect(body.type).toEqual({ from: 'note', to: 'moc' });
    expect(index.rev).toBe(head);
    const snap = index.snapshot();
    expect(snap.nodes.filter((n) => n.file === BASIL_PATH)).toEqual([]);
    expect(snap.nodes.filter((n) => n.id === BASIL)).toHaveLength(1);
  });

  it('links by ID keep working: the backlinks and links of a linked note are the same after the move', async () => {
    const MINT = id('12');
    await start();
    const linksTo = () => index.snapshot().links.filter((l) => l.dest === MINT);
    const linksBefore = linksTo();
    const backlinksBefore = index.backlinksOf(MINT);
    const outBefore = index.snapshot().links.filter((l) => l.source === MINT);
    expect(outBefore.length).toBeGreaterThan(0);
    expect(linksBefore.length).toBeGreaterThan(0);
    expect(backlinksBefore.length).toBeGreaterThan(0);
    const res = await move(MINT, { folder: 'maps' });
    expect(res.statusCode).toBe(200);
    expect(index.node(MINT)?.file).toBe('maps/mint_runners.org');
    expect(linksTo()).toEqual(linksBefore);
    expect(index.backlinksOf(MINT)).toEqual(backlinksBefore);
    // The moved note's own outgoing link (#+parent) is untouched.
    expect(index.snapshot().links.filter((l) => l.source === MINT)).toEqual(outBefore);
  });

  it('moves into the notes root with folder ""', async () => {
    await start();
    const res = await move(BASIL, { folder: '' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'moved', to: BASIL_NAME });
    expect(await changesOf(await remoteHead(r))).toEqual([`R100\t${BASIL_PATH}\t${BASIL_NAME}`]);
    expect(index.node(BASIL)?.file).toBe(BASIL_NAME);
  });

  it('moves into a deeply nested existing folder (trailing slash accepted)', async () => {
    await addFile('archive/2026/q4/filler.org');
    await start();
    const res = await move(BASIL, { folder: 'archive/2026/q4/' });
    expect(res.statusCode).toBe(200);
    expect(res.json().to).toBe(`archive/2026/q4/${BASIL_NAME}`);
    expect(index.node(BASIL)?.file).toBe(`archive/2026/q4/${BASIL_NAME}`);
  });

  it('keeps non-UTF-8 bytes and CRLF exactly (the blob is renamed, never decoded)', async () => {
    const path = 'permanent/crlf_note.org';
    const text = `:PROPERTIES:\r\n:ID: ${id('77')}\r\n:END:\r\n#+title: Crlf\r\n\r\nBody\r\n`;
    await r.emacs.commit(path, text);
    await start();
    const before = await remoteHead(r);
    const res = await move(id('77'), { folder: 'maps' });
    expect(res.statusCode).toBe(200);
    expect(await blob(await remoteHead(r), 'maps/crlf_note.org')).toBe(await blob(before, path));
    expect(await repo.readAt(await remoteHead(r), 'maps/crlf_note.org')).toBe(text);
  });

  it('already in the destination folder: 200 unchanged, no commit, no network', async () => {
    await start();
    const before = await remoteHead(r);
    for (const folder of ['permanent', 'permanent/']) {
      const res = await move(BASIL, { folder });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ status: 'unchanged', path: BASIL_PATH });
    }
    expect(await remoteHead(r)).toBe(before);
    expect(await repo.unpushedCount()).toBe(0);
    expect(index.node(BASIL)?.file).toBe(BASIL_PATH);
  });

  it('404 for an unknown note; 400 for a heading node and for the root note', async () => {
    const headingId = id('99');
    await r.emacs.commit(
      BASIL_PATH,
      `${(await r.emacs.pull(), r.emacs.read(BASIL_PATH))}* A sub heading\n:PROPERTIES:\n:ID: ${headingId}\n:END:\n`,
    );
    await start();
    const before = await remoteHead(r);
    expect((await move('nope', { folder: 'maps' })).statusCode).toBe(404);
    expect(index.node(headingId)?.level).toBeGreaterThan(0);
    expect((await move(headingId, { folder: 'maps' })).statusCode).toBe(400);
    const root = await move(ROOT, { folder: 'permanent' });
    expect(root.statusCode).toBe(400);
    expect(root.json()).toMatchObject({ error: 'root note', message: MOVE_ROOT });
    expect(await remoteHead(r)).toBe(before);
  });

  it('404 when the destination folder does not exist: never created, nothing written', async () => {
    await start();
    const before = await remoteHead(r);
    const res = await move(BASIL, { folder: 'nowhere/deeper' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: 'folder-not-found' });
    // A path that is a FILE is not a folder either.
    const asFile = await move(BASIL, { folder: 'maps/seed_map.org' });
    expect(asFile.statusCode).toBe(404);
    expect(await remoteHead(r)).toBe(before);
    expect(await git(r.bare, ['ls-tree', '-r', '--name-only', before])).not.toContain('nowhere');
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
    expect(index.node(BASIL)?.file).toBe(BASIL_PATH);
  });

  it('409 exists when the folder has a note file of that name (also in other capitals): never overwritten', async () => {
    await start();
    // maps/ gets a different file with the same name, as another device would add it.
    await r.emacs.commit(`maps/${BASIL_NAME}`, '#+title: Someone else\n');
    const taken = await remoteHead(r);
    const res = await move(BASIL, { folder: 'maps' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'exists', path: `maps/${BASIL_NAME}` });
    expect(await remoteHead(r)).toBe(taken);
    expect(await repo.readAt(taken, `maps/${BASIL_NAME}`)).toBe('#+title: Someone else\n');
    expect(await repo.readAt(taken, BASIL_PATH)).not.toBeNull();

    await r.emacs.commit('maps/Mint_Runners.org', '#+title: Capital M\n');
    const capital = await move(MINTY, { folder: 'maps' });
    expect(capital.statusCode).toBe(409);
    expect(capital.json().path).toBe('maps/Mint_Runners.org');
    expect(await repo.readAt(await remoteHead(r), 'permanent/mint_runners.org')).not.toBeNull();
  });

  it('400 for a folder outside the notes root, a traversal, an absolute or hidden path, .git: nothing written', async () => {
    await r.emacs.commit('.hidden/inside.org', '#+title: Hidden\n');
    await start();
    const before = await remoteHead(r);
    const bad = [
      '..',
      '../outside',
      'maps/../..',
      'maps/../../x',
      '/etc',
      '/maps',
      './maps',
      'maps/./x',
      'maps//x',
      '.git',
      '.git/hooks',
      'maps/.git',
      '.GIT',
      '.hidden',
      'maps/.cache',
      'C:\\temp',
      'maps\\sub',
      'a\u0000b',
    ];
    for (const folder of bad) {
      const res = await move(BASIL, { folder });
      expect(res.statusCode, JSON.stringify(folder)).toBe(400);
    }
    expect(await remoteHead(r)).toBe(before);
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
    // A body that is not {folder: string} is refused by the schema.
    expect((await move(BASIL, {})).statusCode).toBe(400);
    expect((await move(BASIL, { folder: {} })).statusCode).toBe(400);
    expect((await move(BASIL, { folder: 'maps', baseRev: 'abc' })).statusCode).toBe(400);
    expect((await move(BASIL, { folder: 'maps', baseRev: '0'.repeat(40) })).statusCode).toBe(400);
    expect(await remoteHead(r)).toBe(before);
  });

  it('409 conflicted when a conflict record names the note: it stays put', async () => {
    const sink = new MemoryConflictSink();
    await start(WRITES_ON, sink);
    const seen = await remoteHead(r);
    const conflictId = await sink.capture({
      path: BASIL_PATH,
      base: 'base',
      mine: 'mine',
      theirs: 'theirs',
      baseRev: seen,
      theirsRev: seen,
      theirsSubject: '#desktop: UPDATE',
      theirsTime: '2027-01-02 03:04 AM',
    });
    const res = await move(BASIL, { folder: 'maps' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      error: 'conflicted',
      message: MOVE_CONFLICTED,
      conflictIds: [conflictId],
    });
    expect(await remoteHead(r)).toBe(seen);
    expect(sink.items).toHaveLength(1);
    // Another note's conflict does not block this one.
    const other = await move(MINTY, { folder: 'maps' });
    expect(other.statusCode).not.toBe(409);
  });

  it('409 conflicted when an unpushed local save of the note conflicted upstream (the record is kept)', async () => {
    const sink = new MemoryConflictSink();
    await start(WRITES_ON, sink);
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
    const res = await move(BASIL, { folder: 'maps' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('conflicted');
    expect(sink.items.map((c) => c.path)).toEqual([BASIL_PATH]);
    expect(await remoteHead(r)).toBe(moved);
  });

  it('a stale baseRev still moves the current file: an unseen edit travels with it, nothing lost', async () => {
    await start();
    const seen = await remoteHead(r);
    await r.emacs.pull();
    const edited = `${r.emacs.read(BASIL_PATH)}An edit nobody saw.\n`;
    await r.emacs.commit(BASIL_PATH, edited);
    const res = await move(BASIL, { folder: 'maps', baseRev: seen });
    expect(res.statusCode).toBe(200);
    expect(await repo.readAt(await remoteHead(r), `maps/${BASIL_NAME}`)).toBe(edited);
  });

  it('409 changed when the file is no longer at its indexed path (renamed elsewhere): nothing written', async () => {
    await start();
    await r.emacs.pull();
    await r.emacs.remove(BASIL_PATH);
    const moved = await remoteHead(r);
    const res = await move(BASIL, { folder: 'maps' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'changed', message: MOVE_CHANGED });
    expect(await remoteHead(r)).toBe(moved);
  });

  it('403 when writes are disabled, nothing written', async () => {
    await start({ enabled: false, reason: 'no deploy key', message: 'Read-only.' });
    const before = await remoteHead(r);
    const res = await move(BASIL, { folder: 'maps' });
    expect(res.statusCode).toBe(403);
    expect(await remoteHead(r)).toBe(before);
  });

  it('503 when the checkout is blocked (changes in no commit), nothing written', async () => {
    await start();
    // An edit no commit has: the checkout is blocked and every write is refused.
    writeFileSync(join(r.appDir, BASIL_PATH), '#+title: Dirty\n');
    await repo.sync({ retryBlocked: true }).catch(() => undefined);
    const before = await remoteHead(r);
    const res = await move(BASIL, { folder: 'maps' });
    if (repo.worktreeBlocked) {
      expect(res.statusCode).toBe(503);
      expect(await remoteHead(r)).toBe(before);
    } else {
      throw new Error('the checkout was expected to be blocked');
    }
  });

  it('502 when the remote cannot be reached: nothing written, note stays', async () => {
    await start();
    const before = await remoteHead(r);
    await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'does-not-exist.git')]);
    const res = await move(BASIL, { folder: 'maps' });
    expect(res.statusCode).toBe(502);
    expect(await repo.unpushedCount()).toBe(0);
    expect(await repo.readAt('HEAD', BASIL_PATH)).not.toBeNull();
    expect(await remoteHead(r)).toBe(before);
  });

  it('serialises with another write: two moves of different notes both land', async () => {
    await start();
    const [a, b] = await Promise.all([
      move(BASIL, { folder: 'maps' }),
      move(MINTY, { folder: 'maps' }),
    ]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect(index.node(BASIL)?.file).toBe(`maps/${BASIL_NAME}`);
    expect(index.node(MINTY)?.file).toBe('maps/mint_runners.org');
  });
});

describe('saves made before a move (drafts, queued saves)', () => {
  it('a save with a baseRev from before the move merges into the moved file: no conflict, no file at the old path', async () => {
    await start();
    const seen = await remoteHead(r);
    const base = (await repo.readAt(seen, BASIL_PATH)) as string;
    const res = await move(BASIL, { folder: 'maps' });
    expect(res.statusCode).toBe(200);
    const edited = `${base}A line typed offline before the move.\n`;
    const saved = await app.inject({
      method: 'POST',
      url: `/api/notes/${BASIL}/save`,
      payload: { text: edited, baseRev: seen },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().status).toBe('saved');
    const head = await remoteHead(r);
    expect(await repo.readAt(head, `maps/${BASIL_NAME}`)).toBe(edited);
    expect(await repo.readAt(head, BASIL_PATH)).toBeNull();
  });

  it('a pre-move save that overlaps a later edit is a conflict at the NEW path', async () => {
    const sink = new MemoryConflictSink();
    await start(WRITES_ON, sink);
    const seen = await remoteHead(r);
    const base = (await repo.readAt(seen, BASIL_PATH)) as string;
    await move(BASIL, { folder: 'maps' });
    await r.emacs.pull();
    await r.emacs.commit(`maps/${BASIL_NAME}`, base.replace('#+title:', '#+title: Theirs '));
    const saved = await app.inject({
      method: 'POST',
      url: `/api/notes/${BASIL}/save`,
      payload: { text: base.replace('#+title:', '#+title: Mine '), baseRev: seen },
    });
    expect(saved.statusCode).toBe(409);
    expect(sink.items.map((c) => c.path)).toEqual([`maps/${BASIL_NAME}`]);
    expect(sink.items[0]?.base).toBe(base);
  });
});

describe('folders that look like options, ignored destinations, a note moved twice', () => {
  it('a folder whose name starts with "-" exists and can be moved into (review: no git option injection)', async () => {
    await addFile('-archive/filler.org');
    await start();
    const listed = await app.inject({ method: 'GET', url: '/api/folders' });
    expect(listed.json().folders).toContain('-archive');
    const res = await move(BASIL, { folder: '-archive' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'moved', to: `-archive/${BASIL_NAME}` });
    const head = await remoteHead(r);
    expect(await repo.readAt(head, `-archive/${BASIL_NAME}`)).not.toBeNull();
    expect(await repo.readAt(head, BASIL_PATH)).toBeNull();
    // A missing folder of that shape is still a plain 404, not a git usage error.
    const gone = await move(MINTY, { folder: '-nowhere' });
    expect(gone.statusCode).toBe(404);
    expect(gone.json().error).toBe('folder-not-found');
  });

  it('409 ignored when the repository ignores the destination path: nothing written', async () => {
    await addFile('archive/filler.org');
    await r.emacs.commit('.gitignore', `archive/${BASIL_NAME}\n`);
    await start();
    const before = await remoteHead(r);
    const res = await move(BASIL, { folder: 'archive' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'ignored', path: `archive/${BASIL_NAME}` });
    expect(await remoteHead(r)).toBe(before);
    expect(await repo.readAt(before, BASIL_PATH)).not.toBeNull();
  });

  it('a note moved twice: a save from before both moves still merges into the final file', async () => {
    await addFile('archive/filler.org');
    await start();
    const seen = await remoteHead(r);
    const base = (await repo.readAt(seen, BASIL_PATH)) as string;
    expect((await move(BASIL, { folder: 'maps' })).statusCode).toBe(200);
    expect((await move(BASIL, { folder: 'archive' })).statusCode).toBe(200);
    const edited = `${base}Typed before either move.\n`;
    const saved = await app.inject({
      method: 'POST',
      url: `/api/notes/${BASIL}/save`,
      payload: { text: edited, baseRev: seen },
    });
    expect(saved.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect(await repo.readAt(head, `archive/${BASIL_NAME}`)).toBe(edited);
    expect(await repo.readAt(head, `maps/${BASIL_NAME}`)).toBeNull();
    expect(await repo.readAt(head, BASIL_PATH)).toBeNull();
  });
});

describe('GET /api/folders', () => {
  it('lists every folder with files, parents included, sorted, hidden ones left out', async () => {
    await r.emacs.commit('archive/2026/q4/filler.org', '#+title: Filler\n');
    await r.emacs.commit('.hidden/x/inside.org', '#+title: Hidden\n');
    await start();
    const res = await app.inject({ method: 'GET', url: '/api/folders' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.rev).toBe(index.rev);
    expect(body.folders).toEqual([
      'archive',
      'archive/2026',
      'archive/2026/q4',
      'maps',
      'permanent',
    ]);
  });
});

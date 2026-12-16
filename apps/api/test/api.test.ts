/**
 * Task 2.5: the HTTP API against a fixture remote (a local bare repository
 * built at test time from fixtures/edge-notes). Includes a save round-trip
 * through the bare remote: the commit lands with the `#pocket:` prefix and the
 * app identity, and the index is rebuilt after the write and after a pull.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { indexCorpus } from '@org-roam-pocket/org';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WriteAccess } from '../src/config';
import { NotesRepo } from '../src/git/repo';
import { readNotes, ServedIndex, walkOrder, type IndexSnapshot } from '../src/notes';
import { FtsStore } from '../src/search/store';
import { buildApp, refreshIndex } from '../src/server';
import {
  APP_AUTHOR,
  BRANCH,
  commitInfo,
  FIXTURES,
  git,
  makeRemote,
  remoteHead,
  type Remote,
} from './bare-remote';

const WRITES_ON: WriteAccess = { enabled: true, keyFile: '/run/secrets/notes_deploy_key' };
const WRITES_OFF: WriteAccess = {
  enabled: false,
  reason: 'no deploy key',
  message: 'Writes disabled: no deploy key',
};

let r: Remote;
let app: FastifyInstance;
let repo: NotesRepo;
let index: ServedIndex;

async function start(writes: WriteAccess = WRITES_ON, dir?: string) {
  repo = new NotesRepo({
    dir: dir ?? r.appDir,
    remote: r.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    canPush: writes.enabled,
  });
  index = new ServedIndex();
  if (dir === undefined) {
    await repo.ensureClone();
    await refreshIndex(repo, index);
  }
  app = buildApp({ repo, index, writes });
  await app.ready();
}

beforeEach(async () => {
  r = await makeRemote();
});
afterEach(async () => {
  await app?.close();
  r.cleanup();
});

async function getIndex(): Promise<IndexSnapshot> {
  const res = await app.inject({ method: 'GET', url: '/api/index' });
  expect(res.statusCode).toBe(200);
  return res.json();
}

async function idOf(title: string): Promise<string> {
  const node = (await getIndex()).nodes.find((n) => n.title === title && n.level === 0);
  if (!node) throw new Error(`no node titled ${title}`);
  return node.id;
}

describe('API with a fixture remote', () => {
  it('GET /healthz is 200 with last pull time and unpushed count when the clone is readable', async () => {
    await start();
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ ok: true, unpushed: 0, writes: { enabled: true } });
    expect(typeof body.lastPullAt).toBe('string');
    expect(JSON.stringify(body)).not.toContain(r.bare);
  });

  it('GET /healthz is 503 when the clone is missing', async () => {
    await start(WRITES_ON, join(r.root, 'no-clone'));
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ ok: false });
  });

  it('GET /healthz is 503 when the clone is readable but the index was never built', async () => {
    repo = new NotesRepo({ dir: r.appDir, remote: r.bare, branch: BRANCH, author: APP_AUTHOR });
    await repo.ensureClone();
    index = new ServedIndex();
    app = buildApp({ repo, index, writes: WRITES_ON });
    await app.ready();
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ ok: false, error: 'index not built' });
  });

  it('GET /healthz reports read-only mode and why', async () => {
    await start(WRITES_OFF);
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.json().writes).toEqual({
      enabled: false,
      reason: 'no deploy key',
      message: 'Writes disabled: no deploy key',
    });
  });

  it('GET /api/index serves the index of the clone, matching the indexer over the fixtures', async () => {
    await start();
    const snap = await getIndex();
    const expected = indexCorpus(readNotes(FIXTURES));
    expect(snap.nodes.map((n) => n.id)).toEqual(expected.nodes.map((n) => n.id));
    expect(snap.links).toHaveLength(expected.links.length);
    expect(snap.rev).toBe(await remoteHead(r));
    const topic = snap.nodes.find((n) => n.title === 'Sample Topic (MOC)');
    expect(topic?.type).toBe('moc');
  });

  it('walkOrder over the fixture paths is the directory walk (hidden directories and non-notes skipped)', () => {
    const walked = readNotes(FIXTURES).map((f) => f.path);
    const all = [
      ...walked,
      '.hidden/secret.org',
      'sub/.git/x.org',
      'readme.txt',
      'people/.cache/y.org',
    ].reverse();
    expect(walkOrder(all)).toEqual(walked);
  });

  it('serves HEAD only (review round 8): an ignored or untracked note and a work-tree edit are never indexed or searched', async () => {
    const fts = FtsStore.open(null, () => undefined);
    try {
      repo = new NotesRepo({ dir: r.appDir, remote: r.bare, branch: BRANCH, author: APP_AUTHOR });
      await repo.ensureClone();
      // Excluded locally: git status never reports it.
      writeFileSync(join(r.appDir, '.git', 'info', 'exclude'), 'permanent/private_draft.org\n');
      writeFileSync(
        join(r.appDir, 'permanent', 'private_draft.org'),
        ':PROPERTIES:\n:ID:       private-draft-1\n:END:\n#+title: Private Draft\n\nZanzibar quokka.\n',
      );
      index = new ServedIndex(fts);
      await refreshIndex(repo, index, true);
      app = buildApp({ repo, index, writes: WRITES_ON });
      await app.ready();
      expect(index.node('private-draft-1')).toBeNull();
      expect((await getIndex()).nodes.some((n) => n.title === 'Private Draft')).toBe(false);
      const got = await app.inject({ method: 'GET', url: '/api/notes/private-draft-1' });
      expect(got.statusCode).toBe(404);
      const found = (await app.inject({ method: 'GET', url: '/api/search?q=quokka' })).json();
      expect(found.total).toBe(0);
      expect(index.rev).toBe(await remoteHead(r));
    } finally {
      await app?.close();
      fts.close();
    }
  });

  it('serves HEAD only (review round 9): a tracked edit keeping its ID and an ordinary untracked note, present at the rebuild, are never read', async () => {
    const fts = FtsStore.open(null, () => undefined);
    try {
      repo = new NotesRepo({ dir: r.appDir, remote: r.bare, branch: BRANCH, author: APP_AUTHOR });
      await repo.ensureClone();
      const ideaFile = join(r.appDir, 'permanent', 'sample_idea.org');
      const committed = readFileSync(ideaFile, 'utf8');
      const ID = /^:ID:\s+(\S+)$/mu.exec(committed)?.[1] ?? '';
      expect(ID).not.toBe('');
      // The same ID, a new title and an invented token only the work tree has.
      writeFileSync(
        ideaFile,
        committed.replace('#+title: Sample Idea', '#+title: Drafted Idea') +
          '\nWombat marmalade.\n',
      );
      writeFileSync(
        join(r.appDir, 'permanent', 'untracked_draft.org'),
        ':PROPERTIES:\n:ID:       untracked-draft-1\n:END:\n#+title: Untracked Draft\n\nPlatypus chutney.\n',
      );
      // Recovery would block on these (review round 7): with it set aside, the
      // rebuild's own reading is what is tested.
      vi.spyOn(repo, 'settleWorktreeHeld').mockResolvedValue(true);
      index = new ServedIndex(fts);
      await refreshIndex(repo, index, true);
      app = buildApp({ repo, index, writes: WRITES_ON });
      await app.ready();
      expect(index.rev).toBe(await remoteHead(r));
      expect(index.node(ID)?.title).toBe('Sample Idea');
      expect(index.node('untracked-draft-1')).toBeNull();
      const titles = (await getIndex()).nodes.map((n) => n.title);
      expect(titles).toContain('Sample Idea');
      expect(titles).not.toContain('Drafted Idea');
      expect(titles).not.toContain('Untracked Draft');
      const got = (await app.inject({ method: 'GET', url: `/api/notes/${ID}` })).json();
      expect(got.text).toBe(committed);
      expect(got.title).toBe('Sample Idea');
      expect(
        (await app.inject({ method: 'GET', url: '/api/notes/untracked-draft-1' })).statusCode,
      ).toBe(404);
      const search = async (q: string) =>
        (await app.inject({ method: 'GET', url: `/api/search?q=${q}` })).json() as {
          total: number;
          groups: { id: string }[];
        };
      expect((await search('Zettelkasten')).groups.map((g) => g.id)).toContain(ID);
      for (const token of ['wombat', 'marmalade', 'platypus', 'chutney', 'drafted']) {
        expect((await search(token)).total, token).toBe(0);
      }
    } finally {
      vi.restoreAllMocks();
      await app?.close();
      fts.close();
    }
  });

  it('GET /api/notes/:id returns the file text at the indexed commit and its backlinks', async () => {
    await start();
    const id = await idOf('Sample Idea');
    const res = await app.inject({ method: 'GET', url: `/api/notes/${encodeURIComponent(id)}` });
    expect(res.statusCode).toBe(200);
    const note = res.json();
    expect(note).toMatchObject({ id, title: 'Sample Idea', file: 'permanent/sample_idea.org' });
    expect(note.text).toBe(r.emacs.read('permanent/sample_idea.org'));
    expect(note.rev).toBe(await remoteHead(r));
    expect(note.backlinks.map((b: { sourceTitle: string }) => b.sourceTitle)).toContain(
      'Sample Topic (MOC)',
    );

    // A work-tree change without a rebuild does not show: the text comes from the indexed commit.
    writeFileSync(join(r.appDir, 'permanent', 'sample_idea.org'), 'changed in the work tree\n');
    const again = (
      await app.inject({ method: 'GET', url: `/api/notes/${encodeURIComponent(id)}` })
    ).json();
    expect(again.text).toBe(note.text);
    expect(again.rev).toBe(note.rev);
  });

  it('GET /api/notes/:id is 404 for an unknown id', async () => {
    await start();
    const res = await app.inject({ method: 'GET', url: '/api/notes/no-such-id' });
    expect(res.statusCode).toBe(404);
  });

  it('POST /api/notes/:id/save round-trips through the bare remote: #pocket: commit as the app identity, index rebuilt', async () => {
    await start();
    const id = await idOf('Sample Idea');
    const note = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json();
    const text = (note.text as string)
      .replace('#+title: Sample Idea', '#+title: Sample Idea Revised')
      .concat('Saved through the API.\n');
    const before = await remoteHead(r);

    const res = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/save`,
      payload: { text, baseRev: note.rev, device: 'Browser' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ status: 'saved', changed: true });

    // The commit landed in the bare remote, fast-forward on the old head.
    const head = await remoteHead(r);
    expect(body.rev).toBe(head);
    const info = await commitInfo(r, head);
    expect(info.subject).toMatch(
      /^#pocket: UPDATE sample_idea\.org - \d{4}-\d{2}-\d{2} \d{2}:\d{2} [AP]M$/,
    );
    expect(info.author).toBe(`${APP_AUTHOR.name} <${APP_AUTHOR.email}>`);
    expect(info.committer).toBe(`${APP_AUTHOR.name} <${APP_AUTHOR.email}>`);
    expect(info.parents).toEqual([before]);
    expect(await git(r.bare, ['show', `${head}:permanent/sample_idea.org`])).toBe(text.trimEnd());

    // Index rebuilt after the write.
    const snap = await getIndex();
    expect(snap.rev).toBe(head);
    expect(snap.nodes.find((n) => n.id === id)?.title).toBe('Sample Idea Revised');
  });

  it('a refresh that runs during a save waits for it: index.rev matches the tree it was built from', async () => {
    await start();
    const id = await idOf('Sample Idea');
    const file = 'permanent/sample_idea.org';
    const note = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json();
    const text = (note.text as string).replace('#+title: Sample Idea', '#+title: Concurrent Title');
    const saving = repo.save(file, text, { baseRev: note.rev });
    const refreshing = refreshIndex(repo, index, true);
    const [saved] = await Promise.all([saving, refreshing]);
    expect(saved.status).toBe('saved');
    // The refresh queued behind the save, so it saw the saved commit and its tree.
    expect(index.rev).toBe(await remoteHead(r));
    const title = index.node(id)?.title;
    expect(title).toBe('Concurrent Title');
    expect(await git(r.bare, ['show', `${index.rev}:${file}`])).toContain(`#+title: ${title}`);
  });

  it('save is 202 not-synced when the remote is unreachable; the index and /healthz show the local commit', async () => {
    await start();
    const id = await idOf('Sample Idea');
    const note = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json();
    await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
    const text = (note.text as string).replace('#+title: Sample Idea', '#+title: Offline Title');

    const res = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/save`,
      payload: { text, baseRev: note.rev },
    });
    expect(res.statusCode).toBe(202);
    const body = res.json();
    expect(body.status).toBe('not-synced');
    expect(typeof body.cause).toBe('string');

    const snap = await getIndex();
    expect(snap.rev).toBe(body.rev);
    expect(snap.nodes.find((n) => n.id === id)?.title).toBe('Offline Title');
    const health = await app.inject({ method: 'GET', url: '/healthz' });
    expect(health.json()).toMatchObject({ ok: true, unpushed: 1 });
  });

  it('save with an old baseRev merges a disjoint remote edit; an overlapping one is 409 and nothing is pushed', async () => {
    await start();
    const id = await idOf('Sample Idea');
    const note = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json();
    const original = note.text as string;
    const emacsCommit = await r.emacs.commit(
      'permanent/sample_idea.org',
      original.replace('#+title: Sample Idea', '#+title: Emacs Title'),
    );
    const overlap = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/save`,
      payload: {
        text: original.replace('#+title: Sample Idea', '#+title: Phone Title'),
        baseRev: note.rev,
      },
    });
    expect(overlap.statusCode).toBe(409);
    expect(overlap.json()).toMatchObject({ status: 'conflict', path: 'permanent/sample_idea.org' });
    expect(await remoteHead(r)).toBe(emacsCommit);

    const disjoint = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/save`,
      payload: { text: `${original}Tail from the phone.\n`, baseRev: note.rev },
    });
    expect(disjoint.statusCode).toBe(200);
    const head = await remoteHead(r);
    const merged = await git(r.bare, ['show', `${head}:permanent/sample_idea.org`]);
    expect(merged).toContain('#+title: Emacs Title');
    expect(merged).toContain('Tail from the phone.');
  });

  it('POST /api/sync pulls a new note from the remote and rebuilds the index', async () => {
    await start();
    await r.emacs.commit(
      'permanent/pulled_note.org',
      ':PROPERTIES:\n:ID:       pulled-note-test-id\n:END:\n#+title: Pulled Note\n',
    );
    const res = await app.inject({ method: 'POST', url: '/api/sync' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'synced', changed: true });
    const snap = await getIndex();
    expect(snap.nodes.find((n) => n.id === 'pulled-note-test-id')?.title).toBe('Pulled Note');
  });

  it('POST /api/sync clones when the first clone has not happened yet', async () => {
    await start(WRITES_ON, r.appDir);
    expect((await getIndex()).nodes).toHaveLength(0);
    const res = await app.inject({ method: 'POST', url: '/api/sync' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'synced' });
    const snap = await getIndex();
    expect(snap.nodes.length).toBeGreaterThan(0);
    expect(snap.rev).toBe(await remoteHead(r));
  });

  it('save is 403 in read-only mode and leaves the remote alone', async () => {
    await start(WRITES_OFF);
    const id = await idOf('Sample Idea');
    const before = await remoteHead(r);
    const res = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/save`,
      payload: { text: 'x\n', baseRev: before },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({
      error: 'writes disabled',
      message: 'Writes disabled: no deploy key',
    });
    expect(await remoteHead(r)).toBe(before);
  });

  it('POST /api/sync in read-only mode keeps a local commit and leaves the remote alone', async () => {
    await start(WRITES_OFF);
    // A commit left unpushed from an earlier run with writes enabled.
    writeFileSync(join(r.appDir, 'permanent', 'sample_idea.org'), 'pending local edit\n');
    await git(r.appDir, ['commit', '--quiet', '-am', '#pocket: pending'], APP_AUTHOR);
    const local = await git(r.appDir, ['rev-parse', 'HEAD']);
    const before = await remoteHead(r);
    const res = await app.inject({ method: 'POST', url: '/api/sync' });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ status: 'not-synced', cause: 'read-only', rev: local });
    expect(await remoteHead(r)).toBe(before);
    expect(await git(r.appDir, ['rev-parse', 'HEAD'])).toBe(local);
  });

  it('save validates its body', async () => {
    await start();
    const id = await idOf('Sample Idea');
    const head = await remoteHead(r);
    const bad = async (payload: object) =>
      (await app.inject({ method: 'POST', url: `/api/notes/${id}/save`, payload })).statusCode;
    expect(await bad({ text: 'x' })).toBe(400);
    expect(await bad({ baseRev: head })).toBe(400);
    expect(await bad({ text: 'x', baseRev: 'HEAD' })).toBe(400);
    expect(await bad({ text: 'x', baseRev: 'f'.repeat(40) })).toBe(400); // unknown commit
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/notes/no-such-id/save',
          payload: { text: 'x', baseRev: head },
        })
      ).statusCode,
    ).toBe(404);
    expect(await remoteHead(r)).toBe(head);
  });
});

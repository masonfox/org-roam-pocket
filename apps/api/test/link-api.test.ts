/**
 * Task 12.2: POST /api/link and POST /api/link/undo, and the parent on create
 * (task 12.3), against a local bare remote built from
 * fixtures/moc-link/before (invented notes; the root note is
 * maps/sample_root.org). A link goes through the create path's machinery:
 * pull first, one `#pocket:` commit with both files, built beside the branch
 * and moved forward only on a confirmed push. Either both files change or
 * neither does; an overlapping edit is never joined; Undo is a new commit.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { linkTexts } from '@org-roam-pocket/org';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WriteAccess } from '../src/config';
import type { GitResult } from '../src/git/exec';
import { NotesRepo, type NotesRepoOptions } from '../src/git/repo';
import { ServedIndex } from '../src/notes';
import {
  buildApp,
  LINK_BUSY,
  LINK_CHANGED,
  LINK_SELF,
  PARENT_CHANGED,
  refreshIndex,
  UNDO_CHANGED,
} from '../src/server';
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
const HERB = id('02');
const KITCHEN = id('03');
const SPICE = id('06');
const SAUCE = id('07');
const BASIL = id('11');
const MINT = id('12');
const SOUP = id('13');
const THYME = id('15');

const P = {
  root: ROOT_PATH,
  herb: 'maps/herb_garden.org',
  kitchen: 'maps/kitchen_map.org',
  spice: 'maps/spice_rack.org',
  sauce: 'maps/sauce_shelf.org',
  basil: 'permanent/basil_cuttings.org',
  mint: 'permanent/mint_runners.org',
  soup: 'permanent/soup_stock.org',
  thyme: 'permanent/thyme_drying.org',
};

let r: Remote;
let app: FastifyInstance;
let repo: NotesRepo;
let index: ServedIndex;

async function start(
  extra: Partial<NotesRepoOptions> = {},
  writes: WriteAccess = WRITES_ON,
  rootNotePath = ROOT_PATH,
) {
  repo = new NotesRepo({
    dir: r.appDir,
    remote: r.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    canPush: writes.enabled,
    now: () => SERVER_TIME,
    ...extra,
  });
  index = new ServedIndex();
  await repo.ensureClone();
  await refreshIndex(repo, index);
  app = buildApp({ repo, index, writes, rootNotePath, onFatal: vi.fn() });
  await app.ready();
}

beforeEach(async () => {
  r = await makeRemote(CORPUS);
});
afterEach(async () => {
  await app?.close();
  r.cleanup();
});

const link = (payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/api/link', payload });
const undo = (rev: string) =>
  app.inject({ method: 'POST', url: '/api/link/undo', payload: { rev } });

const blobAt = (rev: string, path: string) => repo.readAt(rev, path);

async function filesOf(rev: string): Promise<string[]> {
  const out = await git(r.bare, [
    'diff-tree',
    '--no-commit-id',
    '--name-only',
    '-r',
    `${rev}^`,
    rev,
  ]);
  return out.split('\n').filter(Boolean).sort();
}

/** The remote's branch did not move and the clone has nothing new. */
async function nothingWritten(before: string): Promise<void> {
  expect(await remoteHead(r)).toBe(before);
  expect(await repo.head()).toBe(before);
  expect(await repo.unpushedCount()).toBe(0);
  expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
}

/** What the pure functions make of the two files at `rev`. */
async function expected(
  rev: string,
  notePath: string,
  mocPath: string,
  ids: { note: string; noteTitle: string; moc: string; mocTitle: string; root?: boolean },
) {
  return linkTexts(
    {
      noteText: (await blobAt(rev, notePath)) as string,
      mocText: (await blobAt(rev, mocPath)) as string,
    },
    {
      note: { id: ids.note, title: ids.noteTitle },
      moc: { id: ids.moc, title: ids.mocTitle },
      parentIsRoot: ids.root ?? false,
    },
  );
}

type GitFn = (args: readonly string[], ...rest: unknown[]) => Promise<GitResult>;
function gitSpy(fake: (args: readonly string[]) => GitResult | Promise<GitResult> | undefined) {
  const target = repo as unknown as { git: GitFn };
  const real = target.git.bind(repo);
  return vi.spyOn(target, 'git').mockImplementation((args, ...rest) => {
    const answer = fake(args);
    return answer === undefined ? real(args, ...rest) : Promise.resolve(answer);
  });
}

describe('POST /api/link: both sides in one commit', () => {
  it('spec: Multi-file commit (sync-and-conflict): note and MOC in one #pocket: commit naming both', async () => {
    await start();
    const base = await repo.head();
    const res = await link({ noteId: BASIL, mocId: HERB, baseRev: base, device: 'iPhone' });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect(res.json()).toEqual({ status: 'linked', rev: head, paths: [P.basil, P.herb] });
    const info = await commitInfo(r, head);
    expect(info.parents).toEqual([base]);
    expect(info.subject).toBe(
      '#pocket: UPDATE basil_cuttings.org, herb_garden.org - 2027-01-02 03:04 AM',
    );
    expect(await git(r.bare, ['log', '-1', '--format=%b', head])).toBe(
      `Pocket-Device: iPhone\nPocket-Action: link\nPocket-Link-Note: ${P.basil}\nPocket-Link-Moc: ${P.herb}`,
    );
    expect(await filesOf(head)).toEqual([P.herb, P.basil].sort());
    const want = await expected(base, P.basil, P.herb, {
      note: BASIL,
      noteTitle: 'Basil cuttings',
      moc: HERB,
      mocTitle: 'Herb Garden (MOC)',
    });
    expect(await blobAt(head, P.basil)).toBe(want.noteText);
    expect(await blobAt(head, P.herb)).toBe(want.mocText);
    // The clone took it; the index sees the new parent and entry.
    expect(await repo.head()).toBe(head);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
    expect(index.backlinksOf(BASIL).map((b) => b.sourceId)).toContain(HERB);
    expect(index.backlinksOf(HERB).map((b) => b.sourceId)).toContain(BASIL);
  });

  it('spec: Previous MOC is not edited: a relink writes only the note and the new MOC', async () => {
    await start();
    const base = await repo.head();
    const herbBefore = await blobAt(base, P.herb);
    const res = await link({ noteId: MINT, mocId: KITCHEN, baseRev: base });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect(await filesOf(head)).toEqual([P.kitchen, P.mint].sort());
    expect(await blobAt(head, P.herb)).toBe(herbBefore);
    const mint = (await blobAt(head, P.mint)) as string;
    expect(mint.match(/^#\+parent:/gmu)).toHaveLength(1);
    expect(mint).toContain(`#+parent: [[id:${KITCHEN}][Kitchen Map (MOC)]]`);
  });

  it('spec: Already listed: the MOC is not modified, only the note gets its parent', async () => {
    await start();
    const base = await repo.head();
    const res = await link({ noteId: THYME, mocId: HERB, baseRev: base });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'linked', paths: [P.thyme] });
    const head = await remoteHead(r);
    expect(await filesOf(head)).toEqual([P.thyme]);
    expect(await blobAt(head, P.herb)).toBe(await blobAt(base, P.herb));
  });

  it('spec: Link a MOC under root: entry under * Maps of Content, the MOC tagged top', async () => {
    await start();
    const base = await repo.head();
    const res = await link({ noteId: SPICE, mocId: ROOT, baseRev: base });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    const want = await expected(base, P.spice, P.root, {
      note: SPICE,
      noteTitle: 'Spice Rack (MOC)',
      moc: ROOT,
      mocTitle: 'Sample Index',
      root: true,
    });
    expect(await blobAt(head, P.spice)).toBe(want.noteText);
    expect(await blobAt(head, P.root)).toBe(want.mocText);
    expect(want.noteText).toContain('#+filetags: :moc:kitchen:top:');
    expect(want.mocText).toContain(
      `* Maps of Content\n- [[id:${id('05')}][Pantry Staples (MOC)]]\n- [[id:${SPICE}][Spice Rack (MOC)]]\n`,
    );
  });

  it('spec: Link a plain note under root: entry under * Other Higher-Order Notes, tags kept', async () => {
    await start();
    const base = await repo.head();
    expect((await link({ noteId: SOUP, mocId: ROOT, baseRev: base })).statusCode).toBe(200);
    const head = await remoteHead(r);
    expect(await blobAt(head, P.root)).toMatch(
      new RegExp(
        `\\* Other Higher-Order Notes\\n- \\[\\[id:${SOUP}\\]\\[Soup stock\\]\\]\\n$`,
        'u',
      ),
    );
    expect(await blobAt(head, P.soup)).toContain('#+filetags: :cooking:\n#+parent:');
  });

  it('without ROOT_NOTE_PATH the root note is no parent (it has no moc tag): 400', async () => {
    await start({}, WRITES_ON, '');
    const base = await repo.head();
    const res = await link({ noteId: SOUP, mocId: ROOT, baseRev: base });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'not a MOC' });
    await nothingWritten(base);
  });

  it('GET /api/index names the root note', async () => {
    await start();
    const snap = (await app.inject({ method: 'GET', url: '/api/index' })).json();
    expect(snap.root).toBe(ROOT);
  });
});

describe('POST /api/link: a missing MOC entry is repaired (Q155)', () => {
  it('spec: Missing entry repaired: the parent is already the MOC, the MOC does not list it: a one-file UPDATE commit adds the entry, the note unchanged', async () => {
    await start();
    const base = await repo.head();
    const sauce = await blobAt(base, P.sauce);
    const root = (await blobAt(base, P.root)) as string;
    expect(sauce).toContain(`#+parent: [[id:${ROOT}][Sample Index]]`);
    expect(root).not.toContain(SAUCE);
    const res = await link({ noteId: SAUCE, mocId: ROOT, baseRev: base, device: 'iPhone' });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect(res.json()).toEqual({ status: 'linked', rev: head, paths: [P.root] });
    const info = await commitInfo(r, head);
    expect(info.parents).toEqual([base]);
    expect(info.subject).toBe('#pocket: UPDATE sample_root.org - 2027-01-02 03:04 AM');
    // Still a link commit naming both participants, so Undo can check both.
    expect(await git(r.bare, ['log', '-1', '--format=%b', head])).toBe(
      `Pocket-Device: iPhone\nPocket-Action: link\nPocket-Link-Note: ${P.sauce}\nPocket-Link-Moc: ${P.root}`,
    );
    expect(await filesOf(head)).toEqual([P.root]);
    expect(await blobAt(head, P.sauce)).toBe(sauce);
    expect(await blobAt(head, P.root)).toBe(
      root.replace(
        `- [[id:${id('05')}][Pantry Staples (MOC)]]\n`,
        `- [[id:${id('05')}][Pantry Staples (MOC)]]\n- [[id:${SAUCE}][Sauce Shelf (MOC)]]\n`,
      ),
    );
    expect(index.backlinksOf(SAUCE).map((b) => b.sourceId)).toContain(ROOT);
    // Linking again: both sides in place, refused.
    const again = await link({ noteId: SAUCE, mocId: ROOT, baseRev: head });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({
      error: 'already-linked',
      message: 'This note is already linked to “Sample Index”.',
    });
    await nothingWritten(head);
  });

  it('Undo of a repair removes only the added entry; the note is checked, not written', async () => {
    await start();
    const base = await repo.head();
    const rev = (
      (await link({ noteId: SAUCE, mocId: ROOT, baseRev: base })).json() as { rev: string }
    ).rev;
    const res = await undo(rev);
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect(res.json()).toEqual({ status: 'undone', rev: head, paths: [P.root] });
    expect(await filesOf(head)).toEqual([P.root]);
    expect(await git(r.bare, ['diff', '--stat', base, head])).toBe('');
  });

  it('Undo of a repair is refused when the note changed since (both participants checked)', async () => {
    await start();
    const base = await repo.head();
    const rev = (
      (await link({ noteId: SAUCE, mocId: ROOT, baseRev: base })).json() as { rev: string }
    ).rev;
    await r.emacs.pull();
    await r.emacs.commit(P.sauce, `${r.emacs.read(P.sauce)}A line from Emacs.\n`);
    const emacsHead = await remoteHead(r);
    const res = await undo(rev);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'changed', message: UNDO_CHANGED });
    await nothingWritten(emacsHead);
  });
});

describe('POST /api/link: refusals (nothing written)', () => {
  it('spec: Self link: 409 with the message, nothing written', async () => {
    await start();
    const base = await repo.head();
    const res = await link({ noteId: HERB, mocId: HERB, baseRev: base });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'self', message: LINK_SELF });
    expect(LINK_SELF).toBe("A note can't be its own MOC");
    await nothingWritten(base);
  });

  it('already linked to that MOC, and the MOC lists the note: 409 saying so (Q155)', async () => {
    await start();
    const base = await repo.head();
    const res = await link({ noteId: MINT, mocId: HERB, baseRev: base });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      error: 'already-linked',
      message: 'This note is already linked to “Herb Garden (MOC)”.',
    });
    await nothingWritten(base);
  });

  it('a note that is not a MOC or the root: 400; unknown IDs: 404; writes disabled: 403', async () => {
    await start();
    const base = await repo.head();
    expect((await link({ noteId: BASIL, mocId: SOUP, baseRev: base })).statusCode).toBe(400);
    expect((await link({ noteId: BASIL, mocId: id('99'), baseRev: base })).statusCode).toBe(404);
    expect((await link({ noteId: BASIL, mocId: HERB, baseRev: 'nope' })).statusCode).toBe(400);
    await nothingWritten(base);
    await app.close();
    await start(
      {},
      {
        enabled: false,
        reason: 'no deploy key',
        message: 'Writes are off.',
      },
    );
    expect((await link({ noteId: BASIL, mocId: HERB, baseRev: base })).statusCode).toBe(403);
  });

  it('an Emacs edit elsewhere in both files since the read is kept (merged, not joined)', async () => {
    await start();
    const base = await repo.head();
    const basil = (await blobAt(base, P.basil)) as string;
    const herb = (await blobAt(base, P.herb)) as string;
    await r.emacs.commit(P.basil, `${basil}\nA second paragraph from Emacs.\n`);
    await r.emacs.commit(P.herb, herb.replace('Pots on the sunny step', 'Pots on the warm step'));
    const res = await link({ noteId: BASIL, mocId: HERB, baseRev: base });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect(await blobAt(head, P.basil)).toContain('A second paragraph from Emacs.');
    expect(await blobAt(head, P.basil)).toContain(`#+parent: [[id:${HERB}]`);
    expect(await blobAt(head, P.herb)).toContain('Pots on the warm step');
    expect(await blobAt(head, P.herb)).toContain(`- [[id:${BASIL}][Basil cuttings]]`);
  });

  it('an overlapping Emacs edit (its own #+parent line where ours goes): 409 changed, nothing written', async () => {
    await start();
    const base = await repo.head();
    const basil = (await blobAt(base, P.basil)) as string;
    await r.emacs.commit(
      P.basil,
      basil.replace(':herbs:\n', `:herbs:\n#+parent: [[id:${KITCHEN}][Kitchen Map (MOC)]]\n`),
    );
    const res = await link({ noteId: BASIL, mocId: HERB, baseRev: base });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'changed', message: LINK_CHANGED });
    await nothingWritten(await remoteHead(r));
  });

  it('spec: Push rejected', async () => {
    // Q156: every push rejected: nothing is written, neither side anywhere, and
    // the refusal (503 busy) says the user can try again.
    let raced = 0;
    await start({
      hooks: {
        beforePush: async () => {
          raced++;
          await r.emacs.commit('permanent/seed_tin.org', `#+title: Race ${raced}\n`);
        },
      },
    });
    const base = await repo.head();
    const herb = await blobAt(base, P.herb);
    const basil = await blobAt(base, P.basil);
    const res = await link({ noteId: BASIL, mocId: HERB, baseRev: base });
    expect(raced).toBe(4);
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'busy', message: LINK_BUSY });
    const remote = await remoteHead(r);
    await nothingWritten(remote);
    // Neither side anywhere: not on the remote, not in the clone.
    for (const rev of [remote, await repo.head()]) {
      expect(await blobAt(rev, P.herb)).toBe(herb);
      expect(await blobAt(rev, P.basil)).toBe(basil);
    }
    // The next sync publishes nothing of it.
    expect((await app.inject({ method: 'POST', url: '/api/sync' })).statusCode).toBe(200);
    expect(await remoteHead(r)).toBe(remote);
  });

  it('a push that throws: 504 uncertain, the branch never holds one side', async () => {
    await start();
    const base = await repo.head();
    let left = 1;
    const spy = gitSpy((args) => {
      if (args[0] !== 'push' || left <= 0) return undefined;
      left--;
      throw Object.assign(new Error('spawn git EAGAIN (test)'), { code: 'EAGAIN' });
    });
    const res = await link({ noteId: BASIL, mocId: HERB, baseRev: base });
    spy.mockRestore();
    expect(res.statusCode).toBe(504);
    expect(res.json()).toMatchObject({ error: 'uncertain' });
    await nothingWritten(base);
  });
});

describe('POST /api/link/undo', () => {
  it('spec: Undo: a follow-up commit restores both files to their previous text', async () => {
    await start();
    const base = await repo.head();
    const linked = await link({ noteId: BASIL, mocId: HERB, baseRev: base });
    const linkRev = (linked.json() as { rev: string }).rev;
    const res = await undo(linkRev);
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    // Paths in git's order (the commit names them so too).
    expect(res.json()).toEqual({ status: 'undone', rev: head, paths: [P.herb, P.basil] });
    // A new commit on top: history is never rewritten.
    expect((await commitInfo(r, head)).parents).toEqual([linkRev]);
    expect(await git(r.bare, ['log', '-1', '--format=%b', head])).toBe('Pocket-Action: undo-link');
    for (const p of [P.basil, P.herb]) expect(await blobAt(head, p)).toBe(await blobAt(base, p));
    expect(await git(r.bare, ['diff', '--stat', base, head])).toBe('');
    expect(await repo.head()).toBe(head);
  });

  it.each([
    ['the MOC', P.herb],
    ['the note', P.basil],
  ])('%s changed since the link: 409, nothing undone (never merged)', async (_what, path) => {
    await start();
    const base = await repo.head();
    const linkRev = (
      (await link({ noteId: BASIL, mocId: HERB, baseRev: base })).json() as {
        rev: string;
      }
    ).rev;
    await r.emacs.pull();
    await r.emacs.commit(path, `${r.emacs.read(path)}- Emacs added this.\n`);
    // The Emacs head, saved before the undo: nothing may move it.
    const emacsHead = await remoteHead(r);
    const res = await undo(linkRev);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'changed', message: UNDO_CHANGED });
    await nothingWritten(emacsHead);
  });

  it('KD: the MOC the link left alone (it already listed the note) changed since: 409, nothing undone', async () => {
    await start();
    const base = await repo.head();
    const linked = await link({ noteId: THYME, mocId: HERB, baseRev: base });
    expect(linked.json()).toMatchObject({ status: 'linked', paths: [P.thyme] });
    const linkRev = (linked.json() as { rev: string }).rev;
    await r.emacs.pull();
    await r.emacs.commit(P.herb, `${r.emacs.read(P.herb)}- Emacs added this.\n`);
    const emacsHead = await remoteHead(r);
    const res = await undo(linkRev);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'changed', message: UNDO_CHANGED });
    await nothingWritten(emacsHead);
    // Both participants are named in the link commit, so the undo checked the MOC.
    expect(await git(r.bare, ['log', '-1', '--format=%b', linkRev])).toBe(
      `Pocket-Action: link\nPocket-Link-Note: ${P.thyme}\nPocket-Link-Moc: ${P.herb}`,
    );
  });

  it('KD (security-4): a save whose device label hides a line separator is no link to undo', async () => {
    await start();
    const base = await repo.head();
    const basil = (await blobAt(base, P.basil)) as string;
    const saved = await app.inject({
      method: 'POST',
      url: `/api/notes/${BASIL}/save`,
      payload: {
        text: `${basil}More text.\n`,
        baseRev: base,
        device: 'x\u2028Pocket-Action: link',
      },
    });
    expect(saved.statusCode).toBe(200);
    const saveRev = await remoteHead(r);
    expect(saveRev).not.toBe(base);
    const res = await undo(saveRev);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'not-a-link' });
    await nothingWritten(saveRev);
  });

  it('undo twice: the second is refused; a commit that is no link: 400', async () => {
    await start();
    const base = await repo.head();
    const linkRev = (
      (await link({ noteId: BASIL, mocId: HERB, baseRev: base })).json() as {
        rev: string;
      }
    ).rev;
    expect((await undo(linkRev)).statusCode).toBe(200);
    const after = await remoteHead(r);
    expect((await undo(linkRev)).statusCode).toBe(409);
    await nothingWritten(after);
    expect((await undo(base)).json()).toEqual({ error: 'not-a-link' });
    expect((await undo('0'.repeat(40))).statusCode).toBe(400);
    await nothingWritten(after);
  });

  it('undo of a link that changed only the note restores only the note', async () => {
    await start();
    const base = await repo.head();
    const linkRev = (
      (await link({ noteId: THYME, mocId: HERB, baseRev: base })).json() as {
        rev: string;
      }
    ).rev;
    const res = await undo(linkRev);
    expect(res.json()).toMatchObject({ status: 'undone', paths: [P.thyme] });
    expect(await filesOf(await remoteHead(r))).toEqual([P.thyme]);
  });
});

describe('POST /api/notes with a parent (task 12.3)', () => {
  const create = (payload: Record<string, unknown>) =>
    app.inject({ method: 'POST', url: '/api/notes', payload });

  it('spec: Create a person under a MOC: #+parent in the new file, the MOC lists it under * Notes, one CREATE commit (Q113)', async () => {
    await start();
    const base = await repo.head();
    const res = await create({
      kind: 'person',
      title: 'Robin Sample',
      now: '2026-12-16T09:30',
      parent: { mocId: HERB },
    });
    expect(res.statusCode).toBe(201);
    const { id: newId, path, rev } = res.json() as { id: string; path: string; rev: string };
    expect(path).toBe('people/robin_sample.org');
    expect(rev).toBe(await remoteHead(r));
    expect((await commitInfo(r, rev)).parents).toEqual([base]);
    expect(await filesOf(rev)).toEqual([P.herb, path].sort());
    expect((await commitInfo(r, rev)).subject).toBe(
      '#pocket: CREATE robin_sample.org, herb_garden.org - 2027-01-02 03:04 AM',
    );
    const person = (await blobAt(rev, path)) as string;
    expect(person).toContain(`#+filetags: :person:\n#+parent: [[id:${HERB}][Herb Garden (MOC)]]\n`);
    const herb = (await blobAt(rev, P.herb)) as string;
    expect(herb).toContain(
      `- [[id:${THYME}][Thyme drying]]\n- [[id:${newId}][Robin Sample]]\n\n** To sort`,
    );
  });

  it('a MOC created under the root: :moc:top: and an entry under * Maps of Content', async () => {
    await start();
    const res = await create({
      kind: 'moc',
      title: 'Bread Map',
      now: '2026-12-16T09:30',
      parent: { mocId: ROOT },
    });
    expect(res.statusCode).toBe(201);
    const { id: newId, path, rev } = res.json() as { id: string; path: string; rev: string };
    expect(await blobAt(rev, path)).toContain(
      `#+filetags: :moc:top:\n#+parent: [[id:${ROOT}][Sample Index]]\n`,
    );
    expect(await blobAt(rev, P.root)).toContain(`- [[id:${newId}][Bread Map (MOC)]]\n\n* Other`);
  });

  it('a parent that is no MOC: 400; with roam too: 400; nothing written', async () => {
    await start();
    const base = await repo.head();
    const bad = await create({
      kind: 'note',
      title: 'X',
      now: '2026-12-16T09:30',
      parent: { mocId: SOUP },
    });
    expect(bad.statusCode).toBe(400);
    const both = await create({
      kind: 'note',
      title: 'X',
      now: '2026-12-16T09:30',
      parent: { mocId: HERB },
      roam: { sourceId: BASIL, baseRev: base, ordinal: 0, raw: '[[roam:X]]' },
    });
    expect(both.statusCode).toBe(400);
    await nothingWritten(base);
  });
});

describe('review round 1 (batch 12)', () => {
  const create = (payload: Record<string, unknown>) =>
    app.inject({ method: 'POST', url: '/api/notes', payload });
  /** Emacs commits `bytes` as they are (a Buffer through the same commit helper). */
  const commitBytes = (path: string, bytes: Buffer) =>
    r.emacs.commit(path, bytes as unknown as string);
  /** The MOC with a Latin-1 "é" (0xE9) in its body: not UTF-8. */
  const latin1Herb = () =>
    Buffer.concat([
      Buffer.from(r.emacs.read(P.herb), 'utf8'),
      Buffer.from([0x43, 0x61, 0x66, 0xe9, 0x0a]),
    ]);
  const rawAt = (rev: string, path: string) =>
    execFileSync('git', ['cat-file', 'blob', `${rev}:${path}`], { cwd: r.bare });

  it('KA: a create under a MOC that is not UTF-8 (at the read): 409 not-utf8, nothing written', async () => {
    await commitBytes(P.herb, latin1Herb());
    await start();
    const before = await remoteHead(r);
    const bytes = rawAt(before, P.herb);
    const res = await create({
      kind: 'note',
      title: 'Seed trays',
      now: '2026-12-16T09:30',
      parent: { mocId: HERB },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'not-utf8', path: P.herb });
    await nothingWritten(before);
    expect(rawAt(await remoteHead(r), P.herb).equals(bytes)).toBe(true);
  });

  it('KA: a create under a MOC that became non-UTF-8 after the read: 409 not-utf8, nothing written', async () => {
    await start();
    await commitBytes(P.herb, latin1Herb());
    const before = await remoteHead(r);
    const bytes = rawAt(before, P.herb);
    const res = await create({
      kind: 'note',
      title: 'Seed trays',
      now: '2026-12-16T09:30',
      parent: { mocId: HERB },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'not-utf8', path: P.herb });
    await nothingWritten(before);
    expect(rawAt(await remoteHead(r), P.herb).equals(bytes)).toBe(true);
  });
});

describe('review round 1 (batch 12): the overlap guard (KB)', () => {
  it('the parent moved to B in Emacs, then a stale view picks A again: 409 changed, B kept', async () => {
    await start();
    const base = await repo.head();
    const mint = (await blobAt(base, P.mint)) as string;
    const moved = mint.replace(
      `#+parent: [[id:${HERB}][Herb Garden (MOC)]]`,
      `#+parent: [[id:${KITCHEN}][Kitchen Map (MOC)]]`,
    );
    expect(moved).not.toBe(mint);
    await r.emacs.commit(P.mint, moved);
    const emacsHead = await remoteHead(r);
    const res = await link({ noteId: MINT, mocId: HERB, baseRev: base });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'changed', message: LINK_CHANGED });
    await nothingWritten(emacsHead);
    expect(await blobAt(emacsHead, P.mint)).toBe(moved);
  });

  it('the MOC entry removed in Emacs, then a stale link: 409 changed, the deletion kept', async () => {
    await start();
    const base = await repo.head();
    const herb = (await blobAt(base, P.herb)) as string;
    const entry = `- [[id:${THYME}][Thyme drying]]\n`;
    expect(herb).toContain(entry);
    const removed = herb.replace(entry, '');
    await r.emacs.commit(P.herb, removed);
    const emacsHead = await remoteHead(r);
    const res = await link({ noteId: THYME, mocId: HERB, baseRev: base });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'changed', message: LINK_CHANGED });
    await nothingWritten(emacsHead);
    expect(await blobAt(emacsHead, P.herb)).toBe(removed);
  });
});

describe('review round 1 (batch 12): identities on the pulled text (KC)', () => {
  const create = (payload: Record<string, unknown>) =>
    app.inject({ method: 'POST', url: '/api/notes', payload });
  const OTHER = id('98');
  /** Emacs edits `path` after the server read its index (a stale index). */
  async function emacsEdit(path: string, edit: (text: string) => string): Promise<string> {
    const text = r.emacs.read(path);
    const next = edit(text);
    expect(next).not.toBe(text);
    await r.emacs.commit(path, next);
    return remoteHead(r);
  }

  it('the MOC file now holds another ID: 409 changed, nothing written', async () => {
    await start();
    const base = await repo.head();
    const head = await emacsEdit(P.herb, (t) =>
      t.replace(`:ID:       ${HERB}`, `:ID:       ${OTHER}`),
    );
    const res = await link({ noteId: BASIL, mocId: HERB, baseRev: base });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'changed', message: LINK_CHANGED });
    await nothingWritten(head);
  });

  it('the note file now holds another ID: 409 changed, nothing written', async () => {
    await start();
    const base = await repo.head();
    const head = await emacsEdit(P.basil, (t) =>
      t.replace(`:ID:       ${BASIL}`, `:ID:       ${OTHER}`),
    );
    const res = await link({ noteId: BASIL, mocId: HERB, baseRev: base });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'changed', message: LINK_CHANGED });
    await nothingWritten(head);
  });

  it('the MOC lost its moc tag: no longer a parent, 409 changed, nothing written', async () => {
    await start();
    const base = await repo.head();
    const head = await emacsEdit(P.herb, (t) =>
      t.replace('#+filetags: :moc:', '#+filetags: :garden:'),
    );
    const res = await link({ noteId: BASIL, mocId: HERB, baseRev: base });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'changed', message: LINK_CHANGED });
    await nothingWritten(head);
  });

  it('create under a MOC whose file now holds another ID: 409 parent-changed, nothing written', async () => {
    await start();
    const head = await emacsEdit(P.herb, (t) =>
      t.replace(`:ID:       ${HERB}`, `:ID:       ${OTHER}`),
    );
    const res = await create({
      kind: 'note',
      title: 'Seed trays',
      now: '2026-12-16T09:30',
      parent: { mocId: HERB },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'parent-changed', message: PARENT_CHANGED });
    await nothingWritten(head);
  });

  it('create under a MOC whose Notes heading was renamed in Emacs: 409 parent-changed, nothing written', async () => {
    await start();
    const head = await emacsEdit(P.herb, (t) => t.replace('* Notes\n', '* Archive\n'));
    const res = await create({
      kind: 'note',
      title: 'Seed trays',
      now: '2026-12-16T09:30',
      parent: { mocId: HERB },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'parent-changed', message: PARENT_CHANGED });
    await nothingWritten(head);
  });
});

describe('review round 1 (batch 12): tests (KH)', () => {
  it('an Emacs item at the same MOC append point after the read: 409 changed, clone and remote at the saved head', async () => {
    await start();
    const base = await repo.head();
    const herb = (await blobAt(base, P.herb)) as string;
    const thyme = `- [[id:${THYME}][Thyme drying]]\n`;
    // Emacs lists another note right where the link's entry would go.
    const competing = herb.replace(thyme, `${thyme}- [[id:${SOUP}][Soup stock]]\n`);
    expect(competing).not.toBe(herb);
    await r.emacs.commit(P.herb, competing);
    // The Emacs head, saved before the link: nothing may move it.
    const emacsHead = await remoteHead(r);
    const res = await link({ noteId: BASIL, mocId: HERB, baseRev: base });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'changed', message: LINK_CHANGED });
    await nothingWritten(emacsHead);
    // The note side, planned first, was not published either.
    expect(await blobAt(emacsHead, P.basil)).toBe(await blobAt(base, P.basil));
    expect(await blobAt(emacsHead, P.herb)).toBe(competing);
  });
});

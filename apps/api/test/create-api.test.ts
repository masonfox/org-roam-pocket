/**
 * Task 8.3 (and the API half of 8.4): POST /api/notes against a fixture remote
 * (a local bare repository built from fixtures/edge-notes). Each template
 * lands as one `#pocket:` commit touching only the new file; a file that
 * already exists (locally, or arriving with the pull) is never overwritten;
 * the roam link rewrite goes into the same commit and never joins
 * overlapping edits.
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, sep } from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  parseOrgDocument,
  renderTemplate,
  roamLinkSites,
  type TemplateKind,
} from '@org-roam-pocket/org';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WriteAccess } from '../src/config';
import type { GitResult } from '../src/git/exec';
import {
  MemoryConflictSink,
  NotesRepo,
  WORKTREE_INTERRUPTED,
  type NotesRepoOptions,
} from '../src/git/repo';
import { ServedIndex } from '../src/notes';
import { FtsStore } from '../src/search/store';
import { buildApp, refreshIndex, startup, WRITE_BLOCKED, WRITE_INTERRUPTED } from '../src/server';
import {
  APP_AUTHOR,
  BRANCH,
  commitInfo,
  git,
  makeRemote,
  remoteHead,
  type Remote,
} from './bare-remote';

const WRITES_ON: WriteAccess = { enabled: true, keyFile: '/run/secrets/notes_deploy_key' };
const NOW_TEXT = '2026-12-13T10:00';
const NOW = { year: 2026, month: 12, day: 13, hour: 10, minute: 0 };
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SERVER_TIME = new Date(2026, 11, 13, 21, 5);

let r: Remote;
let app: FastifyInstance;
let repo: NotesRepo;
let index: ServedIndex;

async function start(extra: Partial<NotesRepoOptions> = {}, writes: WriteAccess = WRITES_ON) {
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

const create = (payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/api/notes', payload: { now: NOW_TEXT, ...payload } });

/** Files changed by `rev` (relative to its parent), from the bare remote. */
async function filesOf(rev: string): Promise<string[]> {
  const out = await git(r.bare, [
    'diff-tree',
    '--no-commit-id',
    '--name-only',
    '-r',
    `${rev}^`,
    rev,
  ]);
  return out.split('\n').filter(Boolean);
}

type GitFn = (args: readonly string[], ...rest: unknown[]) => Promise<GitResult>;
/**
 * Replaces the repo's git runner: `fake` answers (or throws) for the commands
 * it picks and returns undefined to let the real git run.
 */
function gitSpy(
  fake: (
    args: readonly string[],
    real: () => Promise<GitResult>,
  ) => GitResult | Promise<GitResult> | undefined,
) {
  const target = repo as unknown as { git: GitFn };
  const real = target.git.bind(repo);
  return vi.spyOn(target, 'git').mockImplementation((args, ...rest) => {
    const answer = fake(args, () => real(args, ...rest));
    return answer === undefined ? real(args, ...rest) : Promise.resolve(answer);
  });
}

const show = (rev: string, path: string) => git(r.bare, ['show', `${rev}:${path}`]);
/** `git show` output trimmed; compare file text with the trailing newline dropped too. */
const trimEnd = (s: string) => s.replace(/\n+$/u, '');

describe('POST /api/notes: each template', () => {
  const cases: [TemplateKind, string, string][] = [
    ['note', 'Garden Plan', 'permanent/garden_plan.org'],
    ['literature', 'Sample Field Guide', 'literature/sample_field_guide.org'],
    ['moc', 'Sample Orchard', 'maps/sample_orchard.org'],
    ['person', 'Sam Example', 'people/sam_example.org'],
  ];
  for (const [kind, title, path] of cases) {
    it(`${kind}: writes ${path} from the template, one #pocket: CREATE commit touching only that file (Q113)`, async () => {
      await start();
      const before = await remoteHead(r);
      const res = await create({ kind, title, device: 'iPhone' });
      expect(res.statusCode).toBe(201);
      const body = res.json();
      expect(body).toMatchObject({ status: 'created', path });
      expect(body.id).toMatch(UUID_V4);
      const head = await remoteHead(r);
      expect(body.rev).toBe(head);
      const info = await commitInfo(r, head);
      // Exactly one commit, fast-forward on the previous head.
      expect(info.parents).toEqual([before]);
      expect(info.subject).toBe(`#pocket: CREATE ${path.split('/')[1]} - 2026-12-13 09:05 PM`);
      expect(info.author).toBe(`${APP_AUTHOR.name} <${APP_AUTHOR.email}>`);
      expect(await filesOf(head)).toEqual([path]);
      // The bytes are the template's, with the server's ID and the client's time.
      const want = renderTemplate(kind, { title, now: NOW, id: body.id });
      const raw = await git(r.bare, ['cat-file', 'blob', `${head}:${path}`]);
      expect(trimEnd(raw)).toBe(trimEnd(want.text));
      expect((await repo.readAt(head, path)) ?? '').toBe(want.text);
      expect(body.title).toBe(want.title);
      // The index knows the new note at once.
      expect(index.node(body.id)).toMatchObject({ file: path, title: want.title });
      expect(index.rev).toBe(head);
    });
  }

  it('commit body carries the device trailer, as saves do', async () => {
    await start();
    await create({ kind: 'note', title: 'Garden Plan', device: 'iPad' });
    const msg = await git(r.bare, ['log', '-1', '--format=%B', BRANCH]);
    expect(msg).toContain('Pocket-Device: iPad');
  });
});

describe('spec: Duplicate title (No overwrite)', () => {
  it('an existing file in the clone: 409 naming the note, nothing written or committed', async () => {
    await start();
    const before = await remoteHead(r);
    const res = await create({ kind: 'note', title: 'Sample Idea' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      error: 'exists',
      path: 'permanent/sample_idea.org',
      existing: {
        id: index.snapshot().nodes.find((n) => n.file === 'permanent/sample_idea.org')?.id,
        title: 'Sample Idea',
        path: 'permanent/sample_idea.org',
      },
    });
    expect(await remoteHead(r)).toBe(before);
    expect(await repo.head()).toBe(before);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
  });

  it('a file created elsewhere since the last index (arriving by the pull) is still a duplicate', async () => {
    await start();
    const emacsText =
      ':PROPERTIES:\n:ID:       emacs-made-1\n:END:\n#+title: Garden Plan\n\nWritten in Emacs.\n';
    const emacs = await r.emacs.commit('permanent/garden_plan.org', emacsText);
    expect(index.node('emacs-made-1')).toBeNull();
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      error: 'exists',
      existing: { id: 'emacs-made-1', title: 'Garden Plan', path: 'permanent/garden_plan.org' },
    });
    expect(await remoteHead(r)).toBe(emacs);
    expect(await show(emacs, 'permanent/garden_plan.org')).toBe(trimEnd(emacsText));
  });

  it('file names are compared ignoring case (a file system may not tell them apart)', async () => {
    await start();
    await r.emacs.commit('people/Sam_Example.org', '#+title: Sam\n');
    const res = await create({ kind: 'person', title: 'Sam Example' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      error: 'exists',
      path: 'people/Sam_Example.org',
      existing: null,
    });
  });

  it('the remote creates the same file between the pull and the push: theirs is kept, ours is not pushed', async () => {
    let emacsCommit = '';
    await start({
      hooks: {
        beforePush: async (attempt) => {
          if (attempt === 0) {
            emacsCommit = await r.emacs.commit(
              'permanent/garden_plan.org',
              '#+title: Garden Plan\n',
            );
          }
        },
      },
    });
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'exists', path: 'permanent/garden_plan.org' });
    expect(await remoteHead(r)).toBe(emacsCommit);
    expect(await repo.unpushedCount()).toBe(0);
    expect(await show(emacsCommit, 'permanent/garden_plan.org')).toBe('#+title: Garden Plan');
  });
});

describe('invalid input and refusals', () => {
  it('400 for an unknown template, an empty or unusable title, a bad time or no title', async () => {
    await start();
    const before = await remoteHead(r);
    const bad: Record<string, unknown>[] = [
      { kind: 'journal', title: 'X' },
      { kind: 'note', title: '' },
      { kind: 'note', title: '   ' },
      { kind: 'note', title: '???' },
      { kind: 'note', title: 'a\nb' },
      { kind: 'note', title: 'x'.repeat(201) },
      { kind: 'note', title: 'X', now: '2026-02-30T10:00' },
      { kind: 'note', title: 'X', now: '2026-12-13 10:00' },
      { kind: 'note' },
    ];
    for (const payload of bad) {
      const res = await create(payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
    const res = await create({ kind: 'note', title: '???' });
    expect(res.json()).toEqual({
      error: 'invalid title',
      message: 'The title needs a letter or digit to make a file name.',
    });
    expect(await remoteHead(r)).toBe(before);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
  });

  it('the client cannot choose the ID or the path: extra fields are dropped', async () => {
    await start();
    const res = await create({
      kind: 'note',
      title: 'Garden Plan',
      id: 'chosen',
      path: '../x.org',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().id).toMatch(UUID_V4);
    expect(res.json().path).toBe('permanent/garden_plan.org');
  });

  it('403 when writes are disabled', async () => {
    await start({}, { enabled: false, reason: 'no deploy key', message: 'Writes disabled' });
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    expect(res.statusCode).toBe(403);
  });

  it('an unreachable remote creates nothing (502): the duplicate check needs the latest remote', async () => {
    await start();
    const before = await repo.head();
    await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: 'unreachable', cause: 'repository unavailable' });
    expect(await repo.head()).toBe(before);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
  });
});

describe('push rejected: as the save flow', () => {
  it('a remote commit racing the push: fetch, rebase, push again; still one app commit', async () => {
    let emacsCommit = '';
    await start({
      hooks: {
        beforePush: async (attempt) => {
          if (attempt === 0) {
            emacsCommit = await r.emacs.commit('maps/sample_topic.org', '#+title: Raced\n');
          }
        },
      },
    });
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    expect(res.statusCode).toBe(201);
    const head = await remoteHead(r);
    expect((await commitInfo(r, head)).parents).toEqual([emacsCommit]);
    expect(await filesOf(head)).toEqual(['permanent/garden_plan.org']);
  });
});

/** A source note with roam links, committed by Emacs. */
const SOURCE = 'permanent/roam_source.org';
const SOURCE_TEXT = [
  ':PROPERTIES:',
  ':ID:       roam-source-1',
  ':END:',
  '#+title: Roam Source',
  '',
  'First [[roam:Worm Bin]] here.',
  '',
  'Second [[roam:Worm Bin]] there.',
  '',
  'A line Emacs may change.',
  '',
].join('\n');

describe('POST /api/notes with roam (task 8.4)', () => {
  async function withSource() {
    await start();
    await r.emacs.commit(SOURCE, SOURCE_TEXT);
    await repo.sync();
    await refreshIndex(repo, index);
    return { baseRev: await repo.head() };
  }

  it('spec: Create from a missing link: the note and the rewritten source in one CREATE commit (Q113)', async () => {
    const { baseRev } = await withSource();
    const sites = roamLinkSites(parseOrgDocument(SOURCE_TEXT));
    expect(sites).toHaveLength(2);
    const res = await create({
      kind: 'note',
      title: 'Worm Bin',
      roam: { sourceId: 'roam-source-1', baseRev, ordinal: 1, raw: '[[roam:Worm Bin]]' },
    });
    expect(res.statusCode).toBe(201);
    const { id } = res.json();
    const head = await remoteHead(r);
    expect((await commitInfo(r, head)).parents).toEqual([baseRev]);
    expect(await filesOf(head)).toEqual(['permanent/roam_source.org', 'permanent/worm_bin.org']);
    expect((await commitInfo(r, head)).subject).toBe(
      '#pocket: CREATE worm_bin.org, roam_source.org - 2026-12-13 09:05 PM',
    );
    // Only the tapped (second) link changed, byte for byte.
    expect(await repo.readAt(head, SOURCE)).toBe(
      SOURCE_TEXT.replace('Second [[roam:Worm Bin]]', `Second [[id:${id}][Worm Bin]]`),
    );
  });

  it('a non-overlapping change to the source since the read is merged', async () => {
    const { baseRev } = await withSource();
    const theirs = SOURCE_TEXT.replace('A line Emacs may change.', 'A line Emacs changed.');
    await r.emacs.commit(SOURCE, theirs);
    const res = await create({
      kind: 'note',
      title: 'Worm Bin',
      roam: { sourceId: 'roam-source-1', baseRev, ordinal: 0, raw: '[[roam:Worm Bin]]' },
    });
    expect(res.statusCode).toBe(201);
    const { id } = res.json();
    expect(await repo.readAt(await remoteHead(r), SOURCE)).toBe(
      theirs.replace('First [[roam:Worm Bin]]', `First [[id:${id}][Worm Bin]]`),
    );
  });

  it('overlapping edits are never joined: 409 source-changed, nothing created or committed', async () => {
    const { baseRev } = await withSource();
    const emacs = await r.emacs.commit(
      SOURCE,
      SOURCE_TEXT.replace(
        'First [[roam:Worm Bin]] here.',
        'First [[roam:Worm Bin]] edited in Emacs.',
      ),
    );
    const res = await create({
      kind: 'note',
      title: 'Worm Bin',
      roam: { sourceId: 'roam-source-1', baseRev, ordinal: 0, raw: '[[roam:Worm Bin]]' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'source-changed' });
    expect(await remoteHead(r)).toBe(emacs);
    expect(await repo.unpushedCount()).toBe(0);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
  });

  it('a link that is not at that place in the text: 409 source-changed, nothing written', async () => {
    const { baseRev } = await withSource();
    const res = await create({
      kind: 'note',
      title: 'Worm Bin',
      roam: { sourceId: 'roam-source-1', baseRev, ordinal: 2, raw: '[[roam:Worm Bin]]' },
    });
    expect(res.statusCode).toBe(409);
    expect(await remoteHead(r)).toBe(baseRev);
  });

  it('unknown source note: 404; unknown base commit: 400', async () => {
    const { baseRev } = await withSource();
    const raw = '[[roam:Worm Bin]]';
    const missing = await create({
      kind: 'note',
      title: 'Worm Bin',
      roam: { sourceId: 'nope', baseRev, ordinal: 0, raw },
    });
    expect(missing.statusCode).toBe(404);
    const unknownRev = await create({
      kind: 'note',
      title: 'Worm Bin',
      roam: { sourceId: 'roam-source-1', baseRev: 'f'.repeat(40), ordinal: 0, raw },
    });
    expect(unknownRev.statusCode).toBe(400);
    expect(await remoteHead(r)).toBe(baseRev);
  });
});

describe('a push race re-runs the whole create, never a file-by-file replay (review A)', () => {
  const RAW = '[[roam:Worm Bin]]';
  /** The source committed by Emacs and pulled; `race` runs before the first push only. */
  async function racing(race: () => Promise<string>) {
    const sink = new MemoryConflictSink();
    let competing = '';
    await start({
      conflicts: sink,
      hooks: {
        beforePush: async (attempt) => {
          if (attempt === 0) competing = await race();
        },
      },
    });
    await r.emacs.commit(SOURCE, SOURCE_TEXT);
    await repo.sync();
    await refreshIndex(repo, index);
    const baseRev = await repo.head();
    const res = await create({
      kind: 'note',
      title: 'Worm Bin',
      roam: { sourceId: 'roam-source-1', baseRev, ordinal: 1, raw: RAW },
    });
    return { res, sink, competing: () => competing };
  }

  async function nothingLeft(sink: MemoryConflictSink, head: string) {
    expect(await remoteHead(r)).toBe(head);
    expect(await repo.head()).toBe(head);
    expect(await repo.unpushedCount()).toBe(0);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
    expect(sink.items).toEqual([]);
    // The source is untouched: no dangling [[id:<new>]] link anywhere.
    expect(await repo.readAt(head, SOURCE)).toBe(SOURCE_TEXT);
  }

  it('roam create, the remote creates the same file (another ID) in the race: 409, source unchanged', async () => {
    const { res, sink, competing } = await racing(() =>
      r.emacs.commit('permanent/worm_bin.org', '#+title: Worm Bin\n'),
    );
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'exists', path: 'permanent/worm_bin.org' });
    await nothingLeft(sink, competing());
  });

  it('the same with a case variant of the file name arriving in the race', async () => {
    const { res, sink, competing } = await racing(() =>
      r.emacs.commit('permanent/Worm_Bin.org', '#+title: Worm Bin\n'),
    );
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'exists', path: 'permanent/Worm_Bin.org' });
    await nothingLeft(sink, competing());
  });

  it('roam create, an overlapping change to the source in the race: refused, nothing written', async () => {
    const emacsText = SOURCE_TEXT.replace(
      'Second [[roam:Worm Bin]] there.',
      'Second [[roam:Worm Bin]] moved.',
    );
    const { res, sink, competing } = await racing(() => r.emacs.commit(SOURCE, emacsText));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'source-changed' });
    const head = competing();
    expect(await remoteHead(r)).toBe(head);
    expect(await repo.unpushedCount()).toBe(0);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
    expect(sink.items).toEqual([]);
    expect(await repo.readAt('HEAD', 'permanent/worm_bin.org')).toBeNull();
    // The source is Emacs' version, on the remote and in the clone, with no app edit.
    expect(await repo.readAt(head, SOURCE)).toBe(emacsText);
    expect(await repo.readAt('HEAD', SOURCE)).toBe(emacsText);
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
  });

  it('roam create racing a non-overlapping source change: created on top, one commit, merged', async () => {
    const theirs = SOURCE_TEXT.replace('A line Emacs may change.', 'A line Emacs changed.');
    const { res, sink, competing } = await racing(() => r.emacs.commit(SOURCE, theirs));
    expect(res.statusCode).toBe(201);
    const { id } = res.json();
    const head = await remoteHead(r);
    expect((await commitInfo(r, head)).parents).toEqual([competing()]);
    expect(await filesOf(head)).toEqual(['permanent/roam_source.org', 'permanent/worm_bin.org']);
    expect(await repo.readAt(head, SOURCE)).toBe(
      theirs.replace('Second [[roam:Worm Bin]]', `Second [[id:${id}][Worm Bin]]`),
    );
    expect(sink.items).toEqual([]);
  });

  it('plain create racing the same file: 409 with no conflict record', async () => {
    const sink = new MemoryConflictSink();
    let competing = '';
    await start({
      conflicts: sink,
      hooks: {
        beforePush: async (attempt) => {
          if (attempt === 0)
            competing = await r.emacs.commit('permanent/garden_plan.org', '#+title: Theirs\n');
        },
      },
    });
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    expect(res.statusCode).toBe(409);
    expect(await remoteHead(r)).toBe(competing);
    expect(await repo.head()).toBe(competing);
    expect(await repo.unpushedCount()).toBe(0);
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
    expect(await repo.readAt(competing, 'permanent/garden_plan.org')).toBe('#+title: Theirs\n');
    expect(sink.items).toEqual([]);
  });
});

describe('a failed source write leaves nothing behind (review C)', () => {
  it('the new file is removed and the source restored, so the same title can be created later', async () => {
    await start();
    await r.emacs.commit(SOURCE, SOURCE_TEXT);
    await repo.sync();
    await refreshIndex(repo, index);
    const baseRev = await repo.head();
    // Storing the source fails after the new file was stored.
    const spy = gitSpy((args) =>
      args[0] === 'hash-object' && args.includes(`--path=${SOURCE}`)
        ? { code: 128, stdout: '', stderr: 'fatal: disk full (test)' }
        : undefined,
    );
    const roam = { sourceId: 'roam-source-1', baseRev, ordinal: 0, raw: '[[roam:Worm Bin]]' };
    try {
      const res = await create({ kind: 'note', title: 'Worm Bin', roam });
      expect(res.statusCode).toBe(500);
    } finally {
      spy.mockRestore();
    }
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
    expect(await repo.head()).toBe(baseRev);
    const again = await create({ kind: 'note', title: 'Worm Bin', roam });
    expect(again.statusCode).toBe(201);
  });
});

describe('every push rejected: a create is never left unpushed (review H)', () => {
  /** Rejects the next `times` pushes with a racing Emacs commit; then pushes go through. */
  async function contended(times: number) {
    const sink = new MemoryConflictSink();
    let left = 0;
    let raced = 0;
    await start({
      conflicts: sink,
      hooks: {
        beforePush: async () => {
          if (left <= 0) return;
          left--;
          raced++;
          await r.emacs.commit('maps/sample_topic.org', `#+title: Race ${raced}\n`);
        },
      },
    });
    await r.emacs.commit(SOURCE, SOURCE_TEXT);
    await repo.sync();
    await refreshIndex(repo, index);
    const baseRev = await repo.head();
    left = times;
    return { sink, baseRev, raced: () => raced };
  }

  async function nothingWritten(sink: MemoryConflictSink, path: string) {
    const head = await remoteHead(r);
    expect(await repo.head()).toBe(head);
    expect(await repo.unpushedCount()).toBe(0);
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
    expect(sink.items).toEqual([]);
    expect(await repo.readAt(head, path)).toBeNull();
    expect(await repo.readAt(head, SOURCE)).toBe(SOURCE_TEXT);
    // The next save pushes only its own change.
    const edited = SOURCE_TEXT.replace('A line Emacs may change.', 'A line the app changed.');
    const save = await app.inject({
      method: 'POST',
      url: `/api/notes/${encodeURIComponent('roam-source-1')}/save`,
      payload: { text: edited, baseRev: head },
    });
    expect(save.statusCode).toBe(200);
    const after = await remoteHead(r);
    expect((await commitInfo(r, after)).parents).toEqual([head]);
    expect(await filesOf(after)).toEqual([SOURCE]);
    expect(await repo.readAt(after, path)).toBeNull();
  }

  it('plain create: 503 busy, nothing created, the clone at the remote head, nothing to push', async () => {
    const { sink, raced } = await contended(4);
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    expect(raced()).toBe(4); // the first push and three retries
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      error: 'busy',
      message: 'The notes repository kept changing while creating. Nothing was created. Try again.',
    });
    await nothingWritten(sink, 'permanent/garden_plan.org');
  });

  it('roam create: 503 busy, the source untouched, no dangling link anywhere', async () => {
    const { sink, baseRev, raced } = await contended(4);
    const res = await create({
      kind: 'note',
      title: 'Worm Bin',
      roam: { sourceId: 'roam-source-1', baseRev, ordinal: 1, raw: '[[roam:Worm Bin]]' },
    });
    expect(raced()).toBe(4);
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ error: 'busy' });
    await nothingWritten(sink, 'permanent/worm_bin.org');
  });
});

describe('conflicts a refused create pulled are still reported (review I)', () => {
  it('an unpushed local commit that conflicts upstream, then a duplicate create: 409 with otherConflictIds', async () => {
    const sink = new MemoryConflictSink();
    await start({ conflicts: sink });
    // A local commit not pushed yet (as a Not-synced save leaves one)...
    writeFileSync(join(r.appDir, 'maps', 'sample_topic.org'), '#+title: Mine\n');
    await git(r.appDir, ['add', '--', 'maps/sample_topic.org']);
    await git(r.appDir, [
      '-c',
      'user.name=app',
      '-c',
      'user.email=app@example.com',
      'commit',
      '--quiet',
      '-m',
      '#pocket: UPDATE sample_topic.org',
    ]);
    // ...and an overlapping change from Emacs.
    await r.emacs.commit('maps/sample_topic.org', '#+title: Theirs\n');
    const res = await create({ kind: 'note', title: 'Sample Idea' });
    expect(res.statusCode).toBe(409);
    expect(sink.items.map((c) => c.path)).toEqual(['maps/sample_topic.org']);
    expect(res.json()).toMatchObject({ error: 'exists', otherConflictIds: [sink.items[0]!.id] });
  });
});

describe('a create is never on the local branch before the remote has it (review K)', () => {
  async function withSource(extra: Partial<NotesRepoOptions> = {}) {
    await start(extra);
    await r.emacs.commit(SOURCE, SOURCE_TEXT);
    await repo.sync();
    await refreshIndex(repo, index);
    return await repo.head();
  }
  const roamOf = (baseRev: string) => ({
    sourceId: 'roam-source-1',
    baseRev,
    ordinal: 1,
    raw: '[[roam:Worm Bin]]',
  });

  /** Nothing of the create anywhere; the next save (or sync) pushes only its own change. */
  async function untouched(baseRev: string, path: string) {
    expect(await repo.head()).toBe(baseRev);
    expect(await remoteHead(r)).toBe(baseRev);
    expect(await repo.unpushedCount()).toBe(0);
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
    expect(await repo.readAt('HEAD', SOURCE)).toBe(SOURCE_TEXT);
    const sync = await repo.sync();
    expect(sync.status).toBe('synced');
    expect(await remoteHead(r)).toBe(baseRev);
    const edited = SOURCE_TEXT.replace('A line Emacs may change.', 'A line the app changed.');
    const save = await app.inject({
      method: 'POST',
      url: `/api/notes/${encodeURIComponent('roam-source-1')}/save`,
      payload: { text: edited, baseRev },
    });
    expect(save.statusCode).toBe(200);
    const after = await remoteHead(r);
    expect((await commitInfo(r, after)).parents).toEqual([baseRev]);
    expect(await filesOf(after)).toEqual([SOURCE]);
    expect(await repo.readAt(after, path)).toBeNull();
  }

  /** git itself fails to run for the next push (as runGit rejects on a spawn error). */
  const throwOnce = () => {
    let left = 1;
    return gitSpy((args) => {
      if (args[0] !== 'push' || left <= 0) return undefined;
      left--;
      throw Object.assign(new Error('spawn git EAGAIN (test)'), { code: 'EAGAIN' });
    });
  };

  it('plain create, the push throws: 504 uncertain, HEAD, tree and remote unchanged, nothing replayed later', async () => {
    const baseRev = await withSource();
    const spy = throwOnce();
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(res.statusCode).toBe(504);
    await untouched(baseRev, 'permanent/garden_plan.org');
  });

  it('roam create, the push throws (504): the source is untouched and never published alone', async () => {
    const baseRev = await withSource();
    const spy = throwOnce();
    const res = await create({ kind: 'note', title: 'Worm Bin', roam: roamOf(baseRev) });
    spy.mockRestore();
    expect(res.statusCode).toBe(504);
    await untouched(baseRev, 'permanent/worm_bin.org');
  });

  it('the push hook throws (before git runs): 500 not-created, nothing sent', async () => {
    let left = 1;
    const baseRev = await withSource({
      hooks: {
        beforePush: async () => {
          if (left-- > 0) throw new Error('hook failed (test)');
        },
      },
    });
    const res = await create({ kind: 'note', title: 'Worm Bin', roam: roamOf(baseRev) });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({
      error: 'not-created',
      message: 'Could not create the note. Nothing was created.',
    });
    await untouched(baseRev, 'permanent/worm_bin.org');
  });

  it('a push failure git reports no ref status for, fetch still working: 504 uncertain, nothing left to replay (tests-4)', async () => {
    const baseRev = await withSource();
    await git(r.appDir, ['remote', 'set-url', '--push', 'origin', join(r.root, 'missing.git')]);
    const res = await create({ kind: 'note', title: 'Worm Bin', roam: roamOf(baseRev) });
    expect(res.statusCode).toBe(504);
    expect(res.json()).toMatchObject({ error: 'uncertain' });
    await git(r.appDir, ['config', '--unset', 'remote.origin.pushurl']);
    await untouched(baseRev, 'permanent/worm_bin.org');
  });

  it('the same (504) while the rollback git command fails (index.lock held): nothing published later', async () => {
    const baseRev = await withSource();
    await git(r.appDir, ['remote', 'set-url', '--push', 'origin', join(r.root, 'missing.git')]);
    const spy = gitSpy((args) =>
      args[0] === 'reset'
        ? {
            code: 128,
            stdout: '',
            stderr: "fatal: Unable to create '.git/index.lock': File exists.",
          }
        : undefined,
    );
    const res = await create({ kind: 'note', title: 'Worm Bin', roam: roamOf(baseRev) });
    spy.mockRestore();
    expect(res.statusCode).toBe(504);
    await git(r.appDir, ['config', '--unset', 'remote.origin.pushurl']);
    await untouched(baseRev, 'permanent/worm_bin.org');
  });

  it('building the commit fails: 500 not-created, and the clone is as before', async () => {
    const baseRev = await withSource();
    const spy = gitSpy((args) =>
      args[0] === 'commit-tree' ? { code: 128, stdout: '', stderr: 'fatal: test' } : undefined,
    );
    const res = await create({ kind: 'note', title: 'Worm Bin', roam: roamOf(baseRev) });
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ error: 'not-created' });
    await untouched(baseRev, 'permanent/worm_bin.org');
  });

  it('the push is accepted but the local fast-forward fails: 201, the repo stops, and a restart takes it', async () => {
    const baseRev = await withSource();
    const spy = gitSpy((args) =>
      args[0] === 'merge' && args[1] === '--ff-only' && !String(args[3] ?? '').startsWith('origin/')
        ? {
            code: 128,
            stdout: '',
            stderr: "fatal: Unable to create '.git/index.lock': File exists.",
          }
        : undefined,
    );
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(res.statusCode).toBe(201);
    const head = await remoteHead(r);
    expect(res.json().rev).toBe(head);
    expect(await filesOf(head)).toEqual(['permanent/garden_plan.org']);
    expect(repo.halted).toBe(true);
    expect(await git(r.appDir, ['rev-parse', 'HEAD'])).toBe(baseRev);
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
    // A restart (a new repo through the startup path) takes the create.
    await app.close();
    await start();
    expect((await repo.sync()).status).toBe('synced');
    expect(await repo.head()).toBe(head);
    expect(await remoteHead(r)).toBe(head);
  });
});

describe('a push whose answer was lost (review L)', () => {
  const TIMED_OUT: GitResult = { code: -1, stdout: '', stderr: 'git timed out' };

  it('the remote took the create, the answer timed out: 201, the clone on the create', async () => {
    await start();
    const baseRev = await repo.head();
    const spy = gitSpy((args, real) =>
      args[0] === 'push' ? real().then(() => TIMED_OUT) : undefined,
    );
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(res.statusCode).toBe(201);
    const head = await remoteHead(r);
    expect((await commitInfo(r, head)).parents).toEqual([baseRev]);
    expect(await filesOf(head)).toEqual(['permanent/garden_plan.org']);
    expect(res.json()).toMatchObject({ status: 'created', rev: head });
    expect(await repo.head()).toBe(head);
    expect(await repo.unpushedCount()).toBe(0);
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
    const got = await app.inject({ method: 'GET', url: `/api/notes/${res.json().id}` });
    expect(got.statusCode).toBe(200);
  });

  it('the same, and the check fails too: 504 uncertain, never "nothing was created"', async () => {
    await start();
    const baseRev = await repo.head();
    const spy = gitSpy((args, real) =>
      args[0] === 'push'
        ? real().then(async () => {
            // The connection is gone for the check as well.
            await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
            return TIMED_OUT;
          })
        : undefined,
    );
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(res.statusCode).toBe(504);
    expect(res.json()).toMatchObject({
      error: 'uncertain',
      message:
        'Could not confirm whether the note was created. If it was, it appears after the next sync.',
    });
    expect(res.json().message).not.toMatch(/Nothing was created/);
    // The local branch never took it; the next sync brings it from the remote.
    expect(await repo.head()).toBe(baseRev);
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
    await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);
    expect((await repo.sync()).status).toBe('synced');
    const head = await remoteHead(r);
    expect(await repo.head()).toBe(head);
    expect(await filesOf(head)).toEqual(['permanent/garden_plan.org']);
  });
});

describe('a create answers "nothing written" only when git says the branch refused it (review P)', () => {
  const TIMED_OUT: GitResult = { code: -1, stdout: '', stderr: 'git timed out' };
  /** The real push runs and lands; its answer is replaced by `lost`. */
  const lostAnswer =
    (lost: (real: GitResult) => GitResult = () => TIMED_OUT) =>
    (args: readonly string[], real: () => Promise<GitResult>) =>
      args[0] === 'push' ? real().then(lost) : undefined;

  async function landed() {
    const head = await remoteHead(r);
    expect(await filesOf(head)).toEqual(['permanent/garden_plan.org']);
    return head;
  }

  it('(a) the answer is lost and every local merge fails (index.lock): 201, the remote has it', async () => {
    await start();
    let pushed = false;
    const spy = gitSpy((args, real) => {
      if (args[0] === 'push') {
        pushed = true;
        return real().then(() => TIMED_OUT);
      }
      // After the push, every merge in the clone fails.
      return args[0] === 'merge' && pushed
        ? { code: 128, stdout: '', stderr: 'fatal: Unable to create .git/index.lock: File exists.' }
        : undefined;
    });
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(res.statusCode).toBe(201);
    const head = await landed();
    expect(res.json().rev).toBe(head);
  });

  for (const [name, fake] of [
    ['exits 128', () => ({ code: 128, stdout: '', stderr: 'fatal: test' })],
    [
      'throws',
      () => {
        throw new Error('spawn git EAGAIN (test)');
      },
    ],
  ] as const) {
    it(`(b) the answer is lost and the ancestry check ${name}: 504 uncertain, never "nothing written"`, async () => {
      await start();
      const lost = lostAnswer();
      const spy = gitSpy((args, real) =>
        args[0] === 'merge-base' && args[1] === '--is-ancestor' ? fake() : lost(args, real),
      );
      const res = await create({ kind: 'note', title: 'Garden Plan' });
      spy.mockRestore();
      expect(res.statusCode).toBe(504);
      expect(res.json()).toMatchObject({ error: 'uncertain' });
      await landed();
    });
  }

  it("(c) the answer is lost and the check's fetch throws: 504 uncertain", async () => {
    await start();
    let pushed = false;
    const spy = gitSpy((args, real) => {
      if (args[0] === 'push') {
        pushed = true;
        return real().then(() => TIMED_OUT);
      }
      if (args[0] === 'fetch' && pushed) throw new Error('spawn git EAGAIN (test)');
      return undefined;
    });
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(res.statusCode).toBe(504);
    await landed();
  });

  it('(d) the remote updates the branch only after the check fetched: 504 uncertain, the next sync brings it', async () => {
    await start();
    const baseRev = await repo.head();
    let late: (() => Promise<GitResult>) | null = null;
    const spy = gitSpy((args, real) => {
      if (args[0] === 'push') {
        // The push is killed by the time limit while the remote still works on it.
        late = real;
        return TIMED_OUT;
      }
      if (args[0] === 'fetch' && late) {
        const finish = late;
        late = null;
        // The check sees the old tip; then the remote finishes updating the branch.
        return real().then(async (fetched) => {
          const tracking = (await git(r.appDir, ['rev-parse', `origin/${BRANCH}`])).trim();
          await finish();
          // A killed push never updates the clone's remote-tracking ref.
          await git(r.appDir, ['update-ref', `refs/remotes/origin/${BRANCH}`, tracking]);
          return fetched;
        });
      }
      return undefined;
    });
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(res.statusCode).toBe(504);
    expect(res.json().message).not.toMatch(/Nothing was created/u);
    expect(await repo.head()).toBe(baseRev);
    const head = await landed();
    expect((await repo.sync()).status).toBe('synced');
    expect(await repo.head()).toBe(head);
  });

  it('(e) rejection-like text from a remote hook on an accepted push: 201, never a retry or a duplicate', async () => {
    await start();
    const spy = gitSpy(
      lostAnswer((real) => ({
        code: 1,
        stdout: real.stdout,
        stderr:
          'remote: ! [rejected] main -> main (non-fast-forward)\n' +
          'remote: hint: Updates were rejected; fetch first\n' +
          real.stderr,
      })),
    );
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(res.statusCode).toBe(201);
    const head = await landed();
    expect(res.json().rev).toBe(head);
    expect(await repo.head()).toBe(head);
  });
});

describe('a file name the repository ignores is never created (review R)', () => {
  async function withIgnore(rule: string) {
    await start();
    await r.emacs.commit(SOURCE, SOURCE_TEXT);
    await r.emacs.commit('.gitignore', `${rule}\n`);
    await repo.sync();
    await refreshIndex(repo, index);
    return await repo.head();
  }

  it('roam create of an ignored path: 409 ignored, the remote and the source unchanged', async () => {
    const baseRev = await withIgnore('permanent/worm_bin.org');
    const res = await create({
      kind: 'note',
      title: 'Worm Bin',
      roam: { sourceId: 'roam-source-1', baseRev, ordinal: 1, raw: '[[roam:Worm Bin]]' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      error: 'ignored',
      path: 'permanent/worm_bin.org',
      message:
        'The notes repository ignores this file name (permanent/worm_bin.org). Nothing was created.',
    });
    expect(await remoteHead(r)).toBe(baseRev);
    expect(await repo.head()).toBe(baseRev);
    expect(await repo.readAt(baseRev, SOURCE)).toBe(SOURCE_TEXT);
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
  });

  it('a pattern rule too (permanent/*.org): plain create refused', async () => {
    const baseRev = await withIgnore('permanent/garden_*.org');
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'ignored' });
    expect(await remoteHead(r)).toBe(baseRev);
  });

  it('checking the rules fails: refused, nothing written (fails closed)', async () => {
    await start();
    const baseRev = await repo.head();
    const spy = gitSpy((args) =>
      args[0] === 'check-ignore' ? { code: 128, stdout: '', stderr: 'fatal: test' } : undefined,
    );
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ error: 'not-created' });
    expect(await remoteHead(r)).toBe(baseRev);
  });
});

describe('an interrupted create can never be published later (review T)', () => {
  const ROAM_TITLE = 'Worm Bin';
  const NEW_PATH = 'permanent/worm_bin.org';

  /** A roam create paused just before its push; `release(fail)` lets it go on or die there. */
  async function pausedCreate(extra: Partial<NotesRepoOptions> = {}) {
    let release: (fail: boolean) => void = () => undefined;
    let paused: () => void = () => undefined;
    const atPush = new Promise<void>((resolve) => {
      paused = resolve;
    });
    await start({
      ...extra,
      hooks: {
        beforePush: () =>
          new Promise<void>((resolve, reject) => {
            release = (fail) => (fail ? reject(new Error('process killed (test)')) : resolve());
            paused();
          }),
      },
    });
    await r.emacs.commit(SOURCE, SOURCE_TEXT);
    await repo.sync();
    await refreshIndex(repo, index);
    const baseRev = await repo.head();
    const pending = create({
      kind: 'note',
      title: ROAM_TITLE,
      roam: { sourceId: 'roam-source-1', baseRev, ordinal: 1, raw: '[[roam:Worm Bin]]' },
    });
    await atPush;
    return { baseRev, pending, release: (fail: boolean) => release(fail) };
  }

  /** The clone as it is while the create waits: the branch, index and work tree untouched. */
  async function untouchedWhilePaused(baseRev: string) {
    expect(await git(r.appDir, ['rev-parse', `refs/heads/${BRANCH}`])).toContain(baseRev);
    expect(await git(r.appDir, ['diff', '--cached', '--name-only'])).toBe('');
    expect(await git(r.appDir, ['ls-files', '--', NEW_PATH])).toBe('');
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
    const { readFileSync } = await import('node:fs');
    expect(readFileSync(join(r.appDir, ...SOURCE.split('/')), 'utf8')).toBe(SOURCE_TEXT);
    // The attempted commit is on no ref at all.
    const refs = await git(r.appDir, ['for-each-ref', '--format=%(objectname)']);
    for (const sha of refs.split('\n').filter(Boolean)) {
      expect(await git(r.appDir, ['ls-tree', '-r', '--name-only', sha, '--', NEW_PATH])).toBe('');
    }
  }

  /** A fresh repo object on the same clone (the process restarted): its sync and save publish nothing of the create. */
  async function afterRestart(baseRev: string) {
    const fresh = new NotesRepo({
      dir: r.appDir,
      remote: r.bare,
      branch: BRANCH,
      author: APP_AUTHOR,
      now: () => SERVER_TIME,
    });
    await fresh.ensureClone();
    expect((await fresh.sync()).status).toBe('synced');
    expect(await remoteHead(r)).toBe(baseRev);
    const edited = SOURCE_TEXT.replace('A line Emacs may change.', 'A line the app changed.');
    const saved = await fresh.save(SOURCE, edited, { baseRev });
    expect(saved.status).toBe('saved');
    const after = await remoteHead(r);
    expect(await filesOf(after)).toEqual([SOURCE]);
    expect(await repo.readAt(after, NEW_PATH)).toBeNull();
    expect(await repo.readAt(after, SOURCE)).toBe(edited);
    return fresh;
  }

  it('paused before the push: HEAD, index, work tree and source bytes untouched', async () => {
    const { baseRev, pending, release } = await pausedCreate();
    await untouchedWhilePaused(baseRev);
    release(false);
    expect((await pending).statusCode).toBe(201);
  });

  it('the process dies at the push and restarts: its sync and save never publish the create', async () => {
    const { baseRev, pending, release } = await pausedCreate();
    await untouchedWhilePaused(baseRev);
    // The old process never gets further (its create is refused as not sent).
    release(true);
    expect((await pending).statusCode).toBe(500);
    await afterRestart(baseRev);
  });

  it('the temporary index cannot be removed: it is never the real index, and a restart clears it', async () => {
    await start();
    const spy = vi
      .spyOn(
        repo as unknown as { removeTempIndex: (f: string) => Promise<void> },
        'removeTempIndex',
      )
      .mockRejectedValue(new Error('EBUSY (test)'));
    // Paused and killed at the push, as above, with the index file left behind.
    let left = 1;
    (repo as unknown as { hooks: NonNullable<NotesRepoOptions['hooks']> }).hooks.beforePush =
      async () => {
        if (left-- > 0) throw new Error('process killed (test)');
      };
    await r.emacs.commit(SOURCE, SOURCE_TEXT);
    await repo.sync();
    await refreshIndex(repo, index);
    const baseRev = await repo.head();
    const res = await create({
      kind: 'note',
      title: ROAM_TITLE,
      roam: { sourceId: 'roam-source-1', baseRev, ordinal: 1, raw: '[[roam:Worm Bin]]' },
    });
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    const { readdirSync } = await import('node:fs');
    const leftovers = () =>
      readdirSync(join(r.appDir, '.git')).filter((n) => n.startsWith('pocket-create-'));
    expect(leftovers()).toHaveLength(1);
    await untouchedWhilePaused(baseRev);
    await afterRestart(baseRev);
    expect(leftovers()).toEqual([]);
  });
});

describe('only a definite refusal of the branch is "nothing written" (review U)', () => {
  const MAIN = `refs/heads/${BRANCH}`;
  /** The porcelain output of a push whose branch line is `line` (src taken from the push). */
  const porcelain = (args: readonly string[], flag: string, summary: string, dst = MAIN) => {
    const src = String(args[3] ?? '').split(':')[0];
    return {
      code: 1,
      stdout: `To ${r.bare}\n${flag}\t${src}:${dst}\t${summary}\nDone\n`,
      stderr: 'error: failed to push some refs\n',
    };
  };
  /** Each push in turn: 'real' runs it, a function answers instead (after running it when landed). */
  function pushes(
    plan: (
      | 'real'
      | { land: boolean; answer: (args: readonly string[], real: GitResult | null) => GitResult }
    )[],
  ) {
    let n = 0;
    const spy = gitSpy((args, real) => {
      if (args[0] !== 'push') return undefined;
      const step = plan[n++] ?? 'real';
      if (step === 'real') return undefined;
      return step.land
        ? real().then((r) => step.answer(args, r))
        : Promise.resolve(step.answer(args, null));
    });
    return { spy, count: () => n };
  }

  it('the push landed, the report went missing ([remote failure]): checked, 201', async () => {
    await start();
    const p = pushes([
      {
        land: true,
        answer: (args) => porcelain(args, '!', '[remote failure] (remote failed to report status)'),
      },
    ]);
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    p.spy.mockRestore();
    expect(res.statusCode).toBe(201);
    expect(p.count()).toBe(1);
    expect(await filesOf(await remoteHead(r))).toEqual(['permanent/garden_plan.org']);
  });

  it('[remote failure] and the remote takes it only after the check: 504 uncertain', async () => {
    await start();
    const baseRev = await repo.head();
    let late: (() => Promise<GitResult>) | null = null;
    let pushArgs: readonly string[] = [];
    const spy = gitSpy((args, real) => {
      if (args[0] === 'push') {
        late = real;
        pushArgs = args;
        return porcelain(args, '!', '[remote failure] (remote failed to report status)');
      }
      if (args[0] === 'fetch' && late) {
        const finish = late;
        late = null;
        return real().then(async (fetched) => {
          const tracking = (await git(r.appDir, ['rev-parse', `origin/${BRANCH}`])).trim();
          await finish();
          await git(r.appDir, ['update-ref', `refs/remotes/origin/${BRANCH}`, tracking]);
          return fetched;
        });
      }
      return undefined;
    });
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(pushArgs[0]).toBe('push');
    expect(res.statusCode).toBe(504);
    expect(res.json()).toMatchObject({ error: 'uncertain' });
    expect(await repo.head()).toBe(baseRev);
    expect(await filesOf(await remoteHead(r))).toEqual(['permanent/garden_plan.org']);
  });

  it('the remote declines the branch (pre-receive hook): one attempt, 502, nothing written', async () => {
    await start();
    const baseRev = await remoteHead(r);
    const p = pushes([
      {
        land: false,
        answer: (args) => porcelain(args, '!', '[remote rejected] (pre-receive hook declined)'),
      },
    ]);
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    p.spy.mockRestore();
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: 'unreachable', cause: 'rejected' });
    expect(p.count()).toBe(1);
    expect(await remoteHead(r)).toBe(baseRev);
  });

  for (const summary of [
    "[remote rejected] (cannot lock ref 'refs/heads/main': is at 0000 but expected 1111)",
    '[rejected] (non-fast-forward)',
  ]) {
    it(`a race on the branch (${summary.slice(0, 30)}…): retried, then 201`, async () => {
      await start();
      const baseRev = await remoteHead(r);
      const p = pushes([{ land: false, answer: (args) => porcelain(args, '!', summary) }, 'real']);
      const res = await create({ kind: 'note', title: 'Garden Plan' });
      p.spy.mockRestore();
      expect(res.statusCode).toBe(201);
      expect(p.count()).toBe(2);
      const head = await remoteHead(r);
      expect((await commitInfo(r, head)).parents).toEqual([baseRev]);
      expect(await filesOf(head)).toEqual(['permanent/garden_plan.org']);
    });
  }

  for (const [name, answer] of [
    [
      'another ref refused, the branch line missing',
      (args: readonly string[]) =>
        porcelain(args, '!', '[remote rejected] (hook declined)', 'refs/heads/other'),
    ],
    [
      'a cut-off summary',
      (args: readonly string[]) => porcelain(args, '!', '[remote rejected] (pre-rec'),
    ],
    ['an unknown summary', (args: readonly string[]) => porcelain(args, '!', '[no match]')],
  ] as const) {
    it(`${name}, the branch landed unreported: checked, 201`, async () => {
      await start();
      const p = pushes([{ land: true, answer }]);
      const res = await create({ kind: 'note', title: 'Garden Plan' });
      p.spy.mockRestore();
      expect(res.statusCode).toBe(201);
      expect(p.count()).toBe(1);
      expect(await filesOf(await remoteHead(r))).toEqual(['permanent/garden_plan.org']);
    });
  }
});

describe('after the push was sent, no exception is "nothing written" (review V)', () => {
  const TIMED_OUT: GitResult = { code: -1, stdout: '', stderr: 'git timed out' };

  it('the local merge after an accepted push throws synchronously: 201', async () => {
    await start();
    let pushed = false;
    const spy = gitSpy((args) => {
      if (args[0] === 'push') pushed = true;
      if (args[0] === 'merge' && pushed) throw new Error('synchronous failure (test)');
      return undefined;
    });
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(res.statusCode).toBe(201);
    expect(await filesOf(await remoteHead(r))).toEqual(['permanent/garden_plan.org']);
  });

  for (const lost of [false, true]) {
    it(`the clock throws after the push${lost ? ' (answer lost, checked)' : ''}: 201`, async () => {
      let pushed = false;
      await start({
        now: () => {
          if (pushed) throw new Error('clock failure (test)');
          return SERVER_TIME;
        },
      });
      const spy = gitSpy((args, real) => {
        if (args[0] !== 'push') return undefined;
        pushed = true;
        return lost ? real().then(() => TIMED_OUT) : undefined;
      });
      const res = await create({ kind: 'note', title: 'Garden Plan' });
      spy.mockRestore();
      expect(res.statusCode).toBe(201);
      expect(await filesOf(await remoteHead(r))).toEqual(['permanent/garden_plan.org']);
    });
  }

  it('the clock throws after a lost answer and the check cannot run: 504, never no-write', async () => {
    let pushed = false;
    await start({
      now: () => {
        if (pushed) throw new Error('clock failure (test)');
        return SERVER_TIME;
      },
    });
    const spy = gitSpy((args, real) => {
      if (args[0] === 'push') {
        pushed = true;
        return real().then(() => TIMED_OUT);
      }
      return args[0] === 'fetch' && pushed
        ? { code: 128, stdout: '', stderr: 'fatal: unable to access (test)' }
        : undefined;
    });
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(res.statusCode).toBe(504);
    expect(res.json()).toMatchObject({ error: 'uncertain' });
  });
});

describe('create errors are logged by name only (review X)', () => {
  /** Rebuilds the app with a logger whose lines are kept. */
  async function logged() {
    await start();
    await app.close();
    const lines: string[] = [];
    app = buildApp({
      repo,
      index,
      writes: WRITES_ON,
      logger: { level: 'info', stream: { write: (l: string) => void lines.push(l) } },
    });
    await app.ready();
    return lines;
  }

  it('a failing check-ignore: the operation and exit code, never its stderr or the path', async () => {
    const lines = await logged();
    const spy = gitSpy((args) =>
      args[0] === 'check-ignore'
        ? {
            code: 128,
            stdout: '',
            stderr: "fatal: pathspec 'permanent/garden_plan.org' is beyond a symbolic link",
          }
        : undefined,
    );
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    const all = lines.join('');
    expect(all).toContain('create failed before sending');
    expect(all).toContain('"op":"check-ignore"');
    expect(all).toContain('"code":128');
    for (const secret of ['garden_plan', 'pathspec', 'symbolic link', 'permanent/']) {
      expect(all).not.toContain(secret);
    }
  });

  it('a failing index refresh after a create: the error name, never its message or path', async () => {
    const lines = await logged();
    const spy = vi.spyOn(index, 'rebuild').mockImplementation(() => {
      throw Object.assign(
        new Error("ENOENT: no such file or directory, open '/notes/people/private_person.org'"),
        { code: 'ENOENT', path: '/notes/people/private_person.org' },
      );
    });
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    spy.mockRestore();
    expect(res.statusCode).toBe(201);
    const all = lines.join('');
    expect(all).toContain('index refresh failed');
    for (const secret of ['private_person', 'ENOENT', '/notes/', 'garden_plan']) {
      expect(all).not.toContain(secret);
    }
  });
});

describe('the index is rebuilt only from a real HEAD (review round 6)', () => {
  const NEW_PATH = 'permanent/worm_bin.org';

  /** A roam create whose index rebuilds throw from the push on, `times` times. */
  async function roamCreateWithFailingRebuilds(times: number) {
    let armed = false;
    await start({
      hooks: {
        beforePush: async () => {
          armed = true;
        },
      },
    });
    await r.emacs.commit(SOURCE, SOURCE_TEXT);
    await repo.sync();
    await refreshIndex(repo, index);
    const baseRev = await repo.head();
    let left = times;
    const real = index.rebuild.bind(index);
    const spy = vi.spyOn(index, 'rebuild').mockImplementation((...a) => {
      if (armed && left > 0) {
        left--;
        throw new Error('disk error (test)');
      }
      return real(...a);
    });
    const res = await create({
      kind: 'note',
      title: 'Worm Bin',
      roam: { sourceId: 'roam-source-1', baseRev, ordinal: 1, raw: '[[roam:Worm Bin]]' },
    });
    expect(res.statusCode).toBe(201);
    return { spy, id: res.json().id as string, rev: res.json().rev as string };
  }

  it('the rebuild after the create fails once, the source is read first: the rewritten source', async () => {
    const { spy, id, rev } = await roamCreateWithFailingRebuilds(1);
    const source = await app.inject({ method: 'GET', url: '/api/notes/roam-source-1' });
    expect(source.statusCode).toBe(200);
    expect(source.json().rev).toBe(rev);
    expect(source.json().text).toContain(`[[id:${id}][Worm Bin]]`);
    const note = await app.inject({ method: 'GET', url: `/api/notes/${id}` });
    expect(note.statusCode).toBe(200);
    expect(note.json().text).toBe(await repo.readAt(rev, NEW_PATH));
    spy.mockRestore();
  });

  it('the rebuild keeps failing: the new note and the source answer a temporary error, never 404 or the old link', async () => {
    const { spy, id, rev } = await roamCreateWithFailingRebuilds(Infinity);
    for (const url of [`/api/notes/${id}`, '/api/notes/roam-source-1']) {
      const got = await app.inject({ method: 'GET', url });
      expect(got.statusCode).toBe(503);
      expect(got.json()).toMatchObject({ error: 'stale' });
      expect(got.body).not.toContain('[[roam:Worm Bin]]');
    }
    // Not ready while the index is behind HEAD (review round 8).
    const behind = await app.inject({ method: 'GET', url: '/healthz' });
    expect(behind.statusCode).toBe(503);
    expect(behind.json()).toMatchObject({ error: 'index out of date' });
    // Once the disk recovers, the next read serves both from HEAD.
    spy.mockRestore();
    const source = await app.inject({ method: 'GET', url: '/api/notes/roam-source-1' });
    expect(source.statusCode).toBe(200);
    expect(source.json().text).toContain(`[[id:${id}][Worm Bin]]`);
    const note = await app.inject({ method: 'GET', url: `/api/notes/${id}` });
    expect(note.statusCode).toBe(200);
    expect(note.json().rev).toBe(rev);
    expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
  });
});

describe('a stale index with both blob reads failing is never "unchanged" (review round 7, correctness-5)', () => {
  it('an unchanged note while cat-file fails: 503 stale, never a 404; served once reads work', async () => {
    await start();
    await r.emacs.commit(SOURCE, SOURCE_TEXT);
    await repo.sync();
    await refreshIndex(repo, index);
    const other = index.snapshot().nodes.find((n) => n.level === 0 && n.file !== SOURCE)!;
    const rebuild = vi.spyOn(index, 'rebuild').mockImplementation(() => {
      throw new Error('disk error (test)');
    });
    const res = await create({ kind: 'note', title: 'Garden Plan' });
    expect(res.statusCode).toBe(201);
    expect(index.stale).toBe(true);
    const spy = gitSpy((args) =>
      args[0] === 'cat-file' && args[1] === 'blob'
        ? { code: 128, stdout: '', stderr: 'fatal: test' }
        : undefined,
    );
    const got = await app.inject({ method: 'GET', url: `/api/notes/${other.id}` });
    spy.mockRestore();
    expect(got.statusCode).toBe(503);
    expect(got.json()).toMatchObject({ error: 'stale' });
    rebuild.mockRestore();
    // Reads work again: unchanged since the index's commit, so served as indexed.
    const again = await app.inject({ method: 'GET', url: `/api/notes/${other.id}` });
    expect(again.statusCode).toBe(200);
    expect(again.json().text).toBe(await repo.readAt(res.json().rev, other.file));
  });
});

describe('a confirmed create the clone cannot take: answered, then stop and restart (review round 7)', () => {
  const NEW_PATH = 'permanent/worm_bin.org';
  const LOCKED: GitResult = {
    code: 128,
    stdout: '',
    stderr: "fatal: Unable to create '.git/index.lock': File exists.",
  };
  const quiet = () => undefined;
  /** The onFatal spy of the app the last restart() built. */
  let restartedFatal = vi.fn();

  /**
   * The app rebuilt over a fresh index (search store `fts`) with an onFatal
   * spy; `hooks` adds Fastify hooks before it is ready.
   */
  async function serve(
    fts: FtsStore | undefined = FtsStore.open(null, quiet),
    hooks?: (a: FastifyInstance) => void,
  ) {
    await app?.close();
    const onFatal = vi.fn();
    index = new ServedIndex(fts);
    await refreshIndex(repo, index, true);
    app = buildApp({ repo, index, writes: WRITES_ON, onFatal });
    hooks?.(app);
    await app.ready();
    return onFatal;
  }

  async function withSource() {
    await r.emacs.commit(SOURCE, SOURCE_TEXT);
    await repo.sync();
    await refreshIndex(repo, index);
    return await repo.head();
  }

  /**
   * The create's local fast-forwards (merges of a commit ID after the push)
   * fail: `times` of them. `calls` counts every git command from then on.
   */
  function ffFails(
    times = Infinity,
    fail: (real: () => Promise<GitResult>) => Promise<GitResult> = async () => LOCKED,
  ) {
    let pushed = false;
    let left = times;
    const ctl = { failed: 0, afterHalt: [] as string[] };
    const spy = gitSpy((args, real) => {
      if (repo.halted) ctl.afterHalt.push(args.join(' '));
      if (args[0] === 'push') pushed = true;
      if (
        args[0] === 'merge' &&
        pushed &&
        !String(args[3] ?? '').startsWith('origin/') &&
        left > 0
      ) {
        left--;
        ctl.failed++;
        return fail(real);
      }
      return undefined;
    });
    return Object.assign(ctl, { restore: () => spy.mockRestore() });
  }

  const roamCreate = (baseRev: string) =>
    create({
      kind: 'note',
      title: 'Worm Bin',
      roam: { sourceId: 'roam-source-1', baseRev, ordinal: 1, raw: '[[roam:Worm Bin]]' },
    });

  /** The new note and the rewritten source, read from HEAD at the create's commit. */
  async function servedFromHead(id: string, rev: string) {
    const note = await app.inject({ method: 'GET', url: `/api/notes/${id}` });
    expect(note.statusCode).toBe(200);
    expect(note.json().rev).toBe(rev);
    expect(note.json().text).toBe(await repo.readAt(rev, NEW_PATH));
    const source = await app.inject({ method: 'GET', url: '/api/notes/roam-source-1' });
    expect(source.statusCode).toBe(200);
    expect(source.json().text).toContain(`[[id:${id}][Worm Bin]]`);
    expect(source.json().text).not.toContain('Second [[roam:Worm Bin]]');
    expect(await repo.head()).toBe(rev);
    expect(index.rev).toBe(rev);
  }

  /**
   * A new repo, index and app over the same clone, through the startup path
   * (a restart). `prepare` runs on the new repo before startup (git spies).
   */
  async function restart(fts?: FtsStore, prepare?: () => void, writes: WriteAccess = WRITES_ON) {
    await app.close();
    repo = new NotesRepo({
      dir: r.appDir,
      remote: r.bare,
      branch: BRANCH,
      author: APP_AUTHOR,
      canPush: writes.enabled,
      now: () => SERVER_TIME,
    });
    prepare?.();
    index = new ServedIndex(fts);
    const log: string[] = [];
    await startup(repo, index, (m) => log.push(m));
    restartedFatal = vi.fn();
    app = buildApp({ repo, index, writes, onFatal: restartedFatal });
    await app.ready();
    return log;
  }

  it('the fast-forward fails once, then succeeds: 201 with HEAD and the index on the create before any read', async () => {
    await start();
    const onFatal = await serve();
    const baseRev = await withSource();
    const ff = ffFails(1);
    const res = await roamCreate(baseRev);
    ff.restore();
    expect(res.statusCode).toBe(201);
    const { id, rev } = res.json();
    expect(rev).toBe(await remoteHead(r));
    // Retried before the answer, not on a later read (tests-4).
    expect(ff.failed).toBe(1);
    expect(repo.halted).toBe(false);
    expect(await repo.head()).toBe(rev);
    expect(index.rev).toBe(rev);
    expect(index.node(id)).toBeTruthy();
    // The source first, then the new note: both post-create.
    const source = await app.inject({ method: 'GET', url: '/api/notes/roam-source-1' });
    expect(source.json()).toMatchObject({ rev });
    await servedFromHead(id, rev);
    expect(onFatal).not.toHaveBeenCalled();
  });

  it('it keeps failing: 201, onFatal once, then every request 503 restarting and no git or index work', async () => {
    await start();
    const fts = FtsStore.open(null, quiet);
    const onFatal = await serve(fts);
    const baseRev = await withSource();
    const rebuild = vi.spyOn(index, 'rebuild');
    const ftsSync = vi.spyOn(fts, 'sync');
    const ff = ffFails();
    const res = await roamCreate(baseRev);
    expect(res.statusCode).toBe(201);
    const { id, rev } = res.json();
    expect(res.json()).toMatchObject({ status: 'created', path: NEW_PATH });
    expect(rev).toBe(await remoteHead(r));
    expect(ff.failed).toBe(3);
    expect(repo.halted).toBe(true);
    expect(onFatal).toHaveBeenCalledTimes(1);
    // No index or search rebuild after the push: the old snapshot is never re-labeled.
    expect(rebuild).not.toHaveBeenCalled();
    expect(ftsSync).not.toHaveBeenCalled();
    expect(index.rev).toBe(baseRev);
    expect(fts.rev).toBe(baseRev);

    const requests = [
      { method: 'GET', url: '/healthz' },
      { method: 'GET', url: '/api/index' },
      { method: 'GET', url: `/api/notes/${id}` },
      { method: 'GET', url: '/api/notes/roam-source-1' },
      { method: 'GET', url: '/api/search?q=Worm' },
      { method: 'POST', url: '/api/sync' },
      {
        method: 'POST',
        url: `/api/notes/${id}/save`,
        payload: { text: 'A first line.\n', baseRev: rev },
      },
      {
        method: 'POST',
        url: '/api/notes',
        payload: {
          kind: 'note',
          title: 'Seed Tray',
          now: NOW_TEXT,
          roam: { sourceId: id, baseRev: rev, ordinal: 0, raw: '[[roam:Seed Tray]]' },
        },
      },
    ] as const;
    for (const req of requests) {
      const got = await app.inject(req);
      expect(got.statusCode, req.url).toBe(503);
      expect(got.json(), req.url).toMatchObject({ error: 'restarting' });
      // Never the pre-create source link.
      expect(got.body).not.toContain('[[roam:Worm Bin]]');
    }
    // A direct call on the repo refuses too: nothing runs git once stopped.
    await expect(repo.sync()).rejects.toThrow('restarting');
    await expect(refreshIndex(repo, index)).rejects.toThrow('restarting');
    expect(ff.afterHalt).toEqual([]);
    expect(rebuild).not.toHaveBeenCalled();
    expect(ftsSync).not.toHaveBeenCalled();
    expect(onFatal).toHaveBeenCalledTimes(1);
    ff.restore();
    // The clone was left as the failed fast-forwards left it: nothing pushed or lost.
    expect(await remoteHead(r)).toBe(rev);
  });

  /** Resolves once `check` is true (polled), or fails after `ms`. */
  async function until(check: () => boolean, ms = 10_000) {
    const end = Date.now() + ms;
    while (!check()) {
      if (Date.now() > end) throw new Error('timed out waiting');
      await new Promise((done) => setTimeout(done, 10));
    }
  }

  /** POSTs a create over a real socket to the listening app; never rejects. */
  function postCreate(port: number, body: Record<string, unknown>) {
    const req = request({
      host: '127.0.0.1',
      port,
      method: 'POST',
      path: '/api/notes',
      headers: { 'content-type': 'application/json' },
    });
    const answered = new Promise<number | null>((done) => {
      req.on('response', (res) => {
        res.resume();
        res.on('end', () => done(res.statusCode ?? null));
      });
      req.on('error', () => done(null));
    });
    req.end(JSON.stringify({ now: NOW_TEXT, ...body }));
    return { req, answered };
  }

  it('the client disconnects before the push is released: onFatal still runs, exactly once (review round 8)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((done) => (release = done));
    let atPush = false;
    await start({
      hooks: {
        beforePush: async () => {
          atPush = true;
          await gate;
        },
      },
    });
    let closed = false;
    const onFatal = await serve(undefined, (a) =>
      a.addHook('onRequest', async (_req, reply) => {
        reply.raw.once('close', () => (closed = true));
      }),
    );
    await app.listen({ host: '127.0.0.1', port: 0 });
    const ff = ffFails();
    const { req, answered } = postCreate((app.server.address() as AddressInfo).port, {
      kind: 'note',
      title: 'Worm Bin',
    });
    await until(() => atPush);
    req.destroy();
    expect(await answered).toBeNull();
    await until(() => closed);
    release();
    await until(() => onFatal.mock.calls.length > 0);
    ff.restore();
    expect(repo.halted).toBe(true);
    // The remote has the create; the halted server restarts to take it.
    expect(await show(await remoteHead(r), NEW_PATH)).toContain('Worm Bin');
    await new Promise((done) => setTimeout(done, 200));
    expect(onFatal).toHaveBeenCalledTimes(1);
  });

  it('on a connected request the 201 finishes before the single onFatal call (review round 8)', async () => {
    await start();
    const events: string[] = [];
    const onFatal = await serve(undefined, (a) =>
      a.addHook('onRequest', async (_req, reply) => {
        reply.raw.once('finish', () => events.push('finish'));
      }),
    );
    onFatal.mockImplementation(() => events.push('fatal'));
    await app.listen({ host: '127.0.0.1', port: 0 });
    const ff = ffFails();
    const { answered } = postCreate((app.server.address() as AddressInfo).port, {
      kind: 'note',
      title: 'Worm Bin',
    });
    expect(await answered).toBe(201);
    await until(() => events.includes('fatal'));
    ff.restore();
    await new Promise((done) => setTimeout(done, 100));
    expect(events).toEqual(['finish', 'fatal']);
    expect(onFatal).toHaveBeenCalledTimes(1);
  });

  it('a refresh and a sync queued behind the last merge attempt are refused: no rebuild, FTS write or git after the halt (review round 8)', async () => {
    await start();
    const fts = FtsStore.open(null, quiet);
    await serve(fts);
    const baseRev = await withSource();
    const rebuild = vi.spyOn(index, 'rebuild');
    const ftsSync = vi.spyOn(fts, 'sync');
    let release!: () => void;
    const gate = new Promise<void>((done) => (release = done));
    let reached!: () => void;
    const atLast = new Promise<void>((done) => (reached = done));
    let attempts = 0;
    const ff = ffFails(Infinity, async () => {
      if (++attempts === 3) {
        reached();
        await gate;
      }
      return LOCKED;
    });
    const answer = roamCreate(baseRev);
    await atLast;
    // Queued behind the create on the git queue, before it halts.
    const refresh = refreshIndex(repo, index).then(
      () => 'resolved',
      (err: Error) => err.name,
    );
    const sync = repo.sync().then(
      () => 'resolved',
      (err: Error) => err.name,
    );
    expect(repo.halted).toBe(false);
    release();
    expect((await answer).statusCode).toBe(201);
    expect(await refresh).toBe('RestartingError');
    expect(await sync).toBe('RestartingError');
    ff.restore();
    expect(repo.halted).toBe(true);
    expect(ff.afterHalt).toEqual([]);
    expect(rebuild).not.toHaveBeenCalled();
    expect(ftsSync).not.toHaveBeenCalled();
    expect(index.rev).toBe(baseRev);
  });

  it('a restart against that clone (startup path) serves the note and the rewritten source, and saves the new note', async () => {
    await start();
    await serve();
    const baseRev = await withSource();
    const ff = ffFails();
    const { id, rev } = (await roamCreate(baseRev)).json();
    ff.restore();
    expect(repo.halted).toBe(true);
    const log = await restart();
    expect(log).toContain('pull: synced');
    expect(repo.halted).toBe(false);
    // The startup pull fast-forwarded the clone (nothing unpushed) to the create.
    expect(await repo.unpushedCount()).toBe(0);
    await servedFromHead(id, rev);
    // The confirmed new ID is a save target and a roam source at once (finding 4).
    const note = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json();
    const save = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/save`,
      payload: { text: `${note.text}A first line [[roam:Seed Tray]].\n`, baseRev: rev },
    });
    expect(save.statusCode).toBe(200);
    const saved = save.json().rev as string;
    const seeded = await create({
      kind: 'note',
      title: 'Seed Tray',
      roam: { sourceId: id, baseRev: saved, ordinal: 0, raw: '[[roam:Seed Tray]]' },
    });
    expect(seeded.statusCode).toBe(201);
    expect(await repo.readAt(await remoteHead(r), NEW_PATH)).toContain(
      `[[id:${seeded.json().id}][Seed Tray]]`,
    );
  });

  describe('a fast-forward stopped at a held branch lock (security r7 repro, real git)', () => {
    const lock = () => join(r.appDir, '.git', 'refs', 'heads', `${BRANCH}.lock`);
    const status = () => git(r.appDir, ['status', '--porcelain', '--untracked-files=all']);
    const OTHER = 'permanent/other_note.org';
    /** Disk-backed search stores, closed before the temporary root is removed. */
    const stores: FtsStore[] = [];
    const diskStore = (dir: string) => {
      const s = FtsStore.open(dir, quiet);
      stores.push(s);
      return s;
    };
    afterEach(() => {
      for (const s of stores.splice(0)) s.close();
    });

    /**
     * Holds the branch ref's lock from the create's first fast-forward on:
     * real git checks out the new files, then cannot move the branch.
     */
    async function createUnderBranchLock() {
      await start();
      await serve();
      await r.emacs.commit(
        OTHER,
        ':PROPERTIES:\n:ID:       other-note-1\n:END:\n#+title: Other Note\n\nA plain line.\n',
      );
      const baseRev = await withSource();
      const ff = ffFails(Infinity, (real) => {
        writeFileSync(lock(), '');
        return real();
      });
      const res = await roamCreate(baseRev);
      ff.restore();
      expect(res.statusCode).toBe(201);
      expect(repo.halted).toBe(true);
      // The mixed tree: HEAD before the create, the create's files checked out.
      expect(await git(r.appDir, ['rev-parse', 'HEAD'])).toBe(baseRev);
      expect(await status()).toMatch(/A {2}permanent\/worm_bin\.org/u);
      expect(await status()).toMatch(/M {2}permanent\/roam_source\.org/u);
      return { baseRev, ...(res.json() as { id: string; rev: string }) };
    }

    it('every changed path is in a commit: put back to HEAD and indexed from HEAD while locked, then the pull takes the create', async () => {
      const { baseRev, id, rev } = await createUnderBranchLock();
      const cache = join(r.root, 'cache');
      const fts = diskStore(cache);
      // Restart with the lock still held and a cold search cache.
      const log = await restart(fts);
      expect(log.some((l) => l.startsWith('clone or pull failed'))).toBe(true);
      expect(repo.worktreeBlocked).toBe(false);
      expect(await status()).toBe('');
      // Not ready while the pull cannot take the create (review round 8).
      const locked = await app.inject({ method: 'GET', url: '/healthz' });
      expect(locked.statusCode).toBe(503);
      expect(locked.json()).toMatchObject({ error: 'not pulled since the server started' });
      expect(await repo.head()).toBe(baseRev);
      // Indexed from HEAD: neither the new note nor the rewritten link.
      expect(index.rev).toBe(baseRev);
      expect(index.node(id)).toBeNull();
      const source = await app.inject({ method: 'GET', url: '/api/notes/roam-source-1' });
      expect(source.json()).toMatchObject({ rev: baseRev, text: SOURCE_TEXT });
      const found = (await app.inject({ method: 'GET', url: '/api/search?q=Worm' })).json();
      expect(found.rev).toBe(baseRev);
      expect(found.groups.some((g: { id: string }) => g.id === id)).toBe(false);
      fts.close();
      const reopened = diskStore(cache);
      expect(reopened.rev).toBe(baseRev);
      reopened.close();
      // Once the lock is gone, a sync takes the create.
      rmSync(lock());
      expect((await app.inject({ method: 'POST', url: '/api/sync' })).statusCode).toBe(200);
      await servedFromHead(id, rev);
      const ready = await app.inject({ method: 'GET', url: '/healthz' });
      expect(ready.statusCode).toBe(200);
      expect(ready.json()).toMatchObject({ ok: true, rev });
    });

    it('an extra edit in no commit: kept byte for byte, never indexed, writes refused, /healthz 503', async () => {
      const { id, rev } = await createUnderBranchLock();
      const otherFile = join(r.appDir, ...OTHER.split('/'));
      const extra = `${readFileSync(otherFile, 'utf8')}An edit no commit has.\r\n`;
      writeFileSync(otherFile, extra);
      const newFile = join(r.appDir, ...NEW_PATH.split('/'));
      const newBytes = readFileSync(newFile);
      const fts = diskStore(join(r.root, 'cache'));
      rmSync(lock());
      const before = await status();
      const log = await restart(fts);
      expect(log).toContain(
        'writes refused, notes served read-only from HEAD: the notes checkout has changes in no commit (kept as they are)',
      );
      expect(repo.worktreeBlocked).toBe(true);
      // Nothing touched: the extra edit, the checked-out create and HEAD.
      expect(readFileSync(otherFile, 'utf8')).toBe(extra);
      expect(readFileSync(newFile).equals(newBytes)).toBe(true);
      expect(await status()).toBe(before);
      expect(await git(r.appDir, ['rev-parse', 'HEAD'])).not.toBe(rev);
      // Served read-only from HEAD (batch 8 Q94, batch 10): the work tree is
      // never indexed or searched, so the checked-out create is not there.
      const headNow = await git(r.appDir, ['rev-parse', 'HEAD']);
      expect(index.rev).toBe(headNow);
      expect(index.node(id)).toBeNull();
      expect(fts.rev).toBe(headNow);
      const health = await app.inject({ method: 'GET', url: '/healthz' });
      expect(health.statusCode).toBe(503);
      expect(health.json()).toMatchObject({ error: 'notes checkout has changes in no commit' });
      const save = await app.inject({
        method: 'POST',
        url: '/api/notes/roam-source-1/save',
        payload: { text: SOURCE_TEXT, baseRev: rev },
      });
      // Blocked before any ID lookup (review round 8): never a misleading 404.
      expect(save.statusCode).toBe(503);
      expect(save.json()).toEqual({ error: 'blocked', message: WRITE_BLOCKED });
      const second = await create({ kind: 'note', title: 'Seed Tray' });
      expect(second.statusCode).toBe(503);
      expect(second.json()).toMatchObject({ error: 'blocked' });
      const roam = await roamCreate(rev);
      expect(roam.statusCode).toBe(503);
      expect(roam.json()).toEqual({ error: 'blocked', message: WRITE_BLOCKED });
      await expect(repo.save(SOURCE, SOURCE_TEXT, { baseRev: rev })).rejects.toThrow(
        'changes in no commit',
      );
      const sync = await app.inject({ method: 'POST', url: '/api/sync' });
      expect(sync.statusCode).toBe(502);
      expect(sync.json()).toMatchObject({ status: 'not-synced' });
      expect(readFileSync(otherFile, 'utf8')).toBe(extra);
      expect(await status()).toBe(before);
      expect(await remoteHead(r)).toBe(rev);
      fts.close();
    });
  });

  describe('startup recovery decides before it touches anything (review round 8)', () => {
    const OTHER = 'permanent/other_note.org';
    const otherFile = () => join(r.appDir, ...OTHER.split('/'));
    const status = () => git(r.appDir, ['status', '--porcelain', '--untracked-files=all']);
    const health = async () => (await app.inject({ method: 'GET', url: '/healthz' })).json();

    const INTERRUPTED_LOG =
      "writes refused, notes served read-only from HEAD: a git operation was interrupted in the notes checkout; someone must finish or abort it by hand in the server's clone (kept as it is)";

    /** Blocked: nothing indexed, /healthz 503, saves and creates refused. */
    async function expectBlocked(log: string[], reason: 'changes' | 'interrupted' = 'changes') {
      expect(repo.worktreeBlocked).toBe(true);
      expect(repo.blockReason).toBe(reason);
      expect(log).toContain(
        reason === 'interrupted'
          ? INTERRUPTED_LOG
          : 'writes refused, notes served read-only from HEAD: the notes checkout has changes in no commit (kept as they are)',
      );
      // No path or note text in what is logged.
      expect(log.join('\n')).not.toMatch(/permanent|\.org|Sample|draft/iu);
      // Served read-only from HEAD (Q94).
      expect(index.rev).toBe(await git(r.appDir, ['rev-parse', 'HEAD']));
      const h = await app.inject({ method: 'GET', url: '/healthz' });
      expect(h.statusCode).toBe(503);
      const created = await create({ kind: 'note', title: 'Seed Tray' });
      expect(created.statusCode).toBe(503);
      expect(created.json()).toEqual({
        error: 'blocked',
        message: reason === 'interrupted' ? WRITE_INTERRUPTED : WRITE_BLOCKED,
      });
    }

    const MARKERS = [
      'rebase-merge',
      'rebase-apply',
      'MERGE_HEAD',
      'CHERRY_PICK_HEAD',
      'REVERT_HEAD',
      'sequencer',
    ];
    /** Everything an interrupted git operation keeps: markers, index stages, files, HEAD. */
    async function operationState() {
      // The real git directory: .git may be a file naming another (review round 10).
      const gitDir = await git(r.appDir, ['rev-parse', '--absolute-git-dir']);
      return {
        markers: MARKERS.filter((m) => existsSync(join(gitDir, m))).map((m) =>
          lstatSync(join(gitDir, m)).isDirectory()
            ? m
            : `${m} ${readFileSync(join(gitDir, m), 'utf8')}`,
        ),
        // Each file inside a marker directory, by relative name, with its
        // bytes (review round 11).
        markerFiles: MARKERS.filter(
          (m) => existsSync(join(gitDir, m)) && lstatSync(join(gitDir, m)).isDirectory(),
        ).flatMap((m) =>
          readdirSync(join(gitDir, m), { recursive: true, encoding: 'utf8' })
            .map((f) => join(m, f))
            .filter((f) => lstatSync(join(gitDir, f)).isFile())
            .sort()
            .map((f) => [f.split(sep).join('/'), readFileSync(join(gitDir, f))] as const),
        ),
        stage: await git(r.appDir, ['ls-files', '--stage']),
        status: await status(),
        head: await git(r.appDir, ['rev-parse', 'HEAD']),
        idea: readFileSync(join(r.appDir, 'permanent', 'sample_idea.org')),
      };
    }

    /** Restart on an interrupted operation: blocked, then an explicit sync too; nothing touched. */
    async function expectOperationKept() {
      const before = await operationState();
      expect(before.markers.length + (before.stage.match(/ [123]\t/u) ? 1 : 0)).toBeGreaterThan(0);
      const log = await restart();
      // Nothing touched by startup itself, checked before any sync (review round 11).
      expect(await operationState()).toEqual(before);
      await expectBlocked(log, 'interrupted');
      expect(log.join('\n')).not.toMatch(/permanent|\.org|Sample|abort --|rebase --/iu);
      const h = await app.inject({ method: 'GET', url: '/healthz' });
      expect(h.json()).toMatchObject({
        error: 'a git operation was interrupted in the notes checkout',
      });
      const sync = await app.inject({ method: 'POST', url: '/api/sync' });
      expect(sync.statusCode).toBe(502);
      expect(sync.json()).toMatchObject({ status: 'not-synced', message: WORKTREE_INTERRUPTED });
      expect(await operationState()).toEqual(before);
    }

    /** A remote commit to sample_idea.org and a local one the remote lacks (fetched, not pulled). */
    async function divergedIdea() {
      await start();
      const idea = 'permanent/sample_idea.org';
      const ideaFile = join(r.appDir, ...idea.split('/'));
      const text = readFileSync(ideaFile, 'utf8');
      writeFileSync(ideaFile, `${text}A local line.\n`);
      await git(r.appDir, ['commit', '--quiet', '-am', 'local'], APP_AUTHOR);
      const local = await git(r.appDir, ['rev-parse', 'HEAD']);
      await r.emacs.commit(idea, `${text}A remote line.\n`);
      await git(r.appDir, ['fetch', '--quiet', 'origin']);
      return { idea, ideaFile, text, local };
    }

    it('a merge in progress with a clean tree (MERGE_HEAD alone): blocked, markers and stages kept (review round 9)', async () => {
      const { local } = await divergedIdea();
      await git(r.appDir, ['checkout', '--quiet', '-B', BRANCH, `origin/${BRANCH}`]);
      // A merge that changes only ancestry: the tree stays HEAD's.
      await git(r.appDir, ['merge', '--no-commit', '--no-ff', '-s', 'ours', local]);
      expect(existsSync(join(r.appDir, '.git', 'MERGE_HEAD'))).toBe(true);
      expect(await status()).toBe('');
      await expectOperationKept();
    });

    it('unmerged stages whose file bytes equal HEAD, no marker: blocked, the stages kept (review round 9)', async () => {
      const { idea, ideaFile } = await divergedIdea();
      const headBytes = readFileSync(ideaFile);
      await expect(git(r.appDir, ['merge', `origin/${BRANCH}`])).rejects.toThrow();
      // Only the conflict stages are left: no marker, and the file is HEAD's bytes.
      for (const f of ['MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE']) {
        rmSync(join(r.appDir, '.git', f), { force: true });
      }
      writeFileSync(ideaFile, headBytes);
      expect(await git(r.appDir, ['ls-files', '--stage', '--', idea])).toMatch(
        / 1\t.* 2\t.* 3\t/su,
      );
      // The unmerged entry is the only cause (review round 10).
      expect((await operationState()).markers).toEqual([]);
      await expectOperationKept();
    });

    // Each marker blocks on its own: exactly one, a clean tree, no unmerged
    // entry (review round 10).
    for (const marker of MARKERS) {
      it(`exactly one marker, ${marker}, tree clean, no unmerged entry: blocked at startup and at an explicit sync, nothing changed (review round 10)`, async () => {
        await start();
        const gitDir = join(r.appDir, '.git');
        if (marker === 'rebase-merge' || marker === 'rebase-apply' || marker === 'sequencer') {
          mkdirSync(join(gitDir, marker));
        } else {
          writeFileSync(join(gitDir, marker), `${await repo.head()}\n`);
        }
        const state = await operationState();
        expect(state.markers.map((m) => m.split(' ')[0])).toEqual([marker]);
        expect(state.status).toBe('');
        expect(state.stage).not.toMatch(/ [123]\t/u);
        await expectOperationKept();
      });
    }

    it('a rebase directory alongside MERGE_HEAD, tree clean: blocked, never aborted (review round 9)', async () => {
      const { local } = await divergedIdea();
      await git(r.appDir, ['checkout', '--quiet', '-B', BRANCH, 'HEAD~1']);
      await git(r.appDir, ['commit', '--quiet', '--allow-empty', '-m', 'local'], APP_AUTHOR);
      // A rebase stopped by a failing --exec step: the tree is clean.
      await expect(
        git(r.appDir, ['rebase', '--exec', 'exit 1', `origin/${BRANCH}`]),
      ).rejects.toThrow();
      expect(existsSync(join(r.appDir, '.git', 'rebase-merge'))).toBe(true);
      await git(r.appDir, ['merge', '--no-commit', '--no-ff', '-s', 'ours', local]);
      expect(existsSync(join(r.appDir, '.git', 'MERGE_HEAD'))).toBe(true);
      expect(await status()).toBe('');
      await expectOperationKept();
    });

    it('a separate git directory (.git a file): its rebase directory blocks, tree clean (review round 10)', async () => {
      await start();
      const separate = join(r.root, 'separate.git');
      await git(r.appDir, ['init', '--quiet', '--separate-git-dir', separate]);
      expect(lstatSync(join(r.appDir, '.git')).isFile()).toBe(true);
      await git(r.appDir, ['commit', '--quiet', '--allow-empty', '-m', 'local'], APP_AUTHOR);
      // A rebase stopped by a failing --exec step: the tree is clean.
      await expect(
        git(r.appDir, ['rebase', '--exec', 'exit 1', `origin/${BRANCH}`]),
      ).rejects.toThrow();
      expect(existsSync(join(separate, 'rebase-merge'))).toBe(true);
      expect((await operationState()).markerFiles.map(([f]) => f)).toContain(
        'rebase-merge/git-rebase-todo',
      );
      expect(await status()).toBe('');
      await expectOperationKept();
    });

    it('a git directory that cannot be resolved blocks (review round 10)', async () => {
      await start();
      const log = await restart(undefined, () => {
        gitSpy((args) =>
          args[0] === 'rev-parse' && args[1] === '--absolute-git-dir'
            ? { code: 128, stdout: '', stderr: 'fatal: (test)' }
            : undefined,
        );
      });
      expect(repo.worktreeBlocked).toBe(true);
      expect(repo.blockReason).toBe('changes');
      expect(log.join('\n')).toContain('writes refused, notes served read-only from HEAD');
    });

    it('a git directory path that is not UTF-8 blocks, never checked under a lossy decoding (review round 11)', async () => {
      await start();
      // As on POSIX, a parent directory whose name holds byte 0xff.
      const raw = Buffer.concat([
        Buffer.from(join(r.root, 'odd')),
        Buffer.from([0xff]),
        Buffer.from('/separate.git\n'),
      ]);
      const log = await restart(undefined, () => {
        gitSpy((args) =>
          args[0] === 'rev-parse' && args[1] === '--absolute-git-dir'
            ? { code: 0, stdout: raw.toString('utf8'), stderr: '', raw }
            : undefined,
        );
      });
      expect(repo.worktreeBlocked).toBe(true);
      expect(log.join('\n')).toContain('writes refused, notes served read-only from HEAD');
    });

    /** A clone whose work tree holds a commit's files with HEAD one behind (all in a commit). */
    async function recoverableMixedTree() {
      await start();
      await r.emacs.commit(
        OTHER,
        ':PROPERTIES:\n:ID:       other-note-1\n:END:\n#+title: Other Note\n\nA plain line.\n',
      );
      const parent = await repo.head();
      await repo.sync();
      // As a fast-forward stopped at the branch ref leaves it.
      await git(r.appDir, ['update-ref', `refs/heads/${BRANCH}`, parent]);
      expect(await status()).toMatch(/A {2}permanent\/other_note\.org/u);
      return parent;
    }

    it('a staged-only unique edit: the exact :0: blob and the file bytes survive startup and a refused sync', async () => {
      await start();
      await r.emacs.commit(OTHER, '#+title: Other Note\n\nA plain line.\n');
      await repo.sync();
      const headBytes = readFileSync(otherFile());
      writeFileSync(otherFile(), '#+title: Other Note\n\nA staged line in no commit.\n');
      await git(r.appDir, ['add', '--', OTHER]);
      const blob = await git(r.appDir, ['rev-parse', `:0:${OTHER}`]);
      writeFileSync(otherFile(), headBytes); // only the index has the edit
      const before = await status();
      const log = await restart();
      await expectBlocked(log);
      const sync = await app.inject({ method: 'POST', url: '/api/sync' });
      expect(sync.statusCode).toBe(502);
      expect(await git(r.appDir, ['rev-parse', `:0:${OTHER}`])).toBe(blob);
      expect(await git(r.appDir, ['cat-file', 'blob', blob])).toContain(
        'A staged line in no commit.',
      );
      expect(readFileSync(otherFile()).equals(headBytes)).toBe(true);
      expect(await status()).toBe(before);
    });

    it('a failed ls-files blocks: never read as "nothing there", the recoverable tree kept as it is', async () => {
      await recoverableMixedTree();
      const before = await status();
      const log = await restart(undefined, () => {
        gitSpy((args) =>
          args[0] === 'ls-files' ? { code: 128, stdout: '', stderr: 'fatal: test' } : undefined,
        );
      });
      await expectBlocked(log);
      vi.restoreAllMocks();
      expect(await status()).toBe(before);
    });

    it('one failed ls-files blocks for the rest of the process: no later pass acts until an explicit sync (review round 9)', async () => {
      await recoverableMixedTree();
      const before = await status();
      const head = await git(r.appDir, ['rev-parse', 'HEAD']);
      let failed = 0;
      const log = await restart(undefined, () => {
        gitSpy((args) => {
          if (args[0] !== 'ls-files' || failed > 0) return undefined;
          failed++;
          return { code: 128, stdout: '', stderr: 'fatal: test' };
        });
      });
      expect(failed).toBe(1);
      // Startup's pull and refresh did not try again.
      await expectBlocked(log);
      const passes = [
        () => app.inject({ method: 'GET', url: '/api/index' }),
        () => app.inject({ method: 'GET', url: '/api/notes/other-note-1' }),
        () => app.inject({ method: 'GET', url: '/api/search?q=plain' }),
        () => app.inject({ method: 'GET', url: '/healthz' }),
        () => refreshIndex(repo, index).catch(() => undefined),
        () => refreshIndex(repo, index, true).catch(() => undefined),
        () => repo.sync(),
      ];
      for (const pass of passes) {
        await pass();
        expect(repo.worktreeBlocked).toBe(true);
        expect(index.rev).toBe(head);
        expect(await status()).toBe(before);
        expect(await git(r.appDir, ['rev-parse', 'HEAD'])).toBe(head);
      }
      vi.restoreAllMocks();
      // Only an explicit sync tries again, and then recovers.
      const sync = await app.inject({ method: 'POST', url: '/api/sync' });
      expect(sync.statusCode).toBe(200);
      expect(repo.worktreeBlocked).toBe(false);
      expect(await status()).toBe('');
      expect(index.rev).toBe(await remoteHead(r));
    });

    /**
     * Two tracked notes changed by remote commits whose files and stages are
     * checked out while HEAD is still before them (all in a commit), and a
     * restart whose first `restore` (sample_idea.org, first in path order)
     * is followed by `change` on the second note: the per-path recheck must
     * catch it before that note is touched (review round 9, tests-2).
     */
    async function restartChangingSecond(change: (file: string) => Promise<void>) {
      await start();
      const parent = await repo.head();
      for (const path of ['permanent/sample_idea.org', 'permanent/tagged_map.org']) {
        const file = join(r.appDir, ...path.split('/'));
        await r.emacs.commit(path, `${readFileSync(file, 'utf8')}A line from the remote.\n`);
      }
      await repo.sync();
      await git(r.appDir, ['update-ref', `refs/heads/${BRANCH}`, parent]);
      expect(await status()).toBe('M  permanent/sample_idea.org\nM  permanent/tagged_map.org');
      const second = join(r.appDir, 'permanent', 'tagged_map.org');
      const restores: string[] = [];
      const log = await restart(undefined, () => {
        gitSpy((args, real) => {
          if (args[0] !== 'restore') return undefined;
          restores.push(args[args.length - 1] ?? '');
          return real().then(async (res) => {
            if (restores.length === 1) await change(second);
            return res;
          });
        });
      });
      vi.restoreAllMocks();
      await expectBlocked(log);
      // Only the first note was put back; the second was never restored.
      expect(restores).toEqual(['permanent/sample_idea.org']);
      return second;
    }

    it('a work-only change to a second path after the first restore: blocked, its bytes kept, no second restore', async () => {
      const bytes = Buffer.from('#+title: Tagged Map\n\nA work-tree line in no commit.\r\n');
      let staged = '';
      const second = await restartChangingSecond(async (file) => {
        staged = await git(r.appDir, ['rev-parse', ':0:permanent/tagged_map.org']);
        writeFileSync(file, bytes);
      });
      expect(readFileSync(second).equals(bytes)).toBe(true);
      expect(await git(r.appDir, ['rev-parse', ':0:permanent/tagged_map.org'])).toBe(staged);
    });

    it('a stage-only change to a second path after the first restore: blocked, the exact blob and file kept, no second restore', async () => {
      let blob = '';
      let fileBytes = Buffer.alloc(0);
      const second = await restartChangingSecond(async (file) => {
        fileBytes = readFileSync(file);
        writeFileSync(file, '#+title: Tagged Map\n\nA staged line in no commit.\n');
        await git(r.appDir, ['add', '--', 'permanent/tagged_map.org']);
        blob = await git(r.appDir, ['rev-parse', ':0:permanent/tagged_map.org']);
        writeFileSync(file, fileBytes); // only the index has the change
      });
      expect(await git(r.appDir, ['rev-parse', ':0:permanent/tagged_map.org'])).toBe(blob);
      expect(await git(r.appDir, ['cat-file', 'blob', blob])).toContain(
        'A staged line in no commit.',
      );
      expect(readFileSync(second).equals(fileBytes)).toBe(true);
    });

    it('the changed paths are never put on one command line: 600 long paths past the Windows limit (review round 9)', async () => {
      await start();
      const IDEA = 'permanent/sample_idea.org';
      const calls: string[] = [];
      gitSpy((args) => {
        calls.push(args.join(' '));
        return undefined;
      });
      const paths = Array.from(
        { length: 600 },
        (_, i) => `permanent/${'a_generated_note_with_a_long_name_'.padEnd(60, 'x')}_${i}.org`,
      );
      expect(paths.join(' ').length).toBeGreaterThan(32_767);
      const target = repo as unknown as {
        allCommitted(
          e: Map<string, { staged: null; work: null }>,
          head: Map<string, string>,
        ): Promise<boolean>;
        pathsIn(rev: string, paths: readonly string[]): Promise<Map<string, string>>;
      };
      const absent = new Map(paths.map((p) => [p, { staged: null, work: null }] as const));
      const inHead = await target.pathsIn('HEAD', [...paths, IDEA]);
      expect(await target.allCommitted(absent, inHead)).toBe(true);
      expect([...inHead]).toEqual([[IDEA, await git(r.appDir, ['rev-parse', `HEAD:${IDEA}`])]]);
      // One whole-tree read per revision, never the path list.
      expect(calls.filter((c) => c.startsWith('ls-tree'))).toHaveLength(2);
      expect(Math.max(...calls.map((c) => c.length))).toBeLessThan(200);
    });

    it('an interrupted rebase with a unique edit: not aborted, the bytes kept, blocked', async () => {
      await start();
      const idea = 'permanent/sample_idea.org';
      const ideaFile = join(r.appDir, ...idea.split('/'));
      const text = readFileSync(ideaFile, 'utf8');
      writeFileSync(ideaFile, `${text}A local line.\n`);
      await git(r.appDir, ['commit', '--quiet', '-am', 'local'], APP_AUTHOR);
      await r.emacs.commit(idea, `${text}A remote line.\n`);
      await git(r.appDir, ['fetch', '--quiet', 'origin']);
      await expect(git(r.appDir, ['rebase', `origin/${BRANCH}`])).rejects.toThrow();
      const resolution = `${text}A resolution in no commit.\n`;
      writeFileSync(ideaFile, resolution);
      const log = await restart();
      await expectBlocked(log, 'interrupted');
      expect(existsSync(join(r.appDir, '.git', 'rebase-merge'))).toBe(true);
      expect(readFileSync(ideaFile, 'utf8')).toBe(resolution);
    });

    it('a file that appears after the first path is put back: kept byte for byte, blocked', async () => {
      await recoverableMixedTree();
      const late = join(r.appDir, 'permanent', 'late_draft.org');
      const lateText = '#+title: Late Draft\n\nWritten during recovery.\n';
      const log = await restart(undefined, () => {
        gitSpy((args, real) => {
          if (args[0] !== 'restore') return undefined;
          return real().then((res) => {
            if (!existsSync(late)) writeFileSync(late, lateText);
            return res;
          });
        });
      });
      await expectBlocked(log);
      vi.restoreAllMocks();
      expect(readFileSync(late, 'utf8')).toBe(lateText);
      // The verified path was put back; only the late file is left.
      expect(await status()).toBe('?? permanent/late_draft.org');
    });

    it('the recoverable tree alone is put back and indexed (control)', async () => {
      const parent = await recoverableMixedTree();
      const log = await restart();
      expect(log).toContain('pull: synced');
      expect(repo.worktreeBlocked).toBe(false);
      expect(await status()).toBe('');
      expect(index.rev).toBe(await remoteHead(r));
      expect(index.rev).not.toBe(parent);
      expect((await health()).ok).toBe(true);
    });

    it('settling a recoverable tree reads each revision once: one listing per ref (review round 10)', async () => {
      await recoverableMixedTree();
      const listed: string[] = [];
      gitSpy((args) => {
        if (args[0] === 'ls-tree') listed.push(args[args.length - 1] ?? '');
        return undefined;
      });
      expect(await repo.settleWorktreeHeld(true)).toBe(true);
      expect(await status()).toBe('');
      expect(listed.sort()).toEqual(['HEAD', `origin/${BRANCH}`]);
    });
  });

  it('a startup failure never exits: the server serves with /healthz 503', async () => {
    await start();
    await app.close();
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    try {
      // Not a clone, not empty: the clone fails, startup goes on.
      const dir = join(r.root, 'not-a-clone');
      mkdirSync(dir);
      writeFileSync(join(dir, 'stray.txt'), 'x');
      repo = new NotesRepo({ dir, remote: r.bare, branch: BRANCH, author: APP_AUTHOR });
      index = new ServedIndex();
      const log: string[] = [];
      await startup(repo, index, (m) => log.push(m));
      expect(log.some((l) => l.startsWith('clone or pull failed'))).toBe(true);
      const onFatal = vi.fn();
      app = buildApp({ repo, index, writes: WRITES_ON, onFatal });
      await app.ready();
      expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(503);
      // An unreachable remote on a real clone: the same.
      await app.close();
      await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
      await restart();
      expect(index.rev).toBe(await repo.head());
      expect(repo.halted).toBe(false);
      // Not ready on the restarted app until a pull succeeds (review round 8).
      const health = await app.inject({ method: 'GET', url: '/healthz' });
      expect(health.statusCode).toBe(503);
      expect(health.json()).toMatchObject({ error: 'not pulled since the server started' });
      expect(restartedFatal).not.toHaveBeenCalled();
      expect(onFatal).not.toHaveBeenCalled();
      expect(exit).not.toHaveBeenCalled();
    } finally {
      exit.mockRestore();
    }
  });

  describe('/healthz is ready only once a refresh after a pull indexed HEAD (review round 9)', () => {
    const health = () => app.inject({ method: 'GET', url: '/healthz' });
    const WRITES_OFF: WriteAccess = {
      enabled: false,
      reason: 'no deploy key',
      message: 'Writes disabled: no deploy key',
    };

    it('a recovery pull: 503 while the refresh of the pulled HEAD is held, 200 once it publishes', async () => {
      await start();
      const before = await repo.head();
      await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
      await restart();
      expect(index.rev).toBe(before);
      expect((await health()).statusCode).toBe(503);
      // The remote is back and has moved on.
      await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);
      const pulled = await r.emacs.commit(
        'permanent/other_note.org',
        '#+title: Other Note\n\nA plain line.\n',
      );
      let release: () => void = () => undefined;
      const held = new Promise<void>((done) => (release = done));
      let reached: () => void = () => undefined;
      const atRefresh = new Promise<void>((done) => (reached = done));
      gitSpy((args, real) => {
        if (args[0] !== 'cat-file' || args[1] !== '--batch') return undefined;
        reached();
        return held.then(real);
      });
      const sync = app.inject({ method: 'POST', url: '/api/sync' });
      await atRefresh;
      expect(repo.pulled).toBe(true);
      expect(await repo.head()).toBe(pulled);
      const during = await health();
      expect(during.statusCode).toBe(503);
      expect(during.json()).toMatchObject({ ok: false, error: 'index out of date' });
      release();
      expect((await sync).statusCode).toBe(200);
      vi.restoreAllMocks();
      const after = await health();
      expect(after.statusCode).toBe(200);
      expect(after.json()).toMatchObject({ ok: true, rev: pulled });
    });

    // Each readiness guard on its own (review round 10): health between
    // repo.sync() and refreshIndex(), with the index never stale.
    it('an offline startup, then a pull of an unchanged remote: 503 until the refresh, 200 after', async () => {
      await start();
      const before = await repo.head();
      await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
      await restart();
      await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);
      expect((await repo.sync()).status).toBe('synced');
      expect(repo.pulled).toBe(true);
      expect(await repo.head()).toBe(before);
      expect(index.rev).toBe(before);
      expect(index.stale).toBe(false);
      expect((await health()).statusCode).toBe(503);
      await refreshIndex(repo, index);
      expect((await health()).statusCode).toBe(200);
    });

    it('a healthy startup, then a pull that advances HEAD: 503 until the refresh, 200 after', async () => {
      await start();
      await restart();
      const before = await repo.head();
      expect((await health()).statusCode).toBe(200);
      const pulled = await r.emacs.commit(
        'permanent/other_note.org',
        '#+title: Other Note\n\nA plain line.\n',
      );
      expect((await repo.sync()).status).toBe('synced');
      expect(await repo.head()).toBe(pulled);
      expect(index.rev).toBe(before);
      expect(index.stale).toBe(false);
      expect((await health()).statusCode).toBe(503);
      await refreshIndex(repo, index);
      const after = await health();
      expect(after.statusCode).toBe(200);
      expect(after.json()).toMatchObject({ ok: true, rev: pulled });
    });

    it('read-only, a local commit and remote commits HEAD lacks: never ready', async () => {
      await start();
      const idea = join(r.appDir, 'permanent', 'sample_idea.org');
      writeFileSync(idea, `${readFileSync(idea, 'utf8')}A local line.\n`);
      await git(r.appDir, ['commit', '--quiet', '-am', 'local'], APP_AUTHOR);
      const remote = await r.emacs.commit(
        'permanent/other_note.org',
        '#+title: Other Note\n\nA plain line.\n',
      );
      await restart(undefined, undefined, WRITES_OFF);
      expect(await git(r.appDir, ['rev-parse', `origin/${BRANCH}`])).toBe(remote);
      expect(repo.pulled).toBe(false);
      const res = await health();
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({ error: 'not pulled since the server started' });
    });

    it('read-only, a local commit on top of every remote commit: ready (control); a later fetch proving divergence drops it (review round 10)', async () => {
      await start();
      const idea = join(r.appDir, 'permanent', 'sample_idea.org');
      writeFileSync(idea, `${readFileSync(idea, 'utf8')}A local line.\n`);
      await git(r.appDir, ['commit', '--quiet', '-am', 'local'], APP_AUTHOR);
      await restart(undefined, undefined, WRITES_OFF);
      const local = await repo.head();
      const res = await health();
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ ok: true, rev: local, unpushed: 1 });
      // A network failure alone leaves readiness as it was.
      await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
      expect((await app.inject({ method: 'POST', url: '/api/sync' })).statusCode).toBe(502);
      expect((await health()).statusCode).toBe(200);
      await git(r.appDir, ['remote', 'set-url', 'origin', r.bare]);
      // A desktop pushes a commit HEAD lacks; a successful fetch proves divergence.
      const remote = await r.emacs.commit(
        'permanent/other_note.org',
        '#+title: Other Note\n\nA plain line.\n',
      );
      await app.inject({ method: 'POST', url: '/api/sync' });
      expect(await git(r.appDir, ['rev-parse', `origin/${BRANCH}`])).toBe(remote);
      expect(await repo.head()).toBe(local);
      expect(repo.pulled).toBe(false);
      const diverged = await health();
      expect(diverged.statusCode).toBe(503);
      expect(diverged.json()).toMatchObject({ ok: false });
    });

    it('read-only, divergence then the remote back on the common parent: 503 until a refresh after that, 200 after (review round 11)', async () => {
      await start();
      const parent = await repo.head();
      const idea = join(r.appDir, 'permanent', 'sample_idea.org');
      writeFileSync(idea, `${readFileSync(idea, 'utf8')}A local line.\n`);
      await git(r.appDir, ['commit', '--quiet', '-am', 'local'], APP_AUTHOR);
      await restart(undefined, undefined, WRITES_OFF);
      const local = await repo.head();
      expect((await health()).statusCode).toBe(200);
      // A sync with no refresh after it proves divergence.
      await r.emacs.commit('permanent/other_note.org', '#+title: Other Note\n\nA plain line.\n');
      await repo.sync();
      expect(repo.pulled).toBe(false);
      expect((await health()).statusCode).toBe(503);
      // The desktop rewinds the remote to the common parent; a sync, still no refresh.
      await git(r.bare, ['update-ref', `refs/heads/${BRANCH}`, parent]);
      expect(await repo.sync()).toMatchObject({ status: 'not-synced', cause: 'read-only' });
      expect(repo.pulled).toBe(true);
      expect(await repo.head()).toBe(local);
      expect(index.rev).toBe(local);
      const before = await health();
      expect(before.statusCode).toBe(503);
      expect(before.json()).toMatchObject({ ok: false, error: 'index out of date' });
      await refreshIndex(repo, index);
      const after = await health();
      expect(after.statusCode).toBe(200);
      expect(after.json()).toMatchObject({ ok: true, rev: local });
    });

    it('read-only, a local commit and a failed ahead count: the sync stops, no rebase and no push (review round 11)', async () => {
      await start();
      const idea = join(r.appDir, 'permanent', 'sample_idea.org');
      writeFileSync(idea, `${readFileSync(idea, 'utf8')}A local line.\n`);
      await git(r.appDir, ['commit', '--quiet', '-am', 'local'], APP_AUTHOR);
      await restart(undefined, undefined, WRITES_OFF);
      const local = await repo.head();
      const remote = await r.emacs.commit(
        'permanent/other_note.org',
        '#+title: Other Note\n\nA plain line.\n',
      );
      let failed = false;
      const seen: string[] = [];
      const spy = gitSpy((args) => {
        seen.push(args[0] ?? '');
        if (failed || args[0] !== 'rev-list' || args[1] !== '--count') return undefined;
        failed = true;
        return { code: 128, stdout: '', stderr: 'fatal: count failed (test)' };
      });
      try {
        const res = await repo.sync();
        expect(res).toMatchObject({ status: 'not-synced', rev: local });
      } finally {
        spy.mockRestore();
      }
      expect(failed).toBe(true);
      expect(seen).not.toContain('rebase');
      expect(seen).not.toContain('merge');
      expect(seen).not.toContain('push');
      expect(await repo.head()).toBe(local);
      expect(await remoteHead(r)).toBe(remote);
    });

    it('read-only, nothing local: the checked ahead count is the only one before the fast-forward (review round 12)', async () => {
      await start();
      await restart(undefined, undefined, WRITES_OFF);
      const remote = await r.emacs.commit(
        'permanent/other_note.org',
        '#+title: Other Note\n\nA plain line.\n',
      );
      let counts = 0;
      const seen: string[] = [];
      const spy = gitSpy((args) => {
        seen.push(args[0] ?? '');
        if (args[0] !== 'rev-list' || args[1] !== '--count') return undefined;
        // Any count after the checked one fails.
        if (++counts === 1) return undefined;
        return { code: 128, stdout: '', stderr: 'fatal: count failed (test)' };
      });
      try {
        expect(await repo.sync()).toMatchObject({ status: 'synced', rev: remote });
      } finally {
        spy.mockRestore();
      }
      const merge = seen.indexOf('merge');
      expect(merge).toBeGreaterThan(-1);
      expect(seen.slice(0, merge).filter((a) => a === 'rev-list')).toHaveLength(1);
      expect(await repo.head()).toBe(remote);
    });
  });
});

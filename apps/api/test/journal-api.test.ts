/**
 * Task 9.1: POST /api/journal against a fixture remote (a local bare
 * repository built from fixtures/edge-notes, whose journal holds
 * 2026-12-13). A journal write goes through the create path's machinery:
 * pull first, one `#pocket:` commit touching only the day's file, built beside
 * the branch and moved forward only on a confirmed push, the same refusals,
 * retries and stop. Text under a topic is never joined with an overlapping
 * remote change.
 */
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  appendTopic,
  appendUnderTopic,
  journalHeadings,
  newJournalText,
} from '@org-roam-pocket/org';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WriteAccess } from '../src/config';
import type { GitResult } from '../src/git/exec';
import { FILTERED_BYTES, NotesRepo, type NotesRepoOptions } from '../src/git/repo';
import { ServedIndex } from '../src/notes';
import { buildApp, journalNotUtf8, noteNotUtf8, refreshIndex, WRITE_BLOCKED } from '../src/server';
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
/** The server's clock is on another day than the entries: it never decides the day (D12). */
const SERVER_TIME = new Date(2027, 0, 2, 3, 4);
const DAY = 'journal/2026-12-13.org';

let r: Remote;
let app: FastifyInstance;
let repo: NotesRepo;
let index: ServedIndex;
let onFatal: ReturnType<typeof vi.fn<() => void>>;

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
  onFatal = vi.fn<() => void>();
  app = buildApp({ repo, index, writes, onFatal });
  await app.ready();
}

beforeEach(async () => {
  r = await makeRemote();
});
afterEach(async () => {
  await app?.close();
  r.cleanup();
});

const post = (payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/api/journal', payload });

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

/** The blob's exact bytes at `rev` on the bare remote (null when absent). */
const blobAt = (rev: string, path: string) => repo.readAt(rev, path);

/** The remote's branch did not move and the clone has nothing new. */
async function nothingWritten(before: string): Promise<void> {
  expect(await remoteHead(r)).toBe(before);
  expect(await repo.head()).toBe(before);
  expect(await repo.unpushedCount()).toBe(0);
  expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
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

describe('POST /api/journal: a new day', () => {
  it('spec: New journal file text (one #pocket: CREATE commit touching only the new day, Q113)', async () => {
    await start();
    const before = await remoteHead(r);
    const res = await post({
      date: '2026-12-05',
      topic: { heading: 'Sample topic', body: 'A first line.' },
      device: 'iPhone',
      queueId: 'q-0001',
    });
    expect(res.statusCode).toBe(201);
    const head = await remoteHead(r);
    expect(res.json()).toEqual({
      status: 'written',
      created: true,
      id: '2026-12-05',
      path: 'journal/2026-12-05.org',
      rev: head,
    });
    const info = await commitInfo(r, head);
    expect(info.parents).toEqual([before]);
    // The server's clock is in the subject (D5); the day is the client's.
    expect(info.subject).toBe('#pocket: CREATE 2026-12-05.org - 2027-01-02 03:04 AM');
    expect(await filesOf(head)).toEqual(['journal/2026-12-05.org']);
    expect(await blobAt(head, 'journal/2026-12-05.org')).toBe(
      newJournalText('2026-12-05', { heading: 'Sample topic', body: 'A first line.' }),
    );
    // Room for the offline queue's idempotency id (D5), and the device.
    const msg = await git(r.bare, ['log', '-1', '--format=%B', BRANCH]);
    expect(msg).toContain('Pocket-Queue-Id: q-0001');
    expect(msg).toContain('Pocket-Device: iPhone');
    // Indexed before the answer: the day opens at once by its date ID.
    expect(index.node('2026-12-05')).toMatchObject({ file: 'journal/2026-12-05.org' });
    expect(index.rev).toBe(head);
  });

  it('text under a topic of a day with no file: 409 topic-changed, nothing created', async () => {
    await start();
    const before = await remoteHead(r);
    const res = await post({
      date: '2026-12-06',
      under: { ordinal: 0, line: '* A', baseRev: before, text: 'x' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'topic-changed' });
    await nothingWritten(before);
  });

  it('Emacs created the day meanwhile (the app showed it empty): the topic goes at its end, an UPDATE (Q113)', async () => {
    await start();
    const emacsText = newJournalText('2026-12-07', { heading: 'From Emacs' });
    await r.emacs.commit('journal/2026-12-07.org', emacsText);
    const res = await post({ date: '2026-12-07', topic: { heading: 'From the phone' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ created: false, id: '2026-12-07' });
    expect(await blobAt(await remoteHead(r), 'journal/2026-12-07.org')).toBe(
      `${emacsText}* From the phone\n\n`,
    );
    // The verb follows what the commit does: the day existed at its parent.
    expect((await commitInfo(r, await remoteHead(r))).subject).toMatch(
      /^#pocket: UPDATE 2026-12-07\.org - /u,
    );
  });

  it('a case variant of the day file exists: 409 exists, nothing written', async () => {
    await start();
    await r.emacs.commit('journal/2026-12-08.ORG', '#+title: Shouting\n');
    const before = await remoteHead(r);
    const res = await post({ date: '2026-12-08', topic: { heading: 'x' } });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'exists', path: 'journal/2026-12-08.ORG' });
    await nothingWritten(before);
  });
});

describe('POST /api/journal: an existing day', () => {
  it('spec: Append at the end (earlier bytes unchanged)', async () => {
    await start();
    const before = await remoteHead(r);
    const old = (await blobAt(before, DAY)) as string;
    const res = await post({ date: '2026-12-13', topic: { heading: 'Another topic' } });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect(res.json()).toEqual({
      status: 'written',
      created: false,
      id: '2026-12-13',
      path: DAY,
      rev: head,
    });
    expect(await filesOf(head)).toEqual([DAY]);
    expect(await blobAt(head, DAY)).toBe(appendTopic(old, { heading: 'Another topic' }));
    expect(journalHeadings((await blobAt(head, DAY)) as string).at(-1)?.line).toBe(
      '* Another topic',
    );
  });

  it('spec: Append to a topic (a subtopic after its last line, before the next topic)', async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 0, line: '* Sample topic', baseRev: base, text: 'Added from the phone.' },
    });
    expect(res.statusCode).toBe(200);
    const text = (await blobAt(await remoteHead(r), DAY)) as string;
    expect(text).toBe(
      appendUnderTopic(old, { ordinal: 0, line: '* Sample topic' }, 'Added from the phone.'),
    );
    // A subtopic (Mason, 2026-12-16): after the topic's subheading, before `* Reading`.
    expect(text).toContain('the notes\n\n** Added from the phone.\n\n* Reading\n');
  });

  it('a change elsewhere in the day since the client read it: merged, still one commit', async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    const theirs = old.replace('Started [[', 'Finished [[');
    const emacs = await r.emacs.commit(DAY, theirs);
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 0, line: '* Sample topic', baseRev: base, text: 'Added.' },
    });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect((await commitInfo(r, head)).parents).toEqual([emacs]);
    expect(await blobAt(head, DAY)).toBe(
      appendUnderTopic(theirs, { ordinal: 0, line: '* Sample topic' }, 'Added.'),
    );
  });

  it('a topic Emacs added before it meanwhile: the same topic is found by its line', async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    const theirs = old.replace('* Sample topic\n', '* Early\nFrom Emacs.\n* Sample topic\n');
    await r.emacs.commit(DAY, theirs);
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 0, line: '* Sample topic', baseRev: base, text: 'Added.' },
    });
    expect(res.statusCode).toBe(200);
    expect(await blobAt(await remoteHead(r), DAY)).toBe(
      appendUnderTopic(theirs, { ordinal: 1, line: '* Sample topic' }, 'Added.'),
    );
  });

  it('overlapping edits are never joined: Emacs added under the same topic, 409, nothing committed', async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    await r.emacs.commit(DAY, old.replace('the notes\n', 'the notes\nFrom Emacs too.\n'));
    const before = await remoteHead(r);
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 0, line: '* Sample topic', baseRev: base, text: 'Added.' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      error: 'topic-changed',
      message:
        'This topic changed elsewhere since the day was loaded. Nothing was added; your text is kept.',
    });
    await nothingWritten(before);
  });

  it('the topic was renamed or removed remotely: 409, never guessed', async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    await r.emacs.commit(DAY, old.replace('* Reading\n', '* Books\n'));
    const before = await remoteHead(r);
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 2, line: '* Reading', baseRev: base, text: 'Added.' },
    });
    expect(res.statusCode).toBe(409);
    await nothingWritten(before);
  });

  it('a topic not at that place in the text the client saw: 409', async () => {
    await start();
    const base = await remoteHead(r);
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 1, line: '* Sample topic', baseRev: base, text: 'Added.' },
    });
    expect(res.statusCode).toBe(409);
    await nothingWritten(base);
  });

  it('spec: UUID-ID journal file (appending keeps its ID and every other byte)', async () => {
    await start();
    const uuidDay = [
      ':PROPERTIES:',
      `:ID:       dddddddd-0000-4000-8000-${'000000000091'}`,
      ':END:',
      '#+title: December, 01 2026 (Tue)',
      '#+filetags: :journal:',
      '',
      '* Pruning',
      'Cut back the currants.',
      '',
    ].join('\n');
    await r.emacs.commit('journal/2026-12-01.org', uuidDay);
    const res = await post({ date: '2026-12-01', topic: { heading: 'Pond' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: `dddddddd-0000-4000-8000-${'000000000091'}`,
      path: 'journal/2026-12-01.org',
    });
    expect(await blobAt(await remoteHead(r), 'journal/2026-12-01.org')).toBe(
      `${uuidDay}\n* Pond\n\n`,
    );
  });

  it('a day found by its date ID at another path: written there, no second file', async () => {
    await start();
    const elsewhere = newJournalText('2026-12-02', { heading: 'Filed elsewhere' });
    await r.emacs.commit('daily/2026-12-02.org', elsewhere);
    await repo.sync();
    await refreshIndex(repo, index);
    const res = await post({ date: '2026-12-02', topic: { heading: 'Second' } });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect(res.json()).toMatchObject({ path: 'daily/2026-12-02.org', id: '2026-12-02' });
    expect(await filesOf(head)).toEqual(['daily/2026-12-02.org']);
    expect(await blobAt(head, 'journal/2026-12-02.org')).toBeNull();
  });

  it('a CRLF day: new lines with CRLF, every other byte kept', async () => {
    await start();
    const crlf = newJournalText('2026-12-03', { heading: 'Bread' }).replace(/\n/g, '\r\n');
    // Committed as is (no eol conversion for this file).
    await r.emacs.commit('.gitattributes', 'journal/2026-12-03.org -text\n');
    await r.emacs.commit('journal/2026-12-03.org', crlf);
    const res = await post({ date: '2026-12-03', topic: { heading: 'Walk', body: 'Rain.' } });
    expect(res.statusCode).toBe(200);
    expect(await blobAt(await remoteHead(r), 'journal/2026-12-03.org')).toBe(
      `${crlf}* Walk\r\nRain.\r\n\r\n`,
    );
  });
});

describe('POST /api/journal: refusals', () => {
  it('400 for a bad date, a structure line, both or neither entry kind, or an empty topic', async () => {
    await start();
    const before = await remoteHead(r);
    const bad = [
      { date: '2026-02-30', topic: { heading: 'x' } },
      { date: '2026-2-03', topic: { heading: 'x' } },
      { date: '2026-12-13', topic: { heading: 'x', body: 'ok\n#+title: not ok' } },
      { date: '2026-12-13', topic: { heading: '  ' } },
      { date: '2026-12-13' },
      {
        date: '2026-12-13',
        topic: { heading: 'x' },
        under: { ordinal: 0, line: '* x', baseRev: before, text: 'y' },
      },
      {
        date: '2026-12-13',
        under: {
          ordinal: 0,
          line: '* Sample topic',
          baseRev: before,
          text: 'Subtopic\n#+title: x',
        },
      },
    ];
    for (const payload of bad) {
      const res = await post(payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
    // A heading shallower than the subtopic's own: "*" under a "*" topic, and "**" under
    // a "**" heading (which the minimum level alone would let through).
    for (const [line, text] of [
      ['* Sample topic', 'Sub\n* y'],
      ['** Sample topic', 'Sub\n** y'],
    ]) {
      const res = await post({
        date: '2026-12-13',
        under: { ordinal: 0, line, baseRev: before, text },
      });
      expect(res.statusCode, text).toBe(400);
      expect(res.json().message).toMatch(/would change the outline/u);
    }
    await nothingWritten(before);
  });

  it('the client cannot choose the file: extra fields are dropped', async () => {
    await start();
    const res = await post({
      date: '2026-12-13',
      topic: { heading: 'x' },
      path: 'permanent/other.org',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ path: DAY });
    expect(await filesOf(await remoteHead(r))).toEqual([DAY]);
  });

  it('an unknown base commit: 400', async () => {
    await start();
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 0, line: '* Sample topic', baseRev: 'f'.repeat(40), text: 'x' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('403 when writes are disabled', async () => {
    await start({}, { enabled: false, reason: 'no deploy key', message: 'Writes are off (test).' });
    const res = await post({ date: '2026-12-13', topic: { heading: 'x' } });
    expect(res.statusCode).toBe(403);
  });

  it('a blocked checkout: 503 blocked with the shared message, nothing written', async () => {
    await start();
    const before = await remoteHead(r);
    (repo as unknown as { blockedBy: string }).blockedBy = 'changes';
    const res = await post({ date: '2026-12-13', topic: { heading: 'x' } });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'blocked', message: WRITE_BLOCKED });
    expect(await remoteHead(r)).toBe(before);
  });

  it('an unreachable remote adds nothing (502)', async () => {
    await start();
    const before = await repo.head();
    await git(r.appDir, ['remote', 'set-url', 'origin', join(r.root, 'missing.git')]);
    const res = await post({ date: '2026-12-13', topic: { heading: 'x' } });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: 'unreachable' });
    expect(await repo.head()).toBe(before);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
  });
});

describe('POST /api/journal: the create path machinery (batch 8)', () => {
  it('a remote commit racing the push: the whole write runs again on the new remote', async () => {
    let emacsCommit = '';
    await start({
      hooks: {
        beforePush: async (attempt) => {
          if (attempt === 0)
            emacsCommit = await r.emacs.commit(DAY, '#+title: Rewritten\n* Only\n');
        },
      },
    });
    const res = await post({ date: '2026-12-13', topic: { heading: 'Late' } });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect((await commitInfo(r, head)).parents).toEqual([emacsCommit]);
    // Appended to the text that won the race, never to the one read first.
    expect(await blobAt(head, DAY)).toBe('#+title: Rewritten\n* Only\n\n* Late\n\n');
  });

  it('text under a topic that the race removed: 409 after the retry, nothing written', async () => {
    await start({
      hooks: {
        beforePush: async (attempt) => {
          if (attempt === 0) await r.emacs.commit(DAY, '#+title: Rewritten\n* Only\n');
        },
      },
    });
    const base = await repo.head();
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 0, line: '* Sample topic', baseRev: base, text: 'x' },
    });
    expect(res.statusCode).toBe(409);
    await nothingWritten(await remoteHead(r));
  });

  it('every push rejected: 503 busy, nothing written', async () => {
    let raced = 0;
    await start({
      hooks: {
        beforePush: async () => {
          raced++;
          await r.emacs.commit('maps/sample_topic.org', `#+title: Race ${raced}\n`);
        },
      },
    });
    const res = await post({ date: '2026-12-13', topic: { heading: 'x' } });
    expect(raced).toBe(4);
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      error: 'busy',
      message: 'The notes repository kept changing while adding. Nothing was added. Try again.',
    });
    await nothingWritten(await remoteHead(r));
  });

  it('the push throws: 504 uncertain, HEAD and tree unchanged, nothing replayed later', async () => {
    await start();
    const before = await repo.head();
    let left = 1;
    const spy = gitSpy((args) => {
      if (args[0] !== 'push' || left <= 0) return undefined;
      left--;
      throw Object.assign(new Error('spawn git EAGAIN (test)'), { code: 'EAGAIN' });
    });
    const res = await post({ date: '2026-12-13', topic: { heading: 'x' } });
    spy.mockRestore();
    expect(res.statusCode).toBe(504);
    expect(res.json()).toMatchObject({
      error: 'uncertain',
      message:
        'Could not confirm whether the text was added. If it was, it appears after the next sync.',
    });
    await nothingWritten(before);
    expect((await repo.sync()).status).toBe('synced');
    expect(await remoteHead(r)).toBe(before);
  });

  it('the remote took it, the answer timed out: verified, 200', async () => {
    await start();
    let left = 1;
    const target = repo as unknown as { git: GitFn };
    const real = target.git.bind(repo);
    const spy = vi.spyOn(target, 'git').mockImplementation(async (args, ...rest) => {
      const out = await real(args, ...rest);
      if (args[0] === 'push' && left-- > 0)
        return { code: -1, stdout: '', stderr: 'git timed out' };
      return out;
    });
    const res = await post({ date: '2026-12-13', topic: { heading: 'x' } });
    spy.mockRestore();
    expect(res.statusCode).toBe(200);
    expect(await repo.head()).toBe(await remoteHead(r));
  });

  it('confirmed but the clone cannot take it: 200, the repo stops and onFatal runs once', async () => {
    await start();
    const spy = gitSpy((args) =>
      args[0] === 'merge' && args[1] === '--ff-only' && !String(args[3] ?? '').startsWith('origin/')
        ? {
            code: 128,
            stdout: '',
            stderr: "fatal: Unable to create '.git/index.lock': File exists.",
          }
        : undefined,
    );
    const res = await post({ date: '2026-12-13', topic: { heading: 'x' } });
    spy.mockRestore();
    expect(res.statusCode).toBe(200);
    expect(repo.halted).toBe(true);
    expect(onFatal).toHaveBeenCalledTimes(1);
    const next = await post({ date: '2026-12-13', topic: { heading: 'y' } });
    expect(next.statusCode).toBe(503);
    expect(next.json()).toMatchObject({ error: 'restarting' });
  });

  it('one write at a time: a note save gated at its push, a journal write waits behind it (tests-4)', async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let reached = (): void => undefined;
    const atPush = new Promise<void>((resolve) => (reached = resolve));
    let pushes = 0;
    await start({
      hooks: {
        beforePush: async () => {
          if (pushes++ > 0) return;
          reached();
          await gate;
        },
      },
    });
    const base = await remoteHead(r);
    const NOTE = 'permanent/sample_idea.org';
    const id = `aaaaaaaa-0000-4000-8000-${'000000000023'}`;
    const got = await app.inject({ method: 'GET', url: `/api/notes/${id}` });
    const { text, rev } = got.json() as { text: string; rev: string };
    const save = app.inject({
      method: 'POST',
      url: `/api/notes/${id}/save`,
      payload: { text: `${text}Saved line.\n`, baseRev: rev },
    });
    await atPush;
    let journalDone = false;
    const journal = post({ date: '2026-12-13', topic: { heading: 'Queued' } }).then((res) => {
      journalDone = true;
      return res;
    });
    // The save holds the queue at its push: the journal write has not run.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(journalDone).toBe(false);
    expect(await remoteHead(r)).toBe(base);
    release();
    const [s, j] = [await save, await journal];
    expect([s.statusCode, j.statusCode]).toEqual([200, 200]);
    // Two commits since the captured base, the save's first, each touching only its file.
    const commits = (await git(r.bare, ['rev-list', '--reverse', `${base}..${BRANCH}`]))
      .split('\n')
      .filter(Boolean);
    expect(commits).toHaveLength(2);
    expect(await filesOf(commits[0] as string)).toEqual([NOTE]);
    expect(await filesOf(commits[1] as string)).toEqual([DAY]);
    expect((await commitInfo(r, commits[1] as string)).parents).toEqual([commits[0]]);
    expect(await blobAt(commits[1] as string, NOTE)).toBe(`${text}Saved line.\n`);
    expect(await blobAt(commits[1] as string, DAY)).toBe(
      `${await blobAt(base, DAY)}\n* Queued\n\n`,
    );
  });
});

describe('POST /api/journal: write safety (review round 1)', () => {
  /** Emacs commits `bytes` as they are (a Buffer through the same commit helper). */
  const commitBytes = (path: string, bytes: Buffer) =>
    r.emacs.commit(path, bytes as unknown as string);
  /** A day whose body holds a Latin-1 "é" (0xE9): not UTF-8. */
  const latin1Day = (day: string, heading: string) =>
    Buffer.concat([
      Buffer.from(newJournalText(day, { heading }), 'utf8'),
      Buffer.from([0x43, 0x61, 0x66, 0xe9, 0x0a]),
    ]);

  it('a day file that is not UTF-8 is never rewritten: 409 not-utf8, nothing written (security-4)', async () => {
    await commitBytes('journal/2026-12-04.org', latin1Day('2026-12-04', 'Seeds'));
    await start();
    const before = await remoteHead(r);
    const res = await post({ date: '2026-12-04', topic: { heading: 'Another' } });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      error: 'not-utf8',
      path: 'journal/2026-12-04.org',
      message: journalNotUtf8('journal/2026-12-04.org'),
    });
    await nothingWritten(before);
  });

  it('also a day found by its ID at another path, and text under a topic (security-4)', async () => {
    await commitBytes('daily/2026-12-06.org', latin1Day('2026-12-06', 'Seeds'));
    await start();
    const before = await remoteHead(r);
    const topic = await post({ date: '2026-12-06', topic: { heading: 'Another' } });
    expect(topic.statusCode).toBe(409);
    expect(topic.json()).toMatchObject({ error: 'not-utf8', path: 'daily/2026-12-06.org' });
    const under = await post({
      date: '2026-12-06',
      under: { ordinal: 0, line: '* Seeds', baseRev: before, text: 'More' },
    });
    expect(under.statusCode).toBe(409);
    expect(under.json()).toMatchObject({ error: 'not-utf8' });
    await nothingWritten(before);
  });

  it('a section save of a day with a Latin-1 byte in another section: 409 not-utf8, HEAD unchanged (round 2, GA)', async () => {
    const day = Buffer.concat([
      Buffer.from(newJournalText('2026-12-04', { heading: 'Seeds', body: 'Plain.' }), 'utf8'),
      Buffer.from('* Elsewhere\n', 'utf8'),
      Buffer.from([0x43, 0x61, 0x66, 0xe9, 0x0a]),
    ]);
    await commitBytes('journal/2026-12-04.org', day);
    await start();
    const before = await remoteHead(r);
    const got = await app.inject({ method: 'GET', url: '/api/notes/2026-12-04' });
    const { text, rev } = got.json() as { text: string; rev: string };
    // What the section field sends: one heading edited, the rest as the client read it.
    const edited = text.replace('* Seeds', '* Seeds, renamed');
    expect(edited).not.toBe(text);
    const res = await app.inject({
      method: 'POST',
      url: '/api/notes/2026-12-04/save',
      payload: { text: edited, baseRev: rev },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      error: 'not-utf8',
      path: 'journal/2026-12-04.org',
      message: noteNotUtf8('journal/2026-12-04.org'),
    });
    await nothingWritten(before);
    // HEAD still holds the raw 0xE9.
    const blob = await (
      repo as unknown as {
        readUtf8At(rev: string, path: string): Promise<string | null | 'not-utf8'>;
      }
    ).readUtf8At('HEAD', 'journal/2026-12-04.org');
    expect(blob).toBe('not-utf8');
  });

  it('`ident` in .gitattributes: refused rather than committed changed, nothing written (security-5)', async () => {
    await r.emacs.commit('.gitattributes', '*.org ident\n');
    await start();
    const before = await remoteHead(r);
    const res = await post({
      date: '2026-12-13',
      topic: { heading: 'Version', body: 'The tag reads $Id: sample $ here.' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: FILTERED_BYTES });
    await nothingWritten(before);
    // A text the attributes leave alone is written with its exact bytes.
    const ok = await post({ date: '2026-12-13', topic: { heading: 'Plain' } });
    expect(ok.statusCode).toBe(200);
    expect(await blobAt(await remoteHead(r), DAY)).toBe(
      `${await blobAt(before, DAY)}\n* Plain\n\n`,
    );
    expect(await git(r.appDir, ['status', '--porcelain', '--untracked-files=all'])).toBe('');
  });

  it('the note save path: the same byte check before the work tree is touched (security-5)', async () => {
    await r.emacs.commit('.gitattributes', '*.org ident\n');
    await start();
    const before = await remoteHead(r);
    const note = await app.inject({ method: 'GET', url: '/api/notes/2026-12-13' });
    const { text, rev } = note.json() as { text: string; rev: string };
    const res = await app.inject({
      method: 'POST',
      url: '/api/notes/2026-12-13/save',
      payload: { text: `${text}$Id: sample $\n`, baseRev: rev },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: FILTERED_BYTES });
    await nothingWritten(before);
  });

  it('a day moved elsewhere since the index was built: written there, never a second file (spec-3)', async () => {
    const text = newJournalText('2026-12-09', { heading: 'Moved' });
    await r.emacs.commit('journal/2026-12-09.org', text);
    // The index knows the day at its own path ...
    await start();
    // ... then Emacs moves it, keeping its date ID.
    await r.emacs.pull();
    await git(r.emacs.dir, ['mv', 'journal/2026-12-09.org', 'archive-2026-12-09.org']);
    await git(r.emacs.dir, ['commit', '--quiet', '-m', '#desktop: move']);
    await git(r.emacs.dir, ['push', '--quiet', 'origin', `${BRANCH}:${BRANCH}`]);
    const res = await post({ date: '2026-12-09', topic: { heading: 'After the move' } });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect(res.json()).toMatchObject({ path: 'archive-2026-12-09.org', created: false });
    expect(await filesOf(head)).toEqual(['archive-2026-12-09.org']);
    expect(await blobAt(head, 'journal/2026-12-09.org')).toBeNull();
    expect(await blobAt(head, 'archive-2026-12-09.org')).toBe(`${text}* After the move\n\n`);
  });

  /** A day at `path` elsewhere, with `drawer` as its file-level drawer. */
  async function dayElsewhere(path: string, drawer: string): Promise<string> {
    const text = `${drawer}#+title: Elsewhere\n\n* Kept\n`;
    await r.emacs.commit(path, text);
    return text;
  }

  /** A topic for `day` goes into `path`, and no `journal/<day>.org` is created. */
  async function writtenThere(day: string, path: string, text: string): Promise<void> {
    const res = await post({ date: day, topic: { heading: 'Found' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ path, created: false, id: day });
    const head = await remoteHead(r);
    expect(await filesOf(head)).toEqual([path]);
    expect(await blobAt(head, `journal/${day}.org`)).toBeNull();
    expect(await blobAt(head, path)).toBe(`${text}\n* Found\n\n`);
  }

  it('a day elsewhere whose drawer gives the date by :ID+: is found, never a second file (round 2, GF)', async () => {
    const text = await dayElsewhere('archive/plus.org', ':PROPERTIES:\n:ID+: 2026-12-11\n:END:\n');
    await start();
    // The indexer reads the same ID.
    expect(index.node('2026-12-11')).toMatchObject({ file: 'archive/plus.org' });
    await writtenThere('2026-12-11', 'archive/plus.org', text);
  });

  it('… also after it moved since the index was built (round 2, GF)', async () => {
    await start();
    const text = await dayElsewhere(
      'archive/plus-late.org',
      ':PROPERTIES:\n:ID+: 2026-12-10\n:END:\n',
    );
    await writtenThere('2026-12-10', 'archive/plus-late.org', text);
  });

  it('a day Git treats as binary (-diff in .gitattributes) is found, never a second file (round 2, GF)', async () => {
    await r.emacs.commit('.gitattributes', 'archive/*.org -diff\n');
    const text = await dayElsewhere(
      'archive/day.org',
      ':PROPERTIES:\n:ID:       2026-12-08\n:END:\n',
    );
    await start();
    await writtenThere('2026-12-08', 'archive/day.org', text);
  });
});

/**
 * Batch 11 (offline-queue): a queued entry is replayed through this route
 * with its entry id (`queueId`, written as `Pocket-Queue-Id`, design D5) and,
 * for text under a topic, the topic's name as its fallback.
 */
describe('POST /api/journal: queued entries replayed (batch 11)', () => {
  const ID = 'queued-entry-0001';

  it('spec: Crash after push (the id is in the history: already applied, nothing appended again)', async () => {
    await start();
    const body = { date: '2026-12-13', topic: { heading: 'Queued topic' }, queueId: ID };
    const first = await post(body);
    expect(first.statusCode).toBe(200);
    const written = await remoteHead(r);
    const once = (await blobAt(written, DAY)) as string;
    // The device never learnt of it (killed after the push): it sends the entry again.
    const again = await post(body);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual({ status: 'already-applied', rev: written });
    await nothingWritten(written);
    expect((await blobAt(written, DAY))?.split('* Queued topic').length).toBe(2);
    expect(once.endsWith('\n\n* Queued topic\n\n')).toBe(true);
  });

  it('found further back too: Emacs committed on top since, still already applied', async () => {
    await start();
    await post({ date: '2026-12-13', topic: { heading: 'Queued topic' }, queueId: ID });
    const mine = await remoteHead(r);
    await r.emacs.commit('maps/sample_topic.org', '#+title: Later from Emacs\n');
    const before = await remoteHead(r);
    const again = await post({
      date: '2026-12-13',
      topic: { heading: 'Queued topic' },
      queueId: ID,
    });
    expect(again.json()).toEqual({ status: 'already-applied', rev: mine });
    await nothingWritten(before);
  });

  it('an id only mentioned elsewhere in a message (not its final trailer) is not a match', async () => {
    await start();
    await r.emacs.commit(
      'maps/sample_topic.org',
      '#+title: Mentions\n',
      `#desktop: about\n\nPocket-Queue-Id: ${ID}\n\nsome other closing paragraph`,
    );
    const res = await post({ date: '2026-12-13', topic: { heading: 'Queued topic' }, queueId: ID });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'written' });
  });

  it('a different id is written (ids are compared whole, not as a prefix)', async () => {
    await start();
    await post({ date: '2026-12-13', topic: { heading: 'One' }, queueId: `${ID}0` });
    const res = await post({ date: '2026-12-13', topic: { heading: 'Two' }, queueId: ID });
    expect(res.json()).toMatchObject({ status: 'written' });
  });

  it('spec: Day file created by Emacs meanwhile (the queued topic is appended after the pull)', async () => {
    await start();
    const emacsText = newJournalText('2026-12-09', { heading: 'Written in Emacs', body: 'Hello.' });
    await r.emacs.commit('journal/2026-12-09.org', emacsText);
    const res = await post({
      date: '2026-12-09',
      topic: { heading: 'Queued offline', body: 'From the phone.' },
      queueId: ID,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'written', created: false });
    expect(await blobAt(await remoteHead(r), 'journal/2026-12-09.org')).toBe(
      `${emacsText}* Queued offline\nFrom the phone.\n\n`,
    );
  });

  it('spec: Under-topic target is gone (appended as a new topic named after the original topic)', async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    const theirs = old.replace('* Reading\n', '* Books\n');
    await r.emacs.commit(DAY, theirs);
    const res = await post({
      date: '2026-12-13',
      under: {
        ordinal: 2,
        line: '* Reading',
        baseRev: base,
        text: 'Queued line\nIts text.',
        fallback: 'Reading',
      },
      queueId: ID,
    });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect(await filesOf(head)).toEqual([DAY]);
    // Every earlier byte, then the topic and the queued subtopic.
    expect(await blobAt(head, DAY)).toBe(`${theirs}\n* Reading\n\n** Queued line\nIts text.\n\n`);
  });

  it('a queued subtopic whose topic gained a pure trailing line (design decision 7, AC8): joined, never a duplicate', async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    const theirs = old.replace('the notes\n', 'the notes\nFrom Emacs too.\n');
    await r.emacs.commit(DAY, theirs);
    const res = await post({
      date: '2026-12-13',
      under: {
        ordinal: 0,
        line: '* Sample topic',
        baseRev: base,
        text: 'Queued',
        fallback: 'Sample topic',
      },
      queueId: ID,
    });
    expect(res.statusCode).toBe(200);
    const text = (await blobAt(await remoteHead(r), DAY)) as string;
    // Emacs's own trailing line is a pure append too: joined under the same
    // topic, as an online add would be, never a second "Sample topic".
    expect(journalHeadings(text).filter((h) => h.line === '* Sample topic')).toHaveLength(1);
    expect(text).toBe(appendUnderTopic(theirs, { ordinal: 0, line: '* Sample topic' }, 'Queued'));
  });

  it('the topic still takes it: written under it as an online add would be', async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    const res = await post({
      date: '2026-12-13',
      under: {
        ordinal: 0,
        line: '* Sample topic',
        baseRev: base,
        text: 'Q',
        fallback: 'Sample topic',
      },
      queueId: ID,
    });
    expect(res.statusCode).toBe(200);
    expect(await blobAt(await remoteHead(r), DAY)).toBe(
      appendUnderTopic(old, { ordinal: 0, line: '* Sample topic' }, 'Q'),
    );
  });

  it('queued adds replayed, each sent twice: one copy of each, one blank line between', async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    const under = {
      date: '2026-12-13',
      under: { ordinal: 2, line: '* Reading', baseRev: base, text: 'Sub', fallback: 'Reading' },
      queueId: 'q-under',
    };
    const topic = { date: '2026-12-13', topic: { heading: 'Next' }, queueId: 'q-topic' };
    for (const body of [under, under, topic, topic, under]) {
      expect((await post(body)).statusCode).toBe(200);
    }
    expect(await blobAt(await remoteHead(r), DAY)).toBe(`${old}\n** Sub\n\n* Next\n\n`);
  });

  it("topics added after the topic meanwhile (this device's own queued ones): the subtopic still goes under it, never a second topic", async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    // The last topic; the queue replays a topic first, which lands right after it.
    const reading = { ordinal: 2, line: '* Reading' };
    expect(old.endsWith('sample-novel.\n')).toBe(true);
    const first = await post({
      date: '2026-12-13',
      topic: { heading: 'Queued first' },
      queueId: 'q-first',
    });
    expect(first.statusCode).toBe(200);
    const res = await post({
      date: '2026-12-13',
      under: { ...reading, baseRev: base, text: 'Queued under', fallback: 'Reading' },
      queueId: ID,
    });
    expect(res.statusCode).toBe(200);
    const after = appendTopic(old, { heading: 'Queued first' });
    expect(await blobAt(await remoteHead(r), DAY)).toBe(
      appendUnderTopic(after, reading, 'Queued under'),
    );
    expect(await blobAt(await remoteHead(r), DAY)).toBe(
      `${old}\n** Queued under\n\n* Queued first\n\n`,
    );
  });

  it('two identical headings and the first one deleted: never the other one, the fallback topic (review round 1, PF)', async () => {
    await start();
    const old = (await blobAt(await remoteHead(r), DAY)) as string;
    const head = old.slice(0, old.indexOf('* Sample topic'));
    await r.emacs.commit(DAY, `${head}* Garden\n** Tasks\n* Kitchen\n** Tasks\n`);
    const base = await remoteHead(r);
    // The device read the day at base (the server has it).
    await repo.sync({ push: false });
    // Emacs deletes the Garden subtree; Kitchen's Tasks reads exactly as Garden's did.
    const theirs = `${head}* Kitchen\n** Tasks\n`;
    await r.emacs.commit(DAY, theirs);
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 1, line: '** Tasks', baseRev: base, text: 'Queued', fallback: 'Tasks' },
      queueId: ID,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(await blobAt(await remoteHead(r), DAY)).toBe(`${theirs}\n* Tasks\n\n** Queued\n\n`);
  });

  it('two * Plot parents reordered (same counts, same ancestry): never the other Tasks, the fallback topic (review round 2, QB)', async () => {
    await start();
    const old = (await blobAt(await remoteHead(r), DAY)) as string;
    const head = old.slice(0, old.indexOf('* Sample topic'));
    const north = '* Plot\nnorth\n** Tasks\n';
    const south = '* Plot\nsouth\n** Tasks\n';
    await r.emacs.commit(DAY, `${head}${north}${south}`);
    const base = await remoteHead(r);
    await repo.sync({ push: false });
    // Emacs swaps the Plot subtrees: the first Tasks is now south's.
    const theirs = `${head}${south}${north}`;
    await r.emacs.commit(DAY, theirs);
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 1, line: '** Tasks', baseRev: base, text: 'Queued', fallback: 'Tasks' },
      queueId: ID,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(await blobAt(await remoteHead(r), DAY)).toBe(`${theirs}\n* Tasks\n\n** Queued\n\n`);
  });

  it('the first of two * Tasks deleted and a new one appended: never the survivor, the fallback topic (review round 2, QB)', async () => {
    await start();
    const old = (await blobAt(await remoteHead(r), DAY)) as string;
    const head = old.slice(0, old.indexOf('* Sample topic'));
    await r.emacs.commit(DAY, `${head}* Tasks\n* Garden\n* Tasks\n* Shed\n`);
    const base = await remoteHead(r);
    await repo.sync({ push: false });
    const theirs = `${head}* Garden\n* Tasks\n* Shed\n* Tasks\n`;
    await r.emacs.commit(DAY, theirs);
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 0, line: '* Tasks', baseRev: base, text: 'Queued', fallback: 'Tasks' },
      queueId: ID,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(await blobAt(await remoteHead(r), DAY)).toBe(`${theirs}\n* Tasks\n\n** Queued\n\n`);
  });

  it('the whole day was deleted meanwhile: the fallback topic creates the day', async () => {
    await start();
    const base = await remoteHead(r);
    await r.emacs.remove(DAY);
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 2, line: '* Reading', baseRev: base, text: 'Q', fallback: 'Reading' },
      queueId: ID,
    });
    expect(res.statusCode).toBe(201);
    expect(await blobAt(await remoteHead(r), DAY)).toBe(
      `${newJournalText('2026-12-13', { heading: 'Reading' })}** Q\n\n`,
    );
    // Creates the day: CREATE, as any write that adds the file (review decisions 9 to 12);
    // the queue id in the body, never the subject.
    const head = await remoteHead(r);
    expect((await commitInfo(r, head)).subject).toMatch(/^#pocket: CREATE 2026-12-13\.org - /u);
    const body = await git(r.bare, ['log', '-1', '--format=%B', head]);
    expect(body).toMatch(new RegExp(`^Pocket-Queue-Id: ${ID}$`, 'mu'));
    expect((await commitInfo(r, head)).subject).not.toContain(ID);
  });

  it('400 for a queue id with other characters or a fallback that is no topic', async () => {
    await start();
    const before = await remoteHead(r);
    for (const queueId of ['', 'a b', 'x'.repeat(65), 'id\nPocket-Device: x', '../x']) {
      const res = await post({ date: '2026-12-13', topic: { heading: 'x' }, queueId });
      expect(res.statusCode, JSON.stringify(queueId)).toBe(400);
    }
    for (const fallback of ['', '  ', 'two\nlines']) {
      const res = await post({
        date: '2026-12-13',
        under: { ordinal: 0, line: '* Sample topic', baseRev: before, text: 'Q', fallback },
      });
      expect(res.statusCode, JSON.stringify(fallback)).toBe(400);
    }
    await nothingWritten(before);
  });
});

/**
 * Design decision 7 / AC8 (decision.md): two queued subtopics typed from the
 * same rev stay under their topic instead of the second landing as a
 * duplicate top-level topic. Server rule: for a queued entry (one with a
 * `fallback`), when the topic's subtree at `baseRev` is a whole-line prefix
 * of its subtree now, the subtopic is placed directly at the end of the
 * current subtree. Any other change still takes the fallback.
 */
describe('POST /api/journal: consecutive queued subtopics stay under their topic (AC8)', () => {
  it('AC8: two queued subtopics from one rev land under one topic, in order, no duplicate topic', async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    const sample = { ordinal: 0, line: '* Sample topic' };
    const first = await post({
      date: '2026-12-13',
      under: { ...sample, baseRev: base, text: 'First add', fallback: 'Sample topic' },
      queueId: 'ac8-first',
    });
    expect(first.statusCode).toBe(200);
    const second = await post({
      date: '2026-12-13',
      under: { ...sample, baseRev: base, text: 'Second add', fallback: 'Sample topic' },
      queueId: 'ac8-second',
    });
    expect(second.statusCode).toBe(200);
    const text = (await blobAt(await remoteHead(r), DAY)) as string;
    // Both subtopics under "Sample topic", in order, before the next topic; no duplicate heading.
    expect(text).toBe(
      appendUnderTopic(appendUnderTopic(old, sample, 'First add') as string, sample, 'Second add'),
    );
    expect(journalHeadings(text).filter((h) => h.line === '* Sample topic')).toHaveLength(1);
    expect(text).toContain('** First add\n\n** Second add\n\n* Reading\n');
  });

  it("AC8: another writer's topic added elsewhere does not stop the second subtopic", async () => {
    await start();
    const base = await remoteHead(r);
    const reading = { ordinal: 2, line: '* Reading' };
    const first = await post({
      date: '2026-12-13',
      under: { ...reading, baseRev: base, text: 'First', fallback: 'Reading' },
      queueId: 'ac8-elsewhere-1',
    });
    expect(first.statusCode).toBe(200);
    // Another writer (Emacs) adds a brand new topic, untouched by our entries.
    const afterFirst = (await blobAt(await remoteHead(r), DAY)) as string;
    await r.emacs.commit(DAY, appendTopic(afterFirst, { heading: 'From another writer' }));
    const second = await post({
      date: '2026-12-13',
      under: { ...reading, baseRev: base, text: 'Second', fallback: 'Reading' },
      queueId: 'ac8-elsewhere-2',
    });
    expect(second.statusCode).toBe(200);
    const text = (await blobAt(await remoteHead(r), DAY)) as string;
    expect(journalHeadings(text).filter((h) => h.line === '* Reading')).toHaveLength(1);
    expect(journalHeadings(text).filter((h) => h.line === '* From another writer')).toHaveLength(1);
    expect(text).toContain('** First\n\n** Second\n\n* From another writer\n');
  });

  it("AC8: another writer's own subtopic at the end of this topic is kept, ours lands after it", async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    const reading = { ordinal: 2, line: '* Reading' };
    // Another writer appends its own subtopic under the same topic, a pure
    // append: nothing earlier in the topic changes.
    const theirs = appendUnderTopic(old, reading, 'From another writer') as string;
    await r.emacs.commit(DAY, theirs);
    const res = await post({
      date: '2026-12-13',
      under: { ...reading, baseRev: base, text: 'Queued', fallback: 'Reading' },
      queueId: 'ac8-theirs-append',
    });
    expect(res.statusCode).toBe(200);
    const text = (await blobAt(await remoteHead(r), DAY)) as string;
    // Placed after their subtopic, same topic, never a new one.
    expect(text).toBe(appendUnderTopic(theirs, reading, 'Queued'));
    expect(journalHeadings(text).filter((h) => h.line === '* Reading')).toHaveLength(1);
  });

  it('AC8: a drawer added to a bare heading still takes the queued subtopic', async () => {
    await start();
    // A bare topic: heading only, no body.
    const bare = await post({ date: '2026-12-13', topic: { heading: 'Errand' } });
    expect(bare.statusCode).toBe(200);
    const base = await remoteHead(r);
    const target = { ordinal: 3, line: '* Errand' };
    expect((await blobAt(base, DAY)) as string).toContain('* Errand');
    // Another writer adds a drawer right under the bare heading: a pure append.
    const withDrawer = ((await blobAt(base, DAY)) as string).replace(
      '* Errand\n',
      '* Errand\n:LOGBOOK:\nCLOCK: [2026-12-13 Sun 10:00]\n:END:\n',
    );
    await r.emacs.commit(DAY, withDrawer);
    const res = await post({
      date: '2026-12-13',
      under: { ...target, baseRev: base, text: 'Queued under the drawer', fallback: 'Errand' },
      queueId: 'ac8-drawer',
    });
    expect(res.statusCode).toBe(200);
    const text = (await blobAt(await remoteHead(r), DAY)) as string;
    expect(text).toBe(appendUnderTopic(withDrawer, target, 'Queued under the drawer'));
    expect(journalHeadings(text).filter((h) => h.line === '* Errand')).toHaveLength(1);
  });

  it('AC8 (open question, flagged for review): a second subtopic on a fallback topic creates another fallback topic rather than joining the first', async () => {
    await start();
    const base = await remoteHead(r);
    await r.emacs.remove(DAY);
    const reading = { ordinal: 2, line: '* Reading', baseRev: base, fallback: 'Reading' };
    const first = await post({
      date: '2026-12-13',
      under: { ...reading, text: 'First' },
      queueId: 'ac8-fallback-1',
    });
    expect(first.statusCode).toBe(201);
    const second = await post({
      date: '2026-12-13',
      under: { ...reading, text: 'Second' },
      queueId: 'ac8-fallback-2',
    });
    expect(second.statusCode).toBe(200);
    const text = (await blobAt(await remoteHead(r), DAY)) as string;
    // Decision 7's whole-line-prefix rule compares the ORIGINAL topic's
    // subtree, which this entry never saw (it was gone before either send):
    // the second queued subtopic cannot tell the first fallback topic from
    // an unrelated heading that happens to share its name (the existing
    // "never the survivor" guarantee, review rounds 1-2, PF/QB), so it takes
    // the fallback again rather than risk joining the wrong heading. Two
    // "Reading" topics, each holding one subtopic: not a perfect AC8 join,
    // but never the wrong placement either; see the task report.
    expect(journalHeadings(text).filter((h) => h.line === '* Reading')).toHaveLength(2);
    expect(text).toBe(
      `${newJournalText('2026-12-13', { heading: 'Reading' })}** First\n\n* Reading\n\n** Second\n\n`,
    );
  });

  it('AC8: the topic text rewritten elsewhere still takes the fallback', async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    // The topic's existing line is rewritten in place (not just appended
    // after): overlaps the append point, never joined.
    const theirs = old.replace(
      `Started [[id:aaaaaaaa-0000-4000-8000-${'000000000024'}][Sample Novel]], see https://books.example.com/sample-novel.`,
      'Finished the novel.\nA quick thought about it.',
    );
    await r.emacs.commit(DAY, theirs);
    const before = await remoteHead(r);
    const res = await post({
      date: '2026-12-13',
      under: {
        ordinal: 2,
        line: '* Reading',
        baseRev: base,
        text: 'Queued',
        fallback: 'Reading',
      },
      queueId: 'ac8-rewritten',
    });
    expect(res.statusCode).toBe(200);
    const text = (await blobAt(await remoteHead(r), DAY)) as string;
    // A new "Reading" at the end, never joined with the rewritten one.
    expect(journalHeadings(text).filter((h) => h.line === '* Reading')).toHaveLength(2);
    expect(text).toBe(`${theirs}\n* Reading\n\n** Queued\n\n`);
    expect(before).not.toBe(await remoteHead(r));
  });

  it("AC8: the topic's last line extended in place (no fresh line added) still takes the fallback", async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    const sample = { ordinal: 0, line: '* Sample topic' };
    // The subtree's last line ("the notes", right before "* Reading") is
    // extended in place by another writer, with nothing added after it as
    // a fresh line: current still starts with base byte for byte, but what
    // follows is a continuation of base's last line, not a fresh one, so
    // this is not a pure append (the `isPureAppend` boundary check) — never
    // joined, even though it is the only change in the file.
    const theirs = old.replace('the notes\n', 'the notes and more detail\n');
    await r.emacs.commit(DAY, theirs);
    const before = await remoteHead(r);
    const res = await post({
      date: '2026-12-13',
      under: { ...sample, baseRev: base, text: 'Queued', fallback: 'Sample topic' },
      queueId: 'ac8-last-line-extended',
    });
    expect(res.statusCode).toBe(200);
    const text = (await blobAt(await remoteHead(r), DAY)) as string;
    expect(journalHeadings(text).filter((h) => h.line === '* Sample topic')).toHaveLength(2);
    expect(text).toBe(`${theirs}\n* Sample topic\n\n** Queued\n\n`);
    expect(before).not.toBe(await remoteHead(r));
  });

  it('AC8: a CRLF line break right after the topic still counts as a pure append (joined)', async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    const sample = { ordinal: 0, line: '* Sample topic' };
    // Another writer's line uses CRLF: a fresh line all the same.
    const theirs = old.replace('the notes\n', 'the notes\r\nFrom Emacs (CRLF).\r\n');
    await r.emacs.commit(DAY, theirs);
    const res = await post({
      date: '2026-12-13',
      under: { ...sample, baseRev: base, text: 'Queued', fallback: 'Sample topic' },
      queueId: 'ac8-crlf',
    });
    expect(res.statusCode).toBe(200);
    const text = (await blobAt(await remoteHead(r), DAY)) as string;
    expect(journalHeadings(text).filter((h) => h.line === '* Sample topic')).toHaveLength(1);
    expect(text).toBe(appendUnderTopic(theirs, sample, 'Queued'));
  });

  it('AC8: the children of the topic reordered still take the fallback', async () => {
    await start();
    const old = (await blobAt(await remoteHead(r), DAY)) as string;
    const head = old.slice(0, old.indexOf('* Sample topic'));
    await r.emacs.commit(DAY, `${head}* Topic\n** One\n** Two\n* Reading\nStarted.\n`);
    const base = await remoteHead(r);
    await repo.sync({ push: false });
    // The two subheadings swap places: the subtree's bytes are not a prefix of before.
    const theirs = `${head}* Topic\n** Two\n** One\n* Reading\nStarted.\n`;
    await r.emacs.commit(DAY, theirs);
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 0, line: '* Topic', baseRev: base, text: 'Queued', fallback: 'Topic' },
      queueId: 'ac8-reordered',
    });
    expect(res.statusCode, res.body).toBe(200);
    const text = (await blobAt(await remoteHead(r), DAY)) as string;
    expect(journalHeadings(text).filter((h) => h.line === '* Topic')).toHaveLength(2);
    expect(text.startsWith(theirs)).toBe(true);
    expect(text.endsWith('* Topic\n\n** Queued\n\n')).toBe(true);
  });

  it('AC8: duplicate headings still take the fallback, never the wrong one', async () => {
    await start();
    const old = (await blobAt(await remoteHead(r), DAY)) as string;
    const head = old.slice(0, old.indexOf('* Sample topic'));
    await r.emacs.commit(DAY, `${head}* Garden\n** Tasks\n* Kitchen\n** Tasks\n`);
    const base = await remoteHead(r);
    await repo.sync({ push: false });
    // Emacs deletes the Garden subtree; Kitchen's Tasks reads exactly as Garden's did.
    const theirs = `${head}* Kitchen\n** Tasks\n`;
    await r.emacs.commit(DAY, theirs);
    const res = await post({
      date: '2026-12-13',
      under: { ordinal: 1, line: '** Tasks', baseRev: base, text: 'Queued', fallback: 'Tasks' },
      queueId: 'ac8-duplicate',
    });
    expect(res.statusCode, res.body).toBe(200);
    const text = (await blobAt(await remoteHead(r), DAY)) as string;
    // Never joined with Kitchen's Tasks: a new top-level "Tasks" at the end.
    expect(journalHeadings(text).filter((h) => h.line === '* Tasks')).toHaveLength(1);
    expect(text).toBe(`${theirs}\n* Tasks\n\n** Queued\n\n`);
  });

  it('AC8: the same pure append without a queue id (online send) still answers 409', async () => {
    await start();
    const base = await remoteHead(r);
    const old = (await blobAt(base, DAY)) as string;
    const reading = { ordinal: 2, line: '* Reading' };
    // Another writer appends, a pure trailing change, same as the queued cases above.
    const theirs = appendUnderTopic(old, reading, 'From another writer') as string;
    await r.emacs.commit(DAY, theirs);
    const before = await remoteHead(r);
    // No `fallback`: this is a direct (non-queued) send, so the relaxation does not apply.
    const res = await post({
      date: '2026-12-13',
      under: { ...reading, baseRev: base, text: 'Online add' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'topic-changed' });
    await nothingWritten(before);
  });

  it('AC4: resending the same queueId for a pure-append subtopic stays idempotent', async () => {
    await start();
    const base = await remoteHead(r);
    const first = await post({
      date: '2026-12-13',
      under: {
        ordinal: 2,
        line: '* Reading',
        baseRev: base,
        text: 'First',
        fallback: 'Reading',
      },
      queueId: 'ac4-first',
    });
    expect(first.statusCode).toBe(200);
    const secondBody = {
      date: '2026-12-13',
      under: {
        ordinal: 2,
        line: '* Reading',
        baseRev: base,
        text: 'Second',
        fallback: 'Reading',
      },
      queueId: 'ac4-second',
    };
    const second = await post(secondBody);
    expect(second.statusCode).toBe(200);
    const written = await remoteHead(r);
    const once = (await blobAt(written, DAY)) as string;
    // The device never learnt of the answer and sends the same entry again.
    const resend = await post(secondBody);
    expect(resend.statusCode).toBe(200);
    expect(resend.json()).toEqual({ status: 'already-applied', rev: written });
    await nothingWritten(written);
    expect((await blobAt(written, DAY))?.split('** Second').length).toBe(2);
    expect(once).toBe((await blobAt(written, DAY)) as string);
  });
});

describe('GET /api/offline (batch 11: the device copy for reading offline)', () => {
  it('every note file at the index commit, and backlinks by node', async () => {
    await start();
    const res = await app.inject({ method: 'GET', url: '/api/offline' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      rev: string;
      files: Record<string, string>;
      backlinks: Record<string, { sourceId: string }[]>;
      nodes: { id: string; file: string }[];
    };
    expect(body.rev).toBe(index.rev);
    // The IDs the copy's files had at that commit (review round 1, PD).
    expect(body.nodes).toEqual(index.snapshot().nodes);
    const fileNodes = index.snapshot().nodes.filter((n) => n.level === 0);
    expect(Object.keys(body.files).sort()).toEqual(
      [...new Set(fileNodes.map((n) => n.file))].sort(),
    );
    expect(body.files[DAY]).toBe(await blobAt(body.rev, DAY));
    for (const n of index.snapshot().nodes) {
      expect(body.backlinks[n.id] ?? []).toEqual(index.backlinksOf(n.id));
    }
  });
});

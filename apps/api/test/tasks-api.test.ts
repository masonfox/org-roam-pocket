/**
 * add-tasks-tab group 2: the task list served with the index (`GET /api/tasks`)
 * and a completion going through the existing note save. A local bare remote
 * seeded from fixtures/tasks/notes (invented garden notes); the clock of the
 * save is the server's, the CLOSED stamp is the client's.
 */
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  completeTask,
  headingSections,
  extractTasks,
  type SourceFile,
  type Task,
} from '@org-roam-pocket/org';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WriteAccess } from '../src/config';
import { NotesRepo } from '../src/git/repo';
import { ServedIndex, type TasksSnapshot } from '../src/notes';
import { buildApp, refreshIndex } from '../src/server';
import {
  APP_AUTHOR,
  BRANCH,
  commitInfo,
  git,
  makeRemote,
  remoteHead,
  type Remote,
} from './bare-remote';

const TASK_FIXTURES = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'tasks', 'notes');
const WRITES_ON: WriteAccess = { enabled: true, keyFile: '/run/secrets/notes_deploy_key' };
const NOW = new Date(2026, 11, 20, 13, 42);

let r: Remote;
let app: FastifyInstance;
let repo: NotesRepo;
let index: ServedIndex;

async function start(fixtures: string | readonly string[] = TASK_FIXTURES) {
  r = await makeRemote(fixtures);
  repo = new NotesRepo({
    dir: r.appDir,
    remote: r.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    canPush: true,
  });
  index = new ServedIndex();
  await repo.ensureClone();
  await refreshIndex(repo, index);
  app = buildApp({ repo, index, writes: WRITES_ON });
  await app.ready();
}

afterEach(async () => {
  await app?.close();
  r?.cleanup();
  vi.restoreAllMocks();
});

const getTasks = async (): Promise<TasksSnapshot> =>
  (await app.inject({ method: 'GET', url: '/api/tasks' })).json();
const getIndex = async () => (await app.inject({ method: 'GET', url: '/api/index' })).json();
const sync = () => app.inject({ method: 'POST', url: '/api/sync' });
const fileNodeOf = async (file: string) =>
  (await getIndex()).nodes.find(
    (n: { level: number; file: string }) => n.level === 0 && n.file === file,
  );
const noteOf = async (id: string) =>
  (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json() as {
    text: string;
    rev: string;
  };
const open = (tasks: Task[]) => tasks.filter((t) => t.keyword !== 'DONE' && t.keyword !== 'KILL');

describe('GET /api/tasks', () => {
  beforeEach(start.bind(null, TASK_FIXTURES));

  it('serves { rev, builtAt, tasks } built from the same commit as the index', async () => {
    const [tasks, idx] = [await getTasks(), await getIndex()];
    expect(Object.keys(tasks).sort()).toEqual(['builtAt', 'rev', 'tasks']);
    expect(tasks.rev).toBe(idx.rev);
    expect(tasks.rev).toBe(await remoteHead(r));
    expect(tasks.builtAt).toBe(idx.builtAt);
    expect(tasks.tasks.length).toBeGreaterThan(40);
    const t = tasks.tasks.find((x) => x.file === 'completion/25-priority-and-tags.org') as Task;
    expect(t).toMatchObject({
      keyword: 'TODO',
      priority: 'A',
      title: 'Order seed potatoes',
      tags: ['garden', 'errand'],
      scheduled: { date: '2026-12-20' },
      deadline: null,
      closed: null,
      ordinal: 0,
      journal: false,
      path: [],
    });
    const node = await fileNodeOf('completion/25-priority-and-tags.org');
    expect(t.noteId).toBe(node.id);
    expect(t.noteTitle).toBe(node.title);
  });

  it('marks tasks of a journal note', async () => {
    const t = (await getTasks()).tasks.find((x) => x.file === 'extraction/journal/2026-12-20.org');
    expect(t).toMatchObject({ journal: true, title: 'Call the nursery', path: ['Morning'] });
  });

  it('is read-only: no commit, no work-tree change', async () => {
    const head = await remoteHead(r);
    await getTasks();
    await getTasks();
    expect(await remoteHead(r)).toBe(head);
    expect(await git(r.appDir, ['status', '--porcelain'])).toBe('');
  });

  it('a failed refresh is retried first, as for the index: the answer is the current commit', async () => {
    const before = await remoteHead(r);
    const head = await r.emacs.commit(
      'extraction/late.org',
      ':PROPERTIES:\n:ID: task-note-late\n:END:\n#+title: Late\n\n* TODO Arrived late\n',
    );
    await repo.sync();
    expect(index.rev).toBe(before);
    index.stale = true;
    const tasks = await getTasks();
    expect(tasks.rev).toBe(head);
    expect(tasks.tasks.some((t) => t.title === 'Arrived late')).toBe(true);
    expect(index.stale).toBe(false);
  });

  it('serves the last good list when the retry fails too (no error status, like /api/index)', async () => {
    const good = await getTasks();
    index.stale = true;
    vi.spyOn(repo, 'head').mockRejectedValue(new Error('boom'));
    const res = await app.inject({ method: 'GET', url: '/api/tasks' });
    expect(res.statusCode).toBe(200);
    expect(res.json().rev).toBe(good.rev);
  });
});

describe('tasks rebuilt with the index', () => {
  beforeEach(start.bind(null, TASK_FIXTURES));

  it('a pull that adds a TODO shows it; a save that completes one removes it from the open list', async () => {
    const before = open((await getTasks()).tasks).length;
    const head = await r.emacs.commit(
      'extraction/new-day.org',
      ':PROPERTIES:\n:ID: task-note-new-day\n:END:\n#+title: New day\n\n* TODO Repot the ferns\nSCHEDULED: <2026-12-21 Mon>\n',
    );
    expect((await sync()).statusCode).toBe(200);
    const added = await getTasks();
    expect(added.rev).toBe(head);
    expect(open(added.tasks)).toHaveLength(before + 1);
    const fern = added.tasks.find((t) => t.title === 'Repot the ferns') as Task;
    expect(fern).toMatchObject({ scheduled: { date: '2026-12-21' }, noteTitle: 'New day' });

    const note = await noteOf(fern.noteId);
    const section = headingSections(note.text)[fern.ordinal] as never;
    const text = completeTask(note.text, section, NOW) as string;
    const res = await app.inject({
      method: 'POST',
      url: `/api/notes/${fern.noteId}/save`,
      payload: { text, baseRev: note.rev, device: 'iPhone' },
    });
    expect(res.statusCode).toBe(200);
    const after = await getTasks();
    expect(after.rev).toBe(await remoteHead(r));
    expect(open(after.tasks)).toHaveLength(before);
    expect(after.tasks.find((t) => t.title === 'Repot the ferns')).toMatchObject({
      keyword: 'DONE',
      closed: { date: '2026-12-20', time: '13:42' },
    });
  });

  it('a note that stops being indexed drops its tasks', async () => {
    const node = await fileNodeOf('extraction/structure.org');
    expect((await getTasks()).tasks.some((t) => t.noteId === node.id)).toBe(true);
    await r.emacs.remove('extraction/structure.org');
    await sync();
    expect((await getTasks()).tasks.some((t) => t.noteId === node.id)).toBe(false);
  });

  it('a file with no file node lists no task', async () => {
    const tasks = (await getTasks()).tasks;
    expect(tasks.some((t) => t.file === 'extraction/no-file-node.org')).toBe(false);
    // Org itself sees the heading: it is the missing file node that leaves it out.
    const raw: SourceFile = {
      path: 'extraction/no-file-node.org',
      text: '* TODO Not listed\n',
    };
    expect(extractTasks(raw.text, raw.path, { id: 'x', title: 'x', journal: false })).toHaveLength(
      1,
    );
    await r.emacs.commit(
      'extraction/another-bare.org',
      '#+title: Bare\n\n* TODO Also not listed\n',
    );
    await sync();
    expect((await getTasks()).tasks.some((t) => t.title === 'Also not listed')).toBe(false);
  });
});

describe('a completion is a note save', () => {
  beforeEach(start.bind(null, TASK_FIXTURES));

  const FILE = 'completion/05-scheduled.org';
  const complete = async () => {
    const node = await fileNodeOf(FILE);
    const note = await noteOf(node.id);
    const task = (await getTasks()).tasks.find((t) => t.file === FILE) as Task;
    const text = completeTask(note.text, headingSections(note.text)[task.ordinal] as never, NOW);
    return { node, note, task, text: text as string };
  };

  it('a completion save commits #pocket: UPDATE <file> - <time>', async () => {
    const { node, note, text } = await complete();
    const before = await remoteHead(r);
    const res = await app.inject({
      method: 'POST',
      url: `/api/notes/${node.id}/save`,
      payload: { text, baseRev: note.rev, device: 'iPhone' },
    });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    const info = await commitInfo(r, head);
    expect(info.subject).toMatch(
      /^#pocket: UPDATE 05-scheduled\.org - \d{4}-\d{2}-\d{2} \d{2}:\d{2} [AP]M$/,
    );
    expect(info.parents).toEqual([before]);
    // Exactly the heading and planning lines changed.
    const diff = await git(r.bare, ['diff', '--numstat', before, head]);
    expect(diff).toBe('2\t2\tcompletion/05-scheduled.org');
    expect(await git(r.bare, ['show', `${head}:${FILE}`])).toContain(
      '* DONE Order seed potatoes\nCLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>',
    );
  });

  it('overlapping completion returns 409 and records a conflict', async () => {
    const { node, note, text } = await complete();
    // Another device changed the same heading.
    const theirs = note.text.replace('* TODO Order seed potatoes', '* WAIT Order seed potatoes');
    const emacsHead = await r.emacs.commit(FILE, theirs);
    const res = await app.inject({
      method: 'POST',
      url: `/api/notes/${node.id}/save`,
      payload: { text, baseRev: note.rev, device: 'iPhone' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ status: 'conflict', path: FILE });
    // Nothing was pushed; the task is still open as the other device left it.
    expect(await remoteHead(r)).toBe(emacsHead);
    const { conflicts } = (await app.inject({ method: 'GET', url: '/api/conflicts' })).json();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ path: FILE });
  });

  it('disjoint change elsewhere merges', async () => {
    const { node, note, text } = await complete();
    const theirs = `${note.text}A line added by another device.\n`;
    const emacsHead = await r.emacs.commit(FILE, theirs);
    const res = await app.inject({
      method: 'POST',
      url: `/api/notes/${node.id}/save`,
      payload: { text, baseRev: note.rev, device: 'iPhone' },
    });
    expect(res.statusCode).toBe(200);
    const head = await remoteHead(r);
    expect(head).not.toBe(emacsHead);
    const merged = await git(r.bare, ['show', `${head}:${FILE}`]);
    expect(merged).toContain('* DONE Order seed potatoes');
    expect(merged).toContain('CLOSED: [2026-12-20 Sun 13:42]');
    expect(merged).toContain('A line added by another device.');
    expect((await getTasks()).tasks.find((t) => t.file === FILE)?.keyword).toBe('DONE');
  });
});

describe('rebuild with tasks stays under the index budget', () => {
  it('a corpus of 100 notes rebuilds, tasks included, in under a second', () => {
    const files: SourceFile[] = [];
    for (let i = 0; i < 100; i++) {
      const id = `task-bench-${String(i).padStart(3, '0')}`;
      const body = [
        `:PROPERTIES:\n:ID: ${id}\n:END:\n#+title: Bench note ${i}\n#+filetags: :garden:\n`,
        '* Beds :errand:',
        ...Array.from({ length: 12 }, (_, j) => {
          const d = String(1 + ((i + j) % 28)).padStart(2, '0');
          return j % 3 === 0
            ? `** TODO [#B] Task ${i}.${j} :urgent:\nSCHEDULED: <2026-12-${d} Sun +1w>\nSome text under the task.`
            : j % 3 === 1
              ? `** DONE Task ${i}.${j}\nCLOSED: [2026-12-${d} Sun 08:00]\nMore text.`
              : `** Plain heading ${i}.${j}\nProse prose prose prose prose prose.`;
        }),
        '',
      ].join('\n');
      files.push({ path: `permanent/bench_${i}.org`, text: body });
    }
    const served = new ServedIndex();
    // Warm the JIT once so the measured pass is the steady state.
    served.rebuild('warm', files);
    const t0 = performance.now();
    served.rebuild('bench', files);
    const ms = performance.now() - t0;
    const tasks = served.tasksSnapshot().tasks;
    expect(tasks).toHaveLength(100 * 8);
    // The spec's bound (note-index "Rebuild time"); measured about 13 ms on a laptop (PR body).
    expect(ms).toBeLessThan(1000);
    expect(served.buildMs).toBeLessThan(1000);
  });
});

/**
 * Review mode, now the local run (`npm run dev`, alias `npm run review`;
 * batch 6 decision R1 and R2, AC20 to AC22; local run simplified 2026-12-15):
 * real HTTP through the real Vite proxy to the real API over a temporary bare
 * remote, on ephemeral ports.
 */
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir, type NetworkInterfaceInfo } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GitResult } from '../../api/src/git/exec';
import type { NotesRepo } from '../../api/src/git/repo';
import { runGit } from '../../api/src/git/exec';
import { makeRemote } from '../../api/test/bare-remote';
import {
  API_RELOADED,
  assertConfined,
  EMACS_ALIAS,
  KIT_CONFLICT_FILE,
  KIT_DEVICE_LINE,
  FIXTURES,
  lanUrls,
  liveRootsSnapshot,
  makeRegisteredRemote,
  RELOAD_DEBOUNCE_MS,
  restartingGuard,
  SERVER_CODE,
  startFixtureServer,
  watchServerCode,
  type FixtureServer,
} from '../scripts/fixture-server';
import { EventEmitter } from 'node:events';
import { API_RELOADED_EVENT } from '../src/api/dev-reload';
import { RESTARTING } from '../../api/src/server';

const REPO_ROOT = join(import.meta.dirname, '..', '..', '..');
const SCRIPTS = join(import.meta.dirname, '..', 'scripts');
const FIXTURES_ALL = join(REPO_ROOT, 'fixtures');

async function git(cwd: string, args: string[]): Promise<string> {
  const r = await runGit(args, { cwd });
  if (r.code !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

function hashTree(dir: string): string {
  const h = createHash('sha256');
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else h.update(p).update('\0').update(readFileSync(p)).update('\0');
    }
  };
  walk(dir);
  return h.digest('hex');
}

async function checkoutState() {
  return {
    status: await git(REPO_ROOT, ['status', '--porcelain']),
    head: await git(REPO_ROOT, ['rev-parse', 'HEAD']),
    fixtures: hashTree(FIXTURES_ALL),
  };
}

const apiSeen: string[] = [];
let server: FixtureServer;
let before: Awaited<ReturnType<typeof checkoutState>>;
const remoteHead = () => git(server.paths.bare, ['rev-parse', 'refs/heads/main']);

beforeAll(async () => {
  before = await checkoutState();
  server = await startFixtureServer({
    lan: false,
    webPort: 0,
    logLevel: 'silent',
    onApiRequest: (method, url) => apiSeen.push(`${method} ${url}`),
  });
});
afterAll(async () => {
  await server?.stop();
});

describe('review mode', () => {
  it('save lands in the temp remote', async () => {
    const note = server.notes.find((n) => n.title === 'Compost basics')!;
    const res = await fetch(`${server.webUrl}/api/notes/${encodeURIComponent(note.id)}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { text: string; rev: string };
    const headBefore = await remoteHead();
    const text = body.text.replace(/\n$/, '\nOne line added in review mode.\n');
    expect(text).not.toBe(body.text);

    const save = await fetch(`${server.webUrl}/api/notes/${encodeURIComponent(note.id)}/save`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ text, baseRev: body.rev }),
    });
    expect(save.status).toBe(200);
    expect(((await save.json()) as { status: string }).status).toBe('saved');

    const log = await git(server.paths.bare, ['log', '--format=%H %s', `${headBefore}..main`]);
    const commits = log.split('\n').filter(Boolean);
    expect(commits).toHaveLength(1);
    expect(commits[0]!.split(' ').slice(1).join(' ')).toMatch(/^#pocket: UPDATE/);
    expect(await git(server.paths.bare, ['show', `main:${note.file}`])).toBe(text.trimEnd());
    const blob = await runGit(['cat-file', 'blob', `main:${note.file}`], {
      cwd: server.paths.bare,
    });
    expect(blob.stdout).toBe(text);
  });

  it('create (batch 8) lands in the temp remote as one #pocket: CREATE commit (Q113)', async () => {
    const headBefore = await remoteHead();
    const res = await fetch(`${server.webUrl}/api/notes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'note', title: 'Review Sample', now: '2026-12-15T09:30' }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { path: string; id: string };
    expect(body.path).toBe('permanent/review_sample.org');
    const log = await git(server.paths.bare, ['log', '--format=%s', `${headBefore}..main`]);
    expect(log.split('\n')).toEqual([
      expect.stringMatching(/^#pocket: CREATE review_sample\.org - /),
    ]);
    const files = await git(server.paths.bare, ['diff', '--name-only', headBefore, 'main']);
    expect(files).toBe('permanent/review_sample.org');
    expect(await git(server.paths.bare, ['show', `main:${body.path}`])).toContain(
      '#+title: Review Sample\n#+created: [2026-12-15 Tue 09:30]',
    );
  });

  it('journal (batch 9): a new day lands in the temp remote as one #pocket: CREATE commit (Q113)', async () => {
    const headBefore = await remoteHead();
    const res = await fetch(`${server.webUrl}/api/journal`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ date: '2026-12-03', topic: { heading: 'Review topic' } }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { path: string; id: string };
    expect(body).toMatchObject({ path: 'journal/2026-12-03.org', id: '2026-12-03' });
    const log = await git(server.paths.bare, ['log', '--format=%s', `${headBefore}..main`]);
    expect(log.split('\n')).toEqual([expect.stringMatching(/^#pocket: CREATE 2026-12-03\.org - /)]);
    const files = await git(server.paths.bare, ['diff', '--name-only', headBefore, 'main']);
    expect(files).toBe('journal/2026-12-03.org');
    expect(await git(server.paths.bare, ['show', `main:${body.path}`])).toContain(
      '#+title: December, 03 2026 (Thu)\n#+filetags: :journal:daily:\n\n* Review topic',
    );
  });

  it('link to MOC and its Undo (batch 12) land in the temp remote as #pocket: commits', async () => {
    const headBefore = await remoteHead();
    const index = (await (await fetch(`${server.webUrl}/api/index`)).json()) as {
      rev: string;
      root: string | null;
      nodes: { id: string; file: string; level: number }[];
    };
    const byFile = (f: string) => index.nodes.find((n) => n.level === 0 && n.file === f)!;
    expect(index.root).toBe(byFile('maps/sample_root.org').id);
    const post = (path: string, body: unknown) =>
      fetch(`${server.webUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const res = await post('/api/link', {
      noteId: byFile('permanent/basil_cuttings.org').id,
      mocId: byFile('maps/herb_garden.org').id,
      baseRev: index.rev,
    });
    expect(res.status).toBe(200);
    const linked = (await res.json()) as { status: string; rev: string; paths: string[] };
    expect(linked.status).toBe('linked');
    expect(await git(server.paths.bare, ['rev-parse', 'main'])).toBe(linked.rev);
    const files = await git(server.paths.bare, ['diff', '--name-only', headBefore, 'main']);
    expect(files.split('\n').sort()).toEqual([
      'maps/herb_garden.org',
      'permanent/basil_cuttings.org',
    ]);
    const undo = await post('/api/link/undo', { rev: linked.rev });
    expect(undo.status).toBe(200);
    const log = await git(server.paths.bare, ['log', '--format=%s', `${headBefore}..main`]);
    const subjects = log.split('\n');
    expect(subjects).toHaveLength(2);
    for (const s of subjects) expect(s).toMatch(/^#pocket: /);
    expect(await git(server.paths.bare, ['diff', '--name-only', headBefore, 'main'])).toBe('');
  });

  it('delete note (delete-note) and its Undo land in the temp remote: a #pocket: DELETE commit, then the file back', async () => {
    const headBefore = await remoteHead();
    const index = (await (await fetch(`${server.webUrl}/api/index`)).json()) as {
      nodes: { id: string; file: string; level: number }[];
    };
    const target = index.nodes.find(
      (n) => n.level === 0 && n.file === 'permanent/basil_cuttings.org',
    )!;
    const read = (await (
      await fetch(`${server.webUrl}/api/notes/${encodeURIComponent(target.id)}`)
    ).json()) as { rev: string; text: string };
    const post = (path: string, body: unknown) =>
      fetch(`${server.webUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const res = await post(`/api/notes/${encodeURIComponent(target.id)}/delete`, {
      baseRev: read.rev,
    });
    expect(res.status).toBe(200);
    const deleted = (await res.json()) as { status: string; rev: string; paths: string[] };
    expect(deleted.status).toBe('deleted');
    expect(deleted.paths).toEqual([target.file]);
    expect(await git(server.paths.bare, ['rev-parse', 'main'])).toBe(deleted.rev);
    expect(await git(server.paths.bare, ['diff', '--name-only', headBefore, 'main'])).toBe(
      target.file,
    );
    expect(await git(server.paths.bare, ['log', '-1', '--format=%s', 'main'])).toMatch(
      /^#pocket: DELETE basil_cuttings\.org - /,
    );
    // Undo: the restore route puts the same bytes back at the path.
    const undo = await post('/api/restore', {
      path: target.file,
      text: read.text,
      theirsRev: deleted.rev,
    });
    expect(undo.status).toBe(200);
    const blob = await runGit(['cat-file', 'blob', `main:${target.file}`], {
      cwd: server.paths.bare,
    });
    expect(blob.stdout).toBe(read.text);
  });

  it('proxy rejects every other write', async () => {
    const id = encodeURIComponent(server.notes[0]!.id);
    const json = { 'content-type': 'application/json' };
    const paths = [
      // Batch 10: sync, resolve and discard pass only as exactly these paths.
      '/api/sync/',
      '/api/sync?x=1',
      '/api//sync',
      '/api/sync%2F',
      '/api/sync/now',
      `/api/notes/${id}/resolve/x`,
      `/api/notes/${id}/resolve?x=1`,
      '/api/notes/../resolve',
      '/api/notes/..%2Fsync/resolve',
      '/api/conflicts/abc/discard/x',
      '/api/conflicts/abc/discard?x=1',
      '/api/conflicts/../discard',
      '/api/conflicts/a.b/discard',
      '/api/conflicts/abc/restore/x',
      '/api/conflicts/abc/restore?x=1',
      '/api/conflicts/../restore',
      '/api/conflicts/a.b/restore',
      '/api/restore/',
      '/api/restore?x=1',
      '/api//restore',
      '/api/restore%2F',
      '/api/restore/x',
      '/api/conflicts/abc',
      '/api/conflicts',
      '/api/index',
      `/api/notes/${id}`,
      `/api/notes/${id}/save/x`,
      `/api/notes/${id}/save?x=1`,
      `/api//notes/${id}/save`,
      '/api/notes/..%2Fsync/save',
      `/api/notes/${id}%2Fsave`,
      '/api/notes/../save',
      '/api/notes/./save',
      '/api/notes/',
      '/api/notes?x=1',
      '/api//notes',
      '/api/notes%2F',
      '/api/notes/new',
      '/api/journal/',
      '/api/journal?x=1',
      '/api//journal',
      '/api/journal%2F',
      '/api/journal/2026-12-03',
      '/api/journals',
      '/api/link/',
      '/api/link?x=1',
      '/api//link',
      '/api/link%2F',
      '/api/link/undo/',
      '/api/link/undo?x=1',
      '/api/link/undo/x',
      '/api/link%2Fundo',
      '/api/link/../link',
      '/api/links',
      // delete-note: only exactly /api/notes/<id>/delete.
      `/api/notes/${id}/delete/x`,
      `/api/notes/${id}/delete/`,
      `/api/notes/${id}/delete?x=1`,
      `/api//notes/${id}/delete`,
      `/api/notes/${id}%2Fdelete`,
      '/api/notes/../delete',
      '/api/notes/./delete',
      '/api/notes/..%2Fsync/delete',
    ];
    const cases: { method: string; path: string; headers: Record<string, string> }[] = [];
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      for (const path of paths) cases.push({ method, path, headers: json });
    }
    for (const method of ['PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      cases.push({ method, path: `/api/notes/${id}/save`, headers: json });
      cases.push({ method, path: '/api/notes', headers: json });
      cases.push({ method, path: '/api/journal', headers: json });
      cases.push({ method, path: '/api/sync', headers: json });
      cases.push({ method, path: `/api/notes/${id}/resolve`, headers: json });
      cases.push({ method, path: '/api/conflicts/abc/discard', headers: json });
      cases.push({ method, path: '/api/conflicts/abc/restore', headers: json });
      cases.push({ method, path: '/api/restore', headers: json });
      cases.push({ method, path: '/api/link', headers: json });
      cases.push({ method, path: '/api/link/undo', headers: json });
      cases.push({ method, path: `/api/notes/${id}/delete`, headers: json });
    }
    const save = `/api/notes/${id}/save`;
    cases.push(
      { method: 'POST', path: save, headers: { 'content-type': 'text/plain' } },
      {
        method: 'POST',
        path: save,
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      },
      { method: 'POST', path: save, headers: { 'content-type': 'application/jsonp' } },
      { method: 'POST', path: save, headers: {} },
      { method: 'POST', path: save, headers: { ...json, 'x-http-method-override': 'PUT' } },
      { method: 'POST', path: save, headers: { ...json, 'x-http-method': 'DELETE' } },
      { method: 'POST', path: save, headers: { ...json, 'x-method-override': 'PUT' } },
      { method: 'GET', path: '/api/index', headers: { 'x-http-method-override': 'POST' } },
      { method: 'POST', path: '/api/notes', headers: { 'content-type': 'text/plain' } },
      { method: 'POST', path: '/api/notes', headers: {} },
      { method: 'POST', path: '/api/notes', headers: { ...json, 'x-http-method-override': 'PUT' } },
      { method: 'POST', path: '/api/journal', headers: { 'content-type': 'text/plain' } },
      { method: 'POST', path: '/api/journal', headers: {} },
      { method: 'POST', path: '/api/journal', headers: { ...json, 'x-http-method': 'DELETE' } },
      { method: 'POST', path: '/api/sync', headers: { 'content-type': 'text/plain' } },
      { method: 'POST', path: '/api/sync', headers: {} },
      { method: 'POST', path: '/api/sync', headers: { ...json, 'x-http-method-override': 'PUT' } },
      { method: 'POST', path: `/api/notes/${id}/resolve`, headers: {} },
      {
        method: 'POST',
        path: '/api/conflicts/abc/discard',
        headers: { 'content-type': 'text/plain' },
      },
      {
        method: 'POST',
        path: '/api/conflicts/abc/restore',
        headers: { 'content-type': 'text/plain' },
      },
      { method: 'POST', path: '/api/restore', headers: { 'content-type': 'text/plain' } },
      { method: 'POST', path: '/api/restore', headers: {} },
      { method: 'POST', path: '/api/link', headers: { 'content-type': 'text/plain' } },
      { method: 'POST', path: '/api/link', headers: {} },
      { method: 'POST', path: '/api/link/undo', headers: { 'content-type': 'text/plain' } },
      { method: 'POST', path: '/api/link/undo', headers: { ...json, 'x-method-override': 'PUT' } },
    );
    const head = await remoteHead();
    apiSeen.length = 0;
    const failures: string[] = [];
    for (const c of cases) {
      // node:http, not fetch: fetch normalises "..", "./" and "//" before sending.
      const status = await rawRequest(server.webUrl, c.method, c.path, c.headers, '{}');
      if (status !== 405)
        failures.push(`${c.method} ${c.path} ${JSON.stringify(c.headers)} → ${status}`);
    }
    expect(failures).toEqual([]);
    expect(apiSeen).toEqual([]);
    expect(await remoteHead()).toBe(head);
  });

  it('batch 10: Sync, a kit-made conflict resolved by Keep mine, and Not synced on demand, all on the temp remote only', async () => {
    const note = server.notes.find((n) => n.file === KIT_CONFLICT_FILE)!;
    const json = { 'content-type': 'application/json' };
    const post = (path: string, body: unknown = {}) =>
      fetch(`${server.webUrl}${path}`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify(body),
      });

    // Sync through the proxy: a pull that pushes nothing.
    const pulled = await post('/api/sync', { push: false });
    expect(pulled.status).toBe(200);

    // The kit page, and its conflict control.
    const page = await fetch(`${server.webUrl}/__kit`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('Make a conflict');
    expect((await fetch(`${server.webUrl}/__kit/conflict`)).status).toBe(405);
    const headBefore = await remoteHead();
    const made = await fetch(`${server.webUrl}/__kit/conflict`, { method: 'POST' });
    expect(made.status, await made.clone().text()).toBe(200);
    const list = (
      (await (await fetch(`${server.webUrl}/api/conflicts`)).json()) as {
        conflicts: {
          id: string;
          path: string;
          theirsSubject: string;
        }[];
      }
    ).conflicts;
    expect(list).toHaveLength(1);
    expect(list[0]!.path).toBe(KIT_CONFLICT_FILE);
    expect(list[0]!.theirsSubject).toBe(`#desktop: UPDATE ${KIT_CONFLICT_FILE}`);
    // Only "Emacs" pushed: one #desktop: commit on the temp remote.
    const desktop = await git(server.paths.bare, ['log', '--format=%s', `${headBefore}..main`]);
    expect(desktop).toBe(`#desktop: UPDATE ${KIT_CONFLICT_FILE}`);

    // Keep mine through the proxy: one #pocket: commit with exactly mine.
    const record = (await (
      await fetch(`${server.webUrl}/api/conflicts/${list[0]!.id}`)
    ).json()) as { mine: string; theirsRev: string };
    expect(record.mine).toContain(KIT_DEVICE_LINE);
    const head = await remoteHead();
    const kept = await post(`/api/notes/${encodeURIComponent(note.id)}/resolve`, {
      text: record.mine,
      theirsRev: record.theirsRev,
      kind: 'mine',
      conflictId: list[0]!.id,
      device: 'Browser',
    });
    expect(kept.status).toBe(200);
    const log = await git(server.paths.bare, ['log', '--format=%s', `${head}..main`]);
    expect(log).toMatch(/^#pocket: UPDATE compost_basics\.org - /);
    const blob = await runGit(['cat-file', 'blob', `main:${KIT_CONFLICT_FILE}`], {
      cwd: server.paths.bare,
    });
    expect(blob.stdout).toBe(record.mine);
    expect(await (await fetch(`${server.webUrl}/api/conflicts`)).json()).toEqual({ conflicts: [] });

    // A second kit conflict, dropped through the proxy (Keep the other side).
    expect((await fetch(`${server.webUrl}/__kit/conflict`, { method: 'POST' })).status).toBe(200);
    const [second] = (
      (await (await fetch(`${server.webUrl}/api/conflicts`)).json()) as {
        conflicts: { id: string }[];
      }
    ).conflicts;
    const shown = (await (await fetch(`${server.webUrl}/api/conflicts/${second!.id}`)).json()) as {
      path: string;
      theirsRev: string;
    };
    expect(
      (
        await post(`/api/conflicts/${second!.id}/discard`, {
          path: shown.path,
          theirsRev: shown.theirsRev,
        })
      ).status,
    ).toBe(200);
    expect(await (await fetch(`${server.webUrl}/api/conflicts`)).json()).toEqual({ conflicts: [] });
    // Restore mine (round 1, JC) passes the proxy too: the API answers (no such record).
    const restore = await post('/api/conflicts/20261216T090000Z-0123abcd/restore', {
      text: 'x\n',
      theirsRev: shown.theirsRev,
    });
    expect(restore.status).toBe(404);
    // So does the recordless Restore mine (round 3, NA): the API refuses a
    // path that exists at the revision named, nothing written.
    const restorePath = await post('/api/restore', {
      path: note.file,
      text: 'x\n',
      theirsRev: shown.theirsRev,
    });
    expect(restorePath.status).toBe(400);

    // Not synced on demand: the temp remote refuses pushes, a save is kept unpushed.
    expect((await fetch(`${server.webUrl}/__kit/pushes-off`, { method: 'POST' })).status).toBe(200);
    const current = (await (
      await fetch(`${server.webUrl}/api/notes/${encodeURIComponent(note.id)}`)
    ).json()) as { text: string; rev: string };
    const refusedHead = await remoteHead();
    const save = await post(`/api/notes/${encodeURIComponent(note.id)}/save`, {
      text: `${current.text}A line saved while pushes are refused.\n`,
      baseRev: current.rev,
      device: 'Browser',
    });
    expect(save.status).toBe(202);
    expect(await remoteHead()).toBe(refusedHead);
    const details = (await (await fetch(`${server.webUrl}/api/sync`)).json()) as {
      unpushed: number;
    };
    expect(details.unpushed).toBe(1);
    // Accept again: Sync now pushes it.
    expect((await fetch(`${server.webUrl}/__kit/pushes-on`, { method: 'POST' })).status).toBe(200);
    const pushed = await post('/api/sync');
    expect(pushed.status).toBe(200);
    expect(await remoteHead()).not.toBe(refusedHead);
    expect(existsSync(join(server.paths.bare, 'hooks', 'pre-receive'))).toBe(false);
  });

  it('clone refuses non-file protocols', async () => {
    const { appDir, emacsDir } = server.paths;
    for (const dir of [appDir, emacsDir]) {
      expect(await git(dir, ['config', '--local', '--get', 'protocol.allow'])).toBe('never');
      expect(await git(dir, ['config', '--local', '--get', 'protocol.file.allow'])).toBe('always');
    }
    const push = await runGit(['push', 'https://example.invalid/notes.git', 'main'], {
      cwd: appDir,
    });
    expect(push.code).not.toBe(0);
    expect(push.stderr).toMatch(/transport 'https' not allowed/);
    expect(await git(appDir, ['remote'])).toBe('origin');
    expect(await git(appDir, ['config', '--get', 'remote.origin.url'])).toBe(server.paths.bare);
  });

  it('default binds 127.0.0.1', () => {
    // The addresses the sockets are bound to, not the options passed in.
    expect(server.bound).toEqual({ web: '127.0.0.1', api: '127.0.0.1' });
    expect(server.webHost).toBe('127.0.0.1');
    expect(server.apiHost).toBe('127.0.0.1');
    expect(server.lanUrls).toEqual([]);
  });

  it('serves only apps/web, packages and dependencies (no /@fs into the rest of the checkout)', async () => {
    const fsUrl = (...parts: string[]) => {
      const p = realpathSync.native(join(REPO_ROOT, ...parts)).replace(/\\/g, '/');
      return `${server.webUrl}/@fs${p.startsWith('/') ? '' : '/'}${encodeURI(p)}`;
    };
    for (const denied of [
      ['package.json'],
      ['README.md'],
      ['fixtures', 'read-view', 'permanent', 'compost_basics.org'],
      ['apps', 'api', 'package.json'],
    ]) {
      expect((await fetch(fsUrl(...denied))).status, denied.join('/')).toBe(403);
    }
    // The app still loads, through /@fs too, and the proxy still answers.
    expect((await fetch(`${server.webUrl}/`)).status).toBe(200);
    expect((await fetch(`${server.webUrl}/src/main.tsx`)).status).toBe(200);
    expect((await fetch(fsUrl('packages', 'org', 'src', 'index.ts'))).status).toBe(200);
    expect((await fetch(fsUrl('node_modules', 'vite', 'dist', 'client', 'env.mjs'))).status).toBe(
      200,
    );
    expect((await fetch(`${server.webUrl}/api/index`)).status).toBe(200);
  });

  it('desktop-edit commits and pushes one fixture file to the temp bare remote', async () => {
    const note = server.notes.find((n) => n.title === 'Compost basics')!;
    const head = await remoteHead();
    const r = await desktopEdit(server, [note.file]);
    expect(r.code, r.err).toBe(0);
    const log = await git(server.paths.bare, ['log', '--format=%s', `${head}..main`]);
    expect(log).toBe(`#desktop: UPDATE ${note.file}`);
    expect(await git(server.paths.bare, ['show', `main:${note.file}`])).toMatch(
      /# edited in the Emacs clone$/,
    );
  });

  it('desktop-edit refuses paths outside the clone before writing anything', async () => {
    const sentinel = join(server.paths.root, 'outside.org');
    writeFileSync(sentinel, 'sentinel\n');
    try {
      const head = await remoteHead();
      const emacsHead = await git(server.paths.emacsDir, ['rev-parse', 'HEAD']);
      const bad = [
        ['../outside.org'],
        [sentinel],
        [sentinel.replace(/\\/g, '/')],
        ['permanent\\compost_basics.org'],
        [':(top)permanent/compost_basics.org'],
        ['permanent/../../outside.org'],
        ['permanent/*.org'],
        ['not-tracked.org'],
        [],
        [server.notes[0]!.file, server.notes[1]!.file],
      ];
      for (const args of bad) {
        const r = await desktopEdit(server, args);
        expect(r.code, `${JSON.stringify(args)}: ${r.out}`).not.toBe(0);
        expect(r.err).toMatch(/desktop-edit: /);
      }
      expect(readFileSync(sentinel, 'utf8')).toBe('sentinel\n');
      expect(existsSync(join(server.paths.emacsDir, 'not-tracked.org'))).toBe(false);
      expect(await git(server.paths.emacsDir, ['status', '--porcelain'])).toBe('');
      expect(await git(server.paths.emacsDir, ['rev-parse', 'HEAD'])).toBe(emacsHead);
      expect(await remoteHead()).toBe(head);
    } finally {
      rmSync(sentinel, { force: true });
    }
  });

  it('desktop-edit ignores inherited git config that redirects the push', async () => {
    const other = mkdtempSync(join(tmpdir(), 'orp-sentinel-'));
    try {
      const sentinelBare = join(other, 'sentinel.git');
      await git(other, ['init', '--quiet', '--bare', '--initial-branch', 'main', sentinelBare]);
      const refsBefore = await git(sentinelBare, ['for-each-ref']);
      const note = server.notes.find((n) => n.title === 'Compost basics')!;
      const head = await remoteHead();
      const r = await desktopEdit(server, [note.file], {
        GIT_CONFIG_COUNT: '3',
        GIT_CONFIG_KEY_0: 'remote.origin.pushurl',
        GIT_CONFIG_VALUE_0: sentinelBare,
        GIT_CONFIG_KEY_1: `url.${sentinelBare}.insteadOf`,
        GIT_CONFIG_VALUE_1: server.paths.bare,
        GIT_CONFIG_KEY_2: `url.${sentinelBare}.pushInsteadOf`,
        GIT_CONFIG_VALUE_2: server.paths.bare,
        GIT_CONFIG_PARAMETERS: `'remote.origin.pushurl'='${sentinelBare.replace(/\\/g, '/')}'`,
      });
      expect(r.code, r.err).toBe(0);
      const log = await git(server.paths.bare, ['log', '--format=%s', `${head}..main`]);
      expect(log).toBe(`#desktop: UPDATE ${note.file}`);
      expect(await git(sentinelBare, ['for-each-ref'])).toBe(refsBefore);
      expect(refsBefore).toBe('');
    } finally {
      rmSync(other, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

  it('checkout and fixtures unchanged', async () => {
    expect(await checkoutState()).toEqual(before);
    expect(server.paths.root.startsWith(REPO_ROOT)).toBe(false);
  });
});

it('temp root deleted on stop', async () => {
  const s = await startFixtureServer({
    lan: false,
    webPort: 0,
    logLevel: 'silent',
  });
  expect(existsSync(s.paths.bare)).toBe(true);
  expect(existsSync(s.paths.conflictsDir.replace(/conflicts$/, ''))).toBe(true);
  await s.stop();
  expect(existsSync(s.paths.root)).toBe(false);
  await s.stop(); // twice is harmless
});

it('the API stops after a create it cannot fast-forward to, and comes back on the same port (review round 7)', async () => {
  const repos: NotesRepo[] = [];
  const s = await startFixtureServer({
    lan: false,
    webPort: 0,
    logLevel: 'silent',
    onRepo: (repo) => repos.push(repo),
  });
  try {
    expect(repos).toHaveLength(1);
    // The first API's local fast-forwards after the push fail (index.lock held).
    const target = repos[0] as unknown as {
      git: (args: readonly string[], ...rest: unknown[]) => Promise<GitResult>;
    };
    const real = target.git.bind(repos[0]);
    let pushed = false;
    vi.spyOn(target, 'git').mockImplementation((args, ...rest) => {
      if (args[0] === 'push') pushed = true;
      if (args[0] === 'merge' && pushed) {
        return Promise.resolve({ code: 128, stdout: '', stderr: 'fatal: index.lock (test)' });
      }
      return real(args, ...rest);
    });
    const res = await fetch(`${s.webUrl}/api/notes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'note', title: 'Sample Cold Frame', now: '2026-12-16T09:00' }),
    });
    expect(res.status).toBe(201);
    const { id, path, rev } = (await res.json()) as { id: string; path: string; rev: string };
    expect(repos[0]!.halted).toBe(true);
    await s.restarted();
    expect(repos).toHaveLength(2);
    // The same port, a new API from the clone on disk, the create pulled in.
    const note = await fetch(`${s.webUrl}/api/notes/${id}`);
    expect(note.status).toBe(200);
    const body = (await note.json()) as { rev: string; text: string };
    expect(body.rev).toBe(rev);
    const blob = await runGit(['cat-file', 'blob', `main:${path}`], { cwd: s.paths.bare });
    expect(body.text).toBe(blob.stdout);
    expect((await fetch(`${s.apiUrl}/healthz`)).status).toBe(200);
    // Still only the temporary bare remote.
    expect(await git(s.paths.bare, ['rev-parse', 'refs/heads/main'])).toBe(rev);
    const origin = await git(s.paths.appDir, ['remote', 'get-url', 'origin']);
    expect(realpathSync.native(origin)).toBe(realpathSync.native(s.paths.bare));
  } finally {
    await s.stop();
  }
});

describe('server code changes reload the API in place (batch 9 round 1)', () => {
  /** A stand-in for the dev server's file watcher. */
  function fakeWatcher() {
    const e = new EventEmitter();
    const added: string[] = [];
    return Object.assign(e, {
      added,
      add(paths: string | readonly string[]) {
        added.push(...(typeof paths === 'string' ? [paths] : paths));
        return e;
      },
    });
  }
  const ORG_FILE = join(SERVER_CODE[1]!, 'journal.ts');
  const API_FILE = join(SERVER_CODE[0]!, 'git', 'repo.ts');

  it('the watcher: both trees watched, a burst of changes is one reload, other files none', async () => {
    vi.useFakeTimers();
    try {
      const w = fakeWatcher();
      const onChange = vi.fn();
      const stop = watchServerCode(w as never, SERVER_CODE, onChange);
      expect(w.added.map((p) => basename(p))).toEqual(['src', 'src']);
      w.emit('change', ORG_FILE);
      w.emit('change', API_FILE);
      w.emit('add', join(SERVER_CODE[0]!, 'new-file.ts'));
      vi.advanceTimersByTime(RELOAD_DEBOUNCE_MS - 1);
      expect(onChange).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onChange).toHaveBeenCalledTimes(1);
      // The web app's own files (Vite hot-reloads those) and the tests: no reload.
      w.emit('change', join(REPO_ROOT, 'apps', 'web', 'src', 'App.tsx'));
      w.emit('change', join(REPO_ROOT, 'packages', 'org', 'test', 'journal.test.ts'));
      w.emit('unlink', join(SERVER_CODE[1]!, 'gone.ts'));
      vi.advanceTimersByTime(RELOAD_DEBOUNCE_MS);
      expect(onChange).toHaveBeenCalledTimes(2);
      stop();
      w.emit('change', ORG_FILE);
      vi.advanceTimersByTime(RELOAD_DEBOUNCE_MS);
      expect(onChange).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('while the API restarts, the web server answers /api itself with 503 restarting (round 2 live reload)', () => {
    let down = true;
    const guard = restartingGuard(() => down);
    const answer = (url: string) => {
      const res = {
        statusCode: 200,
        headers: {} as Record<string, string>,
        body: '',
        setHeader(k: string, v: string) {
          this.headers[k] = v;
        },
        end(b: string) {
          this.body = b;
        },
      };
      const next = vi.fn();
      guard({ url } as never, res as never, next);
      return { res, passed: next.mock.calls.length === 1 };
    };
    const api = answer('/api/notes/2026-12-14');
    expect(api.passed).toBe(false);
    expect(api.res.statusCode).toBe(503);
    expect(JSON.parse(api.res.body)).toEqual({ error: 'restarting', message: RESTARTING });
    expect(answer('/api').passed).toBe(false);
    // The app itself, and paths that only start like /api, still load.
    expect(answer('/').passed).toBe(true);
    expect(answer('/src/main.tsx').passed).toBe(true);
    expect(answer('/apix').passed).toBe(true);
    down = false;
    expect(answer('/api/notes/2026-12-14').passed).toBe(true);
  });

  it('a change restarts the API on the same port with freshly loaded code, the temp remote and its contents kept', async () => {
    const repos: NotesRepo[] = [];
    const w = fakeWatcher();
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const notified: string[] = [];
    const s = await startFixtureServer({
      lan: false,
      webPort: 0,
      logLevel: 'silent',
      onRepo: (repo) => repos.push(repo),
      serverCodeWatcher: w as never,
      onPagesNotified: (event) => notified.push(event),
    });
    try {
      // A write before the reload.
      const res = await fetch(`${s.webUrl}/api/journal`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ date: '2026-12-20', topic: { heading: 'Before the reload' } }),
      });
      expect(res.status).toBe(201);
      const head = await git(s.paths.bare, ['rev-parse', 'refs/heads/main']);
      w.emit('change', ORG_FILE);
      await new Promise((resolve) => setTimeout(resolve, RELOAD_DEBOUNCE_MS + 50));
      await s.restarted();
      expect(repos).toHaveLength(2);
      // The server code was loaded afresh: another class than the one the kit started with.
      expect(repos[1]!.constructor).not.toBe(repos[0]!.constructor);
      expect(log.mock.calls.filter((c) => c[0] === API_RELOADED)).toHaveLength(1);
      // The open pages are told once, after the reloaded API listens (round 2 live reload).
      expect(notified).toEqual([API_RELOADED_EVENT]);
      // The same port, the same temporary remote with the earlier write.
      expect((await fetch(`${s.apiUrl}/healthz`)).status).toBe(200);
      const day = await fetch(`${s.webUrl}/api/notes/2026-12-20`);
      expect(day.status).toBe(200);
      expect(((await day.json()) as { text: string }).text).toContain('* Before the reload');
      expect(await git(s.paths.bare, ['rev-parse', 'refs/heads/main'])).toBe(head);
      const origin = await git(s.paths.appDir, ['remote', 'get-url', 'origin']);
      expect(realpathSync.native(origin)).toBe(realpathSync.native(s.paths.bare));
      // And it still writes, with the reloaded code.
      const after = await fetch(`${s.webUrl}/api/journal`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ date: '2026-12-20', topic: { heading: 'After the reload' } }),
      });
      expect(after.status).toBe(200);
    } finally {
      log.mockRestore();
      await s.stop();
    }
  }, 60_000);
});

it('confinement compares the raw url bytes: FF in place of a literal U+FFFD in the fixture path is refused (review round 12)', async () => {
  // A temp directory whose path holds U+FFFD (UTF-8 EF BF BD), so the
  // generated fixture path does too.
  const outer = mkdtempSync(join(tmpdir(), 'orp-fffd-\uFFFD-'));
  const keys = process.platform === 'win32' ? ['TEMP', 'TMP'] : ['TMPDIR'];
  const saved = keys.map((k) => process.env[k]);
  for (const k of keys) process.env[k] = outer;
  try {
    const remote = await makeRemote();
    expect(remote.bare).toContain('\uFFFD');
    const appDir = join(remote.root, 'app');
    await git(remote.root, ['clone', '--quiet', remote.bare, appDir]);
    await git(appDir, ['config', '--local', 'protocol.allow', 'never']);
    await assertConfined(remote, appDir);
    // The url's U+FFFD bytes become the single byte FF: on POSIX another
    // path, yet it decodes to the same text as the fixture path.
    const config = join(appDir, '.git', 'config');
    const bytes = readFileSync(config);
    const fffd = Buffer.from('\uFFFD', 'utf8');
    const parts: Buffer[] = [];
    let at = 0;
    for (let i = bytes.indexOf(fffd); i !== -1; i = bytes.indexOf(fffd, at)) {
      parts.push(bytes.subarray(at, i), Buffer.from([0xff]));
      at = i + fffd.length;
    }
    parts.push(bytes.subarray(at));
    expect(parts.length).toBeGreaterThan(1);
    writeFileSync(config, Buffer.concat(parts));
    const url = await runGit(['remote', 'get-url', 'origin'], { cwd: appDir });
    expect(url.raw?.includes(0xff)).toBe(true);
    expect(url.stdout.trim()).toBe(remote.bare);
    await expect(assertConfined(remote, appDir)).rejects.toThrow('an origin url is not UTF-8');
  } finally {
    keys.forEach((k, i) => {
      if (saved[i] === undefined) Reflect.deleteProperty(process.env, k);
      else process.env[k] = saved[i];
    });
    rmSync(outer, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

/** Ways the clone can change after launch so its pushes would go elsewhere. */
const RESTART_PLANTS: [
  string,
  (appDir: string, fixture: string, wrong: string) => Promise<void>,
][] = [
  [
    'a pushurl to another bare repository (review round 8)',
    async (appDir, _fixture, wrong) => {
      await git(appDir, ['config', '--local', 'remote.origin.pushurl', wrong]);
    },
  ],
  [
    'another url first, the fixture url last (review round 9)',
    async (appDir, fixture, wrong) => {
      await git(appDir, ['config', '--local', 'remote.origin.url', wrong]);
      await git(appDir, ['config', '--local', '--add', 'remote.origin.url', fixture]);
    },
  ],
  [
    // On POSIX a sibling path ending in LF is another repository (review round 10).
    'the fixture url followed by a line feed (review round 10)',
    async (appDir, fixture) => {
      await git(appDir, ['config', '--local', 'remote.origin.url', `${fixture}\n`]);
    },
  ],
  [
    // On POSIX a sibling path ending in CR is another repository (review round 11).
    'the fixture url followed by a carriage return (review round 11)',
    async (appDir, fixture) => {
      await git(appDir, ['config', '--local', 'remote.origin.url', `${fixture}\r`]);
    },
  ],
  [
    // A directory link then "..": lexically the fixture, but POSIX follows the
    // link first and reaches the other bare copy (review round 11). A junction
    // on Windows needs no privilege.
    'a directory link followed by .. in the url (review round 11)',
    async (appDir, fixture, wrong) => {
      const target = join(dirname(wrong), 'child');
      mkdirSync(target);
      const link = join(dirname(fixture), 'link');
      symlinkSync(target, link, 'junction');
      const url = [link, '..', basename(fixture)].join(sep);
      await git(appDir, ['config', '--local', 'remote.origin.url', url]);
    },
  ],
  [
    // Absolute, no "..", the same real path: refused only by the exact
    // generated spelling (review round 12).
    'a literal . component in the url (review round 12)',
    async (appDir, fixture) => {
      const url = [dirname(fixture), '.', basename(fixture)].join(sep);
      await git(appDir, ['config', '--local', 'remote.origin.url', url]);
    },
  ],
];
for (const [name, plant] of RESTART_PLANTS)
  it(`the restart re-runs the confinement checks first: ${name} keeps the API down`, async () => {
    const repos: NotesRepo[] = [];
    const s = await startFixtureServer({
      lan: false,
      webPort: 0,
      logLevel: 'silent',
      onRepo: (repo) => repos.push(repo),
    });
    const other = mkdtempSync(join(tmpdir(), 'orp-wrong-dest-'));
    // Named as the fixture, so a url reaching it by a link spells the fixture path.
    const wrongBare = join(other, basename(s.paths.bare));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await git(other, ['init', '--quiet', '--bare', wrongBare]);
      const target = repos[0] as unknown as {
        git: (args: readonly string[], ...rest: unknown[]) => Promise<GitResult>;
      };
      const real = target.git.bind(repos[0]);
      let pushed = false;
      vi.spyOn(target, 'git').mockImplementation(async (args, ...rest) => {
        if (args[0] === 'push') pushed = true;
        if (args[0] === 'merge' && pushed) {
          // The clone changes after launch: its pushes would go elsewhere.
          await plant(s.paths.appDir, s.paths.bare, wrongBare);
          return { code: 128, stdout: '', stderr: 'fatal: index.lock (test)' };
        }
        return real(args, ...rest);
      });
      const res = await fetch(`${s.webUrl}/api/notes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'note', title: 'Sample Cold Frame', now: '2026-12-16T09:00' }),
      });
      expect(res.status).toBe(201);
      const { rev } = (await res.json()) as { rev: string };
      await s.restarted();
      // Refused before any new repo, sync or push: the API stays down.
      expect(repos).toHaveLength(1);
      expect(errors.mock.calls.flat().join(' ')).toContain('the API could not restart');
      await expect(fetch(`${s.apiUrl}/healthz`)).rejects.toThrow();
      expect(await git(wrongBare, ['for-each-ref'])).toBe('');
      expect(await git(s.paths.bare, ['rev-parse', 'refs/heads/main'])).toBe(rev);
    } finally {
      errors.mockRestore();
      await s.stop();
      rmSync(other, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

it('the restart fails closed when the fixture clone is gone (review round 8)', async () => {
  const repos: NotesRepo[] = [];
  const s = await startFixtureServer({
    lan: false,
    webPort: 0,
    logLevel: 'silent',
    onRepo: (repo) => repos.push(repo),
  });
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const target = repos[0] as unknown as {
      git: (args: readonly string[], ...rest: unknown[]) => Promise<GitResult>;
    };
    const real = target.git.bind(repos[0]);
    let pushed = false;
    let merges = 0;
    vi.spyOn(target, 'git').mockImplementation(async (args, ...rest) => {
      if (args[0] === 'push') pushed = true;
      if (args[0] === 'merge' && pushed) {
        // The last local attempt: the clone is gone before the restart runs.
        if (++merges === 3) {
          rmSync(join(s.paths.appDir, '.git'), { recursive: true, force: true, maxRetries: 5 });
        }
        return { code: 128, stdout: '', stderr: 'fatal: index.lock (test)' };
      }
      return real(args, ...rest);
    });
    const res = await fetch(`${s.webUrl}/api/notes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'note', title: 'Sample Seed Bed', now: '2026-12-16T09:00' }),
    });
    expect(res.status).toBe(201);
    expect(merges).toBe(3);
    await s.restarted();
    expect(repos).toHaveLength(1);
    await expect(fetch(`${s.apiUrl}/healthz`)).rejects.toThrow();
  } finally {
    errors.mockRestore();
    await s.stop();
  }
});

describe('temp root registration during construction', () => {
  it('makeRemote removes its root when construction throws', async () => {
    const seen: string[] = [];
    const missing = join(tmpdir(), 'orp-no-such-fixtures-dir', 'x');
    await expect(makeRemote(missing, (root) => seen.push(root))).rejects.toThrow();
    expect(seen).toHaveLength(1);
    expect(existsSync(seen[0]!)).toBe(false);

    const thrown: string[] = [];
    await expect(
      makeRemote(FIXTURES, (root) => {
        thrown.push(root);
        throw new Error('injected');
      }),
    ).rejects.toThrow('injected');
    expect(existsSync(thrown[0]!)).toBe(false);
  });

  it('the fixture server lists its root before the first git call and drops it on failure', async () => {
    const before = new Set(liveRootsSnapshot());
    const pending = makeRegisteredRemote(join(tmpdir(), 'orp-no-such-fixtures-dir', 'x'));
    // mkdtemp and the registration run synchronously, before makeRemote awaits git.
    const added = liveRootsSnapshot().filter((r) => !before.has(r));
    expect(added).toHaveLength(1);
    expect(existsSync(added[0]!)).toBe(true);
    await expect(pending).rejects.toThrow();
    expect(existsSync(added[0]!)).toBe(false);
    expect(liveRootsSnapshot()).not.toContain(added[0]);

    const ok = makeRegisteredRemote();
    const root = liveRootsSnapshot().find((r) => !before.has(r))!;
    const remote = await ok;
    expect(remote.root).toBe(root);
    expect(liveRootsSnapshot()).toContain(root);
    remote.cleanup();
    expect(existsSync(root)).toBe(false);
  });
});

describe('a redirected push destination in the app clone is refused before serving', () => {
  let other: string;
  let sentinelBare: string;
  beforeAll(async () => {
    other = mkdtempSync(join(tmpdir(), 'orp-sentinel-'));
    sentinelBare = join(other, 'sentinel.git');
    await git(other, ['init', '--quiet', '--bare', '--initial-branch', 'main', sentinelBare]);
  });
  afterAll(() => {
    rmSync(other, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  const plants: [string, (appDir: string, bare: string) => string[], RegExp][] = [
    ['pushurl', () => ['remote.origin.pushurl', sentinelBare], /origin has a pushurl/],
    ['url.insteadOf', (_, bare) => [`url.${sentinelBare}.insteadOf`, bare], /rewrites urls/],
    [
      'url.pushInsteadOf',
      (_, bare) => [`url.${sentinelBare}.pushInsteadOf`, bare],
      /rewrites urls/,
    ],
    // A second url: git pushes to every one (review round 9).
    ['second url', () => ['--add', 'remote.origin.url', sentinelBare], /origin has 2 fetch urls/],
  ];
  for (const [name, plant, reason] of plants) {
    it(`refuses a local ${name}, deletes the root, leaves the sentinel repo alone`, async () => {
      let appDir = '';
      const apiSeen: string[] = [];
      await expect(
        startFixtureServer({
          lan: false,
          webPort: 0,
          logLevel: 'silent',
          onApiRequest: (m, u) => apiSeen.push(`${m} ${u}`),
          beforeConfinement: async (dir) => {
            appDir = dir;
            const bare = await git(dir, ['config', '--local', '--get', 'remote.origin.url']);
            await git(dir, ['config', '--local', ...plant(dir, bare)]);
          },
        }),
      ).rejects.toThrow(reason);
      expect(appDir).not.toBe('');
      // appDir is <root>/app/notes: the whole root is gone.
      expect(existsSync(join(appDir, '..', '..'))).toBe(false);
      expect(apiSeen).toEqual([]);
      expect(await git(sentinelBare, ['for-each-ref'])).toBe('');
    });
  }

  it('baseline: the same hook without a plant serves normally', async () => {
    let ran = false;
    const s = await startFixtureServer({
      lan: false,
      webPort: 0,
      logLevel: 'silent',
      beforeConfinement: async () => {
        ran = true;
      },
    });
    try {
      expect(ran).toBe(true);
      expect((await fetch(`${s.webUrl}/api/index`)).status).toBe(200);
    } finally {
      await s.stop();
    }
  });
});

it('npm run dev and npm run review start the same script; dev:fixtures is gone', () => {
  const root = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  const web = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  // Both root entries hand their arguments (only --lan is accepted) to apps/web review.
  expect(root.scripts.dev).toBe('npm run review -w @org-roam-pocket/web --');
  expect(root.scripts.review).toBe(root.scripts.dev);
  expect(web.scripts.review).toBe('node --import tsx scripts/review.ts');
  // No read-only fixture mode and no other way to start the fixture server.
  expect(root.scripts['dev:fixtures']).toBeUndefined();
  expect(web.scripts['dev:fixtures']).toBeUndefined();
  expect(existsSync(join(SCRIPTS, 'dev-fixtures.ts'))).toBe(false);
  // apps/web's own dev (bare Vite, for component work) has no API and no proxy target.
  expect(web.scripts.dev).toBe('vite');
});

it('npm run dev refuses any argument but --lan, before starting anything', async () => {
  const r = await runNpm(['run', 'dev', '--', '--remote', 'x']);
  expect(r.code, r.out + r.err).not.toBe(0);
  expect(r.err).toMatch(/dev: unknown argument --remote x \(the only option is --lan\)/);
  expect(r.out + r.err).not.toMatch(/Temp root:/);
});

/** npm itself, run by this Node (no shell), from the repository root. */
function runNpm(args: string[]): Promise<{ code: number | null; out: string; err: string }> {
  const candidates = [
    process.env.npm_execpath ?? '',
    join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  const cli = candidates.find((c) => /npm-cli\.js$/u.test(c) && existsSync(c));
  if (!cli) throw new Error(`npm-cli.js not found (tried ${candidates.join(', ')})`);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd: REPO_ROOT,
      env: { ...process.env, PORT: '0' },
      windowsHide: true,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out, err }));
  });
}

it('review sources read no env or argv beyond PORT and --lan', () => {
  for (const file of ['review.ts', 'fixture-server.ts']) {
    // Code only: comments may name what the script does not do.
    const src = readFileSync(join(SCRIPTS, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    const env = [...src.matchAll(/process\s*\.\s*env\b(\s*\.\s*\w+|\s*\[[^\]]*\])?/g)].map((m) =>
      m[0].replace(/\s/g, ''),
    );
    expect(
      env.every((e) => e === 'process.env.PORT'),
      `${file}: ${env.join(', ')}`,
    ).toBe(true);
    const argv = [...src.matchAll(/process\s*\.\s*argv\b[^;\n]*/g)].map((m) => m[0]);
    if (file === 'review.ts') expect(argv).toEqual(['process.argv.slice(2)']);
    else expect(argv).toEqual([]);
    expect(src).not.toMatch(/loadConfig|dotenv|import\.meta\.env|\.env['"]|ENV_FILE|DATA_DIR/);
    expect(src).not.toMatch(/NOTES_REMOTE|ORP_API_URL|readFileSync|process\.(stdin|execArgv)/);
  }
  // The only accepted argument is --lan.
  const review = readFileSync(join(SCRIPTS, 'review.ts'), 'utf8');
  expect(review).toMatch(/a !== '--lan'/);
  expect(FIXTURES.replace(/\\/g, '/')).toMatch(/fixtures\/read-view$/);
});

it('--lan binds the web socket to 0.0.0.0 and the API socket to 127.0.0.1', async () => {
  const s = await startFixtureServer({ lan: true, webPort: 0, logLevel: 'silent' });
  try {
    // From server.address(), whatever network adapters this machine has.
    expect(s.bound).toEqual({ web: '0.0.0.0', api: '127.0.0.1' });
    expect(new URL(s.apiUrl).hostname).toBe('127.0.0.1');
    const probe = (url: string) => fetch(url, { signal: AbortSignal.timeout(3000) });
    expect((await probe(`${s.webUrl}/api/index`)).status).toBe(200);
    for (const u of s.lanUrls) {
      expect(u).toMatch(new RegExp(`^http://\\d+\\.\\d+\\.\\d+\\.\\d+:${s.webPort}$`));
    }
    // Optional live probe over the first LAN address, when there is one; bounded.
    const first = s.lanUrls[0];
    if (first) {
      const host = new URL(first).hostname;
      const apiPort = new URL(s.apiUrl).port;
      await expect(probe(`http://${host}:${apiPort}/api/index`)).rejects.toThrow();
    }
  } finally {
    await s.stop();
  }
});

it('lanUrls lists non-internal IPv4 addresses of the given interfaces', () => {
  const nic = (address: string, family: 'IPv4' | 'IPv6', internal: boolean) =>
    ({ address, family, internal, netmask: '', mac: '', cidr: null }) as NetworkInterfaceInfo;
  expect(lanUrls(5173, {})).toEqual([]);
  expect(lanUrls(5173, { lo: [nic('127.0.0.1', 'IPv4', true)] })).toEqual([]);
  expect(
    lanUrls(5174, {
      lo: [nic('127.0.0.1', 'IPv4', true), nic('::1', 'IPv6', true)],
      wifi: [nic('fe80::1', 'IPv6', false), nic('192.168.1.20', 'IPv4', false)],
      empty: undefined,
    }),
  ).toEqual(['http://192.168.1.20:5174']);
});

it('lanUrls leaves out link-local and virtual-adapter addresses, but never lists none (decision 43)', () => {
  const v4 = (address: string) =>
    [
      { address, family: 'IPv4', internal: false, netmask: '', mac: '', cidr: null },
    ] as NetworkInterfaceInfo[];
  expect(
    lanUrls(5173, {
      'vEthernet (WSL (Hyper-V firewall))': v4('172.28.32.1'),
      'vEthernet (Default Switch)': v4('172.20.0.1'),
      'VirtualBox Host-Only Network': v4('192.168.56.1'),
      'VMware Network Adapter VMnet8': v4('192.168.80.1'),
      docker0: v4('172.17.0.1'),
      'Ethernet 2': v4('169.254.10.20'),
      'Wi-Fi': v4('192.168.1.20'),
      en0: v4('10.0.0.5'),
    }),
  ).toEqual(['http://192.168.1.20:5173', 'http://10.0.0.5:5173']);
  // Nothing else left: every address is listed rather than none.
  expect(
    lanUrls(5173, {
      'vEthernet (WSL)': v4('172.28.32.1'),
      en5: v4('169.254.3.4'),
    }),
  ).toEqual(['http://172.28.32.1:5173', 'http://169.254.3.4:5173']);
});

it('desktop-edit runs its CLI on every Node 24 (no import.meta.main), by any path to it', async () => {
  const source = readFileSync(join(SCRIPTS, 'desktop-edit.ts'), 'utf8');
  // (Mentioned in its comment only, never tested in code.)
  expect(source).not.toMatch(/[(!&|=]\s*import\.meta\.main/);
  // Started by a relative path from another folder: the CLI still runs and
  // refuses the missing baked-in paths (exit 2), rather than exiting 0 silently.
  const r = await new Promise<{ code: number | null; err: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [join('scripts', 'desktop-edit.ts')], {
      cwd: join(import.meta.dirname, '..'),
      windowsHide: true,
    });
    let err = '';
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, err }));
  });
  expect(r.code, r.err).toBe(2);
  expect(r.err).toMatch(/desktop-edit: missing baked-in paths/);
});

it('review.ts prints the LAN URL and exactly one warning line, and refuses other arguments', async () => {
  const bad = await runReview(['--remote', 'x'], () => true);
  expect(bad.code).toBe(2);
  expect(bad.err).toMatch(/unknown argument --remote x/);

  let root: string | null = null;
  try {
    const ok = await runReview(['--lan'], (out) => /Ctrl\+C to stop/.test(out));
    root = ownedRoot(ok.out);
    expect(ok.ready, `no banner within ${READY_DEADLINE_MS} ms:\n${ok.out}\n${ok.err}`).toBe(true);
    const warnings = ok.out.split(/\r?\n/).filter((l) => l.startsWith('Warning:'));
    expect(warnings).toEqual([
      'Warning: --lan serves invented fixture data, editable, to anyone on this network until you press Ctrl+C.',
    ]);
    expect(ok.out).toMatch(/Web app on this network \(0\.0\.0\.0\):/);
    expect(ok.out).toMatch(/API \(127\.0\.0\.1 only, writes enabled\): http:\/\/127\.0\.0\.1:\d+/);
    expect(ok.out).toMatch(/git -C ".*notes\.git" log --oneline main/);
    expect(root).not.toBeNull();
    // Windows cannot signal another process: kill() is a hard kill, so the root is
    // left behind there (the caveat the banner prints) and removed in finally.
    if (process.platform !== 'win32') {
      expect(ok.code).toBe(0);
      expect(existsSync(root!)).toBe(false);
    }
  } finally {
    if (root !== null)
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  expect(root !== null && existsSync(root)).toBe(false);
});

it('a review.ts run whose readiness never comes is stopped at the deadline and its root removed', async () => {
  // Loopback only (no --lan), and a temp parent this test owns: the child's
  // root is made in it, so removing the parent cleans up even when the child
  // was hard-killed (Windows) before printing its Temp root line.
  const parent = mkdtempSync(join(tmpdir(), 'orp-review-test-'));
  try {
    // Never "ready": a short deadline that starts once start-up is over (the
    // banner's Temp root line), so slow start-up does not count against it.
    const DEADLINE_MS = 2_000;
    let handshake = 0;
    const r = await runReview([], () => false, {
      deadlineMs: DEADLINE_MS,
      after: (out) => {
        const seen = /Temp root: /.test(out);
        if (seen && handshake === 0) handshake = Date.now();
        return seen;
      },
      tmp: parent,
    });
    expect(handshake, `no banner within ${READY_DEADLINE_MS} ms:\n${r.out}\n${r.err}`).not.toBe(0);
    expect(r.ready).toBe(false);
    expect(Date.now() - handshake).toBeLessThan(DEADLINE_MS + KILL_GRACE_MS + 5_000);
    expect(r.out).not.toMatch(/Web app on this network/);
    expect(ownedRoot(r.out, parent), r.out + r.err).not.toBeNull();
  } finally {
    rmSync(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  expect(existsSync(parent)).toBe(false);
});

/** Well under the 60 s test timeout: the child is stopped by then whatever it printed. */
const READY_DEADLINE_MS = 30_000;
/** How long SIGTERM gets before SIGKILL. */
const KILL_GRACE_MS = 5_000;

/**
 * The temp root review.ts printed, only when it is an `orp-remote-*` folder
 * directly inside the OS temp directory (so the test never deletes anything else).
 */
function ownedRoot(out: string, parent = tmpdir()): string | null {
  const printed = /Temp root: +(.+)/.exec(out)?.[1]?.trim();
  if (!printed) return null;
  // The temp directory may be given in a short (8.3) or symlinked form.
  const temps = [parent, realpathSync.native(parent)];
  const owned = temps.includes(dirname(printed)) && basename(printed).startsWith('orp-remote-');
  return owned ? printed : null;
}

/**
 * Runs review.ts with PORT=0 until `ready(stdout)` or {@link READY_DEADLINE_MS},
 * then sends SIGTERM, escalates to SIGKILL after {@link KILL_GRACE_MS}, and
 * resolves only once the child has closed. With `after`, a further
 * `deadlineMs` starts once `after(stdout)` holds (the start-up handshake);
 * with `tmp`, the child's temp directory (TMPDIR, TEMP, TMP) is `tmp`.
 */
function runReview(
  args: string[],
  ready: (out: string) => boolean,
  opts: { deadlineMs?: number; after?: (out: string) => boolean; tmp?: string } = {},
): Promise<{ code: number | null; out: string; err: string; ready: boolean }> {
  const { tmp } = opts;
  const env = { ...process.env, PORT: '0', ...(tmp ? { TMPDIR: tmp, TEMP: tmp, TMP: tmp } : {}) };
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', join(SCRIPTS, 'review.ts'), ...args],
      { cwd: join(import.meta.dirname, '..'), env },
    );
    let out = '';
    let err = '';
    let seen = false;
    let killTimer: NodeJS.Timeout | undefined;
    const stop = () => {
      if (killTimer) return;
      child.kill('SIGTERM');
      killTimer = setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS);
    };
    const deadline = setTimeout(stop, READY_DEADLINE_MS);
    let after: NodeJS.Timeout | undefined;
    child.stdout.on('data', (d: Buffer) => {
      out += d.toString();
      if (opts.after && after === undefined && opts.after(out)) {
        after = setTimeout(stop, opts.deadlineMs ?? READY_DEADLINE_MS);
      }
      if (!seen && ready(out)) {
        seen = true;
        stop();
      }
    });
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    child.on('error', (e) => {
      err += String(e);
      stop();
    });
    child.on('close', (code) => {
      clearTimeout(deadline);
      clearTimeout(after);
      clearTimeout(killTimer);
      resolve({ code, out, err, ready: seen });
    });
  });
}

/**
 * Runs `git desktop-edit <args>` in the Emacs clone the way a person would:
 * the host git with the test's environment plus `extraEnv` (not runGit, which
 * would sanitise exactly what this checks).
 */
function desktopEdit(
  s: FixtureServer,
  args: string[],
  extraEnv: Record<string, string> = {},
): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-C', s.paths.emacsDir, EMACS_ALIAS, ...args], {
      env: { ...process.env, ...extraEnv },
      windowsHide: true,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out, err }));
  });
}

/** A request with the path sent byte for byte (no URL normalisation). */
async function rawRequest(
  base: string,
  method: string,
  path: string,
  headers: Record<string, string>,
  body: string,
): Promise<number> {
  const { request } = await import('node:http');
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const req = request({ host: u.hostname, port: u.port, method, path, headers }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode ?? 0));
    });
    req.on('error', reject);
    req.end(method === 'GET' || method === 'HEAD' ? undefined : body);
  });
}

/**
 * App settings on the server (app-shell "Sidebar title setting"): the sidebar
 * title is kept in a JSON file under DATA_DIR, shared by every device, never in
 * the notes repository. Real git against a local bare remote, as the other API
 * tests; the settings file lives in its own temporary directory.
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WriteAccess } from '../src/config';
import { NotesRepo } from '../src/git/repo';
import { ServedIndex } from '../src/notes';
import { buildApp, refreshIndex } from '../src/server';
import { normalizeSidebarTitle, SettingsStore } from '../src/settings';
import { APP_AUTHOR, BRANCH, makeRemote, type Remote } from './bare-remote';

const WRITES_OFF: WriteAccess = {
  enabled: false,
  reason: 'no deploy key',
  message: 'Writes disabled: no deploy key',
};

let r: Remote;
let dataDir: string;
let apps: FastifyInstance[] = [];

beforeEach(async () => {
  r = await makeRemote();
  dataDir = mkdtempSync(join(tmpdir(), 'orp-settings-'));
});
afterEach(async () => {
  for (const a of apps) await a.close();
  apps = [];
  r.cleanup();
  rmSync(dataDir, { recursive: true, force: true });
});

async function serve(store: SettingsStore, writes: WriteAccess = WRITES_OFF) {
  const repo = new NotesRepo({
    dir: r.appDir,
    remote: r.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    canPush: writes.enabled,
  });
  await repo.ensureClone();
  const index = new ServedIndex();
  await refreshIndex(repo, index).catch(() => undefined);
  const app = buildApp({ repo, index, writes, settings: store });
  apps.push(app);
  return app;
}

const mkdirSyncSafe = (p: string) => mkdirSync(p, { recursive: true });
const file = () => join(dataDir, 'settings.json');
const put = (app: FastifyInstance, payload: unknown) =>
  app.inject({ method: 'PUT', url: '/api/settings', payload: payload as object });

describe('normalizeSidebarTitle', () => {
  it('trims, cuts at 40 whole characters, and maps blank and null to null', () => {
    expect(normalizeSidebarTitle('  Field Notes ')).toBe('Field Notes');
    expect(normalizeSidebarTitle('a'.repeat(41))).toBe('a'.repeat(40));
    expect(normalizeSidebarTitle('😀'.repeat(45))).toBe('😀'.repeat(40));
    // Padding spaces never eat into the 40-character budget.
    expect(normalizeSidebarTitle(`   ${'a'.repeat(45)}`)).toBe('a'.repeat(40));
    expect(normalizeSidebarTitle('')).toBeNull();
    expect(normalizeSidebarTitle(' \t\n')).toBeNull();
    expect(normalizeSidebarTitle(null)).toBeNull();
    expect(normalizeSidebarTitle('<b>x</b>')).toBe('<b>x</b>');
  });
  it('rejects anything but a string or null', () => {
    for (const bad of [undefined, 5, true, {}, ['a']]) {
      expect(() => normalizeSidebarTitle(bad)).toThrow(TypeError);
    }
  });
});

describe('GET and PUT /api/settings', () => {
  it('starts with no title, and keeps a saved one in settings.json under the data dir', async () => {
    const app = await serve(new SettingsStore(file()));
    expect((await app.inject({ url: '/api/settings' })).json()).toEqual({ sidebarTitle: null });
    const res = await put(app, { sidebarTitle: '  Field Notes  ' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ sidebarTitle: 'Field Notes' });
    expect((await app.inject({ url: '/api/settings' })).json()).toEqual({
      sidebarTitle: 'Field Notes',
    });
    expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual({ sidebarTitle: 'Field Notes' });
  });

  it('is shared: a second server process reading the same file serves the same title', async () => {
    const first = await serve(new SettingsStore(file()));
    await put(first, { sidebarTitle: 'Shared' });
    const second = await serve(new SettingsStore(file()));
    expect((await second.inject({ url: '/api/settings' })).json()).toEqual({
      sidebarTitle: 'Shared',
    });
  });

  it('blank, only spaces and null mean the default (null)', async () => {
    const app = await serve(new SettingsStore(file()));
    await put(app, { sidebarTitle: 'Mine' });
    for (const blank of ['', '   ', null]) {
      await put(app, { sidebarTitle: 'Mine' });
      const res = await put(app, { sidebarTitle: blank });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ sidebarTitle: null });
    }
    expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual({ sidebarTitle: null });
  });

  it('cuts an over-long title to 40 characters', async () => {
    const app = await serve(new SettingsStore(file()));
    const res = await put(app, { sidebarTitle: 'x'.repeat(200) });
    expect(res.json()).toEqual({ sidebarTitle: 'x'.repeat(40) });
  });

  it.each([
    ['a number', { sidebarTitle: 5 }],
    ['a boolean', { sidebarTitle: true }],
    ['an object', { sidebarTitle: { a: 1 } }],
    ['an array', { sidebarTitle: ['a'] }],
    ['a missing field', {}],
    ['an unknown field', { sidebarTitle: 'ok', other: 1 }],
    ['an unknown field alone', { other: 'x' }],
    ['a huge string', { sidebarTitle: 'x'.repeat(5000) }],
    ['a bare string', 'Notes'],
    ['an array body', ['a']],
  ])('rejects %s with 400 and changes nothing', async (_name, payload) => {
    const app = await serve(new SettingsStore(file()));
    await put(app, { sidebarTitle: 'Kept' });
    const res = await put(app, payload);
    expect([400, 415]).toContain(res.statusCode);
    expect((await app.inject({ url: '/api/settings' })).json()).toEqual({ sidebarTitle: 'Kept' });
  });

  it('rejects a body that is not JSON (a cross-site form post cannot set it)', async () => {
    const app = await serve(new SettingsStore(file()));
    const res = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'sidebarTitle=Evil',
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
    expect((await app.inject({ url: '/api/settings' })).json()).toEqual({ sidebarTitle: null });
  });

  it('works while writes to the notes repository are disabled, and never touches the notes repo', async () => {
    const app = await serve(new SettingsStore(file()), WRITES_OFF);
    expect((await put(app, { sidebarTitle: 'Read-only ok' })).statusCode).toBe(200);
    const status = execFileSync('git', ['-C', r.appDir, 'status', '--porcelain'], {
      encoding: 'utf8',
    });
    expect(status.trim()).toBe('');
    expect(existsSync(join(r.appDir, 'settings.json'))).toBe(false);
  });
});

describe('the settings file', () => {
  it('is written atomically: no temp file is left behind, and a failed write keeps the old title', async () => {
    const store = new SettingsStore(file());
    await store.update({ sidebarTitle: 'One' });
    expect(readdirSync(dataDir)).toEqual(['settings.json']);
    // The target is a directory: the rename fails, the temp file is removed, memory is unchanged.
    rmSync(file());
    const blocked = new SettingsStore(join(dataDir, 'dir', 'settings.json'));
    writeFileSync(join(dataDir, 'dir'), 'a file where a directory should be');
    await expect(blocked.update({ sidebarTitle: 'Two' })).rejects.toThrow();
    expect(blocked.get()).toEqual({ sidebarTitle: null });
  });

  it('never writes through a symlink planted where a temp file might go', async () => {
    const outside = join(dataDir, 'outside.txt');
    writeFileSync(outside, 'untouched');
    mkdirSyncSafe(join(dataDir, 'data'));
    const target = join(dataDir, 'data', 'settings.json');
    symlinkSync(outside, join(dataDir, 'data', `.settings.${process.pid}.tmp`));
    const store = new SettingsStore(target);
    await store.update({ sidebarTitle: 'Safe' });
    expect(readFileSync(outside, 'utf8')).toBe('untouched');
    expect(JSON.parse(readFileSync(target, 'utf8'))).toEqual({ sidebarTitle: 'Safe' });
  });

  it('reads a missing, malformed or hand-edited file as safe defaults', () => {
    expect(new SettingsStore(file()).get()).toEqual({ sidebarTitle: null });
    writeFileSync(file(), '{not json');
    expect(new SettingsStore(file()).get()).toEqual({ sidebarTitle: null });
    writeFileSync(file(), JSON.stringify({ sidebarTitle: 7 }));
    expect(new SettingsStore(file()).get()).toEqual({ sidebarTitle: null });
    writeFileSync(file(), JSON.stringify({ sidebarTitle: `  ${'y'.repeat(90)}  ` }));
    expect(new SettingsStore(file()).get()).toEqual({ sidebarTitle: 'y'.repeat(40) });
  });

  it('serializes overlapping writes: the last one asked wins', async () => {
    const store = new SettingsStore(file());
    await Promise.all(['A', 'B', 'C'].map((t) => store.update({ sidebarTitle: t })));
    expect(store.get()).toEqual({ sidebarTitle: 'C' });
    expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual({ sidebarTitle: 'C' });
  });
});

/**
 * Batch 13: the BUILT app (dist/) served by `vite preview`, with `/api`
 * proxied through the review proxy to the REAL API (`buildApp`, `NotesRepo`,
 * `ServedIndex`, writes enabled, `ROOT_NOTE_PATH` = the sample root map) over
 * a temporary local bare remote seeded from fixtures/read-view,
 * fixtures/journal-days and fixtures/moc-link/before (deleted on close).
 * Used by the accessibility and smoke tests (`npm run e2e`) and the batch 13
 * screenshots. Build first (`vite build`).
 *
 * It also makes the states some screens need on the temporary remote: a
 * conflict ("Emacs" and this device change one line), and a save the remote
 * refuses (Not synced).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { NotesRepo } from '../../api/src/git/repo.ts';
import { ServedIndex } from '../../api/src/notes.ts';
import { FtsStore } from '../../api/src/search/store.ts';
import { buildApp, refreshIndex } from '../../api/src/server.ts';
import { APP_AUTHOR, BRANCH, makeRemote, type Remote } from '../../api/test/bare-remote.ts';
import { apiProxy } from '../scripts/api-proxy.ts';
import { startControlProxy, type ControlProxy } from './control-proxy.ts';

export const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures');
/** The root note of fixtures/moc-link/before (a constant, as in the review kit). */
const ROOT_NOTE = 'maps/sample_root.org';
/** The note the conflict is made on, and the line both sides change. */
export const CONFLICT_FILE = 'permanent/raised_beds.org';
const CONFLICT_LINE = /^(Three beds, each 1.2 m wide)/mu;
/** The note saved while the remote refuses pushes. */
export const UNPUSHED_FILE = 'permanent/seed_starting.org';

export interface AppHarnessOptions {
  /**
   * Extra fixture directories layered on top of the default seed
   * (read-view, journal-days, moc-link/before), e.g. fixtures/tasks-garden
   * for the Tasks e2e. Non-Tasks specs omit this, so their note/row counts
   * stay as before.
   */
  seeds?: readonly string[];
}

export interface AppHarness {
  /** The app's origin, e.g. http://localhost:4197 (no trailing slash). */
  base: string;
  remote: Remote;
  /** The id of the file note titled `title`. */
  idOf(title: string): string;
  /** The id of the file note at `file`. */
  idOfFile(file: string): string;
  /** A file on the remote's branch, or null. */
  blob(path: string): string | null;
  /** The remote's branch head. */
  head(): string;
  /** "Emacs" and this device change the same line of CONFLICT_FILE; returns the conflict id. */
  makeConflict(): Promise<string>;
  /** Drops the conflict made by makeConflict (Keep Emacs). */
  dropConflict(id: string): Promise<void>;
  /** The remote refuses pushes and one save of UNPUSHED_FILE is kept unpushed. */
  refuseAndSave(): Promise<void>;
  /** The remote accepts pushes again and the waiting save goes. */
  acceptPushes(): Promise<void>;
  /**
   * Per-endpoint hold, delay and fail controls (tasks.md 1.4): below the
   * browser, so they control WebKit and Chromium alike even once the
   * service worker answers fetches itself. Patterns use `*` as a wildcard
   * over the request path, e.g. `/api/notes/*`.
   */
  controls: ControlProxy;
  close(): Promise<void>;
}

/**
 * Deletes the temporary remote. On Windows a git process the API started may
 * still hold a file for a moment after the server closed: try again a few
 * times (cleanup only; no test waits on it).
 */
async function cleanup(remote: Remote): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      remote.cleanup();
      return;
    } catch (err) {
      if (attempt >= 10 || (err as NodeJS.ErrnoException).code !== 'EPERM') throw err;
      await new Promise((resolve) => setTimeout(resolve, 200 * attempt));
    }
  }
}

export async function startAppHarness(opts: AppHarnessOptions = {}): Promise<AppHarness> {
  if (!existsSync(join(WEB_ROOT, 'dist', 'index.html'))) {
    throw new Error('dist/ has no index.html: build the app first (vite build)');
  }
  const remote = await makeRemote([
    join(FIXTURES, 'read-view'),
    join(FIXTURES, 'journal-days'),
    join(FIXTURES, 'moc-link', 'before'),
    ...(opts.seeds ?? []),
  ]);
  let fts: ReturnType<typeof FtsStore.open> | undefined;
  let app: ReturnType<typeof buildApp> | undefined;
  let web: Awaited<ReturnType<typeof preview>> | undefined;
  let controls: ControlProxy | undefined;
  try {
    const repo = new NotesRepo({
      dir: remote.appDir,
      remote: remote.bare,
      branch: BRANCH,
      author: APP_AUTHOR,
      canPush: true,
    });
    fts = FtsStore.open(null);
    const index = new ServedIndex(fts);
    await repo.ensureClone();
    await refreshIndex(repo, index, true);
    const server = buildApp({
      repo,
      index,
      rootNotePath: ROOT_NOTE,
      writes: { enabled: true, keyFile: '(none: local temporary remote)' },
    });
    app = server;
    await server.listen({ host: '127.0.0.1', port: 0 });
    const { port } = server.server.address() as AddressInfo;
    // The control proxy sits between vite preview's /api proxy and the real
    // API, so per-endpoint hold/delay/fail controls (tasks.md 1.4) apply
    // below the browser: they hold for WebKit and Chromium alike even once
    // the app's service worker answers fetches itself.
    controls = await startControlProxy(`http://127.0.0.1:${port}`);
    web = await preview({
      root: WEB_ROOT,
      logLevel: 'warn',
      preview: {
        port: 4197,
        strictPort: false,
        proxy: { '/api': apiProxy(controls.url, { allowSave: true }) },
      },
    });
    const base = web.resolvedUrls?.local[0]?.replace(/\/$/, '');
    if (!base) throw new Error('vite preview did not report a URL');
    const hook = join(remote.bare, 'hooks', 'pre-receive');
    const find = (pick: (n: { level: number; title: string; file: string }) => boolean) =>
      index.snapshot().nodes.find((n) => n.level === 0 && pick(n))?.id;
    const idOf = (title: string) => {
      const id = find((n) => n.title === title);
      if (!id) throw new Error(`fixture note "${title}" not in the index`);
      return id;
    };
    const idOfFile = (file: string) => {
      const id = find((n) => n.file === file);
      if (!id) throw new Error(`fixture file ${file} not in the index`);
      return id;
    };
    const getNote = async (id: string) =>
      (
        await server.inject({ method: 'GET', url: `/api/notes/${encodeURIComponent(id)}` })
      ).json() as { rev: string; text: string };
    const save = (id: string, text: string, baseRev: string) =>
      server.inject({
        method: 'POST',
        url: `/api/notes/${encodeURIComponent(id)}/save`,
        payload: { text, baseRev, device: 'iPhone' },
      });
    const started = { server, fts, web, controls };
    return {
      base,
      remote,
      idOf,
      idOfFile,
      blob: (path) => {
        try {
          return execFileSync('git', ['-C', remote.bare, 'cat-file', 'blob', `${BRANCH}:${path}`], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
          });
        } catch {
          return null;
        }
      },
      head: () =>
        execFileSync('git', ['--git-dir', remote.bare, 'rev-parse', BRANCH], {
          encoding: 'utf8',
        }).trim(),
      makeConflict: async () => {
        const id = idOfFile(CONFLICT_FILE);
        const note = await getNote(id);
        const edit = (suffix: string) =>
          note.text.replace(CONFLICT_LINE, (line) => `${line}${suffix}`);
        const theirs = edit(' (and drain well after rain)');
        if (theirs === note.text) throw new Error(`${CONFLICT_FILE}: the sample line moved`);
        await remote.emacs.commit(CONFLICT_FILE, theirs);
        const res = await save(id, edit(' (and are easier on the back)'), note.rev);
        const body = res.json() as { conflictId?: string };
        if (res.statusCode !== 409 || !body.conflictId) {
          throw new Error(`expected a conflict, got ${res.statusCode}`);
        }
        return body.conflictId;
      },
      dropConflict: async (conflictId) => {
        const url = `/api/conflicts/${encodeURIComponent(conflictId)}`;
        const shown = (await server.inject({ method: 'GET', url })).json() as {
          path: string;
          theirsRev: string;
        };
        const res = await server.inject({
          method: 'POST',
          url: `${url}/discard`,
          payload: { path: shown.path, theirsRev: shown.theirsRev },
        });
        if (res.statusCode !== 200) throw new Error(`discard failed: ${res.statusCode}`);
      },
      refuseAndSave: async () => {
        writeFileSync(hook, '#!/bin/sh\necho "pushes are closed" >&2\nexit 1\n', { mode: 0o755 });
        const id = idOfFile(UNPUSHED_FILE);
        const note = await getNote(id);
        const res = await save(id, `${note.text}Sowed a second tray of sample seeds.\n`, note.rev);
        if (res.statusCode !== 202) throw new Error(`expected 202, got ${res.statusCode}`);
      },
      acceptPushes: async () => {
        rmSync(hook, { force: true });
        const res = await server.inject({
          method: 'POST',
          url: '/api/sync',
          payload: { push: true },
        });
        if (res.statusCode !== 200) throw new Error(`sync failed: ${res.statusCode}`);
      },
      controls,
      close: async () => {
        const http = started.web.httpServer;
        await new Promise<void>((resolve) => http.close(() => resolve()));
        await started.server.close();
        started.fts.close();
        await started.controls.close();
        await cleanup(remote);
      },
    };
  } catch (err) {
    const http = web?.httpServer;
    if (http) await new Promise<void>((resolve) => http.close(() => resolve()));
    await app?.close().catch(() => undefined);
    fts?.close();
    await controls?.close();
    await cleanup(remote);
    throw err;
  }
}

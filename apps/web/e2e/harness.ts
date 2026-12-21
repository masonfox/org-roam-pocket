/**
 * Batch 11: the BUILT app (dist/, with its service worker) served by `vite
 * preview`, with `/api` proxied through the review proxy to the REAL API
 * (`buildApp`, `NotesRepo`, `ServedIndex`, writes enabled) over a temporary
 * local bare remote seeded from fixtures/read-view and fixtures/journal-days
 * (deleted on close). Used by the offline Playwright tests (`npm run e2e`)
 * and the batch 11 screenshots. Build first (`vite build`).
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

export const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures');

export interface Harness {
  /** The app's origin, e.g. http://localhost:4196 (no trailing slash). */
  base: string;
  remote: Remote;
  idOf(title: string): string;
  /** A file on the remote's branch, or null. */
  blob(path: string): string | null;
  /** The remote refuses (true) or accepts (false) pushes (a pre-receive hook). */
  refusePushes(on: boolean): void;
  close(): Promise<void>;
}

export interface HarnessOptions {
  /**
   * Extra fixture directories layered on top of the default seed
   * (read-view, journal-days), e.g. fixtures/tasks-garden for the Tasks
   * e2e. Non-Tasks specs omit this, so their note/row counts stay as before.
   */
  seeds?: readonly string[];
}

export async function startHarness(opts: HarnessOptions = {}): Promise<Harness> {
  if (!existsSync(join(WEB_ROOT, 'dist', 'sw.js'))) {
    throw new Error('dist/ has no sw.js: build the app first (vite build)');
  }
  const remote = await makeRemote([
    join(FIXTURES, 'read-view'),
    join(FIXTURES, 'journal-days'),
    ...(opts.seeds ?? []),
  ]);
  let fts: ReturnType<typeof FtsStore.open> | undefined;
  let app: ReturnType<typeof buildApp> | undefined;
  let web: Awaited<ReturnType<typeof preview>> | undefined;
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
    app = buildApp({
      repo,
      index,
      writes: { enabled: true, keyFile: '(none: local temporary remote)' },
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = app.server.address() as AddressInfo;
    web = await preview({
      root: WEB_ROOT,
      logLevel: 'warn',
      preview: {
        port: 4196,
        strictPort: false,
        proxy: { '/api': apiProxy(`http://127.0.0.1:${port}`, { allowSave: true }) },
      },
    });
    const base = web.resolvedUrls?.local[0]?.replace(/\/$/, '');
    if (!base) throw new Error('vite preview did not report a URL');
    const hook = join(remote.bare, 'hooks', 'pre-receive');
    const started = { app, fts, web };
    return {
      base,
      remote,
      idOf: (title) => {
        const id = index.snapshot().nodes.find((n) => n.level === 0 && n.title === title)?.id;
        if (!id) throw new Error(`fixture note "${title}" not in the index`);
        return id;
      },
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
      refusePushes: (on) => {
        if (on)
          writeFileSync(hook, '#!/bin/sh\necho "pushes are closed" >&2\nexit 1\n', { mode: 0o755 });
        else rmSync(hook, { force: true });
      },
      close: async () => {
        const http = started.web.httpServer;
        await new Promise<void>((resolve) => http.close(() => resolve()));
        await started.app.close();
        started.fts.close();
        remote.cleanup();
      },
    };
  } catch (err) {
    const http = web?.httpServer;
    if (http) await new Promise<void>((resolve) => http.close(() => resolve()));
    await app?.close().catch(() => undefined);
    fts?.close();
    remote.cleanup();
    throw err;
  }
}

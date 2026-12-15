/**
 * Test helper: the REAL API (apps/api buildApp, NotesRepo and ServedIndex)
 * over a local bare remote seeded from a fixtures directory. The web client's
 * fetch is routed to Fastify's `inject`, so requests go through the real
 * routes and handlers without a socket. Every request is recorded, so tests
 * can assert the read view only ever reads.
 */
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { WriteAccess } from '../../api/src/config';
import { NotesRepo } from '../../api/src/git/repo';
import { ServedIndex } from '../../api/src/notes';
import { FtsStore } from '../../api/src/search/store';
import { buildApp, refreshIndex } from '../../api/src/server';
import {
  APP_AUTHOR,
  BRANCH,
  makeRemote,
  remoteHead,
  type Remote,
} from '../../api/test/bare-remote';
import { httpApi, type NotesApi } from '../src/api/client';

// Path joins, not `new URL()`: under jsdom URL resolves against http://localhost.
const FIXTURES = join(import.meta.dirname, '..', '..', '..', 'fixtures');
export const EDGE_NOTES = join(FIXTURES, 'edge-notes');
export const READ_VIEW = join(FIXTURES, 'read-view');

export interface RecordedRequest {
  method: string;
  url: string;
  body: unknown;
  /** Request headers as sent (lower-case names). */
  headers: Record<string, string>;
  /** `keepalive` as requested. */
  keepalive: boolean;
}

export interface FixtureApi {
  api: NotesApi;
  calls: RecordedRequest[];
  remote: Remote;
  repo: NotesRepo;
  app: FastifyInstance;
  /** The id of the file node with this title. */
  idOf(title: string): string;
  remoteHead(): Promise<string>;
  /** While true, every request fails like a dropped connection (fetch rejects). */
  setOffline(offline: boolean): void;
  close(): Promise<void>;
}

export interface FixtureApiOptions {
  /** Write access the API is built with (default: enabled). */
  writes?: WriteAccess;
}

export async function startFixtureApi(
  fixtures: string,
  opts: FixtureApiOptions = {},
): Promise<FixtureApi> {
  const remote = await makeRemote(fixtures);
  const repo = new NotesRepo({
    dir: remote.appDir,
    remote: remote.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    canPush: true,
  });
  // Full-text search in memory, so Find tests use the real /api/search.
  const fts = FtsStore.open(null);
  const index = new ServedIndex(repo.dir, fts);
  await repo.ensureClone();
  await refreshIndex(repo, index, true);
  const app = buildApp({
    repo,
    index,
    writes: opts.writes ?? { enabled: true, keyFile: '/run/secrets/notes_deploy_key' },
  });
  await app.ready();
  const calls: RecordedRequest[] = [];
  let offline = false;
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = Object.fromEntries(
      [...new Headers(init?.headers).entries()].map(([k, v]) => [k.toLowerCase(), v]),
    );
    calls.push({ method, url, body: init?.body ?? null, headers, keepalive: !!init?.keepalive });
    if (offline) throw new TypeError('Failed to fetch');
    const res = await app.inject({
      method: method as 'GET',
      url,
      headers,
      ...(init?.body ? { payload: init.body as string } : {}),
    });
    return new Response(res.statusCode === 204 ? null : res.body, {
      status: res.statusCode,
      headers: { 'content-type': String(res.headers['content-type'] ?? 'application/json') },
    });
  };
  return {
    api: httpApi('', fetchImpl),
    calls,
    remote,
    repo,
    app,
    idOf(title) {
      const node = index.snapshot().nodes.find((n) => n.level === 0 && n.title === title);
      if (!node) throw new Error(`no file node titled ${title}`);
      return node.id;
    },
    remoteHead: () => remoteHead(remote),
    setOffline(next) {
      offline = next;
    },
    async close() {
      await app.close();
      fts.close();
      remote.cleanup();
    },
  };
}

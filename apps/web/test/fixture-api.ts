/**
 * Test helper: the REAL API (apps/api buildApp, NotesRepo and ServedIndex)
 * over a local bare remote seeded from a fixtures directory. The web client's
 * fetch is routed to Fastify's `inject`, so requests go through the real
 * routes and handlers without a socket. Every request is recorded, so tests
 * can assert the read view only ever reads.
 */
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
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
  close(): Promise<void>;
}

export async function startFixtureApi(fixtures: string): Promise<FixtureApi> {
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
    writes: { enabled: true, keyFile: '/run/secrets/notes_deploy_key' },
  });
  await app.ready();
  const calls: RecordedRequest[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ method, url, body: init?.body ?? null });
    const res = await app.inject({
      method: method as 'GET',
      url,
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
    async close() {
      await app.close();
      fts.close();
      remote.cleanup();
    },
  };
}

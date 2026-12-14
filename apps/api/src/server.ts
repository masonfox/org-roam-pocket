/**
 * HTTP API (task 2.5).
 *
 *   GET  /healthz              200 when the clone is readable and indexed (last pull, unpushed count), else 503
 *   GET  /api/index            index snapshot (nodes with type, links) and the commit it was built from
 *   GET  /api/notes/:id        the note's file text at that commit, plus its backlinks
 *   POST /api/notes/:id/save   { text, baseRev, device?, queueId? } -> commit and fast-forward push
 *   POST /api/sync             pull (and push anything unpushed), then rebuild the index
 *
 * The index is rebuilt after every pull and every write. Responses never carry
 * raw git output, the remote URL or anything about the deploy key.
 */
import { readdirSync } from 'node:fs';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { WriteAccess } from './config';
import { GitError, NotesRepo, PathError, SaveError } from './git/repo';
import { ServedIndex } from './notes';

export interface AppDeps {
  repo: NotesRepo;
  index: ServedIndex;
  writes: WriteAccess;
  logger?: FastifyServerOptions['logger'];
}

const ID_PARAM = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', minLength: 1, maxLength: 200 } },
} as const;

const SAVE_BODY = {
  type: 'object',
  required: ['text', 'baseRev'],
  additionalProperties: false,
  properties: {
    text: { type: 'string', maxLength: 2_000_000 },
    baseRev: { type: 'string', pattern: '^[0-9a-f]{40}([0-9a-f]{24})?$' },
    device: { type: 'string', maxLength: 64 },
    queueId: { type: 'string', maxLength: 128 },
  },
} as const;

interface SaveBody {
  text: string;
  baseRev: string;
  device?: string;
  queueId?: string;
}

async function cloneReadable(repo: NotesRepo): Promise<boolean> {
  if (!repo.cloned) return false;
  try {
    readdirSync(repo.dir);
    await repo.head();
    return true;
  } catch {
    return false;
  }
}

/**
 * Rebuilds the index from the clone's current commit, only when HEAD moved
 * since the last build (or always with `force`, as at startup). Runs on the
 * repo's git queue, so the work tree read matches the commit it is labeled with.
 */
export function refreshIndex(repo: NotesRepo, index: ServedIndex, force = false): Promise<void> {
  return repo.exclusive(async () => {
    const head = await repo.head(); // unqueued read: we already hold the queue
    if (force || head !== index.rev) index.rebuild(head);
  });
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const { repo, index, writes } = deps;
  const app = Fastify({
    logger: deps.logger ?? false,
    bodyLimit: 4 * 1024 * 1024,
    // Request ids and URLs only: bodies (note text) are never logged.
    disableRequestLogging: false,
  });

  app.get('/healthz', async (_req, reply) => {
    const writesInfo = writes.enabled
      ? { enabled: true }
      : { enabled: false, reason: writes.reason, message: writes.message };
    if (!(await cloneReadable(repo))) {
      return reply
        .code(503)
        .send({ ok: false, error: 'notes clone not readable', writes: writesInfo });
    }
    if (index.rev === null) {
      // The startup index build failed: the app would serve an empty index.
      return reply.code(503).send({ ok: false, error: 'index not built', writes: writesInfo });
    }
    return {
      ok: true,
      lastPullAt: repo.lastPullAt?.toISOString() ?? null,
      lastPushAt: repo.lastPushAt?.toISOString() ?? null,
      unpushed: await repo.unpushedCount(),
      rev: index.rev,
      error: repo.lastError
        ? { cause: repo.lastError.cause, message: repo.lastError.message }
        : null,
      writes: writesInfo,
    };
  });

  app.get('/api/index', async () => index.snapshot());

  app.get<{ Params: { id: string } }>(
    '/api/notes/:id',
    { schema: { params: ID_PARAM } },
    async (req, reply) => {
      // Take rev and backlinks before awaiting, so a concurrent rebuild cannot mix commits.
      const rev = index.rev;
      const node = index.node(req.params.id);
      if (!node || rev === null) return reply.code(404).send({ error: 'not found' });
      const backlinks = index.backlinksOf(node.id);
      const text = await repo.readAt(rev, node.file);
      if (text === null) return reply.code(404).send({ error: 'not found' });
      return { ...node, rev, text, backlinks };
    },
  );

  app.post<{ Params: { id: string }; Body: SaveBody }>(
    '/api/notes/:id/save',
    { schema: { params: ID_PARAM, body: SAVE_BODY } },
    async (req, reply) => {
      if (!writes.enabled) {
        return reply.code(403).send({ error: 'writes disabled', message: writes.message });
      }
      const node = index.node(req.params.id);
      if (!node) return reply.code(404).send({ error: 'not found' });
      const { text, baseRev, device, queueId } = req.body;
      try {
        const res = await repo
          .save(node.file, text, { baseRev, device, queueId })
          .finally(() => refreshIndex(repo, index));
        if (res.status === 'conflict') return reply.code(409).send(res);
        if (res.status === 'not-synced') return reply.code(202).send(res);
        return res;
      } catch (err) {
        if (err instanceof SaveError || err instanceof PathError) {
          return reply.code(400).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.post('/api/sync', async (_req, reply) => {
    if (!repo.cloned) {
      // Retry a first clone that failed at startup.
      try {
        await repo.ensureClone();
      } catch (err) {
        if (err instanceof GitError) {
          return reply.code(502).send({ error: 'could not clone the notes repository' });
        }
        throw err;
      }
    }
    const res = await repo.sync();
    await refreshIndex(repo, index);
    if (res.status === 'conflict') return reply.code(409).send(res);
    if (res.status === 'not-synced') return reply.code(502).send(res);
    return res;
  });

  // Fixed text for unexpected errors: git or fs messages can carry paths.
  app.setErrorHandler((err: { statusCode?: number; validation?: unknown }, req, reply) => {
    if (err.validation) return reply.code(400).send({ error: 'invalid request' });
    req.log.error({ err: { name: (err as Error).name } }, 'request failed');
    return reply.code(err.statusCode && err.statusCode < 500 ? err.statusCode : 500).send({
      error: 'internal error',
    });
  });

  return app;
}

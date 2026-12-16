/**
 * HTTP API (task 2.5).
 *
 *   GET  /healthz              200 when the clone is readable and indexed (last pull, unpushed count), else 503
 *   GET  /api/index            index snapshot (nodes with type, links) and the commit it was built from
 *   GET  /api/notes/:id        the note's file text at that commit, plus its backlinks; 503
 *                              { error: 'catching-up' } while the server cannot serve it from a
 *                              HEAD that has every confirmed create (review round 6, see below)
 *   POST /api/notes/:id/save   { text, baseRev, device?, queueId? } -> commit and fast-forward push
 *   POST /api/notes            { kind, title, now, device?, roam? } -> create a note (task 8.3), see below
 *   POST /api/sync             pull (and push anything unpushed), then rebuild the index
 *   GET  /api/search?q=&offset=&limit=   full-text search (task 5.2), see below
 *
 * The index is rebuilt after every pull and every write. Responses never carry
 * raw git output, the remote URL or anything about the deploy key.
 *
 * GET /api/search (task 5.2) searches note text with SQLite FTS5 (search/store.ts),
 * rebuilt with the index from the same file texts, so its `rev` equals `/api/index` rev.
 *   q       the user's text, at most 1,000 characters (400 beyond). Searched as plain
 *           words (search/query.ts): never FTS5 syntax; the last word also matches as a prefix.
 *   offset  notes to skip (default 0); limit: notes per page, 1 to 50 (default 50).
 *   200 { rev, query, total, offset, groups: [{ id, title, type, file,
 *           hits: [{ nodeId, heading, headingIx, snippet: [{ text, mark }] }] }], tooShort? }
 *       One group per note (file node), best first; `total` counts matching notes. Up to
 *       three hits per note, best first: `heading` is the heading text (null for the
 *       preamble before the first heading), `headingIx` the 0-based ordinal of that heading
 *       among all headings of the file (-1 for the preamble), `nodeId` the nearest node
 *       with an ID. A client opens `#/note/<id>?h=<headingIx>`. Snippets are plain text
 *       segments; `mark: true` segments are the matched words (no HTML anywhere).
 *       `query` is the searched words joined by spaces. A query with fewer than two
 *       letters or digits searches nothing: `total: 0, groups: [], tooShort: true`.
 *   503 when FTS5 is unavailable (`/healthz` is unaffected: reading still works).
 * Property drawers, `#+keyword` lines, planning lines and comments are not searchable.
 *
 * POST /api/notes (task 8.3) creates a note from a template (packages/org renderTemplate):
 *   kind    note | literature | moc | person; title: as typed (trimmed; MOC suffix added).
 *   now     the device's local wall clock at Create, `YYYY-MM-DDTHH:MM` (for `#+created`):
 *           the server's clock and zone are not the user's.
 *   roam    { sourceId, baseRev, ordinal, raw } (task 8.4): also rewrite the tapped `roam:`
 *           link (site `ordinal` in render order, written `raw`, in the source note's
 *           text at `baseRev`) as an id link to the new note, in the same commit.
 *   The server generates the ID (UUID v4). One commit `#pocket: UPDATE <file>[, <source>]`,
 *   pushed fast-forward only, under the same git queue as saves.
 *   201 { status: 'created', id, title, path, rev }: written and pushed. A create is
 *       never left unpushed: every 4xx, 502, 503 and the 500 `not-created` wrote nothing.
 *       The clone is brought to `rev` before the answer (a local fast-forward). When it
 *       cannot be, the repo is marked catching up: saves, creates and syncs answer busy /
 *       not-synced, and reads of the new note or the rewritten source answer 503
 *       catching-up, each retrying the catch-up first, until the clone has it. The index
 *       is only ever built from the clone's HEAD.
 *   409 { error: 'exists', path, existing: { id, title, path } | null }: nothing written
 *       (checked after pulling the latest remote, file names compared ignoring case).
 *   409 { error: 'ignored', path, message }: the repository's ignore rules exclude the file name;
 *       nothing written (an error checking them answers 500 not-created).
 *   409 { error: 'source-changed' }: the roam link could not be rewritten in the latest
 *       source text (moved, or overlapping changes): nothing written.
 *   502 { error: 'unreachable', cause, message }: nothing written: the first fetch failed, or git
 *       reported the branch refused for the push (porcelain `!`, not a non-fast-forward).
 *   500 { error: 'not-created', message }: an error before the push was sent; nothing written.
 *   504 { error: 'uncertain', cause, message }: any other push failure (a time limit, a lost
 *       connection, an unexpected exit, a thrown subprocess) and the remote was not shown to
 *       have the create: it may be there, and the next sync brings it if so. Never on the local
 *       branch before then. Any other 5xx (an unexpected error) is just as unsure to the client.
 *   503 { error: 'busy', message }: every push was rejected (the remote kept changing), or the
 *       clone is still catching up with an earlier create; nothing written.
 *   400 invalid kind, title (message says why) or time; 403 writes disabled; 404 unknown source.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import {
  isTemplateKind,
  parseWallClock,
  renderTemplate,
  rewriteRoamLink,
  titleProblem,
  TITLE_PROBLEMS,
} from '@org-roam-pocket/org';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { WriteAccess } from './config';
import {
  CatchingUpError,
  CreateNotSentError,
  GitError,
  NotesRepo,
  PathError,
  SaveError,
  type CreateAlso,
  type CreateResult,
} from './git/repo';
import { ServedIndex } from './notes';
import { registerSearch } from './search/route';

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

const CREATE_BODY = {
  type: 'object',
  required: ['kind', 'title', 'now'],
  additionalProperties: false,
  properties: {
    kind: { type: 'string', maxLength: 32 },
    title: { type: 'string', maxLength: 1000 },
    now: { type: 'string', maxLength: 32 },
    device: { type: 'string', maxLength: 64 },
    roam: {
      type: 'object',
      required: ['sourceId', 'baseRev', 'ordinal', 'raw'],
      additionalProperties: false,
      properties: {
        sourceId: { type: 'string', minLength: 1, maxLength: 200 },
        baseRev: { type: 'string', pattern: '^[0-9a-f]{40}([0-9a-f]{24})?$' },
        ordinal: { type: 'integer', minimum: 0, maximum: 100000 },
        raw: { type: 'string', minLength: 1, maxLength: 4000 },
      },
    },
  },
} as const;

interface CreateBody {
  kind: string;
  title: string;
  now: string;
  device?: string;
  roam?: { sourceId: string; baseRev: string; ordinal: number; raw: string };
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
 * since the last build, the last one failed, or with `force` (as at
 * startup). Runs on the repo's git queue, so the work tree read matches the
 * commit it is labeled with. A confirmed create the clone lacks is caught up
 * first; the index is only ever built from the real HEAD (review round 6).
 */
export function refreshIndex(repo: NotesRepo, index: ServedIndex, force = false): Promise<void> {
  return repo.exclusive(async () => {
    try {
      await repo.catchUpHeld();
      const head = await repo.head(); // unqueued read: we already hold the queue
      if (force || index.stale || head !== index.rev) index.rebuild(head);
    } catch (err) {
      index.stale = true;
      throw err;
    }
  });
}

/**
 * True when note `id` cannot be served as it is in the clone's HEAD with
 * every confirmed create: the clone is catching up and the note is missing
 * or one the create wrote, or the last refresh failed and the note is
 * missing or changed since the index's commit.
 */
async function notServable(repo: NotesRepo, index: ServedIndex, id: string): Promise<boolean> {
  const node = index.node(id);
  const lag = repo.catchingUp;
  if (lag && (!node || lag.paths.includes(node.file))) return true;
  if (!index.stale) return false;
  const rev = index.rev;
  if (!node || rev === null) return true;
  try {
    const head = await repo.head();
    return (
      head !== rev && (await repo.readAt(head, node.file)) !== (await repo.readAt(rev, node.file))
    );
  } catch {
    return true;
  }
}

/**
 * What may be logged about an error (review X): its name and, for git, the
 * operation and exit code. Never a message, stderr or path: those carry note
 * titles and file names.
 */
export function logSafe(err: unknown): { name: string; op?: string; code?: number } {
  const name = err instanceof Error ? err.name : typeof err;
  if (err instanceof GitError) return { name, op: err.command, code: err.result.code };
  return { name };
}

/** Refreshes the index without ever failing the request it runs for (logged by name). */
async function refreshQuietly(
  repo: NotesRepo,
  index: ServedIndex,
  log: { error: (obj: object, msg: string) => void },
): Promise<void> {
  try {
    await refreshIndex(repo, index);
  } catch (err) {
    log.error({ err: logSafe(err) }, 'index refresh failed');
  }
}

/** Every push of a create was rejected (the remote kept changing). */
export const CREATE_BUSY =
  'The notes repository kept changing while creating. Nothing was created. Try again.';

/** The push failed without a refusal git reported, and the remote was not shown to have it (open item 25). */
export const CREATE_UNCERTAIN =
  'Could not confirm whether the note was created. If it was, it appears after the next sync.';

/** A read while the server catches up with a confirmed create, or after a failed refresh. */
export const NOTE_CATCHING_UP =
  'The server is still catching up with a recent change. Try again in a moment.';

/** A save or create refused while the clone lacks a confirmed create: nothing written. */
export const WRITE_CATCHING_UP =
  'The server is still catching up with a note just created. Nothing was saved or created. Try again.';

/** The create failed before anything was sent (open item 25). */
export const CREATE_NOT_SENT = 'Could not create the note. Nothing was created.';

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

  app.get('/api/index', async (req) => {
    // A confirmed create the clone lacks, or a failed refresh: retried first.
    if (index.stale || repo.catchingUp) await refreshQuietly(repo, index, req.log);
    return index.snapshot();
  });

  registerSearch(app, index);

  app.get<{ Params: { id: string } }>(
    '/api/notes/:id',
    { schema: { params: ID_PARAM } },
    async (req, reply) => {
      // Never stale text or a 404 for a confirmed create: retry the catch-up
      // and the refresh, else a temporary error (review round 6).
      if (await notServable(repo, index, req.params.id)) {
        await refreshQuietly(repo, index, req.log);
        if (await notServable(repo, index, req.params.id)) {
          return reply.code(503).send({ error: 'catching-up', message: NOTE_CATCHING_UP });
        }
      }
      // Take rev and backlinks before awaiting, so a concurrent rebuild cannot mix commits.
      const node = index.node(req.params.id);
      const rev = index.rev;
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
        if (err instanceof CatchingUpError) {
          return reply.code(503).send({ error: 'busy', message: WRITE_CATCHING_UP });
        }
        throw err;
      }
    },
  );

  app.post<{ Body: CreateBody }>(
    '/api/notes',
    { schema: { body: CREATE_BODY } },
    async (req, reply) => {
      if (!writes.enabled) {
        return reply.code(403).send({ error: 'writes disabled', message: writes.message });
      }
      const { kind, title: typed, now: nowText, device, roam } = req.body;
      if (!isTemplateKind(kind)) return reply.code(400).send({ error: 'unknown template' });
      const problem = titleProblem(kind, typed);
      if (problem) {
        return reply.code(400).send({ error: 'invalid title', message: TITLE_PROBLEMS[problem] });
      }
      const now = parseWallClock(nowText);
      if (!now) return reply.code(400).send({ error: 'invalid time' });
      // The server picks the ID: a fresh UUID v4, never one the index already has.
      let id = randomUUID();
      while (index.node(id)) id = randomUUID();
      const note = renderTemplate(kind, { title: typed, now, id });
      let also: CreateAlso | undefined;
      if (roam) {
        const source = index.node(roam.sourceId);
        if (!source) return reply.code(404).send({ error: 'not found' });
        also = {
          path: source.file,
          baseRev: roam.baseRev,
          edit: (base) => rewriteRoamLink(base, roam.ordinal, roam.raw, id),
        };
      }
      try {
        let res: CreateResult | null = null;
        try {
          res = await repo.create(note.path, note.text, { device, ...(also ? { also } : {}) });
        } finally {
          await refreshQuietly(repo, index, req.log);
        }
        const created = { id, title: note.title, path: note.path };
        // Conflicts the create's pulls recorded for earlier saves, on every answer.
        const others = res.otherConflictIds ? { otherConflictIds: res.otherConflictIds } : {};
        switch (res.status) {
          case 'created':
            return reply.code(201).send({
              status: 'created',
              rev: res.rev,
              ...created,
              ...others,
            });
          case 'busy':
            return reply.code(503).send({ error: 'busy', message: CREATE_BUSY, ...others });
          case 'exists': {
            const lower = res.path.toLowerCase();
            const hit = index
              .snapshot()
              .nodes.find((n) => n.level === 0 && n.file.toLowerCase() === lower);
            return reply.code(409).send({
              error: 'exists',
              path: res.path,
              existing: hit ? { id: hit.id, title: hit.title, path: hit.file } : null,
              ...others,
            });
          }
          case 'ignored':
            return reply.code(409).send({
              error: 'ignored',
              path: res.path,
              message: `The notes repository ignores this file name (${res.path}). Nothing was created.`,
              ...others,
            });
          case 'source-changed':
            return reply.code(409).send({ error: 'source-changed', ...others });
          case 'unreachable':
            return reply
              .code(502)
              .send({ error: 'unreachable', cause: res.cause, message: res.message, ...others });
          case 'uncertain':
            return reply
              .code(504)
              .send({ error: 'uncertain', cause: res.cause, message: CREATE_UNCERTAIN, ...others });
        }
      } catch (err) {
        if (err instanceof SaveError || err instanceof PathError) {
          return reply.code(400).send({ error: err.message });
        }
        if (err instanceof CatchingUpError) {
          return reply.code(503).send({ error: 'busy', message: WRITE_CATCHING_UP });
        }
        if (err instanceof CreateNotSentError) {
          req.log.error({ err: logSafe(err.cause) }, 'create failed before sending');
          return reply.code(500).send({ error: 'not-created', message: CREATE_NOT_SENT });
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

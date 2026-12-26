/**
 * HTTP API (task 2.5).
 *
 *   GET  /healthz              200 when the clone is readable, pulled since the server started,
 *                              settled, and a refresh after that pull indexed the current HEAD
 *                              (last pull, unpushed count), else 503
 *   GET  /api/index            index snapshot (nodes with type, links) and the commit it was built from
 *   GET  /api/tasks            { rev, builtAt, tasks } the tasks of the indexed notes, from the same commit
 *   GET  /api/notes/:id        the note's file text at that commit, plus its backlinks; 503
 *                              { error: 'stale' } when the last index refresh failed and the
 *                              note is missing or changed since the index's commit
 *   POST /api/notes/:id/save   { text, baseRev, device?, queueId? } -> commit and fast-forward push;
 *                              409 { error: 'not-utf8', path, message } when the note's file at
 *                              HEAD or at baseRev is not UTF-8 text: never rewritten
 *   POST /api/notes            { kind, title, now, device?, roam? } -> create a note (task 8.3), see below
 *   POST /api/journal          { date, topic | under, device?, queueId? } -> add to a journal day
 *                              (task 9.1), see below
 *   POST /api/link             { noteId, mocId, baseRev, device? } -> link a note to a MOC
 *                              (task 12.2), see below
 *   POST /api/link/undo        { rev, device? } -> undo that link (a new commit), see below
 *   POST /api/sync             pull (and push anything unpushed), then rebuild the index; the
 *                              only way to retry recovery of a blocked checkout without a restart
 *   GET  /api/search?q=&offset=&limit=   full-text search (task 5.2), see below
 *
 * The index is rebuilt after every pull and every write from the files
 * committed in HEAD (readNotesAt), never from the work tree: untracked,
 * ignored and uncommitted files are never served (review round 8). Responses
 * never carry raw git output, the remote URL or anything about the deploy key.
 *
 * Restart (review round 7): when a confirmed create cannot be fast-forwarded
 * into the clone, the repo stops. From then on every request but that
 * create's answer (201, the remote has it) gets 503 { error: 'restarting',
 * message }, no git or index work starts, and `onFatal` runs once the 201 is
 * flushed: the container exits non-zero and its restart policy starts it
 * again, whose startup pull (startup()) takes the create.
 *
 * A checkout with changes no commit has, or with a git operation in progress
 * (a rebase, merge, cherry-pick or revert, or unmerged entries: never
 * aborted by the server, review round 9), is kept byte for byte and never
 * indexed: /healthz 503, saves, creates and syncs refused (503 { error:
 * 'blocked', message }; a sync 502 not-synced) until a person fixes it. The
 * message says which of the two it is (blockedMessage).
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
 *   The server generates the ID (UUID v4). One commit `#pocket: CREATE <file>[, <source>]` (Q113),
 *   pushed fast-forward only, under the same git queue as saves.
 *   201 { status: 'created', id, title, path, rev }: written and pushed. A create is
 *       never left unpushed: every 4xx, 502, 503 and the 500 `not-created` wrote nothing.
 *       The clone is brought to `rev` before the answer (a local fast-forward). When it
 *       cannot be, the server answers 201 and restarts (see Restart above).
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
 *   503 { error: 'busy', message }: every push was rejected (the remote kept changing); nothing
 *       written.
 *   400 invalid kind, title (message says why) or time; 403 writes disabled; 404 unknown source.
 *
 * POST /api/journal (task 9.1) adds to the day `date` (the device's local date when the user
 * acted, design D12: the server never decides the day) through the create path's machinery
 * (NotesRepo.journal): pull first, one `#pocket: UPDATE <date>.org` commit (`CREATE` for a new day, Q113) touching only the
 * day's file, built beside the branch and moved forward only on a confirmed push.
 *   date    YYYY-MM-DD. The file is `journal/<date>.org`, else a file the index has with the
 *           date as ID; when there is none, a topic creates `journal/<date>.org`.
 *   topic   { heading, body? }: a new `* heading` at the end of the day.
 *   under   { ordinal, line, baseRev, text }: text under the heading number `ordinal` (0-based,
 *           among all headings) whose line is exactly `line` in the day's text at `baseRev`.
 *   queueId an offline-queue entry id (batch 11), written as `Pocket-Queue-Id` (design D5):
 *           letters, digits and hyphens. Before writing, the pulled history is searched for it.
 *   under.fallback  a queued subtopic's topic name (batch 11): when the topic cannot take the
 *           text (gone, renamed, or its last lines changed elsewhere), a new topic `* fallback`
 *           with the text as its subtopic goes at the end of the day instead of a 409.
 *   200 { status: 'already-applied', rev }: the history has queueId already; nothing appended.
 *   201 { status: 'written', created: true, id, path, rev }: the day was created.
 *   200 { status: 'written', created: false, id, path, rev }: appended. Both pushed.
 *   409 { error: 'topic-changed', message }: the topic is not as the client saw it, or the
 *       remote changed the lines around the insertion; nothing written (never joined).
 *   409 { error: 'not-utf8', path, message }: the day's file is not UTF-8 text; never rewritten.
 *   409 exists (a case variant of the path) and ignored, 400 invalid (message says why),
 *   403, 502 unreachable, 503 busy, blocked or restarting, 500 not-created, 504 uncertain:
 *   as for a create.
 *
 * POST /api/link (task 12.2) links the note `noteId` to its parent `mocId` (a note tagged
 * `moc`, or the root note at ROOT_NOTE_PATH), spec `moc-linking`: the note's `#+parent`
 * line (and `top`/`nest` for a MOC) and the MOC's entry, in one commit through the create
 * path's machinery (NotesRepo.link). Either both files change or neither does.
 *   baseRev the commit the client read the note at; an overlapping edit since is refused.
 *   200 { status: 'linked', rev, paths }: written and pushed (`paths`: the files changed; the
 *       MOC is left out when it already lists the note; the note is left out when its parent
 *       is already that MOC and only the MOC's entry was missing, Q155). Its commit carries
 *       `Pocket-Action: link`, so it can be undone.
 *   409 { error: 'self', message }: the note and the MOC are one note; nothing written.
 *   409 { error: 'already-linked', message }: the note's parent is already that MOC and the
 *       MOC already lists the note.
 *   409 { error: 'changed', message }: a file is gone or changed where the link writes.
 *   400 not a MOC or not a file-level note; 404 unknown note or MOC; 409 not-utf8, 403,
 *   502 unreachable, 503 busy, blocked or restarting, 500 not-created, 504 uncertain: as
 *   for a create.
 *
 * POST /api/notes/:id/delete (delete-note) removes the note's file as one pushed commit
 * `#pocket: DELETE <file>` through the create path's machinery (NotesRepo.deleteNote).
 *   baseRev the commit the client read the note at; the file must be unchanged since.
 *   200 { status: 'deleted', rev, paths }: written and pushed.
 *   409 { error: 'changed', message }: the file changed (or is gone) since `baseRev`; nothing written.
 *   400 the root note or a file-level-only refusal (a heading node); 404 unknown note; 403,
 *   502 unreachable, 503 busy, blocked or restarting, 500 not-created, 504 uncertain: as for a link.
 *
 * POST /api/notes/:id/move (move-note) renames the note's file into another folder as one
 * pushed commit `#pocket: MOVE <file>` (NotesRepo.moveNote): same blob, same name, new folder.
 *   folder  the destination ('' is the notes root); baseRev optional (a stale one still moves).
 *   200 { status: 'moved', rev, from, to, paths, type: {from, to} }: written and pushed.
 *   200 { status: 'unchanged', path }: already in that folder; no commit.
 *   404 unknown note, or { error: 'folder-not-found' } (folders are never created).
 *   400 root note, a heading, or a folder outside the notes (traversal, absolute, .git, hidden).
 *   409 { error: 'exists' } the name is taken there (never overwritten); { error: 'conflicted' }
 *   an open conflict names the note; { error: 'changed' } the file left its indexed path.
 *   403, 502 unreachable, 503 busy, blocked or restarting, 500 not-created, 504 uncertain: as
 *   for a create.
 * GET /api/folders -> { rev, folders } lists the folders a note can be moved into.
 *
 * POST /api/link/undo puts back the bytes both files had before the link commit `rev`, as
 * a new commit (never a history rewrite).
 *   200 { status: 'undone', rev, paths }.
 *   409 { error: 'changed', message }: either file changed since the link (never merged).
 *   400 { error: 'not-a-link' }: `rev` is no link commit Pocket made on the branch.
 *   Others as for a link.
 *
 * POST /api/notes with `parent: { mocId }` (task 12.3) creates the note already linked to
 * that MOC: its `#+parent` line (and `top`/`nest` for a MOC) and the MOC's entry, in the
 * create's one commit. 409 { error: 'parent-changed', message } when the MOC changed where
 * the entry goes; nothing written.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import {
  addMocEntry,
  indexFile,
  isDayId,
  isMocText,
  linkPlan,
  linkNoteText,
  MOC_TAG,
  targetHeading,
  isTemplateKind,
  JOURNAL_LIMITS,
  JOURNAL_PROBLEMS,
  topicProblem,
  underProblem,
  parseWallClock,
  renderTemplate,
  rewriteRoamLink,
  titleProblem,
  TITLE_PROBLEMS,
  type NoteType,
} from '@org-roam-pocket/org';
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';
import type { WriteAccess } from './config';
import {
  assertNotePath,
  CAUSE_MESSAGES,
  CreateNotSentError,
  GitError,
  NotesRepo,
  PathError,
  RestartingError,
  SaveError,
  WorktreeBlockedError,
  type BlockReason,
  type CreateAlso,
  type CreateResult,
  type JournalEntry,
  type JournalResult,
  type LinkResult,
  type MoveResult,
  type ResolveOptions,
  moveDestination,
} from './git/repo';
import { readNotesAt, ServedIndex } from './notes';
import { registerSearch } from './search/route';
import { normalizeSidebarTitle, SettingsStore } from './settings';

export interface AppDeps {
  repo: NotesRepo;
  index: ServedIndex;
  writes: WriteAccess;
  logger?: FastifyServerOptions['logger'];
  /**
   * Called once, after a create's answer is flushed, when the repo stopped
   * (a confirmed create the clone could not take). main.ts exits non-zero;
   * review mode rebuilds the API from disk as a restart would.
   */
  onFatal?: () => void;
  /** The root note's path in the notes (ROOT_NOTE_PATH, moc-linking): a parent besides MOCs. */
  rootNotePath?: string;
  /** The app's settings (sidebar title); in memory only when not given. */
  settings?: SettingsStore;
}

/** The longest raw setting text read (the stored title is cut far shorter). */
const MAX_SETTING_INPUT = 1000;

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

const RESOLVE_BODY = {
  type: 'object',
  required: ['text', 'theirsRev', 'kind'],
  additionalProperties: false,
  properties: {
    text: { type: 'string', maxLength: 2_000_000 },
    theirsRev: { type: 'string', pattern: '^[0-9a-f]{40}([0-9a-f]{24})?$' },
    kind: { type: 'string', enum: ['mine', 'merged'] },
    conflictId: { type: 'string', minLength: 1, maxLength: 200 },
    device: { type: 'string', maxLength: 64 },
  },
} as const;

interface ResolveBody {
  text: string;
  theirsRev: string;
  kind: 'mine' | 'merged';
  conflictId?: string;
  device?: string;
}

/** "Restore mine" for a note the other side deleted (round 1, JC). */
const RESTORE_BODY = {
  type: 'object',
  required: ['text', 'theirsRev'],
  additionalProperties: false,
  properties: {
    text: { type: 'string', maxLength: 2_000_000 },
    theirsRev: { type: 'string', pattern: '^[0-9a-f]{40}([0-9a-f]{24})?$' },
    device: { type: 'string', maxLength: 64 },
  },
} as const;

interface RestoreBody {
  text: string;
  theirsRev: string;
  device?: string;
}

/** Which record a discard drops: its note's path and the revision it was shown against. */
const DISCARD_BODY = {
  type: 'object',
  required: ['path', 'theirsRev'],
  additionalProperties: false,
  properties: {
    path: { type: 'string', minLength: 1, maxLength: 1000 },
    theirsRev: { type: 'string', pattern: '^[0-9a-f]{40}([0-9a-f]{24})?$' },
  },
} as const;

interface DiscardBody {
  path: string;
  theirsRev: string;
}

/**
 * Restore mine for a device draft whose note is deleted at HEAD (round 3,
 * NA): no server record, so the draft names its path and the deletion
 * revision it was shown against.
 */
const RESTORE_PATH_BODY = {
  type: 'object',
  required: ['path', 'text', 'theirsRev'],
  additionalProperties: false,
  properties: {
    path: { type: 'string', minLength: 1, maxLength: 1000 },
    text: { type: 'string', maxLength: 2_000_000 },
    theirsRev: { type: 'string', pattern: '^[0-9a-f]{40}([0-9a-f]{24})?$' },
    device: { type: 'string', maxLength: 64 },
  },
} as const;

interface RestorePathBody {
  path: string;
  text: string;
  theirsRev: string;
  device?: string;
}

const PATH_QUERY = {
  type: 'object',
  required: ['path'],
  properties: { path: { type: 'string', minLength: 1, maxLength: 1000 } },
} as const;

const SYNC_BODY = {
  type: ['object', 'null'],
  additionalProperties: false,
  properties: { push: { type: 'boolean' } },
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
    parent: {
      type: 'object',
      required: ['mocId'],
      additionalProperties: false,
      properties: { mocId: { type: 'string', minLength: 1, maxLength: 200 } },
    },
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
  parent?: { mocId: string };
}

const REV = { type: 'string', pattern: '^[0-9a-f]{40}([0-9a-f]{24})?$' } as const;

const LINK_BODY = {
  type: 'object',
  required: ['noteId', 'mocId', 'baseRev'],
  additionalProperties: false,
  properties: {
    noteId: { type: 'string', minLength: 1, maxLength: 200 },
    mocId: { type: 'string', minLength: 1, maxLength: 200 },
    baseRev: REV,
    device: { type: 'string', maxLength: 64 },
  },
} as const;

interface LinkBody {
  noteId: string;
  mocId: string;
  baseRev: string;
  device?: string;
}

const DELETE_BODY = {
  type: 'object',
  required: ['baseRev'],
  additionalProperties: false,
  properties: { baseRev: REV, device: { type: 'string', maxLength: 64 } },
} as const;

const MOVE_BODY = {
  type: 'object',
  required: ['folder'],
  additionalProperties: false,
  properties: {
    folder: { type: 'string', maxLength: 1024 },
    baseRev: REV,
    device: { type: 'string', maxLength: 64 },
  },
} as const;

const UNDO_BODY = {
  type: 'object',
  required: ['rev'],
  additionalProperties: false,
  properties: { rev: REV, device: { type: 'string', maxLength: 64 } },
} as const;

/** The sentences of one link write's answers. */
interface LinkWords {
  already?: string;
  changed: string;
  busy: string;
  uncertain: string;
  notSent: string;
}

interface UndoBody {
  rev: string;
  device?: string;
}

const JOURNAL_BODY = {
  type: 'object',
  required: ['date'],
  additionalProperties: false,
  properties: {
    date: { type: 'string', pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' },
    topic: {
      type: 'object',
      required: ['heading'],
      additionalProperties: false,
      properties: {
        heading: { type: 'string', maxLength: JOURNAL_LIMITS.heading },
        body: { type: 'string', maxLength: JOURNAL_LIMITS.body },
      },
    },
    under: {
      type: 'object',
      required: ['ordinal', 'line', 'baseRev', 'text'],
      additionalProperties: false,
      properties: {
        ordinal: { type: 'integer', minimum: 0, maximum: 100000 },
        line: { type: 'string', minLength: 1, maxLength: JOURNAL_LIMITS.line },
        baseRev: { type: 'string', pattern: '^[0-9a-f]{40}([0-9a-f]{24})?$' },
        text: { type: 'string', maxLength: JOURNAL_LIMITS.under },
        /** A queued entry's topic name: its fallback topic (batch 11). */
        fallback: { type: 'string', minLength: 1, maxLength: JOURNAL_LIMITS.fallback },
      },
    },
    device: { type: 'string', maxLength: 64 },
    /** An offline-queue entry id (batch 11): checked against the history before writing. */
    queueId: { type: 'string', pattern: '^[A-Za-z0-9-]{1,64}$' },
  },
} as const;

interface JournalBody {
  date: string;
  topic?: { heading: string; body?: string };
  under?: { ordinal: number; line: string; baseRev: string; text: string; fallback?: string };
  device?: string;
  queueId?: string;
}

/** The entry a valid journal body asks for. */
function journalEntry(body: JournalBody): JournalEntry | null {
  const { topic, under } = body;
  if (topic && !under) {
    return {
      kind: 'topic',
      entry:
        topic.body !== undefined
          ? { heading: topic.heading, body: topic.body }
          : { heading: topic.heading },
    };
  }
  if (under && !topic) {
    return {
      kind: 'under',
      target: { ordinal: under.ordinal, line: under.line },
      baseRev: under.baseRev,
      text: under.text,
      ...(under.fallback !== undefined ? { fallback: under.fallback } : {}),
    };
  }
  return null;
}

/** The clone's HEAD when the clone is readable, else null. */
async function readableHead(repo: NotesRepo): Promise<string | null> {
  if (!repo.cloned) return null;
  try {
    readdirSync(repo.dir);
    return await repo.head();
  } catch {
    return null;
  }
}

/**
 * Rebuilds the index from the files committed in the clone's HEAD, only when
 * HEAD moved since the last build, the last one failed, or with `force` (as
 * at startup). Runs on the repo's git queue, so HEAD cannot move while it is
 * read. The checkout is settled first (NotesRepo.settleWorktreeHeld, which
 * puts back a tree an interrupted pull left); while it is blocked (changes in
 * no commit, review round 7) this throws WorktreeBlockedError, building nothing.
 */
export function refreshIndex(repo: NotesRepo, index: ServedIndex, force = false): Promise<void> {
  return repo.exclusive(async () => {
    try {
      const settled = await repo.settleWorktreeHeld();
      // Blocked or not, the index is built from the files committed in HEAD,
      // never the work tree (review round 8): a blocked server serves its
      // notes read-only from HEAD (batch 8 Q94, decided 2026-12-16) while
      // saves, creates and journal writes stay refused and /healthz stays 503.
      const head = await repo.head(); // unqueued read: we already hold the queue
      if (force || index.stale || head !== index.rev) {
        const t0 = performance.now();
        const files = await readNotesAt(repo, head);
        index.rebuild(head, files, performance.now() - t0);
      }
      // Ready only once the index describes HEAD after a pull (review round 9):
      // on the queue, so that pull came before this HEAD was read. A pull
      // since undone (proven divergence, review round 10) clears it.
      index.pulledAndIndexed = settled && repo.pulled;
      index.divergenceGeneration = repo.divergenceGeneration;
      if (!settled) throw new WorktreeBlockedError(repo.blockReason ?? 'changes');
    } catch (err) {
      // A blocked checkout still has an index of HEAD: not stale.
      if (!(err instanceof WorktreeBlockedError)) index.stale = true;
      throw err;
    }
  });
}

/**
 * The startup path (main.ts, a review-mode restart, the restart tests):
 * clone on first start, pull and push anything unpushed, then build the
 * index. Never throws: a failure leaves /healthz at 503 and the server
 * serving what it can (never an exit, so a broken remote cannot crash-loop).
 */
export async function startup(
  repo: NotesRepo,
  index: ServedIndex,
  log: (msg: string) => void,
): Promise<void> {
  try {
    await repo.ensureClone();
    const res = await repo.sync();
    log(`pull: ${res.status === 'not-synced' ? res.message : res.status}`);
  } catch (err) {
    const cause = err instanceof GitError ? err.failure : 'unknown';
    log(`clone or pull failed: ${CAUSE_MESSAGES[cause]}`);
  }
  if (!repo.cloned) return;
  try {
    await refreshIndex(repo, index, true);
  } catch (err) {
    log(
      !(err instanceof WorktreeBlockedError)
        ? 'index build failed: the notes checkout is not readable'
        : err.reason === 'interrupted'
          ? "writes refused, notes served read-only from HEAD: a git operation was interrupted in the notes checkout; someone must finish or abort it by hand in the server's clone (kept as it is)"
          : 'writes refused, notes served read-only from HEAD: the notes checkout has changes in no commit (kept as they are)',
    );
  }
}

/**
 * True when the last refresh failed and note `id` is missing from the
 * index, or may differ in HEAD from the index's commit (either read failing
 * counts as different: review round 7, correctness-5).
 */
async function notServable(repo: NotesRepo, index: ServedIndex, id: string): Promise<boolean> {
  if (!index.stale) return false;
  const node = index.node(id);
  const rev = index.rev;
  if (!node || rev === null) return true;
  try {
    const head = await repo.head();
    if (head === rev) return false;
    const now = await repo.readAt(head, node.file);
    const then = await repo.readAt(rev, node.file);
    return now === null || then === null || now !== then;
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

/** A read after a failed index refresh, of a note the index may have stale. */
export const NOTE_STALE =
  'The server could not update its index after a recent change. Try again in a moment.';

/** Every request once the repo stopped, until the process restarts (review round 7). */
export const RESTARTING = 'The server is restarting. Try again in a moment.';

/** A save or create refused while the checkout has changes in no commit. */
export const WRITE_BLOCKED =
  'The notes checkout on the server has changes that are in no commit. Nothing was saved or created.';

/** A save or create refused while a git operation in the checkout is interrupted (review round 9). */
export const WRITE_INTERRUPTED =
  "A git operation in the notes checkout on the server was interrupted. Nothing was saved or created. Someone must finish or abort it by hand in the server's clone.";

/** The 503 body of a refused save or create, per block reason (never a path). */
function blockedBody(reason: BlockReason | null): { error: 'blocked'; message: string } {
  return {
    error: 'blocked',
    message: reason === 'interrupted' ? WRITE_INTERRUPTED : WRITE_BLOCKED,
  };
}

/** Journal answers (task 9.1). */
export const JOURNAL_TOPIC_CHANGED =
  'This topic changed elsewhere since the day was loaded. Nothing was added; your text is kept.';
export const JOURNAL_BUSY =
  'The notes repository kept changing while adding. Nothing was added. Try again.';
export const JOURNAL_UNCERTAIN =
  'Could not confirm whether the text was added. If it was, it appears after the next sync.';
export const JOURNAL_NOT_SENT = 'Could not add to the journal. Nothing was added.';
/** The day's file has bytes that are not UTF-8 text: Pocket never rewrites it. */
export const journalNotUtf8 = (path: string) =>
  `The day's file (${path}) is not UTF-8 text, so Pocket will not change it. Nothing was added.`;

/** A note save refused: its file at HEAD or at the client's base is not UTF-8 (review round 2, GA). */
export const noteNotUtf8 = (path: string) =>
  `This note's file (${path}) is not UTF-8 text, so Pocket will not change it. Nothing was saved.`;

/** Sentences for a conflict resolution (batch 10); none says "created". */
export const RESOLVE_OVERTAKEN =
  'This note changed again while you were choosing. Nothing was saved; choose again.';
export const RESOLVE_MARKERS =
  'Remove every conflict marker line (<<<<<<<, =======, >>>>>>>) before saving.';
/** A resolution or discard naming a record of another note or version (round 1, JE). */
export const CONFLICT_MISMATCH =
  'This conflict belongs to another note or version. Nothing was changed.';
export const RESOLVE_BUSY =
  'The notes repository kept changing while saving. Nothing was saved. Try again.';
export const RESOLVE_UNREACHABLE =
  'Could not reach the notes repository. Nothing was saved; your text is kept.';
export const RESOLVE_UNCERTAIN =
  'Could not confirm whether your choice was saved. If it was, it appears after the next sync.';
export const RESOLVE_NOT_SENT = 'Could not save your choice. Nothing was saved.';

/** A line that is a conflict marker (`<<<<<<<`, `=======`, `>>>>>>>` at its start). */
export function hasConflictMarkers(text: string): boolean {
  return /^(?:<{7}|={7}|>{7})(?:[ \t\r]|$)/m.test(text);
}
/** Link-to-MOC answers (task 12.2). */
export const LINK_SELF = "A note can't be its own MOC";
export const linkAlready = (title: string) => `This note is already linked to “${title}”.`;
export const LINK_CHANGED =
  'This note or its MOC changed elsewhere. Nothing was linked. Open the note again and retry.';
export const LINK_BUSY =
  'The notes repository kept changing while linking. Nothing was linked. Try again.';
export const LINK_UNCERTAIN =
  'Could not confirm whether the link was written. If it was, it appears after the next sync.';
export const LINK_NOT_SENT = 'Could not link the note. Nothing was linked.';
export const UNDO_CHANGED = 'The note or its MOC changed since it was linked. Nothing was undone.';
export const UNDO_BUSY =
  'The notes repository kept changing while undoing. Nothing was undone. Try again.';
export const UNDO_UNCERTAIN =
  'Could not confirm whether the link was undone. If it was, it shows after the next sync.';
export const UNDO_NOT_SENT = 'Could not undo the link. Nothing was undone.';
/** Note deletion answers (delete-note). */
export const DELETE_CHANGED =
  'This note changed since you opened it. Nothing was deleted. Open it again to review the changes.';
export const DELETE_BUSY =
  'The notes repository kept changing while deleting. Nothing was deleted. Try again.';
export const DELETE_UNCERTAIN =
  'Could not confirm whether the note was deleted. If it was, it disappears after the next sync.';
export const DELETE_NOT_SENT = 'Could not delete the note. Nothing was deleted.';
export const DELETE_ROOT = 'The root note cannot be deleted.';
/** Note move answers (move-note). */
export const MOVE_ROOT = 'The root note cannot be moved.';
export const MOVE_CHANGED =
  'This note is no longer where it was (it was moved, renamed or deleted elsewhere). Nothing was moved. Refresh and try again.';
export const MOVE_CONFLICTED =
  'This note has an unresolved sync conflict. Resolve it first. Nothing was moved.';
export const MOVE_BUSY =
  'The notes repository kept changing while moving. Nothing was moved. Try again.';
export const MOVE_UNCERTAIN =
  'Could not confirm whether the note was moved. If it was, it shows in the new folder after the next sync.';
export const MOVE_NOT_SENT = 'Could not move the note. Nothing was moved.';
export const MOVE_BAD_FOLDER = 'That is not a folder inside the notes. Nothing was moved.';
export const moveNoFolder = (folder: string) =>
  `There is no folder “${folder}” in the notes, and Pocket does not create folders. Nothing was moved.`;
export const moveExists = (path: string) =>
  `A note file named like this already exists in that folder (${path}). Nothing was overwritten or moved.`;
export const moveIgnored = (path: string) =>
  `The notes repository ignores the destination (${path}). Nothing was moved.`;
export const linkNotUtf8 = (path: string) =>
  `This file (${path}) is not UTF-8 text, so Pocket will not change it. Nothing was linked.`;
export const PARENT_CHANGED =
  'The MOC changed elsewhere where the new note would be listed. Nothing was created. Try again.';

/** A create's second file (the parent MOC, a roam source) is not UTF-8 text. */
export const createNotUtf8 = (path: string) =>
  `This file (${path}) is not UTF-8 text, so Pocket will not change it. Nothing was created.`;

/** The create failed before anything was sent (open item 25). */
export const CREATE_NOT_SENT = 'Could not create the note. Nothing was created.';

export function buildApp(deps: AppDeps): FastifyInstance {
  const { repo, index, writes } = deps;
  const rootPath = deps.rootNotePath ?? '';
  /** A note that can be a parent (moc-linking "Choose a MOC"): a file note tagged moc, or the root note. */
  const canParent = (n: { level: number; tags: string[]; file: string }) =>
    n.level === 0 && (n.tags.includes(MOC_TAG) || (rootPath !== '' && n.file === rootPath));
  /**
   * True when `text` (a file's latest text, at `path`) is still the file note
   * `id` and, with `parent`, can still be a parent. Parsed by the indexer, so a
   * file replaced or retagged since the index was read is caught (round 1, KC).
   */
  const stillNote = (text: string, path: string, id: string, parent = false) => {
    const f = indexFile(text, path);
    if (f.fileNodeId !== id) return false;
    return !parent || f.fileTags.includes(MOC_TAG) || (rootPath !== '' && path === rootPath);
  };
  const app = Fastify({
    logger: deps.logger ?? false,
    bodyLimit: 4 * 1024 * 1024,
    // Request ids and URLs only: bodies (note text) are never logged.
    disableRequestLogging: false,
  });

  // Once the repo stopped, nothing but the create's own answer is served.
  app.addHook('onRequest', async (_req, reply) => {
    if (repo.halted) return reply.code(503).send({ error: 'restarting', message: RESTARTING });
  });
  let fatalArmed = false;
  /**
   * Runs onFatal once, after `raw` is flushed or its connection closed. A
   * response already closed (the client went away during the push, review
   * round 8) emits neither event again: onFatal runs right away.
   */
  const fatalAfter = (raw: ServerResponse) => {
    if (fatalArmed) return;
    fatalArmed = true;
    let done = false;
    const fire = () => {
      if (done) return;
      done = true;
      deps.onFatal?.();
    };
    raw.once('finish', fire);
    raw.once('close', fire);
    if (raw.closed || raw.destroyed || raw.writableFinished) fire();
  };

  app.get('/healthz', async (_req, reply) => {
    const writesInfo = writes.enabled
      ? { enabled: true }
      : { enabled: false, reason: writes.reason, message: writes.message };
    const head = await readableHead(repo);
    if (head === null) {
      return reply
        .code(503)
        .send({ ok: false, error: 'notes clone not readable', writes: writesInfo });
    }
    if (repo.worktreeBlocked) {
      const error =
        repo.blockReason === 'interrupted'
          ? 'a git operation was interrupted in the notes checkout'
          : 'notes checkout has changes in no commit';
      return reply.code(503).send({ ok: false, error, writes: writesInfo });
    }
    if (index.rev === null) {
      // The startup index build failed: the app would serve an empty index.
      return reply.code(503).send({ ok: false, error: 'index not built', writes: writesInfo });
    }
    if (
      !repo.pulled ||
      !index.pulledAndIndexed ||
      index.divergenceGeneration !== repo.divergenceGeneration ||
      index.stale ||
      index.rev !== head
    ) {
      // The startup pull failed (the clone may lack a create the remote
      // confirmed before a restart), no refresh has completed since a pull
      // (or since the last proven divergence, review round 11), the last
      // refresh failed, or the index is behind HEAD: not ready until
      // a pull and then a refresh of the pulled HEAD succeed (review rounds 8
      // and 9).
      return reply.code(503).send({
        ok: false,
        error: repo.pulled ? 'index out of date' : 'not pulled since the server started',
        writes: writesInfo,
      });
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
    // A failed refresh: retried first.
    if (index.stale) await refreshQuietly(repo, index, req.log);
    const snap = index.snapshot();
    // The root note (ROOT_NOTE_PATH): offered as a parent besides the MOCs (task 12.3).
    const root = rootPath
      ? snap.nodes.find((n) => n.level === 0 && n.file === rootPath)
      : undefined;
    return { ...snap, root: root?.id ?? null };
  });

  // The task list (add-tasks-tab, design D2): every task of the indexed notes, built in the same
  // pass and from the same commit as the index, so its `rev` equals `/api/index`'s. Read-only,
  // like every GET; a failed refresh is retried first, as for the index.
  app.get('/api/tasks', async (req) => {
    if (index.stale) await refreshQuietly(repo, index, req.log);
    return index.tasksSnapshot();
  });

  // The folders a note can be moved into (move-note): every directory of the notes at the
  // index's commit that holds a file, parents included; the root is '' and not listed.
  app.get('/api/folders', async (req, reply) => {
    if (index.stale) await refreshQuietly(repo, index, req.log);
    const rev = index.rev;
    if (rev === null) return reply.code(503).send({ error: 'stale', message: NOTE_STALE });
    return { rev, folders: await repo.foldersAt(rev) };
  });

  // The device's offline copy (batch 11, offline-queue "Offline read cache"):
  // the text of every note file the index has, at the index's commit, and
  // each node's backlinks, so the app can read, follow and search with no
  // connection, and the index's nodes at that commit (review round 1, PD: the
  // device ties each copied text to the IDs it had then). Read-only, like
  // every GET.
  app.get('/api/offline', async (req, reply) => {
    if (index.stale) await refreshQuietly(repo, index, req.log);
    // Take rev, nodes and backlinks before awaiting, so a rebuild cannot mix commits.
    const rev = index.rev;
    if (rev === null) return reply.code(503).send({ error: 'stale', message: NOTE_STALE });
    const nodes = index.snapshot().nodes;
    const wanted = new Set(nodes.filter((n) => n.level === 0).map((n) => n.file));
    const backlinks: Record<string, ReturnType<ServedIndex['backlinksOf']>> = {};
    for (const n of nodes) {
      const b = index.backlinksOf(n.id);
      if (b.length > 0) backlinks[n.id] = b;
    }
    const files: Record<string, string> = {};
    for (const f of await readNotesAt(repo, rev)) if (wanted.has(f.path)) files[f.path] = f.text;
    return { rev, files, backlinks, nodes };
  });

  registerSearch(app, index);

  app.get<{ Params: { id: string } }>(
    '/api/notes/:id',
    { schema: { params: ID_PARAM } },
    async (req, reply) => {
      // Never stale text after a failed refresh: retry it, else a temporary error.
      if (await notServable(repo, index, req.params.id)) {
        await refreshQuietly(repo, index, req.log);
        if (await notServable(repo, index, req.params.id)) {
          return reply.code(503).send({ error: 'stale', message: NOTE_STALE });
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
      // Before any lookup: a blocked checkout is never indexed, so every ID would read as unknown.
      if (repo.worktreeBlocked) {
        return reply.code(503).send(blockedBody(repo.blockReason));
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
        if (res.status === 'not-utf8') {
          const others = res.otherConflictIds ? { otherConflictIds: res.otherConflictIds } : {};
          return reply.code(409).send({
            error: 'not-utf8',
            path: res.path,
            message: noteNotUtf8(res.path),
            ...others,
          });
        }
        return res;
      } catch (err) {
        if (err instanceof SaveError || err instanceof PathError) {
          return reply.code(400).send({ error: err.message });
        }
        if (err instanceof WorktreeBlockedError) {
          return reply.code(503).send(blockedBody(err.reason));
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
      if (repo.worktreeBlocked) {
        return reply.code(503).send(blockedBody(repo.blockReason));
      }
      const { kind, title: typed, now: nowText, device, roam, parent } = req.body;
      if (roam && parent) return reply.code(400).send({ error: 'send either roam or parent' });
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
      let text = note.text;
      if (parent) {
        // Created already linked (task 12.3): the note's parent line and the MOC's entry.
        const moc = index.node(parent.mocId);
        if (!moc) return reply.code(404).send({ error: 'not found' });
        if (!canParent(moc)) return reply.code(400).send({ error: 'not a MOC' });
        const rev = index.rev;
        if (rev === null) return reply.code(503).send({ error: 'stale', message: NOTE_STALE });
        const isRoot = moc.file === rootPath;
        const heading = targetHeading(isRoot, isMocText(note.text));
        text = linkNoteText(note.text, { id: moc.id, title: moc.title }, isRoot);
        also = {
          path: moc.file,
          baseRev: rev,
          edit: (base) => addMocEntry(base, heading, { id, title: note.title }),
          // The MOC's latest text is still that MOC, and the merged entry is
          // where it would go on that text (a renamed heading is refused).
          check: (current, merged) =>
            stillNote(current, moc.file, moc.id, true) &&
            merged === addMocEntry(current, heading, { id, title: note.title }),
        };
      }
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
          res = await repo.create(note.path, text, { device, ...(also ? { also } : {}) });
        } finally {
          // Stopped: no more index work; the process exits once this answer is out.
          if (repo.halted) fatalAfter(reply.raw);
          else await refreshQuietly(repo, index, req.log);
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
            if (parent) {
              return reply
                .code(409)
                .send({ error: 'parent-changed', message: PARENT_CHANGED, ...others });
            }
            return reply.code(409).send({ error: 'source-changed', ...others });
          case 'not-utf8':
            return reply.code(409).send({
              error: 'not-utf8',
              path: res.path,
              message: createNotUtf8(res.path),
              ...others,
            });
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
        if (err instanceof WorktreeBlockedError) {
          return reply.code(503).send(blockedBody(err.reason));
        }
        if (err instanceof CreateNotSentError) {
          req.log.error({ err: logSafe(err.cause) }, 'create failed before sending');
          return reply.code(500).send({ error: 'not-created', message: CREATE_NOT_SENT });
        }
        throw err;
      }
    },
  );

  app.post<{ Body: JournalBody }>(
    '/api/journal',
    { schema: { body: JOURNAL_BODY } },
    async (req, reply) => {
      if (!writes.enabled) {
        return reply.code(403).send({ error: 'writes disabled', message: writes.message });
      }
      if (repo.worktreeBlocked) {
        return reply.code(503).send(blockedBody(repo.blockReason));
      }
      const { date, device, queueId } = req.body;
      if (!isDayId(date)) return reply.code(400).send({ error: 'invalid date' });
      const entry = journalEntry(req.body);
      if (!entry) return reply.code(400).send({ error: 'send either topic or under' });
      const problem =
        entry.kind === 'topic'
          ? topicProblem(entry.entry)
          : (underProblem(entry.text, (/^\*+/u.exec(entry.target.line)?.[0].length ?? 1) + 1) ??
            (entry.fallback !== undefined ? topicProblem({ heading: entry.fallback }) : null));
      if (problem) {
        return reply.code(400).send({ error: 'invalid entry', message: JOURNAL_PROBLEMS[problem] });
      }
      // A file the index has with the date as its ID (found by ID when not at its path).
      const byId = index.node(date);
      const byIdPath = byId && byId.level === 0 ? byId.file : null;
      try {
        let res: JournalResult | null = null;
        try {
          res = await repo.journal({ dayId: date, byIdPath, entry }, { device, queueId });
        } finally {
          // Stopped: no more index work; the process exits once this answer is out.
          if (repo.halted) fatalAfter(reply.raw);
          else await refreshQuietly(repo, index, req.log);
        }
        const others = res.otherConflictIds ? { otherConflictIds: res.otherConflictIds } : {};
        switch (res.status) {
          case 'written':
            return reply.code(res.created ? 201 : 200).send({
              status: 'written',
              created: res.created,
              id: res.id,
              path: res.path,
              rev: res.rev,
              ...others,
            });
          case 'already-applied':
            // A queued entry replayed after its commit was pushed (batch 11).
            return reply.code(200).send({ status: 'already-applied', rev: res.rev, ...others });
          case 'topic-changed':
            return reply
              .code(409)
              .send({ error: 'topic-changed', message: JOURNAL_TOPIC_CHANGED, ...others });
          case 'busy':
            return reply.code(503).send({ error: 'busy', message: JOURNAL_BUSY, ...others });
          case 'exists':
            return reply.code(409).send({
              error: 'exists',
              path: res.path,
              message: `Another file has this day's name in other capitals (${res.path}). Nothing was added.`,
              ...others,
            });
          case 'ignored':
            return reply.code(409).send({
              error: 'ignored',
              path: res.path,
              message: `The notes repository ignores this file name (${res.path}). Nothing was added.`,
              ...others,
            });
          case 'not-utf8':
            return reply.code(409).send({
              error: 'not-utf8',
              path: res.path,
              message: journalNotUtf8(res.path),
              ...others,
            });
          case 'unreachable':
            return reply
              .code(502)
              .send({ error: 'unreachable', cause: res.cause, message: res.message, ...others });
          case 'uncertain':
            return reply.code(504).send({
              error: 'uncertain',
              cause: res.cause,
              message: JOURNAL_UNCERTAIN,
              ...others,
            });
        }
      } catch (err) {
        if (err instanceof SaveError || err instanceof PathError) {
          return reply.code(400).send({ error: err.message });
        }
        if (err instanceof WorktreeBlockedError) {
          return reply.code(503).send(blockedBody(err.reason));
        }
        if (err instanceof CreateNotSentError) {
          req.log.error({ err: logSafe(err.cause) }, 'journal write failed before sending');
          return reply.code(500).send({ error: 'not-created', message: JOURNAL_NOT_SENT });
        }
        throw err;
      }
    },
  );

  /** The answer for a link or undo result (task 12.2). */
  const linkAnswer = (reply: FastifyReply, res: LinkResult, words: LinkWords) => {
    const others = res.otherConflictIds ? { otherConflictIds: res.otherConflictIds } : {};
    switch (res.status) {
      case 'linked':
      case 'undone':
      case 'deleted':
        return reply
          .code(200)
          .send({ status: res.status, rev: res.rev, paths: res.paths, ...others });
      case 'already-linked':
        return reply
          .code(409)
          .send({ error: 'already-linked', message: words.already ?? words.changed, ...others });
      case 'changed':
        return reply.code(409).send({ error: 'changed', message: words.changed, ...others });
      case 'not-a-link':
        return reply.code(400).send({ error: 'not-a-link', ...others });
      case 'not-utf8':
        return reply
          .code(409)
          .send({ error: 'not-utf8', path: res.path, message: linkNotUtf8(res.path), ...others });
      case 'busy':
        return reply.code(503).send({ error: 'busy', message: words.busy, ...others });
      case 'unreachable':
        return reply
          .code(502)
          .send({ error: 'unreachable', cause: res.cause, message: res.message, ...others });
      case 'uncertain':
        return reply
          .code(504)
          .send({ error: 'uncertain', cause: res.cause, message: words.uncertain, ...others });
    }
  };

  /** Runs a link write: the index refreshed after it (or the stop armed), errors as for a create. */
  const runLinkWrite = async (
    req: FastifyRequest,
    reply: FastifyReply,
    write: () => Promise<LinkResult>,
    words: LinkWords,
  ) => {
    try {
      let res: LinkResult | null = null;
      try {
        res = await write();
      } finally {
        // Stopped: no more index work; the process exits once this answer is out.
        if (repo.halted) fatalAfter(reply.raw);
        else await refreshQuietly(repo, index, req.log);
      }
      return linkAnswer(reply, res, words);
    } catch (err) {
      if (err instanceof SaveError || err instanceof PathError) {
        return reply.code(400).send({ error: err.message });
      }
      if (err instanceof WorktreeBlockedError) {
        return reply.code(503).send(blockedBody(err.reason));
      }
      if (err instanceof CreateNotSentError) {
        req.log.error({ err: logSafe(err.cause) }, 'link write failed before sending');
        return reply.code(500).send({ error: 'not-created', message: words.notSent });
      }
      throw err;
    }
  };

  app.post<{ Body: LinkBody }>('/api/link', { schema: { body: LINK_BODY } }, async (req, reply) => {
    if (!writes.enabled) {
      return reply.code(403).send({ error: 'writes disabled', message: writes.message });
    }
    if (repo.worktreeBlocked) return reply.code(503).send(blockedBody(repo.blockReason));
    const { noteId, mocId, baseRev, device } = req.body;
    const note = index.node(noteId);
    const moc = index.node(mocId);
    if (!note || !moc) return reply.code(404).send({ error: 'not found' });
    if (note.level !== 0) return reply.code(400).send({ error: 'not a file note' });
    // Spec "Cannot be its own parent": checked before anything else is said about the MOC.
    if (note.id === moc.id || note.file === moc.file) {
      return reply.code(409).send({ error: 'self', message: LINK_SELF });
    }
    if (!canParent(moc)) return reply.code(400).send({ error: 'not a MOC' });
    const isRoot = moc.file === rootPath;
    const ids = {
      note: { id: note.id, title: note.title },
      moc: { id: moc.id, title: moc.title },
      parentIsRoot: isRoot,
    };
    return runLinkWrite(
      req,
      reply,
      () =>
        repo.link(
          {
            paths: [note.file, moc.file],
            baseRev,
            plan: ([noteText, mocText]) => {
              // Both files are still the notes chosen, the MOC still a parent.
              if (
                !stillNote(noteText, note.file, note.id) ||
                !stillNote(mocText, moc.file, moc.id, true)
              ) {
                return { refuse: 'changed' };
              }
              // Q155: a note whose parent is already this MOC gets the MOC's
              // missing entry back (the note unchanged, so the commit holds
              // the MOC only); with the entry there too it is refused.
              const out = linkPlan({ noteText, mocText }, ids);
              if (out === 'already-linked') return { refuse: 'already-linked' };
              return [out.noteText, out.mocText];
            },
          },
          { device },
        ),
      {
        already: linkAlready(moc.title),
        changed: LINK_CHANGED,
        busy: LINK_BUSY,
        uncertain: LINK_UNCERTAIN,
        notSent: LINK_NOT_SENT,
      },
    );
  });

  app.post<{ Params: { id: string }; Body: { baseRev: string; device?: string } }>(
    '/api/notes/:id/delete',
    { schema: { params: ID_PARAM, body: DELETE_BODY } },
    async (req, reply) => {
      if (!writes.enabled) {
        return reply.code(403).send({ error: 'writes disabled', message: writes.message });
      }
      if (repo.worktreeBlocked) return reply.code(503).send(blockedBody(repo.blockReason));
      const note = index.node(req.params.id);
      if (!note) return reply.code(404).send({ error: 'not found' });
      if (note.level !== 0) return reply.code(400).send({ error: 'not a file note' });
      if (rootPath !== '' && note.file === rootPath) {
        return reply.code(400).send({ error: 'root note', message: DELETE_ROOT });
      }
      const { baseRev, device } = req.body;
      return runLinkWrite(req, reply, () => repo.deleteNote(note.file, { baseRev, device }), {
        changed: DELETE_CHANGED,
        busy: DELETE_BUSY,
        uncertain: DELETE_UNCERTAIN,
        notSent: DELETE_NOT_SENT,
      });
    },
  );

  // move-note: the answer for a MoveResult.
  const moveAnswer = (
    reply: FastifyReply,
    res: MoveResult,
    types: { from: NoteType; to: NoteType | null },
  ) => {
    const others = res.otherConflictIds ? { otherConflictIds: res.otherConflictIds } : {};
    switch (res.status) {
      case 'moved':
        // A note's type follows its top-level folder when it has no type tag
        // (note-index "Note type classification"), so a move can change it.
        return reply.code(200).send({
          status: 'moved',
          rev: res.rev,
          from: res.from,
          to: res.to,
          paths: [res.to],
          type: { from: types.from, to: types.to ?? types.from },
          ...others,
        });
      case 'unchanged':
        return reply
          .code(200)
          .send({ status: 'unchanged', rev: res.rev, path: res.path, ...others });
      case 'changed':
        return reply.code(409).send({ error: 'changed', message: MOVE_CHANGED, ...others });
      case 'conflicted':
        return reply.code(409).send({
          error: 'conflicted',
          message: MOVE_CONFLICTED,
          conflictIds: res.conflictIds,
          ...others,
        });
      case 'no-folder':
        return reply.code(404).send({
          error: 'folder-not-found',
          message: moveNoFolder(res.folder),
          ...others,
        });
      case 'exists':
        return reply
          .code(409)
          .send({ error: 'exists', path: res.path, message: moveExists(res.path), ...others });
      case 'ignored':
        return reply
          .code(409)
          .send({ error: 'ignored', path: res.path, message: moveIgnored(res.path), ...others });
      case 'busy':
        return reply.code(503).send({ error: 'busy', message: MOVE_BUSY, ...others });
      case 'unreachable':
        return reply
          .code(502)
          .send({ error: 'unreachable', cause: res.cause, message: res.message, ...others });
      case 'uncertain':
        return reply
          .code(504)
          .send({ error: 'uncertain', cause: res.cause, message: MOVE_UNCERTAIN, ...others });
    }
  };

  // move-note: POST /api/notes/:id/move moves the note's file into another folder as one
  // pushed commit (NotesRepo.moveNote); the `:ID:` and every byte stay as they were.
  app.post<{
    Params: { id: string };
    Body: { folder: string; baseRev?: string; device?: string };
  }>(
    '/api/notes/:id/move',
    { schema: { params: ID_PARAM, body: MOVE_BODY } },
    async (req, reply) => {
      if (!writes.enabled) {
        return reply.code(403).send({ error: 'writes disabled', message: writes.message });
      }
      // Before any lookup: a blocked checkout is never indexed, so every ID would read as unknown.
      if (repo.worktreeBlocked) return reply.code(503).send(blockedBody(repo.blockReason));
      const note = index.node(req.params.id);
      if (!note) return reply.code(404).send({ error: 'not found' });
      if (note.level !== 0) return reply.code(400).send({ error: 'not a file note' });
      if (rootPath !== '' && note.file === rootPath) {
        return reply.code(400).send({ error: 'root note', message: MOVE_ROOT });
      }
      const { folder, baseRev, device } = req.body;
      try {
        // Already in that folder: success, and no commit, no fetch.
        if (moveDestination(note.file, folder).path === note.file) {
          return reply.code(200).send({ status: 'unchanged', rev: index.rev, path: note.file });
        }
        let res: MoveResult | null = null;
        try {
          res = await repo.moveNote(note.file, folder, { baseRev, device });
        } finally {
          if (repo.halted) fatalAfter(reply.raw);
          else await refreshQuietly(repo, index, req.log);
        }
        return moveAnswer(reply, res, {
          from: note.type,
          to: index.node(req.params.id)?.type ?? null,
        });
      } catch (err) {
        if (err instanceof PathError) {
          return reply.code(400).send({ error: 'bad folder', message: MOVE_BAD_FOLDER });
        }
        if (err instanceof SaveError) return reply.code(400).send({ error: err.message });
        if (err instanceof WorktreeBlockedError) {
          return reply.code(503).send(blockedBody(err.reason));
        }
        if (err instanceof CreateNotSentError) {
          req.log.error({ err: logSafe(err.cause) }, 'move failed before sending');
          return reply.code(500).send({ error: 'not-created', message: MOVE_NOT_SENT });
        }
        throw err;
      }
    },
  );

  app.post<{ Body: UndoBody }>(
    '/api/link/undo',
    { schema: { body: UNDO_BODY } },
    async (req, reply) => {
      if (!writes.enabled) {
        return reply.code(403).send({ error: 'writes disabled', message: writes.message });
      }
      if (repo.worktreeBlocked) return reply.code(503).send(blockedBody(repo.blockReason));
      const { rev, device } = req.body;
      return runLinkWrite(req, reply, () => repo.undoLink(rev, { device }), {
        changed: UNDO_CHANGED,
        busy: UNDO_BUSY,
        uncertain: UNDO_UNCERTAIN,
        notSent: UNDO_NOT_SENT,
      });
    },
  );

  /** What the Settings tab and the Not synced detail show (batch 10). Never a path but note paths. */
  const syncDetails = async () => {
    const commits = await repo.unpushedCommits();
    const ids = await repo.conflicts.list().catch(() => [] as string[]);
    return {
      lastPullAt: repo.lastPullAt?.toISOString() ?? null,
      lastPushAt: repo.lastPushAt?.toISOString() ?? null,
      head: await readableHead(repo),
      remoteHead: repo.cloned ? await repo.remoteHead() : null,
      unpushed: commits?.length ?? (repo.cloned ? await repo.unpushedCount() : 0),
      unpushedCommits: commits ?? [],
      lastError: repo.lastError
        ? {
            cause: repo.lastError.cause,
            message: repo.lastError.message,
            at: repo.lastError.at.toISOString(),
          }
        : null,
      writes: writes.enabled
        ? { enabled: true as const }
        : { enabled: false as const, reason: writes.reason, message: writes.message },
      blocked: repo.blockReason ? blockedBody(repo.blockReason) : null,
      conflicts: ids.length,
    };
  };

  app.get('/api/sync', async () => syncDetails());

  // App settings (app-shell "Sidebar title setting"): one small JSON file under
  // DATA_DIR, shared by every device. Not a note: no git, and it works while
  // writes to the notes repo are disabled. The body is checked by hand because
  // Fastify's default schema validation coerces types (a number would pass as a string).
  const settings = deps.settings ?? new SettingsStore();
  app.get('/api/settings', async () => settings.get());
  app.put<{ Body: unknown }>('/api/settings', async (req, reply) => {
    const body = req.body;
    const title =
      body !== null && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>).sidebarTitle
        : undefined;
    const keys = body !== null && typeof body === 'object' ? Object.keys(body) : [];
    const valid =
      keys.length === 1 &&
      (title === null || (typeof title === 'string' && title.length <= MAX_SETTING_INPUT));
    if (!valid) return reply.code(400).send({ error: 'invalid request' });
    try {
      return await settings.update({ sidebarTitle: normalizeSidebarTitle(title) });
    } catch {
      return reply.code(500).send({ error: 'not-saved', message: 'Could not save the setting.' });
    }
  });

  // Open conflicts (batch 10, task 10.2), oldest first: what the status and the view read.
  app.get('/api/conflicts', async () => {
    const out = [];
    for (const id of await repo.conflicts.list()) {
      const c = await repo.conflicts.get(id);
      if (c) {
        out.push({
          id: c.id,
          path: c.path,
          createdAt: c.createdAt,
          theirsSubject: c.theirsSubject,
          theirsTime: c.theirsTime,
        });
      }
    }
    return { conflicts: out };
  });

  /**
   * A record captured while the other version existed whose path is gone at
   * HEAD now (round 2, MC): the deletion against the current revision, so it
   * is shown (and restored or accepted) as a deletion conflict. Null otherwise.
   */
  const deletedSince = async (c: { theirs: string | null; path: string }) => {
    if (c.theirs === null || !repo.cloned) return null;
    const rev = await repo.head();
    if (await repo.existsAt(rev, c.path)) return null;
    const last = await repo.lastChange(rev, c.path);
    return { rev, subject: last?.subject ?? '', time: last?.time ?? '' };
  };

  /** The record ids a replacement of `c` replaces, newest first (round 2, MB). */
  const chain = (c: { id: string; replaces?: string[] | undefined }) => [
    c.id,
    ...(c.replaces ?? []),
  ];
  /** The open record that replaced `id`, if any. */
  const successorOf = async (id: string) => {
    for (const open of await repo.conflicts.list()) {
      const c = await repo.conflicts.get(open);
      if (c?.replaces?.includes(id)) return c;
    }
    return null;
  };

  app.get<{ Params: { id: string } }>(
    '/api/conflicts/:id',
    { schema: { params: ID_PARAM } },
    async (req, reply) => {
      // A record replaced by an overtaken resolution leads to its successor
      // (round 2, MB): a device that never saw the 409 still names the old id.
      const c = (await repo.conflicts.get(req.params.id)) ?? (await successorOf(req.params.id));
      if (!c) return reply.code(404).send({ error: 'not found' });
      const node = index.snapshot().nodes.find((n) => n.level === 0 && n.file === c.path);
      const gone = await deletedSince(c);
      return {
        id: c.id,
        path: c.path,
        noteId: node?.id ?? null,
        title: node?.title ?? null,
        createdAt: c.createdAt,
        base: c.base,
        mine: c.mine,
        theirs: gone ? null : c.theirs,
        theirsRev: gone?.rev ?? c.theirsRev,
        theirsSubject: gone?.subject ?? c.theirsSubject,
        theirsTime: gone?.time ?? c.theirsTime,
        deleted: c.theirs === null || gone !== null,
      };
    },
  );

  /**
   * The stored record `id`, checked against what the client resolved or
   * discarded (round 1, JE): the same note path, and a revision at or after
   * the one the record was captured against. 'missing' when there is none.
   */
  const verifiedRecord = async (id: string, path: string, theirsRev: string) => {
    const c = await repo.conflicts.get(id);
    if (!c) return 'missing' as const;
    if (c.path !== path) return 'mismatch' as const;
    if (c.theirsRev !== theirsRev && (await repo.ancestry(c.theirsRev, theirsRev)) !== 'present') {
      return 'mismatch' as const;
    }
    return c;
  };
  const MISMATCH = { error: 'conflict mismatch', message: CONFLICT_MISMATCH };

  // "Keep <other side>" once its Undo has passed: the record goes, nothing is
  // written. A write like any other (Q94, round 1 JE): refused while writes
  // are disabled or the checkout is blocked, and only for the record shown.
  app.post<{ Params: { id: string }; Body: DiscardBody }>(
    '/api/conflicts/:id/discard',
    { schema: { params: ID_PARAM, body: DISCARD_BODY } },
    async (req, reply) => {
      if (!writes.enabled) {
        return reply.code(403).send({ error: 'writes disabled', message: writes.message });
      }
      if (repo.worktreeBlocked) {
        return reply.code(503).send(blockedBody(repo.blockReason));
      }
      const c = await verifiedRecord(req.params.id, req.body.path, req.body.theirsRev);
      if (c === 'missing') return reply.code(404).send({ error: 'not found' });
      if (c === 'mismatch') return reply.code(400).send(MISMATCH);
      await repo.conflicts.remove(c.id);
      return { status: 'discarded' };
    },
  );

  // The note's last commit (the conflict view labels a local conflict with it).
  app.get<{ Params: { id: string } }>(
    '/api/notes/:id/last-change',
    { schema: { params: ID_PARAM } },
    async (req, reply) => {
      const node = index.node(req.params.id);
      const rev = index.rev;
      if (!node || rev === null) return reply.code(404).send({ error: 'not found' });
      const last = await repo.lastChange(rev, node.file);
      if (!last) return reply.code(404).send({ error: 'not found' });
      return last;
    },
  );

  /**
   * Commits a resolution (NotesRepo.resolve) of the note at `path` and
   * answers it; `recordId` is the verified record it closes (removed once
   * resolved, retired once a replacement is stored).
   */
  const answerResolve = async (
    req: FastifyRequest,
    reply: FastifyReply,
    path: string,
    text: string,
    theirsRev: string,
    device: string | undefined,
    recordId: string | null,
    how: ResolveOptions = {},
  ) => {
    try {
      const res = await repo.resolve(path, text, theirsRev, { device }, how);
      const others = res.otherConflictIds ? { otherConflictIds: res.otherConflictIds } : {};
      switch (res.status) {
        case 'resolved':
          if (recordId) await repo.conflicts.remove(recordId).catch(() => undefined);
          await refreshQuietly(repo, index, req.log);
          return {
            status: 'resolved',
            rev: res.rev,
            changed: res.changed,
            // The note as the refreshed index has it (a restored note's new address).
            noteId:
              index.snapshot().nodes.find((n) => n.level === 0 && n.file === path)?.id ?? null,
            ...others,
          };
        case 'conflict':
          // The replacement is stored (capture returned): the record it
          // replaces is retired, so resolving the new one closes the note
          // (round 1, JF). The pull before it may have moved HEAD.
          if (recordId && recordId !== res.conflictId) {
            await repo.conflicts.remove(recordId).catch(() => undefined);
          }
          await refreshQuietly(repo, index, req.log);
          return reply.code(409).send({
            error: 'conflict',
            conflictId: res.conflictId,
            path: res.path,
            message: RESOLVE_OVERTAKEN,
            ...others,
          });
        case 'not-utf8':
          return reply.code(409).send({
            error: 'not-utf8',
            path: res.path,
            message: noteNotUtf8(res.path),
            ...others,
          });
        case 'busy':
          return reply.code(503).send({ error: 'busy', message: RESOLVE_BUSY, ...others });
        case 'unreachable':
          return reply.code(502).send({
            error: 'unreachable',
            cause: res.cause,
            message: RESOLVE_UNREACHABLE,
            ...others,
          });
        case 'uncertain':
          return reply.code(504).send({
            error: 'uncertain',
            cause: res.cause,
            message: RESOLVE_UNCERTAIN,
            ...others,
          });
      }
    } catch (err) {
      if (err instanceof SaveError || err instanceof PathError) {
        return reply.code(400).send({ error: err.message });
      }
      if (err instanceof WorktreeBlockedError) {
        return reply.code(503).send(blockedBody(err.reason));
      }
      if (err instanceof CreateNotSentError) {
        req.log.error({ err: logSafe(err.cause) }, 'resolve not sent');
        return reply.code(500).send({ error: 'not-created', message: RESOLVE_NOT_SENT });
      }
      throw err;
    }
  };

  /**
   * A conflict resolution (batch 10): Keep mine or Merge by hand. One
   * `#pocket:` commit through the create path's machinery (NotesRepo.resolve),
   * pushed fast-forward; never merged with a newer remote change (that is a
   * new conflict, 409). `kind: 'merged'` refuses text that still holds
   * conflict marker lines.
   */
  app.post<{ Params: { id: string }; Body: ResolveBody }>(
    '/api/notes/:id/resolve',
    { schema: { params: ID_PARAM, body: RESOLVE_BODY } },
    async (req, reply) => {
      if (!writes.enabled) {
        return reply.code(403).send({ error: 'writes disabled', message: writes.message });
      }
      if (repo.worktreeBlocked) {
        return reply.code(503).send(blockedBody(repo.blockReason));
      }
      const { text, theirsRev, kind, conflictId, device } = req.body;
      if (kind === 'merged' && hasConflictMarkers(text)) {
        return reply.code(400).send({ error: 'markers', message: RESOLVE_MARKERS });
      }
      const node = index.node(req.params.id);
      if (!node) return reply.code(404).send({ error: 'not found' });
      // The record named is this note's, shown against this revision (round 1, JE).
      const record = conflictId ? await verifiedRecord(conflictId, node.file, theirsRev) : null;
      if (record === 'mismatch') return reply.code(400).send(MISMATCH);
      const recordId = record && record !== 'missing' ? record.id : null;
      const replaces = record && record !== 'missing' ? chain(record) : [];
      return answerResolve(req, reply, node.file, text, theirsRev, device, recordId, { replaces });
    },
  );

  /**
   * "Restore mine" for a conflict whose note the other side deleted (round 1,
   * JC): a create-style commit of `text` at the record's stored path, through
   * the same write path as a resolution (NotesRepo.resolve), which rechecks
   * that the path is still absent and safe to write; anything there now (or
   * a path it may not write) is Conflict again. Works by record, with no
   * index node.
   */
  app.post<{ Params: { id: string }; Body: RestoreBody }>(
    '/api/conflicts/:id/restore',
    { schema: { params: ID_PARAM, body: RESTORE_BODY } },
    async (req, reply) => {
      if (!writes.enabled) {
        return reply.code(403).send({ error: 'writes disabled', message: writes.message });
      }
      if (repo.worktreeBlocked) {
        return reply.code(503).send(blockedBody(repo.blockReason));
      }
      const c = await repo.conflicts.get(req.params.id);
      if (!c) return reply.code(404).send({ error: 'not found' });
      const record = await verifiedRecord(c.id, c.path, req.body.theirsRev);
      if (record === 'missing') return reply.code(404).send({ error: 'not found' });
      if (record === 'mismatch') return reply.code(400).send(MISMATCH);
      if (c.theirs !== null && !(await deletedSince(c))) return reply.code(400).send(MISMATCH);
      // Bound to the stored deletion revision, never the caller's (round 2,
      // ME); the queued write checks the path is still absent on each attempt.
      return answerResolve(req, reply, c.path, req.body.text, c.theirsRev, req.body.device, c.id, {
        restore: true,
        replaces: chain(c),
      });
    },
  );

  /**
   * A note path's deletion at HEAD (round 3, NA): the revision and the
   * commit that deleted it, for a device draft whose note is gone (no record
   * to read). 404 while the path exists, or when it never did.
   */
  app.get<{ Querystring: { path: string } }>(
    '/api/deletion',
    { schema: { querystring: PATH_QUERY } },
    async (req, reply) => {
      const { path } = req.query;
      try {
        assertNotePath(path);
      } catch {
        return reply.code(400).send({ error: 'invalid request' });
      }
      if (!repo.cloned) return reply.code(404).send({ error: 'not found' });
      const rev = await repo.head();
      if (await repo.existsAt(rev, path)) return reply.code(404).send({ error: 'not deleted' });
      const last = await repo.lastChange(rev, path);
      if (!last) return reply.code(404).send({ error: 'not found' });
      return { rev, subject: last.subject, time: last.time };
    },
  );

  /**
   * "Restore mine" for a device draft whose note is deleted at HEAD (round 3,
   * NA): the record restore's write with no record. Bound to the deletion
   * revision shown (the path must be absent there), and the queued write
   * checks the path is still absent on each attempt (ME): a note there now is
   * Conflict, captured as a record, never overwritten.
   */
  app.post<{ Body: RestorePathBody }>(
    '/api/restore',
    { schema: { body: RESTORE_PATH_BODY } },
    async (req, reply) => {
      if (!writes.enabled) {
        return reply.code(403).send({ error: 'writes disabled', message: writes.message });
      }
      if (repo.worktreeBlocked) {
        return reply.code(503).send(blockedBody(repo.blockReason));
      }
      const { path, text, theirsRev, device } = req.body;
      try {
        assertNotePath(path);
      } catch {
        return reply.code(400).send({ error: 'invalid request' });
      }
      const absent = await repo.existsAt(theirsRev, path).then(
        (exists) => !exists,
        () => false,
      );
      if (!absent) return reply.code(400).send(MISMATCH);
      return answerResolve(req, reply, path, text, theirsRev, device, null, { restore: true });
    },
  );

  app.post<{ Body: { push?: boolean } | undefined }>(
    '/api/sync',
    { schema: { body: SYNC_BODY } },
    async (req, reply) => {
      // The app's periodic pull (batch 10) sends `push: false`: it pulls,
      // pushes nothing and does not retry a blocked checkout; Sync now, Retry
      // and a bare POST (startup tools, tests) do both.
      const push = req.body?.push ?? true;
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
      // The one explicit retry of a blocked checkout (review round 9).
      const res = await repo.sync({ retryBlocked: push, push });
      // A blocked checkout: the sync result says so (not-synced); HEAD is indexed (Q94).
      await refreshIndex(repo, index).catch((err: unknown) => {
        if (!(err instanceof WorktreeBlockedError)) throw err;
      });
      const details = await syncDetails();
      if (res.status === 'conflict') return reply.code(409).send({ ...res, details });
      if (res.status === 'not-synced') return reply.code(502).send({ ...res, details });
      return { ...res, details };
    },
  );

  // Fixed text for unexpected errors: git or fs messages can carry paths.
  app.setErrorHandler((err: { statusCode?: number; validation?: unknown }, req, reply) => {
    if (err.validation) return reply.code(400).send({ error: 'invalid request' });
    if (err instanceof RestartingError) {
      return reply.code(503).send({ error: 'restarting', message: RESTARTING });
    }
    if (err instanceof WorktreeBlockedError) {
      return reply.code(503).send(blockedBody(err.reason));
    }
    req.log.error({ err: { name: (err as Error).name } }, 'request failed');
    return reply.code(err.statusCode && err.statusCode < 500 ? err.statusCode : 500).send({
      error: 'internal error',
    });
  });

  return app;
}

import type { NoteType, Task, TemplateKind } from '@org-roam-pocket/org';

export type { Task, TaskDate } from '@org-roam-pocket/org';

/**
 * The API client: the reads the read view and Find use (task 2.5 and 5.2
 * endpoints, GET only: they never save, normalise or send note text back), and
 * the editor's write, `saveNote` (POST `/api/notes/:id/save`, batch 6), and
 * note creation, `createNote` (POST `/api/notes`, batch 8), and journal entries,
 * `addToJournal` (POST `/api/journal`, batch 9).
 */

/** A node in the index snapshot (`GET /api/index`). */
export interface IndexNode {
  id: string;
  title: string;
  aliases: string[];
  file: string;
  level: number;
  olp: string[] | null;
  tags: string[];
  type: NoteType;
}

export interface IndexSnapshot {
  rev: string | null;
  builtAt: string;
  nodes: IndexNode[];
  links: { source: string; dest: string; type: string }[];
  /** The root note (ROOT_NOTE_PATH), a parent besides the MOCs (batch 12); absent or null when unset. */
  root?: string | null;
  /** Read from this device's cache, not the server (batch 11): when it was cached (ISO time). */
  fromCache?: string;
}

/**
 * `GET /api/tasks` (add-tasks-tab): every task, open and closed, of the notes
 * at the index's commit. Closed ones (DONE, KILL) are for the Done list and
 * counts; the open keywords are TODO PROJ LOOP STRT WAIT HOLD IDEA. A task is
 * addressed by `{noteId, ordinal, line}` (no heading ID): `ordinal` and `line`
 * are what `findSection` takes.
 */
export interface TasksSnapshot {
  /** Commit the list was built from; equals the index's `rev` of the same moment. */
  rev: string | null;
  builtAt: string;
  tasks: Task[];
  /** Read from this device's cache, not the server: when it was cached (ISO time). */
  fromCache?: string;
}

export interface BacklinkRowData {
  sourceId: string;
  sourceTitle: string;
  sourceType: NoteType;
  snippet?: string;
}

/** `GET /api/notes/:id`: the node, its file's text at `rev`, and its backlinks. */
export interface NoteResponse extends IndexNode {
  rev: string;
  text: string;
  backlinks: BacklinkRowData[];
  /** Read from this device's cache, not the server (batch 11): when it was cached (ISO time). */
  fromCache?: string;
}

/**
 * `GET /api/offline` (batch 11): the device's copy of every note file at the
 * index's commit, and each node's backlinks (only nodes that have some).
 */
export interface OfflineCopy {
  rev: string | null;
  files: Record<string, string>;
  /** The index's nodes at `rev`: which ID each file had (review round 1, PD). */
  nodes: IndexNode[];
  backlinks: Record<string, BacklinkRowData[]>;
}

/** A run of snippet text; `mark` runs are the matched words (rendered as `<mark>`). */
export interface SnippetSegment {
  text: string;
  mark: boolean;
}

/*
 * `GET /api/search` (task 5.2). Mirrors `apps/api/src/search/route.ts`, which
 * the web app cannot import.
 */
export interface SearchHit {
  /** The nearest node with an ID around the hit. */
  nodeId: string;
  /** Heading text, or null for the preamble. */
  heading: string | null;
  /** 0-based ordinal of the heading among the file's headings; -1 for the preamble. */
  headingIx: number;
  snippet: SnippetSegment[];
}

export interface SearchGroup {
  /** The note (file node) ID. */
  id: string;
  title: string;
  type: NoteType;
  file: string;
  /** Up to three hits, best first. */
  hits: SearchHit[];
}

export interface SearchResponse {
  rev: string | null;
  query: string;
  /** Number of matching notes. */
  total: number;
  /** Offset of the first group, in notes. */
  offset: number;
  groups: SearchGroup[];
  /** The query has fewer than two letters or digits: nothing was searched. */
  tooShort?: true;
  /** Searched in this device's copy, not on the server (batch 11): the copy's time. */
  fromCache?: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** The body's `error` code, when it has one (e.g. `restarting`). */
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The body of `POST /api/notes/:id/save`. */
export interface SaveRequest {
  /** The whole file text, byte for byte. */
  text: string;
  /** The commit the edit started from (the server merges three-way against it). */
  baseRev: string;
  /** Side label: `iPhone`, `iPad` or `Browser`. */
  device: string;
}

export interface SaveRequestOptions {
  /** Let the request outlive the page (unload-time saves). */
  keepalive?: boolean;
  signal?: AbortSignal;
}

/**
 * What a save came back with. Mirrors the server's `SaveResult` (apps/api
 * `git/repo.ts`) by HTTP status: 200 saved, 202 committed but not pushed,
 * 409 conflict; 400/403/404/5xx refused (with the server's message); no
 * response at all is `offline`.
 */
export type SaveResult =
  | { kind: 'saved'; rev: string; changed: boolean; otherConflictIds?: string[] }
  | { kind: 'not-synced'; rev?: string; cause?: string; message: string }
  | { kind: 'conflict'; conflictId: string; path?: string; otherConflictIds?: string[] }
  | { kind: 'refused'; status: number; message: string }
  | { kind: 'offline' };

/** The body of `POST /api/notes` (batch 8). */
export interface CreateRequest {
  kind: TemplateKind;
  /** As typed; the server trims it and adds the MOC suffix. */
  title: string;
  /** The device's local wall clock shown in the preview, `YYYY-MM-DDTHH:MM`. */
  now: string;
  device?: string;
  /** Rewrite this `roam:` link of the source note in the same commit (task 8.4). */
  roam?: { sourceId: string; baseRev: string; ordinal: number; raw: string };
  /** Create the note already linked to this parent MOC (batch 12, task 12.3). */
  parent?: { mocId: string };
}

/** The note that already has the file name (`existing` is null when it has no ID). */
export interface ExistingNote {
  path: string;
  existing: { id: string; title: string; path: string } | null;
}

/**
 * What a creation came back with, by HTTP status: 201 created (and pushed), 409
 * exists or source changed, 502 the repository could not be reached, 503 busy
 * (every push rejected), 503 `restarting` or `blocked` (refused before any git ran),
 * 500 `not-created` (failed before sending); other 4xx
 * refusals with the server's message; no response is `offline`. Everything
 * else is `uncertain`: a 504, any 5xx without one of those envelopes, a 2xx
 * whose body cannot be read as a created note. Apart from `uncertain`, only
 * `created` wrote anything: a create is never left unpushed.
 */
/** Every push of a create was rejected; the server's sentence, also used when it sends none. */
export const CREATE_BUSY =
  'The notes repository kept changing while creating. Nothing was created. Try again.';

/**
 * The create may or may not have been written (open item 25): the server's
 * 504, or any answer the client cannot read as created or as one of the
 * no-write envelopes (a proxy's 5xx, a cut-off 2xx body).
 */
export const CREATE_UNCERTAIN =
  'Could not confirm whether the note was created. If it was, it appears after the next sync.';

export type CreateResult = (
  | {
      kind: 'created';
      id: string;
      title: string;
      path: string;
      rev: string;
    }
  | ({ kind: 'exists' } & ExistingNote)
  | { kind: 'source-changed' }
  | { kind: 'unreachable'; message: string }
  | { kind: 'busy'; message: string }
  /** It may or may not have been created: never "Nothing was created". */
  | { kind: 'uncertain'; message: string }
  | { kind: 'refused'; status: number; message: string }
  | { kind: 'offline' }
) & {
  /** Conflicts the create's pulls recorded for earlier saves, whatever the answer. */
  otherConflictIds?: string[];
};

/** The body of `POST /api/journal` (batch 9): one day, a new topic or text under one. */
export type JournalRequest = {
  /** The device-local day the entry was captured on, `YYYY-MM-DD` (D12). */
  date: string;
  device?: string;
  /**
   * An offline-queue entry id (batch 11; written as `Pocket-Queue-Id`): the
   * server answers `already-applied` when its history has it.
   */
  queueId?: string;
} & (
  | { topic: { heading: string; body?: string }; under?: never }
  | {
      under: {
        ordinal: number;
        line: string;
        baseRev: string;
        text: string;
        /** The topic's name: a new topic with it when the topic cannot take the text (batch 11). */
        fallback?: string;
      };
      topic?: never;
    }
);

/**
 * A write refused while the server restarts (review round 7). One place for
 * the wording (Mason's batch 8 decisions change it later).
 */
export const RESTARTING_CREATE =
  'The server is restarting. Nothing was created. Try again in a moment.';
export const RESTARTING_JOURNAL =
  'The server is restarting. Nothing was added. Try again in a moment.';

/** A resolution whose outcome is unknown (the server's 504, or an unreadable answer). */
export const RESOLVE_UNCERTAIN =
  'Could not confirm whether your choice was saved. If it was, it appears after the next sync.';

/** Keep <other side> could not drop the record (round 1, JE): both versions stay. */
export const DISCARD_OFFLINE = 'No connection. The conflict is kept; both versions are kept.';
export const DISCARD_REFUSED = 'The conflict could not be closed. Both versions are kept.';

/** The text may or may not have been added (the server's 504, or an unreadable answer). */
export const JOURNAL_UNCERTAIN =
  'Could not confirm whether the text was added. If it was, it appears after the next sync.';

/**
 * What a journal write came back with (mirrors `createResultOf`): 200 or 201
 * written (and pushed); 409 the topic changed (nothing written, the text kept);
 * the create path's other answers. Only `written` and `uncertain` may have
 * written anything.
 */
export type JournalResult = (
  | { kind: 'written'; created: boolean; id: string | null; path: string; rev: string }
  /** The entry's queue id is in the history: it was written before (batch 11). */
  | { kind: 'already-applied'; rev: string }
  | { kind: 'topic-changed'; message: string }
  | { kind: 'unreachable'; message: string }
  | { kind: 'busy'; message: string }
  | { kind: 'uncertain'; message: string }
  | { kind: 'refused'; status: number; message: string }
  | { kind: 'offline' }
) & { otherConflictIds?: string[] };

/** What `GET /api/sync` reports (batch 10): the Settings tab and the Not synced detail. */
export interface SyncDetails {
  lastPullAt: string | null;
  lastPushAt: string | null;
  head: string | null;
  remoteHead: string | null;
  unpushed: number;
  unpushedCommits: { rev: string; subject: string; time: string; files: string[] }[];
  lastError: { cause: string; message: string; at: string } | null;
  writes: { enabled: true } | { enabled: false; reason: string; message: string };
  /** The checkout needs a person (Q94): notes are served read-only, writes refused. */
  blocked: { error: 'blocked'; message: string } | null;
  /** Open conflicts on the server. */
  conflicts: number;
}

/** What `POST /api/sync` came to; `details` is the state after it. */
export type SyncOutcome =
  | { kind: 'synced'; changed: boolean; details: SyncDetails }
  | { kind: 'conflict'; conflictIds: string[]; details: SyncDetails }
  | { kind: 'not-synced'; cause?: string; message: string; details: SyncDetails | null }
  | { kind: 'offline' };

/** An open conflict as `GET /api/conflicts` lists it. */
export interface ConflictSummary {
  id: string;
  path: string;
  createdAt: string;
  theirsSubject: string;
  theirsTime: string;
}

/** One conflict with both versions (`GET /api/conflicts/:id`). */
export interface ConflictRecord extends ConflictSummary {
  noteId: string | null;
  title: string | null;
  base: string | null;
  mine: string;
  theirs: string | null;
  theirsRev: string;
  /**
   * The other side deleted the note (round 2, MC): also when it was deleted
   * after the capture, against the current revision (`theirsRev`).
   */
  deleted?: boolean;
}

/** The body of `POST /api/conflicts/:id/restore` (round 1, JC). */
export interface RestoreRequest {
  text: string;
  theirsRev: string;
  device?: string;
}

/** Restore mine for a device draft with no record (round 3, NA): by path. */
export interface RestorePathRequest extends RestoreRequest {
  path: string;
}

/** A note path's deletion at HEAD (round 3, NA): the deleting commit. */
export interface Deletion {
  rev: string;
  subject: string;
  time: string;
}

/** Which record a discard drops (round 1, JE). */
export interface DiscardRequest {
  path: string;
  theirsRev: string;
}

export type DiscardResult = { ok: true } | { ok: false; message: string };

/** The body of `POST /api/notes/:id/resolve` (Keep mine, Merge by hand). */
export interface ResolveRequest {
  text: string;
  /** The commit whose text the user chose against. */
  theirsRev: string;
  kind: 'mine' | 'merged';
  /** The server record it closes; absent for a conflict found on this device. */
  conflictId?: string;
  device: string;
}

/** What a resolution came back with; only `resolved` and `uncertain` may have written. */
export type ResolveResult =
  /** `noteId`: the note at the path after the commit (a restored note's address). */
  | { kind: 'resolved'; rev: string; changed: boolean; noteId?: string }
  | { kind: 'conflict'; conflictId: string; message: string }
  | { kind: 'refused'; status: number; message: string }
  | { kind: 'uncertain'; message: string }
  | { kind: 'offline' };

/** The body of `POST /api/link` (batch 12): link the note to its parent MOC. */
export interface LinkRequest {
  noteId: string;
  mocId: string;
  /** The commit the note was read at. */
  baseRev: string;
  device?: string;
}

/** The link may or may not have been written (a 504, or an unreadable answer). */
export const LINK_UNCERTAIN =
  'Could not confirm whether the link was written. If it was, it appears after the next sync.';
export const UNDO_UNCERTAIN =
  'Could not confirm whether the link was undone. If it was, it shows after the next sync.';
export const RESTARTING_LINK =
  'The server is restarting. Nothing was linked. Try again in a moment.';

/**
 * What a link or its undo came back with: 200 `done` (written and pushed);
 * every 4xx and the no-write envelopes (502 unreachable, 503 busy, blocked or
 * restarting, 500 not-created) `refused` with the server's sentence and code;
 * anything else `uncertain`; no answer `offline`.
 */
export type LinkResult = (
  | { kind: 'done'; rev: string; paths: string[] }
  | { kind: 'refused'; status: number; code: string | null; message: string }
  | { kind: 'uncertain'; message: string }
  | { kind: 'offline' }
) & { otherConflictIds?: string[] };

/** The body of `POST /api/notes/:id/delete` (delete-note): the revision the user saw. */
export interface DeleteRequest {
  /** The commit the note was read at. */
  baseRev: string;
  device?: string;
}

/** The delete may or may not have been written (a 504, or an unreadable answer). */
export const DELETE_UNCERTAIN =
  'Could not confirm whether the note was deleted. If it was, it disappears after the next sync.';

/**
 * What a delete came back with: 200 `done` (the removal committed and pushed;
 * `rev` is the deleting commit, which Undo is bound to); every 4xx and the
 * no-write envelopes `refused` (a 409 `changed` carries the server's sentence);
 * anything else `uncertain`; no answer `offline`.
 */
export type DeleteResult =
  | { kind: 'done'; rev: string; paths: string[] }
  | { kind: 'refused'; status: number; code: string | null; message: string }
  | { kind: 'uncertain'; message: string }
  | { kind: 'offline' };

/** `GET /api/folders` (move-note): every folder holding notes, sorted, the root (`''`) not listed. */
export interface FolderList {
  rev: string;
  folders: string[];
}

/** The body of `POST /api/notes/:id/move`. `folder` is `''` for the notes root. */
export interface MoveRequest {
  folder: string;
  baseRev?: string;
  device?: string;
}

/** What a move came to (move-note). */
export type MoveResult =
  | {
      kind: 'moved';
      rev: string;
      from: string;
      to: string;
      /** The derived note type before and after (it follows the top-level folder). */
      type: { from: NoteType; to: NoteType };
    }
  | { kind: 'unchanged'; rev: string; path: string }
  /** The server said no and nothing was moved (4xx, unreachable, busy, blocked). */
  | { kind: 'refused'; status: number; code: string | null; message: string }
  | { kind: 'offline' }
  /** The answer is unknown (a timeout, a 5xx without a code): the move may have happened. */
  | { kind: 'uncertain'; message: string };

export const MOVE_UNCERTAIN =
  'Could not confirm whether the note was moved. If it was, it shows in the new folder after the next sync.';

export interface NotesApi {
  getIndex(signal?: AbortSignal): Promise<IndexSnapshot>;
  /**
   * The task list (`GET /api/tasks`): the server's, or (through
   * `withOfflineCache`) the device's copy marked `fromCache` when the network
   * gives no answer. Optional so test doubles of other screens need not
   * provide it; `httpApi` always does.
   */
  getTasks?(signal?: AbortSignal): Promise<TasksSnapshot>;
  /** One note from the server (never from the device: an editing base, a check, a comparison). */
  getNote(id: string, signal?: AbortSignal): Promise<NoteResponse>;
  /**
   * One note to show (batch 11 round 1, PC): the server's, or the device's
   * copy (marked `fromCache`) when the network gives no answer. Display only.
   */
  readNote?(id: string, signal?: AbortSignal): Promise<NoteResponse>;
  /** The device's copy of every note (batch 11). Throws ApiError or a network error. */
  offlineCopy?(signal?: AbortSignal): Promise<OfflineCopy>;
  /** Full-text search: up to 50 notes from `offset` (counted in notes). */
  search(q: string, offset: number, signal?: AbortSignal): Promise<SearchResponse>;
  /** Saves a note's whole text. Never throws for an HTTP or network failure. */
  saveNote(id: string, body: SaveRequest, opts?: SaveRequestOptions): Promise<SaveResult>;
  /** Creates a note from a template (batch 8). Never throws for an HTTP or network failure. */
  createNote(body: CreateRequest): Promise<CreateResult>;
  /**
   * Adds to a journal day (batch 9). Never throws for an HTTP or network
   * failure. Optional so test doubles of the read-only screens need not
   * provide it; `httpApi` always does.
   */
  addToJournal?(body: JournalRequest): Promise<JournalResult>;
  /** Sync details (batch 10). Throws ApiError or a network error. */
  syncDetails?(signal?: AbortSignal): Promise<SyncDetails>;
  /** Pull (and, unless `push: false`, push). Never throws for an HTTP or network failure. */
  sync?(opts: { push: boolean }): Promise<SyncOutcome>;
  listConflicts?(signal?: AbortSignal): Promise<ConflictSummary[]>;
  getConflict?(id: string, signal?: AbortSignal): Promise<ConflictRecord>;
  /**
   * Drops a conflict record ("Keep <other side>" once its Undo passed), named
   * with the note path and the revision it was shown against. Never throws:
   * a refusal (blocked, writes disabled, offline) carries its message.
   */
  discardConflict?(id: string, shown: DiscardRequest): Promise<DiscardResult>;
  /** Keep mine / Merge by hand. Never throws for an HTTP or network failure. */
  resolveNote?(id: string, body: ResolveRequest): Promise<ResolveResult>;
  /**
   * Restore mine for a conflict whose note the other side deleted (round 1,
   * JC): by record, at its stored path. Never throws, as resolveNote.
   */
  restoreConflict?(id: string, body: RestoreRequest): Promise<ResolveResult>;
  /**
   * A path's deletion at HEAD (round 3, NA). Throws ApiError (404 while the
   * path exists) or a network error.
   */
  deletion?(path: string, signal?: AbortSignal): Promise<Deletion>;
  /**
   * Restore mine for a device draft whose note is deleted (round 3, NA): at
   * its path, with no record. Never throws, as resolveNote.
   */
  restorePath?(body: RestorePathRequest): Promise<ResolveResult>;
  /** The note's last commit (a local conflict's label). */
  lastChange?(
    id: string,
    signal?: AbortSignal,
  ): Promise<{ rev: string; subject: string; time: string }>;
  /** Links a note to its parent MOC (batch 12). Never throws for an HTTP or network failure. */
  linkToMoc?(body: LinkRequest): Promise<LinkResult>;
  /** Undoes the link commit `rev` (batch 12), as a new commit. */
  undoLink?(rev: string): Promise<LinkResult>;
  /** Deletes a note's file (delete-note). Never throws for an HTTP or network failure. */
  deleteNote?(id: string, body: DeleteRequest): Promise<DeleteResult>;
  /** The server's app settings (`GET /api/settings`). Throws ApiError or a network error. */
  getSettings?(signal?: AbortSignal): Promise<AppSettings>;
  /**
   * Saves the sidebar title (`PUT /api/settings`; null, blank or spaces mean the
   * default). Never throws: a refusal or no network is a result.
   */
  saveSidebarTitle?(title: string | null): Promise<SettingsResult>;

  /** The folders a note can be moved into (move-note, `GET /api/folders`). Throws ApiError or a network error. */
  listFolders?(signal?: AbortSignal): Promise<FolderList>;
  /** Moves a note's file into another folder (move-note). Never throws for an HTTP or network failure. */
  moveNote?(id: string, body: MoveRequest): Promise<MoveResult>;
}

/** The server's app settings, shared by every device (app-shell "Sidebar title setting"). */
export interface AppSettings {
  /** The sidebar's title, or null for the default ("Notes"). */
  sidebarTitle: string | null;
}

export type SettingsResult =
  | { kind: 'saved'; settings: AppSettings }
  | { kind: 'offline' }
  | { kind: 'refused'; message: string };

/** Reads a JSON object body, or null when there is none. */
async function jsonOrNull(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await res.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : undefined;

/** Maps a resolve or restore response (batch 10; round 1, JC) to a `ResolveResult`. */
async function readResolveResponse(res: Response | null): Promise<ResolveResult> {
  if (!res) return { kind: 'offline' };
  const json = await jsonOrNull(res);
  const rev = str(json?.rev);
  if (res.status === 200 && rev) {
    const noteId = str(json?.noteId);
    return {
      kind: 'resolved',
      rev,
      changed: json?.changed === true,
      ...(noteId ? { noteId } : {}),
    };
  }
  const message = str(json?.message) ?? str(json?.error) ?? `Failed with ${res.status}`;
  const conflictId = str(json?.conflictId);
  if (res.status === 409 && conflictId) return { kind: 'conflict', conflictId, message };
  if (res.status === 200 || res.status === 504 || (res.status >= 500 && !json?.error)) {
    return { kind: 'uncertain', message: str(json?.message) ?? RESOLVE_UNCERTAIN };
  }
  return { kind: 'refused', status: res.status, message };
}

/** Maps a save response to a `SaveResult`. */
export async function readSaveResponse(res: Response): Promise<SaveResult> {
  const body = await jsonOrNull(res);
  const others = strings(body?.otherConflictIds);
  const withOthers = others ? { otherConflictIds: others } : {};
  const rev = str(body?.rev);
  if (res.status === 200 && rev) {
    return { kind: 'saved', rev, changed: body?.changed === true, ...withOthers };
  }
  if (res.status === 202) {
    const cause = str(body?.cause);
    return {
      kind: 'not-synced',
      ...(rev ? { rev } : {}),
      ...(cause ? { cause } : {}),
      message: str(body?.message) ?? 'Saved on the server but not pushed yet.',
    };
  }
  const conflictId = str(body?.conflictId);
  if (res.status === 409 && conflictId) {
    const path = str(body?.path);
    return { kind: 'conflict', conflictId, ...(path ? { path } : {}), ...withOthers };
  }
  return {
    kind: 'refused',
    status: res.status,
    message: str(body?.message) ?? str(body?.error) ?? `Save failed with ${res.status}`,
  };
}

/** Maps a create response to a `CreateResult`. */
export async function readCreateResponse(res: Response): Promise<CreateResult> {
  const body = await jsonOrNull(res);
  const result = createResultOf(res, body);
  const others = strings(body?.otherConflictIds);
  return others ? { ...result, otherConflictIds: others } : result;
}

function createResultOf(res: Response, body: Record<string, unknown> | null): CreateResult {
  const id = str(body?.id);
  const title = str(body?.title);
  const path = str(body?.path);
  const rev = str(body?.rev);
  if (res.status === 201 && id && title && path && rev) {
    return {
      kind: 'created',
      id,
      title,
      path,
      rev,
    };
  }
  if (res.status === 409 && body?.error === 'exists' && path) {
    const e = body.existing as Record<string, unknown> | null | undefined;
    const eid = str(e?.id);
    const etitle = str(e?.title);
    const epath = str(e?.path);
    return {
      kind: 'exists',
      path,
      existing:
        eid && etitle !== undefined && epath ? { id: eid, title: etitle, path: epath } : null,
    };
  }
  if (res.status === 409 && body?.error === 'source-changed') return { kind: 'source-changed' };
  if (res.status === 502 && body?.error === 'unreachable') {
    return { kind: 'unreachable', message: str(body.message) ?? 'The repository is unavailable.' };
  }
  if (res.status === 503 && body?.error === 'busy') {
    return { kind: 'busy', message: str(body.message) ?? CREATE_BUSY };
  }
  // The server refused before any git ran (review round 7): restarting, or a
  // checkout with changes in no commit. Nothing was created.
  if (res.status === 503 && (body?.error === 'restarting' || body?.error === 'blocked')) {
    const message = body.error === 'restarting' ? RESTARTING_CREATE : str(body.message);
    return { kind: 'refused', status: 503, message: message ?? 'Nothing was created.' };
  }
  if (res.status === 500 && body?.error === 'not-created') {
    return { kind: 'refused', status: 500, message: str(body.message) ?? 'Nothing was created.' };
  }
  // Only a 4xx or one of the envelopes above says nothing was written. A 2xx
  // whose body is unreadable or cut short (the server may well have pushed),
  // a 504, any other 5xx (a proxy's, an unexpected error) or any other status
  // cannot say either way (review S, open item 25).
  if (res.status < 400 || res.status >= 500) {
    return { kind: 'uncertain', message: CREATE_UNCERTAIN };
  }
  return {
    kind: 'refused',
    status: res.status,
    message: str(body?.message) ?? str(body?.error) ?? `Create failed with ${res.status}`,
  };
}

/** Maps a journal response to a `JournalResult`. */
export async function readJournalResponse(res: Response): Promise<JournalResult> {
  const body = await jsonOrNull(res);
  const result = journalResultOf(res, body);
  const others = strings(body?.otherConflictIds);
  return others ? { ...result, otherConflictIds: others } : result;
}

function journalResultOf(res: Response, body: Record<string, unknown> | null): JournalResult {
  const path = str(body?.path);
  const rev = str(body?.rev);
  if ((res.status === 200 || res.status === 201) && body?.status === 'written' && path && rev) {
    const id = str(body.id) ?? null;
    return { kind: 'written', created: body.created === true, id, path, rev };
  }
  if (res.status === 200 && body?.status === 'already-applied' && rev) {
    return { kind: 'already-applied', rev };
  }
  if (res.status === 409 && body?.error === 'topic-changed') {
    return { kind: 'topic-changed', message: str(body.message) ?? 'This topic changed elsewhere.' };
  }
  if (res.status === 502 && body?.error === 'unreachable') {
    return { kind: 'unreachable', message: str(body.message) ?? 'The repository is unavailable.' };
  }
  if (res.status === 503 && body?.error === 'busy') {
    return { kind: 'busy', message: str(body.message) ?? 'Nothing was added. Try again.' };
  }
  // Refused before any git ran: restarting, or a blocked checkout (the same
  // sentences as a create's, so a later change of wording is one place).
  if (res.status === 503 && (body?.error === 'restarting' || body?.error === 'blocked')) {
    const message = body.error === 'restarting' ? RESTARTING_JOURNAL : str(body.message);
    return { kind: 'refused', status: 503, message: message ?? 'Nothing was added.' };
  }
  if (res.status === 500 && body?.error === 'not-created') {
    return { kind: 'refused', status: 500, message: str(body.message) ?? 'Nothing was added.' };
  }
  if (res.status < 400 || res.status >= 500)
    return { kind: 'uncertain', message: JOURNAL_UNCERTAIN };
  return {
    kind: 'refused',
    status: res.status,
    message: str(body?.message) ?? str(body?.error) ?? `Adding failed with ${res.status}`,
  };
}

/** Maps a link or undo response to a `LinkResult`. */
export async function readLinkResponse(res: Response, undo = false): Promise<LinkResult> {
  const body = await jsonOrNull(res);
  const others = strings(body?.otherConflictIds);
  const withOthers = others ? { otherConflictIds: others } : {};
  const rev = str(body?.rev);
  const paths = strings(body?.paths);
  if (res.status === 200 && rev && paths) return { kind: 'done', rev, paths, ...withOthers };
  const code = str(body?.error) ?? null;
  const noWrite =
    (res.status >= 400 && res.status < 500) ||
    (res.status === 502 && code === 'unreachable') ||
    (res.status === 503 && (code === 'busy' || code === 'blocked' || code === 'restarting')) ||
    (res.status === 500 && code === 'not-created');
  if (!noWrite) {
    return { kind: 'uncertain', message: undo ? UNDO_UNCERTAIN : LINK_UNCERTAIN, ...withOthers };
  }
  const nothing = undo ? 'Nothing was undone.' : 'Nothing was linked.';
  const message =
    code === 'restarting' && !undo
      ? RESTARTING_LINK
      : (str(body?.message) ?? (code ? `${code}. ${nothing}` : nothing));
  return { kind: 'refused', status: res.status, code, message, ...withOthers };
}

/** Maps a delete response to a `DeleteResult`. */
export async function readDeleteResponse(res: Response): Promise<DeleteResult> {
  const body = await jsonOrNull(res);
  const rev = str(body?.rev);
  const paths = strings(body?.paths);
  if (res.status === 200 && rev && paths) return { kind: 'done', rev, paths };
  const code = str(body?.error) ?? null;
  const noWrite =
    (res.status >= 400 && res.status < 500) ||
    (res.status === 502 && code === 'unreachable') ||
    (res.status === 503 && (code === 'busy' || code === 'blocked' || code === 'restarting')) ||
    (res.status === 500 && code === 'not-created');
  if (!noWrite) return { kind: 'uncertain', message: DELETE_UNCERTAIN };
  const message =
    str(body?.message) ?? (code ? `${code}. Nothing was deleted.` : 'Nothing was deleted.');
  return { kind: 'refused', status: res.status, code, message };
}

/** Maps a move response to a `MoveResult`. */
export async function readMoveResponse(res: Response): Promise<MoveResult> {
  const body = await jsonOrNull(res);
  const rev = str(body?.rev);
  if (res.status === 200 && rev) {
    if (body?.status === 'unchanged') return { kind: 'unchanged', rev, path: str(body.path) ?? '' };
    const from = str(body?.from);
    const to = str(body?.to);
    const type = body?.type as { from?: unknown; to?: unknown } | undefined;
    const typeFrom = str(type?.from);
    const typeTo = str(type?.to);
    if (body?.status === 'moved' && from && to && typeFrom && typeTo) {
      return {
        kind: 'moved',
        rev,
        from,
        to,
        type: { from: typeFrom as NoteType, to: typeTo as NoteType },
      };
    }
  }
  const code = str(body?.error) ?? null;
  const noWrite =
    (res.status >= 400 && res.status < 500) ||
    (res.status === 502 && code === 'unreachable') ||
    (res.status === 503 && (code === 'busy' || code === 'blocked' || code === 'restarting')) ||
    // An error before the push was sent: the server guarantees nothing was written.
    (res.status === 500 && code === 'not-created');
  if (!noWrite) return { kind: 'uncertain', message: str(body?.message) ?? MOVE_UNCERTAIN };
  return {
    kind: 'refused',
    status: res.status,
    code,
    message: str(body?.message) ?? (code ? `${code}. Nothing was moved.` : 'Nothing was moved.'),
  };
}

/**
 * The HTTP client: same-origin `/api`. Reads are GET; `saveNote` and
 * `createNote` are the POSTs. `fetchImpl` is injectable for tests.
 */
export function httpApi(base = '', fetchImpl: typeof fetch = (...a) => fetch(...a)): NotesApi {
  async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
    const res = await fetchImpl(`${base}${path}`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) {
      const code = str((await jsonOrNull(res))?.error);
      throw new ApiError(res.status, `GET ${path} failed with ${res.status}`, code);
    }
    return (await res.json()) as T;
  }
  async function post(path: string, body: unknown): Promise<Response | null> {
    try {
      return await fetchImpl(`${base}${path}`, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      return null;
    }
  }
  return {
    getSettings: async (signal) => {
      const body = await get<Record<string, unknown>>('/api/settings', signal);
      return { sidebarTitle: typeof body.sidebarTitle === 'string' ? body.sidebarTitle : null };
    },
    async saveSidebarTitle(title) {
      let res: Response;
      try {
        res = await fetchImpl(`${base}/api/settings`, {
          method: 'PUT',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify({ sidebarTitle: title }),
        });
      } catch {
        return { kind: 'offline' };
      }
      const body = await jsonOrNull(res);
      if (res.ok) {
        const saved = body?.sidebarTitle;
        return {
          kind: 'saved',
          settings: { sidebarTitle: typeof saved === 'string' ? saved : null },
        };
      }
      return {
        kind: 'refused',
        message: str(body?.message) ?? 'Could not save the title. Nothing changed.',
      };
    },
    syncDetails: (signal) => get<SyncDetails>('/api/sync', signal),
    async sync(opts) {
      const res = await post('/api/sync', { push: opts.push });
      if (!res) return { kind: 'offline' };
      const body = await jsonOrNull(res);
      const details = (body?.details as SyncDetails | undefined) ?? null;
      if (res.status === 200 && details) {
        return { kind: 'synced', changed: body?.changed === true, details };
      }
      if (res.status === 409 && details) {
        return { kind: 'conflict', conflictIds: strings(body?.conflictIds) ?? [], details };
      }
      const cause = str(body?.cause);
      return {
        kind: 'not-synced',
        ...(cause ? { cause } : {}),
        message: str(body?.message) ?? `Sync failed with ${res.status}`,
        details,
      };
    },
    listConflicts: async (signal) =>
      (await get<{ conflicts: ConflictSummary[] }>('/api/conflicts', signal)).conflicts,
    getConflict: (id, signal) =>
      get<ConflictRecord>(`/api/conflicts/${encodeURIComponent(id)}`, signal),
    async discardConflict(id, shown) {
      const res = await post(`/api/conflicts/${encodeURIComponent(id)}/discard`, shown);
      if (!res) return { ok: false, message: DISCARD_OFFLINE };
      if (res.status === 200 || res.status === 404) return { ok: true };
      const json = await jsonOrNull(res);
      return { ok: false, message: str(json?.message) ?? DISCARD_REFUSED };
    },
    resolveNote: (id, body) =>
      post(`/api/notes/${encodeURIComponent(id)}/resolve`, body).then(readResolveResponse),
    restoreConflict: (id, body) =>
      post(`/api/conflicts/${encodeURIComponent(id)}/restore`, body).then(readResolveResponse),
    deletion: (path, signal) =>
      get<Deletion>(`/api/deletion?${new URLSearchParams({ path }).toString()}`, signal),
    restorePath: (body) => post('/api/restore', body).then(readResolveResponse),
    lastChange: (id, signal) =>
      get<{ rev: string; subject: string; time: string }>(
        `/api/notes/${encodeURIComponent(id)}/last-change`,
        signal,
      ),
    getIndex: (signal) => get<IndexSnapshot>('/api/index', signal),
    getTasks: (signal) => get<TasksSnapshot>('/api/tasks', signal),
    offlineCopy: (signal) => get<OfflineCopy>('/api/offline', signal),
    getNote: (id, signal) => get<NoteResponse>(`/api/notes/${encodeURIComponent(id)}`, signal),
    search: (q, offset, signal) =>
      get<SearchResponse>(
        `/api/search?${new URLSearchParams({ q, offset: String(offset) }).toString()}`,
        signal,
      ),
    async saveNote(id, body, opts = {}) {
      let res: Response;
      try {
        res = await fetchImpl(`${base}/api/notes/${encodeURIComponent(id)}/save`, {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(body),
          ...(opts.keepalive ? { keepalive: true } : {}),
          ...(opts.signal ? { signal: opts.signal } : {}),
        });
      } catch (err) {
        if (opts.signal?.aborted) throw err;
        return { kind: 'offline' };
      }
      return readSaveResponse(res);
    },
    async addToJournal(body) {
      let res: Response;
      try {
        res = await fetchImpl(`${base}/api/journal`, {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
      } catch {
        return { kind: 'offline' };
      }
      return readJournalResponse(res);
    },
    async linkToMoc(body) {
      let res: Response;
      try {
        res = await fetchImpl(`${base}/api/link`, {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
      } catch {
        return { kind: 'offline' };
      }
      return readLinkResponse(res);
    },
    async undoLink(rev) {
      let res: Response;
      try {
        res = await fetchImpl(`${base}/api/link/undo`, {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify({ rev }),
        });
      } catch {
        return { kind: 'offline' };
      }
      return readLinkResponse(res, true);
    },
    async deleteNote(id, body) {
      let res: Response;
      try {
        res = await fetchImpl(`${base}/api/notes/${encodeURIComponent(id)}/delete`, {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
      } catch {
        return { kind: 'offline' };
      }
      return readDeleteResponse(res);
    },

    listFolders: (signal) => get<FolderList>('/api/folders', signal),
    moveNote: (id, body) =>
      post(`/api/notes/${encodeURIComponent(id)}/move`, body).then((res) =>
        res ? readMoveResponse(res) : { kind: 'offline' },
      ),
    async createNote(body) {
      let res: Response;
      try {
        res = await fetchImpl(`${base}/api/notes`, {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
      } catch {
        return { kind: 'offline' };
      }
      return readCreateResponse(res);
    },
  };
}

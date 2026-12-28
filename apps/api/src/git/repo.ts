/**
 * Git layer (task 2.2; design D4; `sync-and-conflict` spec).
 *
 * The app owns one clone of the notes repo. Every operation runs through one
 * {@link SerialQueue}, so two requests never run git at the same time. A save:
 *
 *   1. fetch; 2. bring the local branch on top of `origin/<branch>` (fast-forward,
 *   or rebase commits not yet pushed); 3. write the file and commit it as the app
 *   identity with a `#pocket:` message; 4. push as a fast-forward. When the push
 *   is rejected because the remote moved, repeat fetch, rebase and push up to
 *   `pushRetries` more times, then report Not synced.
 *
 * Pushes are never forced and published history is never rewritten. A rebase
 * that cannot complete is aborted, the conflicting texts are handed to the
 * {@link ConflictSink}, and nothing is pushed.
 */
import { randomBytes } from 'node:crypto';
import { constants, existsSync, type Stats } from 'node:fs';
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  realpath,
  rename,
  rm,
  rmdir,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import {
  appendFallbackTopic,
  appendTopic,
  appendUnderTopic,
  fileIdOf,
  isIndexableDirName,
  isIndexableFileName,
  isPureAppend,
  journalPath,
  newJournalText,
  relocateTopic,
  topicSubtree,
  type TopicEntry,
  type TopicTarget,
} from '@org-roam-pocket/org';
import { runGit, type GitResult } from './exec';
import { commitMessage, finalTrailers, type CommitTrailers, type CommitVerb } from './message';
import { SerialQueue } from './queue';

/** Lossy decoding, as the indexer reads committed files (readNotesAt). */
const UTF8 = new TextDecoder('utf-8', { ignoreBOM: true });

/**
 * An offline-queue entry id (batch 11): letters, digits and hyphens (the app
 * sends a random UUID), so it is safe inside a `git log --grep` pattern.
 */
export const QUEUE_ID = /^[A-Za-z0-9-]{1,64}$/u;

export type FailureCause =
  'rejected' | 'authentication' | 'network' | 'repository unavailable' | 'read-only' | 'unknown';

/**
 * Writes and syncs refused while the checkout holds changes no commit has
 * (review round 7): an interrupted git operation, kept as it is for a person.
 */
export const WORKTREE_BLOCKED =
  'The notes checkout on the server has changes that are in no commit. Nothing was changed. The server needs attention.';

/**
 * The same refusal when a git operation (a rebase, merge, cherry-pick or
 * revert, or unmerged index entries) was interrupted in the checkout: the
 * server never finishes or aborts one itself (review round 9).
 */
export const WORKTREE_INTERRUPTED =
  "A git operation in the notes checkout on the server was interrupted. Nothing was changed. Someone must finish or abort it by hand in the server's clone.";

/**
 * Why the checkout is blocked: an interrupted git operation, or changes in
 * no commit (review rounds 7 to 9).
 */
export type BlockReason = 'interrupted' | 'changes';

/** The sentence for a blocked sync, per reason (never a path). */
export const BLOCK_MESSAGES: Readonly<Record<BlockReason, string>> = {
  interrupted: WORKTREE_INTERRUPTED,
  changes: WORKTREE_BLOCKED,
};

/**
 * Files in .git whose presence means a git operation is in progress. Each is
 * checked on its own and any one blocks; none is ever finished or aborted
 * by the server (review round 9).
 */
const OPERATION_MARKERS = [
  'rebase-merge',
  'rebase-apply',
  'MERGE_HEAD',
  'CHERRY_PICK_HEAD',
  'REVERT_HEAD',
  'sequencer',
] as const;

/**
 * The commit a sync is moving the branch to while it moves it (batch 10,
 * Q93): recorded before the work tree is switched and deleted once the
 * branch has moved. Startup recovery accepts its bytes like HEAD's, so a
 * checkout a kill left half switched is put back to HEAD.
 */
export const REPLAY_REF = 'refs/pocket/replay';

/** One plain sentence per cause, safe to show and log (never raw git output). */
export const CAUSE_MESSAGES: Readonly<Record<FailureCause, string>> = {
  rejected: 'The repository rejected the push.',
  authentication: 'The repository refused the deploy key.',
  network: 'The repository could not be reached over the network.',
  'repository unavailable': 'The repository is unavailable.',
  'read-only': 'Writes are disabled; local commits are kept.',
  unknown: 'Git failed for an unknown reason.',
};

/**
 * A sync or push refused because a note changed on both sides is not UTF-8
 * text: merged as text it would come back with U+FFFD (round 3, HA).
 */
export const REPLAY_NOT_UTF8 =
  'A note changed both here and on the repository is not UTF-8 text, so Pocket will not merge it. Nothing was changed; the local commits are kept.';

/** Thrown by rebaseOntoRemote before any reset: `path` does not round-trip as UTF-8. */
export class ReplayNotUtf8Error extends Error {
  constructor(readonly path: string) {
    super(`${path} is not UTF-8 text and cannot be merged`);
    this.name = 'ReplayNotUtf8Error';
  }
}

/** Classifies git's stderr from a fetch, push or clone. */
export function classifyFailure(stderr: string): FailureCause {
  if (/\[(?:remote )?rejected\]|non-fast-forward|fetch first|stale info/i.test(stderr))
    return 'rejected';
  if (
    /Permission denied|Authentication failed|publickey|Host key verification failed|could not read Username|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(
      stderr,
    )
  )
    return 'authentication';
  if (
    /git timed out|Could not resolve host|Connection (?:timed out|refused|reset|closed)|Network is unreachable|Operation timed out|early EOF|unable to access|No route to host/i.test(
      stderr,
    )
  )
    return 'network';
  if (
    /Repository not found|does not appear to be a git repository|not a git repository|No such file or directory|could not read from remote repository/i.test(
      stderr,
    )
  )
    return 'repository unavailable';
  return 'unknown';
}

/**
 * True when a failed push is worth a fetch, rebase and retry: a non-fast-forward
 * rejection, or a `[remote rejected]` caused by a concurrent push updating the
 * ref (lock or compare-and-swap failure). Other remote rejections (hooks,
 * protection rules) are final.
 */
export function isRetryablePushFailure(output: string): boolean {
  if (classifyFailure(output) !== 'rejected') return false;
  if (!/\[remote rejected\]/.test(output)) return true;
  return /cannot lock ref|failed to update ref|but expected/i.test(output);
}

/**
 * The status line `git push --porcelain` printed on stdout for the ref `dst`
 * (`<flag>\t<src>:<dst>\t<summary>`), or null when there is none. Remote hook
 * output goes to stderr with a `remote:` prefix and is never read here.
 */
export function porcelainRefStatus(
  stdout: string,
  dst: string,
): { flag: string; summary: string } | null {
  for (const line of stdout.split('\n')) {
    const m = /^([ +\-*!=])\t[^\t]*:([^\t]+)\t(.*)$/.exec(line.replace(/\r$/, ''));
    if (m?.[1] !== undefined && m[2] === dst) return { flag: m[1], summary: m[3] ?? '' };
  }
  return null;
}

/**
 * Whether a porcelain status line for the pushed ref proves the remote did
 * not take it (review U). Only two summaries do, each with its reason:
 * `[rejected] (<reason>)`, refused before sending (the remote branch moved:
 * retryable for non-fast-forward, fetch first and stale info), and
 * `[remote rejected] (<reason>)`, refused by the remote (retryable when the
 * ref was locked or could not be updated in a race). Anything else, even
 * with the `!` flag (`[remote failure] (remote failed to report status)`
 * when the report went missing, an unknown or cut-off summary), proves
 * nothing and returns null.
 */
export function definiteRefusal(
  status: { flag: string; summary: string } | null,
): { retryable: boolean } | null {
  if (status?.flag !== '!') return null;
  const m = /^\[(rejected|remote rejected)\] \((.+)\)$/.exec(status.summary);
  if (!m) return null;
  const [, kind, reason = ''] = m;
  if (kind === 'rejected') {
    return { retryable: /^(?:non-fast-forward|fetch first|stale info)$/.test(reason) };
  }
  return { retryable: /^(?:cannot lock ref|failed to update ref)/.test(reason) };
}

/** What the other side of a conflict looked like, for the conflict view. */
export interface ConflictInput {
  /** File path relative to the notes root. */
  path: string;
  /** Common ancestor text, or null when the file did not exist there. */
  base: string | null;
  /** The app user's text. */
  mine: string;
  /** The remote's current text, or null when the remote deleted the file. */
  theirs: string | null;
  baseRev: string | null;
  theirsRev: string;
  /** Subject and committer time of the last remote commit touching the file. */
  theirsSubject: string;
  theirsTime: string;
  device?: string | undefined;
  /**
   * The records this one replaces (a resolution overtaken, round 2 MB), newest
   * first: a device still naming one of them is led here.
   */
  replaces?: string[] | undefined;
}

/** How a resolution is written (round 2). */
export interface ResolveOptions {
  /** Restore mine: written only where nothing is at the commit's parent (ME). */
  restore?: boolean;
  /** The records a replacement conflict replaces, newest first (MB). */
  replaces?: string[];
}

/** A captured conflict as the conflict view reads it (batch 10). */
export interface StoredConflict {
  id: string;
  path: string;
  createdAt: string;
  base: string | null;
  mine: string;
  theirs: string | null;
  baseRev: string | null;
  theirsRev: string;
  theirsSubject: string;
  theirsTime: string;
  device?: string | undefined;
  /**
   * The records this one replaces (a resolution overtaken, round 2 MB), newest
   * first: a device still naming one of them is led here.
   */
  replaces?: string[] | undefined;
}

/**
 * Where conflicting versions go (task 2.4 stores them on disk), and where
 * the conflict view reads and, once the user chose, removes them (batch 10).
 */
export interface ConflictSink {
  capture(input: ConflictInput): Promise<string>;
  /** Ids of open conflicts, oldest first. */
  list(): Promise<string[]>;
  get(id: string): Promise<StoredConflict | null>;
  remove(id: string): Promise<void>;
}

/** Keeps conflicts in memory only (tests and the read-only app). */
export class MemoryConflictSink implements ConflictSink {
  readonly items: (ConflictInput & { id: string; createdAt: string })[] = [];
  private next = 0;
  async capture(input: ConflictInput): Promise<string> {
    const id = `c${++this.next}`;
    this.items.push({ ...input, id, createdAt: new Date().toISOString() });
    return id;
  }
  async list(): Promise<string[]> {
    return this.items.map((c) => c.id);
  }
  async get(id: string): Promise<StoredConflict | null> {
    return this.items.find((c) => c.id === id) ?? null;
  }
  async remove(id: string): Promise<void> {
    const i = this.items.findIndex((c) => c.id === id);
    if (i >= 0) this.items.splice(i, 1);
  }
}

export interface SyncError {
  cause: FailureCause;
  message: string;
  at: Date;
}

export type SaveResult =
  | ({ status: 'saved'; rev: string; changed: boolean } & OtherConflicts)
  | ({ status: 'not-synced'; rev: string; cause: FailureCause; message: string } & OtherConflicts)
  | ({ status: 'conflict'; conflictId: string; path: string } & OtherConflicts)
  /** The note's latest or base bytes do not round-trip as UTF-8: nothing written. */
  | ({ status: 'not-utf8'; path: string } & OtherConflicts);

/**
 * Conflicts captured by the pull that ran before the save (non-empty only): on
 * other notes, or an earlier capture of the saved note itself.
 */
export interface OtherConflicts {
  otherConflictIds?: string[];
}

/** One push's result; `thrown` when git could not be run at all (a create's push only). */
type PushOutcome = { ok: true } | { ok: false; retryable: boolean; cause: FailureCause };

/** A conflict captured while bringing the local branch on top of the remote. */
interface PulledConflict {
  id: string;
  path: string;
  /** Merge-base text and commit, for a later capture of the same note. */
  base: string | null;
  baseRev: string;
}

export type SyncResult =
  | { status: 'synced'; rev: string; changed: boolean }
  | { status: 'not-synced'; rev: string | null; cause: FailureCause; message: string }
  | { status: 'conflict'; conflictIds: string[]; rev: string };

/**
 * What a note creation came to (task 8.3). A create is all or nothing when it
 * is answered: only `created` wrote anything, and it is pushed; a create is
 * never left unpushed. `uncertain` alone cannot say which: the push failed
 * without a refusal git reported for the branch, and the remote was not
 * shown to have it. A throw (CreateNotSentError) means nothing was sent.
 * Every answer carries the conflicts its pulls recorded for earlier unpushed
 * saves, whether or not the create wrote anything.
 */
export type CreateResult =
  /**
   * The remote has the create, commit `rev`. The clone has fast-forwarded to
   * it, or could not and the repo has stopped (NotesRepo.halted): no more git
   * runs, and the server restarts to take it (review round 7).
   */
  (
    | { status: 'created'; rev: string }
    /** Every push was rejected (the remote kept moving): the create was dropped. */
    | { status: 'busy' }
    /** A file with that name (ignoring case) is already in the folder after the pull: `path` is it. */
    | { status: 'exists'; path: string }
    /** The clone's ignore rules exclude the new note's path: nothing written. */
    | { status: 'ignored'; path: string }
    /** The second file's edit cannot be applied to its latest text (task 8.4). */
    | { status: 'source-changed' }
    /**
     * The second file is not UTF-8 text at the read or the latest commit (its
     * bytes do not survive decoding): never rewritten, nothing written.
     */
    | { status: 'not-utf8'; path: string }
    /**
     * Nothing written: the first fetch failed (the duplicate check cannot see
     * the latest remote), or git reported the branch refused (`!`, not a
     * non-fast-forward) for the push.
     */
    | { status: 'unreachable'; cause: FailureCause; message: string }
    /**
     * The push failed without a refusal git reported for the branch (a time
     * limit, a lost connection, an unexpected exit, a thrown subprocess), and
     * the remote was not shown to have the commit: the check failed, or said
     * absent while the remote may still be taking it. If it lands, the next
     * sync brings it; the local branch never has it before then.
     */
    | { status: 'uncertain'; cause: FailureCause; message: string }
  ) &
    OtherConflicts;

/**
 * A second file changed in the creation's commit (task 8.4: the source note
 * whose `roam:` link becomes an id link). `edit` turns the file's text at
 * `baseRev` into the wanted text, or returns null when it cannot.
 */
export interface CreateAlso {
  path: string;
  baseRev: string;
  edit: (base: string) => string | null;
  /**
   * Checked on every attempt against the latest text and the merged result
   * that would be committed: false refuses the creation (`source-changed`).
   */
  check?: (current: string, merged: string) => boolean;
}

/**
 * A journal entry (task 9.1): a new topic at the end of the day, or text
 * under a topic the client saw in the day's text at `baseRev`.
 */
export type JournalEntry =
  | { kind: 'topic'; entry: TopicEntry }
  | {
      kind: 'under';
      target: TopicTarget;
      baseRev: string;
      text: string;
      /**
       * A queued entry's topic name (batch 11, offline-queue "Under-topic
       * target is gone"): when the topic cannot take the text as it would
       * have (gone, renamed, or its last lines changed elsewhere), the text is
       * appended as a new topic with this name instead of being refused.
       */
      fallback?: string;
    };

export interface JournalWrite {
  /** The day the device captured the entry on, `YYYY-MM-DD` (D12: never the server's). */
  dayId: string;
  /**
   * Another file the index knows with the date as its ID, when the day has no
   * file at `journal/<date>.org`: preferred when HEAD still has it with that
   * ID. Any other file of HEAD with that ID is found too (round 1, spec-3), so
   * a second file with the date's ID is never created.
   */
  byIdPath: string | null;
  entry: JournalEntry;
}

/**
 * What a journal write came to. `written` is pushed, like `created`;
 * every other answer wrote nothing, except `uncertain` (see CreateResult).
 */
export type JournalResult =
  | ({
      status: 'written';
      rev: string;
      path: string;
      id: string | null;
      created: boolean;
    } & OtherConflicts)
  /**
   * The topic is not in the latest text as the client saw it, or the remote
   * changed the lines around the insertion (the save flow's rule: overlapping
   * edits are never joined). Nothing written; the client keeps the text.
   */
  | ({ status: 'topic-changed' } & OtherConflicts)
  /**
   * A queued entry (batch 11) whose `Pocket-Queue-Id` the pulled history
   * already has (design D5, offline-queue "Crash after push"): nothing
   * appended again; `rev` is the commit that carries it.
   */
  | ({ status: 'already-applied'; rev: string } & OtherConflicts)
  /**
   * The day's file is not UTF-8 text (its bytes do not survive decoding):
   * never rewritten, nothing written (round 1, security-4).
   */
  | ({ status: 'not-utf8'; path: string } & OtherConflicts)
  | Exclude<CreateResult, { status: 'created' } | { status: 'source-changed' }>;

/**
 * What a conflict resolution came to (batch 10). `resolved` is pushed (or
 * wrote nothing because the note already holds the text); `conflict` is a new
 * conflict against a newer remote change, nothing written; the rest as for a
 * create (nothing written, or `uncertain`).
 */
export type ResolveResult =
  | ({ status: 'resolved'; rev: string; changed: boolean } & OtherConflicts)
  | ({ status: 'conflict'; conflictId: string; path: string } & OtherConflicts)
  | ({ status: 'not-utf8'; path: string } & OtherConflicts)
  | Exclude<
      CreateResult,
      | { status: 'created' }
      | { status: 'source-changed' }
      | { status: 'exists' }
      | { status: 'ignored' }
    >;

/**
 * Both sides of a link to a MOC (task 12.2): the files (the note, then the
 * MOC) and `plan`, which turns their texts into the wanted texts, or
 * refuses with a reason (the note already has this parent, or a file is no
 * longer the note the client chose: `changed`). It runs on the latest texts
 * on every attempt.
 */
export interface LinkWrite {
  paths: readonly [string, string];
  /** The commit the client read the note at: its edit is merged from there. */
  baseRev: string;
  plan: (
    texts: readonly [string, string],
  ) => readonly [string, string] | { refuse: 'already-linked' | 'changed' };
}

/**
 * What a link (or its undo) came to. `linked` and `undone` are pushed, like
 * `created`; every other answer wrote nothing, except `uncertain`.
 */
export type LinkResult =
  | ({ status: 'linked'; rev: string; paths: string[] } & OtherConflicts)
  | ({ status: 'undone'; rev: string; paths: string[] } & OtherConflicts)
  /** The note's file was removed by one pushed commit (`deleteNote`). */
  | ({ status: 'deleted'; rev: string; paths: string[] } & OtherConflicts)
  /** The note already has this parent: nothing written. */
  | ({ status: 'already-linked' } & OtherConflicts)
  /**
   * A file is gone, or changed elsewhere where the link writes (an
   * overlapping edit is never joined), or, for an undo, changed at all since
   * the link: nothing written.
   */
  | ({ status: 'changed' } & OtherConflicts)
  /** The commit to undo is not a link Pocket wrote, or not on the branch. */
  | ({ status: 'not-a-link' } & OtherConflicts)
  | ({ status: 'not-utf8'; path: string } & OtherConflicts)
  | Exclude<CreateResult, { status: 'created' | 'source-changed' | 'exists' | 'ignored' }>;

/**
 * What a move came to (`moveNote`). `moved` is pushed, like `created`; every
 * other answer wrote nothing, except `uncertain`.
 */
export type MoveResult =
  | ({ status: 'moved'; rev: string; from: string; to: string } & OtherConflicts)
  /** The note is already in that folder: nothing written, no commit. */
  | ({ status: 'unchanged'; rev: string; path: string } & OtherConflicts)
  /** The note's file is no longer at the path the index named (moved, renamed or deleted elsewhere). */
  | ({ status: 'changed' } & OtherConflicts)
  /** A conflict record names this file (open, or just made by the pull): it stays put. */
  | ({ status: 'conflicted'; conflictIds: string[] } & OtherConflicts)
  /** The destination folder is not in the notes at the latest commit (folders are never created). */
  | ({ status: 'no-folder'; folder: string } & OtherConflicts)
  /** A file with that name (ignoring case) is already in the destination: `path` is it. Never overwritten. */
  | ({ status: 'exists'; path: string } & OtherConflicts)
  /** The clone's ignore rules exclude the destination path: nothing written. */
  | ({ status: 'ignored'; path: string } & OtherConflicts)
  | Exclude<
      CreateResult,
      { status: 'created' | 'source-changed' | 'exists' | 'ignored' | 'not-utf8' }
    >;

export interface SaveOptions extends CommitTrailers {
  /** Commit the client edited from; a newer remote text is merged three-way (task 2.4). */
  baseRev?: string | undefined;
}

export interface NotesRepoOptions {
  /** Working directory of the clone (e.g. /data/notes). */
  dir: string;
  remote: string;
  branch: string;
  author: { name: string; email: string };
  /** GIT_SSH_COMMAND for the deploy key; omitted for read-only or local remotes. */
  sshCommand?: string | undefined;
  conflicts?: ConflictSink;
  /**
   * False in read-only mode (writes disabled): local commits are never
   * rebased or pushed, and save() refuses. Default true.
   */
  canPush?: boolean;
  /** Time limit for one fetch, push or clone, in ms (default 120000). */
  networkTimeoutMs?: number;
  /** Extra fetch, rebase and push rounds after a rejected push (spec: 3). */
  pushRetries?: number;
  now?: () => Date;
  /** Test hooks. */
  hooks?: {
    beforePush?: (attempt: number) => Promise<void>;
    /**
     * Between the steps of moving the branch to a rebuilt commit (batch 10,
     * Q93): after the rebuild (replay ref written), after the work tree was
     * switched, after the branch ref moved. A test throws to stand for a kill.
     */
    syncStep?: (step: 'rebuilt' | 'worktree' | 'moved') => Promise<void>;
  };
}

/** One file of a commit built beside the branch: written as `text`, or removed (`remove`). */
interface CommitFile {
  path: string;
  text: string;
  remove?: true;
  /** The file is `renameFrom`'s blob (its exact bytes, no decoding) at a new path; `renameFrom` is removed. */
  renameFrom?: string;
}

/** The conflicts a result carries, as a spreadable object. */
function othersOf(r: OtherConflicts): OtherConflicts {
  return r.otherConflictIds ? { otherConflictIds: r.otherConflictIds } : {};
}

export class GitError extends Error {
  constructor(
    readonly command: string,
    readonly result: GitResult,
  ) {
    super(`git ${command} failed with exit code ${result.code}`);
    this.name = 'GitError';
  }
  get failure(): FailureCause {
    return classifyFailure(this.result.stderr);
  }
}

/** A create failed before its push was sent: nothing was written. `cause` is the error. */
export class CreateNotSentError extends Error {
  constructor(override readonly cause: unknown) {
    super('the create failed before anything was sent');
    this.name = 'CreateNotSentError';
  }
}

/**
 * The repo has stopped (review round 7): a confirmed create could not be
 * fast-forwarded into the clone, so no more git runs until the process
 * restarts and the startup pull takes it.
 */
export class RestartingError extends Error {
  constructor() {
    super('the server is restarting');
    this.name = 'RestartingError';
  }
}

/**
 * The checkout holds changes no commit has, or an interrupted git operation:
 * writes are refused (review rounds 7 and 9).
 */
export class WorktreeBlockedError extends Error {
  constructor(readonly reason: BlockReason = 'changes') {
    super(
      reason === 'interrupted'
        ? 'a git operation was interrupted in the notes checkout'
        : 'the notes checkout has changes in no commit',
    );
    this.name = 'WorktreeBlockedError';
  }
}

/**
 * One inventoried path (settleWorktreeHeld): its staged blob (`unmerged`
 * with a conflict stage) and the raw hash of its file (`other` when not a
 * regular file); null when absent.
 */
interface WorktreeEntry {
  staged: string | null;
  work: string | null;
}

/** Local fast-forward attempts right after a confirmed create. */
const TAKE_ATTEMPTS = 3;

/**
 * Runs a create's preparation: any error but a PathError or SaveError (a bad
 * request) becomes a CreateNotSentError, since nothing was sent yet.
 */
async function notSent<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof PathError || err instanceof SaveError) throw err;
    throw new CreateNotSentError(err);
  }
}

/** The answer for a push git reported refused for the branch: nothing written. */
function refusedAnswer(retryable: boolean, others: OtherConflicts): CreateResult {
  return retryable
    ? { status: 'busy', ...others }
    : { status: 'unreachable', cause: 'rejected', message: CAUSE_MESSAGES.rejected, ...others };
}

/** A save request that cannot be applied (bad or unknown base revision). */
export class SaveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SaveError';
  }
}

/**
 * The clone's `.gitattributes` (a clean filter, `ident`, an end-of-line rule)
 * would change the bytes of the text on commit: nothing is written, rather
 * than a blob other than the text, or a checkout that never matches HEAD.
 */
export const FILTERED_BYTES =
  "The notes repository's .gitattributes would change this file's bytes when committed. Nothing was written.";

export class PathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PathError';
  }
}

/** Accepts only a plain relative `.org` path inside the clone (no `..`, no `.git`). */
/** True when `path` passes assertNotePath. */
function isNotePath(path: string): boolean {
  try {
    assertNotePath(path);
    return true;
  } catch {
    return false;
  }
}

export function assertNotePath(path: string): void {
  const parts = path.split('/');
  if (
    path === '' ||
    path.includes('\\') ||
    path.includes('\0') ||
    path.startsWith('/') ||
    /^[A-Za-z]:/.test(path) ||
    !path.endsWith('.org') ||
    parts.some((p) => p === '' || p === '.' || p === '..' || p.toLowerCase() === '.git')
  ) {
    throw new PathError('not a note path inside the repository');
  }
}

/**
 * The destination of a move: `folder` ('' is the notes root; one trailing
 * slash is allowed) and the note's file name under it. Throws PathError for
 * a folder that is not a plain relative directory of the notes: absolute,
 * backslashes, empty, `.` or `..` segments, `.git` or any hidden directory
 * (the indexer skips them), so a note is never moved out of sight.
 */
export function moveDestination(path: string, folder: string): { folder: string; path: string } {
  const clean = folder.endsWith('/') ? folder.slice(0, -1) : folder;
  if (
    clean !== '' &&
    (clean.includes('\\') ||
      clean.includes('\0') ||
      clean.startsWith('/') ||
      clean.split('/').some((p) => p === '' || p === '.' || p === '..' || !isIndexableDirName(p)))
  ) {
    throw new PathError('not a folder inside the notes');
  }
  const name = path.slice(path.lastIndexOf('/') + 1);
  const to = clean === '' ? name : `${clean}/${name}`;
  assertNotePath(to);
  return { folder: clean, path: to };
}

const NETWORK_COMMANDS = new Set(['fetch', 'push', 'clone']);

async function lstatOrNull(path: string): Promise<Stats | null> {
  try {
    return await lstat(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export class NotesRepo {
  readonly dir: string;
  readonly branch: string;
  private readonly remote: string;
  private readonly author: { name: string; email: string };
  private readonly sshCommand: string | undefined;
  /** Captured conflicts (read and removed by the conflict routes, batch 10). */
  readonly conflicts: ConflictSink;
  readonly canPush: boolean;
  private readonly pushRetries: number;
  private readonly networkTimeoutMs: number;
  private readonly now: () => Date;
  private readonly hooks: NonNullable<NotesRepoOptions['hooks']>;
  private readonly queue = new SerialQueue();

  lastPullAt: Date | null = null;
  lastPushAt: Date | null = null;
  lastError: SyncError | null = null;
  /** A confirmed create could not be fast-forwarded: no more git runs (review round 7). */
  private stopped = false;
  /**
   * The last work-tree check found changes no commit has, or an interrupted
   * git operation (review rounds 7 and 9); null when the checkout matched HEAD.
   */
  private blockedBy: BlockReason | null = null;
  /** A pull (or the first clone) succeeded and no later fetch proved divergence (review rounds 8, 10). */
  private pulledOnce = false;
  /** Divergences a fetch proved so far (review round 11). */
  private divergences = 0;
  /** The git directory `rev-parse --absolute-git-dir` named, once resolved (review round 10). */
  private gitDirPath: string | null = null;

  constructor(o: NotesRepoOptions) {
    this.dir = o.dir;
    this.remote = o.remote;
    this.branch = o.branch;
    this.author = o.author;
    this.sshCommand = o.sshCommand;
    this.conflicts = o.conflicts ?? new MemoryConflictSink();
    this.canPush = o.canPush ?? true;
    this.pushRetries = o.pushRetries ?? 3;
    this.networkTimeoutMs = o.networkTimeoutMs ?? 120_000;
    this.now = o.now ?? (() => new Date());
    this.hooks = o.hooks ?? {};
  }

  /**
   * True once a confirmed create could not be fast-forwarded into the clone:
   * every git command refuses (RestartingError) and the server must restart.
   */
  get halted(): boolean {
    return this.stopped;
  }

  /**
   * True once a pull, or the first clone, succeeded since this repo was made:
   * until then the clone may lack a create the remote confirmed before a
   * restart, and /healthz answers 503 (review round 8). False again once a
   * later read-only fetch proves the clone diverged (review round 10).
   */
  get pulled(): boolean {
    return this.pulledOnce;
  }

  /**
   * How many times a fetch proved divergence (review round 11): readiness
   * needs a refresh that read this same count, so a refresh from before the
   * last divergence never counts once the clone is pulled again.
   */
  get divergenceGeneration(): number {
    return this.divergences;
  }

  /** Bookkeeping for a successful pull. */
  private pulledNow(): void {
    this.lastPullAt = this.now();
    this.pulledOnce = true;
  }

  /** True when the last work-tree check kept changes no commit has (writes refused). */
  get worktreeBlocked(): boolean {
    return this.blockedBy !== null;
  }

  /** Why the checkout is blocked, or null (review round 9). */
  get blockReason(): BlockReason | null {
    return this.blockedBy;
  }

  /** The git queue, refusing every task that starts after the repo stopped. */
  private run<T>(fn: () => Promise<T>): Promise<T> {
    return this.queue.run(() => (this.stopped ? Promise.reject(new RestartingError()) : fn()));
  }

  private get remoteRef(): string {
    return `origin/${this.branch}`;
  }

  private identityEnv(): Record<string, string> {
    return {
      GIT_AUTHOR_NAME: this.author.name,
      GIT_AUTHOR_EMAIL: this.author.email,
      GIT_COMMITTER_NAME: this.author.name,
      GIT_COMMITTER_EMAIL: this.author.email,
    };
  }

  /**
   * Runs git in the clone. Every command the repo issues passes through here,
   * so none runs once the repo has stopped.
   */
  protected git(
    args: readonly string[],
    input?: string,
    cwd = this.dir,
    env?: Record<string, string>,
  ): Promise<GitResult> {
    if (this.stopped) return Promise.reject(new RestartingError());
    return runGit(args, {
      cwd,
      sshCommand: this.sshCommand,
      extra: { ...this.identityEnv(), ...env },
      ...(input === undefined ? {} : { input }),
      // Only commands that talk to the remote can stall on the network.
      ...(NETWORK_COMMANDS.has(args[0] ?? '') ? { timeoutMs: this.networkTimeoutMs } : {}),
    });
  }

  private async gitOk(
    args: readonly string[],
    input?: string,
    env?: Record<string, string>,
  ): Promise<string> {
    const r = await this.git(args, input, this.dir, env);
    if (r.code !== 0) throw new GitError(args[0] ?? '', r);
    return r.stdout;
  }

  private fail(cause: FailureCause, message = CAUSE_MESSAGES[cause]): SyncError {
    this.lastError = { cause, message, at: this.now() };
    return this.lastError;
  }

  /** rebaseOntoRemote, with a non-UTF-8 refusal (HA) as a SyncError instead of a throw. */
  private async rebaseOrRefuse(
    checkedAhead?: number,
  ): Promise<{ conflicts: PulledConflict[]; refused: SyncError | null }> {
    try {
      return { ...(await this.rebaseOntoRemote(checkedAhead)), refused: null };
    } catch (err) {
      if (!(err instanceof ReplayNotUtf8Error)) throw err;
      return { conflicts: [], refused: this.fail('unknown', REPLAY_NOT_UTF8) };
    }
  }

  /** True when the clone exists (has a `.git` directory). */
  get cloned(): boolean {
    return existsSync(join(this.dir, '.git'));
  }

  /**
   * Clones the remote into `dir` when it is not a clone yet (first start).
   * On later starts, settles what a crash left (settleWorktreeHeld: an
   * interrupted git operation is never aborted, it blocks). Safe to call on
   * every start.
   */
  ensureClone(): Promise<void> {
    return this.run(async () => {
      if (this.cloned) {
        // A create's temporary index left by a crash or a failed removal is
        // no ref and never pushed; it only takes space (review T).
        for (const name of await readdir(join(this.dir, '.git')).catch(() => [] as string[])) {
          if (/^pocket-create-[0-9a-f]+\.index$/.test(name)) {
            await rm(join(this.dir, '.git', name), { force: true }).catch(() => undefined);
          }
        }
        // An interrupted git operation (a rebase, a fast-forward that stopped
        // at the branch ref) may have left the work tree ahead of HEAD.
        await this.settleWorktreeHeld();
        return;
      }
      // Something other than an empty directory is in the way: fail before
      // downloading anything (git clone itself refused this case up front).
      if (
        existsSync(this.dir) &&
        (!(await lstat(this.dir)).isDirectory() || (await readdir(this.dir)).length > 0)
      ) {
        this.fail('repository unavailable');
        throw new GitError('clone', {
          code: 128,
          stdout: '',
          stderr: 'fatal: the notes directory is not empty and not a git repository',
        });
      }
      // Clone into a temporary sibling and move it into place only on success:
      // a clone killed by the time limit leaves a partial .git behind, which
      // would otherwise count as cloned forever.
      const parent = dirname(this.dir);
      await mkdir(parent, { recursive: true });
      const tmp = `${this.dir}.clone-${randomBytes(6).toString('hex')}`;
      try {
        const r = await this.git(
          [
            'clone',
            '--no-tags',
            '--single-branch',
            '--branch',
            this.branch,
            '--',
            this.remote,
            tmp,
          ],
          undefined,
          parent,
        );
        if (r.code !== 0) {
          this.fail(classifyFailure(r.stderr));
          throw new GitError('clone', r);
        }
        // An empty directory in the way (e.g. created by hand) is replaced;
        // rmdir refuses a non-empty one, and so does rename.
        if (existsSync(this.dir)) await rmdir(this.dir);
        await rename(tmp, this.dir);
      } catch (err) {
        // A cleanup failure (e.g. EBUSY on Windows) must not replace the cause.
        await rm(tmp, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
        throw err;
      }
      this.pulledNow();
    });
  }

  /** Current local HEAD commit. */
  async head(): Promise<string> {
    return (await this.gitOk(['rev-parse', '--verify', 'HEAD'])).trim();
  }

  /** The remote-tracking commit (`origin/<branch>`), or null. Unqueued read. */
  async remoteHead(): Promise<string | null> {
    const r = await this.git(['rev-parse', '--verify', '--quiet', this.remoteRef]);
    return r.code === 0 ? r.stdout.trim() : null;
  }

  /**
   * The commits not yet pushed, oldest first, each with its subject, time and
   * the files it changed (batch 10: the Not synced detail). Unqueued read;
   * an error gives null.
   */
  async unpushedCommits(): Promise<
    { rev: string; subject: string; time: string; files: string[] }[] | null
  > {
    try {
      const list = await this.gitOk(['rev-list', '--reverse', `${this.remoteRef}..HEAD`]);
      const out = [];
      for (const rev of list.split('\n').filter(Boolean)) {
        const meta = await this.gitOk(['log', '-1', '--format=%s%x00%cI', rev]);
        const [subject = '', time = ''] = meta.trim().split('\0');
        const names = await this.gitOk([
          'diff-tree',
          '--no-commit-id',
          '--name-only',
          '--no-renames',
          '-r',
          '-z',
          '--root',
          rev,
        ]);
        out.push({ rev, subject, time, files: names.split('\0').filter(Boolean) });
      }
      return out;
    } catch {
      return null;
    }
  }

  /** Commits on the local branch not yet on the remote branch. */
  async unpushedCount(): Promise<number> {
    const r = await this.git(['rev-list', '--count', `${this.remoteRef}..HEAD`]);
    return r.code === 0 ? Number(r.stdout.trim()) : 0;
  }

  /**
   * Text of `path` at `rev` from the blob's raw bytes, or null when it does
   * not exist there, or `'not-utf8'` when the bytes do not round-trip as
   * UTF-8 (a decoded text written back would change them).
   */
  private async readUtf8At(rev: string, path: string): Promise<string | null | 'not-utf8'> {
    const r = await this.git(['cat-file', 'blob', `${rev}:${path}`]);
    if (r.code !== 0) return null;
    const raw = r.raw ?? Buffer.from(r.stdout, 'utf8');
    const text = raw.toString('utf8');
    return Buffer.from(text, 'utf8').equals(raw) ? text : 'not-utf8';
  }

  /**
   * The commit of HEAD's history whose message carries the trailer
   * `Pocket-Queue-Id: <id>` (batch 11, design D5), or null. The whole history
   * of HEAD is searched (git stops at the first match; ids are random UUIDs,
   * so an old commit can never match by chance), and a match is accepted only
   * when its final trailer block really holds that exact id.
   */
  private async queueEntryCommit(id: string): Promise<string | null> {
    if (!QUEUE_ID.test(id)) return null;
    const out = await this.gitOk([
      'log',
      '-E',
      `--grep=^Pocket-Queue-Id: ${id}$`,
      '--format=%H',
      'HEAD',
    ]);
    for (const sha of out.split('\n').filter((l) => /^[0-9a-f]{40,64}$/u.test(l))) {
      const message = await this.gitOk(['log', '-1', '--format=%B', sha]);
      if (finalTrailers(message)?.get('Pocket-Queue-Id')?.includes(id)) return sha;
    }
    return null;
  }

  /**
   * The files of HEAD (other than `except`) whose file-level ID is `id`, in
   * path order. Every tracked file the indexer would read (filesAt, no
   * filters, no binary heuristics: `-diff` or `binary` attributes change
   * nothing) is parsed by the indexer's rule (fileIdOf: `:ID:` and `:ID+:`),
   * on its text before the first heading line, where a file-level drawer
   * must sit (review round 2, GF).
   */
  private async filesWithIdAtHead(id: string, except: string): Promise<string[]> {
    const indexable = (paths: string[]) =>
      paths.filter((p) => {
        if (p === except) return false;
        const parts = p.split('/');
        return isIndexableFileName(parts.pop() ?? '') && parts.every(isIndexableDirName);
      });
    const found: string[] = [];
    for (const f of await this.filesAt('HEAD', indexable)) {
      const text = UTF8.decode(f.bytes);
      const heading = /(?:^|\n)\*+ /.exec(text);
      if (fileIdOf(heading ? text.slice(0, heading.index) : text) === id) found.push(f.path);
    }
    return found.sort();
  }

  /** True when `rev` has an entry at `path`; any git error throws. Unqueued read. */
  async existsAt(rev: string, path: string): Promise<boolean> {
    return (await this.gitOk(['ls-tree', '--name-only', rev, '--', path])).trim() !== '';
  }

  /**
   * The folders of the notes at `rev` a note can be moved into: every
   * directory that holds a committed file, with all its parents, outside
   * hidden directories (`.git` and the like), sorted. The root is `''` and is
   * not listed. An empty directory is not in git, so it is not here.
   */
  async foldersAt(rev: string): Promise<string[]> {
    const dirs = new Set<string>();
    for (const path of (await this.treeOf(rev)).keys()) {
      const parts = path.split('/');
      parts.pop();
      if (!parts.every(isIndexableDirName)) continue;
      for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
    }
    return [...dirs].sort();
  }

  /** Text of `path` at `rev`, or null when it does not exist there. */
  async readAt(rev: string, path: string): Promise<string | null> {
    const r = await this.git(['cat-file', 'blob', `${rev}:${path}`]);
    return r.code === 0 ? r.stdout : null;
  }

  /**
   * The regular files committed in `rev` whose paths `keep` accepts, with
   * their committed bytes (no filters), in `keep`'s order of paths: one
   * `ls-tree` and one `cat-file --batch`, never the work tree (review round
   * 8). Untracked, ignored and uncommitted files are never read. Any git
   * error throws.
   */
  async filesAt(
    rev: string,
    keep: (paths: string[]) => string[],
  ): Promise<{ path: string; bytes: Buffer }[]> {
    const oids = new Map<string, string>();
    for (const [path, blob] of await this.treeOf(rev)) {
      if (blob.mode === '100644' || blob.mode === '100755') oids.set(path, blob.oid);
    }
    const paths = keep([...oids.keys()]);
    if (paths.length === 0) return [];
    const r = await this.git(
      ['cat-file', '--batch'],
      `${paths.map((p) => oids.get(p)).join('\n')}\n`,
    );
    if (r.code !== 0 || !r.raw) throw new GitError('cat-file', r);
    const out: { path: string; bytes: Buffer }[] = [];
    let at = 0;
    for (const path of paths) {
      const eol = r.raw.indexOf(0x0a, at);
      const header = /^([0-9a-f]+) blob (\d+)$/.exec(r.raw.toString('utf8', at, eol));
      if (eol < 0 || header?.[1] !== oids.get(path)) throw new GitError('cat-file', r);
      const size = Number(header?.[2]);
      out.push({ path, bytes: r.raw.subarray(eol + 1, eol + 1 + size) });
      at = eol + 1 + size + 1; // the blob, then a newline
    }
    return out;
  }

  /**
   * Fetch, then bring the local branch on top of the remote and push anything
   * unpushed. While the checkout is blocked nothing runs (not even the fetch)
   * unless `retryBlocked`: only an explicit POST /api/sync tries recovery
   * again in the same process (review round 9).
   */
  sync(opts: { retryBlocked?: boolean; push?: boolean } = {}): Promise<SyncResult> {
    return this.run(() => this.syncLocked(opts.retryBlocked ?? false, opts.push ?? true));
  }

  /**
   * Saves `text` to `path` (relative to the notes root) as one commit and pushes
   * it as a fast-forward. Queued behind any running git operation.
   */
  save(path: string, text: string, opts: SaveOptions = {}): Promise<SaveResult> {
    if (!this.canPush) return Promise.reject(new SaveError('writes are disabled'));
    assertNotePath(path);
    return this.run(() => this.saveLocked(path, text, opts));
  }

  /**
   * Creates the note `path` with `text` as one commit (task 8.3), on the same
   * queue and with the same fetch, rebase and fast-forward push as a save. The
   * duplicate check runs after the pull, so a file created elsewhere since the
   * last index is still refused; a failed fetch creates nothing. With `also`,
   * a second file's edit goes into the same commit, merged three-way against
   * its latest text; overlapping changes refuse the whole creation.
   */
  create(
    path: string,
    text: string,
    opts: CommitTrailers & { also?: CreateAlso } = {},
  ): Promise<CreateResult> {
    if (!this.canPush) return Promise.reject(new SaveError('writes are disabled'));
    assertNotePath(path);
    if (opts.also) {
      assertNotePath(opts.also.path);
      if (opts.also.path === path)
        throw new PathError('the new note and the edited note are one file');
    }
    return this.run(() => this.createLocked(path, text, opts));
  }

  /**
   * Adds a journal entry (task 9.1) through the create path's machinery
   * (commitBeside): pull first, one `#pocket:` commit touching only the
   * day's file, built beside the branch and moved forward only on a
   * confirmed push, the same queue, retries, refusals and stop.
   *
   * The day's file is `journal/<date>.org` at the latest HEAD, else
   * `byIdPath` when HEAD still has it with the date as ID; when neither
   * exists, a new topic creates `journal/<date>.org`. A new topic goes at the
   * end of the latest text. Text under a topic is placed in the text the
   * client saw (`baseRev`) and merged three-way into the latest text, and
   * the result must equal placing it under the same topic of the latest text
   * directly; anything else (the topic gone or renamed, its last lines
   * changed) is `topic-changed`: nothing written.
   */
  journal(write: JournalWrite, opts: CommitTrailers = {}): Promise<JournalResult> {
    if (!this.canPush) return Promise.reject(new SaveError('writes are disabled'));
    const path = journalPath(write.dayId);
    if (write.byIdPath !== null) assertNotePath(write.byIdPath);
    return this.run(() => this.journalLocked(path, write, opts));
  }

  private async journalLocked(
    path: string,
    write: JournalWrite,
    opts: CommitTrailers,
  ): Promise<JournalResult> {
    if (!this.cloned) throw new PathError('the notes clone is missing');
    if (this.blockedBy) throw new WorktreeBlockedError(this.blockedBy);
    const { entry, dayId } = write;
    if (entry.kind === 'under') await notSent(() => this.assertKnownCommit(entry.baseRev));
    let written: { path: string; text: string; created: boolean } | null = null;
    const res = await this.commitBeside<JournalResult>(async (pulled, others) => {
      written = null;
      const changed = (): { result: JournalResult } => ({
        result: { status: 'topic-changed', ...others() },
      });
      const notUtf8 = (at: string): { result: JournalResult } => ({
        result: { status: 'not-utf8', path: at, ...others() },
      });
      // A replay of a queued entry already in the pulled history (a crash or
      // a lost answer after the push): nothing appended again (design D5).
      if (opts.queueId !== undefined) {
        const applied = await this.queueEntryCommit(opts.queueId);
        if (applied !== null) {
          return { result: { status: 'already-applied', rev: applied, ...others() } };
        }
      }
      // A queued subtopic whose topic cannot take it: a new topic named after it.
      const fallbackTo = (at: string, day: string | null) => {
        if (entry.kind !== 'under' || entry.fallback === undefined) return null;
        const t = appendFallbackTopic(day, dayId, entry.fallback, entry.text);
        if (t === null) return null;
        written = { path: at, text: t, created: day === null };
        return { files: [{ path: at, text: t }] };
      };
      // The day's file at the latest HEAD (pulled on this attempt): its path,
      // else a file with the date as ID (the index's, else any: never a second
      // file with that ID, even when one moved since the index was built).
      let file = path;
      let current = await this.readUtf8At('HEAD', path);
      if (current === null) {
        const byId = await this.filesWithIdAtHead(dayId, path);
        const found =
          write.byIdPath !== null && byId.includes(write.byIdPath) ? write.byIdPath : byId[0];
        if (found !== undefined) {
          file = found;
          current = await this.readUtf8At('HEAD', found);
        }
      }
      // Bytes a decoded text would not give back: never rewritten.
      if (current === 'not-utf8') return notUtf8(file);
      if (current === null) {
        // Only a new topic (or a queued subtopic's fallback topic) creates
        // the day, and never over a case variant.
        if (entry.kind === 'under' && entry.fallback === undefined) return changed();
        const existing = await this.existingAtHead(path);
        if (existing !== null) return { result: { status: 'exists', path: existing, ...others() } };
        if (await this.ignored(path)) return { result: { status: 'ignored', path, ...others() } };
        if (entry.kind === 'under') return fallbackTo(path, null) ?? changed();
        written = { path, text: newJournalText(dayId, entry.entry), created: true };
        return { files: [{ path, text: written.text }] };
      }
      // An unpushed save of this day that conflicted upstream: never written over.
      if (pulled.some((c) => c.path === file)) return changed();
      let text: string;
      if (entry.kind === 'topic') {
        text = appendTopic(current, entry.entry);
      } else {
        const base = await this.readUtf8At(entry.baseRev, file);
        if (base === 'not-utf8') return notUtf8(file);
        if (base === null) return fallbackTo(file, current) ?? changed();
        const mine = appendUnderTopic(base, entry.target, entry.text);
        if (mine === null) return fallbackTo(file, current) ?? changed();
        if (current === base) {
          text = mine;
        } else {
          const at = relocateTopic(base, current, entry.target);
          const direct = at ? appendUnderTopic(current, at, entry.text) : null;
          // A queued subtopic (batch 11) whose topic's subtree only gained
          // whole lines at its end since it was typed (batch 11.1, design
          // decision 7, AC8): its place is the same, whatever else changed
          // (a topic added after it, often this device's own earlier queued
          // one; another writer's append to the same topic). Placed
          // directly; never merged. Any other change to the subtree (a
          // rewrite, a reorder) still takes the fallback below.
          const baseSubtree = topicSubtree(base, entry.target);
          const currentSubtree = at ? topicSubtree(current, at) : null;
          const appendOnly =
            entry.fallback !== undefined &&
            at !== null &&
            direct !== null &&
            baseSubtree !== null &&
            currentSubtree !== null &&
            isPureAppend(baseSubtree, currentSubtree);
          const merged = appendOnly ? direct : await this.mergeText(base, mine, current);
          // Never joined with a change at the same place: refused, or for a
          // queued entry appended as a new topic at the end (batch 11).
          if (direct === null || merged === null || merged !== direct) {
            return fallbackTo(file, current) ?? changed();
          }
          text = merged;
        }
      }
      written = { path: file, text, created: false };
      return { files: [{ path: file, text }] };
    }, opts);
    if (res.status === 'created') {
      const w = written as { path: string; text: string; created: boolean } | null;
      if (!w) throw new Error('journal write without a file');
      const others = res.otherConflictIds ? { otherConflictIds: res.otherConflictIds } : {};
      return {
        status: 'written',
        rev: res.rev,
        path: w.path,
        id: fileIdOf(w.text),
        created: w.created,
        ...others,
      };
    }
    if (res.status === 'source-changed')
      return {
        status: 'topic-changed',
        ...(res.otherConflictIds ? { otherConflictIds: res.otherConflictIds } : {}),
      };
    return res;
  }

  /**
   * A conflict resolution (batch 10, task 10.2): commits `text` as the note
   * at `path` on top of the latest remote, as one `#pocket:` commit built
   * beside the branch and pushed fast-forward (the create path's
   * machinery: never on the branch before the remote has it). `theirsRev` is
   * the commit whose text the user resolved against. When the note changed
   * again since then, or an unpushed save of it conflicted on this pull, the
   * answer is a new conflict (captured; nothing written), never a merge, not
   * even of a disjoint change. Text equal to the latest note writes nothing.
   */
  resolve(
    path: string,
    text: string,
    theirsRev: string,
    opts: CommitTrailers = {},
    how: ResolveOptions = {},
  ): Promise<ResolveResult> {
    if (!this.canPush) return Promise.reject(new SaveError('writes are disabled'));
    assertNotePath(path);
    return this.run(async () => {
      if (!this.cloned) throw new PathError('the notes clone is missing');
      if (this.blockedBy) throw new WorktreeBlockedError(this.blockedBy);
      await notSent(() => this.assertKnownCommit(theirsRev));
      const res = await this.commitBeside<ResolveResult>(async (pulled, others) => {
        const current = await this.readUtf8At('HEAD', path);
        const theirs = await this.readUtf8At(theirsRev, path);
        if (current === 'not-utf8' || theirs === 'not-utf8') {
          return { result: { status: 'not-utf8', path, ...others() } };
        }
        if (current === text && !pulled.some((c) => c.path === path)) {
          return {
            result: { status: 'resolved', rev: await this.head(), changed: false, ...others() },
          };
        }
        // Restoring a note the other side deleted (round 1, JC): written only
        // where nothing is now (no file in another case, no symlink or file
        // on the way, not ignored); anything else is Conflict again. A
        // restore checks this on every attempt against the commit's parent,
        // whatever revision the caller named (round 2, ME): a note there now
        // is Conflict, never overwritten.
        const occupied =
          (how.restore === true && current !== null) ||
          (current === null &&
            ((await this.existingAtHead(path)) !== null ||
              (await this.blockedAt('HEAD', path)) ||
              (await this.ignored(path))));
        const changed = how.restore !== true && current !== theirs;
        if (changed || occupied || pulled.some((c) => c.path === path)) {
          const head = await this.head();
          const last = await this.lastCommitTouching(head, path);
          const conflictId = await this.conflicts.capture({
            path,
            base: theirs,
            mine: text,
            theirs: current,
            baseRev: theirsRev,
            theirsRev: head,
            theirsSubject: last.subject,
            theirsTime: last.time,
            device: opts.device,
            ...(how.replaces?.length ? { replaces: how.replaces } : {}),
          });
          return { result: { status: 'conflict', conflictId, path, ...others() } };
        }
        return { files: [{ path, text }] };
      }, opts);
      if (res.status === 'created') {
        return {
          status: 'resolved',
          rev: res.rev,
          changed: true,
          ...(res.otherConflictIds ? { otherConflictIds: res.otherConflictIds } : {}),
        };
      }
      if (res.status === 'source-changed' || res.status === 'exists' || res.status === 'ignored') {
        throw new Error(`unexpected resolve answer ${res.status}`);
      }
      return res;
    });
  }

  /**
   * Links a note to a MOC (task 12.2): both files in one commit, through the
   * create path's machinery (commitBeside: pull first, built beside the
   * branch, moved forward only on a confirmed push, the same queue, retries,
   * refusals and stop). Either both files change or neither does.
   *
   * Each file's wanted text is planned on its latest text. Where the latest
   * text differs from the one the client read (`baseRev`), the plan made on
   * the read text is merged three-way into the latest one, and the two must
   * agree: anything else (an overlapping edit) is `changed`, nothing
   * written. A file the plan leaves as it is stays out of the commit.
   */
  link(write: LinkWrite, opts: CommitTrailers = {}): Promise<LinkResult> {
    if (!this.canPush) return Promise.reject(new SaveError('writes are disabled'));
    for (const p of write.paths) assertNotePath(p);
    if (write.paths[0] === write.paths[1]) throw new PathError('a note cannot be its own MOC');
    return this.run(() =>
      this.linkLocked(write, { ...opts, action: 'link', linkPaths: write.paths }),
    );
  }

  /**
   * Undoes the link commit `rev` (task 12.2): a new commit that puts back
   * both files' exact bytes from before it. Refused (`changed`) when either
   * file is not byte for byte what the link wrote (an edit since is never
   * merged with the undo), and (`not-a-link`) unless `rev` is a link
   * commit Pocket made that the branch contains.
   */
  undoLink(rev: string, opts: CommitTrailers = {}): Promise<LinkResult> {
    if (!this.canPush) return Promise.reject(new SaveError('writes are disabled'));
    return this.run(() => this.undoLinkLocked(rev, { ...opts, action: 'undo-link' }));
  }

  /**
   * Deletes the note file `path` as one pushed commit (`#pocket: DELETE`), by
   * the create path's machinery. `baseRev` is the commit the user saw: the
   * file must be byte for byte the same at HEAD after the pull, else the
   * answer is `changed` and nothing is written (an edit nobody saw is never
   * deleted). A file already gone is `changed` too.
   */
  deleteNote(path: string, opts: CommitTrailers & { baseRev: string }): Promise<LinkResult> {
    if (!this.canPush) return Promise.reject(new SaveError('writes are disabled'));
    assertNotePath(path);
    return this.run(() => this.deleteNoteLocked(path, opts));
  }

  private async deleteNoteLocked(
    path: string,
    opts: CommitTrailers & { baseRev: string },
  ): Promise<LinkResult> {
    if (!this.cloned) throw new PathError('the notes clone is missing');
    if (this.blockedBy) throw new WorktreeBlockedError(this.blockedBy);
    const { baseRev, ...trailers } = opts;
    await notSent(() => this.assertKnownCommit(baseRev));
    const blobAt = async (rev: string): Promise<string | null> => {
      const r = await this.git(['rev-parse', '--verify', '--quiet', `${rev}:${path}`]);
      return r.code === 0 ? r.stdout.trim() : null;
    };
    const res = await this.commitBeside<LinkResult>(async (pulled, others) => {
      const seen = await blobAt(baseRev);
      const now = await blobAt('HEAD');
      // An unpushed save of the file that conflicted upstream counts as a change.
      if (seen === null || now === null || seen !== now || pulled.some((c) => c.path === path)) {
        return { result: { status: 'changed', ...others() } };
      }
      return { files: [{ path, text: '', remove: true }] };
    }, trailers);
    if (res.status === 'created') {
      return { status: 'deleted', rev: res.rev, paths: [path], ...othersOf(res) };
    }
    return res as LinkResult;
  }

  /**
   * Moves the note file `path` into `folder` ('' is the notes root) as one
   * pushed commit (`#pocket: MOVE <file>`), a git rename: the blob keeps its
   * exact bytes, so content, `:ID:` and metadata are untouched and nothing
   * unseen can be lost (an edit made since the client's revision moves along).
   * Only the path changes. Refused, with nothing written, when the file is no
   * longer at `path`, a conflict names it, the folder is not already in the
   * notes (never created), or a file of that name (any capitals) is already
   * there. Already in the folder: no commit.
   */
  moveNote(
    path: string,
    folder: string,
    opts: CommitTrailers & { baseRev?: string | undefined },
  ): Promise<MoveResult> {
    if (!this.canPush) return Promise.reject(new SaveError('writes are disabled'));
    assertNotePath(path);
    const dest = moveDestination(path, folder);
    return this.run(() => this.moveNoteLocked(path, dest, opts));
  }

  private async moveNoteLocked(
    path: string,
    dest: { folder: string; path: string },
    opts: CommitTrailers & { baseRev?: string | undefined },
  ): Promise<MoveResult> {
    if (!this.cloned) throw new PathError('the notes clone is missing');
    if (this.blockedBy) throw new WorktreeBlockedError(this.blockedBy);
    const { baseRev, ...trailers } = opts;
    if (baseRev !== undefined) await notSent(() => this.assertKnownCommit(baseRev));
    const res = await this.commitBeside<MoveResult>(async (pulled, others) => {
      const here = await this.git(['rev-parse', '--verify', '--quiet', `HEAD:${path}`]);
      if (here.code !== 0) return { result: { status: 'changed', ...others() } };
      if (dest.path === path) {
        return { result: { status: 'unchanged', rev: await this.head(), path, ...others() } };
      }
      // A conflict kept for this file (an open record, or one the pull just made) is
      // keyed by its path: moving the file would strand the record.
      const held = pulled.filter((c) => c.path === path).map((c) => c.id);
      for (const open of await this.conflicts.list()) {
        if (held.includes(open)) continue;
        if ((await this.conflicts.get(open))?.path === path) held.push(open);
      }
      if (held.length > 0) {
        return { result: { status: 'conflicted', conflictIds: held, ...others() } };
      }
      if (dest.folder !== '') {
        // `--`: a folder named like an option (`-archive`) is a path, not a switch.
        const dir = await this.git(['ls-tree', '--name-only', 'HEAD', '--', `${dest.folder}/`]);
        if (dir.code !== 0 || dir.stdout.trim() === '') {
          return { result: { status: 'no-folder', folder: dest.folder, ...others() } };
        }
      }
      const existing = await this.existingAtHead(dest.path);
      if (existing !== null) return { result: { status: 'exists', path: existing, ...others() } };
      if (await this.ignored(dest.path)) {
        return { result: { status: 'ignored', path: dest.path, ...others() } };
      }
      return { files: [{ path: dest.path, text: '', renameFrom: path }] };
    }, trailers);
    if (res.status === 'created') {
      return { status: 'moved', rev: res.rev, from: path, to: dest.path, ...othersOf(res) };
    }
    return res as MoveResult;
  }

  private async linkLocked(write: LinkWrite, opts: CommitTrailers): Promise<LinkResult> {
    if (!this.cloned) throw new PathError('the notes clone is missing');
    if (this.blockedBy) throw new WorktreeBlockedError(this.blockedBy);
    await notSent(() => this.assertKnownCommit(write.baseRev));
    let written: string[] = [];
    const res = await this.commitBeside<LinkResult>(async (pulled, others) => {
      written = [];
      const fail = (r: LinkResult) => ({ result: r });
      const current: string[] = [];
      const base: string[] = [];
      for (const path of write.paths) {
        // An unpushed save of either file that conflicted upstream: never written over.
        if (pulled.some((c) => c.path === path)) return fail({ status: 'changed', ...others() });
        const now = await this.readUtf8At('HEAD', path);
        if (now === null) return fail({ status: 'changed', ...others() });
        if (now === 'not-utf8') return fail({ status: 'not-utf8', path, ...others() });
        const then = await this.readUtf8At(write.baseRev, path);
        if (then === 'not-utf8') return fail({ status: 'not-utf8', path, ...others() });
        current.push(now);
        base.push(then ?? now);
      }
      const direct = write.plan([current[0], current[1]] as [string, string]);
      if ('refuse' in direct) return fail({ status: direct.refuse, ...others() });
      const mine = write.plan([base[0], base[1]] as [string, string]);
      const writes = direct.some((want, i) => want !== current[i]);
      // Refused on the text the client read (it already had this parent) but
      // a write now: the file changed elsewhere since (round 1, KB).
      if ('refuse' in mine) {
        return fail({ status: writes ? 'changed' : mine.refuse, ...others() });
      }
      const files: { path: string; text: string }[] = [];
      for (let i = 0; i < 2; i++) {
        const now = current[i] as string;
        const then = base[i] as string;
        const want = direct[i] as string;
        const planned = mine[i] as string;
        // A file changed since the read that this write changes: the plan on
        // the read text, merged into the latest, must come to the same text,
        // also when that plan left the file alone (an entry removed in Emacs
        // is never put back silently).
        if (then !== now && want !== now) {
          const merged = planned === then ? now : await this.mergeText(then, planned, now);
          if (merged !== want) return fail({ status: 'changed', ...others() });
        }
        if (want !== now) files.push({ path: write.paths[i] as string, text: want });
      }
      if (files.length === 0) return fail({ status: 'already-linked', ...others() });
      written = files.map((f) => f.path);
      return { files };
    }, opts);
    if (res.status === 'created') {
      return { status: 'linked', rev: res.rev, paths: written, ...othersOf(res) };
    }
    return res as LinkResult;
  }

  private async undoLinkLocked(rev: string, opts: CommitTrailers): Promise<LinkResult> {
    if (!this.cloned) throw new PathError('the notes clone is missing');
    if (this.blockedBy) throw new WorktreeBlockedError(this.blockedBy);
    const sides = await notSent(async () => {
      await this.assertKnownCommit(rev);
      const message = await this.gitOk(['log', '-1', '--format=%B', rev]);
      // Strictly the commit's final trailer block: one `Pocket-Action: link`
      // and both participants, each once (round 1, KD and security-4).
      const trailers = finalTrailers(message);
      const one = (key: string) => {
        const v = trailers?.get(key);
        return v?.length === 1 ? (v[0] as string) : null;
      };
      if (one('Pocket-Action') !== 'link') return null;
      const both = [one('Pocket-Link-Note'), one('Pocket-Link-Moc')];
      if (both.some((p) => p === null || !isNotePath(p)) || both[0] === both[1]) return null;
      const out = await this.gitOk(['diff-tree', '--no-commit-id', '-r', '--name-only', '-z', rev]);
      const changed = out.split('\0').filter(Boolean);
      if (changed.length < 1 || changed.some((p) => !both.includes(p))) return null;
      const files: { path: string; before: string | null; after: string }[] = [];
      for (const path of both as string[]) {
        const after = await this.readUtf8At(rev, path);
        if (typeof after !== 'string' || after === 'not-utf8') return null;
        // Only a file the link changed is restored; the other is only checked.
        let before: string | null = null;
        if (changed.includes(path)) {
          const b = await this.readUtf8At(`${rev}^`, path);
          if (typeof b !== 'string' || b === 'not-utf8') return null;
          before = b;
        }
        files.push({ path, before, after });
      }
      return files;
    });
    if (sides === null) return { status: 'not-a-link' };
    const restored = sides
      .filter((f): f is { path: string; before: string; after: string } => f.before !== null)
      // In git's order, as the commit names them.
      .sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
    const res = await this.commitBeside<LinkResult>(async (pulled, others) => {
      if ((await this.ancestry(rev, 'HEAD')) !== 'present') {
        return { result: { status: 'not-a-link', ...others() } };
      }
      // Both participants, also one the link left alone: either changed since
      // the link refuses the undo (never merged).
      for (const f of sides) {
        if (pulled.some((c) => c.path === f.path)) {
          return { result: { status: 'changed', ...others() } };
        }
        if ((await this.readUtf8At('HEAD', f.path)) !== f.after) {
          return { result: { status: 'changed', ...others() } };
        }
      }
      return { files: restored.map((f) => ({ path: f.path, text: f.before })) };
    }, opts);
    if (res.status === 'created') {
      return {
        status: 'undone',
        rev: res.rev,
        paths: restored.map((f) => f.path),
        ...othersOf(res),
      };
    }
    return res as LinkResult;
  }

  /** The path at HEAD that equals `path` ignoring case, or null. */
  private async existingAtHead(path: string): Promise<string | null> {
    const slash = path.lastIndexOf('/');
    const dir = slash >= 0 ? path.slice(0, slash + 1) : '';
    const out = await this.gitOk(['ls-tree', '-z', '--name-only', 'HEAD', '--', dir || '.']);
    const want = path.toLowerCase();
    for (const name of out.split('\0').filter(Boolean)) {
      if (name.toLowerCase() === want) return name;
    }
    // Not committed but on disk (never expected in the app's clone): still not overwritten.
    return (await lstatOrNull(join(this.dir, ...path.split('/')))) ? path : null;
  }

  private async createLocked(
    path: string,
    text: string,
    opts: CommitTrailers & { also?: CreateAlso },
  ): Promise<CreateResult> {
    if (!this.cloned) throw new PathError('the notes clone is missing');
    if (this.blockedBy) throw new WorktreeBlockedError(this.blockedBy);
    const also = opts.also;
    // Everything up to the push is preparation: an error there means nothing
    // was sent, answered as such (open item 25). Only that is wrapped.
    const alsoBase = await notSent(async () => {
      if (!also) return null;
      await this.assertKnownCommit(also.baseRev);
      // Both versions are read losslessly, as a save reads them: a decoded
      // text written back would change bytes nobody asked to change.
      return await this.readUtf8At(also.baseRev, also.path);
    });
    if (also && alsoBase === null) return { status: 'source-changed' };
    if (also && alsoBase === 'not-utf8') return { status: 'not-utf8', path: also.path };
    return this.commitBeside<CreateResult>(async (pulled, others) => {
      const existing = await this.existingAtHead(path);
      if (existing !== null) return { result: { status: 'exists', path: existing, ...others() } };

      const files: { path: string; text: string }[] = [{ path, text }];
      if (also && alsoBase !== null && alsoBase !== 'not-utf8') {
        // An unpushed edit to the source that conflicted upstream: refuse.
        if (pulled.some((c) => c.path === also.path)) {
          return { result: { status: 'source-changed', ...others() } };
        }
        const current = await this.readUtf8At('HEAD', also.path);
        if (current === 'not-utf8') {
          return { result: { status: 'not-utf8', path: also.path, ...others() } };
        }
        const mine = also.edit(alsoBase);
        if (mine === null || current === null)
          return { result: { status: 'source-changed', ...others() } };
        const merged = current === alsoBase ? mine : await this.mergeText(alsoBase, mine, current);
        if (merged === null || (also.check && !also.check(current, merged))) {
          return { result: { status: 'source-changed', ...others() } };
        }
        if (merged !== current) files.push({ path: also.path, text: merged });
      }
      // A path the clone's ignore rules exclude is never written: `git add`
      // refused it, and the temporary index below would not (review R).
      if (await this.ignored(path)) return { result: { status: 'ignored', path, ...others() } };
      return { files };
    }, opts);
  }

  /** Throws SaveError unless `rev` is a full commit ID the clone has. */
  private async assertKnownCommit(rev: string): Promise<void> {
    if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(rev)) {
      throw new SaveError('baseRev must be a full commit id');
    }
    const known = await this.git(['cat-file', '-e', `${rev}^{commit}`]);
    if (known.code !== 0) throw new SaveError('baseRev is not a known commit');
  }

  /**
   * The write path of a create (task 8.3) and of a journal entry (task 9.1):
   * on the queue, fetch and bring the branch onto the remote, let `prepare`
   * decide the files from the latest HEAD (or refuse with its own answer),
   * build one commit beside the branch, push it by its ID, and move the
   * branch only once the remote is known to have it (review rounds 3 to 7).
   *
   * Such a commit is never replayed file by file: it never sits on the local
   * branch unpushed (see createCommit), and when its push is rejected the
   * whole write runs again on the new remote (pull, `prepare`), so a file or
   * an overlapping edit arriving in the race refuses it exactly as before the
   * push. An unreachable remote writes nothing: `prepare` must see the
   * latest remote. Every answer carries the conflicts the pulls recorded for
   * earlier unpushed saves.
   */
  private async commitBeside<R extends { status: string }>(
    prepare: (
      pulled: readonly PulledConflict[],
      others: () => OtherConflicts,
    ) => Promise<{ result: R } | { files: CommitFile[] }>,
    trailers: CommitTrailers,
  ): Promise<R | CreateResult> {
    const otherIds: string[] = [];
    const others = (): OtherConflicts =>
      otherIds.length > 0 ? { otherConflictIds: otherIds } : {};
    for (let attempt = 0; ; attempt++) {
      const ready = await notSent(
        async (): Promise<{ result: R | CreateResult } | { sha: string }> => {
          // Unlike a save, an unreachable remote writes nothing: `prepare`
          // must see the latest remote, and a new file is no draft to keep.
          const fetchError = await this.fetch();
          if (fetchError) {
            return {
              result: {
                status: 'unreachable',
                cause: fetchError.cause,
                message: fetchError.message,
                ...others(),
              },
            };
          }
          // Only earlier unpushed saves are rebased here (such a commit is never
          // on the branch before the remote has it); their conflicts are reported.
          const pulled = (await this.rebaseOntoRemote()).conflicts;
          this.pulledNow();
          otherIds.push(...pulled.map((c) => c.id));
          const planned = await prepare(pulled, others);
          if ('result' in planned) return planned;
          // Built beside the branch (a temporary index, no work tree change) and
          // pushed by its ID: the local branch and the work tree only take it
          // once the remote is known to have it.
          const sha = await this.createCommit(planned.files, trailers);
          await this.beforePushChecks(attempt);
          return { sha };
        },
      );
      if ('result' in ready) return ready.result;
      // Sent: never a no-write answer unless git reported the branch refused.
      const settled = await this.sendCreate(ready, attempt, otherIds);
      if (settled !== 'retry') return settled;
    }
  }

  /**
   * Pushes a prepared create commit and answers for it. Never throws: once
   * the push was sent, "nothing written" is answered only for a refusal git
   * reported for the branch, and any exception (bookkeeping, a clock, a
   * local merge) goes through the remote check; a confirmed acceptance
   * survives them all (review V).
   */
  private async sendCreate(
    commit: { sha: string },
    attempt: number,
    otherIds: string[],
  ): Promise<CreateResult | 'retry'> {
    const { sha } = commit;
    const confirmed = (): CreateResult => ({ status: 'created', rev: sha, ...others() });
    const others = (): OtherConflicts =>
      otherIds.length > 0 ? { otherConflictIds: [...otherIds] } : {};
    let sent: Awaited<ReturnType<NotesRepo['pushCommit']>> = {
      kind: 'ambiguous',
      cause: 'unknown',
    };
    let present = false;
    try {
      sent = await this.pushCommit(sha);
      if (sent.kind === 'refused') {
        if (sent.retryable && attempt < this.pushRetries) return 'retry'; // start over on the new remote
        this.fail('rejected');
        // Leave the clone on the latest remote, as a refused create would.
        await this.pullAfterRefusal(otherIds);
        return refusedAnswer(sent.retryable, others());
      }
      // Anything but exit 0 (a time limit, a lost connection, a missing
      // report, a thrown subprocess): the remote may have the commit, or may
      // still be taking it. Only a positive check proves anything.
      present = sent.kind === 'accepted' || (await this.remoteHasAfterFetch(sha)) === 'present';
      if (present) {
        await this.takeCreated(sha);
        return confirmed();
      }
      const error = this.fail(sent.kind === 'ambiguous' ? sent.cause : 'unknown');
      return { status: 'uncertain', cause: error.cause, message: error.message, ...others() };
    } catch {
      // Something threw after the push was sent.
      if (sent.kind === 'refused') return refusedAnswer(sent.retryable, others());
      if (!present) present = (await this.remoteHasAfterFetch(sha)) === 'present';
      if (present) {
        await this.takeCreated(sha);
        return confirmed();
      }
      return {
        status: 'uncertain',
        cause: 'unknown',
        message: CAUSE_MESSAGES.unknown,
        ...others(),
      };
    }
  }

  /**
   * Commits `files` on top of HEAD without moving the branch, the index or
   * the work tree (a temporary index file, removed on every exit), and returns
   * the commit ID. Blobs are the exact bytes of each text (`exactBlob`).
   */
  private async createCommit(
    files: readonly CommitFile[],
    trailers: CommitTrailers,
  ): Promise<string> {
    for (const f of files) {
      if (await this.blockedAt('HEAD', f.path)) {
        throw new PathError('a parent of the note is not a plain directory');
      }
    }
    const indexFile = join(
      this.dir,
      '.git',
      `pocket-create-${randomBytes(6).toString('hex')}.index`,
    );
    const env = { GIT_INDEX_FILE: indexFile };
    try {
      await this.gitOk(['read-tree', 'HEAD'], undefined, env);
      for (const f of files) {
        if (f.remove) {
          await this.gitOk(['rm', '--cached', '-q', '--', f.path], undefined, env);
        } else if (f.renameFrom !== undefined) {
          // The same blob under the new path: bytes (and mode) are never decoded or filtered.
          const entry = (
            await this.gitOk(['ls-tree', '-z', 'HEAD', '--', f.renameFrom], undefined, env)
          ).split('\0')[0] as string;
          const m = /^(100644|100755) blob ([0-9a-f]+)\t/.exec(entry);
          if (!m) throw new PathError('the note is not a regular file');
          await this.gitOk(['rm', '--cached', '-q', '--', f.renameFrom], undefined, env);
          await this.gitOk(
            ['update-index', '--add', '--cacheinfo', `${m[1]},${m[2]},${f.path}`],
            undefined,
            env,
          );
        } else {
          await this.stageBlob(f.path, await this.exactBlob(f), env);
        }
      }
      const tree = (await this.gitOk(['write-tree'], undefined, env)).trim();
      const head = await this.head();
      return (
        await this.gitOk(
          ['commit-tree', tree, '-p', head, '-F', '-'],
          await this.messageFor(
            head,
            files.map((f) => f.path),
            trailers,
            files.some((f) => f.remove)
              ? 'DELETE'
              : files.some((f) => f.renameFrom !== undefined)
                ? 'MOVE'
                : undefined,
          ),
        )
      ).trim();
    } finally {
      await this.removeTempIndex(indexFile).catch(() => undefined);
    }
  }

  /**
   * True when the clone's ignore rules (`.gitignore`, `info/exclude`)
   * exclude `path`. Any other answer from git throws: the create fails closed.
   */
  private async ignored(path: string): Promise<boolean> {
    // check-ignore refuses literal pathspec magic, which every other command
    // gets; `path` passed assertNotePath and is a plain relative path.
    const r = await this.git(['check-ignore', '-q', '--', path], undefined, this.dir, {
      GIT_LITERAL_PATHSPECS: '0',
    });
    if (r.code === 0) return true;
    if (r.code === 1) return false;
    throw new GitError('check-ignore', r);
  }

  /** The read-only guard and the test hook: before anything is sent. */
  private async beforePushChecks(attempt: number): Promise<void> {
    // Defense in depth: read-only mode never pushes, whoever the caller is.
    if (!this.canPush) throw new Error('push refused: writes are disabled');
    await this.hooks.beforePush?.(attempt);
  }

  /**
   * Pushes a create commit and classifies the result by git's porcelain ref
   * status for the branch only (never by diagnostic text, which a remote
   * hook can print): exit 0 accepted; a definite refusal of the branch
   * (definiteRefusal) refused; anything else, a throw included, ambiguous.
   */
  private async pushCommit(
    sha: string,
  ): Promise<
    | { kind: 'accepted' }
    | { kind: 'refused'; retryable: boolean }
    | { kind: 'ambiguous'; cause: FailureCause }
  > {
    let r: GitResult;
    try {
      r = await this.push(sha);
    } catch {
      return { kind: 'ambiguous', cause: 'unknown' };
    }
    // Bookkeeping for an accepted push is done by created().
    if (r.code === 0) return { kind: 'accepted' };
    const refusal = definiteRefusal(porcelainRefStatus(r.stdout, `refs/heads/${this.branch}`));
    if (refusal) return { kind: 'refused', retryable: refusal.retryable };
    return { kind: 'ambiguous', cause: classifyFailure(r.stderr) };
  }

  /**
   * After an ambiguous push: fetch, then check whether the fetched remote
   * branch contains `sha`, before any local integration. `merge-base
   * --is-ancestor` exit 0 is present, 1 absent; any other exit, a failed
   * fetch or a throw is unknown.
   */
  private async remoteHasAfterFetch(sha: string): Promise<'present' | 'absent' | 'unknown'> {
    try {
      if (await this.fetch()) return 'unknown';
      this.lastPullAt = this.stamp() ?? this.lastPullAt;
      return await this.ancestry(sha, this.remoteRef);
    } catch {
      return 'unknown';
    }
  }

  /**
   * Bookkeeping for a create the remote is known to have, and the clone
   * brought to it before the answer: a local fast-forward to the known
   * commit (no network), tried a few times. When it still fails the repo
   * stops (review round 7): no more git runs, the create is answered as
   * created (the remote has it) and the server restarts, whose startup pull
   * takes it. Never throws.
   */
  private async takeCreated(sha: string): Promise<void> {
    this.lastPushAt = this.stamp() ?? this.lastPushAt;
    this.lastError = null;
    for (let i = 0; i < TAKE_ATTEMPTS; i++) {
      if (i > 0) await new Promise((done) => setTimeout(done, 25 * i));
      try {
        if ((await this.git(['merge', '--ff-only', '--quiet', sha])).code === 0) return;
        if ((await this.ancestry(sha, 'HEAD')) === 'present') return;
      } catch {
        // Tried again, or stopped below.
      }
    }
    this.stopped = true;
  }

  /**
   * Checks the checkout against HEAD before anything is pulled onto it or
   * indexed (review rounds 7 to 9). The server never leaves changes behind
   * on purpose, so any are from an interrupted git operation. Decide first,
   * then act:
   *
   *   1. A checked inventory: every git operation marker (a rebase, merge,
   *      cherry-pick or revert in progress, each checked on its own), every
   *      index entry (`ls-files --stage`, unmerged ones included) and every
   *      changed or untracked path (`status`) with the bytes of its staged
   *      blob and its file.
   *   2. Any operation marker or unmerged entry blocks ('interrupted'): the
   *      server never finishes or aborts a git operation (review round 9);
   *      a person does, by hand, in the server's clone.
   *   3. Only when every inventoried path's staged blob and file are each
   *      absent or byte for byte that path in HEAD or `origin/<branch>`
   *      (no filters) may anything be touched.
   *   4. Each inventoried path is checked again right before it is put back
   *      to HEAD (`restore`) or, untracked, removed: changed bytes block.
   *   5. A final inventory must be clean: any path that appeared meanwhile
   *      (an ignore rule the restore put back, a file written by another
   *      process) blocks and is kept.
   *
   * Anything else, any git error included, blocks ('changes'): nothing more
   * is touched, writes are refused (`worktreeBlocked`) and /healthz answers
   * 503. True when the checkout matches HEAD. Runs on the queue; never throws.
   *
   * A block holds for the rest of the process (review round 9): later
   * passes (startup's pull and refresh, refreshes after reads and writes)
   * return false without looking or touching anything. Only `retry` (an
   * explicit POST /api/sync) or a restart checks again.
   */
  async settleWorktreeHeld(retry = false): Promise<boolean> {
    if (this.blockedBy !== null && !retry) return false;
    try {
      const found = await this.settle();
      this.blockedBy = found === 'clean' ? null : found;
    } catch {
      this.blockedBy = 'changes';
    }
    return this.blockedBy === null;
  }

  private async settle(): Promise<'clean' | BlockReason> {
    const seen = await this.inventory();
    if (seen.interrupted) return 'interrupted';
    // HEAD read once, for the check and the restores (review round 10).
    const inHead = await this.pathsIn('HEAD', [...seen.entries.keys()]);
    if (!(await this.allCommitted(seen.entries, inHead))) return 'changes';
    for (const [path, then] of seen.entries) {
      const now = await this.entryOf(path, await this.stagedOf(path));
      if (now.staged !== then.staged || now.work !== then.work) return 'changes';
      if (then.staged !== null || inHead.has(path)) {
        await this.gitOk(['restore', '--source=HEAD', '--staged', '--worktree', '--', path]);
      } else if (then.work !== null) {
        await rm(join(this.dir, ...path.split('/')));
      }
    }
    const last = await this.inventory();
    if (last.interrupted) return 'interrupted';
    return last.entries.size === 0 ? 'clean' : 'changes';
  }

  /**
   * `rev-parse --absolute-git-dir` from its raw bytes (review round 11): a
   * path that does not round-trip as UTF-8 throws, so it blocks, rather than
   * checking markers under a lossy decoding of it. Any git error throws.
   */
  private async absoluteGitDir(): Promise<string> {
    const args = ['rev-parse', '--absolute-git-dir'];
    const r = await this.git(args);
    if (r.code !== 0 || r.raw === undefined) throw new GitError(args[0] ?? '', r);
    const bytes = r.raw.subarray(0, r.raw.length - (r.raw.at(-1) === 0x0a ? 1 : 0));
    const path = bytes.toString('utf8');
    if (!Buffer.from(path, 'utf8').equals(bytes)) {
      throw new Error('the git directory path is not UTF-8');
    }
    return path;
  }

  /**
   * What the checkout holds beyond HEAD (step 1 of settleWorktreeHeld):
   * whether a git operation is in progress (any marker in OPERATION_MARKERS,
   * in the git directory `rev-parse --absolute-git-dir` names,
   * each checked, or an unmerged index entry) and, for each path `status`
   * reports changed or untracked (not ignored) and each unmerged index
   * entry, its staged blob and the hash of its file's raw bytes. Every git
   * error throws.
   */
  private async inventory(): Promise<{
    interrupted: boolean;
    entries: Map<string, WorktreeEntry>;
  }> {
    // The real git directory, even when .git is a file naming another
    // (review round 10); an error throws and so blocks. Asked once per
    // process: nothing moves it while the server runs.
    this.gitDirPath ??= await this.absoluteGitDir();
    const gitDir = this.gitDirPath;
    const markers = OPERATION_MARKERS.filter((m) => existsSync(join(gitDir, m)));
    const staged = await this.stagedEntries([]);
    const status = await this.gitOk([
      'status',
      '--porcelain=v1',
      '-z',
      '--untracked-files=all',
      '--no-renames',
    ]);
    const paths = new Set(
      status
        .split('\0')
        .filter((e) => e.length > 3)
        .map((e) => e.slice(3)),
    );
    let unmerged = false;
    for (const [path, blob] of staged) {
      if (blob !== 'unmerged') continue;
      unmerged = true;
      paths.add(path);
    }
    const entries = new Map<string, WorktreeEntry>();
    for (const path of [...paths].sort()) {
      entries.set(path, await this.entryOf(path, staged.get(path) ?? null));
    }
    return { interrupted: markers.length > 0 || unmerged, entries };
  }

  /**
   * Index entries (`ls-files --stage -z`, for `paths` or all): the stage-0
   * blob, or `unmerged` when the path has a conflict stage. Errors throw.
   */
  private async stagedEntries(paths: readonly string[]): Promise<Map<string, string>> {
    const out = await this.gitOk(['ls-files', '--stage', '-z', '--', ...paths]);
    const staged = new Map<string, string>();
    for (const line of out.split('\0').filter(Boolean)) {
      const m = /^\d+ ([0-9a-f]+) (\d)\t([\s\S]+)$/.exec(line);
      if (!m?.[1] || !m[2] || !m[3]) throw new Error('unexpected ls-files output');
      staged.set(m[3], m[2] === '0' && staged.get(m[3]) !== 'unmerged' ? m[1] : 'unmerged');
    }
    return staged;
  }

  /** The staged blob of `path` right now (null when the index has none). */
  private async stagedOf(path: string): Promise<string | null> {
    return (await this.stagedEntries([path])).get(path) ?? null;
  }

  /** `path`'s staged blob and the raw hash of its file (null when absent; `other` when not a file). */
  private async entryOf(path: string, staged: string | null): Promise<WorktreeEntry> {
    const file = await lstatOrNull(join(this.dir, ...path.split('/')));
    let work: string | null = null;
    if (file !== null) {
      work = file.isFile()
        ? (await this.gitOk(['hash-object', '--no-filters', '--', path])).trim()
        : 'other';
    }
    return { staged, work };
  }

  /**
   * Every blob committed in `rev` (files and symlinks), by path: one
   * `ls-tree -r` with no path on its command line, however many paths the
   * caller asks about (review round 9: a long path list could pass the
   * Windows command-line limit). Shared by filesAt and pathsIn. Errors throw.
   */
  private async treeOf(rev: string): Promise<Map<string, { mode: string; oid: string }>> {
    const listing = await this.gitOk(['ls-tree', '-r', '-z', '--full-tree', rev]);
    const blobs = new Map<string, { mode: string; oid: string }>();
    for (const entry of listing.split('\0')) {
      const m = /^(\d+) blob ([0-9a-f]+)\t([\s\S]+)$/.exec(entry);
      if (m?.[1] && m[2] && m[3]) blobs.set(m[3], { mode: m[1], oid: m[2] });
    }
    return blobs;
  }

  /**
   * The paths among `paths` that are blobs in `rev`, with their blob IDs:
   * the whole tree read once (treeOf), filtered in memory. Errors throw.
   */
  private async pathsIn(rev: string, paths: readonly string[]): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    if (paths.length === 0) return found;
    const tree = await this.treeOf(rev);
    for (const path of paths) {
      const blob = tree.get(path);
      if (blob) found.set(path, blob.oid);
    }
    return found;
  }

  /**
   * True when every entry's staged blob and file are each absent or the
   * very bytes of that path in HEAD or `origin/<branch>`. An unmerged entry
   * or anything but a regular file is false. `head` is pathsIn('HEAD') for
   * the entries' paths, read once by the caller.
   */
  private async allCommitted(
    entries: ReadonlyMap<string, WorktreeEntry>,
    head: ReadonlyMap<string, string>,
  ): Promise<boolean> {
    if (entries.size === 0) return true;
    const remote = await this.pathsIn(this.remoteRef, [...entries.keys()]);
    // A branch move a kill cut short (batch 10, Q93): its bytes are in a commit too.
    const replayRef = await this.git(['rev-parse', '--verify', '--quiet', REPLAY_REF]);
    const replay =
      replayRef.code === 0
        ? await this.pathsIn(replayRef.stdout.trim(), [...entries.keys()])
        : new Map<string, string>();
    for (const [path, e] of entries) {
      const known = new Set([head.get(path), remote.get(path), replay.get(path)]);
      known.delete(undefined);
      for (const bytes of [e.staged, e.work]) {
        if (bytes === 'unmerged' || bytes === 'other') return false;
        if (bytes !== null && !known.has(bytes)) return false;
      }
    }
    return true;
  }

  /** The clock for bookkeeping after a push was sent: a throwing clock gives null. */
  private stamp(): Date | null {
    try {
      return this.now();
    } catch {
      return null;
    }
  }

  /** Best effort after a definite refusal: the clone on the latest remote. */
  private async pullAfterRefusal(otherIds: string[]): Promise<void> {
    try {
      if (await this.fetch()) return;
      otherIds.push(...(await this.rebaseOntoRemote()).conflicts.map((c) => c.id));
      this.pulledNow();
    } catch {
      // The refusal stands; the next sync catches up.
    }
  }

  /** Removes a create's temporary index file (a method, so a test can make it fail). */
  protected async removeTempIndex(file: string): Promise<void> {
    await rm(file, { force: true });
  }

  /**
   * Whether `ancestor` is `rev` or one of its ancestors, as git can tell:
   * `merge-base --is-ancestor` exit 0 present, 1 absent; any other exit or a
   * throw unknown. One helper for the remote check and the index (review W).
   */
  async ancestry(ancestor: string, rev: string): Promise<'present' | 'absent' | 'unknown'> {
    try {
      const r = await this.git(['merge-base', '--is-ancestor', ancestor, rev]);
      return r.code === 0 ? 'present' : r.code === 1 ? 'absent' : 'unknown';
    } catch {
      return 'unknown';
    }
  }

  /**
   * Runs `fn` on the git queue, so no save or sync changes the clone while it
   * runs. `fn` must not call queued methods (sync, save, ensureClone): they
   * would wait on it forever. head(), readAt() and unpushedCount() are unqueued.
   */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    return this.run(fn);
  }

  private async fetch(): Promise<SyncError | null> {
    const r = await this.git(['fetch', '--no-tags', 'origin']);
    if (r.code !== 0) return this.fail(classifyFailure(r.stderr));
    return null;
  }

  /**
   * The last commit touching `path` at `rev`: its id, subject and committer
   * time (batch 10: the conflict view's label for a local conflict). Null
   * when there is none or git fails. Unqueued read.
   */
  async lastChange(
    rev: string,
    path: string,
  ): Promise<{ rev: string; subject: string; time: string } | null> {
    try {
      const last = await this.lastCommitTouching(rev, path);
      return last.sha ? { rev: last.sha, subject: last.subject, time: last.time } : null;
    } catch {
      return null;
    }
  }

  private async lastCommitTouching(rev: string, path: string) {
    const out = await this.gitOk(['log', '-1', '--format=%H%x00%s%x00%cI', rev, '--', path]);
    const [sha = '', subject = '', time = ''] = out.trim().split('\0');
    return { sha, subject, time };
  }

  /**
   * Puts the local branch on top of `origin/<branch>` (batch 10, Q93: beside
   * the branch, never `git rebase`). A fast-forward when there is nothing
   * local. Otherwise the unpushed commits are rebuilt beside the branch:
   *
   * 1. Each local commit, oldest first, is replayed onto the remote with
   *    `merge-tree --write-tree` (blobs only: no work tree, no index, no
   *    filters) and `commit-tree` (its message and author kept). A commit
   *    that becomes empty is dropped, as a rebase drops it.
   * 2. When one of them does not apply cleanly, the file-level fallback runs
   *    instead (as before batch 10): each file both sides changed is merged
   *    three-way or goes to the conflict sink, files only the app changed are
   *    taken as they are, and one commit on top of the remote holds them (a
   *    temporary index and `commit-tree`). Nothing that conflicts is in it.
   * 3. Only then does the branch move (moveBranch): the rebuilt commit is
   *    recorded as `refs/pocket/replay`, the work tree and index are switched
   *    to it (`read-tree -m -u`), and the branch ref is moved last with the
   *    old value checked (`update-ref`).
   *
   * A kill at any point leaves no git operation in progress: before step 3
   * nothing visible changed; inside it the checkout may be partly switched
   * while HEAD is still the old commit, and every byte there is in HEAD, the
   * remote or the replay ref, so startup recovery puts it back to HEAD
   * (settle) and the next sync rebuilds again. No save is lost: the local
   * commits stay on the branch until the ref moves, and the old head is kept
   * under `refs/pocket/backup/` whenever the fallback drops a commit's shape.
   * `checkedAhead`: a count the caller already checked (read-only sync).
   */
  private async rebaseOntoRemote(checkedAhead?: number): Promise<{ conflicts: PulledConflict[] }> {
    const ahead =
      checkedAhead ??
      Number((await this.gitOk(['rev-list', '--count', `${this.remoteRef}..HEAD`])).trim());
    if (ahead === 0) {
      await this.gitOk(['merge', '--ff-only', '--quiet', this.remoteRef]);
      return { conflicts: [] };
    }
    const mineRev = (await this.gitOk(['rev-parse', '--verify', 'HEAD'])).trim();
    const theirsRev = (await this.gitOk(['rev-parse', '--verify', this.remoteRef])).trim();
    // Already on top of the remote (the remote did not move): nothing to rebuild.
    const onTop = await this.git(['merge-base', '--is-ancestor', theirsRev, mineRev]);
    if (onTop.code === 0) return { conflicts: [] };
    const replayed = await this.replayCommits(mineRev, theirsRev);
    if (replayed !== null) {
      await this.moveBranch(mineRev, replayed);
      return { conflicts: [] };
    }
    const { target, conflicts } = await this.rebuildByFile(mineRev, theirsRev);
    await this.moveBranch(mineRev, target);
    return { conflicts };
  }

  /**
   * Replays every commit of `theirs..mine` onto `theirs`, oldest first, as
   * new commits beside the branch. Returns the last one (or `theirs` when
   * every commit became empty), or null when one does not apply cleanly or
   * the history is not a plain line of commits.
   */
  private async replayCommits(mineRev: string, theirsRev: string): Promise<string | null> {
    const list = await this.gitOk([
      'rev-list',
      '--reverse',
      '--topo-order',
      '--parents',
      `${theirsRev}..${mineRev}`,
    ]);
    let parent = theirsRev;
    for (const line of list.split('\n').filter(Boolean)) {
      const [commit = '', ...parents] = line.trim().split(' ');
      if (parents.length !== 1) return null; // a merge or a root: the file-level path
      const merged = await this.git([
        'merge-tree',
        '--write-tree',
        '--no-messages',
        `--merge-base=${parents[0]}`,
        parent,
        commit,
      ]);
      if (merged.code === 1) return null;
      if (merged.code !== 0) throw new GitError('merge-tree', merged);
      const tree = merged.stdout.split('\n')[0]?.trim() ?? '';
      // merge-tree honours the notes repo's merge attributes (a `merge=union`
      // joins overlapping lines and calls it clean): every path both sides
      // changed must merge the same with no attributes at all (round 1, JB).
      if (!(await this.plainMergeAgrees(parents[0] ?? '', commit, parent, tree))) return null;
      const parentTree = (await this.gitOk(['rev-parse', `${parent}^{tree}`])).trim();
      if (tree === parentTree) continue; // already on the remote: dropped
      const meta = await this.gitOk(['log', '-1', '--format=%an%x00%ae%x00%aI', commit]);
      const [name = '', email = '', date = ''] = meta.trim().split('\0');
      const message = await this.gitOk(['log', '-1', '--format=%B', commit]);
      parent = (
        await this.gitOk(['commit-tree', tree, '-p', parent, '-F', '-'], message, {
          GIT_AUTHOR_NAME: name,
          GIT_AUTHOR_EMAIL: email,
          GIT_AUTHOR_DATE: date,
        })
      ).trim();
    }
    return parent;
  }

  /**
   * True when, for every path changed both from `base` to `mine` and from
   * `base` to `other`, the blob merge-tree wrote in `tree` is exactly what a
   * plain three-way merge of the bytes gives (`merge-file --object-id`, which
   * reads no attributes and decodes nothing). Overlapping changes there, a
   * different result, or a deletion on one side: false (the file-level path
   * decides, and overlap is a Conflict).
   */
  private async plainMergeAgrees(
    base: string,
    mine: string,
    other: string,
    tree: string,
  ): Promise<boolean> {
    const changed = async (rev: string) =>
      (await this.gitOk(['diff', '--name-only', '--no-renames', '-z', base, rev]))
        .split('\0')
        .filter(Boolean);
    const theirs = new Set(await changed(other));
    const blob = async (rev: string, path: string) => {
      const r = await this.git(['rev-parse', '--verify', '--quiet', `${rev}:${path}`]);
      return r.code === 0 ? r.stdout.trim() : null;
    };
    for (const path of await changed(mine)) {
      if (!theirs.has(path)) continue;
      const result = await blob(tree, path);
      const m = await blob(mine, path);
      const o = await blob(other, path);
      if (m === null || o === null) {
        if (m === o && result === null) continue; // both deleted it
        return false;
      }
      const b =
        (await blob(base, path)) ?? (await this.gitOk(['hash-object', '-w', '--stdin'], '')).trim();
      const plain = await this.git([
        'merge-file',
        '--object-id',
        '--diff-algorithm=histogram',
        m,
        b,
        o,
      ]);
      if (plain.code !== 0 || plain.stdout.trim() !== result) return false;
    }
    return true;
  }

  /**
   * The file-level fallback of rebaseOntoRemote: each file both sides
   * changed is merged three-way or captured as a conflict; the rest is
   * committed once on top of `theirs`, beside the branch. Refuses before
   * anything is captured when a file it would decode is not UTF-8 (round 3,
   * HA): the local commits stay as they are.
   */
  private async rebuildByFile(
    mineRev: string,
    theirsRev: string,
  ): Promise<{ target: string; conflicts: PulledConflict[] }> {
    const base = (await this.gitOk(['merge-base', mineRev, theirsRev])).trim();
    const changed = async (rev: string) =>
      new Set(
        (await this.gitOk(['diff', '--name-only', '--no-renames', '-z', base, rev]))
          .split('\0')
          .filter(Boolean),
      );
    const mineFiles = await changed(mineRev);
    const theirFiles = await changed(theirsRev);
    // Every text below is decoded, merged and committed again: bytes that do
    // not round-trip as UTF-8 would come back as U+FFFD. Refused before
    // anything is captured or moved (round 3, HA).
    for (const path of mineFiles) {
      const revs = theirFiles.has(path) ? [mineRev, theirsRev, base] : [mineRev];
      for (const rev of revs) {
        if ((await this.readUtf8At(rev, path)) === 'not-utf8') throw new ReplayNotUtf8Error(path);
      }
    }

    const conflicts: PulledConflict[] = [];
    // Texts to commit again on top of the remote: local-only changes and clean merges.
    const localOnly: { path: string; text: string | null }[] = [];
    for (const path of [...mineFiles].sort()) {
      const mine = await this.readAt(mineRev, path);
      if (!theirFiles.has(path)) {
        localOnly.push({ path, text: mine });
        continue;
      }
      const theirs = await this.readAt(theirsRev, path);
      if (mine === theirs) continue; // both made the same change
      const baseText = await this.readAt(base, path);
      if (baseText !== null && mine !== null && theirs !== null) {
        const merged = await this.mergeText(baseText, mine, theirs);
        if (merged !== null) {
          if (merged !== theirs) localOnly.push({ path, text: merged });
          continue;
        }
      }
      const last = await this.lastCommitTouching(theirsRev, path);
      const id = await this.conflicts.capture({
        path,
        base: baseText,
        mine: mine ?? '',
        theirs,
        baseRev: base,
        theirsRev,
        theirsSubject: last.subject,
        theirsTime: last.time,
      });
      conflicts.push({ id, path, base: baseText, baseRev: base });
    }

    // A text cannot go where the remote now has a symlink, a directory or a
    // file in place of one of its directories: captured as a conflict instead.
    for (const f of [...localOnly]) {
      if (f.text === null || !(await this.blockedAt(theirsRev, f.path))) continue;
      localOnly.splice(localOnly.indexOf(f), 1);
      const last = await this.lastCommitTouching(theirsRev, f.path);
      const baseText = await this.readAt(base, f.path);
      const id = await this.conflicts.capture({
        path: f.path,
        base: baseText,
        mine: (await this.readAt(mineRev, f.path)) ?? f.text,
        theirs: null,
        baseRev: base,
        theirsRev,
        theirsSubject: last.subject,
        theirsTime: last.time,
      });
      conflicts.push({ id, path: f.path, base: baseText, baseRev: base });
    }

    // The local commits leave the branch when it moves: keep them under a
    // durable local ref first (never pushed: pushes name an explicit refspec).
    const stamp = this.now()
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d+Z$/, 'Z');
    await this.gitOk([
      'update-ref',
      `refs/pocket/backup/${stamp}-${mineRev.slice(0, 12)}`,
      mineRev,
    ]);
    const writable = localOnly.filter((f) => f.text !== null) as { path: string; text: string }[];
    if (writable.length === 0) return { target: theirsRev, conflicts };
    // One commit on top of the remote, built in a temporary index: the bytes
    // of a commit already made are kept whatever the attributes say.
    const indexFile = join(
      this.dir,
      '.git',
      `pocket-create-${randomBytes(6).toString('hex')}.index`,
    );
    const env = { GIT_INDEX_FILE: indexFile };
    try {
      await this.gitOk(['read-tree', theirsRev], undefined, env);
      for (const f of writable) {
        const mode =
          (await this.gitOk(['ls-tree', theirsRev, '--', f.path])).split(' ')[0] || '100644';
        const blob = await this.exactBlob(f, false);
        await this.gitOk(
          ['update-index', '--add', '--cacheinfo', `${mode},${blob},${f.path}`],
          undefined,
          env,
        );
      }
      const tree = (await this.gitOk(['write-tree'], undefined, env)).trim();
      const target = (
        await this.gitOk(
          ['commit-tree', tree, '-p', theirsRev, '-F', '-'],
          await this.messageFor(
            theirsRev,
            writable.map((f) => f.path),
            {},
          ),
        )
      ).trim();
      return { target, conflicts };
    } finally {
      await this.removeTempIndex(indexFile).catch(() => undefined);
    }
  }

  /**
   * Moves the branch from `from` to the rebuilt commit `to`: the replay ref
   * first, then the work tree and index (`read-tree -m -u`, which refuses
   * rather than overwrite a change), then the branch ref with its old value
   * checked. Test hooks run between the steps (the kill test).
   */
  private async moveBranch(from: string, to: string): Promise<void> {
    await this.gitOk(['update-ref', REPLAY_REF, to]);
    await this.hooks.syncStep?.('rebuilt');
    await this.gitOk(['read-tree', '-m', '-u', from, to]);
    await this.hooks.syncStep?.('worktree');
    await this.gitOk(['update-ref', `refs/heads/${this.branch}`, to, from]);
    await this.hooks.syncStep?.('moved');
    await this.gitOk(['update-ref', '-d', REPLAY_REF]);
  }

  /**
   * True when `path` cannot be written as a regular file in the tree of `rev`:
   * the path or one of its directories is a symlink there, the path is not a
   * file, or a directory on the way is a file.
   */
  private async blockedAt(rev: string, path: string): Promise<boolean> {
    const parts = path.split('/');
    const prefixes = parts.map((_, i) => parts.slice(0, i + 1).join('/'));
    const out = await this.gitOk(['ls-tree', '-z', rev, '--', ...prefixes]);
    const entries = new Map<string, { mode: string; type: string }>();
    for (const line of out.split('\0').filter(Boolean)) {
      const [meta = '', name = ''] = line.split('\t');
      const [mode = '', type = ''] = meta.split(' ');
      entries.set(name, { mode, type });
    }
    return prefixes.some((p, i) => {
      const e = entries.get(p);
      if (e === undefined) return false; // absent: created by the write
      if (e.mode === '120000') return true;
      return i < prefixes.length - 1 ? e.type !== 'tree' : e.type !== 'blob';
    });
  }

  /**
   * Writes a note into the clone without following symlinks: the remote could
   * replace the note or one of its directories with a link pointing outside.
   */
  private async writeWorktree(path: string, text: string): Promise<void> {
    const parts = path.split('/');
    const abs = join(this.dir, ...parts);
    let cur = this.dir;
    for (const part of parts.slice(0, -1)) {
      cur = join(cur, part);
      const st = await lstatOrNull(cur);
      if (st === null) break; // mkdir creates the rest
      if (st.isSymbolicLink() || !st.isDirectory()) {
        throw new PathError('a parent of the note is not a plain directory');
      }
    }
    const target = await lstatOrNull(abs);
    if (target !== null && !target.isFile()) throw new PathError('the note is not a regular file');
    await mkdir(dirname(abs), { recursive: true });
    const root = await realpath(this.dir);
    const parent = await realpath(dirname(abs));
    if (parent !== root && !parent.startsWith(root + sep)) {
      throw new PathError('not a note path inside the repository');
    }
    // O_NOFOLLOW is not defined on Windows.
    const flags =
      constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0);
    const file = await open(abs, flags, 0o666);
    try {
      await file.writeFile(text, 'utf8');
    } finally {
      await file.close();
    }
  }

  /**
   * Writes `text` as a blob, byte for byte, and returns its ID:
   * `hash-object --no-filters` from the text itself, so no `.gitattributes`
   * clean filter, `ident` or end-of-line conversion can change a byte (round
   * 1, security-5). When `path`'s attributes would give another blob
   * (`--path`), it throws SaveError(FILTERED_BYTES) instead: the checkout of
   * such a blob would never match HEAD again. Callers ask before writing
   * anything to the work tree. `refuse: false` (replaying a commit already
   * made) keeps the bytes whatever the attributes say: never lost.
   */
  private async exactBlob(f: { path: string; text: string }, refuse = true): Promise<string> {
    const blob = (
      await this.gitOk(['hash-object', '-w', '--no-filters', '--stdin'], f.text)
    ).trim();
    if (!refuse) return blob;
    const filtered = (
      await this.gitOk(['hash-object', '--stdin', `--path=${f.path}`], f.text)
    ).trim();
    if (filtered !== blob) throw new SaveError(FILTERED_BYTES);
    return blob;
  }

  /** Stages `blob` as `path` with HEAD's mode (a new file is 100644); `env` names a temporary index. */
  private async stageBlob(path: string, blob: string, env?: Record<string, string>): Promise<void> {
    const mode = (await this.gitOk(['ls-tree', 'HEAD', '--', path])).split(' ')[0] || '100644';
    await this.gitOk(
      ['update-index', '--add', '--cacheinfo', `${mode},${blob},${path}`],
      undefined,
      env,
    );
  }

  /**
   * Writes `files` to the work tree and commits their exact bytes
   * (`exactBlob`, checked before anything is written): the index otherwise
   * equals HEAD (the checkout is settled before every write), so the commit
   * holds these paths only.
   */
  private async writeAndCommit(
    files: readonly { path: string; text: string }[],
    trailers: CommitTrailers,
    refuse = true,
  ): Promise<void> {
    const blobs: string[] = [];
    for (const f of files) blobs.push(await this.exactBlob(f, refuse));
    for (const f of files) await this.writeWorktree(f.path, f.text);
    const paths = files.map((f) => f.path);
    // On failure unstage them so nothing leaks into the next commit.
    try {
      for (const [i, f] of files.entries()) await this.stageBlob(f.path, blobs[i] as string);
      await this.gitOk(
        ['commit', '--quiet', '--no-verify', '--file=-'],
        await this.messageFor('HEAD', paths, trailers),
      );
    } catch (err) {
      await this.git(['reset', '-q', '--', ...paths]).catch(() => undefined);
      throw err;
    }
  }

  /**
   * The one place a commit's verb is decided (Q113): `CREATE` when any of
   * `paths` (every one written by the commit) is absent at `parent`, else
   * `UPDATE`. A commit that creates one file and edits others is `CREATE`.
   */
  private async verbFor(parent: string, paths: readonly string[]): Promise<CommitVerb> {
    for (const p of paths) if (!(await this.existsAt(parent, p))) return 'CREATE';
    return 'UPDATE';
  }

  /** The commit message for writing `paths` on top of `parent` (verb from verbFor). */
  private async messageFor(
    parent: string,
    paths: readonly string[],
    trailers: CommitTrailers,
    forced?: CommitVerb,
  ): Promise<string> {
    const verb = forced ?? (await this.verbFor(parent, paths));
    return commitMessage(paths, this.now(), trailers, verb);
  }

  /** Pushes `src` (the local branch, or a create commit's ID) to the remote branch. */
  private async push(src = `refs/heads/${this.branch}`): Promise<GitResult> {
    return this.git(['push', '--porcelain', 'origin', `${src}:refs/heads/${this.branch}`]);
  }

  /**
   * One fast-forward push of HEAD for saves and syncs: the read-only guard,
   * the test hook, the success bookkeeping and whether the failure is a
   * rejection worth a fetch and another try. (Creates use pushCommit.)
   */
  private async pushOnce(attempt: number): Promise<PushOutcome> {
    await this.beforePushChecks(attempt);
    const r = await this.push();
    if (r.code === 0) {
      this.lastPushAt = this.now();
      this.lastError = null;
      return { ok: true };
    }
    const output = `${r.stdout}\n${r.stderr}`;
    return { ok: false, retryable: isRetryablePushFailure(output), cause: classifyFailure(output) };
  }

  /**
   * Pushes HEAD as a fast-forward; on a non-fast-forward rejection fetches,
   * rebases and tries again, at most `pushRetries` more times.
   */
  private async pushWithRetries(): Promise<{
    error: SyncError | null;
    conflicts: PulledConflict[];
  }> {
    const conflicts: PulledConflict[] = [];
    for (let attempt = 0; ; attempt++) {
      const pushed = await this.pushOnce(attempt);
      if (pushed.ok) return { error: null, conflicts };
      if (!pushed.retryable || attempt >= this.pushRetries) {
        return { error: this.fail(pushed.cause), conflicts };
      }
      const fetchError = await this.fetch();
      if (fetchError) return { error: fetchError, conflicts };
      const pulled = await this.rebaseOrRefuse();
      if (pulled.refused) return { error: pulled.refused, conflicts };
      conflicts.push(...pulled.conflicts);
      this.pulledNow();
      // Everything left was captured as a conflict: nothing more to push.
      if ((await this.unpushedCount()) === 0) return { error: null, conflicts };
    }
  }

  /**
   * `push: false` (the app's periodic pull, batch 10) pulls and rebuilds
   * unpushed commits on top of the remote but sends nothing: a commit that
   * could not be pushed waits for Retry, Sync now or the next save (rule 7,
   * no silent retry).
   */
  private async syncLocked(retryBlocked: boolean, push = true): Promise<SyncResult> {
    if (!this.cloned) {
      const cause = 'repository unavailable';
      return { status: 'not-synced', rev: null, cause, message: CAUSE_MESSAGES[cause] };
    }
    const before = await this.head();
    const blocked = (): SyncResult => ({
      status: 'not-synced',
      rev: before,
      cause: 'unknown',
      message: BLOCK_MESSAGES[this.blockedBy ?? 'changes'],
    });
    // A block holds until an explicit retry (review round 9).
    if (this.blockedBy !== null && !retryBlocked) return blocked();
    const fetchError = await this.fetch();
    // After the fetch, so a file an interrupted fast-forward left is compared
    // with the latest remote too; nothing is pulled onto a blocked checkout.
    if (!(await this.settleWorktreeHeld(retryBlocked))) return blocked();
    if (fetchError) {
      return {
        status: 'not-synced',
        rev: before,
        cause: fetchError.cause,
        message: fetchError.message,
      };
    }
    // Read-only decides on a checked count: an error stops here, before any
    // rebase (review round 11), as unpushedCount() would read it as zero.
    const ahead = this.canPush
      ? null
      : await this.git(['rev-list', '--count', `${this.remoteRef}..HEAD`]);
    if (ahead !== null && ahead.code !== 0) {
      const error = this.fail('unknown');
      return { status: 'not-synced', rev: before, cause: error.cause, message: error.message };
    }
    const aheadCount = ahead === null ? undefined : Number(ahead.stdout.trim());
    if (aheadCount !== undefined && aheadCount > 0) {
      // Read-only: neither rebase nor push local commits; keep them as they
      // are. Pulled only when HEAD already has every remote commit: a
      // divergent clone lacks what the remote has (review round 9), and a
      // successful fetch proving divergence drops readiness until a later
      // integration and refresh (review round 10; unknown leaves it).
      const has = await this.ancestry(this.remoteRef, 'HEAD');
      if (has === 'absent') this.divergences += 1;
      if (has !== 'unknown') this.pulledOnce = has === 'present';
      const error = this.fail('read-only');
      return { status: 'not-synced', rev: before, cause: error.cause, message: error.message };
    }
    const pulled = await this.rebaseOrRefuse(aheadCount);
    if (pulled.refused) {
      const { cause, message } = pulled.refused;
      return { status: 'not-synced', rev: before, cause, message };
    }
    const conflicts = pulled.conflicts;
    this.pulledNow();
    if (push && (await this.unpushedCount()) > 0) {
      const pushed = await this.pushWithRetries();
      conflicts.push(...pushed.conflicts);
      if (pushed.error) {
        return {
          status: 'not-synced',
          rev: await this.head(),
          cause: pushed.error.cause,
          message: pushed.error.message,
        };
      }
    }
    const rev = await this.head();
    if (conflicts.length > 0) {
      return { status: 'conflict', conflictIds: conflicts.map((c) => c.id), rev };
    }
    // A pull that sent nothing keeps the last push error while commits still
    // wait for a push (the Not synced detail names its cause, batch 10).
    if (push || (await this.unpushedCount()) === 0) this.lastError = null;
    return { status: 'synced', rev, changed: rev !== before };
  }

  /**
   * Three-way merge of `mine` against the latest text with `base` as the common
   * ancestor (`git merge-file`). Returns the merged text, or null when the
   * changes overlap.
   */
  async mergeText(base: string, mine: string, theirs: string): Promise<string | null> {
    const tmp = await mkdtemp(join(tmpdir(), 'orp-merge-'));
    try {
      const [b, m, t] = ['base', 'mine', 'theirs'].map((n) => join(tmp, n)) as [
        string,
        string,
        string,
      ];
      await writeFile(b, base, 'utf8');
      await writeFile(m, mine, 'utf8');
      await writeFile(t, theirs, 'utf8');
      const r = await this.git(['merge-file', '-p', '--', m, b, t], undefined, tmp);
      if (r.code === 0) return r.stdout;
      if (r.code > 0 && r.code < 128) return null; // number of conflicting hunks
      throw new GitError('merge-file', r);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }

  /**
   * The text of `path` at `rev` for a save's three-way merge. A note moved
   * since `rev` (`moveNote`, or a rename in Emacs) has no file at `path`
   * there: its base is the text at the path git sees it renamed from between
   * `rev` and HEAD. So a draft or queued save made before a move still merges
   * into the moved file instead of reading as a new file (move-note, "Saves
   * made before a move").
   */
  private async baseTextAt(rev: string, path: string): Promise<string | null> {
    const direct = await this.readAt(rev, path);
    if (direct !== null) return direct;
    const r = await this.git(['diff', '--name-status', '-z', '-M', '--diff-filter=R', rev, 'HEAD']);
    if (r.code !== 0) return null;
    const f = r.stdout.split('\0');
    for (let i = 0; i + 2 < f.length; i += 3) {
      if (f[i + 2] === path) return this.readAt(rev, f[i + 1] as string);
    }
    return null;
  }

  /**
   * The text to commit for a save (task 2.4). Without `baseRev` the user's text
   * is taken as is. With it, a file that changed since `baseRev` is merged
   * three-way; overlapping changes are captured as a conflict and nothing is
   * committed.
   */
  private async resolveSaveText(
    path: string,
    mine: string,
    current: string | null,
    opts: SaveOptions,
  ): Promise<{ text: string | null } | { conflictId: string }> {
    if (opts.baseRev === undefined) return { text: mine };
    const base = await this.baseTextAt(opts.baseRev, path);
    if (current === null && base !== null) {
      // Deleted on the other side: an unchanged save keeps it deleted (text
      // null: nothing to commit); an edited one is a delete/modify conflict.
      if (mine === base) return { text: null };
    } else {
      if (current === null || current === base) return { text: mine };
      if (mine === base) return { text: current }; // nothing changed on this side
      const merged = await this.mergeText(base ?? '', mine, current);
      if (merged !== null) return { text: merged };
    }
    const theirsRev = await this.head();
    const last = await this.lastCommitTouching(theirsRev, path);
    const conflictId = await this.conflicts.capture({
      path,
      base,
      mine,
      theirs: current,
      baseRev: opts.baseRev,
      theirsRev,
      theirsSubject: last.subject,
      theirsTime: last.time,
      device: opts.device,
    });
    return { conflictId };
  }

  private async saveLocked(path: string, text: string, opts: SaveOptions): Promise<SaveResult> {
    if (!this.cloned) throw new PathError('the notes clone is missing');
    if (this.blockedBy) throw new WorktreeBlockedError(this.blockedBy);
    // Reject a bad baseRev before fetching, so a 400 leaves the clone untouched.
    if (opts.baseRev !== undefined) {
      if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(opts.baseRev)) {
        throw new SaveError('baseRev must be a full commit id');
      }
      const known = await this.git(['cat-file', '-e', `${opts.baseRev}^{commit}`]);
      if (known.code !== 0) throw new SaveError('baseRev is not a known commit');
    }
    // Offline is not fatal: the commit stays local and is pushed later.
    const fetchError = await this.fetch();
    let pulled: PulledConflict[] = [];
    if (!fetchError) {
      try {
        pulled = (await this.rebaseOntoRemote()).conflicts;
      } catch (err) {
        // A divergent note that is not UTF-8 (round 3, HA): nothing written,
        // the local commits kept as they are.
        if (!(err instanceof ReplayNotUtf8Error)) throw err;
        this.fail('unknown', REPLAY_NOT_UTF8);
        return { status: 'not-utf8', path: err.path };
      }
      this.pulledNow();
    }
    // Bytes a decoded text would not give back, at HEAD or at the base the
    // client saw: refused before anything is resolved, captured or written
    // (review round 2, GA). A lossy decoding would read as unchanged and
    // commit U+FFFD over bytes the client never saw.
    if (
      (await this.readUtf8At('HEAD', path)) === 'not-utf8' ||
      (opts.baseRev !== undefined && (await this.readUtf8At(opts.baseRev, path)) === 'not-utf8')
    ) {
      const ids = pulled.map((c) => c.id);
      return { status: 'not-utf8', path, ...(ids.length > 0 ? { otherConflictIds: ids } : {}) };
    }
    // An unpushed edit to this very note conflicted upstream: commit nothing, and
    // capture this save's text against the current one (the earlier capture
    // holds only the older unpushed text).
    const own = pulled.find((c) => c.path === path);
    if (own) {
      const theirsRev = await this.head();
      const last = await this.lastCommitTouching(theirsRev, path);
      const conflictId = await this.conflicts.capture({
        path,
        base: opts.baseRev === undefined ? own.base : await this.readAt(opts.baseRev, path),
        mine: text,
        theirs: await this.readAt(theirsRev, path),
        baseRev: opts.baseRev ?? own.baseRev,
        theirsRev,
        theirsSubject: last.subject,
        theirsTime: last.time,
        device: opts.device,
      });
      return { status: 'conflict', conflictId, path, otherConflictIds: pulled.map((c) => c.id) };
    }
    const others: OtherConflicts =
      pulled.length > 0 ? { otherConflictIds: pulled.map((c) => c.id) } : {};

    const current = await this.readAt('HEAD', path);
    const resolved = await this.resolveSaveText(path, text, current, opts);
    if ('conflictId' in resolved)
      return { status: 'conflict', conflictId: resolved.conflictId, path, ...others };
    if (resolved.text !== null && current !== resolved.text) {
      await this.writeAndCommit([{ path, text: resolved.text }], opts);
    }
    const changed = current !== resolved.text;

    if (fetchError) {
      return {
        status: 'not-synced',
        rev: await this.head(),
        cause: fetchError.cause,
        message: fetchError.message,
        ...others,
      };
    }
    if (!changed && (await this.unpushedCount()) === 0) {
      return { status: 'saved', rev: await this.head(), changed: false, ...others };
    }
    const pushed = await this.pushWithRetries();
    // The remote changed the same lines between the merge and the push.
    const mine = pushed.conflicts.find((c) => c.path === path);
    if (mine) return { status: 'conflict', conflictId: mine.id, path };
    if (pushed.error) {
      return {
        status: 'not-synced',
        rev: await this.head(),
        cause: pushed.error.cause,
        message: pushed.error.message,
        ...others,
      };
    }
    return { status: 'saved', rev: await this.head(), changed, ...others };
  }
}

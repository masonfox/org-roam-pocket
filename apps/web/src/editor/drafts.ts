/**
 * Local drafts (batch 6 "Draft persistence design"). One draft per note in
 * `localStorage` under `orp-draft:<noteId>`: synchronous, so a write made in
 * `pagehide` / `visibilitychange` completes before iOS suspends the page.
 * Storage failures (quota, private mode, disabled storage) are reported to the
 * caller, never thrown.
 */

export const DRAFT_PREFIX = 'orp-draft:';

export interface Draft {
  v: 1;
  noteId: string;
  /** The note's file, relative to the notes root. */
  file: string;
  /** The commit the edit is based on (sent as `baseRev`). */
  baseRev: string;
  /** The file text at `baseRev`. */
  baseText: string;
  /** The edited text. */
  text: string;
  /** Epoch milliseconds of the last change. */
  updatedAt: number;
  /** Set when a save of this draft came back as a conflict. */
  conflictId?: string;
  /**
   * Set while a save is owed that did not reach the remote (Not synced: 202
   * committed but not pushed, offline, refused). Such a draft is never deleted
   * as identical on opening (review decision C07).
   */
  notSynced?: true;
  /**
   * A commit a save made (`rev`, from the text `sent`) that no refresh has
   * served yet: the next save refreshes first and is never sent on an older
   * base. Kept on opening like `notSynced`.
   */
  unverified?: { rev: string; sent: string };
  /**
   * The commit a save answered 202 for (committed, not pushed; review round
   * 1, JD). Once a push is confirmed, a draft still at that commit's text
   * (`baseRev` is it and `text` equals `baseText`) owes nothing more.
   */
  committed?: string;
  /**
   * The session (save flow) that wrote it: a later session's is higher. A
   * save's late outcome never overwrites a draft of a newer session (round 2,
   * GC). Absent in drafts written before.
   */
  gen?: number;
  /**
   * The controller that wrote it, unique per controller across tabs (round 3,
   * HB): a write never replaces another writer's draft it has not observed.
   */
  writer?: string;
}

/** The part of `Storage` drafts need (injectable for tests). */
export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type StorageResult = { ok: true } | { ok: false; error: unknown };

export const draftKey = (noteId: string): string => `${DRAFT_PREFIX}${noteId}`;

/** `window.localStorage`, or null where it is missing or blocked. */
export function defaultStorage(): DraftStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function isUnverified(v: unknown): v is { rev: string; sent: string } {
  if (!v || typeof v !== 'object') return false;
  const u = v as Record<string, unknown>;
  return typeof u.rev === 'string' && typeof u.sent === 'string';
}

function isDraft(v: unknown, noteId: string): v is Draft {
  if (!v || typeof v !== 'object') return false;
  const d = v as Record<string, unknown>;
  return (
    d.v === 1 &&
    d.noteId === noteId &&
    typeof d.file === 'string' &&
    typeof d.baseRev === 'string' &&
    typeof d.baseText === 'string' &&
    typeof d.text === 'string' &&
    typeof d.updatedAt === 'number' &&
    (d.conflictId === undefined || typeof d.conflictId === 'string') &&
    (d.notSynced === undefined || d.notSynced === true) &&
    (d.unverified === undefined || isUnverified(d.unverified)) &&
    (d.committed === undefined || typeof d.committed === 'string') &&
    (d.gen === undefined || typeof d.gen === 'number') &&
    (d.writer === undefined || typeof d.writer === 'string')
  );
}

/**
 * Drafts hidden while "Keep <other side>"'s Undo is up (round 1, JG): note id
 * to the exact stored JSON. The draft stays in storage until the toast ends
 * (then it is deleted) or Undo (then it shows again); this page reads it as
 * absent meanwhile. In memory only, so a reload shows it again: the only copy
 * of a device-only conflict is never lost to a reload inside the window.
 */
const hiddenDrafts = new Map<string, string>();

/** Hides `draft` (exactly as stored) from this page's readers. */
export function hideDraft(draft: Draft): void {
  hiddenDrafts.set(draft.noteId, JSON.stringify(draft));
}

/** Shows a hidden draft again (Undo, or once it was deleted). */
export function unhideDraft(noteId: string): void {
  hiddenDrafts.delete(noteId);
}

/** True when `raw` is the hidden draft of `noteId` (a newer draft is never hidden). */
export function isHiddenDraft(noteId: string, raw: string): boolean {
  return hiddenDrafts.get(noteId) === raw;
}

/** The stored draft for a note; null when there is none, it is unreadable or hidden. */
export function readDraft(storage: DraftStorage | null, noteId: string): Draft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(draftKey(noteId));
    if (raw === null || isHiddenDraft(noteId, raw)) return null;
    const parsed: unknown = JSON.parse(raw);
    return isDraft(parsed, noteId) ? parsed : null;
  } catch {
    return null;
  }
}

/** The highest session number handed out in this page. */
let lastGen = 0;

/**
 * A number for a new session of `noteId`'s drafts: above every one handed out
 * in this page and above the stored draft's (from an earlier page).
 */
export function newDraftGeneration(storage: DraftStorage | null, noteId: string): number {
  lastGen = Math.max(lastGen, readDraft(storage, noteId)?.gen ?? 0) + 1;
  return lastGen;
}

/** A writer id unique across tabs (round 3, HB). */
export function newWriterId(): string {
  const c = globalThis.crypto;
  // randomUUID needs a secure context; getRandomValues does not.
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  return Array.from(c.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

/** One stored draft exactly: its writer, its generation and its last change. */
export function draftIdentity(d: Draft): string {
  return JSON.stringify([d.writer ?? null, d.gen ?? null, d.updatedAt]);
}

export function writeDraft(storage: DraftStorage | null, draft: Draft): StorageResult {
  if (!storage) return { ok: false, error: new Error('no storage') };
  try {
    storage.setItem(draftKey(draft.noteId), JSON.stringify(draft));
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

/**
 * True when storage holds exactly `expected` (every field, as written): the
 * draft a screen showed is still the one stored (round 1, JA).
 */
export function isStoredDraft(storage: DraftStorage | null, expected: Draft): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(draftKey(expected.noteId)) === JSON.stringify(expected);
  } catch {
    return false;
  }
}

/** Deletes the stored draft only when it is exactly `expected`; true when deleted. */
export function deleteDraftIf(storage: DraftStorage | null, expected: Draft): boolean {
  return isStoredDraft(storage, expected) && deleteDraft(storage, expected.noteId).ok;
}

/** Replaces the stored draft with `next` only when it is exactly `expected`. */
export function replaceDraftIf(
  storage: DraftStorage | null,
  expected: Draft,
  next: Draft,
): boolean {
  return isStoredDraft(storage, expected) && writeDraft(storage, next).ok;
}

/**
 * Writes `draft` back only where nothing is stored for its note (Undo, round
 * 1 JA): a newer draft written meanwhile is never overwritten. True when the
 * draft is stored afterwards (written now, or still there exactly).
 */
export function restoreDraftIfAbsent(storage: DraftStorage | null, draft: Draft): boolean {
  if (!storage) return false;
  try {
    const raw = storage.getItem(draftKey(draft.noteId));
    if (raw !== null) return raw === JSON.stringify(draft);
  } catch {
    return false;
  }
  return writeDraft(storage, draft).ok;
}

export function deleteDraft(storage: DraftStorage | null, noteId: string): StorageResult {
  if (!storage) return { ok: true };
  try {
    storage.removeItem(draftKey(noteId));
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

export interface DraftWriterOptions {
  storage: DraftStorage | null;
  /** The note whose draft this writer keeps. */
  noteId: string;
  /** At most one write per this many ms (default 250). */
  intervalMs?: number;
  /** Called with the error when a write fails; the draft stays pending in memory. */
  onError?: (error: unknown) => void;
  /** Called after a write succeeds. */
  onWritten?: (draft: Draft) => void;
  /** Called after any write or delete succeeds: storage holds what was asked for. */
  onKept?: () => void;
  /**
   * Asked before every write or delete: false leaves storage as it is and
   * drops the pending change (another writer's newer draft is there).
   */
  mayWrite?: () => boolean;
}

export interface DraftWriter {
  /**
   * Marks the draft as changed. `build` is called when the write happens, so
   * it reads the latest text; returning null deletes the stored draft instead.
   */
  schedule(build: () => Draft | null): void;
  /** Writes a pending change now, synchronously. Returns false when storage failed. */
  flush(): boolean;
  /** True while a change is waiting to be written. */
  readonly pending: boolean;
  /** Drops a pending change without writing it. */
  cancel(): void;
}

/**
 * A coalescing draft writer: the first change starts a timer and the write
 * happens when it fires, so storage is written at most once per interval
 * whatever the typing rate; `flush()` writes at once (Done, leave, hidden).
 */
export function createDraftWriter(opts: DraftWriterOptions): DraftWriter {
  const intervalMs = opts.intervalMs ?? 250;
  let build: (() => Draft | null) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function write(): boolean {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    const b = build;
    if (!b) return true;
    if (opts.mayWrite && !opts.mayWrite()) {
      build = null;
      return true;
    }
    const draft = b();
    const res = draft ? writeDraft(opts.storage, draft) : deleteDraft(opts.storage, opts.noteId);
    if (!res.ok) {
      // Keep it pending, so the next flush or change tries again.
      opts.onError?.(res.error);
      return false;
    }
    build = null;
    if (draft) opts.onWritten?.(draft);
    opts.onKept?.();
    return true;
  }

  return {
    schedule(next) {
      build = next;
      if (timer === null) timer = setTimeout(write, intervalMs);
    },
    flush: write,
    get pending() {
      return build !== null;
    },
    cancel() {
      build = null;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}

/**
 * True when `d` only waited for its commit to be pushed (review round 1,
 * JD): a 202's commit is its base, nothing was typed since, no refresh is
 * owed and it is no conflict. After a confirmed push it owes nothing.
 */
export function onlyAwaitedPush(d: Draft): boolean {
  return (
    d.notSynced === true &&
    d.committed !== undefined &&
    d.unverified === undefined &&
    d.conflictId === undefined &&
    d.baseRev === d.committed &&
    d.text === d.baseText
  );
}

/** What `classifyDraft` found for a note being opened. */
export type DraftRestore =
  | { kind: 'none' }
  /** The draft held the server's text: it was deleted silently. */
  | { kind: 'identical' }
  | { kind: 'restore'; draft: Draft };

/** True when the draft carries a save not yet known to have reached the remote. */
export function isPending(draft: Draft): boolean {
  return draft.notSynced === true || draft.unverified !== undefined;
}

/**
 * On opening a note: a draft whose text equals the server text is deleted
 * silently, unless its save is still pending (`isPending`: after a 202 the
 * server serves its own unpushed commit, so equal text proves nothing);
 * any other draft is offered for restoring (whatever its base, so the
 * server's three-way merge decides on save).
 */
export function classifyDraft(
  storage: DraftStorage | null,
  note: { id: string; text: string },
): DraftRestore {
  const draft = readDraft(storage, note.id);
  if (!draft) return { kind: 'none' };
  if (draft.text === note.text && draft.conflictId === undefined && !isPending(draft)) {
    deleteDraft(storage, note.id);
    return { kind: 'identical' };
  }
  return { kind: 'restore', draft };
}

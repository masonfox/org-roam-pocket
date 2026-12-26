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

/**
 * Where "Keep <other side>" sets a conflict's draft aside while its Undo is
 * up (round 2, MA): its own slot, keyed by the note and the conflict, never
 * the note's draft slot, so typing in the editor meanwhile cannot replace it.
 */
export const KEPT_PREFIX = 'orp-kept:';
export const keptKey = (d: Pick<Draft, 'noteId' | 'conflictId'>): string =>
  `${KEPT_PREFIX}${d.noteId}:${d.conflictId ?? ''}`;

const changeListeners = new Set<() => void>();

/** Tells the listeners, later: storage is also written while a screen renders. */
function changed(): void {
  for (const fn of changeListeners) queueMicrotask(fn);
}

/**
 * `fn` runs after a stored draft is written or removed, by this page or by
 * another tab; the returned function unregisters it.
 */
export function onDraftsChanged(fn: () => void): () => void {
  changeListeners.add(fn);
  window.addEventListener('storage', fn);
  return () => {
    changeListeners.delete(fn);
    window.removeEventListener('storage', fn);
  };
}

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
 * Drafts hidden from the status while "Keep <other side>"'s Undo is up (round
 * 1, JG): note id to the exact stored JSON. The draft itself is set aside in
 * its own slot meanwhile (`setAside`, round 2 MA). In memory only, so a
 * reload shows it again as a conflict: the only copy of a device-only
 * conflict is never lost to a reload inside the window.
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

/** The stored draft for a note; null when there is none or it is unreadable. */
export function readDraft(storage: DraftStorage | null, noteId: string): Draft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(draftKey(noteId));
    if (raw === null) return null;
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
    changed();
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
  return slotOf(storage, expected) !== null;
}

/** The slot holding exactly `d`: the note's draft slot or its set-aside slot (MA). */
function slotOf(storage: DraftStorage | null, d: Draft): string | null {
  if (!storage) return null;
  try {
    const raw = JSON.stringify(d);
    if (storage.getItem(draftKey(d.noteId)) === raw) return draftKey(d.noteId);
    if (d.conflictId !== undefined && storage.getItem(keptKey(d)) === raw) return keptKey(d);
  } catch {
    return null;
  }
  return null;
}

/** Deletes the stored draft only when it is exactly `expected`; true when deleted. */
export function deleteDraftIf(storage: DraftStorage | null, expected: Draft): boolean {
  const slot = slotOf(storage, expected);
  if (!storage || slot === null) return false;
  try {
    storage.removeItem(slot);
    changed();
    return true;
  } catch {
    return false;
  }
}

/**
 * Replaces the stored draft with `next` only when it is exactly `expected`.
 * A set-aside draft goes back to the note's slot when that is free, and
 * otherwise stays aside under its new conflict (newer typing is never
 * replaced).
 */
export function replaceDraftIf(
  storage: DraftStorage | null,
  expected: Draft,
  next: Draft,
): boolean {
  const slot = slotOf(storage, expected);
  if (!storage || slot === null) return false;
  if (slot === draftKey(expected.noteId)) return writeDraft(storage, next).ok;
  try {
    const target =
      storage.getItem(draftKey(next.noteId)) === null ? draftKey(next.noteId) : keptKey(next);
    storage.setItem(target, JSON.stringify(next));
    if (target !== slot) storage.removeItem(slot);
    changed();
    return true;
  } catch {
    return false;
  }
}

/**
 * "Keep <other side>" (round 2, MA): moves exactly `draft` out of the note's
 * draft slot into its own slot (`keptKey`) until the Undo window ends. True
 * when it is set aside afterwards (moved now, or already there).
 */
export function setAside(storage: DraftStorage | null, draft: Draft): boolean {
  const slot = slotOf(storage, draft);
  if (!storage || slot === null || draft.conflictId === undefined) return false;
  if (slot === keptKey(draft)) return true;
  try {
    storage.setItem(keptKey(draft), JSON.stringify(draft));
    storage.removeItem(slot);
    changed();
    return true;
  } catch {
    return false;
  }
}

/**
 * Undo (round 2, MA): a set-aside draft goes back to the note's draft slot
 * when nothing is stored there. When newer typing is there it stays where it
 * is and is offered through its conflict, so both are kept.
 */
export function restoreSetAside(storage: DraftStorage | null, draft: Draft): void {
  if (!storage || slotOf(storage, draft) !== keptKey(draft)) return;
  try {
    if (storage.getItem(draftKey(draft.noteId)) !== null) return;
    if (writeDraft(storage, draft).ok) storage.removeItem(keptKey(draft));
  } catch {
    // Left aside: still offered through its conflict.
  }
}

export function deleteDraft(storage: DraftStorage | null, noteId: string): StorageResult {
  if (!storage) return { ok: true };
  try {
    storage.removeItem(draftKey(noteId));
    changed();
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
 * True when `d` still matters to a note whose file holds `text`: it is a
 * conflict, its save is owed, or it holds other text.
 */
export function draftWaits(d: Draft, text: string): boolean {
  return d.conflictId !== undefined || isPending(d) || d.text !== text;
}

/**
 * On opening a note: a draft whose text equals the server text is deleted
 * silently, unless its save is still pending (`isPending`: after a 202 the
 * server serves its own unpushed commit, so equal text proves nothing);
 * any other draft is offered for restoring (whatever its base, so the
 * server's three-way merge decides on save).
 *
 * A note from the device's copy (`fromCache`) proves nothing about the
 * server's text (batch 11 round 2, QA): a draft equal to it is kept and
 * reported as `none`, to be classified once the server's note arrives.
 */
export function classifyDraft(
  storage: DraftStorage | null,
  note: { id: string; text: string; fromCache?: string | undefined },
): DraftRestore {
  const draft = readDraft(storage, note.id);
  if (!draft) return { kind: 'none' };
  if (!draftWaits(draft, note.text)) {
    if (note.fromCache !== undefined) return { kind: 'none' };
    deleteDraft(storage, note.id);
    return { kind: 'identical' };
  }
  return { kind: 'restore', draft };
}

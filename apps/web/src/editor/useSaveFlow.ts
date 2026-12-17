/**
 * The editor's save flow (batch 6, task 6.4): local drafts, the save triggers
 * (5 s idle, Done / Mod-s, leaving the note, page hidden), one save in flight
 * per note with one follow-up queued, the response → status mapping, and
 * folding server-merged text back into the editor.
 *
 * The flow itself is `SaveController` (plain TypeScript, no React); the
 * `useSaveFlow` hook owns one per note and wires the window listeners.
 */
import { diff } from '@codemirror/merge';
import { ChangeSet, Text } from '@codemirror/state';
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { NoteResponse, NotesApi, SaveResult } from '../api/client';
import type { SyncStatus } from '../sync/status';
import { currentDevice } from './device';
import {
  classifyDraft,
  createDraftWriter,
  defaultStorage,
  draftIdentity,
  isPending,
  newDraftGeneration,
  newWriterId,
  readDraft,
  type Draft,
  type DraftRestore,
  type DraftStorage,
  type DraftWriter,
} from './drafts';
import { beginSave, queueSettled } from './pending-saves';
import { onPushConfirmed } from './push-confirmed';

/** Idle time after the last change before a save starts. */
export const IDLE_SAVE_MS = 5000;
/** Bodies larger than this skip `keepalive` on unload (browser limit 64 KB). */
export const KEEPALIVE_MAX_BYTES = 60 * 1024;

// Sentences shown with Not synced (wording is open item 13).
export const OFFLINE_MESSAGE = 'No connection. Your text is kept on this device.';
export const UNKNOWN_BASE_MESSAGE =
  'This draft was started from a version the server no longer has.';
export const STORAGE_MESSAGE = 'This device could not keep a draft copy. Saving now.';
/**
 * The section field when its draft could not be kept on this device (round 2,
 * GB): it stays open with the text, Save again and Discard.
 */
export const DRAFT_NOT_KEPT = "Couldn't keep a copy on this device. Save again or copy your text.";
/** A restored draft whose save had not reached the remote (C07). */
export const PENDING_MESSAGE = 'This change has not synced yet. Save sends it again.';

// --- folding server text back in -------------------------------------------

/** Line separator: `\n` only, so a `\r` stays in the line text (byte preservation). */
const SEP = '\n';

function changesBetween(a: string, b: string): ChangeSet {
  if (a === b) return ChangeSet.empty(a.length);
  const specs = diff(a, b).map((c) => ({
    from: c.fromA,
    to: c.toA,
    insert: b.slice(c.fromB, c.toB),
  }));
  return ChangeSet.of(specs, a.length, SEP);
}

export interface FoldResult {
  /** The editor text after folding the server's changes in. */
  text: string;
  /** The changes to apply to `current` (empty when the server took `sent` as is). */
  changes: ChangeSet;
}

/**
 * The lines of `doc` (1-based, first and last) each change of `set` touches.
 * An insertion touches the line it is inserted in. A change of whole lines
 * (from one line start to another) that inserts nothing or ends its insert
 * with a line break does not touch the line after it; any other change ending
 * just after a line break joins that line, so it touches it.
 */
function touchedLines(set: ChangeSet, doc: Text): [number, number][] {
  const lines: [number, number][] = [];
  const atLineStart = (pos: number) => doc.lineAt(pos).from === pos;
  set.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const first = doc.lineAt(fromA).number;
    let last = first;
    if (toA > fromA) {
      const endsLine = inserted.length === 0 || inserted.sliceString(inserted.length - 1) === SEP;
      const wholeLines = atLineStart(fromA) && atLineStart(toA) && endsLine;
      last = doc.lineAt(wholeLines ? toA - 1 : toA).number;
    }
    lines.push([first, last]);
  });
  return lines;
}

/**
 * True when a change of `a` and a change of `b` (both over `doc`) touch a
 * common line. Lines, not characters: the server's three-way merge
 * (`git merge-file`) also works by line, so two edits of one line are never
 * joined here either.
 */
function overlap(a: ChangeSet, b: ChangeSet, doc: Text): boolean {
  const la = touchedLines(a, doc);
  const lb = touchedLines(b, doc);
  return la.some(([f1, l1]) => lb.some(([f2, l2]) => f1 <= l2 && f2 <= l1));
}

/**
 * The server saved `sent` and holds `server` (upstream edits merged in); the
 * editor meanwhile moved on to `current`. Returns the server's own changes
 * (sent → server), mapped through the local edits (sent → current), so they
 * can be applied to `current` without undoing any typing.
 *
 * Returns null when a server change and a local change touch a common line
 * (review decision C03): the two are never joined (red → blue upstream and
 * red → green typed gave "gblueen"); the caller treats it as a conflict.
 */
export function foldRemote(sent: string, server: string, current: string): FoldResult | null {
  const remote = changesBetween(sent, server);
  if (remote.empty) return { text: current, changes: ChangeSet.empty(current.length) };
  const local = changesBetween(sent, current);
  if (overlap(remote, local, Text.of(sent.split(SEP)))) return null;
  const changes = remote.map(local);
  const text = changes.apply(Text.of(current.split(SEP))).toString();
  return { text, changes };
}

// --- the controller ----------------------------------------------------------

/** The same draft: every field but `updatedAt`. */
function sameDraft(a: Draft, b: Draft): boolean {
  return (
    a.v === b.v &&
    a.noteId === b.noteId &&
    a.file === b.file &&
    a.baseRev === b.baseRev &&
    a.baseText === b.baseText &&
    a.text === b.text &&
    a.conflictId === b.conflictId &&
    a.notSynced === b.notSynced &&
    a.unverified?.rev === b.unverified?.rev &&
    a.unverified?.sent === b.unverified?.sent &&
    a.committed === b.committed &&
    a.gen === b.gen &&
    a.writer === b.writer
  );
}

/** The note as the editor opened it. */
export interface SaveFlowNote {
  id: string;
  file: string;
  rev: string;
  text: string;
}

export interface SaveFlowState {
  status: SyncStatus;
  /** The sentence shown with Not synced; null otherwise. */
  message: string | null;
  /** True after a conflict: the editor must not accept typing. */
  readOnly: boolean;
  conflictId: string | null;
  /**
   * The last draft write failed (storage full, private mode, disabled): the
   * only copy of the text is in memory until a write or a save succeeds.
   */
  draftFailed: boolean;
}

export interface SaveFlowDeps {
  api: Pick<NotesApi, 'saveNote' | 'getNote'>;
  /** The editor's current text. */
  getText: () => string;
  /**
   * Applies merged server changes to the editor (dispatch with the `remote`
   * annotation, outside undo history). `text` is the editor text afterwards.
   */
  applyRemote: (changes: ChangeSet, text: string) => void;
  /**
   * Told of every status change, by the controller itself: also after the
   * editor unmounted, so a save started on the way out (Back) still reports
   * how it ended (C21).
   */
  onStatus?: (status: SyncStatus, message: string | null) => void;
}

export interface SaveControllerOptions extends SaveFlowDeps {
  note: SaveFlowNote;
  now?: () => number;
  storage?: DraftStorage | null;
  device?: string;
  idleMs?: number;
  draftIntervalMs?: number;
  /**
   * Commits only on `saveNow` (the section field on Today, batch 9 round 1):
   * typing keeps the draft on this device, and no idle save, leave, `online`
   * or storage failure sends anything, so Cancel discards what was typed.
   */
  manual?: boolean;
}

const INITIAL: SaveFlowState = {
  status: { kind: 'saved' },
  message: null,
  readOnly: false,
  conflictId: null,
  draftFailed: false,
};

export class SaveController {
  private deps: SaveFlowDeps;
  private readonly note: SaveFlowNote;
  private readonly now: () => number;
  private readonly storage: DraftStorage | null;
  private readonly device: string;
  private readonly idleMs: number;
  private readonly manual: boolean;
  private readonly writer: DraftWriter;
  /** This session's draft generation (see `Draft.gen`). */
  private readonly gen: number;
  /** This controller's id, unique across tabs (see `Draft.writer`). */
  private readonly writerId = newWriterId();
  /**
   * Other writers' stored drafts (`draftIdentity`) this controller has taken
   * over: adopted, or typed over. Only these may be replaced (round 3, HB).
   */
  private readonly observed = new Set<string>();
  /** Typing since the last draft write: the next write takes over what is stored. */
  private typedSinceWrite = false;

  /** The commit and text the next save is based on. */
  private base: { rev: string; text: string };
  /** The text the server is known to hold (last 200). */
  private savedText: string;
  /**
   * A commit this controller made whose text no refresh has served yet (the
   * refresh after it failed or served another revision). The next save is
   * not sent on a base older than it: see `verify`.
   */
  private unverified: { rev: string; sent: string } | null = null;
  /** The last save did not reach the remote: retry even with no new typing. */
  private needsRetry = false;
  /** The commit a save answered 202 for, not yet known pushed (round 1, JD). */
  private committedRev: string | null = null;
  /** Unregisters from confirmed pushes (dispose). */
  private readonly unlistenPush: () => void;
  /** A restored draft waits for typing or an explicit save. */
  private restoredIdle = false;
  /**
   * The restored draft carries a save still owed (C07): leaving retries it,
   * unlike an ordinary untouched restored draft; idle and `online` do not.
   */
  private restoredPending = false;
  /** Document changes so far (`onChange`). */
  private edits = 0;
  /**
   * `edits` when the last save that ended Not synced took its text; null
   * after a success. Leaving
   * does not repeat that save while nothing was typed since (C18: Done ending
   * in 202, 403 or offline, then the unmount, sent it twice).
   */
  private failedAt: number | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;
  private queued = false;
  /** The last draft this controller wrote (or restored): what it may delete. */
  private ownDraft: Draft | null = null;
  /** True during `flushDraft`: a storage failure then starts no save. */
  private quietFlush = false;
  private state: SaveFlowState = INITIAL;
  private readonly listeners = new Set<() => void>();

  constructor(opts: SaveControllerOptions) {
    this.deps = {
      api: opts.api,
      getText: opts.getText,
      applyRemote: opts.applyRemote,
      ...(opts.onStatus ? { onStatus: opts.onStatus } : {}),
    };
    this.note = opts.note;
    this.now = opts.now ?? Date.now;
    this.storage = opts.storage === undefined ? defaultStorage() : opts.storage;
    this.device = opts.device ?? currentDevice();
    this.idleMs = opts.idleMs ?? IDLE_SAVE_MS;
    this.manual = opts.manual ?? false;
    this.base = { rev: opts.note.rev, text: opts.note.text };
    this.savedText = opts.note.text;
    this.gen = newDraftGeneration(this.storage, opts.note.id);
    this.writer = createDraftWriter({
      storage: this.storage,
      noteId: opts.note.id,
      ...(opts.draftIntervalMs === undefined ? {} : { intervalMs: opts.draftIntervalMs }),
      onError: () => this.storageFailed(),
      onWritten: (draft) => {
        this.ownDraft = draft;
      },
      onKept: () => {
        this.typedSinceWrite = false;
        if (this.state.draftFailed) this.set({ draftFailed: false });
      },
      mayWrite: () => this.mayWrite(),
    });
    this.unlistenPush = onPushConfirmed(() => this.pushConfirmed());
  }

  /**
   * A push was confirmed (round 1, JD): the commit the last 202 made is on
   * the remote. When this flow owes nothing else (its base is that commit,
   * nothing typed since, no save out, no refresh owed) it is Saved and its
   * draft goes; otherwise it stays as it is. Returns true while a save is
   * still owed.
   */
  private pushConfirmed(): boolean {
    if (!this.needsRetry) return false;
    if (this.unverified !== null && this.inFlight === null && this.state.conflictId === null) {
      // The 202's follow-up read failed (round 2, MD): read the note now.
      void this.reconcileUnverified(this.unverified);
      return true;
    }
    const awaited =
      this.committedRev !== null &&
      this.inFlight === null &&
      this.unverified === null &&
      this.state.conflictId === null &&
      this.base.rev === this.committedRev &&
      this.deps.getText() === this.base.text;
    if (!awaited) return true;
    this.committedRev = null;
    this.savedText = this.base.text;
    this.restoredPending = false;
    this.markSaved();
    return false;
  }

  /**
   * After a confirmed push, a 202 commit no refresh served yet (round 2,
   * MD): when the note is that commit with exactly the text sent, it becomes
   * the base and nothing more is owed for it. Saved when nothing was typed
   * since; newer typing (or a conflict, a save out) stays as it is.
   */
  private async reconcileUnverified(pending: { rev: string; sent: string }): Promise<void> {
    let fresh: NoteResponse;
    try {
      fresh = await this.deps.api.getNote(this.note.id);
    } catch {
      return;
    }
    if (this.unverified !== pending || this.inFlight !== null || this.state.conflictId !== null) {
      return;
    }
    if (fresh.rev !== pending.rev || fresh.text !== pending.sent) return;
    this.base = { rev: fresh.rev, text: fresh.text };
    this.unverified = null;
    this.savedText = fresh.text;
    if (this.deps.getText() !== fresh.text) {
      this.persistOutcome();
      return;
    }
    this.committedRev = null;
    this.restoredPending = false;
    this.markSaved();
  }

  /** Replaces the callbacks (the hook keeps them current every render). */
  setDeps(deps: SaveFlowDeps): void {
    this.deps = deps;
  }

  // State for React (useSyncExternalStore).
  getState = (): SaveFlowState => this.state;
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private set(next: Partial<SaveFlowState>): void {
    const before = this.state;
    this.state = { ...this.state, ...next };
    for (const fn of [...this.listeners]) fn();
    const { status, message } = this.state;
    if (status !== before.status || message !== before.message) {
      this.deps.onStatus?.(status, message);
    }
  }

  /** True when there is something to send. */
  get dirty(): boolean {
    return this.needsRetry || this.deps.getText() !== this.savedText;
  }

  /**
   * The draft for the current text, or null when there is nothing to keep.
   * While a save is in flight the server may soon hold other text than
   * `savedText`, so a buffer back at `savedText` (an undo) is kept too.
   */
  private buildDraft = (): Draft | null => {
    const text = this.deps.getText();
    const conflictId = this.state.conflictId;
    const settled = this.inFlight === null;
    if (text === this.savedText && !this.needsRetry && conflictId === null && settled) {
      return null;
    }
    return {
      v: 1,
      noteId: this.note.id,
      file: this.note.file,
      baseRev: this.base.rev,
      baseText: this.base.text,
      text,
      updatedAt: this.now(),
      ...(conflictId === null ? {} : { conflictId }),
      ...(this.needsRetry ? { notSynced: true as const } : {}),
      ...(this.unverified ? { unverified: { ...this.unverified } } : {}),
      ...(this.needsRetry && this.committedRev !== null ? { committed: this.committedRev } : {}),
      gen: this.gen,
      writer: this.writerId,
    };
  };

  /**
   * The one guard of every draft write and delete (round 3, HB): the stored
   * draft is absent, this controller's own, or one it has observed (adopted,
   * or typed over in this field). Anything else is a newer draft of another
   * tab or session, and a late outcome, Close, the unmount flush or Discard
   * leaves it alone.
   */
  private mayWrite(): boolean {
    const stored = readDraft(this.storage, this.note.id);
    if (stored === null || stored.writer === this.writerId) return true;
    if (this.typedSinceWrite) this.observed.add(draftIdentity(stored));
    return this.observed.has(draftIdentity(stored));
  }

  /** Writes (or deletes) the draft now. False when storage failed. */
  private persistNow(): boolean {
    this.writer.schedule(this.buildDraft);
    return this.writer.flush();
  }

  /**
   * A save's outcome (Not synced, Conflict, a 202's commit, Saved with typing
   * since) stored with the draft. Through the writer's guard (`mayWrite`): a
   * newer draft of another tab or session is never overwritten (round 2, GC;
   * round 3, HB), and a late outcome then only updates this flow's state.
   */
  private persistOutcome(): void {
    this.persistNow();
  }

  /**
   * Writes the draft again now, sending nothing (the section field's Save
   * again after a conflict whose draft could not be kept). True once kept.
   */
  keepDraft(): boolean {
    return this.persistNow();
  }

  /**
   * The draft this flow would store now, or null when there is nothing to
   * keep: the shell holds it when storage could not (round 3, HC).
   */
  snapshot(): Draft | null {
    return this.buildDraft();
  }

  private storageFailed(): void {
    // Every mode knows the copy is only in memory (the section field stays open on it).
    if (!this.state.draftFailed) this.set({ draftFailed: true });
    // The draft stays in memory (the writer keeps it pending); save at once,
    // unless that save has just failed with nothing typed since (C18).
    // Not from `flushDraft` (unmount cleanup, StrictMode replay): the
    // deferred `leave` decides whether to send (V6).
    if (this.manual || this.quietFlush || this.inFlight || this.state.conflictId !== null) return;
    if (this.failedAt === this.edits) return;
    this.set({ status: { kind: 'not-synced' }, message: STORAGE_MESSAGE });
    void this.save();
  }

  private clearIdle(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  /** Every document change (not the ones `applyRemote` makes). */
  onChange(): void {
    if (this.state.readOnly) return;
    this.edits++;
    this.restoredIdle = false;
    this.typedSinceWrite = true;
    this.writer.schedule(this.buildDraft);
    this.clearIdle();
    if (this.manual) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      void this.save();
    }, this.idleMs);
  }

  /** Done or Mod-s: save at once. */
  saveNow(): Promise<void> {
    this.restoredIdle = false;
    this.clearIdle();
    this.persistNow();
    return this.save();
  }

  /**
   * Leaving the note (route change, Back, Read, unmount, page hidden): flush
   * the draft synchronously and start a save, with `keepalive` when the body
   * is small enough. A restored draft nobody touched stays a draft (unless
   * its save is still owed, C07), and a save that just ended Not synced is
   * not repeated while nothing was typed since (C18).
   */
  leave(): Promise<void> {
    this.flushDraft();
    const untouched = this.restoredIdle && !this.restoredPending;
    const justFailed = this.failedAt === this.edits;
    if (this.manual || untouched || justFailed || this.state.conflictId !== null || !this.dirty) {
      return this.inFlight ?? Promise.resolve();
    }
    const body = JSON.stringify({
      text: this.deps.getText(),
      baseRev: this.base.rev,
      device: this.device,
    });
    const keepalive = new TextEncoder().encode(body).length <= KEEPALIVE_MAX_BYTES;
    return this.save({ keepalive });
  }

  /**
   * Stops the idle timer and writes the draft now, sending nothing, also when
   * storage fails: the caller (`leave`) decides whether to send.
   */
  flushDraft(): void {
    this.clearIdle();
    if (!this.writer.pending && !this.dirty) return;
    this.quietFlush = true;
    try {
      this.persistNow();
    } finally {
      this.quietFlush = false;
    }
  }

  /** Back online: retry a save that did not get through. */
  onOnline(): void {
    if (this.manual || this.restoredIdle || this.state.conflictId !== null || !this.dirty) return;
    void this.save();
  }

  /**
   * Starts a save unless one is in flight, in which case one follow-up is
   * queued. Resolves when the save (and any follow-up) has finished.
   */
  save(opts: { keepalive?: boolean } = {}): Promise<void> {
    if (this.state.conflictId !== null) return Promise.resolve();
    if (this.inFlight) {
      this.queued = true;
      return this.inFlight;
    }
    if (!this.dirty) return Promise.resolve();
    // The note is owned by this save until it settles, on any screen (GC).
    const end = beginSave(this.note.id);
    const run = this.loop(opts.keepalive ?? false).finally(() => {
      this.inFlight = null;
      end();
    });
    this.inFlight = run;
    return run;
  }

  private async loop(keepalive: boolean): Promise<void> {
    let ka = keepalive;
    // Registered (`save`), then admitted once the queue's replay is not out (PK).
    const settled = queueSettled();
    if (settled) await settled;
    do {
      this.queued = false;
      await this.saveOnce(ka);
      ka = false;
    } while (this.queued && this.state.conflictId === null && this.dirty);
    this.queued = false;
  }

  private async saveOnce(keepalive: boolean): Promise<void> {
    // The typing a failure covers (C18): what was typed by the time this
    // save took its text, not later typing while it was out.
    const startEdits = this.edits;
    // Offline, an open editor keeps its text and starts no write (review
    // round 1, PE): Not synced, retried when the connection returns.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return this.notSynced(OFFLINE_MESSAGE, startEdits);
    }
    this.set({ status: { kind: 'saving' }, message: null });
    if (this.unverified) {
      // Never sent on the older base: that would merge as if this commit
      // had not happened (an undo of it would be lost, yet reported Saved).
      const verified = await this.verify();
      if (verified === 'conflict') return;
      if (verified === 'offline') return this.notSynced(OFFLINE_MESSAGE, startEdits);
      if (!this.dirty) return this.markSaved();
    }
    const sent = this.deps.getText();
    const sentEdits = this.edits;
    const baseRev = this.base.rev;
    let res: SaveResult;
    try {
      res = await this.deps.api.saveNote(
        this.note.id,
        { text: sent, baseRev, device: this.device },
        keepalive ? { keepalive: true } : {},
      );
    } catch {
      res = { kind: 'offline' };
    }
    switch (res.kind) {
      case 'saved':
        return this.saved(sent, res.rev);
      case 'conflict':
        return this.conflict(res.conflictId);
      case 'not-synced':
        // Committed on the server, not pushed: that commit becomes the base
        // only once its text is known (see `adopt`). Until the refresh
        // answers the commit is pending and unverified, stored with the draft
        // at once, so a reload meanwhile still owes it (C07).
        if (res.rev) {
          this.needsRetry = true;
          this.committedRev = res.rev;
          this.unverified = { rev: res.rev, sent };
          this.persistOutcome();
          if ((await this.adopt(sent, res.rev)) === 'conflict') return;
        }
        return this.notSynced(res.message, sentEdits);
      case 'offline':
        return this.notSynced(OFFLINE_MESSAGE, sentEdits);
      case 'refused':
        return this.notSynced(
          res.status === 400 && /baseRev is not a known commit/.test(res.message)
            ? UNKNOWN_BASE_MESSAGE
            : res.message,
          sentEdits,
        );
    }
  }

  /**
   * A conflict: read-only, the draft kept (marked with `conflictId`), nothing
   * more sent until the conflict view (batch 10). A 409 gives the server's id;
   * an overlap found while folding server text in (`foldIn`) has no server
   * record and uses `local:<rev>`.
   */
  private conflict(conflictId: string): void {
    this.clearIdle();
    this.committedRev = null;
    this.unverified = null;
    this.set({ status: { kind: 'conflict' }, message: null, readOnly: true, conflictId });
    this.persistOutcome();
  }

  /** `edits`: the edit count when the failed save took its text. */
  private notSynced(message: string, edits: number): void {
    this.needsRetry = true;
    this.failedAt = edits;
    this.set({ status: { kind: 'not-synced' }, message });
    this.persistOutcome();
  }

  /**
   * The server committed `sent` as `rev`, possibly merged with upstream
   * edits. A base must pair a revision with that revision's own text, so
   * `rev` becomes the base only when a refresh serves exactly `rev`: its text
   * is folded into the editor and taken as the base text. When the refresh
   * fails or serves another revision, the commit is remembered as unverified
   * and nothing is folded; the next save first refreshes (`verify`), and is
   * never sent on the older base (which would merge as if the commit had not
   * happened) nor as a whole text against `rev` (which would undo upstream
   * edits). Returns 'adopted' when `rev` was adopted, 'conflict' when its
   * text overlaps typing done since (see `foldIn`).
   */
  private async adopt(sent: string, rev: string): Promise<'adopted' | 'unverified' | 'conflict'> {
    let fresh: NoteResponse;
    try {
      fresh = await this.deps.api.getNote(this.note.id);
    } catch {
      this.unverified = { rev, sent };
      return 'unverified';
    }
    if (fresh.rev !== rev) {
      this.unverified = { rev, sent };
      return 'unverified';
    }
    return this.foldIn(sent, fresh) ? 'adopted' : 'conflict';
  }

  /**
   * Folds `fresh` (which holds `sent` as committed) into the editor; it
   * becomes the base. When the server's changes and the typing done since
   * touch a common line (C03) nothing is folded, the base stays the one the
   * save was sent on, and the flow enters the conflict state: returns false.
   */
  private foldIn(sent: string, fresh: { rev: string; text: string }): boolean {
    if (fresh.text !== sent) {
      const fold = foldRemote(sent, fresh.text, this.deps.getText());
      if (!fold) {
        this.conflict(`local:${fresh.rev}`);
        return false;
      }
      if (!fold.changes.empty) this.deps.applyRemote(fold.changes, fold.text);
    }
    this.base = { rev: fresh.rev, text: fresh.text };
    this.unverified = null;
    return true;
  }

  /**
   * Before a save after an unverified commit: a refresh now. When it serves
   * that commit, or a later one (the server only moves forward from it),
   * its text is folded in and becomes the base, as `adopt` does, and the
   * server is known to hold it. Returns 'offline' when no refresh is
   * possible (the caller keeps the draft and sends nothing), 'conflict' when
   * the refreshed text overlaps typing done since (nothing sent either).
   */
  private async verify(): Promise<'ok' | 'offline' | 'conflict'> {
    const pending = this.unverified;
    if (!pending) return 'ok';
    let fresh: NoteResponse;
    try {
      fresh = await this.deps.api.getNote(this.note.id);
    } catch {
      return 'offline';
    }
    if (!this.foldIn(pending.sent, fresh)) return 'conflict';
    this.savedText = fresh.text;
    return 'ok';
  }

  private async saved(sent: string, rev: string): Promise<void> {
    const adopted = await this.adopt(sent, rev);
    if (adopted === 'conflict') return;
    // Not adopted: the server holds at least what was sent (merged), so the
    // sent text is what needs no new save.
    this.savedText = adopted === 'adopted' ? this.base.text : sent;
    this.markSaved();
  }

  private markSaved(): void {
    this.needsRetry = false;
    this.committedRev = null;
    this.failedAt = null;
    this.set({ status: { kind: 'saved' }, message: null });
    if (this.deps.getText() === this.savedText) {
      // The server holds the text: nothing is left to keep.
      this.deleteOwnDraft();
      if (this.state.draftFailed) this.set({ draftFailed: false });
    } else {
      this.persistOutcome();
    }
  }

  /**
   * Deletes the stored draft only when it is absent or still the one this
   * controller last wrote: another tab, or the note reopened, may have stored
   * a newer draft meanwhile (text alone does not tell: every field counts,
   * the pending markers too).
   */
  private deleteOwnDraft(): void {
    const stored = readDraft(this.storage, this.note.id);
    const own = this.ownDraft;
    this.writer.cancel();
    if (stored === null || (own !== null && sameDraft(stored, own))) {
      this.removeDraft();
      this.ownDraft = null;
    }
  }

  /** Deletes the stored draft through the guarded writer, starting no save. */
  private removeDraft(): void {
    this.quietFlush = true;
    try {
      this.writer.schedule(() => null);
      this.writer.flush();
    } finally {
      this.quietFlush = false;
    }
  }

  /**
   * On opening the note: an identical draft is deleted silently (unless its
   * save is pending); any other draft becomes the base of this flow (its
   * original `baseRev`, so the server's three-way merge decides) and waits
   * for typing or `saveNow`. The caller then shows `draft.text` in the editor.
   */
  restoreDraft(note: { id: string; text: string } = this.note): DraftRestore {
    const found = classifyDraft(this.storage, note);
    if (found.kind === 'restore') this.adoptDraft(found.draft);
    return found;
  }

  /**
   * Takes a draft the caller already classified (the note screen, against
   * the server's text) as this flow's base, as `restoreDraft` does.
   */
  adoptDraft(draft: Draft): void {
    this.ownDraft = draft;
    this.observed.add(draftIdentity(draft));
    // Taking over a writer's session: its older stored draft too (a draft the
    // shell kept when storage failed is newer than what storage holds).
    const stored = readDraft(this.storage, this.note.id);
    if (stored && stored.writer !== undefined && stored.writer === draft.writer) {
      this.observed.add(draftIdentity(stored));
    }
    this.base = { rev: draft.baseRev, text: draft.baseText };
    this.savedText = draft.baseText;
    this.restoredIdle = true;
    if (draft.conflictId !== undefined) {
      this.set({
        status: { kind: 'conflict' },
        message: null,
        readOnly: true,
        conflictId: draft.conflictId,
      });
    } else if (isPending(draft)) {
      // C07: a save that had not reached the remote is owed again (even with
      // the same text), after a refresh first when its commit is unverified.
      // Not sent until Save, Done, typing (idle) or leaving.
      this.needsRetry = true;
      this.unverified = draft.unverified ? { ...draft.unverified } : null;
      this.committedRev = draft.committed ?? null;
      this.restoredPending = true;
      this.set({ status: { kind: 'not-synced' }, message: PENDING_MESSAGE });
    }
  }

  /**
   * Discard: deletes the draft; the caller shows `server` (the note as a GET
   * served it, rev and text together; by default the note opened) again.
   * Refused (returns false, nothing changed) after a conflict, where that
   * draft stays until the conflict is resolved (unless it could not be kept
   * on this device: then only an explicit Discard ends it), and while a save
   * is in flight, which may push the draft's text: going back to `server`
   * then would revert it (V7).
   */
  discardDraft(server: { rev: string; text: string } = this.note): boolean {
    if (this.inFlight !== null) return false;
    if (this.state.conflictId !== null && !this.state.draftFailed) return false;
    this.clearIdle();
    this.writer.cancel();
    this.removeDraft();
    this.base = { rev: server.rev, text: server.text };
    this.savedText = server.text;
    this.needsRetry = false;
    this.failedAt = null;
    this.unverified = null;
    this.committedRev = null;
    this.restoredIdle = false;
    this.restoredPending = false;
    this.set(INITIAL);
    return true;
  }

  /** Stops the idle timer (unmount); a save in flight still completes. */
  dispose(): void {
    this.clearIdle();
    this.unlistenPush();
  }
}

// --- the hook ------------------------------------------------------------------

export interface UseSaveFlowOptions extends SaveFlowDeps {
  note: SaveFlowNote;
  now?: () => number;
  storage?: DraftStorage | null;
  device?: string;
  /** See `SaveControllerOptions.manual`. */
  manual?: boolean;
}

export interface SaveFlow extends SaveFlowState {
  onChange(): void;
  saveNow(): Promise<void>;
  leave(): Promise<void>;
  restoreDraft(note?: { id: string; text: string }): DraftRestore;
  adoptDraft(draft: Draft): void;
  discardDraft(server?: { rev: string; text: string }): boolean;
  keepDraft(): boolean;
  snapshot(): Draft | null;
  /** The state right now (not the last rendered one). */
  current(): SaveFlowState;
}

/**
 * One save flow per note. Listens for `visibilitychange` → hidden and
 * `pagehide` (leave), `online` (retry), and leaves on unmount.
 */
export function useSaveFlow(opts: UseSaveFlowOptions): SaveFlow {
  const { note, now, storage, device, manual, api, getText, applyRemote, onStatus } = opts;
  const controller = useMemo(
    () =>
      new SaveController({
        note,
        api,
        getText,
        applyRemote,
        ...(onStatus ? { onStatus } : {}),
        ...(now ? { now } : {}),
        ...(storage === undefined ? {} : { storage }),
        ...(device ? { device } : {}),
        ...(manual ? { manual } : {}),
      }),
    // A new controller per note; the callbacks are kept current below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [note.id],
  );
  /** The unmount save not yet started: StrictMode's effect replay cancels it. */
  const pendingLeave = useRef<{ controller: SaveController; cancel: () => void } | null>(null);
  useLayoutEffect(() => {
    controller.setDeps({ api, getText, applyRemote, ...(onStatus ? { onStatus } : {}) });
  });

  useEffect(() => {
    // Set up again for the same controller (development effect replay, not
    // an unmount): the save the cleanup deferred must not start.
    if (pendingLeave.current?.controller === controller) pendingLeave.current.cancel();
    pendingLeave.current = null;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void controller.leave();
    };
    const onPageHide = () => void controller.leave();
    const onOnline = () => controller.onOnline();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('online', onOnline);
      // The draft is written now; the save starts after a microtask, so a
      // replayed setup (StrictMode) can cancel it: a restored pending draft
      // is never sent with no user action (C07).
      controller.flushDraft();
      controller.dispose();
      let cancelled = false;
      pendingLeave.current = { controller, cancel: () => (cancelled = true) };
      queueMicrotask(() => {
        if (cancelled) return;
        if (pendingLeave.current?.controller === controller) pendingLeave.current = null;
        void controller.leave();
      });
    };
  }, [controller]);

  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  return useMemo(
    () => ({
      ...state,
      onChange: () => controller.onChange(),
      saveNow: () => controller.saveNow(),
      leave: () => controller.leave(),
      restoreDraft: (n?: { id: string; text: string }) => controller.restoreDraft(n),
      adoptDraft: (d: Draft) => controller.adoptDraft(d),
      discardDraft: (server?: { rev: string; text: string }) => controller.discardDraft(server),
      keepDraft: () => controller.keepDraft(),
      snapshot: () => controller.snapshot(),
      current: () => controller.getState(),
    }),
    [state, controller],
  );
}

/**
 * Batch 11, tasks 11.2 to 11.4, and tasks 3.1 to 3.3 of `queue-first-journal-adds`
 * (offline-queue "Queue new journal text", "Append-only replay", "Replay is
 * idempotent", "Flush triggers", "Queue durability and visibility", "A sent
 * entry stays until the day shows it", "Failures that may clear retry on a
 * timer", "A refused entry does not block later entries", "Recover a refused
 * entry"; design D5, D7, D12, and decisions 3 to 5).
 *
 * An entry is new journal text captured while the journal write could not
 * be sent: a new topic, or a subtopic under a topic the user saw. It keeps the
 * day it was captured on (D12) and the device-local time, and it is stored in
 * IndexedDB before the composer lets go of the text; if the device refuses,
 * the text stays in the composer with the reason (never lost silently).
 *
 * A flush replays the entries in captured order, one at a time, through the
 * journal write route (`POST /api/journal`, batch 9), each with its entry id
 * as `queueId` (the server finds it in the history after a crash: "already
 * applied", nothing appended again) and, for a subtopic, the topic's name as
 * its fallback (the server appends a new topic with that name when the topic
 * cannot take it). A flush never starts an entry while another write is out
 * (batch 10's shared in-flight state), and joins it while it sends.
 *
 * An entry's outcome settles into one of six states (`entryState` below):
 * `waiting` (nothing tried yet, or tried and got no settled answer this
 * flush), `sending` (this tab's current attempt), `sent` (the server wrote
 * it; kept until its day is read, see decision 3), `may-clear` (no answer,
 * or 500/502/503/504/any other status: retried by the flush and by the
 * timer, order kept), `server-wide` (403, writes disabled: retried by the
 * flush, never by the timer), and `refused` (400/409: not retried on its
 * own, editable, never blocks the entries behind it). `classifyJournalFailure`
 * is the one place an HTTP answer becomes one of the three failure classes
 * (decision 4's table).
 *
 * An entry being sent cannot be deleted (refused with QUEUE_SENDING), and
 * neither can a sent one (refused the same way, from any tab, since `sent`
 * is itself a stored field every tab reads); an entry deleted is never sent:
 * delete and "pick the next entry to send" take the same lock.
 */
import type { JournalRequest, JournalResult, NotesApi } from '../api/client';
import { currentDevice } from '../editor/device';
import { anyWriteOut, beginWrite } from '../editor/pending-saves';
import { journalMessage } from '../journal/useJournalWrite';
import { idbAllStrict, idbDelete, idbGet, idbPut, idbReplaceIfPresent } from './idb';
import { tryLock, withLock } from './lock';

export type QueueTarget = 'journal-new-topic' | 'journal-under-topic';

/** A queued subtopic's topic, as the batch 9 write names it, plus its name for the fallback. */
export interface UnderTarget {
  ordinal: number;
  line: string;
  baseRev: string;
  /** The heading as the read view shows it: the fallback topic's name and the marker's. */
  name: string;
  /**
   * The lines of the headings this one sits under, outermost first,
   * captured when the entry was queued (design decision 8, review round 1
   * finding 5): client-only, never sent to the server (`requestOf` never
   * reads it) — placing a card or the open composer tells two same-named
   * headings under different parents apart by this, not by the ordinal
   * alone, which an earlier add can shift. Absent on entries queued before
   * this field existed; they still read, falling back to today's
   * line-then-ordinal match.
   */
  path?: readonly string[];
}

/** A failure kept with an entry: its reason and when it was recorded. */
export interface QueueFailure {
  message: string;
  at: string;
  /**
   * 403, writes disabled server-wide (design decision 4): retried by any
   * flush trigger, but never by the retry timer. Absent (including on
   * entries stored before this field existed) means "may clear": the
   * timer retries it too. A pre-existing `failure` that was really a 400 or
   * 409 under the old, single failure field reads as "may clear" rather
   * than "refused" (it still retries on a trigger, which is what the old
   * code did for every failure; it just also gets a timer now — harmless,
   * since the server answers "already applied" or refuses it again, which
   * then reclassifies it correctly).
   */
  serverWide?: true;
}

export interface QueueEntry {
  v: 1;
  /** A random UUID: the `Pocket-Queue-Id` of its commit. */
  id: string;
  /** The device-local date and time it was captured, `YYYY-MM-DDTHH:MM:SS` (D7). */
  capturedAt: string;
  /** The day it goes to (`YYYY-MM-DD`), captured when typing started (D12). */
  date: string;
  target: QueueTarget;
  /** As typed: the first line is the (sub)topic's heading, the rest its text. */
  text: string;
  /** For `journal-under-topic`. */
  under?: UnderTarget;
  device: string;
  /** Captured order (monotonic on this device). */
  order: number;
  /** The last replay's may-clear or server-wide failure (design decision 4). */
  failure?: QueueFailure;
  /**
   * The server refused this entry as invalid or conflicting (400/409,
   * design decision 4): never retried by the flush or the timer on its
   * own; `editRefused` is the only way it is sent again.
   */
  refused?: { message: string; at: string };
  /**
   * The server wrote this entry (design decision 3): kept, not deleted,
   * until the caller that read the day's note calls `finalizeSent`. Never
   * resent, never counted as waiting, and `remove` refuses it.
   */
  sent?: { at: string; id: string | null; path: string };
}

/** What a composer hands the queue. */
export type QueueInput = {
  date: string;
  text: string;
  /** Reuse this id (an online send that got no answer: the same id, so a replay is idempotent). */
  id?: string;
} & ({ under?: undefined } | { under: UnderTarget });

/** The device refused to store queued text: the composer keeps it and says why. */
export class QueueWriteError extends Error {
  constructor(cause: unknown) {
    const why = cause instanceof Error && cause.message ? ` (${cause.message})` : '';
    super(`This device could not keep the text${why}. It is still here; nothing was queued.`);
    this.name = 'QueueWriteError';
  }
}

export const QUEUE_SENDING = 'This entry is being sent. Try again when it is done.';
/** A replay that got no answer (review round 1, PJ): it may have been added; the same id goes again. */
export const QUEUE_NO_ANSWER =
  'No answer from the server, so it may already be added. The next try sends it with the same id; it is never added twice.';
export const QUEUE_DELETE_FAILED = 'This device could not delete the entry. It is still queued.';
/**
 * This device could not record that the write succeeded (task 3.1): never
 * surfaced as a blocking failure of its own class on the entry, because the
 * server already wrote it; it is kept as a may-clear failure so the flush
 * (and the timer) try again, which the server answers "already applied",
 * and the device then only has to retry recording it.
 */
export const QUEUE_RECORD_FAILED =
  'Added, but this device could not record it. The next try checks it again; it is never added twice.';
export const QUEUE_SENT_LOCKED =
  'This entry has already been added. It leaves the list once the day shows it.';
/**
 * This device could not record that a send is starting (review round 1,
 * finding 1): the attempt is aborted *before* any network call, so another
 * tab's `remove()` — which only ever reads the marker, never `SEND_LOCK`
 * directly — is never told "not sending" while a real request is in
 * flight. Kept as a may-clear failure so the flush and the timer retry it.
 */
export const QUEUE_MARKER_FAILED =
  'This device could not record that a send is starting. The next try sends it.';

export type Persistence = 'unknown' | 'granted' | 'denied' | 'unsupported';

export interface QueueState {
  /** The entries have been read from the device (until then the count is unknown). */
  loaded: boolean;
  /** Why the queue could not be read (an unreadable queue never reads as empty). */
  loadError: string | null;
  /** In captured order. */
  entries: readonly QueueEntry[];
  /** The entry being sent, if any (this tab's own attempt). */
  sending: string | null;
  persistence: Persistence;
}

/** An entry just marked `sent` this flush: what a screen needs to read its day's note. */
export interface SentInfo {
  entryId: string;
  date: string;
  /** The day's note id the server named, or null (no cache read is possible then). */
  noteId: string | null;
  path: string | null;
}

/** What one flush did. */
export interface FlushOutcome {
  sent: number;
  /** It stopped at an entry that may clear or is server-wide (kept, with its reason). */
  failed: QueueEntry | null;
  /** It stopped because the network gave no answer (the entry kept, with QUEUE_NO_ANSWER). */
  offline: boolean;
  /** Conflicts the server's pulls recorded meanwhile (they show as Conflict). */
  otherConflictIds: string[];
  /** It stopped before sending because another write was out (round 2, QF). */
  deferred?: true;
  /** Entries the server refused (400/409) this flush: the flush went on past them. */
  refused: QueueEntry[];
  /** Entries newly marked `sent` this flush, oldest first. */
  sentEntries: SentInfo[];
}

/** The one state an entry's card, row and controls read off (task 3.1). */
export type EntryState = 'waiting' | 'sending' | 'sent' | 'may-clear' | 'server-wide' | 'refused';

/** `e`'s state (task 3.1): `sendingId` is this tab's `QueueState.sending`. */
export function entryState(e: QueueEntry, sendingId: string | null): EntryState {
  if (e.sent) return 'sent';
  if (e.refused) return 'refused';
  if (e.failure) return e.failure.serverWide ? 'server-wide' : 'may-clear';
  if (sendingId === e.id) return 'sending';
  return 'waiting';
}

/**
 * The card's and the queue screen's wording (design decision 9's table,
 * task 4.2): `sending`/`sending · under <topic>` while online or once sent
 * (its day not yet shown either way), `queued`/`queued · under <topic>`
 * offline, `not sent yet` for a may-clear or server-wide failure, and
 * `not added` once the server refuses it (400/409). Read failure/refused
 * reasons off the entry itself (`cardReason`).
 */
export function cardMarker(e: QueueEntry, sendingId: string | null, online: boolean): string {
  const state = entryState(e, sendingId);
  const base =
    state === 'refused'
      ? 'not added'
      : state === 'may-clear' || state === 'server-wide'
        ? 'not sent yet'
        : // sending, waiting, sent: sent already succeeded, so it always
          // reads as sending until its day shows it (never "queued" again).
          online || state === 'sent'
          ? 'sending'
          : 'queued';
  return e.under ? `${base} · under ${e.under.name}` : base;
}

/** The server's reason shown on a failed card or row, or null when there is none (task 4.2). */
export function cardReason(e: QueueEntry): string | null {
  return e.refused?.message ?? e.failure?.message ?? null;
}

/** Whether a failed entry's card offers Edit (only a refused one is certain enough, decision 4/5). */
export function cardCanEdit(e: QueueEntry): boolean {
  return e.refused !== undefined;
}

/** Whether a failed entry's card offers Copy and Delete (task 4.2, decision 4): any failed state. */
export function cardCanClear(e: QueueEntry): boolean {
  return e.refused !== undefined || e.failure !== undefined;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** The device-local date and time, `YYYY-MM-DDTHH:MM:SS`. */
export function localStamp(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}:${pad(d.getSeconds())}`;
}

/** A new entry id (a random UUID). */
export function newEntryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = ((b[6] as number) & 0x0f) | 0x40;
  b[8] = ((b[8] as number) & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** The typed text split as the composers split it: the first line, then the rest. */
export function splitEntry(text: string): { heading: string; body: string } {
  const lines = text.replace(/\r\n|\r/gu, '\n').split('\n');
  while (lines.length > 0 && (lines[0] as string).trim() === '') lines.shift();
  const [heading = '', ...body] = lines;
  return { heading, body: body.join('\n') };
}

/** An entry as `input` would be queued (its id, capture time and order aside): what it replays as. */
export function queueEntryOf(input: QueueInput): QueueEntry {
  return {
    v: 1,
    id: input.id ?? '',
    capturedAt: '',
    date: input.date,
    target: input.under ? 'journal-under-topic' : 'journal-new-topic',
    text: input.text,
    ...(input.under ? { under: input.under } : {}),
    device: '',
    order: 0,
  };
}

/** The journal request an entry replays as (the batch 9 write, with its id). */
export function requestOf(e: QueueEntry): JournalRequest {
  if (e.target === 'journal-under-topic' && e.under) {
    const { ordinal, line, baseRev, name } = e.under;
    return {
      date: e.date,
      under: { ordinal, line, baseRev, text: e.text, fallback: name },
      queueId: e.id,
      device: e.device,
    };
  }
  const { heading, body } = splitEntry(e.text);
  return {
    date: e.date,
    topic: body.trim() === '' ? { heading } : { heading, body },
    queueId: e.id,
    device: e.device,
  };
}

const byOrder = (a: QueueEntry, b: QueueEntry) => a.order - b.order;

/** `e` with `failure`, `refused` and `sent` all absent (not merely undefined: exactOptionalPropertyTypes). */
function clearedEntry(e: QueueEntry): QueueEntry {
  const out: QueueEntry = { ...e };
  delete out.failure;
  delete out.refused;
  delete out.sent;
  return out;
}

/** The failure class table (design decision 4): everything but 400/409/403 may clear. */
export type FailureClass = 'may-clear' | 'server-wide' | 'refused';

type JournalFailure = Exclude<JournalResult, { kind: 'written' } | { kind: 'already-applied' }>;

/**
 * One answer to one of the three failure classes, with the message to show
 * (design decision 4's table). 400 and 409 (whichever `kind` carries them:
 * `refused` with that status, or `topic-changed`, always a 409) are
 * `refused`: the entry is marked and the flush goes on. 403 (`refused` with
 * that status) is `server-wide`. No answer at all, or any other status
 * (500, 502 `unreachable`, 503 `busy`, 504 or an unreadable 5xx as
 * `uncertain`, or any other `refused` status) is `may-clear`: a 500
 * `not-created` also wrote nothing, but the cause is the server, not the
 * text, so it retries the same as the rest of this class.
 */
export function classifyJournalFailure(res: JournalFailure): {
  cls: FailureClass;
  message: string;
} {
  if (res.kind === 'offline') return { cls: 'may-clear', message: QUEUE_NO_ANSWER };
  if (res.kind === 'refused') {
    const message = journalMessage(res);
    if (res.status === 403) return { cls: 'server-wide', message };
    if (res.status === 400 || res.status === 409) return { cls: 'refused', message };
    return { cls: 'may-clear', message };
  }
  const message = journalMessage(res);
  if (res.kind === 'topic-changed') return { cls: 'refused', message };
  // unreachable (502), busy (503), uncertain (504 or an unreadable 5xx).
  return { cls: 'may-clear', message };
}

/**
 * The oldest entry still eligible to try sending: `sent` and `refused`
 * entries are skipped (never resent on their own), so a refused entry does
 * not block the entries behind it (design decision 4). An entry with a
 * `failure` (may-clear or server-wide) is still picked — it is the retry.
 */
function pickHead(entries: readonly QueueEntry[]): QueueEntry | null {
  for (const e of entries) {
    if (e.sent || e.refused) continue;
    return e;
  }
  return null;
}

/** The lock every tab's queue takes to add, delete, or edit a refused entry (PA). */
const QUEUE_LOCK = 'orp-queue';
/**
 * The lock held from picking an entry to send until it settles (queue-first-
 * adds gap 1): serializes sends across tabs without ever being requested by
 * `add`, `remove` or `editRefused`, so none of those ever wait on the network.
 */
const SEND_LOCK = 'orp-queue-send';
/** `kv`'s record of which entry, if any, is out on the wire right now (any tab). */
const SENDING_KEY = 'sendingId';
/** Where a tab tells the others that the queue changed (they read it again). */
const QUEUE_CHANNEL = 'orp-queue';

/** Every entry on the device, in captured order (throws when it cannot be read). */
async function readEntries(): Promise<QueueEntry[]> {
  const all = await idbAllStrict<QueueEntry>('queue');
  return all.filter((e) => e && e.v === 1).sort(byOrder);
}

/**
 * The device's journal queue: entries in IndexedDB, mirrored here for the
 * screens. Every tab has its own; IndexedDB decides (review round 1, PA):
 * adding, deleting, and editing a refused entry take `QUEUE_LOCK`, a lock
 * shared by the tabs, and read the entries from the device under it, so no
 * mirror decides what is sent, and a tab's change makes the others read the
 * device again.
 *
 * Picking an entry to send and sending it never hold `QUEUE_LOCK` across the
 * network request (queue-first-adds gap 1): `add`, `remove` and
 * `editRefused` must free the composer in well under 0.5 s, whatever the
 * server takes, so they only ever hold `QUEUE_LOCK` for a local read or
 * write. Sending instead holds `SEND_LOCK` from the moment it picks an
 * entry until that entry settles, which still guarantees the one invariant
 * that matters across tabs: no entry is ever sent by two tabs at once (a
 * second tab's `sendHead` blocks on `SEND_LOCK`, which by the time it is
 * granted finds the entry already settled, and simply picks the next head
 * — "joining" the send rather than repeating it). While an entry sends,
 * its id is also written to `kv`'s `sendingId` so that `remove`, which must
 * not block on `SEND_LOCK` either, can refuse deleting that one entry from
 * any tab (`QUEUE_SENDING`) by reading a plain field instead of waiting;
 * `tryLock(SEND_LOCK, ...)` is used only to tell a genuine in-flight send
 * apart from a stale marker left by a tab that closed mid-send (the browser
 * releases `SEND_LOCK` then, but the device's `sendingId` field does not
 * clear itself).
 */
export class JournalQueue {
  private state: QueueState = {
    loaded: false,
    loadError: null,
    entries: [],
    sending: null,
    persistence: 'unknown',
  };
  private readonly listeners = new Set<() => void>();
  private flushing: Promise<FlushOutcome> | null = null;
  private loading: Promise<void> | null = null;
  private readonly channel: BroadcastChannel | null = null;

  constructor(
    private readonly clock: () => Date = () => new Date(),
    private readonly storage: StorageManager | undefined = typeof navigator !== 'undefined'
      ? navigator.storage
      : undefined,
  ) {
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(QUEUE_CHANNEL);
      // Never keeps a test process alive (Node's channel is a handle).
      (this.channel as unknown as { unref?: () => void }).unref?.();
      this.channel.onmessage = () => {
        // Nobody shows this queue: it is read afresh on its next load.
        if (this.listeners.size === 0) this.loading = null;
        else void this.refresh();
      };
    }
  }

  snapshot = (): QueueState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(next: Partial<QueueState>): void {
    this.state = { ...this.state, ...next };
    for (const fn of [...this.listeners]) fn();
  }

  /** Tells the other tabs the queue changed. */
  private announce(): void {
    try {
      this.channel?.postMessage('changed');
    } catch {
      // A closed channel: the other tabs read the device on their next load.
    }
  }

  /** Reads the entries from the device into the mirror. */
  private async refresh(): Promise<void> {
    try {
      const entries = await readEntries();
      const persisted = await idbGet<Persistence>('kv', 'persist');
      this.set({
        loaded: true,
        loadError: null,
        entries,
        persistence: persisted ?? this.state.persistence,
      });
    } catch (err) {
      this.loading = null;
      this.set({
        loadError: `Queued text on this device could not be read${
          err instanceof Error && err.message ? ` (${err.message})` : ''
        }.`,
      });
    }
  }

  /** Reads the entries from the device (once; again after a failure or another tab's change). */
  load(): Promise<void> {
    if (this.loading) return this.loading;
    const p = this.refresh();
    this.loading = p;
    return p;
  }

  /**
   * Stores a new entry durably, then shows it. Throws QueueWriteError when
   * the device refuses (nothing queued; the caller keeps the text).
   */
  async add(input: QueueInput): Promise<QueueEntry> {
    await this.load();
    const entry = await withLock(QUEUE_LOCK, async () => {
      let entries: QueueEntry[];
      try {
        entries = await readEntries();
      } catch (err) {
        throw new QueueWriteError(err);
      }
      const now = this.clock();
      // After every entry on the device, whichever tab captured it.
      const last = entries.at(-1)?.order ?? 0;
      const e: QueueEntry = {
        ...queueEntryOf(input),
        id: input.id ?? newEntryId(),
        capturedAt: localStamp(now),
        device: currentDevice(),
        order: Math.max(last + 1, now.getTime()),
      };
      try {
        await idbPut('queue', e);
      } catch (err) {
        throw new QueueWriteError(err);
      }
      this.set({ loaded: true, loadError: null, entries: [...entries, e] });
      return e;
    });
    this.announce();
    if (this.state.persistence === 'unknown') void this.requestPersistence();
    return entry;
  }

  /**
   * Deletes a pending entry before it syncs. Refused while this tab sends it
   * (`sending`), while it is `sent` on the device (any tab: never deleted,
   * task 3.1), or while any tab sends it — read off `kv`'s `sendingId`
   * marker, never by waiting for that send to settle: `remove` must free
   * in well under 0.5 s like `add` (queue-first-adds gap 1), so it never
   * requests `SEND_LOCK` itself. `tryLock` only disambiguates a stale
   * marker (the sending tab closed mid-send: the browser already released
   * `SEND_LOCK`, so the marker is cleared here before going on) from a
   * genuine one (the lock is still held, so the id is trusted).
   */
  async remove(id: string): Promise<'removed' | 'sending' | 'sent' | 'missing' | 'failed'> {
    if (this.state.sending === id) return 'sending';
    const marked = await idbGet<string>('kv', SENDING_KEY).catch(() => undefined);
    if (marked === id) {
      const probe = await tryLock(SEND_LOCK, () => Promise.resolve('free' as const));
      if (probe === 'busy') return 'sending';
      // SEND_LOCK was free: the marker is stale (its tab closed mid-send).
      await idbDelete('kv', SENDING_KEY).catch(() => undefined);
    }
    const out = await withLock(QUEUE_LOCK, async () => {
      let entries: QueueEntry[];
      try {
        entries = await readEntries();
      } catch {
        return 'failed' as const;
      }
      const entry = entries.find((e) => e.id === id);
      if (!entry) return 'missing' as const;
      if (entry.sent) return 'sent' as const;
      try {
        await idbDelete('queue', id);
      } catch {
        return 'failed' as const;
      }
      return 'removed' as const;
    });
    if (out === 'removed') this.announce();
    if (out !== 'failed') await this.refresh();
    return out;
  }

  /**
   * Stores new text for a refused entry and clears its refusal, so the next
   * flush trigger sends it again (task 3.1, offline-queue "Recover a
   * refused entry"). The caller is responsible for asking for a flush once
   * this resolves `'updated'`: storing and sending are separate steps here,
   * as `add` and the flush trigger are. Refused for any entry that is not
   * (or is no longer) `refused` — only a refused entry's outcome is certain
   * enough to edit (design decision 4).
   */
  async editRefused(
    id: string,
    newText: string,
  ): Promise<'updated' | 'not-refused' | 'missing' | 'failed'> {
    const out = await withLock(QUEUE_LOCK, async () => {
      let entries: QueueEntry[];
      try {
        entries = await readEntries();
      } catch {
        return 'failed' as const;
      }
      const entry = entries.find((e) => e.id === id);
      if (!entry) return 'missing' as const;
      if (!entry.refused) return 'not-refused' as const;
      const updated: QueueEntry = { ...clearedEntry(entry), text: newText };
      try {
        await idbPut('queue', updated);
      } catch {
        return 'failed' as const;
      }
      this.set({ entries: entries.map((e) => (e.id === id ? updated : e)) });
      return 'updated' as const;
    });
    if (out === 'updated') this.announce();
    else if (out !== 'failed') await this.refresh();
    return out;
  }

  /**
   * Removes a `sent` entry once its day has shown the text (design decision
   * 3, task 3.3). Only touches the in-memory mirror and notifies this tab's
   * listeners synchronously, with no `await` before returning: a caller
   * that first calls `queryClient.setQueryData(...)` for the note and then
   * calls this, with nothing awaited in between, gets both updates into the
   * same React commit (React 18 batches synchronous state updates, even
   * outside an event handler), so no frame shows the sent card and the new
   * note together, or neither. See `useQueue.ts` for the paired call.
   *
   * The device's own delete happens after, in the background; a device that
   * cannot delete it is tried again the next time a caller reads a `sent`
   * entry and finalizes it again (the entry is never resent to the server
   * either way, so trying again costs nothing).
   */
  finalizeSent(entryId: string): void {
    const entry = this.state.entries.find((e) => e.id === entryId);
    if (!entry?.sent) return;
    this.set({ entries: this.state.entries.filter((e) => e.id !== entryId) });
    this.announce();
    void idbDelete('queue', entryId).catch(() => undefined);
  }

  /**
   * Asks the browser to keep this site's storage (11.4): once, on the first
   * queued entry, when the text first depends on the device. The answer is
   * kept and shown in Settings.
   */
  async requestPersistence(): Promise<Persistence> {
    let answer: Persistence;
    if (!this.storage?.persist) answer = 'unsupported';
    else {
      try {
        answer = (await this.storage.persist()) ? 'granted' : 'denied';
      } catch {
        answer = 'denied';
      }
    }
    this.set({ persistence: answer });
    await idbPut('kv', answer, 'persist').catch(() => undefined);
    return answer;
  }

  /** Reads whether storage is already persistent (Settings), without asking. */
  async checkPersistence(): Promise<void> {
    if (!this.storage?.persisted) {
      if (this.state.persistence === 'unknown') this.set({ persistence: 'unsupported' });
      return;
    }
    try {
      if (await this.storage.persisted()) this.set({ persistence: 'granted' });
    } catch {
      // Unknown stays unknown.
    }
  }

  /**
   * Replays the entries in captured order (see the module comment). One
   * flush at a time per tab: a second call joins the running one.
   */
  flush(api: NotesApi): Promise<FlushOutcome> {
    if (this.flushing) return this.flushing;
    const run = this.runFlush(api).finally(() => {
      this.flushing = null;
    });
    this.flushing = run;
    return run;
  }

  private async runFlush(api: NotesApi): Promise<FlushOutcome> {
    const out: FlushOutcome = {
      sent: 0,
      failed: null,
      offline: false,
      otherConflictIds: [],
      refused: [],
      sentEntries: [],
    };
    await this.load();
    const send = api.addToJournal?.bind(api);
    if (!send || !this.state.loaded) return out;
    for (;;) {
      const step = await this.sendHead(send, out);
      if (step === 'stop') return out;
    }
  }

  /**
   * Sends the oldest eligible entry on the device and settles it. Holds
   * `SEND_LOCK` for the whole round trip, so two tabs never send the same
   * entry at once (a second tab's call blocks here, then — once granted —
   * finds the entry already settled and simply moves to the next head,
   * "joining" the send rather than repeating it); `QUEUE_LOCK` is taken
   * only for the brief local reads and writes around the network request,
   * never across it, so `add`, `remove` and `editRefused` are never blocked
   * by a send in flight (queue-first-adds gap 1).
   */
  private async sendHead(
    send: (body: JournalRequest) => Promise<JournalResult>,
    out: FlushOutcome,
  ): Promise<'next' | 'stop'> {
    return withLock(SEND_LOCK, async () => {
      const picked = await withLock(QUEUE_LOCK, async () => {
        let entries: QueueEntry[];
        try {
          entries = await readEntries();
        } catch {
          return null;
        }
        this.set({ entries });
        const entry = pickHead(entries);
        if (!entry) return null;
        if (anyWriteOut()) {
          out.deferred = true;
          return null;
        }
        // The marker must land *before* any network call: another tab's
        // `remove()` trusts it alone (never `SEND_LOCK` directly) to tell
        // a real in-flight send apart from one that never started (review
        // round 1, finding 1). A failed write means no tab can safely be
        // told this entry is sending, so the attempt is aborted here,
        // never reaching `send()`, and kept as may-clear for a later
        // trigger or the timer.
        try {
          await idbPut('kv', entry.id, SENDING_KEY);
        } catch {
          const at = this.clock().toISOString();
          const retry: QueueEntry = {
            ...clearedEntry(entry),
            failure: { message: QUEUE_MARKER_FAILED, at },
          };
          const kept = await idbReplaceIfPresent('queue', entry.id, retry).catch(() => true);
          this.set({
            entries: kept
              ? entries.map((e) => (e.id === entry.id ? retry : e))
              : entries.filter((e) => e.id !== entry.id),
          });
          this.announce();
          if (kept) out.failed = retry;
          return null;
        }
        this.set({ sending: entry.id });
        return entry;
      });
      if (!picked) return 'stop';
      const end = beginWrite('queue');
      let res: JournalResult;
      try {
        res = await send(requestOf(picked));
      } catch {
        res = { kind: 'offline' };
      } finally {
        end();
      }
      if (res.kind !== 'offline' && res.otherConflictIds) {
        out.otherConflictIds.push(...res.otherConflictIds);
      }
      return withLock(QUEUE_LOCK, async () => {
        let result: 'next' | 'stop';
        if (res.kind === 'written' || res.kind === 'already-applied') {
          result = await this.settleSent(picked, res, out);
        } else {
          if (res.kind === 'offline') out.offline = true;
          result = await this.settleFailure(picked, res, out);
        }
        await idbDelete('kv', SENDING_KEY).catch(() => undefined);
        return result;
      });
    });
  }

  /**
   * The server wrote (or had already written) `entry`: marked `sent`, kept
   * on the device until `finalizeSent` (design decision 3), not deleted.
   * The flush goes on to the next entry either way (a sent entry never
   * blocks the ones behind it).
   */
  private async settleSent(
    entry: QueueEntry,
    res: Extract<JournalResult, { kind: 'written' | 'already-applied' }>,
    out: FlushOutcome,
  ): Promise<'next' | 'stop'> {
    const at = this.clock().toISOString();
    const sentInfo: NonNullable<QueueEntry['sent']> =
      res.kind === 'written' ? { at, id: res.id, path: res.path } : { at, id: null, path: '' };
    const settled: QueueEntry = { ...clearedEntry(entry), sent: sentInfo };
    // Never writes the entry back once it is no longer on the device (a
    // concurrent delete, however it happened): resurrecting it here would
    // make an undeletable `sent` ghost (review round 1, finding 1).
    // `idbReplaceIfPresent`, not `idbPut` — matching `settleFailure`.
    let kept: boolean;
    try {
      kept = await idbReplaceIfPresent('queue', entry.id, settled);
    } catch {
      // The server wrote it, but this device could not record that: kept as
      // a may-clear failure (QUEUE_RECORD_FAILED) so the flush and the timer
      // try again; the server then answers "already applied" and only the
      // recording step is retried, never the write itself.
      const retry: QueueEntry = {
        ...clearedEntry(entry),
        failure: { message: QUEUE_RECORD_FAILED, at },
      };
      const stillThere = await idbReplaceIfPresent('queue', entry.id, retry).catch(() => true);
      this.set({
        entries: stillThere
          ? this.state.entries.map((e) => (e.id === entry.id ? retry : e))
          : this.state.entries.filter((e) => e.id !== entry.id),
        sending: null,
      });
      this.announce();
      if (stillThere) out.failed = retry;
      return 'stop';
    }
    this.set({
      entries: kept
        ? this.state.entries.map((e) => (e.id === entry.id ? settled : e))
        : this.state.entries.filter((e) => e.id !== entry.id),
      sending: null,
    });
    this.announce();
    // The server wrote it either way: never lost, even though the entry is
    // no longer on this device to carry that knowledge — a caller that
    // resends it later (nothing left locally to stop that) simply gets
    // "already applied" back, the queue's write being idempotent by design.
    out.sent += 1;
    out.sentEntries.push({
      entryId: entry.id,
      date: entry.date,
      noteId: sentInfo.id,
      path: sentInfo.id !== null ? sentInfo.path : null,
    });
    return 'next';
  }

  /**
   * `res` was not a success: classified into one of the three failure
   * classes (design decision 4). A `refused` entry is marked and the flush
   * goes on (it never blocks the entries behind it); a may-clear or
   * server-wide one stops the flush there, in captured order.
   */
  private async settleFailure(
    entry: QueueEntry,
    res: JournalFailure,
    out: FlushOutcome,
  ): Promise<'next' | 'stop'> {
    const { cls, message } = classifyJournalFailure(res);
    const at = this.clock().toISOString();
    const settled: QueueEntry =
      cls === 'refused'
        ? { ...clearedEntry(entry), refused: { message, at } }
        : {
            ...clearedEntry(entry),
            failure: {
              message,
              at,
              ...(cls === 'server-wide' ? { serverWide: true as const } : {}),
            },
          };
    // Never writes back an entry that is no longer on the device.
    const kept = await idbReplaceIfPresent('queue', entry.id, settled).catch(() => true);
    this.set({
      entries: kept
        ? this.state.entries.map((e) => (e.id === entry.id ? settled : e))
        : this.state.entries.filter((e) => e.id !== entry.id),
      sending: null,
    });
    this.announce();
    if (cls === 'refused') {
      if (kept) out.refused.push(settled);
      return 'next';
    }
    if (kept) out.failed = settled;
    return 'stop';
  }
}

/**
 * Whether `date` has a reason to hold its editing, moving, deleting and
 * checkboxes (offline-queue "Day edits wait for pending adds", design
 * decision 6, task 4.4's selector): an entry of that day that has not
 * failed or been refused, while the device is online (an add in flight can
 * still conflict with an edit, the same window as a direct send's), or a
 * `sent` entry of that day not yet shown (always holds, online or not: it
 * is a matter of ticks until the day shows it, never minutes).
 */
export function dayHasPendingAdd(
  entries: readonly QueueEntry[],
  date: string,
  online: boolean,
): boolean {
  return entries.some((e) => {
    if (e.date !== date) return false;
    if (e.sent) return true;
    if (e.refused || e.failure) return false;
    return online;
  });
}

/**
 * The counts `sync/model.ts`'s `SyncInputs` wants from the queue (task 3.1's
 * "Saving vs N queued" selector; offline-queue "Waiting entries read as
 * sending when online"; sync-and-conflict "Adds sending while online show
 * Saving"). While online, every entry that is not failed or refused —
 * waiting, sending, or sent and not yet shown — reads as Saving, not N
 * queued, so `queued` is 0 then; offline, those same entries are the N
 * queued count. A failed or refused entry is Not synced either way, and a
 * `sent` entry is never in `queued` or `queueFailed` (design decision 3,
 * "never counted"), since it already succeeded.
 *
 * `queueSending` here means "the status should read Saving", not only "a
 * send is literally in flight": the gap between two sends, with nothing
 * `sending` for a tick, must not flash "N queued" (design decision 9). A
 * `sent` entry counts toward it regardless of online/offline (it already
 * succeeded; losing the connection a moment later does not undo that). An
 * entry behind a may-clear or server-wide failure does not count toward it
 * either, even online and even though it is itself unfailed: the flush
 * stops at the failed head (`sendHead`) until it clears or Retry runs, so
 * nothing behind it is actually about to send (bug fix, found wiring
 * AppFrame to this helper for task 4.3: the day's status read Saving, not
 * Not synced, while a later entry sat behind a stuck one).
 */
export function queueReport(
  entries: readonly QueueEntry[],
  online: boolean,
): { queued: number; queueFailed: number; queueSending: boolean } {
  const notDone = entries.filter((e) => !e.sent && !e.refused && !e.failure);
  const sentPending = entries.filter((e) => e.sent);
  const queueFailed = entries.filter((e) => e.failure || e.refused).length;
  // Only entries the flush could actually reach *right now* read as Saving
  // while online (bug fix, task 4.3/4.2 found while wiring AppFrame to this
  // helper, test "AC6: a failed head stops the flush..." below): captured
  // order, up to but not including the first may-clear or server-wide
  // failure — `sendHead` stops there until it clears or Retry runs, so an
  // entry behind it is not "about to send", however unfailed it is itself.
  // A `sent` entry never blocks (pickHead skips it, as it skips `refused`).
  let reachable = 0;
  for (const e of entries) {
    if (e.sent || e.refused) continue;
    if (e.failure) break;
    reachable++;
  }
  return {
    queued: online ? 0 : notDone.length,
    queueFailed,
    queueSending: (online && reachable > 0) || sentPending.length > 0,
  };
}

/** Entries still waiting on a screen to read their day and call `finalizeSent` (task 3.3). */
export function pendingSentEntries(entries: readonly QueueEntry[]): QueueEntry[] {
  return entries.filter((e) => e.sent);
}

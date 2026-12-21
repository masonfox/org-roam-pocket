/**
 * Batch 11, tasks 11.2 to 11.4: the offline journal queue (offline-queue
 * "Queue new journal text", "Append-only replay", "Replay is idempotent",
 * "Flush triggers", "Queue durability and visibility"; design D5, D7, D12).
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
 * (batch 10's shared in-flight state), and joins it while it sends. It stops
 * at the first entry that cannot be written: that entry keeps its place and
 * its reason (the status shows Not synced, the error detail lists it); no
 * timer retries it, the next trigger or Retry does.
 *
 * An entry being sent cannot be deleted (refused with QUEUE_SENDING); an
 * entry deleted is never sent: delete and "pick the next entry to send" take
 * the same lock.
 */
import type { JournalRequest, JournalResult, NotesApi } from '../api/client';
import { currentDevice } from '../editor/device';
import { anyWriteOut, beginWrite } from '../editor/pending-saves';
import { journalMessage } from '../journal/useJournalWrite';
import { idbAllStrict, idbDelete, idbGet, idbPut, idbReplaceIfPresent } from './idb';
import { withLock } from './lock';

export type QueueTarget = 'journal-new-topic' | 'journal-under-topic';

/** A queued subtopic's topic, as the batch 9 write names it, plus its name for the fallback. */
export interface UnderTarget {
  ordinal: number;
  line: string;
  baseRev: string;
  /** The heading as the read view shows it: the fallback topic's name and the marker's. */
  name: string;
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
  /** The last replay's failure, kept until it is written or deleted. */
  failure?: { message: string; at: string };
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
/** An entry the server wrote that the device then failed to delete (round 2, QD). */
export const QUEUE_CLEANUP_FAILED =
  'Added, but this device could not remove it from the queue. The next try checks it again; it is never added twice.';

export type Persistence = 'unknown' | 'granted' | 'denied' | 'unsupported';

export interface QueueState {
  /** The entries have been read from the device (until then the count is unknown). */
  loaded: boolean;
  /** Why the queue could not be read (an unreadable queue never reads as empty). */
  loadError: string | null;
  /** In captured order. */
  entries: readonly QueueEntry[];
  /** The entry being sent, if any. */
  sending: string | null;
  persistence: Persistence;
}

/** What one flush did. */
export interface FlushOutcome {
  sent: number;
  /** It stopped at an entry that could not be written (kept, with its reason). */
  failed: QueueEntry | null;
  /** It stopped because the network gave no answer (the entry kept, with QUEUE_NO_ANSWER). */
  offline: boolean;
  /** Conflicts the server's pulls recorded meanwhile (they show as Conflict). */
  otherConflictIds: string[];
  /** It stopped before sending because another write was out (round 2, QF). */
  deferred?: true;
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

/** The lock every tab's queue takes to add, delete, or pick and send an entry (PA). */
const QUEUE_LOCK = 'orp-queue';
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
 * adding, deleting, and picking and sending an entry each take one lock
 * shared by the tabs and read the entries from the device under it, so no
 * mirror decides what is sent, and a tab's change makes the others read the
 * device again.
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
   * Deletes a pending entry before it syncs. Refused while this tab sends it;
   * while any tab sends an entry, it waits for that send to settle (the
   * entry may then be gone: it was written).
   */
  async remove(id: string): Promise<'removed' | 'sending' | 'missing' | 'failed'> {
    if (this.state.sending === id) return 'sending';
    const out = await withLock(QUEUE_LOCK, async () => {
      let present: boolean;
      try {
        present = (await readEntries()).some((e) => e.id === id);
      } catch {
        return 'failed' as const;
      }
      if (!present) return 'missing' as const;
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
    const out: FlushOutcome = { sent: 0, failed: null, offline: false, otherConflictIds: [] };
    await this.load();
    const send = api.addToJournal?.bind(api);
    if (!send || !this.state.loaded) return out;
    for (;;) {
      // Under the tabs' lock: the oldest entry on the device, sent and
      // settled before any tab adds, deletes or sends another.
      const step = await withLock(QUEUE_LOCK, () => this.sendHead(send, out));
      if (step === 'stop') return out;
    }
  }

  /** Sends the oldest entry on the device and settles it (under the lock). */
  private async sendHead(
    send: (body: JournalRequest) => Promise<JournalResult>,
    out: FlushOutcome,
  ): Promise<'next' | 'stop'> {
    let entries: QueueEntry[];
    try {
      entries = await readEntries();
    } catch {
      return 'stop';
    }
    this.set({ entries });
    const entry = entries[0];
    if (!entry) return 'stop';
    if (anyWriteOut()) {
      out.deferred = true;
      return 'stop';
    }
    const end = beginWrite('queue');
    this.set({ sending: entry.id });
    let res: JournalResult;
    try {
      res = await send(requestOf(entry));
    } catch {
      res = { kind: 'offline' };
    } finally {
      end();
    }
    if (res.kind !== 'offline' && res.otherConflictIds) {
      out.otherConflictIds.push(...res.otherConflictIds);
    }
    if (res.kind === 'written' || res.kind === 'already-applied') {
      // Written: it leaves the queue. If the device cannot delete it, the
      // flush stops there (round 2, QD: never the same request again and
      // again): the row stays with the storage error, and the next trigger
      // sends it again, which the server answers already applied.
      try {
        await idbDelete('queue', entry.id);
      } catch {
        const failed: QueueEntry = {
          ...entry,
          failure: { message: QUEUE_CLEANUP_FAILED, at: this.clock().toISOString() },
        };
        this.set({
          entries: this.state.entries.map((e) => (e.id === entry.id ? failed : e)),
          sending: null,
        });
        this.announce();
        out.failed = failed;
        return 'stop';
      }
      this.set({ entries: this.state.entries.filter((e) => e.id !== entry.id), sending: null });
      this.announce();
      out.sent += 1;
      return 'next';
    }
    // No answer at all: delivery is uncertain, so it is recorded (Not synced
    // lists it) and the entry keeps its id for the next try (PJ).
    if (res.kind === 'offline') out.offline = true;
    const message = res.kind === 'offline' ? QUEUE_NO_ANSWER : journalMessage(res);
    const failed: QueueEntry = {
      ...entry,
      failure: { message, at: this.clock().toISOString() },
    };
    // Never writes back an entry that is no longer on the device.
    const kept = await idbReplaceIfPresent('queue', entry.id, failed).catch(() => true);
    this.set({
      entries: kept
        ? this.state.entries.map((e) => (e.id === entry.id ? failed : e))
        : this.state.entries.filter((e) => e.id !== entry.id),
      sending: null,
    });
    this.announce();
    out.failed = failed;
    return 'stop';
  }
}

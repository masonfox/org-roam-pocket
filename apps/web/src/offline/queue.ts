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
import { idbAllStrict, idbDelete, idbGet, idbPut } from './idb';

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
export const QUEUE_DELETE_FAILED = 'This device could not delete the entry. It is still queued.';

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
  /** It stopped because the network gave no answer (entries kept, no reason). */
  offline: boolean;
  /** Conflicts the server's pulls recorded meanwhile (they show as Conflict). */
  otherConflictIds: string[];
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

/** The device's journal queue: entries in IndexedDB, mirrored here for the screens. */
export class JournalQueue {
  private state: QueueState = {
    loaded: false,
    loadError: null,
    entries: [],
    sending: null,
    persistence: 'unknown',
  };
  private readonly listeners = new Set<() => void>();
  private lock: Promise<void> = Promise.resolve();
  private flushing: Promise<FlushOutcome> | null = null;
  private loading: Promise<void> | null = null;

  constructor(
    private readonly clock: () => Date = () => new Date(),
    private readonly storage: StorageManager | undefined = typeof navigator !== 'undefined'
      ? navigator.storage
      : undefined,
  ) {}

  snapshot = (): QueueState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(next: Partial<QueueState>): void {
    this.state = { ...this.state, ...next };
    for (const fn of [...this.listeners]) fn();
  }

  /** Runs `fn` alone (delete, pick the next entry to send). */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn);
    this.lock = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /** Reads the entries from the device (once; again after a failure). */
  load(): Promise<void> {
    if (this.loading) return this.loading;
    const p = this.exclusive(async () => {
      try {
        const all = await idbAllStrict<QueueEntry>('queue');
        const persisted = await idbGet<Persistence>('kv', 'persist');
        this.set({
          loaded: true,
          loadError: null,
          entries: all.filter((e) => e && e.v === 1).sort(byOrder),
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
    });
    this.loading = p;
    return p;
  }

  /**
   * Stores a new entry durably, then shows it. Throws QueueWriteError when
   * the device refuses (nothing queued; the caller keeps the text).
   */
  async add(input: QueueInput): Promise<QueueEntry> {
    await this.load();
    const now = this.clock();
    const last = this.state.entries.at(-1)?.order ?? 0;
    const entry: QueueEntry = {
      v: 1,
      id: input.id ?? newEntryId(),
      capturedAt: localStamp(now),
      date: input.date,
      target: input.under ? 'journal-under-topic' : 'journal-new-topic',
      text: input.text,
      ...(input.under ? { under: input.under } : {}),
      device: currentDevice(),
      order: Math.max(last + 1, now.getTime()),
    };
    try {
      await idbPut('queue', entry);
    } catch (err) {
      throw new QueueWriteError(err);
    }
    this.set({ entries: [...this.state.entries, entry].sort(byOrder) });
    if (this.state.persistence === 'unknown') void this.requestPersistence();
    return entry;
  }

  /**
   * Deletes a pending entry before it syncs. Refused while it is being sent
   * (it may already be written; it leaves the queue on its own when done).
   */
  remove(id: string): Promise<'removed' | 'sending' | 'missing' | 'failed'> {
    return this.exclusive(async () => {
      if (this.state.sending === id) return 'sending';
      if (!this.state.entries.some((e) => e.id === id)) return 'missing';
      try {
        await idbDelete('queue', id);
      } catch {
        return 'failed';
      }
      this.set({ entries: this.state.entries.filter((e) => e.id !== id) });
      return 'removed';
    });
  }

  /**
   * Asks the browser to keep this site's storage (11.4): once, on the first
   * queued entry, when the text first depends on the device. The answer is
   * kept and shown in More.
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

  /** Reads whether storage is already persistent (More), without asking. */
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
   * flush at a time: a second call joins the running one.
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
      // Pick the next entry and mark it as sending, under the delete lock.
      const entry = await this.exclusive(async () => {
        const next = this.state.entries[0];
        if (!next || anyWriteOut()) return null;
        this.set({ sending: next.id });
        return next;
      });
      if (!entry) return out;
      const end = beginWrite('queue');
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
        // next flush sends it again and the server answers already applied.
        await idbDelete('queue', entry.id).catch(() => undefined);
        this.set({ entries: this.state.entries.filter((e) => e.id !== entry.id), sending: null });
        out.sent += 1;
        continue;
      }
      if (res.kind === 'offline') {
        this.set({ sending: null });
        out.offline = true;
        return out;
      }
      const failed: QueueEntry = {
        ...entry,
        failure: { message: journalMessage(res), at: this.clock().toISOString() },
      };
      await idbPut('queue', failed).catch(() => undefined);
      this.set({
        entries: this.state.entries.map((e) => (e.id === entry.id ? failed : e)),
        sending: null,
      });
      out.failed = failed;
      return out;
    }
  }
}

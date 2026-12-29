/** @vitest-environment jsdom */
/**
 * Batch 11 (11.2 to 11.4) and tasks 3.1 to 3.3 of `queue-first-journal-adds`:
 * the device's journal queue against a fake IndexedDB and a scripted
 * journal route. Every wait is on a promise the test holds (a send it
 * releases), never on time.
 */
import { IDBObjectStore as FakeObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JournalRequest, JournalResult, NotesApi } from '../api/client';
import { beginWrite } from '../editor/pending-saves';
import { installFakeIdb } from '../test-utils';
import { idbAllStrict, idbDelete } from './idb';
import { resetLocksForTests } from './lock';
import {
  classifyJournalFailure,
  cardCanClear,
  cardCanEdit,
  cardMarker,
  cardReason,
  dayHasPendingAdd,
  entryState,
  JournalQueue,
  pendingSentEntries,
  queueReport,
  QUEUE_NO_ANSWER,
  QUEUE_RECORD_FAILED,
  QueueWriteError,
  localStamp,
  requestOf,
  splitEntry,
  type QueueEntry,
} from './queue';

// Wraps idbPut so the review-round-1 finding-1 tests below can fail one
// specific write (the sendingId marker) without touching any other.
vi.mock('./idb', async () => {
  const actual = await vi.importActual<typeof import('./idb')>('./idb');
  return {
    ...actual,
    idbPut: vi.fn(actual.idbPut),
  };
});

let idb: Awaited<ReturnType<typeof installFakeIdb>>;
let now = new Date(2026, 11, 14, 9, 30, 5);
const clock = () => now;

beforeEach(async () => {
  idb = await installFakeIdb();
  now = new Date(2026, 11, 14, 9, 30, 5);
});
afterEach(async () => {
  await idb.restore();
  resetLocksForTests();
  vi.restoreAllMocks();
});

/** A storage manager that answers `persist()` as told and counts the asks. */
function storage(answer: boolean) {
  const asked: number[] = [];
  return {
    asked,
    manager: {
      persist: () => {
        asked.push(1);
        return Promise.resolve(answer);
      },
      persisted: () => Promise.resolve(false),
    } as unknown as StorageManager,
  };
}

interface Held {
  body: JournalRequest;
  answer: (r: JournalResult) => void;
}

/** A journal route the test answers one request at a time. */
function scripted() {
  const waiting: Held[] = [];
  const sent: JournalRequest[] = [];
  let out = 0;
  let maxOut = 0;
  let arrived: (() => void) | null = null;
  const api: NotesApi = {
    addToJournal: (body) =>
      new Promise<JournalResult>((resolve) => {
        sent.push(body);
        out += 1;
        maxOut = Math.max(maxOut, out);
        waiting.push({
          body,
          answer: (r) => {
            out -= 1;
            resolve(r);
          },
        });
        arrived?.();
      }),
  } as NotesApi;
  return {
    api,
    sent,
    maxOut: () => maxOut,
    /** The next request to arrive (already there, or when it does). */
    next: async (): Promise<Held> => {
      while (waiting.length === 0) await new Promise<void>((r) => (arrived = r));
      arrived = null;
      return waiting.shift() as Held;
    },
  };
}

const written = (rev = 'r1', id: string | null = '2026-12-14'): JournalResult => ({
  kind: 'written',
  created: false,
  id,
  path: 'journal/2026-12-14.org',
  rev,
});

describe('queue entries (11.2)', () => {
  it('an entry keeps its id, device-local capture time, day, target and text, durably', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const e = await q.add({ date: '2026-12-14', text: 'Sample topic\nFirst line.' });
    expect(e).toMatchObject({
      v: 1,
      capturedAt: '2026-12-14T09:30:05',
      date: '2026-12-14',
      target: 'journal-new-topic',
      text: 'Sample topic\nFirst line.',
    });
    expect(e.id).toMatch(/^[0-9a-f-]{36}$/u);
    // A reload (a new queue on the same device) reads it back.
    const again = new JournalQueue(clock, storage(true).manager);
    await again.load();
    expect(again.snapshot().entries).toEqual([e]);
  });

  it('under a topic: the topic as the batch 9 write names it, its name the fallback', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const e = await q.add({
      date: '2026-12-14',
      text: 'Fleece\nChecked.',
      under: { ordinal: 0, line: '* Frost', baseRev: 'abc', name: 'Frost' },
    });
    expect(e.target).toBe('journal-under-topic');
    expect(requestOf(e)).toEqual({
      date: '2026-12-14',
      under: {
        ordinal: 0,
        line: '* Frost',
        baseRev: 'abc',
        text: 'Fleece\nChecked.',
        fallback: 'Frost',
      },
      queueId: e.id,
      device: e.device,
    });
    const topic = await q.add({ date: '2026-12-14', text: 'Only a heading' });
    expect(requestOf(topic)).toEqual({
      date: '2026-12-14',
      topic: { heading: 'Only a heading' },
      queueId: topic.id,
      device: topic.device,
    });
  });

  it('review round 1, finding 5: `under.path` is a client-only field, never sent to the server', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const e = await q.add({
      date: '2026-12-14',
      text: 'Fleece\nChecked.',
      under: {
        ordinal: 0,
        line: '* Frost',
        baseRev: 'abc',
        name: 'Frost',
        path: ['* Winter prep'],
      },
    });
    // The request shape is exactly what it was before `path` existed.
    expect(requestOf(e)).toEqual({
      date: '2026-12-14',
      under: {
        ordinal: 0,
        line: '* Frost',
        baseRev: 'abc',
        text: 'Fleece\nChecked.',
        fallback: 'Frost',
      },
      queueId: e.id,
      device: e.device,
    });
    expect(requestOf(e).under).not.toHaveProperty('path');
  });

  it('captured order, also when the clock steps back; an online send that got no answer keeps its id', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const a = await q.add({ date: '2026-12-14', text: 'One', id: 'given-id-1' });
    now = new Date(2026, 11, 14, 9, 0);
    const b = await q.add({ date: '2026-12-14', text: 'Two' });
    expect(a.id).toBe('given-id-1');
    expect(b.order).toBeGreaterThan(a.order);
    expect(q.snapshot().entries.map((e) => e.text)).toEqual(['One', 'Two']);
  });

  it('the device refuses: QueueWriteError, nothing queued', async () => {
    await idb.restore();
    const q = new JournalQueue(clock, storage(true).manager);
    await expect(q.add({ date: '2026-12-14', text: 'Kept' })).rejects.toBeInstanceOf(
      QueueWriteError,
    );
    expect(q.snapshot().entries).toEqual([]);
    expect(q.snapshot().loadError).toMatch(/could not be read/u);
    idb = await installFakeIdb();
  });

  it('helpers: localStamp, splitEntry', () => {
    expect(localStamp(new Date(2027, 0, 2, 3, 4, 5))).toBe('2027-01-02T03:04:05');
    expect(splitEntry('\n\nHeading\r\nline one\rline two')).toEqual({
      heading: 'Heading',
      body: 'line one\nline two',
    });
  });
});

describe('persistent storage (11.4)', () => {
  it('asked once, on the first queued entry; the answer is kept on the device', async () => {
    const s = storage(true);
    const q = new JournalQueue(clock, s.manager);
    await q.add({ date: '2026-12-14', text: 'One' });
    await q.add({ date: '2026-12-14', text: 'Two' });
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(s.asked).toHaveLength(1);
    expect(q.snapshot().persistence).toBe('granted');
    const again = new JournalQueue(clock, storage(true).manager);
    await again.load();
    expect(again.snapshot().persistence).toBe('granted');
  });

  it('denied, or no API: said so', async () => {
    const q = new JournalQueue(clock, storage(false).manager);
    expect(await q.requestPersistence()).toBe('denied');
    const none = new JournalQueue(clock, {} as StorageManager);
    expect(await none.requestPersistence()).toBe('unsupported');
  });
});

describe('AC4: failures that may clear retry, in order, never adding twice (task 3.1)', () => {
  it('written and already-applied entries are marked sent, not deleted, and never block the next one', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const a = await q.add({ date: '2026-12-14', text: 'One' });
    const b = await q.add({ date: '2026-12-14', text: 'Two' });
    const s = scripted();
    const run = q.flush(s.api);
    // A second flush joins the first.
    expect(q.flush(s.api)).toBe(run);
    const first = await s.next();
    expect(first.body.queueId).toBe(a.id);
    expect(q.snapshot().sending).toBe(a.id);
    first.answer(written('r1', 'day-id'));
    const second = await s.next();
    expect(second.body.queueId).toBe(b.id);
    second.answer({ kind: 'already-applied', rev: 'r2' });
    const out = await run;
    expect(out.sent).toBe(2);
    expect(out.failed).toBeNull();
    expect(out.refused).toEqual([]);
    expect(out.sentEntries).toEqual([
      { entryId: a.id, date: '2026-12-14', noteId: 'day-id', path: 'journal/2026-12-14.org' },
      { entryId: b.id, date: '2026-12-14', noteId: null, path: null },
    ]);
    expect(s.maxOut()).toBe(1);
    // Kept on the device (design decision 3) until finalizeSent, never a
    // Delete control and never resent.
    expect(q.snapshot().entries.map((e) => [e.id, Boolean(e.sent)])).toEqual([
      [a.id, true],
      [b.id, true],
    ]);
    expect(await idbAllStrict('queue')).toHaveLength(2);
    expect(entryState(q.snapshot().entries[0] as QueueEntry, null)).toBe('sent');
    expect(await q.remove(a.id)).toBe('sent');
  });

  it('a may-clear failure (502) stops the flush there, in order, and the timer retries it (AC4)', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    await q.add({ date: '2026-12-14', text: 'One' });
    await q.add({ date: '2026-12-14', text: 'Two' });
    const s = scripted();
    const run = q.flush(s.api);
    (await s.next()).answer({ kind: 'unreachable', message: 'x' });
    const out = await run;
    expect(out.failed?.text).toBe('One');
    expect(out.failed?.failure?.message).toMatch(/push|remote|reach/iu);
    expect(out.failed?.failure?.serverWide).toBeUndefined();
    expect(entryState(out.failed as QueueEntry, null)).toBe('may-clear');
    expect(s.sent).toHaveLength(1);
    const kept = await idbAllStrict<QueueEntry>('queue');
    expect(kept.sort((x, y) => x.order - y.order).map((e) => [e.text, Boolean(e.failure)])).toEqual(
      [
        ['One', true],
        ['Two', false],
      ],
    );
    expect(q.snapshot().entries).toHaveLength(2);
    // The next trigger tries again from the same entry; written clears its reason with it.
    const again = q.flush(s.api);
    (await s.next()).answer(written());
    (await s.next()).answer(written());
    expect((await again).sent).toBe(2);
  });

  it('no answer (review round 1, PJ): it stops, the entry stays with its id and an uncertain-delivery reason (AC4)', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const e = await q.add({ date: '2026-12-14', text: 'One' });
    const s = scripted();
    const run = q.flush(s.api);
    (await s.next()).answer({ kind: 'offline' });
    expect(await run).toMatchObject({ sent: 0, offline: true });
    expect(q.snapshot().entries[0]?.id).toBe(e.id);
    expect(q.snapshot().entries[0]?.failure?.message).toBe(QUEUE_NO_ANSWER);
    const [kept] = await idbAllStrict<QueueEntry>('queue');
    expect(kept?.failure?.message).toBe(QUEUE_NO_ANSWER);
    // The next try sends the same id.
    const again = q.flush(s.api);
    const retry = await s.next();
    expect(retry.body.queueId).toBe(e.id);
    retry.answer(written());
    expect((await again).sent).toBe(1);
  });

  it('403 is server-wide: it stops the flush the same way, but is classified apart from a may-clear failure (AC4)', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    await q.add({ date: '2026-12-14', text: 'One' });
    const s = scripted();
    const run = q.flush(s.api);
    (await s.next()).answer({ kind: 'refused', status: 403, message: 'Writes are disabled.' });
    const out = await run;
    expect(out.failed?.failure?.serverWide).toBe(true);
    expect(out.failed?.failure?.message).toBeTruthy();
    expect(entryState(out.failed as QueueEntry, null)).toBe('server-wide');
  });

  it('classifyJournalFailure: the full table (design decision 4)', () => {
    expect(classifyJournalFailure({ kind: 'offline' })).toMatchObject({ cls: 'may-clear' });
    expect(classifyJournalFailure({ kind: 'refused', status: 400, message: 'bad' })).toMatchObject({
      cls: 'refused',
      message: 'bad',
    });
    expect(
      classifyJournalFailure({ kind: 'refused', status: 409, message: 'conflict' }),
    ).toMatchObject({ cls: 'refused', message: 'conflict' });
    expect(classifyJournalFailure({ kind: 'topic-changed', message: 'changed' })).toMatchObject({
      cls: 'refused',
      message: 'changed',
    });
    expect(classifyJournalFailure({ kind: 'refused', status: 403, message: 'off' })).toMatchObject({
      cls: 'server-wide',
    });
    for (const status of [500, 502, 503, 504, 418]) {
      expect(classifyJournalFailure({ kind: 'refused', status, message: 'x' })).toMatchObject({
        cls: 'may-clear',
      });
    }
    expect(classifyJournalFailure({ kind: 'unreachable', message: 'x' })).toMatchObject({
      cls: 'may-clear',
    });
    expect(classifyJournalFailure({ kind: 'busy', message: 'x' })).toMatchObject({
      cls: 'may-clear',
    });
    expect(classifyJournalFailure({ kind: 'uncertain', message: 'x' })).toMatchObject({
      cls: 'may-clear',
    });
    // A 500 not-created: the cause is the server, so it still retries (design decision 4).
    expect(
      classifyJournalFailure({ kind: 'refused', status: 500, message: 'Nothing was added.' }),
    ).toMatchObject({ cls: 'may-clear' });
  });
});

describe('AC3: a refused entry is recovered and does not block later entries (task 3.1)', () => {
  it('400: marked refused, the flush goes on to the next entry (spec: Refusal then a good entry)', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const a = await q.add({ date: '2026-12-14', text: 'One' });
    await q.add({ date: '2026-12-14', text: 'Two' });
    const s = scripted();
    const run = q.flush(s.api);
    (await s.next()).answer({ kind: 'refused', status: 400, message: 'Too long.' });
    (await s.next()).answer(written());
    const out = await run;
    expect(out.sent).toBe(1);
    expect(out.refused.map((e) => e.id)).toEqual([a.id]);
    expect(q.snapshot().entries[0]).toMatchObject({ id: a.id, refused: { message: 'Too long.' } });
    expect(entryState(q.snapshot().entries[0] as QueueEntry, null)).toBe('refused');
    expect(q.snapshot().entries[1]?.sent).toBeTruthy();
    // Never retried by the flush on its own.
    const again = q.flush(s.api);
    expect((await again).sent).toBe(0);
    expect(s.sent).toHaveLength(2);
  });

  it('409 (topic-changed): the same refused class, flush goes on (design decision 4)', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    await q.add({ date: '2026-12-14', text: 'One' });
    await q.add({ date: '2026-12-14', text: 'Two' });
    const s = scripted();
    const run = q.flush(s.api);
    (await s.next()).answer({ kind: 'topic-changed', message: 'Changed elsewhere.' });
    (await s.next()).answer(written());
    const out = await run;
    expect(out.sent).toBe(1);
    expect(out.refused[0]?.refused?.message).toBe('Changed elsewhere.');
  });

  it('editRefused stores the new text, clears the refusal, and the next flush sends it (spec: Edit and resend)', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const a = await q.add({ date: '2026-12-14', text: 'One' });
    await q.add({ date: '2026-12-14', text: 'Two' });
    const s = scripted();
    const first = q.flush(s.api);
    (await s.next()).answer({ kind: 'refused', status: 409, message: 'Conflict.' });
    (await s.next()).answer(written());
    await first;
    expect(await q.editRefused(a.id, 'One, fixed')).toBe('updated');
    const edited = q.snapshot().entries[0];
    expect(edited?.text).toBe('One, fixed');
    expect(edited?.refused).toBeUndefined();
    expect(edited?.failure).toBeUndefined();
    const second = q.flush(s.api);
    const retry = await s.next();
    expect(retry.body.queueId).toBe(a.id);
    expect(retry.body.topic?.heading).toBe('One, fixed');
    retry.answer(written());
    expect((await second).sent).toBe(1);
  });

  it('editRefused refuses an entry that is not refused (an unknown outcome stays unchanged)', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const a = await q.add({ date: '2026-12-14', text: 'One' });
    expect(await q.editRefused(a.id, 'Changed')).toBe('not-refused');
    expect(q.snapshot().entries[0]?.text).toBe('One');
    expect(await q.editRefused('missing-id', 'x')).toBe('missing');
  });
});

describe('a written entry this device cannot record as sent (task 3.1)', () => {
  it('kept as a may-clear failure (QUEUE_RECORD_FAILED); the next try records it without resending', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const a = await q.add({ date: '2026-12-14', text: 'One' });
    await q.add({ date: '2026-12-14', text: 'Two' });
    const s = scripted();
    // Throws once, only for the `queue` store's put (the settle write):
    // the new send-in-flight marker also calls `put`, on `kv`, and must
    // not be the call this mock intercepts (queue-first-adds gap 1).
    const original = FakeObjectStore.prototype.put;
    let thrown = false;
    const refuse = vi.spyOn(FakeObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<typeof original>
    ) {
      if (!thrown && this.name === 'queue') {
        thrown = true;
        throw new DOMException('refused', 'UnknownError');
      }
      return original.apply(this, args);
    });
    try {
      const run = q.flush(s.api);
      (await s.next()).answer(written());
      const out = await run;
      expect(out.sent).toBe(0);
      expect(out.failed?.id).toBe(a.id);
      expect(out.failed?.failure?.message).toBe(QUEUE_RECORD_FAILED);
      expect(s.sent).toHaveLength(1);
    } finally {
      refuse.mockRestore();
    }
    // The next trigger: the same id, already applied (the server already
    // wrote it), then the next entry goes.
    const next = q.flush(s.api);
    const retry = await s.next();
    expect(retry.body.queueId).toBe(a.id);
    retry.answer({ kind: 'already-applied', rev: 'r1' });
    (await s.next()).answer(written());
    expect((await next).sent).toBe(2);
  });
});

describe('flush order and concurrency (11.3)', () => {
  it('never starts while another write is out (never in parallel with another write)', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    await q.add({ date: '2026-12-14', text: 'One' });
    const s = scripted();
    const end = beginWrite('note-save');
    expect(await q.flush(s.api)).toMatchObject({ sent: 0 });
    expect(s.sent).toEqual([]);
    end();
    const run = q.flush(s.api);
    (await s.next()).answer(written());
    expect((await run).sent).toBe(1);
  });
});

describe('delete before sync (11.4) and remove refusing sent/sending entries (task 3.1)', () => {
  it('spec: Delete a queued item (removed from the queue, the count decreases)', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const a = await q.add({ date: '2026-12-14', text: 'One' });
    await q.add({ date: '2026-12-14', text: 'Two' });
    expect(await q.remove(a.id)).toBe('removed');
    expect(q.snapshot().entries.map((e) => e.text)).toEqual(['Two']);
    expect((await idbAllStrict<QueueEntry>('queue')).map((e) => e.text)).toEqual(['Two']);
    expect(await q.remove(a.id)).toBe('missing');
  });

  it('the entry being sent cannot be deleted; a different entry deletes at once, never sent (queue-first-adds gap 1)', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const a = await q.add({ date: '2026-12-14', text: 'One' });
    const b = await q.add({ date: '2026-12-14', text: 'Two' });
    const c = await q.add({ date: '2026-12-14', text: 'Three' });
    const s = scripted();
    const run = q.flush(s.api);
    const first = await s.next();
    expect(await q.remove(a.id)).toBe('sending');
    // A different entry deletes at once: it never waits for the send out
    // to settle (the fix for the liveness gap: delete only ever blocks on
    // the one entry actually on the wire).
    expect(await q.remove(b.id)).toBe('removed');
    first.answer(written());
    (await s.next()).answer(written());
    expect((await run).sent).toBe(2);
    expect(s.sent.map((r) => r.queueId)).toEqual([a.id, c.id]);
  });

  it('a sent entry refuses remove from any tab (design decision 3)', async () => {
    const a = new JournalQueue(clock, storage(true).manager);
    const e = await a.add({ date: '2026-12-14', text: 'One' });
    const s = writesAll();
    await a.flush(s.api);
    expect(a.snapshot().entries[0]?.sent).toBeTruthy();
    const b = new JournalQueue(clock, storage(true).manager);
    await b.load();
    expect(await b.remove(e.id)).toBe('sent');
    expect(await a.remove(e.id)).toBe('sent');
    expect((await idbAllStrict<QueueEntry>('queue')).map((x) => x.id)).toEqual([e.id]);
  });
});

describe('finalizeSent (task 3.3)', () => {
  it('removes a sent entry from the mirror synchronously, and the device in the background', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const s = writesAll();
    const e = await q.add({ date: '2026-12-14', text: 'One' });
    await q.flush(s.api);
    expect(q.snapshot().entries).toHaveLength(1);
    q.finalizeSent(e.id);
    // Synchronous: gone from the mirror at once, no await needed.
    expect(q.snapshot().entries).toEqual([]);
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(await idbAllStrict('queue')).toEqual([]);
  });

  it('does nothing for an entry that is not (or no longer) sent', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const e = await q.add({ date: '2026-12-14', text: 'One' });
    q.finalizeSent(e.id);
    expect(q.snapshot().entries).toHaveLength(1);
    q.finalizeSent('not-real');
    expect(q.snapshot().entries).toHaveLength(1);
  });
});

describe('selectors: entryState, dayHasPendingAdd, queueReport, pendingSentEntries (task 3.1/3.3)', () => {
  const base: QueueEntry = {
    v: 1,
    id: 'x',
    capturedAt: '2026-12-14T09:30:05',
    date: '2026-12-14',
    target: 'journal-new-topic',
    text: 'One',
    device: 'd',
    order: 1,
  };

  it('entryState covers all six states, including an old entry with only `failure`', () => {
    expect(entryState(base, null)).toBe('waiting');
    expect(entryState(base, 'x')).toBe('sending');
    expect(entryState({ ...base, sent: { at: 'a', id: null, path: '' } }, null)).toBe('sent');
    expect(entryState({ ...base, refused: { message: 'm', at: 'a' } }, null)).toBe('refused');
    expect(entryState({ ...base, failure: { message: 'm', at: 'a' } }, null)).toBe('may-clear');
    expect(
      entryState({ ...base, failure: { message: 'm', at: 'a', serverWide: true } }, null),
    ).toBe('server-wide');
  });

  it('dayHasPendingAdd: an unfailed entry online, or a sent one unread, regardless of online', () => {
    const waiting = base;
    const refused = { ...base, id: 'y', refused: { message: 'm', at: 'a' } };
    const sent = { ...base, id: 'z', sent: { at: 'a', id: null, path: '' } };
    expect(dayHasPendingAdd([waiting], '2026-12-14', true)).toBe(true);
    expect(dayHasPendingAdd([waiting], '2026-12-14', false)).toBe(false);
    expect(dayHasPendingAdd([refused], '2026-12-14', true)).toBe(false);
    expect(dayHasPendingAdd([sent], '2026-12-14', false)).toBe(true);
    expect(dayHasPendingAdd([waiting], '2026-12-15', true)).toBe(false);
  });

  it('queueReport: Saving (queueSending) while online for waiting or sent entries, never for refused/failed', () => {
    const refused = { ...base, id: 'y', refused: { message: 'm', at: 'a' } };
    const sent = { ...base, id: 'z', sent: { at: 'a', id: null, path: '' } };
    expect(queueReport([base], true)).toEqual({ queued: 0, queueFailed: 0, queueSending: true });
    expect(queueReport([base], false)).toEqual({ queued: 1, queueFailed: 0, queueSending: false });
    expect(queueReport([refused], true)).toEqual({
      queued: 0,
      queueFailed: 1,
      queueSending: false,
    });
    expect(queueReport([sent], false)).toEqual({ queued: 0, queueFailed: 0, queueSending: true });
  });

  it('bug fix (task 4.3): an unfailed entry behind a stuck (may-clear) head is not Saving', () => {
    const headFailed = { ...base, id: 'head', failure: { message: 'No answer.', at: 'a' } };
    const behindIt = { ...base, id: 'behind', order: 2 };
    // Online: the flush stopped at the failed head, so nothing behind it is
    // actually about to send — Not synced (queueFailed), never Saving.
    expect(queueReport([headFailed, behindIt], true)).toEqual({
      queued: 0,
      queueFailed: 1,
      queueSending: false,
    });
    // Offline: still queued (both, N queued), same as before this fix —
    // nothing sends either way, so position relative to the failure does
    // not matter for the offline count.
    expect(queueReport([headFailed, behindIt], false)).toEqual({
      queued: 1,
      queueFailed: 1,
      queueSending: false,
    });
    // A refused head does not block the flush (pickHead skips it): the
    // entry behind it is still reachable and reads Saving online.
    const headRefused = { ...base, id: 'head', refused: { message: 'm', at: 'a' } };
    expect(queueReport([headRefused, behindIt], true)).toEqual({
      queued: 0,
      queueFailed: 1,
      queueSending: true,
    });
  });

  it('pendingSentEntries', () => {
    const sent = { ...base, id: 'z', sent: { at: 'a', id: null, path: '' } };
    expect(pendingSentEntries([base, sent])).toEqual([sent]);
  });

  it('task 4.2: cardMarker reads design decision 9\u2019s table', () => {
    const under = {
      ...base,
      under: { ordinal: 0, line: '* Garden', baseRev: 'r0', name: 'Garden' },
    };
    expect(cardMarker(base, null, true)).toBe('sending');
    expect(cardMarker(base, null, false)).toBe('queued');
    expect(cardMarker(base, 'x', false)).toBe('queued');
    expect(cardMarker(under, null, false)).toBe('queued \u00b7 under Garden');
    const sent = { ...base, sent: { at: 'a', id: null, path: '' } };
    expect(cardMarker(sent, null, false)).toBe('sending');
    const mayClear = { ...base, failure: { message: 'm', at: 'a' } };
    expect(cardMarker(mayClear, null, true)).toBe('not sent yet');
    const serverWide = { ...base, failure: { message: 'm', at: 'a', serverWide: true as const } };
    expect(cardMarker(serverWide, null, true)).toBe('not sent yet');
    const refused = { ...base, refused: { message: 'm', at: 'a' } };
    expect(cardMarker(refused, null, true)).toBe('not added');
  });

  it('task 4.2: cardReason, cardCanEdit, cardCanClear', () => {
    expect(cardReason(base)).toBeNull();
    const refused = { ...base, refused: { message: 'Bad heading', at: 'a' } };
    const mayClear = { ...base, failure: { message: 'No answer', at: 'a' } };
    expect(cardReason(refused)).toBe('Bad heading');
    expect(cardReason(mayClear)).toBe('No answer');
    expect(cardCanEdit(refused)).toBe(true);
    expect(cardCanEdit(mayClear)).toBe(false);
    expect(cardCanEdit(base)).toBe(false);
    expect(cardCanClear(refused)).toBe(true);
    expect(cardCanClear(mayClear)).toBe(true);
    expect(cardCanClear(base)).toBe(false);
  });
});

/** A journal route that writes every request at once. */
function writesAll() {
  const sent: JournalRequest[] = [];
  const api = {
    addToJournal: (body: JournalRequest) => {
      sent.push(body);
      return Promise.resolve(written());
    },
  } as NotesApi;
  return { api, sent };
}

describe('two tabs on one device (review round 1, PA)', () => {
  it('deleted in one tab, never sent by another', async () => {
    const a = new JournalQueue(clock, storage(true).manager);
    const b = new JournalQueue(clock, storage(true).manager);
    const e = await a.add({ date: '2026-12-14', text: 'Deleted' });
    await b.load();
    expect(b.snapshot().entries.map((x) => x.id)).toEqual([e.id]);
    expect(await a.remove(e.id)).toBe('removed');
    const s = writesAll();
    expect(await b.flush(s.api)).toMatchObject({ sent: 0, failed: null });
    expect(s.sent).toEqual([]);
    expect(await idbAllStrict('queue')).toEqual([]);
  });

  it('a delete in another tab, while this entry sends, is refused at once (never blocks, task: queue-first-adds gap 1)', async () => {
    const a = new JournalQueue(clock, storage(true).manager);
    const b = new JournalQueue(clock, storage(true).manager);
    const e = await a.add({ date: '2026-12-14', text: 'Out' });
    await b.load();
    const s = scripted();
    const run = b.flush(s.api);
    const held = await s.next();
    // Refused at once: remove() never waits for the send out to settle.
    expect(await a.remove(e.id)).toBe('sending');
    held.answer({ kind: 'unreachable', message: 'x' });
    await run;
    // Once settled (here, kept as a may-clear failure), the delete can go.
    expect(await a.remove(e.id)).toBe('removed');
    expect(await idbAllStrict('queue')).toEqual([]);
  });

  it('captured order across tabs: the older entry goes first', async () => {
    const a = new JournalQueue(clock, storage(true).manager);
    const b = new JournalQueue(clock, storage(true).manager);
    await a.load();
    await b.load();
    await a.add({ date: '2026-12-14', text: 'First' });
    await b.add({ date: '2026-12-14', text: 'Second' });
    const s = writesAll();
    expect((await b.flush(s.api)).sent).toBe(2);
    expect(s.sent.map((r) => r.topic?.heading)).toEqual(['First', 'Second']);
  });

  it('RED first (queue-first-adds gap 1): add() resolves even while another tab\u2019s send never answers', async () => {
    const a = new JournalQueue(clock, storage(true).manager);
    const b = new JournalQueue(clock, storage(true).manager);
    await a.add({ date: '2026-12-14', text: 'Stuck' });
    await b.load();
    // A send that answers only once this test lets it: with the old single
    // lock held across the network request, add() on another tab starves
    // for as long as this one is out, however long that is.
    let resolveSend: (r: JournalResult) => void = () => undefined;
    const sendPromise = new Promise<JournalResult>((resolve) => {
      resolveSend = resolve;
    });
    const stuck = { addToJournal: () => sendPromise } as unknown as NotesApi;
    const stillRunning = b.flush(stuck);
    // Give the flush a tick to pick the head and start "sending" it.
    await new Promise<void>((r) => setTimeout(r, 0));
    // A generous margin (old bug hangs forever regardless of its size; this
    // only protects against a busy CI box, not the thing under test).
    const race = await Promise.race([
      a.add({ date: '2026-12-14', text: 'Fast' }).then(() => 'added' as const),
      new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 8000)),
    ]);
    expect(race).toBe('added');
    expect(a.snapshot().entries.map((e) => e.text)).toEqual(['Stuck', 'Fast']);
    // Let the held send settle as a may-clear failure (stops the flush
    // there rather than moving on to send "Fast" too), so this test leaves
    // nothing in flight for later tests (pending-saves' admission flag is
    // a module singleton).
    resolveSend({ kind: 'offline' });
    await stillRunning;
  });

  it('two tabs never send the same entry concurrently: the second joins instead of repeating it', async () => {
    const a = new JournalQueue(clock, storage(true).manager);
    const b = new JournalQueue(clock, storage(true).manager);
    const e = await a.add({ date: '2026-12-14', text: 'One' });
    await b.load();
    const s = scripted();
    const runA = a.flush(s.api);
    const first = await s.next();
    expect(first.body.queueId).toBe(e.id);
    // b's flush starts while a's send for the same entry is still out: it
    // must not fire a second request for it.
    const runB = b.flush(s.api);
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(s.sent).toHaveLength(1);
    first.answer(written());
    expect((await runA).sent).toBe(1);
    // Once a settled it, b's flush finds nothing left to send.
    expect((await runB).sent).toBe(0);
    expect(s.sent).toHaveLength(1);
  });
});

describe('a failed sendingId marker write (review round 1, finding 1)', () => {
  it('aborts the send before any network call, as may-clear, never racing remove()', async () => {
    const { idbPut } = await import('./idb');
    const mockedPut = idbPut as unknown as ReturnType<typeof vi.fn>;
    // Fail only the write of the SENDING_KEY marker (3rd arg === 'sendingId').
    mockedPut.mockImplementation(async (store: string, value: unknown, key?: string) => {
      const actual = await vi.importActual<typeof import('./idb')>('./idb');
      if (store === 'kv' && key === 'sendingId') {
        throw new Error('simulated storage hiccup');
      }
      return actual.idbPut(store as never, value, key);
    });

    const a = new JournalQueue(clock); // the tab that would send
    const b = new JournalQueue(clock); // another tab, calling remove()
    const e = await a.add({ date: '2026-12-14', text: 'Racing' });
    await b.load();

    let called = 0;
    const api = {
      addToJournal: () => {
        called += 1;
        return new Promise<JournalResult>(() => undefined); // never answers
      },
    } as unknown as NotesApi;

    const out = await a.flush(api);
    // The marker write failed, so the attempt was aborted before any
    // request went out: no network call, the entry kept but marked
    // may-clear so a later trigger or the timer retries it.
    expect(called).toBe(0);
    expect(out.failed?.id).toBe(e.id);
    expect(entryState(out.failed as QueueEntry, null)).toBe('may-clear');
    expect(a.snapshot().sending).toBeNull();

    // Tab B, reading the device fresh, sees the same: not sending, so it
    // may delete it outright (never races a send that never started).
    expect(await b.remove(e.id)).toBe('removed');
    expect(await idbAllStrict('queue')).toEqual([]);
  });

  it('settleSent never resurrects an entry another tab deleted meanwhile', async () => {
    // Mock restore between tests only clears call history, not the custom
    // implementation set above (it is the mock's "original"): put it back
    // to delegating to the real idbPut for this test.
    const { idbPut } = await import('./idb');
    const mockedPut = idbPut as unknown as ReturnType<typeof vi.fn>;
    const actual = await vi.importActual<typeof import('./idb')>('./idb');
    mockedPut.mockImplementation(actual.idbPut);

    const a = new JournalQueue(clock);
    const e = await a.add({ date: '2026-12-14', text: 'Racing' });

    let resolveSend: (r: JournalResult) => void = () => undefined;
    const sendPromise = new Promise<JournalResult>((resolve) => {
      resolveSend = resolve;
    });
    const api = { addToJournal: () => sendPromise } as unknown as NotesApi;

    const run = a.flush(api);
    // Give sendHead time to pick the head, write the marker and call send
    // (several IndexedDB round trips, each its own task queue cycle).
    for (let i = 0; i < 50 && a.snapshot().sending !== e.id; i++) {
      await new Promise<void>((r) => setTimeout(r, 1));
    }
    expect(a.snapshot().sending).toBe(e.id);

    // The entry is deleted directly from the device store, standing in for
    // any path that gets the entry gone from under an in-flight send
    // despite the marker (a device wipe, or a future caller of `idbDelete`
    // that does not go through `remove()`'s own checks).
    await idbDelete('queue', e.id);

    // The server answers after the entry is already gone from the device.
    resolveSend({
      kind: 'written',
      created: false,
      id: 'day-id',
      path: 'journal/2026-12-14.org',
      rev: 'r1',
    });
    await run;

    // Never written back: the device stays empty, not an undeletable ghost.
    expect(await idbAllStrict('queue')).toEqual([]);
    expect(a.snapshot().entries).toEqual([]);
  });
});

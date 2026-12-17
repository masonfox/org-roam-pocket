/** @vitest-environment jsdom */
/**
 * Batch 11 (11.2 to 11.4): the device's journal queue against a fake
 * IndexedDB and a scripted journal route. Every wait is on a promise the
 * test holds (a send it releases), never on time.
 */
import { IDBObjectStore as FakeObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JournalRequest, JournalResult, NotesApi } from '../api/client';
import { beginWrite } from '../editor/pending-saves';
import { installFakeIdb } from '../test-utils';
import { idbAllStrict } from './idb';
import {
  JournalQueue,
  QUEUE_CLEANUP_FAILED,
  QUEUE_NO_ANSWER,
  QueueWriteError,
  localStamp,
  requestOf,
  splitEntry,
  type QueueEntry,
} from './queue';

let idb: Awaited<ReturnType<typeof installFakeIdb>>;
let now = new Date(2026, 11, 14, 9, 30, 5);
const clock = () => now;

beforeEach(async () => {
  idb = await installFakeIdb();
  now = new Date(2026, 11, 14, 9, 30, 5);
});
afterEach(async () => {
  await idb.restore();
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

const written = (rev = 'r1'): JournalResult => ({
  kind: 'written',
  created: false,
  id: '2026-12-14',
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

describe('flush (11.3)', () => {
  it('in captured order, one at a time, each with its id; written entries leave the device', async () => {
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
    first.answer(written());
    const second = await s.next();
    expect(second.body.queueId).toBe(b.id);
    second.answer({ kind: 'already-applied', rev: 'r2' });
    expect(await run).toEqual({ sent: 2, failed: null, offline: false, otherConflictIds: [] });
    expect(s.maxOut()).toBe(1);
    expect(q.snapshot()).toMatchObject({ entries: [], sending: null });
    expect(await idbAllStrict('queue')).toEqual([]);
  });

  it('spec: Push fails on flush (it stops there, the entries stay queued with the reason; no retry by itself)', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    await q.add({ date: '2026-12-14', text: 'One' });
    await q.add({ date: '2026-12-14', text: 'Two' });
    const s = scripted();
    const run = q.flush(s.api);
    (await s.next()).answer({ kind: 'unreachable', message: 'x' });
    const out = await run;
    expect(out.failed?.text).toBe('One');
    expect(out.failed?.failure?.message).toMatch(/push|remote|reach/iu);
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

  it('no answer (review round 1, PJ): it stops, the entry stays with its id and an uncertain-delivery reason', async () => {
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

describe('a written entry the device cannot delete (review round 2, QD)', () => {
  it('the flush stops there with a storage error (never the same request again); the next trigger clears it', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const e = await q.add({ date: '2026-12-14', text: 'One' });
    await q.add({ date: '2026-12-14', text: 'Two' });
    const s = scripted();
    const refuse = vi.spyOn(FakeObjectStore.prototype, 'delete').mockImplementation(() => {
      throw new DOMException('refused', 'UnknownError');
    });
    try {
      const run = q.flush(s.api);
      (await s.next()).answer(written());
      // The run settles; no second request (the same head again, or the next one).
      const again = await Promise.race([run.then(() => null), s.next()]);
      expect(again).toBeNull();
      const out = await run;
      expect(out.sent).toBe(0);
      expect(out.failed?.id).toBe(e.id);
      expect(s.sent).toHaveLength(1);
      // The row stays visible with the storage error.
      expect(q.snapshot().entries.map((x) => x.text)).toEqual(['One', 'Two']);
      expect(q.snapshot().entries[0]?.failure?.message).toBe(QUEUE_CLEANUP_FAILED);
    } finally {
      refuse.mockRestore();
    }
    // The next trigger: the same id, already applied, then the next entry.
    const next = q.flush(s.api);
    const retry = await s.next();
    expect(retry.body.queueId).toBe(e.id);
    retry.answer({ kind: 'already-applied', rev: 'r1' });
    (await s.next()).answer(written());
    expect((await next).sent).toBe(2);
    expect(q.snapshot().entries).toEqual([]);
  });
});

describe('delete before sync (11.4)', () => {
  it('spec: Delete a queued item (removed from the queue, the count decreases)', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const a = await q.add({ date: '2026-12-14', text: 'One' });
    await q.add({ date: '2026-12-14', text: 'Two' });
    expect(await q.remove(a.id)).toBe('removed');
    expect(q.snapshot().entries.map((e) => e.text)).toEqual(['Two']);
    expect((await idbAllStrict<QueueEntry>('queue')).map((e) => e.text)).toEqual(['Two']);
    expect(await q.remove(a.id)).toBe('missing');
  });

  it('the entry being sent cannot be deleted; one deleted while another sends is never sent', async () => {
    const q = new JournalQueue(clock, storage(true).manager);
    const a = await q.add({ date: '2026-12-14', text: 'One' });
    const b = await q.add({ date: '2026-12-14', text: 'Two' });
    const c = await q.add({ date: '2026-12-14', text: 'Three' });
    const s = scripted();
    const run = q.flush(s.api);
    const first = await s.next();
    expect(await q.remove(a.id)).toBe('sending');
    // A delete waits for the send out to settle (PA), then goes before the next pick.
    const removing = q.remove(b.id);
    first.answer(written());
    expect(await removing).toBe('removed');
    (await s.next()).answer(written());
    expect((await run).sent).toBe(2);
    expect(s.sent.map((r) => r.queueId)).toEqual([a.id, c.id]);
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

  it('a delete in another tab waits for the send out to settle', async () => {
    const a = new JournalQueue(clock, storage(true).manager);
    const b = new JournalQueue(clock, storage(true).manager);
    const e = await a.add({ date: '2026-12-14', text: 'Out' });
    await b.load();
    const s = scripted();
    const run = b.flush(s.api);
    const held = await s.next();
    let removed: string | null = null;
    const removing = a.remove(e.id).then((r) => (removed = r));
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(removed).toBeNull();
    held.answer({ kind: 'unreachable', message: 'x' });
    await run;
    await removing;
    // It was still there when the send settled: kept with its reason, then deleted.
    expect(removed).toBe('removed');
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
});

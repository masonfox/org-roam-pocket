/** @vitest-environment jsdom */
/**
 * Batch 11 round 1, PD: a copied text belongs to the IDs its file had in that
 * copy. Against a fake IndexedDB; the notes are invented placeholders.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IndexNode, IndexSnapshot, OfflineCopy } from '../api/client';
import { installFakeIdb } from '../test-utils';
import { OfflineCache } from './cache';

let idb: Awaited<ReturnType<typeof installFakeIdb>>;
beforeEach(async () => {
  idb = await installFakeIdb();
});
afterEach(async () => {
  await idb.restore();
});

const at = new Date(2026, 11, 14, 9, 30);
const node = (id: string, title: string, file = 'notes/shared-path.org'): IndexNode => ({
  id,
  title,
  aliases: [],
  file,
  level: 0,
  olp: null,
  tags: [],
  type: 'note',
});
const copyOf = (rev: string, text: string, nodes: IndexNode[]): OfflineCopy => ({
  rev,
  files: { 'notes/shared-path.org': text },
  backlinks: {},
  nodes,
});
const indexOf = (rev: string, nodes: IndexNode[]): IndexSnapshot => ({
  rev,
  builtAt: at.toISOString(),
  nodes,
  links: [],
});

describe('cached text is tied to its note (review round 1, PD)', () => {
  it('an ID the copy did not have is not yet cached, even when its file is in the copy', async () => {
    const cache = new OfflineCache(() => at);
    const first = node('id-first-occupant', 'Seed trays');
    const second = node('id-second-occupant', 'Pruning notes');
    await cache.storeCopy(copyOf('rev-one', '#+title: Seed trays\nSow in March.\n', [first]));
    // The file now holds another note; the index knows it, the copy does not yet.
    await cache.putIndex(indexOf('rev-two', [second]));
    expect(await cache.note(second.id)).toBeNull();
    expect((await cache.note(first.id))?.text).toContain('Sow in March.');
    // Find: the hit is the copy's note, never the new ID.
    const found = await cache.search('march', 0);
    expect(found?.groups.map((g) => g.id)).toEqual([first.id]);
  });

  it('text, revision and node come from one copy while another replaces it', async () => {
    const cache = new OfflineCache(() => at);
    const n = node('id-steady', 'Compost turning');
    await cache.storeCopy(copyOf('rev-one', 'text one\n', [n]));
    await cache.putIndex(indexOf('rev-one', [n]));
    const reading = cache.note(n.id);
    const replacing = cache.storeCopy(copyOf('rev-two', 'text two\n', [n]));
    const [got] = await Promise.all([reading, replacing]);
    expect([got?.rev, got?.text]).toSatisfy(
      ([rev, text]: [string, string]) =>
        (rev === 'rev-one' && text === 'text one\n') ||
        (rev === 'rev-two' && text === 'text two\n'),
    );
  });
});

describe('phone performance (review round 1, PM)', () => {
  it('eviction never reads the notes: a count and a key cursor on the time index', async () => {
    let t = at.getTime();
    const cache = new OfflineCache(() => new Date((t += 1000)), { notes: 2, chars: 1000 });
    const { IDBObjectStore } = await import('fake-indexeddb');
    const getAll = IDBObjectStore.prototype.getAll;
    const reads: string[] = [];
    IDBObjectStore.prototype.getAll = function (this: IDBObjectStore, ...args) {
      reads.push(this.name);
      return getAll.apply(this, args);
    } as typeof getAll;
    try {
      for (const id of ['id-one', 'id-two', 'id-three']) {
        await cache.putNote({
          ...node(id, id, `notes/${id}.org`),
          rev: 'r',
          text: 'x\n',
          backlinks: [],
        });
      }
    } finally {
      IDBObjectStore.prototype.getAll = getAll;
    }
    expect(reads).toEqual([]);
    expect(await cache.note('id-one')).toBeNull();
    expect((await cache.note('id-two'))?.id).toBe('id-two');
    expect((await cache.note('id-three'))?.id).toBe('id-three');
  });

  it('offline search reads the files in one transaction, and a superseded search stops', async () => {
    const cache = new OfflineCache(() => at);
    const nodes = Array.from({ length: 450 }, (_, i) =>
      node(`id-${i}`, `Bed ${i}`, `notes/bed-${i}.org`),
    );
    await cache.storeCopy({
      rev: 'rev-one',
      files: Object.fromEntries(
        nodes.map((n) => [n.file, `#+title: ${n.title}\nMulch the bed.\n`]),
      ),
      backlinks: {},
      nodes,
    });
    const { IDBDatabase } = await import('fake-indexeddb');
    const transaction = IDBDatabase.prototype.transaction;
    let opened = 0;
    IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args) {
      opened += 1;
      return transaction.apply(this, args);
    } as typeof transaction;
    try {
      const found = await cache.search('mulch', 0);
      expect(found?.total).toBe(450);
      expect(opened).toBe(1);
    } finally {
      IDBDatabase.prototype.transaction = transaction;
    }
    const gone = new AbortController();
    gone.abort();
    await expect(cache.search('mulch', 0, gone.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});

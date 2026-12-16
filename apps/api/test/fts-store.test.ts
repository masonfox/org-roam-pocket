/**
 * Task 5.2: the full-text store's lifecycle (decision record AC15): reuse when
 * the stored rev matches, rebuild on a new rev, recreate a corrupt file, fall
 * back to memory when the cache directory cannot be written. Plus the FTS5
 * availability guard and a 1,000-note rebuild timing.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { indexCorpus, type SourceFile } from '@org-roam-pocket/org';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sanitizeQuery } from '../src/search/query';
import { FTS_FILE, FtsStore, fts5Available } from '../src/search/store';

const REV_A = 'a'.repeat(40);
const REV_B = 'b'.repeat(40);

function note(i: number, extra = ''): SourceFile {
  const id = `cccccccc-0000-4000-8000-${String(i).padStart(12, '0')}`;
  return {
    path: `permanent/generated_${i}.org`,
    text: `:PROPERTIES:\n:ID:       ${id}\n:END:\n#+title: Generated note ${i}\n\nAn invented body about lanterns and kettles, number ${i}. ${extra}\n\n* First part\nThe first part mentions orchards.\n\n* Second part\nThe second part mentions meadows.\n`,
  };
}

function corpus(
  n: number,
  extra = '',
): { files: SourceFile[]; nodes: ReturnType<typeof indexCorpus>['nodes'] } {
  const files = Array.from({ length: n }, (_, i) => note(i, extra));
  return { files, nodes: indexCorpus(files).nodes };
}

const total = (store: FtsStore, q: string) =>
  store.search(sanitizeQuery(q).match as string, 0, 50).total;

let dir: string;
const stores: FtsStore[] = [];
const logs: string[] = [];
const open = (cacheDir: string | null) => {
  const s = FtsStore.open(cacheDir, (m) => logs.push(m));
  stores.push(s);
  return s;
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'orp-fts-'));
  logs.length = 0;
});
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('FtsStore', () => {
  it('FTS5 is compiled into this Node build', () => {
    expect(fts5Available()).toBe(true);
    const s = open(null);
    expect(s.available).toBe(true);
  });

  it('reuses matching rev', () => {
    const cache = join(dir, 'cache');
    const { files, nodes } = corpus(3);
    const first = open(cache);
    expect(first.path).toBe(join(cache, FTS_FILE));
    expect(first.sync(REV_A, files, nodes)).toBe('rebuilt');
    first.close();

    const second = open(cache);
    expect(second.rev).toBe(REV_A);
    // Different texts under the same rev are not read: the stored index is kept.
    expect(second.sync(REV_A, [], [])).toBe('reused');
    expect(total(second, 'lanterns')).toBe(3);
  });

  it('rebuilds on new rev', () => {
    const cache = join(dir, 'cache');
    const a = corpus(3);
    const store = open(cache);
    store.sync(REV_A, a.files, a.nodes);
    expect(total(store, 'pumpkins')).toBe(0);
    const b = corpus(5, 'Also pumpkins.');
    expect(store.sync(REV_B, b.files, b.nodes)).toBe('rebuilt');
    expect(store.rev).toBe(REV_B);
    expect(total(store, 'pumpkins')).toBe(5);
    expect(total(store, 'lanterns')).toBe(5);
    // A null rev (no commit) always rebuilds.
    expect(store.sync(null, a.files, a.nodes)).toBe('rebuilt');
    expect(store.rev).toBeNull();
  });

  it('rebuilds a cache from before the HEAD-only index once, even at the same rev (review round 9)', () => {
    const cache = join(dir, 'cache');
    // Schema 1 indexed the work tree: a draft's text could sit in a cache stored for H.
    const stale = corpus(3, 'Zanzibar quokka.');
    open(cache).sync(REV_A, stale.files, stale.nodes);
    for (const s of stores.splice(0)) s.close();
    const raw = new DatabaseSync(join(cache, FTS_FILE));
    raw.prepare("UPDATE meta SET value = '1' WHERE key = 'schema'").run();
    raw.close();

    const committed = corpus(3);
    const store = open(cache);
    expect(store.sync(REV_A, committed.files, committed.nodes)).toBe('rebuilt');
    expect(total(store, 'quokka')).toBe(0);
    expect(total(store, 'lanterns')).toBe(3);
    for (const s of stores.splice(0)) s.close();
    // Rebuilt once: the new cache is reused at that rev from then on.
    expect(open(cache).sync(REV_A, [], [])).toBe('reused');
  });

  it('recreates corrupt file', () => {
    const cache = join(dir, 'cache');
    const { files, nodes } = corpus(2);
    open(cache).sync(REV_A, files, nodes);
    for (const s of stores.splice(0)) s.close();
    writeFileSync(join(cache, FTS_FILE), 'this is not a sqlite database '.repeat(200));

    const store = open(cache);
    expect(store.available).toBe(true);
    expect(store.path).toBe(join(cache, FTS_FILE));
    expect(store.rev).toBeNull();
    expect(logs.some((l) => l.includes('recreating'))).toBe(true);
    expect(store.sync(REV_A, files, nodes)).toBe('rebuilt');
    expect(total(store, 'orchards')).toBe(2);
  });

  it('recreates a file whose FTS index data is damaged', () => {
    const cache = join(dir, 'cache');
    const { files, nodes } = corpus(20);
    open(cache).sync(REV_A, files, nodes);
    for (const s of stores.splice(0)) s.close();
    // Damage the index blobs only: the schema and meta rows (rev) stay intact.
    const raw = new DatabaseSync(join(cache, FTS_FILE), { defensive: false });
    raw.exec('DELETE FROM sections_data WHERE id > 10');
    expect(raw.prepare('SELECT count(*) AS n FROM sections').get()).toMatchObject({ n: 60 });
    raw.close();

    const store = open(cache);
    expect(logs.some((l) => l.includes('recreating'))).toBe(true);
    expect(store.path).toBe(join(cache, FTS_FILE));
    expect(store.rev).toBeNull();
    expect(store.sync(REV_A, files, nodes)).toBe('rebuilt');
    expect(total(store, 'orchards')).toBe(20);
  });

  it('pages notes with their own top hits and keeps the total past the end', () => {
    const { files, nodes } = corpus(5);
    const store = open(null);
    store.sync(REV_A, files, nodes);
    const match = sanitizeQuery('mentions').match as string;
    const all = store.search(match, 0, 50);
    expect(all.total).toBe(5);
    expect(all.groups).toHaveLength(5);
    for (const g of all.groups) {
      // Both heading sections of this note, each once, and no section of another note.
      expect(g.hits.map((h) => h.headingIx).sort()).toEqual([0, 1]);
      for (const h of g.hits) {
        expect(nodes.find((n) => n.id === h.nodeId)?.file).toBe(
          nodes.find((n) => n.id === g.fileId)?.file,
        );
        expect(h.snippet.some((s) => s.mark)).toBe(true);
      }
    }
    const page = store.search(match, 2, 2);
    expect(page.total).toBe(5);
    expect(page.groups.map((g) => g.fileId)).toEqual(all.groups.slice(2, 4).map((g) => g.fileId));
    expect(page.groups.map((g) => g.hits)).toEqual(all.groups.slice(2, 4).map((g) => g.hits));
    expect(store.search(match, 10, 2)).toEqual({ total: 5, groups: [] });
    expect(store.search(sanitizeQuery('zucchini').match as string, 0, 50)).toEqual({
      total: 0,
      groups: [],
    });
  });

  it('maps each snippet of a broad prefix page back to its own hit', () => {
    const { files, nodes } = corpus(120);
    const store = open(null);
    store.sync(REV_A, files, nodes);
    const match = sanitizeQuery('me').match as string;
    const all = store.search(match, 0, 200);
    expect(all.total).toBe(120);
    const paged = [0, 50, 100].flatMap((o) => store.search(match, o, 50).groups);
    expect(paged).toEqual(all.groups);
    for (const g of all.groups) {
      const file = nodes.find((x) => x.id === g.fileId)?.file;
      expect(g.hits.length).toBeGreaterThan(0);
      for (const h of g.hits) {
        expect(nodes.find((x) => x.id === h.nodeId)?.file).toBe(file);
        expect(h.snippet.some((s) => s.mark && s.text.toLowerCase().startsWith('me'))).toBe(true);
      }
    }
  });

  it('falls back to memory', () => {
    // The "cache directory" is a regular file, so nothing can be created under it.
    const blocked = join(dir, 'blocked');
    writeFileSync(blocked, 'a file, not a directory');
    const store = open(join(blocked, 'cache'));
    expect(store.available).toBe(true);
    expect(store.path).toBeNull();
    expect(logs.filter((l) => l.includes('in memory'))).toHaveLength(1);
    const { files, nodes } = corpus(2);
    expect(store.sync(REV_A, files, nodes)).toBe('rebuilt');
    expect(total(store, 'meadows')).toBe(2);
    expect(existsSync(join(blocked, 'cache'))).toBe(false);
  });

  it('rebuilds 1,000 notes quickly', () => {
    const { files, nodes } = corpus(1000);
    const store = open(join(dir, 'cache'));
    store.sync(REV_A, files, nodes);
    console.log(`fts rebuild: 1,000 notes (3,000 sections) in ${store.buildMs.toFixed(1)} ms`);
    expect(total(store, 'lanterns')).toBe(1000);
    // Generous budget against CI flake; the decision record expects tens of ms.
    expect(store.buildMs).toBeLessThan(5000);
  });
});

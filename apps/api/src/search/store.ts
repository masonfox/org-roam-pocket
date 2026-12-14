/**
 * The full-text index (task 5.2; design D3 "derived, deletable"): SQLite FTS5
 * through Node's built-in `node:sqlite`, stored at `$DATA_DIR/cache/fts.sqlite`
 * and never inside the notes clone.
 *
 * Lifecycle: {@link FtsStore.open} reuses the file when its schema matches,
 * deletes and recreates a corrupt or unopenable file, and falls back to an
 * in-memory database when the cache directory cannot be written (logged once).
 * {@link FtsStore.sync} is called from `ServedIndex.rebuild` with the same file
 * texts the title index was built from: it keeps the table when its `rev`
 * equals the commit, else rebuilds it in one transaction. `DatabaseSync` is
 * synchronous on the single event loop, so a search never sees a half-built
 * table. When FTS5 is missing from the Node build the store is unavailable
 * (`search: FTS5 unavailable`) and `/api/search` answers 503.
 */
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { RoamNode, SourceFile } from '@org-roam-pocket/org';
import { MARK_END, MARK_START, sectionsOf } from './extract';

/** Bump when the table layout or the extraction changes: a stored index is then rebuilt. */
export const FTS_SCHEMA = '1';
export const FTS_FILE = 'fts.sqlite';
/** Up to this many hits (sections) are returned per note. */
export const HITS_PER_GROUP = 3;
/** bm25 column weights: the heading or title column counts above the body. */
const BM25 = 'bm25(sections, 10.0, 1.0)';
const SNIPPET_TOKENS = 16;

export interface SnippetSegment {
  text: string;
  mark: boolean;
}

export interface RawHit {
  nodeId: string;
  /** Heading text, null for the preamble. */
  heading: string | null;
  headingIx: number;
  snippet: SnippetSegment[];
}

export interface RawGroup {
  fileId: string;
  hits: RawHit[];
}

export interface SearchPage {
  total: number;
  groups: RawGroup[];
}

export type SyncResult = 'reused' | 'rebuilt' | 'unavailable';

type Log = (msg: string) => void;

/** True when this Node build's SQLite has FTS5. */
export function fts5Available(): boolean {
  try {
    const db = new DatabaseSync(':memory:');
    try {
      db.exec('CREATE VIRTUAL TABLE probe USING fts5(a)');
      return true;
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}

/** Splits an FTS5 snippet with sentinel markers into plain segments. */
export function splitSnippet(s: string): SnippetSegment[] {
  const out: SnippetSegment[] = [];
  let mark = false;
  let text = '';
  const push = () => {
    if (text === '') return;
    const last = out[out.length - 1];
    if (last && last.mark === mark) last.text += text;
    else out.push({ text, mark });
    text = '';
  };
  for (const ch of s) {
    if (ch === MARK_START || ch === MARK_END) {
      push();
      mark = ch === MARK_START;
    } else {
      text += ch;
    }
  }
  push();
  return out;
}

function createSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA synchronous = OFF;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  const schema = db.prepare('SELECT value FROM meta WHERE key = ?').get('schema') as
    { value: string } | undefined;
  if (schema?.value !== FTS_SCHEMA) {
    db.exec(`
      DROP TABLE IF EXISTS sections;
      DELETE FROM meta;
    `);
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('schema', FTS_SCHEMA);
  }
  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS sections USING fts5(
      title, body, file_id UNINDEXED, node_id UNINDEXED, heading_ix UNINDEXED,
      tokenize = 'unicode61 remove_diacritics 2'
    );
  `);
  // A row count can succeed over damaged index data that MATCH then fails on:
  // the FTS5 integrity check reads the index itself, so a damaged cache is recreated.
  db.exec("INSERT INTO sections(sections) VALUES('integrity-check')");
}

export class FtsStore {
  /** Absolute path of the database file, or null when it lives in memory. */
  path: string | null = null;
  /** Duration of the last rebuild (ms). */
  buildMs = 0;
  private db: DatabaseSync | null = null;

  private constructor(private readonly log: Log) {}

  /**
   * Opens the index in `cacheDir` (or in memory when `cacheDir` is null).
   * Never throws: a corrupt file is recreated, an unwritable directory falls
   * back to memory, and a build without FTS5 gives an unavailable store.
   */
  static open(cacheDir: string | null, log: Log = (m) => console.log(m)): FtsStore {
    const store = new FtsStore(log);
    if (!fts5Available()) {
      log('search: FTS5 unavailable in this Node build; full-text search is off');
      return store;
    }
    if (cacheDir !== null) {
      const file = join(cacheDir, FTS_FILE);
      try {
        mkdirSync(cacheDir, { recursive: true });
        store.db = FtsStore.openFile(file);
        store.path = file;
      } catch {
        try {
          log('search: the full-text cache was unreadable; recreating it');
          for (const f of [file, `${file}-journal`, `${file}-wal`, `${file}-shm`]) {
            rmSync(f, { force: true });
          }
          store.db = FtsStore.openFile(file);
          store.path = file;
        } catch {
          store.db = null;
        }
      }
    }
    if (store.db === null) {
      if (cacheDir !== null) {
        log('search: the cache directory is not writable; keeping the full-text index in memory');
      }
      store.db = new DatabaseSync(':memory:');
      createSchema(store.db);
    }
    return store;
  }

  private static openFile(file: string): DatabaseSync {
    const db = new DatabaseSync(file);
    try {
      createSchema(db);
      return db;
    } catch (err) {
      db.close();
      throw err;
    }
  }

  get available(): boolean {
    return this.db !== null;
  }

  /** The commit the stored index describes, or null. */
  get rev(): string | null {
    if (!this.db) return null;
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get('rev') as
      { value: string } | undefined;
    return row?.value ?? null;
  }

  /**
   * Brings the index to commit `rev` from `files` (the texts the title index
   * was built from) and `nodes` (that index's nodes). Kept as is when it
   * already describes `rev`.
   */
  sync(rev: string | null, files: readonly SourceFile[], nodes: readonly RoamNode[]): SyncResult {
    if (!this.db) return 'unavailable';
    if (rev !== null && this.rev === rev) return 'reused';
    try {
      this.rebuild(this.db, rev, files, nodes);
    } catch {
      // The file went bad under us (deleted, disk full): continue in memory.
      this.log('search: writing the full-text cache failed; keeping the index in memory');
      try {
        this.db.close();
      } catch {
        // already unusable
      }
      this.db = new DatabaseSync(':memory:');
      this.path = null;
      createSchema(this.db);
      this.rebuild(this.db, rev, files, nodes);
    }
    return 'rebuilt';
  }

  private rebuild(
    db: DatabaseSync,
    rev: string | null,
    files: readonly SourceFile[],
    nodes: readonly RoamNode[],
  ): void {
    const t0 = performance.now();
    const byFile = new Map<string, RoamNode[]>();
    for (const n of nodes) {
      const list = byFile.get(n.file);
      if (list) list.push(n);
      else byFile.set(n.file, [n]);
    }
    const insert = db.prepare(
      'INSERT INTO sections (title, body, file_id, node_id, heading_ix) VALUES (?, ?, ?, ?, ?)',
    );
    db.exec('BEGIN');
    try {
      db.exec('DELETE FROM sections');
      for (const f of files) {
        const fileNodes = byFile.get(f.path);
        if (!fileNodes) continue;
        for (const s of sectionsOf(f.text, fileNodes)) {
          insert.run(s.title, s.body, s.fileId, s.nodeId, s.headingIx);
        }
      }
      db.prepare('DELETE FROM meta WHERE key = ?').run('rev');
      if (rev !== null) db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('rev', rev);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    this.buildMs = performance.now() - t0;
  }

  /**
   * One page of results for an FTS5 MATCH expression (built by
   * `sanitizeQuery`, never raw user text): notes ordered by their best
   * section, `limit` notes from `offset`, up to {@link HITS_PER_GROUP} hits each.
   */
  search(match: string, offset: number, limit: number): SearchPage {
    if (!this.db) throw new Error('search: FTS5 unavailable');
    const db = this.db;
    const total = (
      db
        .prepare('SELECT count(DISTINCT file_id) AS n FROM sections WHERE sections MATCH ?')
        .get(match) as { n: number }
    ).n;
    const files = db
      .prepare(
        // bm25() cannot sit inside an aggregate: rank the sections first (materialised).
        `WITH hits AS MATERIALIZED (
           SELECT file_id, ${BM25} AS r FROM sections WHERE sections MATCH ?
         )
         SELECT file_id, min(r) AS best FROM hits
         GROUP BY file_id ORDER BY best, file_id LIMIT ? OFFSET ?`,
      )
      .all(match, limit, offset) as { file_id: string }[];
    const hitsOf = db.prepare(
      `SELECT node_id, heading_ix, title,
              snippet(sections, -1, '${MARK_START}', '${MARK_END}', '…', ${SNIPPET_TOKENS}) AS snip
       FROM sections WHERE sections MATCH ? AND file_id = ?
       ORDER BY ${BM25}, heading_ix LIMIT ${HITS_PER_GROUP}`,
    );
    const groups = files.map(({ file_id }) => ({
      fileId: file_id,
      hits: (
        hitsOf.all(match, file_id) as {
          node_id: string;
          heading_ix: number;
          title: string;
          snip: string;
        }[]
      ).map((h) => ({
        nodeId: h.node_id,
        heading: h.heading_ix < 0 ? null : h.title,
        headingIx: h.heading_ix,
        snippet: splitSnippet(h.snip),
      })),
    }));
    return { total, groups };
  }

  close(): void {
    try {
      this.db?.close();
    } catch {
      // already closed
    }
    this.db = null;
  }
}

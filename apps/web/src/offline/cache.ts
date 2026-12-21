/**
 * Batch 11, task 11.1: the offline read cache (offline-queue "Offline read
 * cache"; design D7). Three IndexedDB caches sit behind the API's reads, so
 * Read, Find and Today work with no connection:
 *
 * - the index snapshot (`kv/index`), written on every index load, and the task
 *   list (`kv/tasks`, add-tasks-tab) the same way;
 * - the rendered-note cache (`notes`), every note response loaded online
 *   (the read view renders it as it would the server's answer);
 * - the full-text cache (`texts`), the text of every note file and each
 *   node's backlinks (`GET /api/offline`), fetched in the background when
 *   the index moves to a new commit (at most every COPY_MIN_AGE_MS): notes
 *   never opened can be read offline, and Find searches it.
 *
 * Reads go to the network first (D14: `networkMode: 'always'`); only a
 * request that gets no answer at all (fetch's TypeError, never an HTTP
 * error or an abort) is answered from the device, marked `fromCache` (the
 * time it was cached). Nothing here is persisted in the Query cache: the
 * Query cache stays in memory (D14 rule 5, decided here).
 *
 * Size (OPEN ITEM, conservative for a phone): the note cache keeps the
 * NOTE_CACHE_MAX most recently loaded notes; the full-text copy holds at
 * most COPY_MAX_CHARS characters of note text (files past it, in path
 * order, are left out and read as "Not available offline").
 */
import {
  ApiError,
  type IndexNode,
  type IndexSnapshot,
  type NoteResponse,
  type NotesApi,
  type OfflineCopy,
  type SearchResponse,
  type TasksSnapshot,
} from '../api/client';
import { idbDelete, idbGet, idbPut, idbReplace, idbSnapshot, openDb, request } from './idb';
import { searchCopy, type CopiedNote } from './local-search';

export const NOTE_CACHE_MAX = 300;
export const COPY_MAX_CHARS = 20_000_000;
/** The full-text copy is fetched again only when the index moved and it is this old. */
export const COPY_MIN_AGE_MS = 15 * 60_000;
/** Files read per step of an offline search (one transaction for all of them). */
export const SEARCH_BATCH = 200;

/** No answer from the network and nothing on the device for this read. */
export class NotCachedError extends Error {
  constructor() {
    super('Not available offline');
    this.name = 'NotCachedError';
  }
}

/** True for a request that got no answer at all (offline, DNS, a dropped connection). */
export function isNetworkError(err: unknown): boolean {
  if (err instanceof ApiError) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return false;
  return err instanceof TypeError;
}

interface IndexEntry {
  snapshot: IndexSnapshot;
  at: string;
}
interface TasksEntry {
  snapshot: TasksSnapshot;
  at: string;
}
interface NoteEntry {
  note: NoteResponse;
  at: string;
}
export interface CopyMeta {
  rev: string | null;
  at: string;
  /** Files left out by COPY_MAX_CHARS. */
  skipped: number;
  files: number;
  backlinks: OfflineCopy['backlinks'];
  /**
   * The nodes at `rev` (review round 1, PD): a copied text is a note's only
   * under an ID it had in this copy. Missing in a copy stored before: none.
   */
  nodes?: IndexNode[];
}

/** The device's read caches. One per app; `now` is injectable for tests. */
export class OfflineCache {
  private copying: Promise<void> | null = null;

  constructor(
    private readonly now: () => Date = () => new Date(),
    /** The size limits (tests use small ones). */
    private readonly limits: { notes: number; chars: number } = {
      notes: NOTE_CACHE_MAX,
      chars: COPY_MAX_CHARS,
    },
  ) {}

  async putIndex(snapshot: IndexSnapshot): Promise<void> {
    const plain: IndexSnapshot = { ...snapshot };
    delete plain.fromCache;
    await idbPut('kv', { snapshot: plain, at: this.now().toISOString() }, 'index').catch(
      () => undefined,
    );
  }

  async index(): Promise<IndexSnapshot | null> {
    const e = await idbGet<IndexEntry>('kv', 'index');
    return e ? { ...e.snapshot, fromCache: e.at } : null;
  }

  /** The task list (`kv/tasks`, beside the index), written on every load that reached the server. */
  async putTasks(snapshot: TasksSnapshot): Promise<void> {
    const plain: TasksSnapshot = { ...snapshot };
    delete plain.fromCache;
    await idbPut('kv', { snapshot: plain, at: this.now().toISOString() }, 'tasks').catch(
      () => undefined,
    );
  }

  /** The device's last task list, marked `fromCache` with the time it was cached; null when none. */
  async tasks(): Promise<TasksSnapshot | null> {
    const e = await idbGet<TasksEntry>('kv', 'tasks');
    return e ? { ...e.snapshot, fromCache: e.at } : null;
  }

  /**
   * Keeps `note`, then drops the least recently loaded past NOTE_CACHE_MAX:
   * one transaction, a count and a key cursor on the `at` index, never
   * reading the notes' bodies (review round 1, PM).
   */
  async putNote(note: NoteResponse): Promise<void> {
    const plain: NoteResponse = { ...note };
    delete plain.fromCache;
    try {
      const db = await openDb();
      const tx = db.transaction('notes', 'readwrite');
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error('The device storage refused the write.'));
      });
      const os = tx.objectStore('notes');
      os.put({ note: plain, at: this.now().toISOString() }, note.id);
      const counted = os.count();
      counted.onsuccess = () => {
        let extra = counted.result - this.limits.notes;
        if (extra <= 0) return;
        const cursor = os.index('at').openKeyCursor();
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (!c || extra <= 0) return;
          os.delete(c.primaryKey);
          extra -= 1;
          c.continue();
        };
      };
      await done;
    } catch {
      // A device that cannot keep it reads it from the network only.
    }
  }

  /**
   * Drops the device's copies of a deleted note (delete-note): its cached
   * response and its text in the full-text copy, so neither offline reading
   * nor offline search shows it. Quiet, as every cache write.
   */
  async forgetNote(id: string, file: string): Promise<void> {
    await idbDelete('notes', id).catch(() => undefined);
    await idbDelete('texts', file).catch(() => undefined);
  }

  async copyMeta(): Promise<CopyMeta | null> {
    return (await idbGet<CopyMeta>('kv', 'copy')) ?? null;
  }

  /**
   * One note from the device: the newer of its cached response and the
   * full-text copy (the copy's own node for the ID, its text and backlinks:
   * an ID the copy did not have is not in it, PD), or null. One read-only
   * transaction, so a copy replaced meanwhile is never mixed with this one.
   */
  async note(id: string): Promise<NoteResponse | null> {
    const tx = await idbSnapshot(['notes', 'kv', 'texts']);
    if (!tx) return null;
    let entry: NoteEntry | undefined;
    let copy: CopyMeta | undefined;
    let text: string | undefined;
    let node: IndexNode | undefined;
    try {
      [entry, copy] = await Promise.all([
        request(tx.objectStore('notes').get(id)) as Promise<NoteEntry | undefined>,
        request(tx.objectStore('kv').get('copy')) as Promise<CopyMeta | undefined>,
      ]);
      node = copy?.nodes?.find((n) => n.id === id);
      text = node
        ? ((await request(tx.objectStore('texts').get(node.file))) as string | undefined)
        : undefined;
    } catch {
      return null;
    }
    const fromCopy =
      node && copy && text !== undefined
        ? {
            ...node,
            rev: copy.rev ?? '',
            text,
            backlinks: copy.backlinks[id] ?? [],
            fromCache: copy.at,
          }
        : null;
    if (entry && (!fromCopy || entry.at >= (copy?.at ?? ''))) {
      return { ...entry.note, fromCache: entry.at };
    }
    return fromCopy;
  }

  /**
   * Fetches the full-text copy when the index is at `rev` and the copy is
   * older (and at least COPY_MIN_AGE_MS old). One at a time; failures are
   * quiet (the copy stays as it was).
   */
  refreshCopy(api: NotesApi, rev: string | null): Promise<void> {
    if (this.copying || !api.offlineCopy) return this.copying ?? Promise.resolve();
    const fetchCopy = api.offlineCopy.bind(api);
    const run = (async () => {
      // A device with no IndexedDB keeps no copy: nothing is fetched for it.
      if (
        !(await openDb().then(
          () => true,
          () => false,
        ))
      )
        return;
      const meta = await this.copyMeta();
      // A copy without its nodes (stored before PD) is fetched again at once.
      if (meta?.nodes && meta.rev === rev) return;
      if (meta?.nodes && this.now().getTime() - Date.parse(meta.at) < COPY_MIN_AGE_MS) return;
      let copy: OfflineCopy;
      try {
        copy = await fetchCopy();
      } catch {
        return;
      }
      await this.storeCopy(copy).catch(() => undefined);
    })();
    this.copying = run.finally(() => {
      this.copying = null;
    });
    return this.copying;
  }

  /** Stores a fetched copy (replacing the last one) within COPY_MAX_CHARS. */
  async storeCopy(copy: OfflineCopy): Promise<void> {
    const kept: [string, string][] = [];
    let chars = 0;
    let skipped = 0;
    for (const path of Object.keys(copy.files).sort()) {
      const text = copy.files[path] as string;
      if (chars + text.length > this.limits.chars) {
        skipped += 1;
        continue;
      }
      chars += text.length;
      kept.push([path, text]);
    }
    const meta: CopyMeta = {
      rev: copy.rev,
      at: this.now().toISOString(),
      skipped,
      files: kept.length,
      backlinks: copy.backlinks,
      nodes: copy.nodes,
    };
    await idbReplace('texts', kept, { key: 'copy', value: meta });
  }

  /** Full-text search over the copy (null: no copy on this device). */
  /**
   * Full-text search over the copy (null: no copy on this device). One
   * read-only transaction, the files read SEARCH_BATCH at a time; an abort
   * (a newer query) stops it between batches (review round 1, PM).
   */
  async search(
    query: string,
    offset: number,
    signal?: AbortSignal,
  ): Promise<SearchResponse | null> {
    const tx = await idbSnapshot(['kv', 'texts']);
    if (!tx) return null;
    const stopped = () => {
      if (signal?.aborted) throw new DOMException('The search was superseded.', 'AbortError');
    };
    const copy = (await request(tx.objectStore('kv').get('copy'))) as CopyMeta | undefined;
    if (!copy?.nodes) return null;
    // The copy's own file nodes (PD): a hit is under the ID its text had.
    const files = copy.nodes.filter((n) => n.level === 0);
    const texts = tx.objectStore('texts');
    const notes: CopiedNote[] = [];
    for (let i = 0; i < files.length; i += SEARCH_BATCH) {
      stopped();
      const batch = files.slice(i, i + SEARCH_BATCH);
      const read = (await Promise.all(batch.map((n) => request(texts.get(n.file))))) as (
        string | undefined
      )[];
      batch.forEach((n, k) => {
        const text = read[k];
        if (text !== undefined) notes.push({ ...n, text });
      });
    }
    stopped();
    return { ...searchCopy(notes, query, offset, copy.rev), fromCache: copy.at };
  }
}

/**
 * `api` with its reads kept on the device and answered from it when the
 * network gives no answer. Writes are untouched (the queue handles journal
 * text; every other write needs a connection).
 *
 * The device's copy is for display only (review round 1, PC): `getNote`
 * stays network-only (a save's check, a reconciliation, a conflict's other
 * side never see a cached note); `readNote`, the read screens' query, falls
 * back to the device.
 */
export function withOfflineCache(api: NotesApi, cache: OfflineCache): NotesApi {
  return {
    ...api,
    async getIndex(signal) {
      try {
        const snapshot = await api.getIndex(signal);
        void cache.putIndex(snapshot).then(() => cache.refreshCopy(api, snapshot.rev));
        return snapshot;
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        const cached = await cache.index();
        if (cached) return cached;
        throw err;
      }
    },
    ...(api.getTasks
      ? {
          async getTasks(signal?: AbortSignal) {
            try {
              const snapshot = await (api.getTasks as NonNullable<NotesApi['getTasks']>)(signal);
              void cache.putTasks(snapshot);
              return snapshot;
            } catch (err) {
              if (!isNetworkError(err)) throw err;
              const cached = await cache.tasks();
              if (cached) return cached;
              throw err;
            }
          },
        }
      : {}),
    async getNote(id, signal) {
      const note = await api.getNote(id, signal);
      void cache.putNote(note);
      return note;
    },
    async readNote(id, signal) {
      try {
        const note = await api.getNote(id, signal);
        void cache.putNote(note);
        return note;
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        const cached = await cache.note(id);
        if (cached) return cached;
        throw new NotCachedError();
      }
    },
    async search(q, offset, signal) {
      try {
        return await api.search(q, offset, signal);
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        const found = await cache.search(q, offset, signal);
        if (found) return found;
        throw new NotCachedError();
      }
    },
  };
}

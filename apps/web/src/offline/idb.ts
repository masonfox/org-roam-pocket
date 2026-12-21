/**
 * Batch 11: the device's IndexedDB database (design D7). One database,
 * `orp-offline`, with four stores:
 *
 *   kv     the index snapshot (`index`), the task list (`tasks`), the full-text copy's meta (`copy`),
 *          the persistent-storage answer (`persist`); out-of-line keys
 *   notes  the rendered-note cache: one note response per node ID
 *   texts  the full-text cache: one note file's text per path
 *   queue  the offline queue: one entry per entry ID
 *
 * A tiny promise wrapper, no dependency. Reads and cache writes never throw
 * (a missing or broken IndexedDB is a device without an offline copy); the
 * queue's writes do (`strict`), so queued text is never lost silently.
 */

export const DB_NAME = 'orp-offline';
/** 2: the notes store's `at` index (review round 1, PM: eviction without reading bodies). */
export const DB_VERSION = 2;
export type StoreName = 'kv' | 'notes' | 'texts' | 'queue';

let opening: Promise<IDBDatabase> | null = null;

/** The database, opened once per page (rejects when IndexedDB is missing or refuses). */
export function openDb(): Promise<IDBDatabase> {
  if (opening) return opening;
  const p = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser keeps no offline storage (IndexedDB is missing).'));
      return;
    }
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of ['kv', 'notes', 'texts'] as const) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
      const notes = req.transaction?.objectStore('notes');
      if (notes && !notes.indexNames.contains('at')) notes.createIndex('at', 'at');
      if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab upgrading later: close, so it is not blocked.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB could not be opened.'));
    req.onblocked = () => reject(new Error('IndexedDB is blocked by another tab.'));
  });
  opening = p;
  // A failed open is tried again next time (private mode may change, a tab may close).
  p.catch(() => {
    if (opening === p) opening = null;
  });
  return p;
}

/** Forgets the open database (tests delete it between cases). */
export async function closeDbForTests(): Promise<void> {
  const p = opening;
  opening = null;
  if (p) (await p.catch(() => null))?.close();
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('The device storage refused the write.'));
    tx.onerror = () => reject(tx.error ?? new Error('The device storage refused the write.'));
  });
}

export function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('The device storage failed.'));
  });
}

/** One value, or undefined (also when the database cannot be read). */
export async function idbGet<T>(store: StoreName, key: string): Promise<T | undefined> {
  try {
    const db = await openDb();
    return (await request(db.transaction(store).objectStore(store).get(key))) as T | undefined;
  } catch {
    return undefined;
  }
}

/**
 * A read-only transaction over `stores` (one snapshot: a write by another
 * tab lands wholly before or after it), or null when the database cannot be
 * read.
 */
export async function idbSnapshot(stores: StoreName[]): Promise<IDBTransaction | null> {
  try {
    return (await openDb()).transaction(stores, 'readonly');
  } catch {
    return null;
  }
}

/** Every value of a store (empty when it cannot be read). */
export async function idbAll<T>(store: StoreName): Promise<T[]> {
  try {
    const db = await openDb();
    return (await request(db.transaction(store).objectStore(store).getAll())) as T[];
  } catch {
    return [];
  }
}

/** Every value of a store; throws when it cannot be read (the queue: never "empty" by mistake). */
export async function idbAllStrict<T>(store: StoreName): Promise<T[]> {
  const db = await openDb();
  return (await request(db.transaction(store).objectStore(store).getAll())) as T[];
}

/**
 * Writes `value` (under `key`, or its key path) and resolves once the
 * transaction is durable; throws when the device refuses (quota, private
 * mode, no IndexedDB).
 */
export async function idbPut(store: StoreName, value: unknown, key?: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite', { durability: 'strict' });
  const os = tx.objectStore(store);
  if (key === undefined) os.put(value);
  else os.put(value, key);
  await done(tx);
}

/**
 * Replaces the value under `key` only while one is there (a store with a key
 * path): a deleted record is never written back. True when it was replaced.
 */
export async function idbReplaceIfPresent(
  store: StoreName,
  key: string,
  value: unknown,
): Promise<boolean> {
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite', { durability: 'strict' });
  const os = tx.objectStore(store);
  let replaced = false;
  const get = os.get(key);
  get.onsuccess = () => {
    if (get.result === undefined) return;
    replaced = true;
    os.put(value);
  };
  await done(tx);
  return replaced;
}

/** Deletes `key`; throws when the device refuses. */
export async function idbDelete(store: StoreName, key: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite', { durability: 'strict' });
  tx.objectStore(store).delete(key);
  await done(tx);
}

/** Replaces a whole store with `entries` in one transaction (all or nothing). */
export async function idbReplace(
  store: StoreName,
  entries: Iterable<readonly [string, unknown]>,
  meta?: { key: string; value: unknown },
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(meta ? [store, 'kv'] : [store], 'readwrite');
  const os = tx.objectStore(store);
  os.clear();
  for (const [k, v] of entries) os.put(v, k);
  if (meta) tx.objectStore('kv').put(meta.value, meta.key);
  await done(tx);
}

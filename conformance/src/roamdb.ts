import { posix } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { elispRead, elispString } from './elisp';
import type { IndexData } from './compare';

/** Open an org-roam.db strictly read-only (never writes, never creates a journal). */
function openReadOnly(path: string): DatabaseSync {
  const url = pathToFileURL(path);
  url.searchParams.set('mode', 'ro');
  url.searchParams.set('immutable', '1');
  return new DatabaseSync(url, { readOnly: true });
}

function commonDir(files: string[]): string {
  const dirs = files.map((f) => posix.dirname(f));
  if (dirs.length === 0) return '/';
  const split = dirs.map((d) => d.split('/'));
  const first = split[0] as string[];
  let n = first.length;
  for (const parts of split) {
    let i = 0;
    while (i < n && i < parts.length && parts[i] === first[i]) i++;
    n = i;
  }
  return first.slice(0, n).join('/') || '/';
}

/**
 * Load an org-roam.db as comparable index data. File paths are made relative to
 * `root` (default: the common directory of the files table).
 */
export function loadRoamDb(path: string, root?: string): IndexData & { root: string } {
  const db = openReadOnly(path);
  try {
    const files = db
      .prepare('select file from files')
      .all()
      .map((r) => elispString(r.file));
    const base = (root ?? commonDir(files)).replace(/\/+$/, '') + '/';
    const rel = (f: string) => (f.startsWith(base) ? f.slice(base.length) : f);

    const nodes = new Map<string, IndexData['nodes'][number]>();
    for (const r of db.prepare('select id, file, level, title, olp from nodes').all()) {
      const id = elispString(r.id);
      const olp = elispRead(r.olp);
      nodes.set(id, {
        id,
        file: rel(elispString(r.file)),
        level: Number(r.level),
        title: elispString(r.title),
        olp: Array.isArray(olp) && olp.length ? (olp as string[]) : null,
        aliases: [],
        tags: [],
      });
    }
    for (const r of db.prepare('select node_id, alias from aliases').all()) {
      nodes.get(elispString(r.node_id))?.aliases.push(elispString(r.alias));
    }
    for (const r of db.prepare('select node_id, tag from tags').all()) {
      nodes.get(elispString(r.node_id))?.tags.push(elispString(r.tag));
    }
    const links = db
      .prepare('select source, dest, type from links')
      .all()
      .map((r) => ({
        source: elispString(r.source),
        dest: elispString(r.dest),
        type: elispString(r.type),
      }));
    return { root: base, files: files.map(rel), nodes: [...nodes.values()], links };
  } finally {
    db.close();
  }
}

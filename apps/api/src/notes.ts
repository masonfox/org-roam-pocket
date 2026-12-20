/**
 * The served index (task 2.5; `note-index` "Index freshness"): built in memory
 * from the files committed in the clone's HEAD (never the work tree: review
 * round 8) with the pure indexer in packages/org, and rebuilt after every pull
 * and every write. When it holds a full-text store (task 5.2) that store is
 * brought to the same commit from the same file texts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  compareCodePoints,
  computeBacklinks,
  extractTasks,
  indexCorpus,
  isIndexableDirName,
  isIndexableFileName,
  nodeTypes,
  type Backlink,
  type NoteIndex,
  type NoteType,
  type RoamNode,
  type SourceFile,
  type Task,
} from '@org-roam-pocket/org';
import type { NotesRepo } from './git/repo';
import type { FtsStore, SyncResult } from './search/store';

const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/**
 * The indexable paths among `paths` (relative, `/`-separated), in the
 * indexer's walk order: in each directory its files by code point, then its
 * subdirectories the same way; hidden directories, `.git` and non-note
 * files skipped (the rules of {@link readNotes}).
 */
export function walkOrder(paths: readonly string[]): string[] {
  interface Dir {
    files: string[];
    dirs: Map<string, Dir>;
  }
  const root: Dir = { files: [], dirs: new Map() };
  for (const path of paths) {
    const parts = path.split('/');
    const name = parts.pop() ?? '';
    if (!isIndexableFileName(name) || !parts.every(isIndexableDirName)) continue;
    let dir = root;
    for (const part of parts) {
      let next = dir.dirs.get(part);
      if (!next) dir.dirs.set(part, (next = { files: [], dirs: new Map() }));
      dir = next;
    }
    dir.files.push(name);
  }
  const out: string[] = [];
  const walk = (dir: Dir, rel: string) => {
    for (const f of [...dir.files].sort(compareCodePoints)) out.push(rel + f);
    for (const d of [...dir.dirs.keys()].sort(compareCodePoints)) {
      walk(dir.dirs.get(d) as Dir, `${rel}${d}/`);
    }
  };
  walk(root, '');
  return out;
}

/** The notes committed in `rev`, in the indexer's walk order: what the server indexes. */
export async function readNotesAt(repo: NotesRepo, rev: string): Promise<SourceFile[]> {
  const files = await repo.filesAt(rev, walkOrder);
  return files.map((f) => ({ path: f.path, text: decoder.decode(f.bytes) }));
}

/**
 * Reads a directory of notes in the indexer's walk order (hidden directories
 * and `.git` skipped): fixtures and tools. The server reads HEAD instead
 * ({@link readNotesAt}).
 */
export function readNotes(root: string): SourceFile[] {
  const out: SourceFile[] = [];
  const walk = (dir: string, rel: string) => {
    const entries = readdirSync(dir, { withFileTypes: true });
    const files = entries
      .filter((e) => e.isFile() && isIndexableFileName(e.name))
      .map((e) => e.name)
      .sort(compareCodePoints);
    const dirs = entries
      .filter((e) => e.isDirectory() && isIndexableDirName(e.name))
      .map((e) => e.name)
      .sort(compareCodePoints);
    for (const f of files) {
      out.push({ path: rel + f, text: decoder.decode(readFileSync(join(dir, f))) });
    }
    for (const d of dirs) walk(join(dir, d), `${rel}${d}/`);
  };
  walk(root, '');
  return out;
}

export interface IndexNode extends RoamNode {
  type: NoteType;
}

export interface IndexSnapshot {
  /** Commit the index was built from. */
  rev: string | null;
  builtAt: string;
  nodes: IndexNode[];
  links: { source: string; dest: string; type: string }[];
}

/** `GET /api/tasks`: the tasks (open and closed) of the notes at `rev`, the index's commit. */
export interface TasksSnapshot {
  rev: string | null;
  builtAt: string;
  tasks: Task[];
}

/**
 * The tasks of every indexed note: a file is a note when it has a file-level
 * node (`note-index`), so a file with none lists no task. Built in the same
 * pass and from the same texts as the index.
 */
function extractAllTasks(
  files: readonly SourceFile[],
  nodes: readonly RoamNode[],
  types: ReadonlyMap<string, NoteType>,
): Task[] {
  const fileNodes = new Map<string, RoamNode>();
  for (const n of nodes) if (n.level === 0 && !fileNodes.has(n.file)) fileNodes.set(n.file, n);
  const out: Task[] = [];
  for (const f of files) {
    const node = fileNodes.get(f.path);
    if (!node) continue;
    out.push(
      ...extractTasks(f.text, f.path, {
        id: node.id,
        title: node.title,
        journal: types.get(node.id) === 'journal',
      }),
    );
  }
  return out;
}

export class ServedIndex {
  private index: NoteIndex = { files: [], nodes: [], links: [] };
  private types = new Map<string, NoteType>();
  /** Every task (open and closed) of the notes of the last rebuild, in file order. */
  private tasks: Task[] = [];
  private backlinks = new Map<string, Backlink[]>();
  private byId = new Map<string, RoamNode>();
  rev: string | null = null;
  builtAt: Date | null = null;
  buildMs = 0;
  /** What the last rebuild did to the full-text store (null without one). */
  ftsResult: SyncResult | null = null;

  /**
   * The last refresh failed: the clone's HEAD may be ahead of `rev`. Only a
   * successful rebuild clears it; reads check against HEAD meanwhile.
   */
  stale = false;

  /**
   * A refresh completed after the repo's first successful pull (review round
   * 9): set by refreshIndex once the index describes a pulled HEAD, never
   * when the pull alone succeeded. /healthz needs it, plus rev === HEAD.
   */
  pulledAndIndexed = false;

  /** NotesRepo.divergenceGeneration when that refresh ran; /healthz needs it current (review round 11). */
  divergenceGeneration = 0;

  /** `fts`: the full-text store kept in step with this index (`/api/search` is 503 without one). */
  constructor(readonly fts: FtsStore | null = null) {}

  /**
   * Rebuilds from `files`, the notes committed in `rev` (readNotesAt):
   * always the clone's real HEAD, never a mix of commits (review round 6).
   * `readMs`, the time spent reading them, is counted in `buildMs`.
   */
  rebuild(rev: string, files: SourceFile[], readMs = 0, now = new Date()): void {
    const t0 = performance.now() - readMs;
    this.stale = true;
    const index = indexCorpus(files);
    this.index = index;
    this.types = nodeTypes(index);
    this.tasks = extractAllTasks(files, index.nodes, this.types);
    this.backlinks = computeBacklinks(index);
    this.byId = new Map();
    for (const n of index.nodes) if (!this.byId.has(n.id)) this.byId.set(n.id, n);
    this.rev = rev;
    this.builtAt = now;
    this.buildMs = performance.now() - t0;
    // Same texts, same commit: the full-text index never describes another tree.
    this.ftsResult = this.fts ? this.fts.sync(rev, files, index.nodes) : null;
    this.stale = false;
  }

  snapshot(): IndexSnapshot {
    return {
      rev: this.rev,
      builtAt: (this.builtAt ?? new Date(0)).toISOString(),
      nodes: this.index.nodes.map((n) => ({ ...n, type: this.types.get(n.id) ?? 'note' })),
      links: this.index.links.map(({ source, dest, type }) => ({ source, dest, type })),
    };
  }

  /** The task list of the same commit as {@link snapshot} (`GET /api/tasks`). */
  tasksSnapshot(): TasksSnapshot {
    return {
      rev: this.rev,
      builtAt: (this.builtAt ?? new Date(0)).toISOString(),
      tasks: this.tasks,
    };
  }

  node(id: string): IndexNode | null {
    const n = this.byId.get(id);
    return n ? { ...n, type: this.types.get(id) ?? 'note' } : null;
  }

  backlinksOf(id: string): Backlink[] {
    return this.backlinks.get(id) ?? [];
  }
}

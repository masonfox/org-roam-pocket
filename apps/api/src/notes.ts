/**
 * The served index (task 2.5; `note-index` "Index freshness"): built in memory
 * from the clone's work tree with the pure indexer in packages/org, and rebuilt
 * after every pull and every write. When it holds a full-text store (task 5.2)
 * that store is brought to the same commit from the same file texts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  compareCodePoints,
  computeBacklinks,
  indexCorpus,
  isIndexableDirName,
  isIndexableFileName,
  nodeTypes,
  type Backlink,
  type NoteIndex,
  type NoteType,
  type RoamNode,
  type SourceFile,
} from '@org-roam-pocket/org';
import type { FtsStore, SyncResult } from './search/store';

const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/** Reads the notes checkout in the indexer's walk order (hidden directories and `.git` skipped). */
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

/** A confirmed create: its commit, that commit's parent, and its files. */
export interface PendingCreate {
  rev: string;
  parent: string;
  files: SourceFile[];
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

export class ServedIndex {
  private index: NoteIndex = { files: [], nodes: [], links: [] };
  private types = new Map<string, NoteType>();
  private backlinks = new Map<string, Backlink[]>();
  private byId = new Map<string, RoamNode>();
  rev: string | null = null;
  builtAt: Date | null = null;
  buildMs = 0;
  /** What the last rebuild did to the full-text store (null without one). */
  ftsResult: SyncResult | null = null;

  /**
   * A create the remote has confirmed but the clone may not have yet
   * (review W): served from its own files at its commit until a refresh
   * finds HEAD containing it. `overlaid`: the paths the current build
   * took from it (read at `pending.rev`, not at `rev`).
   */
  pending: PendingCreate | null = null;
  overlaid: ReadonlySet<string> = new Set();

  /** True when a confirmed create's new note is not in the current build. */
  get pendingMissing(): boolean {
    const note = this.pending?.files[0];
    return note !== undefined && !this.overlaid.has(note.path);
  }

  /** The commit a node's file text is read at: the pending create's for overlaid files. */
  revOf(file: string): string | null {
    return this.pending && this.overlaid.has(file) ? this.pending.rev : this.rev;
  }

  /** `fts`: the full-text store kept in step with this index (`/api/search` is 503 without one). */
  constructor(
    private readonly root: string,
    readonly fts: FtsStore | null = null,
  ) {}

  /**
   * Rebuilds from the work tree, labeled `rev`. `overlay` files replace or
   * add to the work tree's: a create the remote has but the clone could not
   * fast-forward to yet is served at its own commit (review Q).
   */
  rebuild(rev: string | null, now = new Date(), overlay: readonly SourceFile[] = []): void {
    const t0 = performance.now();
    this.overlaid = new Set(overlay.map((f) => f.path));
    const files = readNotes(this.root);
    for (const f of overlay) {
      const at = files.findIndex((g) => g.path === f.path);
      if (at >= 0) files[at] = f;
      else files.push(f);
    }
    const index = indexCorpus(files);
    this.index = index;
    this.types = nodeTypes(index);
    this.backlinks = computeBacklinks(index);
    this.byId = new Map();
    for (const n of index.nodes) if (!this.byId.has(n.id)) this.byId.set(n.id, n);
    this.rev = rev;
    this.builtAt = now;
    this.buildMs = performance.now() - t0;
    // Same texts, same commit: the full-text index never describes another tree.
    this.ftsResult = this.fts ? this.fts.sync(rev, files, index.nodes) : null;
  }

  snapshot(): IndexSnapshot {
    return {
      rev: this.rev,
      builtAt: (this.builtAt ?? new Date(0)).toISOString(),
      nodes: this.index.nodes.map((n) => ({ ...n, type: this.types.get(n.id) ?? 'note' })),
      links: this.index.links.map(({ source, dest, type }) => ({ source, dest, type })),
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

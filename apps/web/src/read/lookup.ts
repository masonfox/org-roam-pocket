import type { NoteType } from '@org-roam-pocket/org';
import type { IndexNode, IndexSnapshot } from '../api/client';

/** What the read view needs to know about other notes: resolve id and roam links. */
export interface NoteLookup {
  /**
   * False while the index is loading or after it failed: nothing has been
   * checked, so links must not be labelled missing (they stay followable).
   */
  available: boolean;
  byId(id: string): IndexNode | undefined;
  /** org-roam resolves `roam:` links by exact title, then alias. */
  byTitle(title: string): IndexNode | undefined;
  /** The file node of a file (level 0), if it has one. */
  fileNode(file: string): IndexNode | undefined;
}

export const EMPTY_LOOKUP: NoteLookup = {
  available: true,
  byId: () => undefined,
  byTitle: () => undefined,
  fileNode: () => undefined,
};

/** The lookup while the index is loading or unavailable: resolves nothing, labels nothing missing. */
export const UNAVAILABLE_LOOKUP: NoteLookup = { ...EMPTY_LOOKUP, available: false };

export function buildLookup(snapshot: Pick<IndexSnapshot, 'nodes'>): NoteLookup {
  const ids = new Map<string, IndexNode>();
  const titles = new Map<string, IndexNode>();
  const aliases = new Map<string, IndexNode>();
  const files = new Map<string, IndexNode>();
  for (const n of snapshot.nodes) {
    if (!ids.has(n.id)) ids.set(n.id, n);
    if (n.title && !titles.has(n.title)) titles.set(n.title, n);
    for (const a of n.aliases) if (!aliases.has(a)) aliases.set(a, n);
    if (n.level === 0 && !files.has(n.file)) files.set(n.file, n);
  }
  return {
    available: true,
    byId: (id) => ids.get(id),
    byTitle: (t) => titles.get(t) ?? aliases.get(t),
    fileNode: (f) => files.get(f),
  };
}

/** The hash route of a note. */
export function noteHref(id: string, heading?: number): string {
  const href = `#/note/${encodeURIComponent(id)}`;
  return heading !== undefined && heading >= 0 ? `${href}?h=${heading}` : href;
}

export interface NoteSummary {
  key: string;
  title: string;
  type: NoteType;
  detail?: string;
  /** Where the row opens (`#/note/<id>`); rows without one are not links. */
  href?: string;
}

import { titleSearch, type NoteType } from '@org-roam-pocket/org';
import type { IndexSnapshot } from '../api/client';
import type { NoteSummary } from '../read/lookup';

/** Title rows (and Recent rows) the quick search shows; Find has the rest. */
export const QUICK_MAX_ROWS = 8;

/** One selectable row of the quick search. */
export type QuickItem =
  | { kind: 'note'; key: string; id: string; title: string; type: NoteType; detail?: string }
  | { kind: 'text'; key: 'text' }
  | { kind: 'create'; key: 'create' };

export interface QuickResults {
  items: QuickItem[];
  /** Title matches before the cap (null for an empty query or no index). */
  total: number | null;
  /** A query that matched no title or alias (the index is loaded). */
  noMatch: boolean;
}

/**
 * The rows for a query. An empty query lists Recent; a query lists up to
 * QUICK_MAX_ROWS title or alias matches in `titleSearch` order, then the pinned
 * "Search full text" row, and "Create note" only when nothing matched.
 */
export function quickResults(
  query: string,
  index: IndexSnapshot | null,
  recent: readonly NoteSummary[],
  now: Date = new Date(),
): QuickResults {
  const q = query.trim();
  const items: QuickItem[] = [];
  if (q === '') {
    for (const n of recent.slice(0, QUICK_MAX_ROWS)) {
      items.push({
        kind: 'note',
        key: n.key,
        id: n.key,
        title: n.title,
        type: n.type,
        ...(n.detail ? { detail: n.detail } : {}),
      });
    }
    return { items, total: null, noMatch: false };
  }
  const found = index ? titleSearch(index.nodes, q, 'All', { now }).results : null;
  for (const r of found?.slice(0, QUICK_MAX_ROWS) ?? []) {
    items.push({
      kind: 'note',
      key: r.node.id,
      id: r.node.id,
      title: r.node.title || 'Untitled',
      type: r.node.type,
      ...(r.field === 'alias' && r.alias !== undefined ? { detail: `aka ${r.alias}` } : {}),
    });
  }
  items.push({ kind: 'text', key: 'text' });
  const noMatch = found !== null && found.length === 0;
  if (noMatch) items.push({ kind: 'create', key: 'create' });
  return { items, total: found?.length ?? null, noMatch };
}

/** What the screen reader hears when the list changes. */
export function quickAnnouncement(query: string, results: QuickResults): string {
  const q = query.trim();
  const notes = results.items.filter((i) => i.kind === 'note').length;
  if (q === '') return notes === 0 ? 'No recent notes' : `Recent notes, ${notes}`;
  if (results.total === null) return 'Notes are loading. Search full text is available.';
  if (results.noMatch) return `No titles or aliases match ${q}. Search full text or create a note.`;
  const shown = results.total > notes ? `, showing the top ${notes}` : '';
  return `${results.total} ${results.total === 1 ? 'result' : 'results'}${shown}`;
}

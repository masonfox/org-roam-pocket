import type { IndexNode, IndexSnapshot } from '../api/client';
import { relativeDay } from '../search/relative-time';
import { noteHref, type NoteSummary } from './lookup';

const KEY = 'orp-recent';
const MAX_VIEWED = 8;
/** Rows in the Recent lists. */
export const RECENT_ROWS = 5;

/** A note opened on this device; `at` (ms since epoch) is null for batch 4 entries. */
export interface Viewed {
  id: string;
  at: number | null;
}

/**
 * Notes opened on this device, newest first. Stored as `[{id, at}]`; the batch
 * 4 format (a plain array of IDs) is still read, without times. A storage
 * failure reads as none.
 */
export function readViewed(): Viewed[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(v)) return [];
    return v.flatMap((x: unknown): Viewed[] => {
      if (typeof x === 'string') return [{ id: x, at: null }];
      if (x !== null && typeof x === 'object') {
        const { id, at } = x as Record<string, unknown>;
        if (typeof id === 'string') {
          return [{ id, at: typeof at === 'number' && Number.isFinite(at) ? at : null }];
        }
      }
      return [];
    });
  } catch {
    return [];
  }
}

/** Puts `id` first in the viewed list, opened at `at`, and stores it; returns the new list. */
export function rememberViewed(
  id: string,
  viewed: readonly Viewed[],
  at: number = Date.now(),
): Viewed[] {
  const next = [{ id, at }, ...viewed.filter((v) => v.id !== id)].slice(0, MAX_VIEWED);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode or full storage: the list just is not kept.
  }
  return next;
}

type CountIndex = Pick<IndexSnapshot, 'nodes' | 'links'>;

/** One count lookup per snapshot object: Recent and Find share it. */
const countsBySnapshot = new WeakMap<CountIndex, (n: IndexNode) => string>();

/**
 * The count line of a note row: `<n> backlinks` (distinct notes linking to it
 * by ID), or for a MOC `<n> notes` (distinct notes its file links to).
 * Built once per snapshot object and reused (snapshots are not mutated).
 */
export function noteCounts(index: CountIndex): (n: IndexNode) => string {
  let counts = countsBySnapshot.get(index);
  if (!counts) {
    counts = buildCounts(index);
    countsBySnapshot.set(index, counts);
  }
  return counts;
}

function buildCounts(index: CountIndex): (n: IndexNode) => string {
  const byId = new Map(index.nodes.map((n) => [n.id, n]));
  const sources = new Map<string, Set<string>>();
  const fileDests = new Map<string, Set<string>>();
  for (const l of index.links) {
    if (l.type !== 'id' || l.source === l.dest) continue;
    const src = byId.get(l.source);
    const dest = byId.get(l.dest);
    if (!src || !dest) continue;
    const s = sources.get(l.dest) ?? new Set<string>();
    s.add(l.source);
    sources.set(l.dest, s);
    if (dest.file !== src.file) {
      const d = fileDests.get(src.file) ?? new Set<string>();
      d.add(l.dest);
      fileDests.set(src.file, d);
    }
  }
  return (n) => {
    if (n.type === 'moc' && n.level === 0) {
      const count = fileDests.get(n.file)?.size ?? 0;
      return `${count} ${count === 1 ? 'note' : 'notes'}`;
    }
    const count = sources.get(n.id)?.size ?? 0;
    return `${count} ${count === 1 ? 'backlink' : 'backlinks'}`;
  };
}

/**
 * Recent rows (search spec, "Recent notes by default"): notes opened on this
 * device first, newest first, then file nodes in index order (journal days
 * left out) until there are RECENT_ROWS. Each row's detail is
 * `<relative date> · <n> backlinks` (a MOC: `<n> notes`); index-order rows and
 * batch 4 entries have no date, so they show only the count. Every row opens
 * its note. Recency by last edit in git is an open item (decision record).
 */
export function recentNotes(
  index: IndexSnapshot | null,
  viewed: readonly Viewed[],
  now: Date = new Date(),
): NoteSummary[] {
  if (!index) return [];
  const files = index.nodes.filter((n) => n.level === 0);
  const byId = new Map(index.nodes.map((n) => [n.id, n]));
  const meta = noteCounts(index);
  const picked: { node: IndexNode; at: number | null }[] = [];
  for (const v of viewed) {
    const n = byId.get(v.id);
    if (n && !picked.some((p) => p.node === n)) picked.push({ node: n, at: v.at });
  }
  for (const n of files) {
    if (picked.length >= RECENT_ROWS) break;
    if (n.type !== 'journal' && !picked.some((p) => p.node === n))
      picked.push({ node: n, at: null });
  }
  return picked.slice(0, RECENT_ROWS).map(({ node: n, at }) => ({
    key: n.id,
    title: n.title || 'Untitled',
    type: n.type,
    detail: at === null ? meta(n) : `${relativeDay(new Date(at), now)} · ${meta(n)}`,
    href: noteHref(n.id),
  }));
}

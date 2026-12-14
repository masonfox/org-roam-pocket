import type { IndexSnapshot } from '../api/client';
import { noteHref, type NoteSummary } from './lookup';

const KEY = 'orp-recent';
const MAX_VIEWED = 8;
/** Rows in the Recent lists. */
export const RECENT_ROWS = 5;

/** IDs of notes opened on this device, newest first. A storage failure reads as none. */
export function readViewed(): string[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Puts `id` first in the viewed list and stores it; returns the new list. */
export function rememberViewed(id: string, viewed: readonly string[]): string[] {
  const next = [id, ...viewed.filter((v) => v !== id)].slice(0, MAX_VIEWED);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode or full storage: the list just is not kept.
  }
  return next;
}

/**
 * Recent rows: notes opened on this device first, then file nodes in index
 * order (journal days left out) until there are RECENT_ROWS. Every row opens
 * its note. Recency by last edit needs the search work in batch 5.
 */
export function recentNotes(index: IndexSnapshot | null, viewed: readonly string[]): NoteSummary[] {
  if (!index) return [];
  const files = index.nodes.filter((n) => n.level === 0);
  const byId = new Map(index.nodes.map((n) => [n.id, n]));
  const picked = viewed.flatMap((id) => {
    const n = byId.get(id);
    return n ? [n] : [];
  });
  for (const n of files) {
    if (picked.length >= RECENT_ROWS) break;
    if (n.type !== 'journal' && !picked.includes(n)) picked.push(n);
  }
  return picked.slice(0, RECENT_ROWS).map((n) => ({
    key: n.id,
    title: n.title || 'Untitled',
    type: n.type,
    detail: n.file,
    href: noteHref(n.id),
  }));
}

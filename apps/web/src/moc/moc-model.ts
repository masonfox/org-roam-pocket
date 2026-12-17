/**
 * Batch 12 (moc-linking): who can be a parent, and the picker's rows. Pure.
 */
import { MOC_TAG } from '@org-roam-pocket/org';
import type { IndexNode } from '../api/client';
import type { PickerRow } from '../editor/picker-model';
import type { Viewed } from '../read/recent';

/** A note that can be a parent: a file note tagged `moc`, or the root note (spec "Choose a MOC"). */
export function canParent(node: IndexNode, rootId: string | null | undefined): boolean {
  return node.level === 0 && (node.tags.includes(MOC_TAG) || node.id === rootId);
}

/** The MOC picker before a query: the root note first, then the MOCs A to Z. */
export function parentRows(
  nodes: readonly IndexNode[],
  rootId: string | null | undefined,
): PickerRow[] {
  const all = nodes.filter((n) => canParent(n, rootId));
  const root = all.filter((n) => n.id === rootId);
  const mocs = all
    .filter((n) => n.id !== rootId)
    .sort((a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }));
  return [...root, ...mocs].map((node) => ({ node }));
}

/** "Add a note to this map" before a query: notes opened on this device, newest first (file notes, at most 12). */
export function recentNoteRows(
  nodes: readonly IndexNode[],
  viewed: readonly Viewed[],
  mapId: string,
): PickerRow[] {
  const byId = new Map(nodes.filter((n) => n.level === 0).map((n) => [n.id, n]));
  const out: PickerRow[] = [];
  for (const v of viewed) {
    const node = byId.get(v.id);
    if (!node || node.id === mapId || out.some((r) => r.node.id === node.id)) continue;
    out.push({ node });
    if (out.length === 12) break;
  }
  return out;
}

/** Only file notes can be linked (the parent line is per file). */
export const isFileNote = (n: IndexNode) => n.level === 0;

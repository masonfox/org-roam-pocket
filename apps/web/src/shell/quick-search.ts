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

/** Whether keys typed at this element are text, so a bare shortcut must stay out of its way. */
export function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.isContentEditable ||
    el.closest('[contenteditable]:not([contenteditable="false"])') !== null ||
    /^(INPUT|TEXTAREA|SELECT)$/u.test(el.tagName)
  );
}

/** Where a search shortcut goes: the overlay (>= 1024px), Find (768 to 1023px) or nowhere. */
export type ShortcutTarget = 'overlay' | 'find' | null;

/** The viewport class for the shortcuts, from the app's own breakpoints (`md` 768px, `lg` 1024px). */
export function shortcutViewport(): 'wide' | 'mid' | 'narrow' {
  if (typeof window.matchMedia !== 'function') return 'narrow';
  if (window.matchMedia('(min-width: 1024px)').matches) return 'wide';
  return window.matchMedia('(min-width: 768px)').matches ? 'mid' : 'narrow';
}

/**
 * What a key press does (app-shell spec, "Search shortcut"): Cmd or Ctrl-K, or `/`,
 * opens the quick search at 1024px and wider and goes to Find at 768 to 1023px.
 * Nothing happens below 768px, in an editable field (the editor's Mod-k is
 * Insert link), under a modifier the shortcut does not use, while an input
 * method is composing, or while another dialog is open.
 */
export function shortcutTarget(
  e: Pick<
    KeyboardEvent,
    | 'key'
    | 'metaKey'
    | 'ctrlKey'
    | 'altKey'
    | 'shiftKey'
    | 'isComposing'
    | 'defaultPrevented'
    | 'target'
  >,
  viewport: 'wide' | 'mid' | 'narrow',
): ShortcutTarget {
  if (viewport === 'narrow' || e.defaultPrevented || e.isComposing) return null;
  const mod = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k';
  const slash = e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey;
  if (!mod && !slash) return null;
  if (isEditableTarget(e.target)) return null;
  if (document.querySelector('dialog[open]')) return null;
  return viewport === 'wide' ? 'overlay' : 'find';
}

/** The shortcut's name in the sidebar hint: ⌘K on Apple platforms, Ctrl K elsewhere. */
export function shortcutHint(): string {
  const p = typeof navigator === 'undefined' ? '' : navigator.platform;
  return /Mac|iPhone|iPad/u.test(p) ? '⌘K' : 'Ctrl K';
}

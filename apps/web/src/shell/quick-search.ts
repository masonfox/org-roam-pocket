/**
 * The quick search's shortcut rules (app-shell spec, "Search shortcut"): which key does
 * what at which width, and the sidebar hint. Kept apart from `quick-results.ts` (the
 * rows), which only the lazily loaded box needs.
 */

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

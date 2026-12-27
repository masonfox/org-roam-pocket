/**
 * The collapsible sidebar (app-shell spec, "Collapsible sidebar" and "Sidebar
 * shortcut"): whether it is hidden and which keys toggle it. Both belong to
 * this device (localStorage), never to the server's settings file, and are read
 * synchronously so the first paint is right.
 */
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { moveFocus } from './move-focus';
import { useWide, WIDE_QUERY } from './wide';

export const COLLAPSED_KEY = 'orp-sidebar-collapsed';
export const SHORTCUT_KEY = 'orp-sidebar-shortcut';
export const SHORTCUT_OFF_KEY = 'orp-sidebar-shortcut-off';

const listeners = new Set<() => void>();
/** What was last set here: it still applies when storage is blocked or full. */
const session = new Map<string, string | null>();

function read(key: string): string | null {
  const set = session.get(key);
  if (set !== undefined) return set;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
    session.delete(key);
  } catch {
    session.set(key, value);
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab of this device changed it.
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function isMac(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/u.test(navigator.platform ?? '');
}

/** Cmd-\ on Apple platforms, Ctrl-\ elsewhere. */
export const defaultChord = (): string => (isMac() ? 'Meta-\\' : 'Ctrl-\\');

const readCollapsed = () => read(COLLAPSED_KEY) === '1';
const readChord = () => read(SHORTCUT_KEY) ?? defaultChord();
const readOff = () => read(SHORTCUT_OFF_KEY) === '1';

export const setSidebarCollapsed = (collapsed: boolean) =>
  write(COLLAPSED_KEY, collapsed ? '1' : null);
export const setShortcutOff = (off: boolean) => write(SHORTCUT_OFF_KEY, off ? '1' : null);
/** A recorded chord; null (or the default itself) goes back to the default. */
export const setShortcutChord = (chord: string | null) =>
  write(SHORTCUT_KEY, chord === defaultChord() ? null : chord);

/** True when the sidebar is hidden: the stored choice, at 1024px and above only. */
export function useSidebarHidden(): boolean {
  const collapsed = useSyncExternalStore(subscribe, readCollapsed);
  return useWide() && collapsed;
}

export function useSidebarShortcut(): { chord: string; off: boolean } {
  const chord = useSyncExternalStore(subscribe, readChord);
  const off = useSyncExternalStore(subscribe, readOff);
  return { chord, off };
}

// ---------------------------------------------------------------------------
// Chords: `Ctrl-Alt-Shift-Meta-<key>`, the modifiers in that order.

/** The unshifted character of a physical key, where `event.key` cannot name it. */
export function physicalKey(code: string): string | null {
  const m = /^(?:Key([A-Z])|Digit(\d))$/u.exec(code);
  if (m) return (m[1] ?? m[2] ?? '').toLowerCase();
  const at = [
    'Backslash',
    'Slash',
    'Period',
    'Comma',
    'Semicolon',
    'Quote',
    'BracketLeft',
    'BracketRight',
    'Minus',
    'Equal',
    'Backquote',
  ].indexOf(code);
  return at < 0 ? null : ("\\/.,;'[]-=`"[at] ?? null);
}

const MODIFIER_KEYS = new Set([
  'Control',
  'Shift',
  'Alt',
  'Meta',
  'AltGraph',
  'CapsLock',
  'OS',
  'Fn',
]);

export type ChordEvent = Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'
>;

export function chordFor(e: ChordEvent, key: string): string {
  return `${e.ctrlKey ? 'Ctrl-' : ''}${e.altKey ? 'Alt-' : ''}${e.shiftKey ? 'Shift-' : ''}${
    e.metaKey ? 'Meta-' : ''
  }${key}`;
}

/** The chord a key press makes, or null for a modifier alone or an unnameable key. */
export function chordOf(e: ChordEvent): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  let key = e.key;
  // macOS Option and non-Latin layouts change the character: name the physical key.
  if (key === 'Dead' || (key.length === 1 && !/^[ -~]$/u.test(key))) {
    key = physicalKey(e.code) ?? key;
  }
  if (key === 'Dead' || key === 'Unidentified' || key === 'Process') return null;
  if (key === ' ') key = 'Space';
  return chordFor(e, key.length === 1 ? key.toLowerCase() : key);
}

function chordParts(chord: string) {
  const m = /^(Ctrl-)?(Alt-)?(Shift-)?(Meta-)?(.+)$/su.exec(chord);
  const key = m?.[5] ?? chord;
  return {
    ctrl: !!m?.[1],
    alt: !!m?.[2],
    shift: !!m?.[3],
    meta: !!m?.[4],
    key: key.length === 1 ? key.toUpperCase() : key.replace(/^Arrow/u, ''),
  };
}

/** For people: `⌘\` on a Mac, `Ctrl+\` elsewhere. */
export function chordText(chord: string, mac = isMac()): string {
  const p = chordParts(chord);
  const mods = [
    p.ctrl && (mac ? '⌃' : 'Ctrl'),
    p.alt && (mac ? '⌥' : 'Alt'),
    p.shift && (mac ? '⇧' : 'Shift'),
    p.meta && (mac ? '⌘' : 'Meta'),
  ].filter(Boolean);
  return [...mods, p.key].join(mac ? '' : '+');
}

/** `aria-keyshortcuts` syntax, or undefined while the shortcut is off. */
export function useAriaShortcut(): string | undefined {
  const { chord, off } = useSidebarShortcut();
  if (off) return undefined;
  const p = chordParts(chord);
  return [p.ctrl && 'Control', p.alt && 'Alt', p.shift && 'Shift', p.meta && 'Meta', p.key]
    .filter(Boolean)
    .join('+');
}

// ---------------------------------------------------------------------------
// Toggling

/**
 * Hides or shows the sidebar. Focus that was on something the toggle removes
 * (or on the pressed button: Safari does not focus it) goes to the counterpart
 * button, so it is never left in the hidden sidebar. Focus elsewhere, the
 * editor say, stays.
 */
export function toggleSidebar(fromButton = false): void {
  const move =
    fromButton || !!document.activeElement?.closest('[data-sidebar], [data-sidebar-controls]');
  flushSync(() => setSidebarCollapsed(!readCollapsed()));
  if (!move) return;
  const next = readCollapsed() ? '[data-sidebar-show]' : '[data-sidebar-hide]';
  moveFocus(document.querySelector<HTMLElement>(next), { preventScroll: true });
}

/**
 * Whether this key press toggles the sidebar: the chosen chord, also from a
 * text field, but never below 1024px, under a dialog, during IME composition,
 * on key repeat, or for a character typed with AltGr.
 */
export function isSidebarToggle(e: KeyboardEvent): boolean {
  if (readOff() || e.defaultPrevented || e.repeat) return false;
  if (e.isComposing || e.keyCode === 229 || e.getModifierState('AltGraph')) return false;
  if (chordOf(e) !== readChord()) return false;
  if (typeof window.matchMedia !== 'function' || !window.matchMedia(WIDE_QUERY).matches) {
    return false;
  }
  return !document.querySelector('dialog[open], [aria-modal="true"]');
}

/** Listens for the shortcut until the returned function is called. */
export function listenForSidebarShortcut(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (!isSidebarToggle(e)) return;
    e.preventDefault();
    toggleSidebar();
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

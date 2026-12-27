/**
 * The configurable keyboard shortcuts (app-shell spec, "Navigation shortcuts"
 * to "Shortcut combinations are not shared"): show or hide the sidebar, Go to
 * Today and New note. Which keys they take and whether they are on belongs to
 * this device (localStorage), never to the server's settings file.
 */
import { useSyncExternalStore } from 'react';
import { deviceRead, deviceSubscribe, deviceWrite } from './device-store';
import { WIDE_QUERY } from './wide';

export function isMac(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/u.test(navigator.platform ?? '');
}

export const SHORTCUT_IDS = ['sidebar', 'today', 'new'] as const;
export type ShortcutId = (typeof SHORTCUT_IDS)[number];

interface Shortcut {
  /** As Settings and a refusal name it. */
  name: string;
  /** The stored chord's key; `<key>-off` says it is turned off. */
  key: string;
  defaultChord: () => string;
}

export const SHORTCUTS: Record<ShortcutId, Shortcut> = {
  sidebar: {
    name: 'Show or hide the sidebar',
    // The keys of the first, sidebar-only setting: what a device stored still applies.
    key: 'orp-sidebar-shortcut',
    // Cmd-\ on Apple platforms, Ctrl-\ elsewhere.
    defaultChord: () => (isMac() ? 'Meta-\\' : 'Ctrl-\\'),
  },
  today: { name: 'Go to Today', key: 'orp-today-shortcut', defaultChord: () => 'Alt-Shift-t' },
  // Not Cmd or Ctrl-N: browsers keep it for a new window.
  new: { name: 'New note', key: 'orp-new-shortcut', defaultChord: () => 'Alt-Shift-n' },
};

export const defaultChord = (id: ShortcutId): string => SHORTCUTS[id].defaultChord();
export const readChord = (id: ShortcutId): string =>
  deviceRead(SHORTCUTS[id].key) ?? defaultChord(id);
const readOff = (id: ShortcutId) => deviceRead(`${SHORTCUTS[id].key}-off`) === '1';

export const setShortcutOff = (id: ShortcutId, off: boolean) =>
  deviceWrite(`${SHORTCUTS[id].key}-off`, off ? '1' : null);
/** A recorded chord; null (or the default itself) goes back to the default. */
export const setShortcutChord = (id: ShortcutId, chord: string | null) =>
  deviceWrite(SHORTCUTS[id].key, chord === defaultChord(id) ? null : chord);

/**
 * The shortcut that takes this one's keys, or null. Only a chord stored before
 * the others existed (or in another tab) can be shared: a recorded one beats a
 * default, else the first listed wins.
 */
export function blockedBy(id: ShortcutId): ShortcutId | null {
  if (readOff(id)) return null;
  const chord = readChord(id);
  const rank = (other: ShortcutId) =>
    (deviceRead(SHORTCUTS[other].key) === null ? SHORTCUT_IDS.length : 0) +
    SHORTCUT_IDS.indexOf(other);
  return (
    SHORTCUT_IDS.find(
      (other) => !readOff(other) && readChord(other) === chord && rank(other) < rank(id),
    ) ?? null
  );
}

export function useShortcut(id: ShortcutId): {
  chord: string;
  off: boolean;
  blocked: ShortcutId | null;
} {
  const chord = useSyncExternalStore(deviceSubscribe, () => readChord(id));
  const off = useSyncExternalStore(deviceSubscribe, () => readOff(id));
  const blocked = useSyncExternalStore(deviceSubscribe, () => blockedBy(id));
  return { chord, off, blocked };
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

/**
 * The names a press answers to: as typed and, with Alt, by its physical key
 * too (the Alt-Shift defaults are places on the keyboard, not letters). The
 * typed name comes first, so a chord recorded by its letter keeps matching.
 */
export function chordNames(e: ChordEvent): string[] {
  const typed = chordOf(e);
  if (typed === null) return [];
  const physical = e.altKey ? physicalKey(e.code) : null;
  return physical ? [typed, chordFor(e, physical)] : [typed];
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

/** `aria-keyshortcuts` syntax, or undefined while the shortcut does nothing. */
export function useAriaShortcut(id: ShortcutId): string | undefined {
  const { chord, off, blocked } = useShortcut(id);
  if (off || blocked) return undefined;
  const p = chordParts(chord);
  return [p.ctrl && 'Control', p.alt && 'Alt', p.shift && 'Shift', p.meta && 'Meta', p.key]
    .filter(Boolean)
    .join('+');
}

// ---------------------------------------------------------------------------
// Acting on a press

/**
 * The shortcut this key press is, or null: also from a text field, but never
 * below 1024px, under a dialog, during IME composition, on key repeat, or for
 * a character typed with AltGr.
 */
export function shortcutFor(e: KeyboardEvent): ShortcutId | null {
  // Every shortcut has Ctrl, Alt or Cmd, so plain typing ends here, before storage is read.
  if (!e.ctrlKey && !e.altKey && !e.metaKey) return null;
  if (e.defaultPrevented || e.repeat) return null;
  if (e.isComposing || e.keyCode === 229 || e.getModifierState('AltGraph')) return null;
  let found: ShortcutId | undefined;
  for (const name of chordNames(e)) {
    found ??= SHORTCUT_IDS.find((id) => !readOff(id) && !blockedBy(id) && readChord(id) === name);
  }
  if (!found) return null;
  if (typeof window.matchMedia !== 'function' || !window.matchMedia(WIDE_QUERY).matches) {
    return null;
  }
  return document.querySelector('dialog[open], [aria-modal="true"]') ? null : found;
}

/** Listens for the shortcuts until the returned function is called. */
export function listenForShortcuts(run: (id: ShortcutId) => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    const id = shortcutFor(e);
    if (!id) return;
    e.preventDefault();
    run(id);
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

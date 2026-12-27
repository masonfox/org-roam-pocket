/**
 * The key combinations a shortcut may not take (app-shell spec, "Shortcut
 * combinations are not shared"): another shortcut's, the quick search's and the
 * editor's. The editor's are a static
 * list, so Settings pulls in no CodeMirror; `sidebar-shortcut.test.ts` checks
 * it against the real keymaps.
 */
import {
  chordFor,
  chordNames,
  chordOf,
  chordText,
  isMac,
  physicalKey,
  readChord,
  SHORTCUT_IDS,
  SHORTCUTS,
  type ChordEvent,
  type ShortcutId,
} from './shortcuts';

/** CodeMirror notation; Mod is Cmd on Apple platforms, Ctrl elsewhere. */
const EDITOR =
  // The app's own editor commands and the clipboard.
  'Mod-k Mod-s Mod-Enter Mod-Alt-t Alt-ArrowLeft Alt-ArrowRight Mod-c Mod-x Mod-v Mod-Shift-v ' +
  // CodeMirror's default and history keys.
  'Alt-ArrowUp Alt-ArrowDown Shift-Alt-ArrowUp Shift-Alt-ArrowDown Mod-Alt-ArrowUp ' +
  'Mod-Alt-ArrowDown Mod-i Mod-[ Mod-] Mod-Alt-\\ Shift-Mod-k Shift-Mod-\\ Mod-/ Mod-a ' +
  'Mod-z Mod-u';
const EDITOR_MAC =
  'Ctrl-ArrowLeft Ctrl-ArrowRight Shift-Ctrl-ArrowLeft Shift-Ctrl-ArrowRight Ctrl-l Ctrl-A ' +
  'Shift-Alt-m Alt-ArrowLeft Alt-ArrowRight Shift-Alt-ArrowLeft Shift-Alt-ArrowRight ' +
  'Cmd-ArrowLeft Cmd-ArrowRight Cmd-ArrowUp Cmd-ArrowDown Shift-Cmd-ArrowLeft ' +
  'Shift-Cmd-ArrowRight Shift-Cmd-ArrowUp Shift-Cmd-ArrowDown Ctrl-ArrowUp Ctrl-ArrowDown ' +
  'Shift-Ctrl-ArrowUp Shift-Ctrl-ArrowDown Mod-Home Mod-End Shift-Mod-Home Shift-Mod-End ' +
  'Alt-Backspace Alt-Delete Mod-Backspace Mod-Delete Ctrl-b Ctrl-f Ctrl-p Ctrl-n Ctrl-a Ctrl-e ' +
  'Shift-Ctrl-b Shift-Ctrl-f Shift-Ctrl-p Shift-Ctrl-n Shift-Ctrl-a Shift-Ctrl-e Ctrl-d Ctrl-h ' +
  'Ctrl-k Ctrl-Alt-h Ctrl-o Ctrl-t Ctrl-v Mod-Shift-z Mod-Shift-u';
const EDITOR_OTHER =
  'Shift-Alt-ArrowLeft Shift-Alt-ArrowRight Alt-l Alt-A Ctrl-m Ctrl-ArrowLeft Ctrl-ArrowRight ' +
  'Shift-Ctrl-ArrowLeft Shift-Ctrl-ArrowRight Ctrl-Home Ctrl-End Shift-Ctrl-Home ' +
  'Shift-Ctrl-End Ctrl-Backspace Ctrl-Delete Ctrl-y Ctrl-Shift-z Alt-u';

/** A CodeMirror key name as a chord. */
export function chordFromKeymap(name: string, mac: boolean): string {
  const parts = name.split('-');
  const key = parts.pop() ?? '';
  const has = (m: string) => parts.includes(m);
  return chordFor(
    {
      key,
      code: '',
      ctrlKey: has('Ctrl') || (!mac && has('Mod')),
      altKey: has('Alt'),
      // An upper-case letter in CodeMirror means Shift.
      shiftKey: has('Shift') || /^[A-Z]$/u.test(key),
      metaKey: has('Meta') || has('Cmd') || (mac && has('Mod')),
    },
    key.length === 1 ? key.toLowerCase() : key,
  );
}

/** Who already uses `chord`, or null. */
export function reservedBy(chord: string, mac = isMac()): 'the quick search' | 'the editor' | null {
  // The quick search takes Cmd-K and Ctrl-K alike, and `/`.
  if (chord === 'Ctrl-k' || chord === 'Meta-k' || chord === 'Ctrl-Meta-k')
    return 'the quick search';
  const names = `${EDITOR} ${mac ? EDITOR_MAC : EDITOR_OTHER}`.split(' ');
  return names.some((n) => chordFromKeymap(n, mac) === chord) ? 'the editor' : null;
}

export type Recorded = { chord: string } | { refused: string };

/**
 * What a key press records for the shortcut `id`: the chord, why it is refused,
 * or null (a modifier alone).
 */
export function record(id: ShortcutId, e: ChordEvent, mac = isMac()): Recorded | null {
  const chord = chordOf(e);
  if (chord === null) return null;
  if (!e.ctrlKey && !e.altKey && !e.metaKey) {
    return { refused: `Use ${mac ? 'Cmd, Ctrl or Option' : 'Ctrl or Alt'} with a key.` };
  }
  // Another shortcut's, on or off: turning it on again must not make two share keys.
  const names = chordNames(e);
  const other = SHORTCUT_IDS.find((o) => o !== id && names.includes(readChord(o)));
  // The key as typed and as the physical key: Shift-\ types |.
  const physical = physicalKey(e.code);
  const by = other
    ? `“${SHORTCUTS[other].name}”`
    : (reservedBy(chord, mac) ?? (physical ? reservedBy(chordFor(e, physical), mac) : null));
  return by ? { refused: `${chordText(chord, mac)} is used by ${by}.` } : { chord };
}

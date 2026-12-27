/** @vitest-environment jsdom */
import { defaultKeymap, historyKeymap } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import { keymap, type KeyBinding } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { editorKeymap } from '../editor/commands';
import { chordFromKeymap, record, reservedBy } from './reserved-shortcuts';
import {
  chordOf,
  chordText,
  defaultChord,
  setShortcutChord,
  setShortcutOff,
  SHORTCUTS,
  shortcutFor,
  type ChordEvent,
} from './shortcuts';

const SHORTCUT_KEY = SHORTCUTS.sidebar.key;
const isSidebarToggle = (e: KeyboardEvent) => shortcutFor(e) === 'sidebar';

const press = (key: string, mods: Partial<ChordEvent> = {}): ChordEvent => ({
  key,
  code: '',
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

/** Every key the editor binds on a platform, as the editor itself lists them. */
function editorKeys(mac: boolean): string[] {
  const state = EditorState.create({
    extensions: [editorKeymap({ onLink: () => undefined, onSave: () => undefined })],
  });
  const all: KeyBinding[] = [...state.facet(keymap).flat(), ...defaultKeymap, ...historyKeymap];
  return all.flatMap((b) => {
    const name = mac ? (b.mac ?? b.key) : (b.win ?? b.linux ?? b.key);
    const extra = !mac && b.linux ? [b.linux] : [];
    return [name, ...extra].flatMap((n) => (n ? [n, ...(b.shift ? [`Shift-${n}`] : [])] : []));
  });
}

describe('chords', () => {
  it('AC4: the default is Cmd-\\ on Apple platforms and Ctrl-\\ elsewhere', () => {
    const platform = Object.getOwnPropertyDescriptor(window.navigator, 'platform');
    const on = (value: string) => {
      Object.defineProperty(window.navigator, 'platform', { value, configurable: true });
      return defaultChord('sidebar');
    };
    expect(on('MacIntel')).toBe('Meta-\\');
    expect(on('iPad')).toBe('Meta-\\');
    expect(on('Win32')).toBe('Ctrl-\\');
    expect(on('Linux x86_64')).toBe('Ctrl-\\');
    if (platform) Object.defineProperty(window.navigator, 'platform', platform);
    else delete (window.navigator as { platform?: string }).platform;
  });

  it('names a press, using the physical key where Option changes the character', () => {
    expect(chordOf(press('\\', { metaKey: true }))).toBe('Meta-\\');
    expect(chordOf(press('J', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl-Shift-j');
    expect(chordOf(press('†', { altKey: true, metaKey: true, code: 'KeyT' }))).toBe('Alt-Meta-t');
    expect(chordOf(press('Dead', { altKey: true, code: 'KeyE' }))).toBe('Alt-e');
    expect(chordOf(press('Control', { ctrlKey: true }))).toBeNull();
    expect(chordText('Meta-\\', true)).toBe('⌘\\');
    expect(chordText('Ctrl-Alt-j', false)).toBe('Ctrl+Alt+J');
  });
});

describe('recording refusals', () => {
  it.each([true, false])('AC7: every editor keymap binding is refused (mac: %s)', (mac) => {
    const keys = editorKeys(mac);
    expect(keys.length).toBeGreaterThan(60);
    const free = keys
      .map((name) => chordFromKeymap(name, mac))
      // Without Ctrl, Alt or Cmd a press is refused before the list is asked.
      .filter((chord) => /(Ctrl|Alt|Meta)-/u.test(chord))
      .filter((chord) => reservedBy(chord, mac) === null);
    expect(free).toEqual([]);
  });

  it('AC7: no modifier, and Shift alone, are refused', () => {
    for (const e of [press('j'), press('J', { shiftKey: true }), press('Enter'), press('F5')]) {
      expect(record('sidebar', e, false)).toEqual({ refused: 'Use Ctrl or Alt with a key.' });
    }
  });

  it('AC7: the quick search and editor shortcuts are refused by name', () => {
    expect(record('sidebar', press('k', { ctrlKey: true }), false)).toEqual({
      refused: 'Ctrl+K is used by the quick search.',
    });
    expect(record('sidebar', press('k', { metaKey: true }), true)).toEqual({
      refused: '⌘K is used by the quick search.',
    });
    expect(record('sidebar', press('s', { metaKey: true }), true)).toEqual({
      refused: '⌘S is used by the editor.',
    });
    // Both modifiers at once still open the quick search.
    expect(record('sidebar', press('k', { ctrlKey: true, metaKey: true }), false)).toEqual(
      expect.objectContaining({ refused: expect.stringContaining('quick search') }),
    );
    // Shift-\ types |; the physical key shows it is CodeMirror's Shift-Mod-\.
    expect(
      record('sidebar', press('|', { ctrlKey: true, shiftKey: true, code: 'Backslash' }), false),
    ).toEqual(expect.objectContaining({ refused: expect.stringContaining('editor') }));
  });

  it('AC6: free combinations and the default are accepted', () => {
    expect(record('sidebar', press('j', { ctrlKey: true }), false)).toEqual({ chord: 'Ctrl-j' });
    expect(record('sidebar', press('\\', { ctrlKey: true }), false)).toEqual({ chord: 'Ctrl-\\' });
    expect(record('sidebar', press('\\', { metaKey: true }), true)).toEqual({ chord: 'Meta-\\' });
    expect(record('sidebar', press('Shift', { shiftKey: true }), false)).toBeNull();
  });
});

describe('the toggle key', () => {
  let wide = true;
  const original = window.matchMedia;
  const mod = () =>
    defaultChord('sidebar').startsWith('Meta') ? { metaKey: true } : { ctrlKey: true };
  const event = (init: KeyboardEventInit = {}) =>
    new KeyboardEvent('keydown', { key: '\\', cancelable: true, ...mod(), ...init });

  beforeEach(() => {
    wide = true;
    window.localStorage.clear();
    window.matchMedia = ((q: string) => ({
      matches: q.includes('64rem') && wide,
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    window.matchMedia = original;
    document.body.innerHTML = '';
  });

  it('AC4: matches the default, from a text field too', () => {
    const field = document.body.appendChild(document.createElement('textarea'));
    let seen: boolean | null = null;
    field.addEventListener('keydown', (e) => (seen = isSidebarToggle(e)));
    field.dispatchEvent(event());
    expect(seen).toBe(true);
  });

  it('AC5: ignored below 1024px, under a dialog, composing, repeating and AltGr', () => {
    expect(isSidebarToggle(event())).toBe(true);
    wide = false;
    expect(isSidebarToggle(event())).toBe(false);
    wide = true;
    for (const html of ['<dialog open></dialog>', '<div aria-modal="true"></div>']) {
      document.body.innerHTML = html;
      expect(isSidebarToggle(event())).toBe(false);
    }
    document.body.innerHTML = '';
    expect(isSidebarToggle(event({ isComposing: true }))).toBe(false);
    expect(isSidebarToggle(event({ keyCode: 229 }))).toBe(false);
    expect(isSidebarToggle(event({ repeat: true }))).toBe(false);
    expect(isSidebarToggle(event({ modifierAltGraph: true }))).toBe(false);
    const handled = event();
    handled.preventDefault();
    expect(isSidebarToggle(handled)).toBe(false);
  });

  it('AC6: a recorded chord replaces the default, off matches nothing, both per device', () => {
    setShortcutChord('sidebar', 'Ctrl-j');
    expect(window.localStorage.getItem(SHORTCUT_KEY)).toBe('Ctrl-j');
    expect(isSidebarToggle(event())).toBe(false);
    const j = new KeyboardEvent('keydown', { key: 'j', ctrlKey: true });
    expect(isSidebarToggle(j)).toBe(true);
    setShortcutOff('sidebar', true);
    expect(isSidebarToggle(j)).toBe(false);
    setShortcutOff('sidebar', false);
    setShortcutChord('sidebar', null);
    expect(window.localStorage.getItem(SHORTCUT_KEY)).toBeNull();
    expect(isSidebarToggle(event())).toBe(true);
  });
});

/** @vitest-environment jsdom */
/**
 * Go to Today, New note and the shortcuts together (openspec
 * navigation-shortcuts; names start with the acceptance criterion).
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { record, reservedBy } from './reserved-shortcuts';
import { ShortcutSettings } from './screens/ShortcutSettings';
import {
  blockedBy,
  defaultChord,
  readChord,
  setShortcutChord,
  setShortcutOff,
  SHORTCUT_IDS,
  shortcutFor,
  type ChordEvent,
} from './shortcuts';

let wide = true;
const original = window.matchMedia;

beforeEach(() => {
  wide = true;
  window.localStorage.clear();
  window.matchMedia = ((q: string) => ({
    matches: q.includes('64rem') && wide,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  window.matchMedia = original;
  document.body.innerHTML = '';
});

const event = (key: string, code: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', {
    key,
    code,
    altKey: true,
    shiftKey: true,
    cancelable: true,
    ...init,
  });
const today = (init?: KeyboardEventInit) => event('T', 'KeyT', init);
const newNote = (init?: KeyboardEventInit) => event('N', 'KeyN', init);
const press = (key: string, mods: Partial<ChordEvent> = {}): ChordEvent => ({
  key,
  code: '',
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

describe('navigation shortcuts', () => {
  it('AC1: Alt+Shift+T and Alt+Shift+N are the defaults on every platform', () => {
    expect([defaultChord('today'), defaultChord('new')]).toEqual(['Alt-Shift-t', 'Alt-Shift-n']);
    expect(shortcutFor(today())).toBe('today');
    expect(shortcutFor(newNote())).toBe('new');
  });

  it('AC1: matched on the physical key, whatever Option or the layout types', () => {
    // macOS Option+Shift types a symbol; Dvorak types another letter on the same key.
    expect(shortcutFor(event('ˇ', 'KeyT'))).toBe('today');
    expect(shortcutFor(event('˜', 'KeyN'))).toBe('new');
    expect(shortcutFor(event('Y', 'KeyT'))).toBe('today');
    expect(shortcutFor(event('B', 'KeyN'))).toBe('new');
  });

  it('AC1: neither default is taken by the editor or the quick search', () => {
    for (const mac of [true, false]) {
      for (const id of ['today', 'new'] as const) {
        expect(reservedBy(defaultChord(id), mac)).toBeNull();
      }
    }
  });

  it('AC3: ignored below 1024px, under a dialog, composing, repeating and AltGr', () => {
    for (const make of [today, newNote]) {
      wide = false;
      expect(shortcutFor(make())).toBeNull();
      wide = true;
      for (const html of ['<dialog open></dialog>', '<div aria-modal="true"></div>']) {
        document.body.innerHTML = html;
        expect(shortcutFor(make())).toBeNull();
      }
      document.body.innerHTML = '';
      expect(shortcutFor(make({ isComposing: true }))).toBeNull();
      expect(shortcutFor(make({ keyCode: 229 }))).toBeNull();
      expect(shortcutFor(make({ repeat: true }))).toBeNull();
      expect(shortcutFor(make({ modifierAltGraph: true }))).toBeNull();
    }
  });

  it('AC3: plain typing is answered without reading storage', () => {
    const read = vi.spyOn(Storage.prototype, 'getItem');
    expect(shortcutFor(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA' }))).toBeNull();
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
  });

  it('AC1: the typed letter is tried before the physical key', () => {
    // Two recorded chords one press answers to: Dvorak's j is on the physical C.
    setShortcutChord('today', 'Alt-c');
    setShortcutChord('new', 'Alt-j');
    expect(shortcutFor(event('j', 'KeyC', { shiftKey: false }))).toBe('new');
  });

  it('AC4: each rebinds and turns off on its own', () => {
    setShortcutChord('today', 'Ctrl-j');
    expect(shortcutFor(today())).toBeNull();
    expect(shortcutFor(event('j', 'KeyJ', { altKey: false, shiftKey: false, ctrlKey: true }))).toBe(
      'today',
    );
    expect(shortcutFor(newNote())).toBe('new');
    setShortcutOff('new', true);
    expect(shortcutFor(newNote())).toBeNull();
    setShortcutChord('today', null);
    expect(shortcutFor(today())).toBe('today');
  });
});

describe('a stored sidebar shortcut', () => {
  it('AC5: a custom one and a turned off one survive, under the same keys', () => {
    window.localStorage.setItem('orp-sidebar-shortcut', 'Ctrl-j');
    window.localStorage.setItem('orp-sidebar-shortcut-off', '1');
    expect(readChord('sidebar')).toBe('Ctrl-j');
    render(<ShortcutSettings />);
    const row = within(screen.getByRole('group', { name: 'Show or hide the sidebar' }));
    expect((row.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    setShortcutOff('sidebar', false);
    expect(shortcutFor(event('j', 'KeyJ', { altKey: false, shiftKey: false, ctrlKey: true }))).toBe(
      'sidebar',
    );
  });

  it('AC5: an Alt chord recorded by its letter still matches on another layout', () => {
    window.localStorage.setItem('orp-sidebar-shortcut', 'Alt-j');
    // Dvorak: the key that types j is the physical C.
    expect(shortcutFor(event('j', 'KeyC', { shiftKey: false }))).toBe('sidebar');
  });

  it('AC5: one equal to a new default keeps the key, and Settings says what is blocked', () => {
    window.localStorage.setItem('orp-sidebar-shortcut', 'Alt-Shift-t');
    expect(shortcutFor(today())).toBe('sidebar');
    expect(blockedBy('today')).toBe('sidebar');
    expect(blockedBy('sidebar')).toBeNull();
    render(<ShortcutSettings />);
    const row = screen.getByRole('group', { name: 'Go to Today' });
    const note = row.querySelector('[data-shortcut-blocked]');
    expect(note?.textContent).toContain('used by “Show or hide the sidebar”');
    expect(within(row).getByRole('checkbox').getAttribute('aria-describedby')).toBe(note?.id);
    setShortcutOff('sidebar', true);
    expect(blockedBy('today')).toBeNull();
    expect(shortcutFor(today())).toBe('today');
  });
});

describe('collisions', () => {
  const names = {
    sidebar: 'Show or hide the sidebar',
    today: 'Go to Today',
    new: 'New note',
  };
  const pairs = SHORTCUT_IDS.flatMap((a) =>
    SHORTCUT_IDS.filter((b) => b !== a).map((b) => [a, b] as const),
  );

  it.each(pairs)('AC6: recording for %s refuses the chord of %s, by name', (id, other) => {
    setShortcutChord(other, 'Ctrl-Alt-j');
    const chord = press('j', { ctrlKey: true, altKey: true });
    expect(record(id, chord, false)).toEqual({
      refused: `Ctrl+Alt+J is used by “${names[other]}”.`,
    });
    // Also while the other one is off.
    setShortcutOff(other, true);
    expect(record(id, chord, false)).toHaveProperty('refused');
  });

  it('AC6: a press on the physical key of another shortcut is refused too', () => {
    const dvorak = press('Y', { altKey: true, shiftKey: true, code: 'KeyT' });
    expect(record('new', dvorak, false)).toEqual({
      refused: 'Alt+Shift+Y is used by “Go to Today”.',
    });
  });

  it('AC6: recording a shortcut its own chord is accepted', () => {
    const own = press('T', { altKey: true, shiftKey: true, code: 'KeyT' });
    expect(record('today', own, false)).toEqual({ chord: 'Alt-Shift-t' });
  });

  it('AC6: Reset is refused while another shortcut holds the default', async () => {
    const user = userEvent.setup();
    setShortcutChord('today', 'Ctrl-j');
    setShortcutChord('new', 'Alt-Shift-t');
    render(<ShortcutSettings />);
    const row = screen.getByRole('group', { name: 'Go to Today' });
    await user.click(within(row).getByRole('button', { name: /^Reset to default/u }));
    expect(row.querySelector('[data-shortcut-message]')?.textContent).toBe(
      'Alt+Shift+T is used by “New note”.',
    );
    expect(readChord('today')).toBe('Ctrl-j');
  });
});

/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncStatus } from '../sync/status';
import { ThemeProvider } from '../theme/ThemeProvider';
import { AppShell } from './AppShell';
import { ShortcutSettings } from './screens/ShortcutSettings';
import { SettingsScreen } from './screens/SettingsScreen';
import { COLLAPSED_KEY, toggleSidebar } from './sidebar-prefs';
import { listenForShortcuts, SHORTCUTS } from './shortcuts';

const SHORTCUT_KEY = SHORTCUTS.sidebar.key;
const listenForSidebarShortcut = () => listenForShortcuts(() => toggleSidebar());

let wide = true;
const listeners = new Set<() => void>();
const original = window.matchMedia;

function setWide(next: boolean) {
  act(() => {
    wide = next;
    for (const fn of listeners) fn();
  });
}

beforeEach(() => {
  wide = true;
  window.localStorage.clear();
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes('64rem') && wide;
    },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  listeners.clear();
  window.matchMedia = original;
});

function shell(props: Partial<Parameters<typeof AppShell>[0]> = {}) {
  return render(
    <AppShell route="today" onNavigate={vi.fn()} status={{ kind: 'saved' }} recent={[]} {...props}>
      <textarea aria-label="Field" />
    </AppShell>,
  );
}

const hide = () => screen.getByRole('button', { name: 'Hide sidebar' });
const show = () => screen.getByRole('button', { name: 'Show sidebar' });
const aside = () => document.querySelector('aside');
const sidebarRow = () => document.querySelector<HTMLElement>('[data-shortcut="sidebar"]')!;
const row = () => within(sidebarRow());

/** The three kinds of screen: an area, a note (no top bar) and a detail. */
const SCREENS = [
  ['an area', {}],
  ['a note', { route: null, title: null, topBar: false, ownRow: true, wide: true }],
  ['a detail', { route: null, title: null, back: { label: 'Today', onBack: vi.fn() } }],
] as const;

describe('the collapsible sidebar', () => {
  it.each(SCREENS)('AC2: hides and shows on %s, keeping focus on a button', async (_, props) => {
    const user = userEvent.setup();
    shell(props);
    await user.click(hide());
    expect(aside()).toBeNull();
    expect(document.activeElement).toBe(show());
    expect(window.localStorage.getItem(COLLAPSED_KEY)).toBe('1');
    await user.click(show());
    expect(aside()).not.toBeNull();
    expect(document.activeElement).toBe(hide());
    expect(screen.queryByRole('button', { name: 'Show sidebar' })).toBeNull();
    expect(window.localStorage.getItem(COLLAPSED_KEY)).toBeNull();
  });

  it('AC9: a button press that left focus nowhere (Safari) still moves it on', () => {
    shell();
    expect(document.activeElement).toBe(document.body);
    act(() => toggleSidebar(true));
    expect(document.activeElement).toBe(show());
  });

  it('AC3: a stored collapsed state applies from the first render', () => {
    window.localStorage.setItem(COLLAPSED_KEY, '1');
    shell();
    expect(aside()).toBeNull();
    expect(show()).toBeDefined();
  });

  it('AC1: below 1024px the stored state changes nothing', () => {
    window.localStorage.setItem(COLLAPSED_KEY, '1');
    wide = false;
    shell();
    expect(aside()).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Show sidebar' })).toBeNull();
    expect(document.querySelector('[data-sidebar-collapsed]')).toBeNull();
    setWide(true);
    expect(aside()).toBeNull();
    setWide(false);
    expect(aside()).not.toBeNull();
  });

  it.each([
    [{ kind: 'queued', count: 2 }, /2 queued\. Show queued items/u],
    [{ kind: 'conflict' }, /Conflict\. Show details/u],
    [{ kind: 'not-synced' }, /Not synced\. Show details/u],
  ] satisfies [SyncStatus, RegExp][])(
    'AC8: queued and conflict open their views while hidden (%o)',
    async (status, name) => {
      const user = userEvent.setup();
      window.localStorage.setItem(COLLAPSED_KEY, '1');
      const onOpenStatus = vi.fn();
      shell({ status, onOpenStatus, route: null, title: null, topBar: false });
      const inHeader = screen.getAllByRole('button', { name }).find((b) => b.closest('header'))!;
      await user.click(inHeader);
      expect(onOpenStatus).toHaveBeenCalledWith(status);
    },
  );

  it('AC9: focus in the sidebar moves to Show; focus in a field stays', async () => {
    const stop = listenForSidebarShortcut();
    const user = userEvent.setup();
    shell();
    const toggle = () => fireEvent.keyDown(document.activeElement!, { key: '\\', ctrlKey: true });
    document.querySelector<HTMLElement>('[data-sidebar-search]')!.focus();
    act(() => void toggle());
    expect(document.activeElement).toBe(show());
    act(() => void toggle());
    expect(document.activeElement).toBe(hide());
    const field = screen.getByRole('textbox', { name: 'Field' });
    await user.type(field, 'kept');
    act(() => void toggle());
    expect(aside()).toBeNull();
    expect(document.activeElement).toBe(field);
    expect((field as HTMLTextAreaElement).value).toBe('kept');
    stop();
  });
});

describe('the shortcut setting', () => {
  const change = () => row().getByRole('button', { name: /Change shortcut|Press the new/u });
  const value = () => sidebarRow().querySelector('[data-shortcut-value]')!.textContent;
  const stored = () => window.localStorage.getItem(SHORTCUT_KEY);

  it('AC6: records another combination and resets to the default', async () => {
    const user = userEvent.setup();
    render(<ShortcutSettings />);
    expect(value()).toBe('Ctrl+\\');
    await user.click(change());
    await user.keyboard('{Control>}j{/Control}');
    expect(stored()).toBe('Ctrl-j');
    expect(value()).toBe('Ctrl+J');
    await user.click(row().getByRole('button', { name: /^Reset to default/u }));
    expect(stored()).toBeNull();
    expect(value()).toBe('Ctrl+\\');
  });

  it('AC6: turns the shortcut off and on again, keeping the combination', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(SHORTCUT_KEY, 'Ctrl-j');
    render(<ShortcutSettings />);
    const box = row().getByRole('checkbox');
    await user.click(box);
    expect(value()).toBe('Off');
    expect(change().hasAttribute('disabled')).toBe(true);
    await user.click(box);
    expect(value()).toBe('Ctrl+J');
  });

  it('AC7: a refused press says why, keeps the saved one and keeps listening', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    window.addEventListener('keydown', seen);
    render(<ShortcutSettings />);
    await user.click(change());
    expect(sidebarRow().querySelector('[data-shortcut-message]')!.textContent).toContain(
      'press a key',
    );
    seen.mockClear();
    await user.keyboard('j');
    expect(sidebarRow().querySelector('[data-shortcut-message]')!.textContent).toBe(
      'Use Ctrl or Alt with a key.',
    );
    await user.keyboard('{Control>}k{/Control}');
    expect(sidebarRow().querySelector('[data-shortcut-message]')!.textContent).toBe(
      'Ctrl+K is used by the quick search.',
    );
    expect(stored()).toBeNull();
    // No key reaches the page while recording: nothing else acts on them.
    expect(seen).not.toHaveBeenCalled();
    await user.keyboard('{Control>}j{/Control}');
    expect(stored()).toBe('Ctrl-j');
    window.removeEventListener('keydown', seen);
  });

  it('AC9: Escape, Tab and leaving the button give up recording', async () => {
    const user = userEvent.setup();
    render(<ShortcutSettings />);
    for (const leave of [
      () => user.keyboard('{Escape}'),
      () => user.tab(),
      () => user.click(document.body),
    ]) {
      await user.click(change());
      expect(change().textContent).toContain('Press the new shortcut');
      await leave();
      expect(change().textContent).toBe('Change shortcut for Show or hide the sidebar');
      expect(stored()).toBeNull();
    }
  });

  it('AC1: is on the wide Settings page only, never the phone Sidebar title screen', () => {
    const settings = (view: 'sidebar' | 'page') =>
      render(
        <ThemeProvider>
          <SettingsScreen view={view} status={{ kind: 'saved' }} />
        </ThemeProvider>,
      );
    const { unmount } = settings('sidebar');
    expect(screen.queryByRole('checkbox')).toBeNull();
    unmount();
    settings('page');
    expect(screen.getByRole('checkbox', { name: 'Show or hide the sidebar' })).toBeDefined();
  });
});

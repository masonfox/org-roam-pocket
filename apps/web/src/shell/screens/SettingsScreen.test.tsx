/** @vitest-environment jsdom */
/**
 * Settings > About names the running build (pocket-real-version, task 1.1): the
 * root package.json version and the short commit, stamped at build time.
 */
import { act, cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import rootPackage from '../../../../../package.json';
import { installMatchMedia, renderWithQuery } from '../../test-utils';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { SettingsScreen, type SettingsScreenProps, type SettingsView } from './SettingsScreen';
import { APPEARANCE_KEY, FAMILY_KEY } from '../../theme/prepaint';
import { writeSidebarTitle } from '../sidebar-title';

afterEach(cleanup);

/** The About section's Version value, as the user reads it. */
function versionRow(): string {
  const about = screen.getByRole('heading', { name: 'About' }).closest('section');
  if (!about) throw new Error('no About section');
  const term = within(about).getByText('Version');
  return term.nextElementSibling?.textContent ?? '';
}

describe('Settings > About: build version (pocket-real-version)', () => {
  it('shows the root package version and the build commit, never 0.0.0', () => {
    installMatchMedia(false);
    renderWithQuery(
      <ThemeProvider>
        <SettingsScreen status={{ kind: 'saved' }} />
      </ThemeProvider>,
    );
    const version = versionRow();
    expect(version).not.toBe('0.0.0');
    expect(version.startsWith(`${rootPackage.version} (`)).toBe(true);
    expect(version).toMatch(/^\d+\.\d+\.\d+ \(([0-9a-f]{7}|dev)\)$/);
    // The exact commit the root vitest.config.ts stamps (build-info.test.ts checks its resolver).
    expect(version).toBe(`${rootPackage.version} (${__APP_COMMIT__})`);
  });

  it('lists only the Version row: no App row with the app name', () => {
    installMatchMedia(false);
    renderWithQuery(
      <ThemeProvider>
        <SettingsScreen status={{ kind: 'saved' }} />
      </ThemeProvider>,
    );
    const about = screen.getByRole('heading', { name: 'About' }).closest('section');
    if (!about) throw new Error('no About section');
    const terms = Array.from(about.querySelectorAll('dt')).map((dt) => dt.textContent);
    expect(terms).toEqual(['Version']);
    expect(within(about).queryByText('org-roam-pocket')).toBeNull();
    expect(about.querySelector('img')).toBeNull();
  });
});

describe('Settings > Appearance (settings-reorg)', () => {
  it('Appearance reads control, tiles, then the note', () => {
    installMatchMedia(false);
    renderWithQuery(
      <ThemeProvider>
        <SettingsScreen status={{ kind: 'saved' }} />
      </ThemeProvider>,
    );
    const section = screen.getByRole('heading', { name: 'Appearance' }).closest('section');
    if (!section) throw new Error('no Appearance section');
    const control = within(section).getByRole('group', { name: 'Appearance' });
    const tiles = within(section).getByRole('radiogroup', { name: 'Theme' });
    const note = within(section).getByText(/System follows your device/u);
    const following = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(control.compareDocumentPosition(tiles) & following).toBe(following);
    expect(tiles.compareDocumentPosition(note) & following).toBe(following);
  });
});

describe.each(['page', 'sidebar'] as const)('Settings > Sidebar title (%s view)', (view) => {
  const noop = () => Promise.resolve({ ok: true as const });

  it('offline the field and Reset are locked, with a hint and nothing queued', () => {
    installMatchMedia(false);
    const save = vi.fn(noop);
    renderWithQuery(
      <ThemeProvider>
        <SettingsScreen
          view={view}
          status={{ kind: 'saved' }}
          online={false}
          onSaveSidebarTitle={save}
        />
      </ThemeProvider>,
    );
    const field = screen.getByRole('textbox', { name: 'Sidebar title' }) as HTMLInputElement;
    expect(field.disabled).toBe(true);
    expect(screen.getByText(/Connect to change/u)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Reset' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('saves on Enter and on blur, and Reset sends a blank', async () => {
    installMatchMedia(false);
    window.localStorage.clear();
    const save = vi.fn(noop);
    renderWithQuery(
      <ThemeProvider>
        <SettingsScreen view={view} status={{ kind: 'saved' }} onSaveSidebarTitle={save} />
      </ThemeProvider>,
    );
    const user = userEvent.setup();
    const field = screen.getByRole('textbox', { name: 'Sidebar title' });
    await user.type(field, 'One{Enter}');
    expect(save).toHaveBeenLastCalledWith('One');
    await user.type(field, 'Two');
    await user.tab();
    expect(save).toHaveBeenLastCalledWith('Two');
    act(() => {
      writeSidebarTitle('Existing');
    });
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(save).toHaveBeenLastCalledWith('');
  });

  it('a refused save shows why and the field falls back to what is saved', async () => {
    installMatchMedia(false);
    window.localStorage.clear();
    renderWithQuery(
      <ThemeProvider>
        <SettingsScreen
          view={view}
          status={{ kind: 'saved' }}
          onSaveSidebarTitle={() =>
            Promise.resolve({ ok: false as const, message: 'Could not save.' })
          }
        />
      </ThemeProvider>,
    );
    const user = userEvent.setup();
    const field = screen.getByRole('textbox', { name: 'Sidebar title' }) as HTMLInputElement;
    await user.type(field, 'Nope{Enter}');
    expect((await screen.findByRole('alert')).textContent).toBe('Could not save.');
    expect(field.value).toBe('');
  });
});

const DETAILS = {
  lastPullAt: '2026-12-20T08:00:00.000Z',
  lastPushAt: '2026-12-21T13:35:00.000Z',
  head: 'abcdef0123456789',
  remoteHead: '0123456789abcdef',
  unpushed: 0,
  lastError: null,
  writes: { enabled: true },
  blocked: null,
} as unknown as NonNullable<SettingsScreenProps['details']>;

function show(view: SettingsView, props: Partial<SettingsScreenProps> = {}) {
  installMatchMedia(false);
  return renderWithQuery(
    <ThemeProvider>
      <SettingsScreen view={view} status={{ kind: 'saved' }} details={DETAILS} {...props} />
    </ThemeProvider>,
  );
}

const card = () => document.querySelector('[data-status-card]') as HTMLElement;
const reasons = () =>
  Array.from(card().querySelectorAll('[data-status-reason]')).map((r) => r.textContent);
const syncNow = () => screen.getByRole('button', { name: 'Sync now' }) as HTMLButtonElement;

describe('Settings phone root (settings-reorg)', () => {
  afterEach(() => window.localStorage.clear());

  it('phone root lists the card and groups in order', () => {
    window.localStorage.setItem('orp-sidebar-title', 'Garden Notes');
    const { container } = show('root');
    expect(screen.getAllByRole('heading', { level: 2 }).map((x) => x.textContent)).toEqual([
      'Display',
      'Data',
      'About',
    ]);
    const first = screen.getAllByRole('heading', { level: 2 })[0]!;
    expect(card().compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const rows = Array.from(container.querySelectorAll('a[data-settings-row]'));
    expect(rows.map((r) => [r.getAttribute('href'), r.textContent])).toEqual([
      ['#/settings/appearance', 'AppearancePocket · System'],
      ['#/settings/sidebar', 'Sidebar titleGarden Notes'],
      ['#/settings/sync', 'Sync detailsSaved'],
      ['#/settings/offline', 'Offline copyNot on this device yet'],
    ]);
    // Version is no link.
    expect(screen.getByText('Version', { selector: 'dt' }).closest('a')).toBeNull();
    // Nothing of the sub-screens is on the root.
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText('Last pull')).toBeNull();
  });

  it('the card shows the later of the last pull and push, and dashes before they load', () => {
    const later = new Date(DETAILS.lastPushAt!).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    show('root');
    expect(within(card()).getByText(`Last synced ${later}`)).toBeTruthy();
    cleanup();
    // A pull after the last push wins too.
    show('root', { details: { ...DETAILS, lastPullAt: DETAILS.lastPushAt!, lastPushAt: null } });
    expect(within(card()).getByText(`Last synced ${later}`)).toBeTruthy();
    cleanup();
    show('root', { details: null });
    expect(within(card()).getByText('Last synced —')).toBeTruthy();
  });

  it('the Appearance row names Sepia and Dark, with swatches of the half in effect', () => {
    window.localStorage.setItem(FAMILY_KEY, 'sepia');
    window.localStorage.setItem(APPEARANCE_KEY, 'dark');
    const { container } = show('root');
    expect(container.querySelector('a[data-settings-row="appearance"]')!.textContent).toBe(
      'AppearanceSepia (light only) · Dark',
    );
    // Sepia has no dark half: pocket Dark is in effect.
    expect(screen.getByTestId('appearance-swatches').getAttribute('data-theme')).toBe('dark');
  });

  it('Saved with nothing wrong says no reason and Sync now works', async () => {
    const onSyncNow = vi.fn(async () => ({ kind: 'offline' }) as const);
    show('root', { onSyncNow });
    expect(within(card()).getByText('Saved')).toBeTruthy();
    expect(reasons()).toEqual([]);
    await userEvent.click(syncNow());
    expect(onSyncNow).toHaveBeenCalledOnce();
    expect((await screen.findByRole('status')).textContent).toBe('Could not reach the server.');
  });

  it('the status card says why it is not Saved', () => {
    const writes = {
      enabled: false,
      reason: 'no key',
      message: 'Writes disabled: no deploy key',
    } as const;
    show('root', { details: { ...DETAILS, writes } });
    expect(reasons()).toEqual(['Writes disabled: no deploy key']);
    cleanup();
    const lastError = { cause: 'rejected', message: 'The repository rejected the push.', at: '' };
    show('root', {
      status: { kind: 'not-synced' },
      details: { ...DETAILS, lastError } as typeof DETAILS,
    });
    expect(reasons()).toEqual(['The repository rejected the push.']);
    cleanup();
    show('root', { status: { kind: 'not-synced' } });
    expect(reasons()).toEqual(['Changes are kept but not pushed.']);
    cleanup();
    show('root', { status: { kind: 'conflict' } });
    expect(reasons()).toEqual(['A note changed in two places. Open the status to choose.']);
    cleanup();
    show('root', { status: { kind: 'queued', count: 2 } });
    expect(reasons()).toEqual(['2 waiting to be sent from this device.']);
  });

  it('the status on the card opens what it names', async () => {
    const onOpenStatus = vi.fn();
    show('root', { status: { kind: 'conflict' }, onOpenStatus });
    await userEvent.click(screen.getByRole('button', { name: /^Sync status: Conflict/u }));
    expect(onOpenStatus).toHaveBeenCalledWith({ kind: 'conflict' });
  });

  it.each(['root', 'sync'] as const)('offline disables Sync now (%s view)', (view) => {
    const onSyncNow = vi.fn(async () => null);
    show(view, { onSyncNow, online: false });
    expect(syncNow().disabled).toBe(true);
    if (view === 'root') expect(reasons()).toEqual(['Offline. Sync needs a connection.']);
  });

  it('a row opens its sub-screen through the shell', async () => {
    const onOpenSection = vi.fn();
    show('root', { onOpenSection });
    await userEvent.click(screen.getByRole('link', { name: /^Offline copy/u }));
    expect(onOpenSection).toHaveBeenCalledWith('offline');
  });
});

describe('Settings sub-screens (settings-reorg)', () => {
  it.each([
    ['appearance', 'Appearance'],
    ['sidebar', 'Sidebar title'],
    ['sync', 'Sync details'],
    ['offline', 'Offline copy'],
  ] as const)('%s has its own heading and none of the others', (view, name) => {
    show(view);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(name);
    expect(screen.queryAllByRole('radiogroup')).toHaveLength(view === 'appearance' ? 1 : 0);
    expect(screen.queryAllByRole('textbox')).toHaveLength(view === 'sidebar' ? 1 : 0);
    expect(screen.queryAllByText('Last pull')).toHaveLength(view === 'sync' ? 1 : 0);
    expect(screen.queryAllByText('Notes on this device')).toHaveLength(view === 'offline' ? 1 : 0);
    expect(screen.queryByText('Version')).toBeNull();
  });

  it('Sync details shows dashes while loading and wraps a long error', () => {
    show('sync', { details: null });
    const row = (term: string) => screen.getByText(term, { selector: 'dt' }).nextElementSibling!;
    expect(row('Last pull').textContent).toBe('—');
    expect(row('Not pushed').textContent).toBe('—');
    cleanup();
    const message = 'The remote refused the push: '.repeat(8);
    const lastError = { cause: 'rejected', message, at: '' };
    show('sync', { details: { ...DETAILS, lastError } as typeof DETAILS });
    expect(row('Last error').textContent).toBe(message);
    expect(row('Last error').className).toContain('wrap-anywhere');
  });

  it('the Offline sub-screen asks the browser to keep the copy', async () => {
    const queue = {
      checkPersistence: vi.fn(async () => 'unknown' as const),
      requestPersistence: vi.fn(async () => 'granted' as const),
    };
    show('offline', { queue: queue as unknown as NonNullable<SettingsScreenProps['queue']> });
    await userEvent.click(screen.getByRole('button', { name: 'Ask the browser to keep it' }));
    expect(queue.requestPersistence).toHaveBeenCalledOnce();
  });
});

describe('Settings: review follow-ups (settings-reorg)', () => {
  it('a reason is announced, red for a fault and muted for being offline', () => {
    const writes = {
      enabled: false,
      reason: 'no key',
      message: 'Writes disabled: no deploy key',
    } as const;
    show('root', { online: false, details: { ...DETAILS, writes } });
    const [disabled, offline] = Array.from(card().querySelectorAll('[data-status-reason]'));
    expect(disabled!.className).toContain('text-status-error');
    expect(offline!.className).not.toContain('text-status-error');
    expect(offline!.closest('[aria-live="polite"]')).toBeTruthy();
  });

  it('a modified click on a row is left to the browser', () => {
    const onOpenSection = vi.fn();
    show('root', { onOpenSection });
    const row = screen.getByRole('link', { name: /^Offline copy/u });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    row.dispatchEvent(click);
    expect(onOpenSection).not.toHaveBeenCalled();
    expect(click.defaultPrevented).toBe(false);
  });

  it('the one page disables Sync now offline and says why', () => {
    show('page', { online: false, onSyncNow: async () => null });
    expect(syncNow().disabled).toBe(true);
    expect(screen.getByText('Offline. Sync needs a connection.')).toBeTruthy();
  });

  it('text still being typed when the field goes away is saved, once', async () => {
    window.localStorage.clear();
    const save = vi.fn(() => Promise.resolve({ ok: true as const }));
    const { unmount } = show('sidebar', { onSaveSidebarTitle: save });
    await userEvent.type(screen.getByRole('textbox', { name: 'Sidebar title' }), 'Garden');
    expect(save).not.toHaveBeenCalled();
    unmount();
    expect(save).toHaveBeenCalledExactlyOnceWith('Garden');
  });

  it('nothing typed, or typed and already saved, saves nothing more on leaving', async () => {
    window.localStorage.clear();
    const save = vi.fn(() => Promise.resolve({ ok: true as const }));
    show('sidebar', { onSaveSidebarTitle: save }).unmount();
    expect(save).not.toHaveBeenCalled();
    const { unmount } = show('sidebar', { onSaveSidebarTitle: save });
    await userEvent.type(screen.getByRole('textbox', { name: 'Sidebar title' }), 'Shed{Enter}');
    unmount();
    expect(save).toHaveBeenCalledExactlyOnceWith('Shed');
  });
});

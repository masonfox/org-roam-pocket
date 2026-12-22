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
import { SettingsScreen } from './SettingsScreen';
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

describe('Settings > Sidebar title (shared with the server)', () => {
  const noop = () => Promise.resolve({ ok: true as const });

  it('offline the field and Reset are locked, with a hint and nothing queued', () => {
    installMatchMedia(false);
    const save = vi.fn(noop);
    renderWithQuery(
      <ThemeProvider>
        <SettingsScreen status={{ kind: 'saved' }} online={false} onSaveSidebarTitle={save} />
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
        <SettingsScreen status={{ kind: 'saved' }} onSaveSidebarTitle={save} />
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

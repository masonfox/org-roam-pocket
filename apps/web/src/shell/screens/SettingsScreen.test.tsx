/** @vitest-environment jsdom */
/**
 * More > About names the running build (pocket-real-version, task 1.1): the
 * root package.json version and the short commit, stamped at build time.
 */
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import rootPackage from '../../../../../package.json';
import { installMatchMedia, renderWithQuery } from '../../test-utils';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { MoreScreen } from './MoreScreen';

afterEach(cleanup);

/** The About section's Version value, as the user reads it. */
function versionRow(): string {
  const about = screen.getByRole('heading', { name: 'About' }).closest('section');
  if (!about) throw new Error('no About section');
  const term = within(about).getByText('Version');
  return term.nextElementSibling?.textContent ?? '';
}

describe('More > About: build version (pocket-real-version)', () => {
  it('shows the root package version and the build commit, never 0.0.0', () => {
    installMatchMedia(false);
    renderWithQuery(
      <ThemeProvider>
        <MoreScreen status={{ kind: 'saved' }} />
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
        <MoreScreen status={{ kind: 'saved' }} />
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

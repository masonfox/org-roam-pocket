/** @vitest-environment jsdom */
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installMatchMedia, type FakeDarkQuery } from '../test-utils';
import { THEME_STORAGE_KEY } from './theme';
import { ThemeProvider } from './ThemeProvider';
import { ThemeSwitcher } from './ThemeSwitcher';

let mq: FakeDarkQuery;
const html = () => document.documentElement.getAttribute('data-theme');

function renderSwitcher() {
  return render(
    <ThemeProvider>
      <ThemeSwitcher />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  mq = installMatchMedia(false);
});

afterEach(() => {
  cleanup();
  mq.restore();
});

describe('ThemeSwitcher', () => {
  it('offers System, Light, Sepia and Dark, with System selected by default', () => {
    renderSwitcher();
    const group = screen.getByRole('group', { name: 'Theme' });
    const radios = screen.getAllByRole('radio');
    expect(group).toBeTruthy();
    expect(radios.map((r) => r.closest('label')?.textContent)).toEqual([
      'System',
      'Light',
      'Sepia',
      'Dark',
    ]);
    expect((screen.getByRole('radio', { name: 'System' }) as HTMLInputElement).checked).toBe(true);
    expect(html()).toBe('light');
  });

  it('applies Sepia immediately and remembers it across a restart', async () => {
    const user = userEvent.setup();
    const { unmount } = renderSwitcher();
    await user.click(screen.getByRole('radio', { name: 'Sepia' }));
    expect(html()).toBe('sepia');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('sepia');

    unmount();
    document.documentElement.removeAttribute('data-theme');
    renderSwitcher();
    expect((screen.getByRole('radio', { name: 'Sepia' }) as HTMLInputElement).checked).toBe(true);
    expect(html()).toBe('sepia');
  });

  it('System follows the OS switching to dark and back, and never picks Sepia', () => {
    renderSwitcher();
    expect(html()).toBe('light');
    act(() => mq.setDark(true));
    expect(html()).toBe('dark');
    act(() => mq.setDark(false));
    expect(html()).toBe('light');
  });

  it('an explicit theme ignores OS changes', async () => {
    const user = userEvent.setup();
    renderSwitcher();
    await user.click(screen.getByRole('radio', { name: 'Light' }));
    act(() => mq.setDark(true));
    expect(html()).toBe('light');
    await user.click(screen.getByRole('radio', { name: 'System' }));
    expect(html()).toBe('dark');
  });

  it('can be operated by keyboard', async () => {
    const user = userEvent.setup();
    renderSwitcher();
    screen.getByRole('radio', { name: 'System' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(html()).toBe('light');
    await user.keyboard('{ArrowRight}');
    expect(html()).toBe('sepia');
  });
});

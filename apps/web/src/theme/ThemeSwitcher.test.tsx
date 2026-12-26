/** @vitest-environment jsdom */
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installMatchMedia, type FakeDarkQuery } from '../test-utils';
import { APPEARANCE_KEY, FAMILY_KEY, LEGACY_THEME_KEY } from './theme';
import { ThemeProvider } from './ThemeProvider';
import { ThemeSwitcher } from './ThemeSwitcher';

let mq: FakeDarkQuery;
const html = () => document.documentElement.getAttribute('data-theme');
const radio = (name: string) => screen.getByRole('radio', { name }) as HTMLInputElement;
const preview = (family: string) => screen.getByTestId(`tile-preview-${family}`);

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

describe('ThemeSwitcher: Appearance', () => {
  it('offers System, Light and Dark, with System selected by default', () => {
    renderSwitcher();
    const group = screen.getByRole('group', { name: 'Appearance' });
    const labels = within(group)
      .getAllByRole('radio')
      .map((r) => r.closest('label')?.textContent);
    expect(labels).toEqual(['System', 'Light', 'Dark']);
    expect(radio('System').checked).toBe(true);
    expect(html()).toBe('light');
  });

  it('System follows the OS switching to dark and back', () => {
    renderSwitcher();
    expect(html()).toBe('light');
    act(() => mq.setDark(true));
    expect(html()).toBe('dark');
    act(() => mq.setDark(false));
    expect(html()).toBe('light');
  });

  it('an explicit appearance ignores OS changes; going back to System follows the OS', async () => {
    const user = userEvent.setup();
    renderSwitcher();
    await user.click(radio('Light'));
    act(() => mq.setDark(true));
    expect(html()).toBe('light');
    await user.click(radio('System'));
    expect(html()).toBe('dark');
  });

  it('remembers Appearance across a restart', async () => {
    const user = userEvent.setup();
    const { unmount } = renderSwitcher();
    await user.click(radio('Dark'));
    expect(window.localStorage.getItem(APPEARANCE_KEY)).toBe('dark');
    unmount();
    document.documentElement.removeAttribute('data-theme');
    renderSwitcher();
    expect(radio('Dark').checked).toBe(true);
    expect(html()).toBe('dark');
  });

  it('can be operated by keyboard', async () => {
    const user = userEvent.setup();
    renderSwitcher();
    radio('System').focus();
    await user.keyboard('{ArrowRight}');
    expect(html()).toBe('light');
    await user.keyboard('{ArrowRight}');
    expect(html()).toBe('dark');
  });
});

describe('ThemeSwitcher: theme family tiles', () => {
  it('is one radio group named Theme: Pocket, Sepia (light only), then every themed family, OLED (dark only) last', () => {
    renderSwitcher();
    const group = screen.getByRole('radiogroup', { name: 'Theme' });
    const names = within(group)
      .getAllByRole('radio')
      .map((r) => r.getAttribute('aria-label'));
    expect(names).toEqual([
      'Pocket',
      'Sepia (light only)',
      'Gruvbox',
      'GitHub',
      'Catppuccin',
      'Nord',
      'Solarized',
      'Tokyo Night',
      'Rosé Pine',
      'Everforest',
      'Modus',
      'Flexoki',
      'Kanagawa',
      'Material',
      'Dracula',
      'OLED (dark only)',
    ]);
    expect(radio('Pocket').checked).toBe(true);
    expect(radio('Sepia (light only)').checked).toBe(false);
  });

  it('positions Modus as the high-contrast choice, and no other tile carries a caption', () => {
    renderSwitcher();
    const modus = radio('Modus');
    const caption = document.getElementById(modus.getAttribute('aria-describedby') ?? '');
    expect(caption?.textContent).toBe('High contrast');
    expect(radio('Gruvbox').hasAttribute('aria-describedby')).toBe(false);
    expect(document.querySelectorAll('[id^="theme-caption-"]')).toHaveLength(1);
  });

  it('applies Sepia immediately and remembers it across a restart', async () => {
    const user = userEvent.setup();
    const { unmount } = renderSwitcher();
    await user.click(radio('Sepia (light only)'));
    expect(html()).toBe('sepia');
    expect(window.localStorage.getItem(FAMILY_KEY)).toBe('sepia');

    unmount();
    document.documentElement.removeAttribute('data-theme');
    renderSwitcher();
    expect(radio('Sepia (light only)').checked).toBe(true);
    expect(html()).toBe('sepia');
  });

  it('marks the selected tile with a checkmark, not by color alone', async () => {
    const user = userEvent.setup();
    renderSwitcher();
    const tile = (name: string) => radio(name).closest('label') as HTMLElement;
    expect(tile('Pocket').querySelector('svg')).not.toBeNull();
    expect(tile('Sepia (light only)').querySelector('svg')).toBeNull();
    await user.click(radio('Sepia (light only)'));
    expect(tile('Sepia (light only)').querySelector('svg')).not.toBeNull();
    expect(tile('Pocket').querySelector('svg')).toBeNull();
  });

  it('previews follow Appearance: Light shows light halves, Dark shows Dark for both tiles', async () => {
    const user = userEvent.setup();
    renderSwitcher();
    await user.click(radio('Light'));
    expect(preview('pocket').getAttribute('data-theme')).toBe('light');
    expect(preview('sepia').getAttribute('data-theme')).toBe('sepia');
    await user.click(radio('Dark'));
    expect(preview('pocket').getAttribute('data-theme')).toBe('dark');
    expect(preview('sepia').getAttribute('data-theme')).toBe('dark');
  });

  it('previews follow the OS while Appearance is System', () => {
    renderSwitcher();
    expect(preview('sepia').getAttribute('data-theme')).toBe('sepia');
    act(() => mq.setDark(true));
    expect(preview('pocket').getAttribute('data-theme')).toBe('dark');
    expect(preview('sepia').getAttribute('data-theme')).toBe('dark');
  });

  it('Sepia with Dark in effect shows pocket Dark on the page', async () => {
    const user = userEvent.setup();
    renderSwitcher();
    await user.click(radio('Sepia (light only)'));
    await user.click(radio('Dark'));
    expect(html()).toBe('dark');
    await user.click(radio('Light'));
    expect(html()).toBe('sepia');
  });

  it('OLED with Light in effect shows pocket Light on the page and in its tile', async () => {
    const user = userEvent.setup();
    const { unmount } = renderSwitcher();
    await user.click(radio('OLED (dark only)'));
    await user.click(radio('Dark'));
    expect(html()).toBe('oled-dark');
    expect(preview('oled').getAttribute('data-theme')).toBe('oled-dark');
    await user.click(radio('Light'));
    expect(html()).toBe('light');
    expect(preview('oled').getAttribute('data-theme')).toBe('light');
    unmount();
    renderSwitcher();
    expect(radio('OLED (dark only)').checked).toBe(true);
    expect(html()).toBe('light');
  });

  it('arrow keys move through the tiles like a native radio group', async () => {
    const user = userEvent.setup();
    renderSwitcher();
    radio('Pocket').focus();
    await user.keyboard('{ArrowRight}');
    expect(radio('Sepia (light only)').checked).toBe(true);
    expect(html()).toBe('sepia');
    await user.keyboard('{ArrowLeft}');
    expect(radio('Pocket').checked).toBe(true);
    expect(html()).toBe('light');
  });

  it('every tile hit area is at least 44px tall', () => {
    renderSwitcher();
    for (const name of ['Pocket', 'Sepia (light only)']) {
      expect(radio(name).closest('label')?.className).toContain('min-h-11');
    }
  });
});

describe('ThemeProvider: legacy migration on first mount', () => {
  const cases: [string, { appearance: string; family: string; theme: string }][] = [
    ['light', { appearance: 'light', family: 'pocket', theme: 'light' }],
    ['dark', { appearance: 'dark', family: 'pocket', theme: 'dark' }],
    ['sepia', { appearance: 'light', family: 'sepia', theme: 'sepia' }],
  ];

  it.each(cases)(
    'legacy %s is saved under the new keys and the old key is left alone',
    (legacy, want) => {
      window.localStorage.setItem(LEGACY_THEME_KEY, legacy);
      renderSwitcher();
      expect(html()).toBe(want.theme);
      expect(window.localStorage.getItem(APPEARANCE_KEY)).toBe(want.appearance);
      expect(window.localStorage.getItem(FAMILY_KEY)).toBe(want.family);
      expect(window.localStorage.getItem(LEGACY_THEME_KEY)).toBe(legacy);
    },
  );

  it('legacy system and unknown values write nothing', () => {
    for (const legacy of ['system', 'neon']) {
      window.localStorage.clear();
      window.localStorage.setItem(LEGACY_THEME_KEY, legacy);
      const { unmount } = renderSwitcher();
      expect(window.localStorage.getItem(APPEARANCE_KEY)).toBeNull();
      expect(window.localStorage.getItem(FAMILY_KEY)).toBeNull();
      unmount();
    }
  });

  it('a migrated Sepia user stays Sepia when the OS goes dark', () => {
    window.localStorage.setItem(LEGACY_THEME_KEY, 'sepia');
    renderSwitcher();
    act(() => mq.setDark(true));
    expect(html()).toBe('sepia');
  });

  it('new keys win over the legacy key', () => {
    window.localStorage.setItem(LEGACY_THEME_KEY, 'sepia');
    window.localStorage.setItem(APPEARANCE_KEY, 'dark');
    window.localStorage.setItem(FAMILY_KEY, 'pocket');
    renderSwitcher();
    expect(html()).toBe('dark');
  });

  it('works with storage that throws: Pocket + System, no crash', async () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('denied');
      },
    });
    try {
      const user = userEvent.setup();
      renderSwitcher();
      expect(html()).toBe('light');
      await user.click(radio('Sepia (light only)'));
      expect(html()).toBe('sepia');
    } finally {
      if (original) Object.defineProperty(window, 'localStorage', original);
    }
  });
});

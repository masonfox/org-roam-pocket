/** @vitest-environment jsdom */
/**
 * Quick Add's dock is lifted by Today itself, as the field takes the focus,
 * not by the toolbar's lazy chunk: a dock that moves when the chunk arrives
 * takes Add from under a finger. Here the toolbar renders nothing, standing
 * for a chunk that has not arrived. (Real chunk: e2e/composer-toolbar.spec.ts.)
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { appReady } from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';

vi.mock('./ComposerToolbar', () => ({ default: () => null }));

let style: HTMLStyleElement;

beforeEach(() => {
  window.location.hash = '';
  window.localStorage.clear();
  window.matchMedia = ((query: string) => ({
    matches: query.includes('coarse'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  // The dock is pinned by a Tailwind class jsdom has no sheet for.
  style = document.createElement('style');
  style.textContent = '[data-composer-dock] { position: fixed; }';
  document.head.append(style);
});
afterEach(() => {
  cleanup();
  style.remove();
});

describe('Today: Quick Add dock before the toolbar is there', () => {
  it('is already on the bar as soon as the field has the focus', async () => {
    render(
      <ThemeProvider>
        <App />
      </ThemeProvider>,
    );
    await appReady();
    const dock = document.querySelector('[data-composer-dock]') as HTMLElement;
    expect(dock.style.bottom).toBe('');
    act(() => screen.getByRole('textbox', { name: 'New topic for today' }).focus());
    // No real keyboard: on the bar, which itself rests on the tab bar.
    expect(dock.style.bottom).toBe(
      'calc(var(--tabbar-height) + env(safe-area-inset-bottom) + 53px)',
    );
  });
});

/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { installMatchMedia, type FakeDarkQuery } from '../test-utils';
import { PREPAINT_SCRIPT } from './prepaint';
import { THEME_SETTINGS, THEME_STORAGE_KEY, resolveTheme } from './theme';

let mq: FakeDarkQuery | undefined;

function runPrepaint(saved: string | null, osDark: boolean): string | null {
  document.documentElement.removeAttribute('data-theme');
  window.localStorage.clear();
  if (saved !== null) window.localStorage.setItem(THEME_STORAGE_KEY, saved);
  mq?.restore();
  mq = installMatchMedia(osDark);
  // Run exactly the text that is inlined into <head>.
  new Function(PREPAINT_SCRIPT)();
  return document.documentElement.getAttribute('data-theme');
}

afterEach(() => {
  mq?.restore();
  mq = undefined;
});

describe('pre-paint theme script (no flash on load)', () => {
  it('applies a saved theme before the app loads', () => {
    expect(runPrepaint('sepia', false)).toBe('sepia');
    expect(runPrepaint('dark', false)).toBe('dark');
    expect(runPrepaint('light', true)).toBe('light');
  });

  it('agrees with resolveTheme for every setting and OS appearance', () => {
    for (const s of THEME_SETTINGS) {
      for (const dark of [true, false]) {
        expect(runPrepaint(s, dark)).toBe(resolveTheme(s, dark));
      }
    }
  });

  it('treats a missing or unknown value as System (never Sepia)', () => {
    expect(runPrepaint(null, true)).toBe('dark');
    expect(runPrepaint(null, false)).toBe('light');
    expect(runPrepaint('bogus', false)).toBe('light');
  });
});

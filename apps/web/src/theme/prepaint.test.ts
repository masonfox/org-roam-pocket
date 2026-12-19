/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { installMatchMedia, type FakeDarkQuery } from '../test-utils';
import { THEMES } from '../styles/themes.generated';
import { PREPAINT_SCRIPT, THEME_COLOR_SELECTOR } from './prepaint';
import { THEME_SETTINGS, THEME_STORAGE_KEY, applyTheme, resolveTheme } from './theme';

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

describe('theme-color meta (browser chrome follows the theme)', () => {
  const meta = () => document.head.querySelector(THEME_COLOR_SELECTOR);

  afterEach(() => {
    meta()?.remove();
  });

  function addMeta(content = 'initial') {
    const el = document.createElement('meta');
    el.setAttribute('name', 'theme-color');
    el.setAttribute('content', content);
    document.head.append(el);
  }

  it('is set from the registry for every theme when the element already exists', () => {
    for (const theme of ['light', 'sepia', 'dark'] as const) {
      meta()?.remove();
      addMeta();
      expect(runPrepaint(theme, false)).toBe(theme);
      expect(meta()?.getAttribute('content')).toBe(THEMES[theme]?.surface);
    }
  });

  it('is set once the parser reaches the element, before anything can paint', async () => {
    expect(meta()).toBeNull();
    runPrepaint('dark', false);
    addMeta('#ffffff-placeholder');
    await Promise.resolve(); // MutationObserver callbacks are microtasks
    expect(meta()?.getAttribute('content')).toBe(THEMES.dark?.surface);
  });

  it('follows OS dark when nothing is saved', () => {
    addMeta();
    runPrepaint(null, true);
    expect(meta()?.getAttribute('content')).toBe(THEMES.dark?.surface);
  });

  it('is kept in sync by applyTheme with the registry surface of each theme', () => {
    addMeta();
    for (const theme of ['sepia', 'dark', 'light'] as const) {
      applyTheme(document.documentElement, theme);
      expect(document.documentElement.getAttribute('data-theme')).toBe(theme);
      expect(meta()?.getAttribute('content')).toBe(THEMES[theme]?.surface);
    }
  });

  it('applyTheme without a meta element only sets data-theme', () => {
    applyTheme(document.documentElement, 'sepia');
    expect(document.documentElement.getAttribute('data-theme')).toBe('sepia');
    expect(document.head.querySelectorAll(THEME_COLOR_SELECTOR)).toHaveLength(0);
  });
});

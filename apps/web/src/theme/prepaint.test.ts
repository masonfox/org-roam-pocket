/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { installMatchMedia, type FakeDarkQuery } from '../test-utils';
import { FAMILIES, THEMES } from '../styles/themes.generated';
import {
  APPEARANCE_KEY,
  FAMILY_KEY,
  LEGACY_THEME_KEY,
  PREPAINT_SCRIPT,
  THEME_COLOR_SELECTOR,
} from './prepaint';
import { APPEARANCES, applyTheme, readPrefs, resolveTheme } from './theme';

let mq: FakeDarkQuery | undefined;

type Saved = Record<string, string>;

function runPrepaint(saved: Saved, osDark: boolean): string | null {
  document.documentElement.removeAttribute('data-theme');
  window.localStorage.clear();
  for (const [key, value] of Object.entries(saved)) window.localStorage.setItem(key, value);
  mq?.restore();
  mq = installMatchMedia(osDark);
  // Run exactly the text that is inlined into <head>.
  new Function(PREPAINT_SCRIPT)();
  return document.documentElement.getAttribute('data-theme');
}

afterEach(() => {
  mq?.restore();
  mq = undefined;
  window.localStorage.clear();
});

describe('pre-paint theme script (no flash on load)', () => {
  it('applies a saved theme before the app loads', () => {
    expect(runPrepaint({ [APPEARANCE_KEY]: 'light', [FAMILY_KEY]: 'sepia' }, false)).toBe('sepia');
    expect(runPrepaint({ [APPEARANCE_KEY]: 'dark', [FAMILY_KEY]: 'pocket' }, false)).toBe('dark');
    expect(runPrepaint({ [APPEARANCE_KEY]: 'light', [FAMILY_KEY]: 'pocket' }, true)).toBe('light');
  });

  it('agrees with resolveTheme for every family x appearance x OS appearance', () => {
    for (const f of FAMILIES) {
      for (const a of APPEARANCES) {
        for (const dark of [true, false]) {
          expect(runPrepaint({ [APPEARANCE_KEY]: a, [FAMILY_KEY]: f.id }, dark)).toBe(
            resolveTheme(a, f.id, dark),
          );
        }
      }
    }
  });

  it('System follows the OS at load; Sepia with System and a dark OS shows pocket Dark', () => {
    const sepiaSystem = { [APPEARANCE_KEY]: 'system', [FAMILY_KEY]: 'sepia' };
    expect(runPrepaint(sepiaSystem, false)).toBe('sepia');
    expect(runPrepaint(sepiaSystem, true)).toBe('dark');
  });

  it('Sepia with explicit Dark shows pocket Dark, with the OS either way', () => {
    const saved = { [APPEARANCE_KEY]: 'dark', [FAMILY_KEY]: 'sepia' };
    expect(runPrepaint(saved, false)).toBe('dark');
    expect(runPrepaint(saved, true)).toBe('dark');
  });

  it('OLED paints pocket Light whenever Light is in effect, and oled-dark otherwise', () => {
    const oled = (a: string) => ({ [APPEARANCE_KEY]: a, [FAMILY_KEY]: 'oled' });
    expect(runPrepaint(oled('light'), true)).toBe('light');
    expect(runPrepaint(oled('system'), false)).toBe('light');
    expect(runPrepaint(oled('system'), true)).toBe('oled-dark');
    expect(runPrepaint(oled('dark'), false)).toBe('oled-dark');
  });

  it('treats nothing saved as Pocket + System', () => {
    expect(runPrepaint({}, true)).toBe('dark');
    expect(runPrepaint({}, false)).toBe('light');
  });

  it('bad stored values fall back per key, like readPrefs', () => {
    const cases: Saved[] = [
      { [APPEARANCE_KEY]: 'sepia', [FAMILY_KEY]: 'sepia' },
      { [APPEARANCE_KEY]: 'dark', [FAMILY_KEY]: 'neon' },
      { [APPEARANCE_KEY]: 'dark', [FAMILY_KEY]: 'constructor' },
      { [APPEARANCE_KEY]: 'dark', [FAMILY_KEY]: '__proto__' },
      { [APPEARANCE_KEY]: '', [FAMILY_KEY]: '' },
      { [FAMILY_KEY]: 'sepia' },
      { [APPEARANCE_KEY]: 'bogus' },
    ];
    for (const saved of cases) {
      for (const dark of [true, false]) {
        const got = runPrepaint(saved, dark);
        const prefs = readPrefs(window.localStorage);
        expect(got, JSON.stringify(saved)).toBe(resolveTheme(prefs.appearance, prefs.family, dark));
      }
    }
  });

  describe('legacy orp-theme migration (in memory, a pure read)', () => {
    const table: [string, boolean, string][] = [
      ['light', false, 'light'],
      ['light', true, 'light'],
      ['dark', false, 'dark'],
      ['dark', true, 'dark'],
      ['sepia', false, 'sepia'],
      ['sepia', true, 'sepia'],
      ['system', false, 'light'],
      ['system', true, 'dark'],
      ['bogus', false, 'light'],
      ['bogus', true, 'dark'],
    ];
    it.each(table)('legacy %s with OS dark=%s paints %s', (legacy, dark, expected) => {
      expect(runPrepaint({ [LEGACY_THEME_KEY]: legacy }, dark)).toBe(expected);
    });

    it('agrees with readPrefs + resolveTheme for every legacy value', () => {
      for (const legacy of ['light', 'sepia', 'dark', 'system', 'bogus', '']) {
        for (const dark of [true, false]) {
          const got = runPrepaint({ [LEGACY_THEME_KEY]: legacy }, dark);
          const prefs = readPrefs(window.localStorage);
          expect(got).toBe(resolveTheme(prefs.appearance, prefs.family, dark));
        }
      }
    });

    it('writes nothing', () => {
      runPrepaint({ [LEGACY_THEME_KEY]: 'sepia' }, false);
      expect(window.localStorage.getItem(APPEARANCE_KEY)).toBeNull();
      expect(window.localStorage.getItem(FAMILY_KEY)).toBeNull();
      expect(window.localStorage.length).toBe(1);
    });

    it('new keys win over the legacy key', () => {
      expect(
        runPrepaint(
          { [APPEARANCE_KEY]: 'dark', [FAMILY_KEY]: 'pocket', [LEGACY_THEME_KEY]: 'sepia' },
          false,
        ),
      ).toBe('dark');
    });
  });

  it('survives storage that throws: Pocket + System, following the OS', () => {
    document.documentElement.removeAttribute('data-theme');
    mq?.restore();
    mq = installMatchMedia(true);
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('denied');
      },
    });
    try {
      new Function(PREPAINT_SCRIPT)();
    } finally {
      if (original) Object.defineProperty(window, 'localStorage', original);
    }
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('is plain ES5 (no arrow functions, let/const or template literals)', () => {
    expect(PREPAINT_SCRIPT).not.toMatch(/=>|\blet\b|\bconst\b|`/);
  });
});

describe('theme-color meta (browser chrome follows the theme)', () => {
  const meta = () => document.head.querySelector(THEME_COLOR_SELECTOR);
  const sepiaLight = { [APPEARANCE_KEY]: 'light', [FAMILY_KEY]: 'sepia' };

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
    const cases: [Saved, string][] = [
      [{ [APPEARANCE_KEY]: 'light', [FAMILY_KEY]: 'pocket' }, 'light'],
      [sepiaLight, 'sepia'],
      [{ [APPEARANCE_KEY]: 'dark', [FAMILY_KEY]: 'pocket' }, 'dark'],
    ];
    for (const [saved, theme] of cases) {
      meta()?.remove();
      addMeta();
      expect(runPrepaint(saved, false)).toBe(theme);
      expect(meta()?.getAttribute('content')).toBe(THEMES[theme]?.surface);
    }
  });

  it('is set once the parser reaches the element, before anything can paint', async () => {
    expect(meta()).toBeNull();
    runPrepaint({ [APPEARANCE_KEY]: 'dark', [FAMILY_KEY]: 'pocket' }, false);
    addMeta('#ffffff-placeholder');
    await Promise.resolve(); // MutationObserver callbacks are microtasks
    expect(meta()?.getAttribute('content')).toBe(THEMES.dark?.surface);
  });

  it('follows OS dark when nothing is saved, and Sepia + System + dark OS shows Dark chrome', () => {
    addMeta();
    runPrepaint({}, true);
    expect(meta()?.getAttribute('content')).toBe(THEMES.dark?.surface);
    runPrepaint({ [APPEARANCE_KEY]: 'system', [FAMILY_KEY]: 'sepia' }, true);
    expect(meta()?.getAttribute('content')).toBe(THEMES.dark?.surface);
  });

  it('is kept in sync by applyTheme with the registry surface of each theme', () => {
    addMeta();
    for (const theme of ['sepia', 'dark', 'light']) {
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

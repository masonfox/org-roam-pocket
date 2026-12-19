/**
 * Theme setting (theming-and-tokens spec, "Theme setting"; design D10).
 *
 * The setting is one of System, Light, Sepia or Dark and is remembered on the
 * device. System follows the OS appearance and resolves to Light or Dark only:
 * it never picks Sepia (proposal Open Question 3, taken at its recommendation).
 * The resolved theme is written to `data-theme` on `<html>`, which selects the
 * token block in `styles/tokens.css`.
 */

import { THEMES } from '../styles/themes.generated';
import { DARK_QUERY, THEME_COLOR_SELECTOR, THEME_STORAGE_KEY } from './prepaint';

export { DARK_QUERY, THEME_STORAGE_KEY };

export const THEME_SETTINGS = ['system', 'light', 'sepia', 'dark'] as const;
export type ThemeSetting = (typeof THEME_SETTINGS)[number];
export type Theme = Exclude<ThemeSetting, 'system'>;

export const THEME_LABELS: Record<ThemeSetting, string> = {
  system: 'System',
  light: 'Light',
  sepia: 'Sepia',
  dark: 'Dark',
};

export function isThemeSetting(value: unknown): value is ThemeSetting {
  return typeof value === 'string' && (THEME_SETTINGS as readonly string[]).includes(value);
}

/** System resolves to Dark when the OS prefers dark, otherwise Light; never Sepia. */
export function resolveTheme(setting: ThemeSetting, prefersDark: boolean): Theme {
  if (setting === 'system') return prefersDark ? 'dark' : 'light';
  return setting;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** The saved setting, or System when nothing (or something unknown) is saved. */
export function readSetting(storage: StorageLike | undefined): ThemeSetting {
  try {
    const saved = storage?.getItem(THEME_STORAGE_KEY);
    return isThemeSetting(saved) ? saved : 'system';
  } catch {
    // Storage can throw (private mode, disabled storage): fall back to System.
    return 'system';
  }
}

export function writeSetting(storage: StorageLike | undefined, setting: ThemeSetting): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, setting);
  } catch {
    // Not persisted; the setting still applies for this session.
  }
}

/**
 * Writes the resolved theme to `data-theme` and keeps the one `theme-color`
 * meta on that theme's surface (browser chrome follows the theme, design D6).
 */
export function applyTheme(root: HTMLElement, theme: Theme): void {
  if (root.getAttribute('data-theme') !== theme) root.setAttribute('data-theme', theme);
  const surface = THEMES[theme]?.surface;
  const meta = root.ownerDocument.querySelector(THEME_COLOR_SELECTOR);
  if (surface && meta && meta.getAttribute('content') !== surface) {
    meta.setAttribute('content', surface);
  }
}

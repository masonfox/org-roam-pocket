/**
 * Theme settings (theming-and-tokens spec, "Theme setting"; design D3).
 *
 * Two independent choices, each remembered on the device: Appearance (System,
 * Light or Dark) and the theme family (Pocket, Sepia, ...). They resolve to one
 * theme id, written to `data-theme` on `<html>`, which selects the token block
 * in `styles/tokens.css` or `styles/themes.generated.css`:
 *
 *     half  = appearance === 'system' ? (prefersDark ? 'dark' : 'light') : appearance
 *     theme = family.halves[half] ?? pocket's half
 *
 * Sepia is light only, so with Dark in effect it shows pocket Dark; OLED is
 * dark only, so with Light in effect it shows pocket Light. The legacy single `orp-theme` key migrates once, while
 * neither new key exists.
 */

import { DEFAULT_FAMILY, FAMILIES, THEMES, type Half } from '../styles/themes.generated';
import {
  APPEARANCE_KEY,
  DARK_QUERY,
  FAMILY_KEY,
  LEGACY_THEME_KEY,
  THEME_COLOR_SELECTOR,
} from './prepaint';

export { APPEARANCE_KEY, DARK_QUERY, FAMILY_KEY, LEGACY_THEME_KEY };

export const APPEARANCES = ['system', 'light', 'dark'] as const;
export type Appearance = (typeof APPEARANCES)[number];
/** A registered family id (`pocket`, `sepia`, ...). */
export type FamilyId = string;

export const APPEARANCE_LABELS: Record<Appearance, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};

export const DEFAULT_APPEARANCE: Appearance = 'system';

export function isAppearance(value: unknown): value is Appearance {
  return typeof value === 'string' && (APPEARANCES as readonly string[]).includes(value);
}

export function isFamilyId(value: unknown): value is FamilyId {
  return typeof value === 'string' && FAMILIES.some((family) => family.id === value);
}

/** The half in effect: System follows the OS, otherwise the chosen one. */
export function resolveHalf(appearance: Appearance, prefersDark: boolean): Half {
  if (appearance === 'system') return prefersDark ? 'dark' : 'light';
  return appearance;
}

/**
 * The theme id for an appearance and family. An unknown family resolves to
 * Pocket; a family without that half (Sepia has no dark, OLED no light) falls
 * back to pocket's theme for that half, whose id is the half itself.
 */
export function resolveTheme(
  appearance: Appearance,
  family: FamilyId,
  prefersDark: boolean,
): string {
  const info =
    FAMILIES.find((f) => f.id === family) ?? FAMILIES.find((f) => f.id === DEFAULT_FAMILY);
  const half = resolveHalf(appearance, prefersDark);
  return info?.halves[half] ?? half;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export interface ThemePrefs {
  appearance: Appearance;
  family: FamilyId;
  /** True when the values came from the legacy key and the new keys are not saved yet. */
  migrated: boolean;
}

function defaults(): ThemePrefs {
  return { appearance: DEFAULT_APPEARANCE, family: DEFAULT_FAMILY, migrated: false };
}

/**
 * The saved settings. New keys win whenever either is present (a bad value
 * falls back to its default); only when neither exists is the legacy key read:
 * `light`/`dark` become Pocket plus that appearance, `sepia` becomes Sepia plus
 * Light (so it stays constant), anything else is the defaults. Never writes.
 */
export function readPrefs(storage: StorageLike | undefined): ThemePrefs {
  try {
    const appearance = storage?.getItem(APPEARANCE_KEY) ?? null;
    const family = storage?.getItem(FAMILY_KEY) ?? null;
    if (appearance === null && family === null) {
      const legacy = storage?.getItem(LEGACY_THEME_KEY);
      if (legacy === 'light' || legacy === 'dark') {
        return { appearance: legacy, family: 'pocket', migrated: true };
      }
      if (legacy === 'sepia') return { appearance: 'light', family: 'sepia', migrated: true };
      return defaults();
    }
    return {
      appearance: isAppearance(appearance) ? appearance : DEFAULT_APPEARANCE,
      family: isFamilyId(family) ? family : DEFAULT_FAMILY,
      migrated: false,
    };
  } catch {
    // Storage can throw (private mode, disabled storage): fall back to the defaults.
    return defaults();
  }
}

export function readAppearance(storage: StorageLike | undefined): Appearance {
  return readPrefs(storage).appearance;
}

export function readFamily(storage: StorageLike | undefined): FamilyId {
  return readPrefs(storage).family;
}

export function writeAppearance(storage: StorageLike | undefined, appearance: Appearance): void {
  try {
    storage?.setItem(APPEARANCE_KEY, appearance);
  } catch {
    // Not persisted; the setting still applies for this session.
  }
}

export function writeFamily(storage: StorageLike | undefined, family: FamilyId): void {
  try {
    storage?.setItem(FAMILY_KEY, family);
  } catch {
    // Not persisted; the setting still applies for this session.
  }
}

/**
 * Writes the resolved theme to `data-theme` and keeps the one `theme-color`
 * meta on that theme's surface (browser chrome follows the theme, design D6).
 */
export function applyTheme(root: HTMLElement, theme: string): void {
  if (root.getAttribute('data-theme') !== theme) root.setAttribute('data-theme', theme);
  const surface = THEMES[theme]?.surface;
  const meta = root.ownerDocument.querySelector(THEME_COLOR_SELECTOR);
  if (surface && meta && meta.getAttribute('content') !== surface) {
    meta.setAttribute('content', surface);
  }
}

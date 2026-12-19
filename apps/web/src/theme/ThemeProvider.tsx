import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  DARK_QUERY,
  applyTheme,
  readPrefs,
  resolveTheme,
  writeAppearance,
  writeFamily,
  type Appearance,
  type FamilyId,
} from './theme';

interface ThemeContextValue {
  appearance: Appearance;
  family: FamilyId;
  /** The theme id in effect (`data-theme`). */
  theme: string;
  /** The theme a family would show under the current Appearance (tile previews). */
  previewTheme: (family: FamilyId) => string;
  setAppearance: (appearance: Appearance) => void;
  setFamily: (family: FamilyId) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function darkQuery(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
}

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Holds Appearance and the theme family, applies the resolved theme to `<html>`
 * immediately (no reload), follows OS appearance changes only while Appearance
 * is System, and saves a migrated legacy value under the new keys on first mount.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(() => readPrefs(storage()));
  const [appearance, setAppearanceState] = useState<Appearance>(initial.appearance);
  const [family, setFamilyState] = useState<FamilyId>(initial.family);
  const [prefersDark, setPrefersDark] = useState<boolean>(() => darkQuery()?.matches ?? false);

  useEffect(() => {
    // Migration: save once; the legacy key is left alone so a rollback still reads it.
    if (!initial.migrated) return;
    const store = storage();
    writeAppearance(store, initial.appearance);
    writeFamily(store, initial.family);
  }, [initial]);

  useEffect(() => {
    // Always tracked, so going back to System is current; only System reads it
    // (an explicit Light or Dark ignores the OS in `resolveTheme`).
    const mq = darkQuery();
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const theme = resolveTheme(appearance, family, prefersDark);

  useEffect(() => {
    applyTheme(document.documentElement, theme);
  }, [theme]);

  const setAppearance = useCallback((next: Appearance) => {
    writeAppearance(storage(), next);
    setAppearanceState(next);
  }, []);

  const setFamily = useCallback((next: FamilyId) => {
    writeFamily(storage(), next);
    setFamilyState(next);
  }, []);

  const previewTheme = useCallback(
    (id: FamilyId) => resolveTheme(appearance, id, prefersDark),
    [appearance, prefersDark],
  );

  const value = useMemo(
    () => ({ appearance, family, theme, previewTheme, setAppearance, setFamily }),
    [appearance, family, theme, previewTheme, setAppearance, setFamily],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}

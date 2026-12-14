import { describe, expect, it } from 'vitest';
import {
  THEME_SETTINGS,
  readSetting,
  resolveTheme,
  writeSetting,
  THEME_STORAGE_KEY,
} from './theme';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}

describe('resolveTheme', () => {
  it('System follows the OS: dark when the OS prefers dark, light otherwise', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('System never resolves to Sepia', () => {
    for (const dark of [true, false]) expect(resolveTheme('system', dark)).not.toBe('sepia');
  });

  it('an explicit setting ignores the OS', () => {
    for (const dark of [true, false]) {
      expect(resolveTheme('light', dark)).toBe('light');
      expect(resolveTheme('sepia', dark)).toBe('sepia');
      expect(resolveTheme('dark', dark)).toBe('dark');
    }
  });
});

describe('readSetting / writeSetting', () => {
  it('defaults to System when nothing is saved or the value is unknown', () => {
    expect(readSetting(memoryStorage())).toBe('system');
    expect(readSetting(memoryStorage({ [THEME_STORAGE_KEY]: 'neon' }))).toBe('system');
    expect(readSetting(undefined)).toBe('system');
  });

  it('round-trips every setting', () => {
    for (const s of THEME_SETTINGS) {
      const store = memoryStorage();
      writeSetting(store, s);
      expect(readSetting(store)).toBe(s);
    }
  });

  it('survives storage that throws', () => {
    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readSetting(throwing)).toBe('system');
    expect(() => writeSetting(throwing, 'dark')).not.toThrow();
  });
});

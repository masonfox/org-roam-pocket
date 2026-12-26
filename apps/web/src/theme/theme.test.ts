import { describe, expect, it } from 'vitest';
import { FAMILIES, THEMES } from '../styles/themes.generated';
import {
  APPEARANCES,
  APPEARANCE_KEY,
  FAMILY_KEY,
  LEGACY_THEME_KEY,
  readAppearance,
  readFamily,
  readPrefs,
  resolveTheme,
  writeAppearance,
  writeFamily,
} from './theme';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}

const throwing = {
  getItem: () => {
    throw new Error('denied');
  },
  setItem: () => {
    throw new Error('denied');
  },
};

describe('resolveTheme (family x appearance x OS)', () => {
  it('System follows the OS: the family dark half when the OS prefers dark, else light', () => {
    expect(resolveTheme('system', 'pocket', true)).toBe('dark');
    expect(resolveTheme('system', 'pocket', false)).toBe('light');
    expect(resolveTheme('system', 'sepia', false)).toBe('sepia');
  });

  it('an explicit appearance ignores the OS', () => {
    for (const dark of [true, false]) {
      expect(resolveTheme('light', 'pocket', dark)).toBe('light');
      expect(resolveTheme('dark', 'pocket', dark)).toBe('dark');
      expect(resolveTheme('light', 'sepia', dark)).toBe('sepia');
    }
  });

  it('Sepia is light only: with Dark in effect (chosen or from the OS) it shows pocket Dark', () => {
    expect(resolveTheme('dark', 'sepia', false)).toBe('dark');
    expect(resolveTheme('dark', 'sepia', true)).toBe('dark');
    expect(resolveTheme('system', 'sepia', true)).toBe('dark');
  });

  it('OLED is dark only: with Light in effect (chosen or from the OS) it shows pocket Light', () => {
    expect(resolveTheme('light', 'oled', true)).toBe('light');
    expect(resolveTheme('system', 'oled', false)).toBe('light');
    expect(resolveTheme('system', 'oled', true)).toBe('oled-dark');
    expect(resolveTheme('dark', 'oled', false)).toBe('oled-dark');
  });

  it('an unknown family resolves to Pocket', () => {
    expect(resolveTheme('light', 'neon', false)).toBe('light');
    expect(resolveTheme('dark', 'neon', false)).toBe('dark');
  });

  it('every registered family x appearance x OS lands on a registered theme', () => {
    for (const f of FAMILIES) {
      for (const a of APPEARANCES) {
        for (const dark of [true, false]) {
          expect(Object.keys(THEMES)).toContain(resolveTheme(a, f.id, dark));
        }
      }
    }
  });
});

describe('readPrefs: defaults, new keys and bad values', () => {
  it('defaults to Pocket and System when nothing is saved', () => {
    expect(readPrefs(memoryStorage())).toEqual({
      appearance: 'system',
      family: 'pocket',
      migrated: false,
    });
    expect(readPrefs(undefined)).toEqual({
      appearance: 'system',
      family: 'pocket',
      migrated: false,
    });
  });

  it('reads both new keys', () => {
    const store = memoryStorage({ [APPEARANCE_KEY]: 'dark', [FAMILY_KEY]: 'sepia' });
    expect(readPrefs(store)).toEqual({ appearance: 'dark', family: 'sepia', migrated: false });
    expect(readAppearance(store)).toBe('dark');
    expect(readFamily(store)).toBe('sepia');
  });

  it('a bad stored value falls back to its default, the other key still applies', () => {
    expect(readPrefs(memoryStorage({ [APPEARANCE_KEY]: 'sepia', [FAMILY_KEY]: 'sepia' }))).toEqual({
      appearance: 'system',
      family: 'sepia',
      migrated: false,
    });
    expect(readPrefs(memoryStorage({ [APPEARANCE_KEY]: 'dark', [FAMILY_KEY]: 'neon' }))).toEqual({
      appearance: 'dark',
      family: 'pocket',
      migrated: false,
    });
    // Inherited object keys are not families.
    expect(readFamily(memoryStorage({ [FAMILY_KEY]: 'constructor' }))).toBe('pocket');
    expect(readFamily(memoryStorage({ [FAMILY_KEY]: '__proto__' }))).toBe('pocket');
  });

  it('a single present new key is enough: the legacy key is then ignored', () => {
    expect(
      readPrefs(memoryStorage({ [APPEARANCE_KEY]: 'light', [LEGACY_THEME_KEY]: 'dark' })),
    ).toEqual({
      appearance: 'light',
      family: 'pocket',
      migrated: false,
    });
    expect(
      readPrefs(memoryStorage({ [FAMILY_KEY]: 'pocket', [LEGACY_THEME_KEY]: 'sepia' })),
    ).toEqual({
      appearance: 'system',
      family: 'pocket',
      migrated: false,
    });
  });

  it('survives storage that throws', () => {
    expect(readPrefs(throwing)).toEqual({
      appearance: 'system',
      family: 'pocket',
      migrated: false,
    });
    expect(() => writeAppearance(throwing, 'dark')).not.toThrow();
    expect(() => writeFamily(throwing, 'sepia')).not.toThrow();
  });

  it('round-trips every appearance and family', () => {
    for (const a of APPEARANCES) {
      const store = memoryStorage();
      writeAppearance(store, a);
      expect(readAppearance(store)).toBe(a);
    }
    for (const f of FAMILIES) {
      const store = memoryStorage();
      writeFamily(store, f.id);
      expect(readFamily(store)).toBe(f.id);
    }
  });
});

describe('legacy orp-theme migration (every old value)', () => {
  const cases: [string, { appearance: string; family: string; migrated: boolean }][] = [
    ['light', { appearance: 'light', family: 'pocket', migrated: true }],
    ['dark', { appearance: 'dark', family: 'pocket', migrated: true }],
    ['sepia', { appearance: 'light', family: 'sepia', migrated: true }],
    ['system', { appearance: 'system', family: 'pocket', migrated: false }],
    ['neon', { appearance: 'system', family: 'pocket', migrated: false }],
    ['', { appearance: 'system', family: 'pocket', migrated: false }],
  ];

  it.each(cases)('legacy %j migrates to %j', (legacy, expected) => {
    expect(readPrefs(memoryStorage({ [LEGACY_THEME_KEY]: legacy }))).toEqual(expected);
  });

  it('a migrated Sepia user stays constant Sepia, also at night (flag F4)', () => {
    const { appearance, family } = readPrefs(memoryStorage({ [LEGACY_THEME_KEY]: 'sepia' }));
    expect(resolveTheme(appearance, family, true)).toBe('sepia');
    expect(resolveTheme(appearance, family, false)).toBe('sepia');
  });

  it('migrated light and dark users keep the same theme as before', () => {
    for (const legacy of ['light', 'dark'] as const) {
      const { appearance, family } = readPrefs(memoryStorage({ [LEGACY_THEME_KEY]: legacy }));
      for (const osDark of [true, false]) {
        expect(resolveTheme(appearance, family, osDark)).toBe(legacy);
      }
    }
  });

  it('reading never writes: the legacy key and the absent new keys are left as they were', () => {
    const store = memoryStorage({ [LEGACY_THEME_KEY]: 'sepia' });
    readPrefs(store);
    expect([...store.data.keys()]).toEqual([LEGACY_THEME_KEY]);
  });
});

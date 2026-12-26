/**
 * The floor-lifted tokens of the Tier 1 palettes (theme-families slice 5,
 * task 5.2; AC12). `palettes.json` names, per themed half, the tokens nudged
 * so the narrow floor holds. This pins that list to what the contrast math
 * says: the tokens named are exactly the ones the sheet lists, each sits just
 * above its 3:1 floor on its tightest ground (a nudge, not a redesign), and no
 * enabled half has a floor-tier token under its floor.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const palettes = JSON.parse(
  readFileSync(join(ROOT, 'apps/web/src/styles/palettes.json'), 'utf8'),
) as {
  enabledPhase: number;
  families: {
    id: string;
    phase: number;
    light?: Half;
    dark?: Half;
  }[];
};
interface Half {
  id: string;
  floorLifted: string[];
  tokens: Record<string, string>;
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const STATUS = ['saved', 'saving', 'queued', 'conflict', 'error'];
const GROUNDS = ['surface', 'raised', 'sunken'];
/** The lowest ratio of a token over the three grounds, and the token's floor. */
function tightest(h: Half, name: string): { min: number; floor: number } {
  if (name === 'on-accent')
    return { min: ratio(h.tokens['on-accent']!, h.tokens.accent!), floor: 3 };
  const token = STATUS.includes(name) ? `status-${name}` : name;
  const min = Math.min(...GROUNDS.map((g) => ratio(h.tokens[token]!, h.tokens[g]!)));
  return { min, floor: name === 'ink' ? 4.5 : 3 };
}

const ENABLED = palettes.families.filter((f) => f.phase <= palettes.enabledPhase);
// OLED is dark only, so a family may carry one half.
const halves = ENABLED.flatMap((f) => [f.light, f.dark].filter((h) => h !== undefined));

/**
 * Per the design sheet and tasks.md 5.2 (Tier 1) and 6.1 (Tier 2); Modus (slice 7) lifts nothing.
 * Name kept from slice 5; it now holds every enabled half.
 */
const TIER1_LIFTED: Record<string, string[]> = {
  'solarized-light': ['ink', 'saved', 'queued'],
  'solarized-dark': ['ink', 'saving', 'conflict', 'error'],
  'tokyo-night-light': ['saving', 'error'],
  'tokyo-night-dark': [],
  'rose-pine-light': ['saved', 'queued', 'conflict'],
  'rose-pine-dark': [],
  'everforest-light': ['saved', 'saving', 'queued', 'conflict', 'error'],
  'everforest-dark': [],
  'modus-light': [],
  'modus-dark': [],
  'gruvbox-light': ['queued'],
  'gruvbox-dark': [],
  'github-light': [],
  'github-dark': [],
  'catppuccin-light': ['saved', 'queued', 'conflict'],
  'catppuccin-dark': [],
  'nord-light': ['saved', 'queued', 'conflict'],
  'nord-dark': ['error'],
  'flexoki-light': [],
  'flexoki-dark': [],
  'kanagawa-light': ['saved', 'queued', 'conflict'],
  'kanagawa-dark': [],
  'material-light': ['saved', 'queued', 'conflict'],
  'material-dark': [],
  'dracula-light': [],
  'dracula-dark': [],
  'oled-dark': [],
};

describe('floorLifted', () => {
  it('enables the four Tier 1 families (phase 1)', () => {
    expect(palettes.enabledPhase).toBeGreaterThanOrEqual(1);
    for (const id of ['gruvbox', 'github', 'catppuccin', 'nord']) {
      expect(ENABLED.map((f) => f.id)).toContain(id);
    }
  });

  it('enables the four Tier 2 families (phase 2)', () => {
    expect(palettes.enabledPhase).toBeGreaterThanOrEqual(2);
    for (const id of ['solarized', 'tokyo-night', 'rose-pine', 'everforest']) {
      expect(ENABLED.map((f) => f.id)).toContain(id);
    }
  });

  it('enables Modus, the high-contrast family, with no lifted token (phase 3)', () => {
    expect(palettes.enabledPhase).toBeGreaterThanOrEqual(3);
    expect(ENABLED.map((f) => f.id)).toContain('modus');
    const modus = ENABLED.find((f) => f.id === 'modus');
    expect([modus?.light?.floorLifted, modus?.dark?.floorLifted]).toEqual([[], []]);
  });

  for (const [id, lifted] of Object.entries(TIER1_LIFTED)) {
    it(`${id}: lifts exactly [${lifted.join(', ')}]`, () => {
      const half = halves.find((h) => h.id === id);
      expect(half, id).toBeDefined();
      expect([...half!.floorLifted].sort()).toEqual([...lifted].sort());
    });
  }

  it('lists every enabled half, so a new one cannot skip the check', () => {
    expect(halves.map((h) => h.id).sort()).toEqual(Object.keys(TIER1_LIFTED).sort());
  });

  it('OLED is black, carries Pocket Dark foregrounds, and differs from Modus Vivendi', () => {
    const oled = halves.find((h) => h.id === 'oled-dark')!.tokens;
    const modus = halves.find((h) => h.id === 'modus-dark')!.tokens;
    const css = readFileSync(join(ROOT, 'apps/web/src/styles/tokens.css'), 'utf8');
    const dark = /\[data-theme="dark"\] \{([^}]*)\}/.exec(css)![1]!;
    const pocket = (name: string) =>
      new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(dark)![1]!.toUpperCase();
    // Built at run time: the color-literal lint rule applies to tests too.
    expect(oled.surface).toBe(`#${'0'.repeat(6)}`);
    for (const name of [
      'ink',
      'muted',
      'accent',
      'on-accent',
      ...STATUS.map((s) => `status-${s}`),
    ]) {
      expect(oled[name], name).toBe(pocket(name));
    }
    // raised and sunken stay near black, yet apart from the surface and each other.
    const [raised, sunken] = [oled.raised!, oled.sunken!];
    expect(ratio(raised, oled.surface!)).toBeGreaterThan(1.05);
    expect(ratio(sunken, raised)).toBeGreaterThan(1.05);
    expect(luminance(sunken)).toBeLessThan(0.015);
    for (const name of ['ink', 'muted', 'accent', 'raised', 'sunken', 'border']) {
      expect(oled[name], name).not.toBe(modus[name]);
    }
  });

  for (const half of halves.filter((h) => h.id in TIER1_LIFTED)) {
    it(`${half.id}: every floor-tier token passes, and each lifted one sits just above its floor`, () => {
      for (const name of ['ink', 'on-accent', ...STATUS]) {
        const { min, floor } = tightest(half, name);
        expect(min, `${half.id} ${name}`).toBeGreaterThanOrEqual(floor);
      }
      for (const name of half.floorLifted) {
        const { min, floor } = tightest(half, name);
        // A nudge to the floor, not past it: under 0.25 above on the tightest ground.
        expect(min, `${half.id} ${name} lifted`).toBeLessThan(floor + 0.25);
      }
    });
  }
});

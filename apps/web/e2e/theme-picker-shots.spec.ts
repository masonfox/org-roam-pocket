/**
 * Screenshots of the Settings tab's theme picker (theme-families slice 2, task
 * 2.6). Skipped unless `ORP_SHOTS_DIR` is set, so the normal e2e run does not
 * write files:
 *
 *   ORP_SHOTS_DIR=docs/screenshots/theme-families-2/after npx playwright test theme-picker-shots
 *
 * It seeds the legacy `orp-theme` key, which both the old and the new build
 * understand, so the same file captures the "before" build (main) and the
 * "after" build. The harness serves fixture notes only; Settings shows no note
 * content. Harness captures, not device captures.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle } from './audit.ts';
import { APPEARANCE_KEY, FAMILY_KEY, LEGACY_THEME_KEY } from '../src/theme/prepaint.ts';

const DIR = process.env.ORP_SHOTS_DIR;
test.skip(!DIR, 'set ORP_SHOTS_DIR to capture the picker screenshots');

let h: AppHarness;
test.beforeAll(async () => {
  if (DIR) h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

const SHOTS: { name: string; saved: [string, string][]; tall?: boolean }[] = [
  { name: 'light', saved: [[LEGACY_THEME_KEY, 'light']] },
  { name: 'sepia', saved: [[LEGACY_THEME_KEY, 'sepia']] },
  { name: 'dark', saved: [[LEGACY_THEME_KEY, 'dark']] },
  // After only (the old build ignores these keys): Sepia with Dark shows pocket Dark.
  {
    name: 'sepia-dark',
    saved: [
      [APPEARANCE_KEY, 'dark'],
      [FAMILY_KEY, 'sepia'],
    ],
  },
  // Slice 7 (full picker with Modus and a Tier 1 and a Tier 2 family selected; new build only).
  ...(['modus-light', 'modus-dark', 'gruvbox-dark', 'solarized-light'] as const).map((id) => ({
    name: id,
    saved: [
      [APPEARANCE_KEY, id.endsWith('-dark') ? 'dark' : 'light'],
      [FAMILY_KEY, id.replace(/-(light|dark)$/, '')],
    ] as [string, string][],
  })),
  // Phase 4: each new family selected, plus OLED chosen with Light in effect (pocket Light).
  ...(
    [
      ['flexoki', 'light'],
      ['kanagawa', 'dark'],
      ['material', 'light'],
      ['dracula', 'dark'],
      ['oled', 'dark'],
      ['oled', 'light'],
    ] as const
  ).map(([family, appearance]) => ({
    name: `${family}-${appearance}`,
    // Sixteen tiles: a taller phone, so the fixed tab bar covers none of them.
    tall: true,
    saved: [
      [APPEARANCE_KEY, appearance],
      [FAMILY_KEY, family],
    ] as [string, string][],
  })),
];

for (const width of [390, 1280]) {
  for (const { name, saved, tall } of SHOTS) {
    test(`Settings picker ${width}px ${name}`, async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width, height: tall && width < 1024 ? 1300 : (HEIGHTS[width] ?? 800) },
        deviceScaleFactor: width < 1024 ? 2 : 1,
        reducedMotion: 'reduce',
        colorScheme: 'light',
      });
      await context.addInitScript((entries) => {
        for (const [k, v] of entries) localStorage.setItem(k, v);
      }, saved);
      const page = await context.newPage();
      await page.goto(`${h.base}/#/settings/appearance`);
      await page.getByText('Appearance', { exact: true }).first().waitFor();
      await settle(page);
      const out = join(DIR ?? '.', `more-${width}-${name}.png`);
      mkdirSync(DIR ?? '.', { recursive: true });
      await page.screenshot({ path: out, fullPage: width < 1024 });
      await context.close();
    });
  }
}

/**
 * Pocket Light, Sepia and Dark render identically before and after the theme
 * token pipeline (theme-families slice 1, task 1.6): the COMPUTED value of
 * every token that existed before the pipeline, the `color-scheme` and the
 * page's own background and text colour, in a real browser on the built app,
 * against `pocket-themes-baseline.json`.
 *
 * The baseline was captured from the build before the pipeline existed
 * (`ORP_CAPTURE_BASELINE=1 npx playwright test pocket-themes-unchanged`). The
 * new `--syn-*` tokens are not in it: they are additions, checked by the
 * contrast script.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';

const BASELINE = new URL('./pocket-themes-baseline.json', import.meta.url);
const THEMES = ['light', 'sepia', 'dark'] as const;
/** Every color token a pocket theme defined before the pipeline. */
const COLORS = [
  'surface',
  'raised',
  'sunken',
  'ink',
  'muted',
  'border',
  'accent',
  'on-accent',
  'status-saved',
  'status-saving',
  'status-queued',
  'status-conflict',
  'status-error',
  'org-todo',
  'org-done',
  'org-tag',
  'org-link',
  'org-date',
  'org-meta',
  'org-star',
  'toast-surface',
  'toast-ink',
  'toast-accent',
];
const SHADOWS = ['pill-shadow'];

interface Snapshot {
  colorScheme: string;
  page: { background: string; color: string };
  tokens: Record<string, string>;
}

let h: AppHarness;

test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

test('Pocket Light, Sepia and Dark compute the same tokens as before the pipeline', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${h.base}/#/today`);
  const seen: Record<string, Snapshot> = {};
  for (const theme of THEMES) {
    seen[theme] = await page.evaluate(
      ([name, colors, shadows]) => {
        const root = document.documentElement;
        root.setAttribute('data-theme', name);
        const tokens: Record<string, string> = {};
        const probe = document.createElement('div');
        document.body.append(probe);
        for (const token of colors) {
          probe.style.backgroundColor = '';
          probe.style.backgroundColor = `var(--${token})`;
          tokens[token] = getComputedStyle(probe).backgroundColor;
        }
        for (const token of shadows) {
          probe.style.boxShadow = '';
          probe.style.boxShadow = `var(--${token})`;
          tokens[token] = getComputedStyle(probe).boxShadow;
        }
        probe.remove();
        const body = getComputedStyle(document.body);
        return {
          colorScheme: getComputedStyle(root).colorScheme,
          page: { background: body.backgroundColor, color: getComputedStyle(root).color },
          tokens,
        };
      },
      [theme, COLORS, SHADOWS] as const,
    );
  }
  if (process.env.ORP_CAPTURE_BASELINE) {
    writeFileSync(BASELINE, JSON.stringify(seen, null, 2) + '\n');
    return;
  }
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, Snapshot>;
  for (const theme of THEMES) expect(seen[theme], theme).toEqual(baseline[theme]);
});

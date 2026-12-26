/**
 * Every themed half in a real browser (theme-families slice 5, task 5.3): for
 * each half of each enabled family, Today with an `emacs-lisp` source block,
 * the read view with the same block, and Settings with the picker. Each page
 * asserts `data-theme`, the computed `color-scheme` and the `theme-color` meta
 * (the half's `surface`), and runs axe with `color-contrast` off: themed
 * palettes are authentic, so the floor tier, not axe's 4.5:1, guards their
 * contrast (design D10; `npm run contrast` and `contrast.test.ts`).
 *
 * `ORP_SHOTS_DIR=docs/screenshots/theme-families-5 npx playwright test theme-families`
 * also writes one screenshot per half and screen (`today-<id>.png`,
 * `read-<id>.png`, `more-<id>.png`). Harness captures, not device captures.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAMILIES, THEMES } from '../src/styles/themes.generated.ts';
import { familyLabel } from './family-label.ts';
import { APPEARANCE_KEY, FAMILY_KEY } from '../src/theme/prepaint.ts';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, axeProblems, settle } from './audit.ts';
import { CLOCK } from './screens.ts';

const SHOTS = process.env.ORP_SHOTS_DIR;
const READ_FILE = 'permanent/compost_basics.org';
const TODAY_FILE = 'journal/2026-12-14.org';
const BLOCK = [
  '',
  '* Compost helper',
  '#+begin_src emacs-lisp',
  ';; turn the heap',
  '(defun turn-heap (days)',
  '  "Turn the heap every few days."',
  '  (message "Turning" 3)',
  '  (setq heap-ready 42))',
  '#+end_src',
  '',
].join('\n');

/** Every half of every family the picker offers, except pocket's own three. */
const HALVES = FAMILIES.filter((f) => f.id !== 'pocket' && f.id !== 'sepia').flatMap((f) =>
  (['light', 'dark'] as const).flatMap((half) => {
    const id = f.halves[half];
    return id === undefined ? [] : [{ family: f.id, appearance: half, id }];
  }),
);

let h: AppHarness;
test.beforeAll(async () => {
  h = await startAppHarness();
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
});
test.afterAll(async () => {
  await h?.close();
});

/** A phone-sized page with the family and appearance saved and `file` carrying the source block. */
async function open(
  page: Page,
  half: (typeof HALVES)[number],
  hash: string,
  file?: string,
): Promise<void> {
  await page.context().clock.setFixedTime(CLOCK);
  await page.context().addInitScript(
    (pairs) => {
      for (const [k, v] of pairs) window.localStorage.setItem(k, v);
    },
    [
      [APPEARANCE_KEY, half.appearance],
      [FAMILY_KEY, half.family],
    ] as [string, string][],
  );
  if (file) {
    const id = h.idOfFile(file);
    await page.route(`**/api/notes/${encodeURIComponent(id)}`, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const res = await route.fetch();
      const body = (await res.json()) as { text: string };
      await route.fulfill({ response: res, json: { ...body, text: body.text + BLOCK } });
    });
  }
  await page.setViewportSize({ width: 390, height: HEIGHTS[390] ?? 844 });
  await page.goto(`${h.base}/${hash}`);
}

/** data-theme, color-scheme and theme-color all follow the half. */
async function expectHalf(page: Page, half: (typeof HALVES)[number]): Promise<void> {
  const want = THEMES[half.id];
  expect(want, `${half.id} is in the registry`).toBeDefined();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(half.id);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe(
    half.appearance,
  );
  const meta = await page.evaluate(
    () => document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? '',
  );
  expect(meta.toUpperCase()).toBe(want?.surface.toUpperCase());
}

async function axeClean(page: Page): Promise<void> {
  await settle(page);
  const { problems } = await axeProblems(page, { colorContrast: false });
  expect(problems).toEqual([]);
}

async function shot(page: Page, name: string, id: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-${id}.png`), fullPage: true });
}

test('the launch set offers every themed family, twenty-seven halves', () => {
  expect(HALVES.map((x) => x.id).sort()).toEqual(
    [
      'solarized-light',
      'solarized-dark',
      'tokyo-night-light',
      'tokyo-night-dark',
      'rose-pine-light',
      'rose-pine-dark',
      'everforest-light',
      'everforest-dark',
      'modus-light',
      'modus-dark',
      'flexoki-light',
      'flexoki-dark',
      'kanagawa-light',
      'kanagawa-dark',
      'material-light',
      'material-dark',
      'dracula-light',
      'dracula-dark',
      'oled-dark',
      'catppuccin-dark',
      'catppuccin-light',
      'github-dark',
      'github-light',
      'gruvbox-dark',
      'gruvbox-light',
      'nord-dark',
      'nord-light',
    ].sort(),
  );
});

for (const half of HALVES) {
  test.describe(half.id, () => {
    test('Today with a source block', async ({ page }) => {
      await open(page, half, '#/today', TODAY_FILE);
      await expect(page.locator('pre[data-lang="emacs-lisp"]')).toBeVisible();
      await expect(page.locator('pre[data-lang="emacs-lisp"] code span').first()).toBeVisible();
      await expectHalf(page, half);
      await axeClean(page);
      await shot(page, 'today', half.id);
    });

    test('read view with an emacs-lisp block', async ({ page }) => {
      await open(page, half, `#/note/${encodeURIComponent(h.idOfFile(READ_FILE))}`, READ_FILE);
      await expect(page.locator('pre[data-lang="emacs-lisp"]')).toBeVisible();
      await expect(
        page.locator('pre[data-lang="emacs-lisp"] code span.text-syn-keyword').first(),
      ).toBeVisible();
      await expectHalf(page, half);
      await axeClean(page);
      await shot(page, 'read', half.id);
    });

    test('Settings with the picker', async ({ page }) => {
      await open(page, half, '#/settings/appearance');
      const group = page.getByRole('radiogroup', { name: 'Theme' });
      await expect(group).toBeVisible();
      const family = FAMILIES.find((f) => f.id === half.family);
      const tile = group.getByRole('radio', {
        name: family ? familyLabel(family) : half.family,
        exact: true,
      });
      await expect(tile).toBeChecked();
      expect(await group.getByRole('radio').count()).toBe(FAMILIES.length);
      await expectHalf(page, half);
      await axeClean(page);
      await shot(page, 'more', half.id);
    });
  });
}

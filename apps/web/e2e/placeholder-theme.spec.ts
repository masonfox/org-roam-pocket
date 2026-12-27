/**
 * Placeholders across every theme and forced colors (tasks.md 1.5,
 * loading-feedback spec "Static themed placeholders"): the story page's
 * "Loading placeholders" gallery (every `Placeholder` variant), built with
 * `vite build --mode stories` and served by its own `vite preview`. No
 * animation is ever computed on a placeholder block, and its background
 * always differs from the page's own `--surface`, in every registered
 * theme half and with `forced-colors: active`.
 */
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { preview, type PreviewServer } from 'vite';
import { APPEARANCE_KEY, FAMILY_KEY } from '../src/theme/prepaint.ts';
import { FAMILIES } from '../src/styles/themes.generated.ts';

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Every half of every registered family (27, as theme-families.spec.ts counts). */
const HALVES = FAMILIES.flatMap((f) =>
  (['light', 'dark'] as const).flatMap((half) => {
    const id = f.halves[half];
    return id === undefined ? [] : [{ family: f.id, appearance: half, id }];
  }),
);

let web: PreviewServer;
let base: string;

test.beforeAll(async () => {
  web = await preview({
    root: WEB_ROOT,
    logLevel: 'warn',
    preview: { port: 0, strictPort: false },
  });
  const url = web.resolvedUrls?.local[0]?.replace(/\/$/u, '');
  if (!url) throw new Error('vite preview did not report a URL');
  base = url;
});
test.afterAll(async () => {
  await new Promise<void>((resolve) => web.httpServer.close(() => resolve()));
});

async function openStories(page: Page, half: (typeof HALVES)[number]): Promise<void> {
  await page.context().addInitScript(
    (pairs) => {
      for (const [k, v] of pairs) window.localStorage.setItem(k, v);
    },
    [
      [APPEARANCE_KEY, half.appearance],
      [FAMILY_KEY, half.family],
    ] as [string, string][],
  );
  await page.goto(`${base}/stories.html`);
  await page.locator('[data-placeholder-gallery]').waitFor();
}

for (const half of HALVES) {
  test(`${half.id}: placeholders have no animation and differ from the surface`, async ({
    page,
  }) => {
    await openStories(page, half);
    const got = await page.evaluate(() => {
      const gallery = document.querySelector('[data-placeholder-gallery]');
      const surface = getComputedStyle(document.documentElement).getPropertyValue('--surface');
      const blocks = gallery ? [...gallery.querySelectorAll('[class*="bg-sunken"]')] : [];
      return {
        surface,
        blockCount: blocks.length,
        animations: blocks.map((b) => getComputedStyle(b).animationName),
        backgrounds: blocks.map((b) => getComputedStyle(b).backgroundColor),
        bodyBackground: getComputedStyle(document.body).backgroundColor,
      };
    });
    expect(got.blockCount).toBeGreaterThan(0);
    for (const animation of got.animations) expect(animation).toBe('none');
    for (const background of got.backgrounds) {
      // eslint-disable-next-line local/no-color-literals -- a test comparison value, not a design token
      expect(background).not.toBe('rgba(0, 0, 0, 0)');
      expect(background).not.toBe(got.bodyBackground);
    }
  });
}

test('forced colors: placeholders still have no animation and a visible border', async ({
  page,
}) => {
  // Forced colors overrides every background to the system Canvas colour
  // (even the surface's own), so the placeholder's border — not its fill —
  // is what the loading-feedback spec means by "distinguishable": Chromium
  // maps border-color to a system colour but keeps width and style as drawn.
  await page.emulateMedia({ forcedColors: 'active' });
  await openStories(page, { family: 'pocket', appearance: 'light', id: 'light' });
  const got = await page.evaluate(() => {
    const gallery = document.querySelector('[data-placeholder-gallery]');
    const blocks = gallery ? [...gallery.querySelectorAll('[class*="bg-sunken"]')] : [];
    return {
      blockCount: blocks.length,
      animations: blocks.map((b) => getComputedStyle(b).animationName),
      borders: blocks.map((b) => {
        const s = getComputedStyle(b);
        return { width: s.borderTopWidth, style: s.borderTopStyle, color: s.borderTopColor };
      }),
    };
  });
  expect(got.blockCount).toBeGreaterThan(0);
  for (const animation of got.animations) expect(animation).toBe('none');
  for (const border of got.borders) {
    expect(border.width).not.toBe('0px');
    expect(border.style).not.toBe('none');
    // eslint-disable-next-line local/no-color-literals -- a test comparison value, not a design token
    expect(border.color).not.toBe('rgba(0, 0, 0, 0)');
  }
});

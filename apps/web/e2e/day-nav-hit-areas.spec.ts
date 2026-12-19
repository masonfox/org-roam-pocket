/**
 * Issue #51: on a phone in portrait, tapping "Open as note" in the Journal day
 * header opened the date picker. The calendar's native date input is stretched
 * over its icon with `absolute inset-0`; a date input has an intrinsic width
 * (WebKit most of all), so it could spill over the neighbouring link and take
 * its taps. The hit areas of the two controls must not overlap, and a tap at
 * the centre of each must land on that control. Run in iPhone (WebKit) and
 * Pixel (Chromium) portrait emulation with touch.
 */
import {
  chromium,
  devices,
  expect,
  test,
  webkit,
  type Browser,
  type BrowserType,
  type Page,
} from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { settle } from './audit.ts';
import { CLOCK } from './screens.ts';

let h: AppHarness;

test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

const DEVICES: [string, BrowserType, (typeof devices)[string]][] = [
  ['iPhone 15 WebKit', webkit, devices['iPhone 15']],
  ['Pixel 7 Chromium', chromium, devices['Pixel 7']],
  // The narrowest phones still in use.
  ['iPhone SE Chromium', chromium, devices['iPhone SE']],
];

/** What owns the pixel at the centre of an element: 'self', 'other:<tag>' ... */
const hitAtCenter = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return 'missing';
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return hit && (el === hit || el.contains(hit) || hit.closest('label')?.contains(el))
      ? 'self'
      : `other:${hit?.tagName.toLowerCase()}`;
  }, selector);

for (const [label, engine, device] of DEVICES) {
  test.describe(label, () => {
    let browser: Browser;
    let page: Page;

    test.beforeAll(async () => {
      browser = await engine.launch();
    });
    test.afterAll(async () => {
      await browser?.close();
    });
    test.beforeEach(async () => {
      const context = await browser.newContext({ ...device, reducedMotion: 'reduce' });
      await context.clock.setFixedTime(CLOCK);
      page = await context.newPage();
      await page.goto(`${h.base}/#/today`);
      await expect(page.locator('[data-day-title]')).toHaveText('December, 14 2026 (Mon)');
      await page.evaluate(() => document.fonts.ready);
      await settle(page);
    });
    test.afterEach(async () => {
      await page?.context().close();
    });

    test(`Open as note and the calendar do not share a hit area (${label})`, async () => {
      const note = page.getByRole('link', { name: 'Open as note' });
      const date = page.getByLabel('Pick a date');
      await expect(note).toHaveCount(1);
      await expect(date).toHaveCount(1);
      const n = await note.boundingBox();
      const d = await date.boundingBox();
      if (!n || !d) throw new Error('a day-nav control has no box');
      // Their boxes are disjoint: no pixel can belong to both.
      const overlap =
        Math.min(n.x + n.width, d.x + d.width) > Math.max(n.x, d.x) &&
        Math.min(n.y + n.height, d.y + d.height) > Math.max(n.y, d.y);
      expect(overlap, `note ${JSON.stringify(n)} vs date ${JSON.stringify(d)}`).toBe(false);
      // The date input stays inside its 44px calendar box, whatever its intrinsic width.
      expect(d.width).toBeLessThanOrEqual(48);
      // A tap at the centre of the link lands on the link.
      expect(await hitAtCenter(page, 'a[aria-label="Open as note"]')).toBe('self');
      expect(await hitAtCenter(page, 'input[data-date-input]')).toBe('self');
    });

    test(`a date input wider than its box cannot take the link's taps (${label})`, async () => {
      // WebKit on iOS gives a date input an intrinsic width that ignores the
      // absolute box it sits in. Reproduce the spill: the input grows over the link.
      await page.addStyleTag({
        content:
          'input[data-date-input]{inset:0 auto 0 0 !important;width:220px !important;max-width:none !important}',
      });
      expect(await hitAtCenter(page, 'a[aria-label="Open as note"]')).toBe('self');
      await page.getByRole('link', { name: 'Open as note' }).tap();
      await expect(page).toHaveURL(/#\/note\//u);
    });

    test(`tapping Open as note opens the note, not the picker (${label})`, async () => {
      await page.getByRole('link', { name: 'Open as note' }).tap();
      await expect(page).toHaveURL(/#\/note\//u);
      await expect(page.locator('input[data-date-input]')).toHaveCount(0);
    });
  });
}

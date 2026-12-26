/**
 * "Open as note" on a phone lands in Edit with the end of a long day file on
 * screen: the cursor's line is inside the visible viewport and clear of the
 * fixed bars. Run in iPhone (WebKit) and Pixel (Chromium) emulation.
 *
 * The long day is committed to the temporary remote, not faked with
 * `page.route`: once the app's service worker controls the page, WebKit sends
 * its requests past the route, so a later read got the short fixture note.
 */
import { chromium, devices, expect, test, webkit, type BrowserType } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { CLOCK } from './screens.ts';

const DAY_FILE = 'journal/2026-12-14.org';
const FILLER = Array.from({ length: 80 }, (_, i) => `* Entry ${i + 1}\nWatered the beds.\n`).join(
  '',
);
const LAST = 'The last line of the day.';

let h: AppHarness;

test.beforeAll(async () => {
  h = await startAppHarness();
  const day = h.blob(DAY_FILE);
  if (day === null) throw new Error(`${DAY_FILE} is not on the remote`);
  await h.remote.emacs.commit(DAY_FILE, `${day.trimEnd()}\n${FILLER}${LAST}\n`);
  // The API pulls it now, so the first read of the day is already the long one.
  const sync = await fetch(`${h.base}/api/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ push: false }),
  });
  if (!sync.ok) throw new Error(`sync answered ${sync.status}`);
});
test.afterAll(async () => {
  await h?.close();
});

const DEVICES: [string, BrowserType, (typeof devices)[string]][] = [
  ['iPhone 15 WebKit', webkit, devices['iPhone 15']],
  ['Pixel 7 Chromium', chromium, devices['Pixel 7']],
];

for (const [label, engine, device] of DEVICES) {
  test(`Open as note shows the end of a long day in Edit (${label})`, async () => {
    const browser = await engine.launch();
    try {
      const context = await browser.newContext({ ...device, reducedMotion: 'reduce' });
      await context.clock.setFixedTime(CLOCK);
      const page = await context.newPage();
      await page.goto(`${h.base}/#/today`);
      await page.getByRole('link', { name: 'Open as note' }).tap();
      await expect(page.getByRole('radio', { name: 'Edit' })).toBeChecked();
      const line = page.locator('.cm-line', { hasText: LAST });
      await expect(line).toBeInViewport({ ratio: 1 });
      // Nothing is painted over it.
      await expect
        .poll(() =>
          line.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + 4, r.y + r.height / 2);
            return hit !== null && (el === hit || el.contains(hit));
          }),
        )
        .toBe(true);
    } finally {
      await browser.close();
    }
  });
}

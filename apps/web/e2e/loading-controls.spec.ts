/**
 * The e2e API proxy's per-endpoint hold, delay and fail controls (tasks.md
 * 1.4): below the browser, in front of the real API, so they hold a request
 * the same way for WebKit and Chromium even once the app's service worker
 * is in control of the page (where `page.route` no longer reaches the
 * network, open-as-note.spec.ts).
 */
import { chromium, expect, test, webkit, type BrowserType } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';

let h: AppHarness;
test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

test.afterEach(() => {
  h.controls.clear();
});

const ENGINES: [string, BrowserType][] = [
  ['WebKit', webkit],
  ['Chromium', chromium],
];

for (const [label, engine] of ENGINES) {
  test(`a held /api/notes/* answer is delayed, then shown on release (${label})`, async () => {
    const browser = await engine.launch();
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      // The service worker takes control on the first visit; reload so this
      // page's own fetches run through it, same as the installed app.
      await page.goto(`${h.base}/#/today`);
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      await page.reload();
      await page.getByRole('heading', { level: 1, name: 'Today' }).waitFor();

      const id = h.idOf('Pat Sample');
      const heading = page.getByRole('heading', { level: 1, name: 'Pat Sample' });

      h.controls.hold(`/api/notes/${id}`);
      await page.goto(`${h.base}/#/note/${id}`);
      // Held well past any normal answer time: not shown yet.
      await expect(heading).not.toBeVisible({ timeout: 500 });

      h.controls.release(`/api/notes/${id}`);
      await expect(heading).toBeVisible({ timeout: 5000 });
      await context.close();
    } finally {
      await browser.close();
    }
  });

  test(`a failed endpoint answers its configured status, not the real API (${label})`, async () => {
    const browser = await engine.launch();
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      const id = h.idOf('Pat Sample');
      h.controls.fail(`/api/notes/${id}`, 503);
      const res = await page.request.get(`${h.base}/api/notes/${id}`);
      expect(res.status()).toBe(503);
      h.controls.clear();
      const ok = await page.request.get(`${h.base}/api/notes/${id}`);
      expect(ok.status()).toBe(200);
      await context.close();
    } finally {
      await browser.close();
    }
  });
}

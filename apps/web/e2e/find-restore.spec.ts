/**
 * loading-continuity (t_8717d38c), tasks.md 8.4: Find restores results
 * (design 7) across a two-page full-text search, in WebKit (the iPhone's
 * engine) and Chromium, opening a result from the second page and going
 * back, with a fast, a slow and a failing restored-results check.
 */
import { chromium, expect, test, webkit, type Browser, type Page } from '@playwright/test';
import { join } from 'node:path';
import { startAppHarness, WEB_ROOT, type AppHarness } from './app-harness.ts';

const FIND_PAGES = join(WEB_ROOT, '..', '..', 'fixtures', 'find-pages');
const QUERY = 'marigold';
const LAST_TITLE = 'Marigold Patch 55';

let h: AppHarness;
const browsers = new Map<string, Browser>();

test.beforeAll(async () => {
  h = await startAppHarness({ seeds: [FIND_PAGES] });
  browsers.set('chromium', await chromium.launch());
  browsers.set('webkit', await webkit.launch());
});
test.afterAll(async () => {
  for (const b of browsers.values()) await b.close();
  await h?.close();
});
test.afterEach(() => {
  h.controls.clear();
});

async function openPage(engine: 'chromium' | 'webkit'): Promise<Page> {
  const browser = browsers.get(engine);
  if (!browser) throw new Error(`no ${engine}`);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  return context.newPage();
}

const apiResponse = (page: Page, method: string, path: RegExp) =>
  page.waitForResponse(
    (r) => r.request().method() === method && path.test(new URL(r.url()).pathname),
  );

/** The TextResults group button for a note titled `title` (not a heading role: see FindScreen.tsx TextResults). */
const resultButton = (page: Page, title: string) =>
  page.locator('button').filter({ hasText: title }).first();

/** Opens Find on the full-text query, waits for both pages (55 results, Show more once). */
async function searchBothPages(page: Page): Promise<void> {
  const opened = [
    apiResponse(page, 'POST', /\/api\/sync$/u),
    apiResponse(page, 'GET', /\/api\/sync$/u),
  ];
  await page.goto(`${h.base}/#/today`);
  await Promise.all(opened);
  await page.goto(`${h.base}/#/find`);
  await page.getByRole('radio', { name: 'Full text' }).click();
  await page.getByRole('searchbox').fill(QUERY);
  await page.getByRole('heading', { name: '55 notes' }).waitFor();
  await page.getByRole('button', { name: 'Show more' }).click();
  await resultButton(page, LAST_TITLE).waitFor();
}

async function openLastResultThenBack(page: Page): Promise<void> {
  await resultButton(page, LAST_TITLE).click();
  await page.getByRole('heading', { level: 1, name: LAST_TITLE }).waitFor();
  await page.goBack();
}

for (const engine of ['chromium', 'webkit'] as const) {
  test.describe(`Find restores a two-page search (${engine})`, () => {
    test('fast: both pages are back at once, no "Searching…"', async () => {
      const page = await openPage(engine);
      await searchBothPages(page);
      await openLastResultThenBack(page);
      // Back at once: the second page's row is already there, no spinner text.
      await expect(resultButton(page, LAST_TITLE)).toBeVisible();
      await expect(page.getByText('Searching…')).toHaveCount(0);
      await page.context().close();
    });

    test('slow: both pages stay visible while the check is held', async () => {
      const page = await openPage(engine);
      await searchBothPages(page);
      await resultButton(page, LAST_TITLE).click();
      await page.getByRole('heading', { level: 1, name: LAST_TITLE }).waitFor();

      h.controls.hold('/api/search*');
      await page.goBack();
      await expect(resultButton(page, LAST_TITLE)).toBeVisible();
      await expect(page.getByText('Searching…')).toHaveCount(0);
      await expect(page.getByText('No notes mention')).toHaveCount(0);

      h.controls.release('/api/search*');
      await expect(page.getByText('Could not refresh results.')).toHaveCount(0);
      await expect(resultButton(page, LAST_TITLE)).toBeVisible();
      await page.context().close();
    });

    test('failing: both pages stay, with "Could not refresh results." and Retry', async () => {
      const page = await openPage(engine);
      await searchBothPages(page);
      await resultButton(page, LAST_TITLE).click();
      await page.getByRole('heading', { level: 1, name: LAST_TITLE }).waitFor();

      h.controls.fail('/api/search*', 503);
      await page.goBack();
      await expect(resultButton(page, LAST_TITLE)).toBeVisible();
      await expect(page.getByText('Could not refresh results.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();

      h.controls.clear();
      await page.getByRole('button', { name: 'Retry' }).click();
      await expect(page.getByText('Could not refresh results.')).toHaveCount(0);
      await expect(resultButton(page, LAST_TITLE)).toBeVisible();
      await page.context().close();
    });
  });
}

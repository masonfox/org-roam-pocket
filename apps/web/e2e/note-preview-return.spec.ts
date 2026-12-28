/**
 * loading-continuity (t_8717d38c), NoteScreen half of design 5: a slow and a
 * failed check on return to a note, in WebKit — real browser, since a bare
 * `.focus()` on a hidden wrapper silently fails there (editor-load.spec.ts).
 * The API's per-endpoint controls (tasks.md 1.4) hold the SECOND GET below
 * the browser, so the session preview (the first GET's answer) is what
 * shows while the return trip's own request is held or failing.
 */
import { expect, test, webkit, type Page } from '@playwright/test';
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

async function openPage(browser: Awaited<ReturnType<typeof webkit.launch>>): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  return context.newPage();
}

const apiResponse = (page: Page, method: string, path: RegExp) =>
  page.waitForResponse(
    (r) => r.request().method() === method && path.test(new URL(r.url()).pathname),
  );

const focusNotLost = (page: Page) =>
  page.evaluate(() => document.activeElement !== null && document.activeElement !== document.body);

/**
 * Opens the note, then leaves it for Today (without returning yet). The
 * app's own opening pull (sync-and-conflict "Pull on open") must be over
 * before the note's own GET starts, or that pull's generation bump (a
 * write, design 3) can invalidate the very offer this spec relies on.
 */
async function openThenLeave(page: Page, id: string): Promise<void> {
  const opened = [
    apiResponse(page, 'POST', /\/api\/sync$/u),
    apiResponse(page, 'GET', /\/api\/sync$/u),
  ];
  await page.goto(`${h.base}/#/today`);
  await Promise.all(opened);
  await page.goto(`${h.base}/#/note/${encodeURIComponent(id)}`);
  await page.getByRole('heading', { level: 1, name: 'Pat Sample' }).waitFor();
  await page.getByRole('link', { name: 'Today' }).first().click();
  await page.getByRole('heading', { level: 1, name: 'Today' }).waitFor();
}

test.describe('a slow and a failed check on return to a note (WebKit, 390px)', () => {
  test('slow: the preview shows at once, read-only, with focus kept; the answer replaces it', async () => {
    const browser = await webkit.launch();
    try {
      const page = await openPage(browser);
      const id = h.idOf('Pat Sample');
      await openThenLeave(page, id);

      // The return trip's own GET is held from here on; the session preview
      // (the first visit's answer) is what the first frame shows.
      h.controls.hold(`/api/notes/${id}`);
      await page.goBack();
      const heading = page.getByRole('heading', { level: 1, name: 'Pat Sample' });
      await expect(heading).toBeVisible();
      await expect(page.getByText('Loading note…')).not.toBeVisible();
      await expect(page.locator('[data-note-checking]')).toBeVisible();
      // Not an editing base: Edit does nothing while the check is pending.
      await page.getByRole('radio', { name: 'Edit' }).click();
      await expect(page.getByRole('textbox', { name: 'Note text' })).not.toBeVisible();
      // Focus is never lost to the page body meanwhile.
      expect(await focusNotLost(page)).toBe(true);

      h.controls.release(`/api/notes/${id}`);
      await expect(page.locator('[data-note-checking]')).toHaveCount(0);
      await page.getByRole('radio', { name: 'Edit' }).click();
      await expect(page.getByRole('textbox', { name: 'Note text' })).toBeVisible();
      await page.context().close();
    } finally {
      await browser.close();
    }
  });

  test('failed: the preview stays with "Could not check for changes." and Retry', async () => {
    const browser = await webkit.launch();
    try {
      const page = await openPage(browser);
      const id = h.idOf('Pat Sample');
      await openThenLeave(page, id);

      h.controls.fail(`/api/notes/${id}`, 503);
      await page.goBack();
      const heading = page.getByRole('heading', { level: 1, name: 'Pat Sample' });
      await expect(heading).toBeVisible();
      await expect(page.locator('[data-note-check-failed]')).toBeVisible();
      await expect(page.getByText('Could not check for changes.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
      // Still read-only.
      await page.getByRole('radio', { name: 'Edit' }).click();
      await expect(page.getByRole('textbox', { name: 'Note text' })).not.toBeVisible();
      expect(await focusNotLost(page)).toBe(true);

      h.controls.clear();
      await page.getByRole('button', { name: 'Retry' }).click();
      await expect(page.locator('[data-note-check-failed]')).toHaveCount(0);
      await page.getByRole('radio', { name: 'Edit' }).click();
      await expect(page.getByRole('textbox', { name: 'Note text' })).toBeVisible();
      await page.context().close();
    } finally {
      await browser.close();
    }
  });
});

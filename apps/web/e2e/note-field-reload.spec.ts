/**
 * An open section field on a note's read view outlives a reload of the note
 * under it: the reload after a conflicting Save, and a pull's. Without that
 * the field was mounted again with the text it opened with, and the next
 * keystroke replaced the typed text in the device draft. Real browser, API and
 * temporary git remote, phone viewport.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';

const FILE = 'journal/2026-12-15.org';
const HEADING = '* Market';

/** What Emacs commits under the open field. */
const UPSTREAM = {
  'the same heading line': (t: string) => t.replace(HEADING, `${HEADING} theirs`),
  // Git still conflicts (adjacent lines), and the heading's line is unchanged but has moved.
  'a line added above the heading': (t: string) =>
    t.replace(HEADING, `A line from Emacs.\n${HEADING}`),
};

let h: AppHarness;
test.beforeEach(async () => {
  h = await startAppHarness();
});
test.afterEach(async () => {
  await h.close();
});

const apiResponse = (page: Page, method: string, path: RegExp) =>
  page.waitForResponse(
    (r) => r.request().method() === method && path.test(new URL(r.url()).pathname),
  );

/** The phone's Note view with `Market` open and " mine" typed on its heading line. */
async function typeOnHeading(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  // The app's opening pull must be over before Emacs commits (else the note reloads early).
  const opened = [
    apiResponse(page, 'POST', /\/api\/sync$/u),
    apiResponse(page, 'GET', /\/api\/sync$/u),
  ];
  await page.goto(`${h.base}/#/note/${encodeURIComponent(h.idOfFile(FILE))}`);
  await Promise.all(opened);
  await page.getByRole('button', { name: /^Edit “Market/u }).click();
  const field = page.getByRole('textbox', { name: /^Edit “Market/u });
  await field.waitFor();
  await page.keyboard.type(' mine');
  return { page, field, context };
}

async function emacsCommits(change: (t: string) => string) {
  const theirs = change(h.blob(FILE) as string);
  await h.remote.emacs.commit(FILE, theirs);
  return theirs;
}

/** The device draft's heading line and conflict id. */
const draft = (page: Page) =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('orp-draft:'));
    if (!key) return null;
    const d = JSON.parse(localStorage.getItem(key) as string) as {
      text: string;
      conflictId?: string;
    };
    return {
      heading: d.text.split('\n').find((l) => l.startsWith('* Market')),
      conflict: d.conflictId !== undefined,
    };
  });

/**
 * Time for a response just received to reach the screen. Nothing on screen may
 * change then, so there is no signal to wait for; a slow run can only miss the
 * bug here, never fail a fixed build (the unit tests have no such wait).
 */
const rendered = (page: Page) => page.waitForTimeout(1000);

for (const [what, change] of Object.entries(UPSTREAM)) {
  test(`a conflicting Save keeps the typed text and the conflict actions (${what})`, async ({
    browser,
  }) => {
    const { page, field, context } = await typeOnHeading(browser);
    const theirs = await emacsCommits(change);
    const reloaded = apiResponse(page, 'GET', /\/api\/notes\/[^/]+$/u);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;
    await rendered(page);

    await expect(field).toContainText(`${HEADING} mine`);
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open the conflict' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
    expect(await draft(page)).toEqual({ heading: `${HEADING} mine`, conflict: true });
    expect(h.blob(FILE)).toBe(theirs);

    // Closing shows the note as Emacs left it, with the kept change pointed to.
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator('[data-note-body]')).toContainText(
      what === 'the same heading line' ? 'Market theirs' : 'A line from Emacs.',
    );
    await expect(page.locator('[data-section-notice]')).toBeVisible();
    await context.close();
  });

  test(`a pull under an open field keeps the typed text (${what})`, async ({ browser }) => {
    const { page, field, context } = await typeOnHeading(browser);
    await emacsCommits(change);
    const reloaded = apiResponse(page, 'GET', /\/api\/notes\/[^/]+$/u);
    // Back to the foreground: the app pulls, and the note on screen is read again.
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await reloaded;
    await rendered(page);

    await expect(field).toContainText(`${HEADING} mine`);
    await field.press('End');
    await page.keyboard.type(' more');
    await expect
      .poll(() => draft(page))
      .toEqual({
        heading: `${HEADING} mine more`,
        conflict: false,
      });

    // Cancel: the view catches up with what was pulled.
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.locator('[data-note-body]')).toContainText(
      what === 'the same heading line' ? 'Market theirs' : 'A line from Emacs.',
    );
    await context.close();
  });
}

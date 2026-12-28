/**
 * loading-continuity (t_8717d38c), tasks.md 9.3: axe checks on the four
 * session-preview states — a cold-load placeholder, the read-only preview
 * shown at once on return (before the check's 200 ms grace), the "Checking
 * for changes…" status and a failed check with Retry — at 390, 820 and
 * 1280 px, plus "no sideways scroll" (audit.ts `layoutProblems`, which
 * includes the document-width check) at 200% text.
 *
 * `[data-placeholder="note"]` (cold load, no preview yet) and
 * `[data-note-checking]` / `[data-note-check-failed]` (design 5) are the
 * same selectors `note-preview-return.spec.ts` and `NoteScreen.tsx` use.
 */
import { expect, test, webkit, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, axeProblems, layoutProblems, settle, textAt200 } from './audit.ts';

const WIDTHS = [390, 820, 1280] as const;

let h: AppHarness;
test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});
test.afterEach(() => {
  h?.controls.clear();
});

async function newPage(width: number): Promise<{ page: Page; close: () => Promise<void> }> {
  const browser = await webkit.launch();
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  return { page, close: () => browser.close() };
}

const apiResponse = (page: Page, method: string, path: RegExp) =>
  page.waitForResponse(
    (r) => r.request().method() === method && path.test(new URL(r.url()).pathname),
  );

/** Opens Today (waiting out its opening pull), then a note, then leaves for Today again. */
async function openThenLeave(page: Page, id: string): Promise<void> {
  const opened = [
    apiResponse(page, 'POST', /\/api\/sync$/u),
    apiResponse(page, 'GET', /\/api\/sync$/u),
  ];
  await page.goto(`${h.base}/#/today`);
  await Promise.all(opened);
  await page.goto(`${h.base}/#/note/${encodeURIComponent(id)}`);
  await page.getByRole('heading', { level: 1, name: 'Pat Sample' }).waitFor();
  await page.goto(`${h.base}/#/today`);
  await page.getByRole('heading', { level: 1, name: 'Today' }).waitFor();
}

/** Runs the axe + 200%-text checks `settle`d, returning soft problems for the caller to assert. */
async function check(page: Page): Promise<{ axe: string[]; wide: string[] }> {
  await settle(page);
  const { problems } = await axeProblems(page);
  await textAt200(page);
  await page.waitForTimeout(50);
  const wide = await layoutProblems(page);
  return { axe: problems, wide };
}

for (const width of WIDTHS) {
  test.describe(`loading-continuity states at ${width}px`, () => {
    test('placeholder: a cold note load', async () => {
      const { page, close } = await newPage(width);
      try {
        const id = h.idOf('Pat Sample');
        h.controls.hold(`/api/notes/${id}`);
        const navigated = page.goto(`${h.base}/#/note/${encodeURIComponent(id)}`);
        await page.locator('[data-placeholder="note"]').waitFor();
        const { axe, wide } = await check(page);
        expect(axe, 'axe violations').toEqual([]);
        expect(wide, 'sideways scroll / cut off at 200%').toEqual([]);
        h.controls.release(`/api/notes/${id}`);
        await navigated;
        await page.getByRole('heading', { level: 1, name: 'Pat Sample' }).waitFor();
      } finally {
        await close();
      }
    });

    test('preview: the read-only preview shown at once on return', async () => {
      const { page, close } = await newPage(width);
      try {
        const id = h.idOf('Pat Sample');
        await openThenLeave(page, id);
        h.controls.hold(`/api/notes/${id}`);
        await page.goto(`${h.base}/#/note/${encodeURIComponent(id)}`);
        const heading = page.getByRole('heading', { level: 1, name: 'Pat Sample' });
        await expect(heading).toBeVisible();
        // Still inside the 200ms grace: the preview shows with no checking text yet.
        await expect(page.locator('[data-note-checking]')).toHaveCount(0);
        const { axe, wide } = await check(page);
        expect(axe, 'axe violations').toEqual([]);
        expect(wide, 'sideways scroll / cut off at 200%').toEqual([]);
        h.controls.release(`/api/notes/${id}`);
      } finally {
        await close();
      }
    });

    test('checking: "Checking for changes…" on a slow return', async () => {
      const { page, close } = await newPage(width);
      try {
        const id = h.idOf('Pat Sample');
        await openThenLeave(page, id);
        h.controls.hold(`/api/notes/${id}`);
        await page.goto(`${h.base}/#/note/${encodeURIComponent(id)}`);
        await page.getByRole('heading', { level: 1, name: 'Pat Sample' }).waitFor();
        await expect(page.locator('[data-note-checking]')).toBeVisible();
        const { axe, wide } = await check(page);
        expect(axe, 'axe violations').toEqual([]);
        expect(wide, 'sideways scroll / cut off at 200%').toEqual([]);
        h.controls.release(`/api/notes/${id}`);
      } finally {
        await close();
      }
    });

    test('failed: "Could not check for changes." with Retry', async () => {
      const { page, close } = await newPage(width);
      try {
        const id = h.idOf('Pat Sample');
        await openThenLeave(page, id);
        h.controls.fail(`/api/notes/${id}`, 503);
        await page.goto(`${h.base}/#/note/${encodeURIComponent(id)}`);
        await page.getByRole('heading', { level: 1, name: 'Pat Sample' }).waitFor();
        await expect(page.locator('[data-note-check-failed]')).toBeVisible();
        const retry = page.getByRole('button', { name: 'Retry' });
        await expect(retry).toBeVisible();
        // The Retry button never breaks mid-word (the global `overflow-wrap:
        // anywhere` on <body>, loading-feedback spec "no sideways scroll",
        // otherwise lets it split inside a crowded header row at 390px).
        const rects = await retry.evaluate((el) => {
          const label = [...el.childNodes].find(
            (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
          );
          if (!label) return 0;
          const range = document.createRange();
          range.selectNodeContents(label);
          return range.getClientRects().length;
        });
        expect(rects, 'Retry text should render on one line').toBe(1);
        // Clicking Retry removes the button; in real WebKit a hidden
        // (`display:none`/`visibility:hidden`) focus target silently fails
        // `.focus()`, so this proves the visually-clipped sentinel actually
        // works there, not just in jsdom (loading-feedback spec: focus is
        // never lost to the page body).
        await retry.focus();
        await retry.click();
        const activeTag = await page.evaluate(() => document.activeElement?.tagName ?? null);
        expect(activeTag, 'focus must not fall to <body>').not.toBe('BODY');
        const { axe, wide } = await check(page);
        expect(axe, 'axe violations').toEqual([]);
        expect(wide, 'sideways scroll / cut off at 200%').toEqual([]);
      } finally {
        await close();
      }
    });
  });
}

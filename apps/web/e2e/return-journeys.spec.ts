/**
 * loading-continuity (t_8717d38c), tasks.md 9.1: three representative
 * return journeys — Today to a note and back, a note to Find and back, and
 * Tasks to a note and back — in WebKit (the iPhone's engine) and Chromium,
 * each with a fast (well under 200 ms), a slow (3 s) and a failing answer
 * for the return leg.
 *
 * Today and Note share one wait mechanism (session-preview design 4/5,
 * `data-day-checking`/`data-note-checking`, `CHECKING_FOR_CHANGES`/
 * `CHECK_FAILED` from `read/preview-rules.ts`): fast shows no indication at
 * all, slow shows exactly one status, failing shows Retry. Tasks' own
 * return spec (specs/tasks/spec.md "Return to Tasks") differs on purpose:
 * the last list is kept and replaced silently even when the refetch is
 * slow ("no loading text" by design, unlike Today/Note), so only the
 * failing case shows anything ("Could not refresh tasks." with Retry).
 */
import { chromium, expect, test, webkit, type Browser, type Page } from '@playwright/test';
import { join } from 'node:path';
import { CLOCK } from './screens.ts';
import { startAppHarness, WEB_ROOT, type AppHarness } from './app-harness.ts';

const TASKS_GARDEN = join(WEB_ROOT, '..', '..', 'fixtures', 'tasks-garden');

const ENGINES: [string, () => ReturnType<typeof webkit.launch>][] = [
  ['WebKit', () => webkit.launch()],
  ['Chromium', () => chromium.launch()],
];

const apiResponse = (page: Page, method: string, path: RegExp) =>
  page.waitForResponse(
    (r) => r.request().method() === method && path.test(new URL(r.url()).pathname),
  );

async function newPhonePage(browser: Browser, opts: { clock?: boolean } = {}): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  if (opts.clock) await context.clock.setFixedTime(CLOCK);
  return context.newPage();
}

// ---------------------------------------------------------------------------
// Journey 1: Today -> note -> back. The return leg's GET on the day note
// (2026-12-15, fixtures/journal-days) is held, delayed or failed; Today's
// own `data-day-checking` / `data-day-check-failed` carry the indication.

let h1: AppHarness;
test.beforeAll(async () => {
  h1 = await startAppHarness();
});
test.afterAll(async () => {
  await h1?.close();
});
test.afterEach(() => {
  h1?.controls.clear();
});

for (const [label, launch] of ENGINES) {
  test.describe(`Today -> note -> back (${label})`, () => {
    const dayId = () => h1.idOfFile('journal/2026-12-15.org');

    async function openThenLeaveToNote(page: Page): Promise<void> {
      const opened = [
        apiResponse(page, 'POST', /\/api\/sync$/u),
        apiResponse(page, 'GET', /\/api\/sync$/u),
      ];
      await page.goto(`${h1.base}/#/today/2026-12-15`);
      await Promise.all(opened);
      await page.getByRole('heading', { name: 'Market' }).waitFor();
      const id = h1.idOf('Pat Sample');
      await page.goto(`${h1.base}/#/note/${encodeURIComponent(id)}`);
      await page.getByRole('heading', { level: 1, name: 'Pat Sample' }).waitFor();
    }

    test('fast: no loading indication on return', async () => {
      const browser = await launch();
      try {
        const page = await newPhonePage(browser);
        await openThenLeaveToNote(page);
        await page.goBack();
        await page.getByRole('heading', { name: 'Market' }).waitFor();
        await page.waitForTimeout(400);
        await expect(page.locator('[data-day-checking]')).toHaveCount(0);
        await expect(page.locator('[data-day-check-failed]')).toHaveCount(0);
        await page.context().close();
      } finally {
        await browser.close();
      }
    });

    test('slow: exactly one status shows, then clears', async () => {
      const browser = await launch();
      try {
        const page = await newPhonePage(browser);
        await openThenLeaveToNote(page);
        h1.controls.hold(`/api/notes/${dayId()}`);
        await page.goBack();
        await page.getByRole('heading', { name: 'Market' }).waitFor();
        const checking = page.locator('[data-day-checking]');
        await expect(checking).toBeVisible();
        await expect(checking).toHaveCount(1);
        await expect(checking).toHaveText('Checking for changes…');
        h1.controls.release(`/api/notes/${dayId()}`);
        await expect(checking).toHaveCount(0);
        await page.context().close();
      } finally {
        await browser.close();
      }
    });

    test('failing: "Could not check for changes." with Retry', async () => {
      const browser = await launch();
      try {
        const page = await newPhonePage(browser);
        await openThenLeaveToNote(page);
        h1.controls.fail(`/api/notes/${dayId()}`, 503);
        await page.goBack();
        await page.getByRole('heading', { name: 'Market' }).waitFor();
        await expect(page.locator('[data-day-check-failed]')).toBeVisible();
        const retry = page.getByRole('button', { name: 'Retry' });
        await expect(retry).toBeVisible();
        h1.controls.clear();
        await retry.click();
        await expect(page.locator('[data-day-check-failed]')).toHaveCount(0);
        await page.context().close();
      } finally {
        await browser.close();
      }
    });
  });

  // -------------------------------------------------------------------------
  // Journey 2: note -> Find -> back. Same session-preview check as the
  // Today case, but the trip away is through Find rather than Today, so the
  // note's own `data-note-checking` / `data-note-check-failed` are exercised
  // via a different intermediate screen (not note-preview-return.spec.ts,
  // which only ever leaves through Today). `page.goto` (not a Find link
  // click) for the trip away: clicking the Find link left Chromium's note
  // query oddly still cached on `goBack`, so the return leg's GET never
  // fired at all (no indication, pass or fail) — a Chromium-only quirk
  // around how its history entry for a same-document link click differs
  // from one made by `page.goto`, not seen in WebKit.

  test.describe(`note -> Find -> back (${label})`, () => {
    const noteId = () => h1.idOf('Pat Sample');

    async function openThenLeaveToFind(page: Page): Promise<void> {
      const opened = [
        apiResponse(page, 'POST', /\/api\/sync$/u),
        apiResponse(page, 'GET', /\/api\/sync$/u),
      ];
      await page.goto(`${h1.base}/#/today`);
      await Promise.all(opened);
      await page.goto(`${h1.base}/#/note/${encodeURIComponent(noteId())}`);
      await page.getByRole('heading', { level: 1, name: 'Pat Sample' }).waitFor();
      await page.goto(`${h1.base}/#/find`);
      await page.getByRole('searchbox').waitFor();
    }

    test('fast: no loading indication on return', async () => {
      const browser = await launch();
      try {
        const page = await newPhonePage(browser);
        await openThenLeaveToFind(page);
        await page.goBack();
        await page.getByRole('heading', { level: 1, name: 'Pat Sample' }).waitFor();
        await page.waitForTimeout(400);
        await expect(page.locator('[data-note-checking]')).toHaveCount(0);
        await expect(page.locator('[data-note-check-failed]')).toHaveCount(0);
        await page.context().close();
      } finally {
        await browser.close();
      }
    });

    test('slow: exactly one status shows, then clears', async () => {
      const browser = await launch();
      try {
        const page = await newPhonePage(browser);
        await openThenLeaveToFind(page);
        h1.controls.hold(`/api/notes/${noteId()}`);
        await page.goBack();
        await page.getByRole('heading', { level: 1, name: 'Pat Sample' }).waitFor();
        const checking = page.locator('[data-note-checking]');
        await expect(checking).toBeVisible();
        await expect(checking).toHaveCount(1);
        await expect(checking).toHaveText('Checking for changes…');
        h1.controls.release(`/api/notes/${noteId()}`);
        await expect(checking).toHaveCount(0);
        await page.context().close();
      } finally {
        await browser.close();
      }
    });

    test('failing: "Could not check for changes." with Retry', async () => {
      const browser = await launch();
      try {
        const page = await newPhonePage(browser);
        await openThenLeaveToFind(page);
        h1.controls.fail(`/api/notes/${noteId()}`, 503);
        await page.goBack();
        await page.getByRole('heading', { level: 1, name: 'Pat Sample' }).waitFor();
        await expect(page.locator('[data-note-check-failed]')).toBeVisible();
        const retry = page.getByRole('button', { name: 'Retry' });
        await expect(retry).toBeVisible();
        h1.controls.clear();
        await retry.click();
        await expect(page.locator('[data-note-check-failed]')).toHaveCount(0);
        await page.context().close();
      } finally {
        await browser.close();
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Journey 3: Tasks -> note -> back. Per specs/tasks/spec.md "Return to
// Tasks", the last list stays and is replaced with no loading text even
// when the refresh is slow; only a failing refresh shows anything.

let h2: AppHarness;
test.beforeAll(async () => {
  h2 = await startAppHarness({ seeds: [TASKS_GARDEN] });
});
test.afterAll(async () => {
  await h2?.close();
});
test.afterEach(() => {
  h2?.controls.clear();
});

for (const [label, launch] of ENGINES) {
  test.describe(`Tasks -> note -> back (${label})`, () => {
    const TASK_TITLE = 'Mend the cold frame hinge';

    async function openTasksThenNote(browser: Browser): Promise<Page> {
      const page = await newPhonePage(browser, { clock: true });
      await page.goto(`${h2.base}/#/tasks`);
      await page.getByRole('heading', { level: 1, name: 'Tasks' }).waitFor();
      const row = page
        .locator('[data-task]')
        .filter({ has: page.getByText(TASK_TITLE, { exact: true }) });
      await row.locator('[data-row-open]').click();
      await page.getByRole('heading', { level: 1, name: 'Garden task board' }).waitFor();
      return page;
    }

    test('fast: the list is back at once, no loading text', async () => {
      const browser = await launch();
      try {
        const page = await openTasksThenNote(browser);
        await page.goBack();
        await page.getByRole('heading', { level: 1, name: 'Tasks' }).waitFor();
        await page
          .locator('[data-task]')
          .filter({ has: page.getByText(TASK_TITLE, { exact: true }) })
          .waitFor();
        await page.waitForTimeout(400);
        await expect(page.getByText('Could not refresh tasks.')).toHaveCount(0);
        await page.context().close();
      } finally {
        await browser.close();
      }
    });

    test('slow: the list stays, with no loading text (spec: "no loading text")', async () => {
      const browser = await launch();
      try {
        const page = await openTasksThenNote(browser);
        h2.controls.delay('/api/tasks', 3000);
        await page.goBack();
        await page.getByRole('heading', { level: 1, name: 'Tasks' }).waitFor();
        await page
          .locator('[data-task]')
          .filter({ has: page.getByText(TASK_TITLE, { exact: true }) })
          .waitFor();
        // Held well inside the 3s delay: the old list is already there, no wait.
        await expect(page.locator('[data-placeholder="tasks"]')).toHaveCount(0);
        await expect(page.getByText('Could not refresh tasks.')).toHaveCount(0);
        await page.context().close();
      } finally {
        await browser.close();
      }
    });

    test('failing: "Could not refresh tasks." with Retry, list stays', async () => {
      const browser = await launch();
      try {
        const page = await openTasksThenNote(browser);
        h2.controls.fail('/api/tasks', 503);
        await page.goBack();
        await page.getByRole('heading', { level: 1, name: 'Tasks' }).waitFor();
        await page
          .locator('[data-task]')
          .filter({ has: page.getByText(TASK_TITLE, { exact: true }) })
          .waitFor();
        await expect(page.getByText('Could not refresh tasks.')).toBeVisible();
        const retry = page.getByRole('button', { name: 'Retry' });
        await expect(retry).toBeVisible();
        h2.controls.clear();
        await retry.click();
        await expect(page.getByText('Could not refresh tasks.')).toHaveCount(0);
        await page.context().close();
      } finally {
        await browser.close();
      }
    });
  });
}

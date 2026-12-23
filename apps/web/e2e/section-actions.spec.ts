/**
 * section-actions end to end (a)-(k), on the real server: the `⋯` menu's
 * Add under, Move with Done/Cancel, Delete with Undo, confirm on an
 * `:ID:` heading, offline, and conflicts. One test per lettered item,
 * against both Today (a journal day) and the Note view (a plain note) —
 * `run()` below builds both describe blocks from the same assertions, since
 * a day's headings and a note's headings behave identically once open.
 *
 * Twelve independent top-level headings share one fixture file per view
 * (fixtures/section-actions/journal/2026-12-20.org and
 * .../permanent/winter_tasks.org), one reserved per lettered item, so the
 * tests can run in file order without one's commit disturbing another's
 * assertions. "Dawn watch" (first) and "Last frost watch" (last) are the
 * fixed top-level edges every heading in between is excluded from, confirmed
 * by the arrows disabling there; moving a middle heading two steps never
 * reaches either edge, so (b)'s move and the others stay clear of it.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { BRANCH } from '../../api/test/bare-remote.ts';
import { HEIGHTS, settle, themeInit } from './audit.ts';
import { startHarness, WEB_ROOT, type Harness } from './harness.ts';
import { chooseSectionAction, moreActionsFor } from './section-actions-helpers.ts';

const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures', 'section-actions');
/** Screenshots (390px and 1280px; light) written to docs/screenshots/section-actions/
 * only when `SA_SHOTS=1` (the note-heading-controls.spec.ts `NHC_SHOTS` pattern). */
const SHOTS_OUT = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'section-actions');
const SHOTS = process.env.SA_SHOTS === '1';

let h: Harness;
test.beforeAll(async () => {
  h = await startHarness({ seeds: [FIXTURES] });
  if (SHOTS) mkdirSync(SHOTS_OUT, { recursive: true });
});
test.afterAll(async () => {
  await h?.close();
});

/** The branch's commit count on the remote (section-actions saves one commit per Done/Delete). */
function commitCount(): number {
  return Number(
    execFileSync('git', ['--git-dir', h.remote.bare, 'rev-list', '--count', BRANCH], {
      encoding: 'utf8',
    }).trim(),
  );
}

interface View {
  name: string;
  file: string;
  /** Opens the view at this heading's row (scrolled into view, settled). */
  open: (
    browser: Browser,
    opts?: { width?: number; touch?: boolean; offline?: boolean; synced?: boolean },
  ) => Promise<Page>;
}

/**
 * The app's own two sync calls on opening a screen: the pull it runs (POST)
 * and the state it reads (GET). Call before `goto`, await after. Until both
 * have answered, either one can report a commit made after the screen loaded,
 * and Read then follows that head: a test that needs a stale screen waits.
 */
function firstSync(page: Page): Promise<unknown> {
  return Promise.all(
    ['POST', 'GET'].map((method) =>
      page.waitForResponse(
        (r) => new URL(r.url()).pathname === '/api/sync' && r.request().method() === method,
      ),
    ),
  );
}

const DAY_FILE = 'journal/2026-12-20.org';
const NOTE_FILE = 'permanent/winter_tasks.org';

function today(): View {
  return {
    name: 'Today',
    file: DAY_FILE,
    open: async (browser, opts = {}) => {
      const context = await browser.newContext({
        viewport: { width: opts.width ?? 390, height: 844 },
        hasTouch: opts.touch ?? (opts.width ? opts.width < 768 : true),
        isMobile: opts.touch ?? (opts.width ? opts.width < 768 : true),
        reducedMotion: 'reduce',
      });
      await context.clock.setFixedTime(new Date('2026-12-20T09:00:00'));
      const page = await context.newPage();
      const synced = opts.synced ? firstSync(page) : undefined;
      await page.goto(`${h.base}/#/today`);
      await page.getByRole('heading', { name: 'Dawn watch' }).waitFor();
      await synced;
      if (opts.offline) await context.setOffline(true);
      return page;
    },
  };
}

function noteView(): View {
  return {
    name: 'Note',
    file: NOTE_FILE,
    open: async (browser, opts = {}) => {
      const context = await browser.newContext({
        viewport: { width: opts.width ?? 390, height: 844 },
        hasTouch: opts.touch ?? (opts.width ? opts.width < 768 : true),
        isMobile: opts.touch ?? (opts.width ? opts.width < 768 : true),
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      const synced = opts.synced ? firstSync(page) : undefined;
      await page.goto(`${h.base}/#/note/${encodeURIComponent(h.idOf('Winter tasks'))}`);
      await page.getByRole('heading', { name: 'Dawn watch' }).waitFor();
      await synced;
      if (opts.offline) await context.setOffline(true);
      return page;
    },
  };
}

/** The move bar and its Done/Cancel (section-actions "Move mode"): visible once a move starts. */
const moveBar = (page: Page) => page.locator('[data-move-bar]');
const doneButton = (page: Page) => page.getByRole('button', { name: 'Done', exact: true });
const cancelButton = (page: Page) => page.getByRole('button', { name: 'Cancel', exact: true });

/**
 * Real captures of the mockup's frames 1, 3 and 4 plus one desktop menu, light
 * palette (frames 2 and 5 are section-actions-sheet.spec.ts's), written to docs/screenshots/section-actions/ only when `SA_SHOTS=1`
 * (same pattern as note-heading-controls.spec.ts's `NHC_SHOTS`). Every action
 * here is reversed (Cancel, not Done; Undo, not left deleted) so the shared
 * fixture files are exactly as the lettered (a)-(k) tests below expect them,
 * whichever order Playwright runs these in.
 */
test.describe('section-actions screenshots', () => {
  test.skip(!SHOTS, 'only runs with SA_SHOTS=1');

  async function openPhone(
    browser: Browser,
    opts: { width?: number; touch?: boolean; note?: boolean } = {},
  ): Promise<Page> {
    const width = opts.width ?? 390;
    const context = await browser.newContext({
      viewport: { width, height: HEIGHTS[width] ?? 844 },
      hasTouch: opts.touch ?? width < 768,
      isMobile: opts.touch ?? width < 768,
      reducedMotion: 'reduce',
      deviceScaleFactor: 2,
    });
    await context.addInitScript(...themeInit('light'));
    const page = await context.newPage();
    if (opts.note) {
      await page.goto(`${h.base}/#/note/${encodeURIComponent(h.idOf('Winter tasks'))}`);
    } else {
      await context.clock.setFixedTime(new Date('2026-12-20T09:00:00'));
      await page.goto(`${h.base}/#/today`);
    }
    await page.getByRole('heading', { name: 'Dawn watch' }).waitFor();
    await settle(page);
    return page;
  }

  test('1 at rest (390, light)', async ({ browser }) => {
    const page = await openPhone(browser);
    await page.screenshot({ path: join(SHOTS_OUT, '1-at-rest.png') });
    await page.context().close();
  });

  test('3 move mode (390, light)', async ({ browser }) => {
    const page = await openPhone(browser);
    await chooseSectionAction(page, 'Frost', /^Move$/u);
    await page.getByRole('button', { name: 'Move “Frost” down' }).click();
    await settle(page);
    await page.screenshot({ path: join(SHOTS_OUT, '3-move-mode.png') });
    await cancelButton(page).click();
    await expect(moveBar(page)).toHaveCount(0);
    await page.context().close();
  });

  test('4 Undo toast (390, light)', async ({ browser }) => {
    const page = await openPhone(browser);
    await chooseSectionAction(page, 'Dawn watch', /^Delete$/u);
    const undo = page.getByRole('button', { name: 'Undo' });
    await undo.waitFor();
    await settle(page);
    await page.screenshot({ path: join(SHOTS_OUT, '4-undo-toast.png') });
    await undo.click();
    await page.getByRole('heading', { name: 'Dawn watch' }).waitFor();
    await page.context().close();
  });

  test('6 desktop ⋯ menu (1280, light)', async ({ browser }) => {
    const page = await openPhone(browser, { width: 1280, touch: false });
    // "Dawn watch" is the first row, so the popover (anchored below it) has
    // room for every item without the viewport clipping Delete.
    await moreActionsFor(page, 'Dawn watch').click();
    await expect(page.getByRole('menu')).toBeVisible();
    await settle(page);
    await page.screenshot({ path: join(SHOTS_OUT, '6-desktop-menu.png') });
    await page.keyboard.press('Escape');
    await page.context().close();
  });
});

for (const view of [today(), noteView()]) {
  test.describe(`section-actions (${view.name})`, () => {
    test(`(a) Add under from the sheet (${view.name})`, async ({ browser }) => {
      const page = await view.open(browser);
      await chooseSectionAction(page, 'Seed order', 'Add under');
      const field = page.getByRole('textbox', {
        name: /^(Add under|New (sub)?topic under) Seed order$/u,
      });
      await field.waitFor();
      await field.fill('Onion sets\nFirst early onion sets.');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await page.getByRole('heading', { name: 'Onion sets' }).waitFor();
      expect(h.blob(view.file)).toContain('** Onion sets\nFirst early onion sets.');
      await page.context().close();
    });

    test(`(b) Move down twice then Done: one commit, siblings reordered, rest unchanged (${view.name})`, async ({
      browser,
    }) => {
      const before = h.blob(view.file) as string;
      const commitsBefore = commitCount();
      const page = await view.open(browser);
      await chooseSectionAction(page, 'Frost', /^Move$/u);
      await page.getByRole('button', { name: 'Move “Frost” down' }).click();
      await page.getByRole('button', { name: 'Move “Frost” down' }).click();
      await page.getByRole('button', { name: 'Move “Frost” down' }).click();
      await doneButton(page).click();
      await expect(moveBar(page)).toHaveCount(0);
      // The live view re-renders with Frost in its new place, not just the
      // byte on disk: the heading order on screen itself moved.
      const headingOrder = await page
        .locator('[data-day-body] h2, [data-note-body] h2')
        .evaluateAll((els) => els.map((e) => e.textContent?.replace(/^\*+/u, '').trim()));
      expect(headingOrder.slice(1, 5)).toEqual([
        'Compost check',
        'Seed order',
        'Tool clean',
        'Frost',
      ]);
      await page.context().close();
      expect(commitCount(), 'exactly one commit').toBe(commitsBefore + 1);
      const after = h.blob(view.file) as string;
      // Frost (with its child Mulch, and anything added under a sibling by
      // an earlier test in this run) moved past Tool clean and Bird feeder;
      // every other line, including everyone else's, is untouched. Matched
      // by heading, not by a hardcoded block of prose, so an earlier test's
      // own "Add under" addition (e.g. under Seed order) travels with its
      // own heading instead of breaking this one's expectation.
      const re =
        /(\* Frost\n(?:.*\n)*?)(\* Compost check\n(?:.*\n)*?)(\* Seed order\n(?:.*\n)*?)(\* Tool clean\n(?:.*\n)*?)(\* Bird feeder\n)/u;
      const m = before.match(re);
      if (!m) throw new Error('fixture shape moved: update the (b) test');
      const [, frost, compost, seed, tool, bird] = m as unknown as [
        string,
        string,
        string,
        string,
        string,
        string,
      ];
      const expected = before.replace(re, `${compost}${seed}${tool}${frost}${bird}`);
      expect(after).toBe(expected);
    });

    test(`(l) The move highlight encloses the stars and shifts nothing (${view.name})`, async ({
      browser,
    }) => {
      const page = await view.open(browser);
      const lefts = () =>
        page
          .locator('.org-heading')
          .evaluateAll((els) =>
            els.map((e) => [e.textContent, Math.round(e.getBoundingClientRect().left)]),
          );
      // `Frost` has a child heading, so this covers a nested section too.
      await chooseSectionAction(page, 'Frost', /^Move$/u);
      await page.getByRole('button', { name: 'Move “Frost” down' }).click();
      await doneButton(page).waitFor();
      const moving = await lefts();
      const boxes = await page.locator('[data-move-highlight]').evaluateAll((els) => {
        const outer = els[0] as HTMLElement;
        const box = outer.getBoundingClientRect();
        return {
          left: box.left,
          stars: [...outer.querySelectorAll('.org-stars')].map(
            (star) => star.getBoundingClientRect().left,
          ),
        };
      });
      expect(boxes.stars.length).toBeGreaterThanOrEqual(2);
      // Clear of the 3px accent bar at the highlight's left edge.
      for (const star of boxes.stars) expect(star).toBeGreaterThanOrEqual(boxes.left + 3);
      // One box only: a highlighted section inside the moving one draws nothing.
      const inner = page.locator('[data-move-highlight] [data-move-highlight]').first();
      await expect(inner).toHaveCSS('box-shadow', 'none');
      await expect(inner).toHaveCSS('background-image', 'none');
      // The same (empty) background as a section that is not moving at all.
      const resting = await page
        .locator('.org-section:not([data-move-highlight])')
        .first()
        .evaluate((e) => getComputedStyle(e).backgroundColor);
      await expect(inner).toHaveCSS('background-color', resting);
      await expect(inner).toHaveCSS('margin-left', '0px');
      // The box stays on screen at every width band.
      for (const width of [390, 700, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const left = await page
          .locator('[data-move-highlight]')
          .first()
          .evaluate((e) => e.getBoundingClientRect().left);
        expect(left, `left edge at ${width}px`).toBeGreaterThanOrEqual(0);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await cancelButton(page).click();
      await expect(moveBar(page)).toHaveCount(0);
      // Entering move mode reorders, but never changes a heading's indent.
      expect(new Map(moving as [string, number][])).toEqual(
        new Map((await lefts()) as [string, number][]),
      );
      await page.context().close();
    });

    test(`(c) Cancel leaves no commit (${view.name})`, async ({ browser }) => {
      const before = h.blob(view.file) as string;
      const commitsBefore = commitCount();
      const page = await view.open(browser);
      await chooseSectionAction(page, 'Compost check', /^Move$/u);
      await page.getByRole('button', { name: 'Move “Compost check” down' }).click();
      await cancelButton(page).click();
      await expect(moveBar(page)).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Compost check' })).toBeVisible();
      await page.context().close();
      expect(commitCount()).toBe(commitsBefore);
      expect(h.blob(view.file)).toBe(before);
    });

    test(`(d) At the first and last sibling, that arrow is disabled (${view.name})`, async ({
      browser,
    }) => {
      const page = await view.open(browser);
      for (const [name, edge, open] of [
        ['Dawn watch', 'up', 'down'],
        ['Last frost watch', 'down', 'up'],
      ] as const) {
        await chooseSectionAction(page, name, /^Move$/u);
        await expect(page.getByRole('button', { name: `Move “${name}” ${edge}` })).toBeDisabled();
        await expect(page.getByRole('button', { name: `Move “${name}” ${open}` })).toBeEnabled();
        await cancelButton(page).click();
        await expect(moveBar(page)).toHaveCount(0);
      }
      await page.context().close();
    });

    test(`(e) Delete then Undo restores identical bytes (${view.name})`, async ({ browser }) => {
      const before = h.blob(view.file) as string;
      const page = await view.open(browser);
      await chooseSectionAction(page, 'Tool clean', /^Delete$/u);
      await expect(page.getByRole('heading', { name: 'Tool clean' })).toHaveCount(0);
      expect(h.blob(view.file)).not.toContain('* Tool clean');
      await page.getByRole('button', { name: 'Undo' }).click();
      await page.getByRole('heading', { name: 'Tool clean' }).waitFor();
      await page.context().close();
      expect(h.blob(view.file)).toBe(before);
    });

    test(`(f) Undo is refused after an outside change to the file (${view.name})`, async ({
      browser,
    }) => {
      const page = await view.open(browser);
      await chooseSectionAction(page, 'Bird feeder', /^Delete$/u);
      await expect(page.getByRole('heading', { name: 'Bird feeder' })).toHaveCount(0);
      const afterDelete = h.blob(view.file) as string;
      // Someone else (Emacs) commits a change to the same file before Undo
      // runs; the server only learns of it on its own periodic pull (the
      // same `/api/sync` "Sync now" calls), so the test triggers one.
      await h.remote.emacs.commit(view.file, `${afterDelete}* Compost pile\nTurned again.\n`);
      await page.request.post(`${h.base}/api/sync`, { data: { push: false } });
      await page.getByRole('button', { name: 'Undo' }).click();
      await expect(page.getByText("Couldn't undo: this changed.")).toBeVisible();
      await page.context().close();
      // The outside edit stands; Undo made no further change.
      expect(h.blob(view.file)).toBe(`${afterDelete}* Compost pile\nTurned again.\n`);
    });

    test(`(g) Deleting an :ID: heading asks first and lists its backlink sources (${view.name})`, async ({
      browser,
    }) => {
      const page = await view.open(browser);
      await chooseSectionAction(page, 'Shed', /^Delete$/u);
      await page.getByRole('heading', { name: 'Delete “Shed”?' }).waitFor();
      const linkedFrom = view.name === 'Today' ? 'Garden log' : 'Tool shed plan';
      await expect(page.getByText(linkedFrom, { exact: false })).toBeVisible();
      await expect(page.getByText('will stop working', { exact: false })).toBeVisible();
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Shed' })).toHaveCount(0);
      await page.context().close();
    });

    test(`(h) Move/Delete are disabled offline, with reason 'Offline' (${view.name})`, async ({
      browser,
    }) => {
      const page = await view.open(browser, { offline: true });
      const more = moreActionsFor(page, 'Greenhouse vent');
      if (view.name === 'Today') {
        // Today's ⋯ itself stays open (Add under still queues offline); Move
        // and Delete are the ones disabled, each with its own reason.
        await more.click();
        const moveItem = page
          .getByRole('menuitem', { name: /^Move$/u })
          .or(page.getByRole('button', { name: /^Move$/u }));
        const del = page
          .getByRole('menuitem', { name: /^Delete/u })
          .or(page.getByRole('button', { name: /^Delete/u }));
        await expect(moveItem).toBeDisabled();
        await expect(del).toBeDisabled();
        await expect(page.getByText('Offline').first()).toBeVisible();
      } else {
        // The Note view has no offline editing at all (SECTION_OFFLINE): its
        // `⋯` is disabled as a whole, Move and Delete along with it.
        await expect(more).toBeDisabled();
      }
      await page.context().close();
    });

    test(`(i) Desktop ⋯ menu, and Alt+Up/Down with Enter/Escape (${view.name})`, async ({
      browser,
    }) => {
      const commitsBefore = commitCount();
      const page = await view.open(browser, { width: 1280, touch: false });
      // The desktop menu: an actual menu, not a sheet.
      await moreActionsFor(page, 'Path sweep').click();
      await expect(page.getByRole('menu')).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Add under' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      // Keyboard: Alt+Down on the pencil enters move mode and steps; Enter is Done.
      const pencil = page.getByRole('button', { name: 'Edit “Path sweep”' });
      await pencil.focus();
      await page.keyboard.press('Alt+ArrowDown');
      await page.getByRole('button', { name: 'Move “Path sweep” down' }).waitFor();
      await page.keyboard.press('Enter');
      await expect(moveBar(page)).toHaveCount(0);
      await page.context().close();
      expect(commitCount()).toBe(commitsBefore + 1);
    });

    test(`(j) A conflict during Done keeps the draft and commits nothing (${view.name})`, async ({
      browser,
    }) => {
      const page = await view.open(browser);
      const originalForView = h.blob(view.file) as string;
      await chooseSectionAction(page, 'Rain gauge', /^Move$/u);
      await page.getByRole('button', { name: 'Move “Rain gauge” down' }).click();
      // Someone else edits the very heading that is moving, while move mode
      // is open: a genuine conflict (not a clean merge), since the region
      // Done's own save writes is the one the outside edit also touched.
      const outside = originalForView.replace(
        "Emptied after yesterday's shower.",
        'Emptied twice this week.',
      );
      expect(outside).not.toBe(originalForView);
      await h.remote.emacs.commit(view.file, outside);
      await page.request.post(`${h.base}/api/sync`, { data: { push: false } });
      const commitsBeforeDone = commitCount();
      await doneButton(page).click();
      await expect(
        page.getByText('This changed elsewhere. Your change was not saved.'),
      ).toBeVisible();
      await page.context().close();
      // The outside commit stands; our own Done never landed one of its own.
      expect(commitCount()).toBe(commitsBeforeDone);
      expect(h.blob(view.file)).toBe(outside);
    });

    test(`(k) A conflict during Delete keeps the draft and commits nothing (${view.name})`, async ({
      browser,
    }) => {
      // Synced first: the screen must not learn of the outside edit below.
      const page = await view.open(browser, { synced: true });
      const originalForView = h.blob(view.file) as string;
      // The file changes outside the app, on the very heading about to be
      // deleted, after this screen already loaded (a genuine conflict —
      // Delete's own save still holds the stale rev it opened with).
      const outside = originalForView.replace(
        'Added the kitchen scraps from the week.',
        'Added two barrows of scraps.',
      );
      expect(outside).not.toBe(originalForView);
      await h.remote.emacs.commit(view.file, outside);
      await page.request.post(`${h.base}/api/sync`, { data: { push: false } });
      const commitsBefore = commitCount();
      // Still the text it loaded: Delete acts on a stale screen.
      await expect(page.getByText('Added two barrows of scraps.')).toHaveCount(0);
      await chooseSectionAction(page, 'Compost turn', /^Delete$/u);
      await expect(
        page.getByText('This changed elsewhere. Your change was not saved.'),
      ).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Compost turn' })).toBeVisible();
      await page.context().close();
      expect(commitCount()).toBe(commitsBefore);
      expect(h.blob(view.file)).toBe(outside);
    });
  });
}

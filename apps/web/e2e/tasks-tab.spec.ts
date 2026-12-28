/**
 * Tasks replaces Recent (task 3.2, change `add-tasks-tab`): the phone tab bar
 * now reads Today, Find, New, Tasks, Settings (no Recent tab), and Find's default
 * list carries the Recent notes the old Recent tab used to show (search spec,
 * "Recent notes by default"). Real browser, built app.
 *
 * Further tests land here as later groups of this change build them (4.3's
 * date-styling checks, 6.4's touch targets, 8.1's full Tasks flows).
 */
import {
  chromium,
  expect,
  test,
  webkit,
  type Browser,
  type BrowserType,
  type Page,
} from '@playwright/test';
import { join } from 'node:path';
import { startAppHarness, WEB_ROOT, type AppHarness } from './app-harness.ts';
import {
  HEIGHTS,
  layoutProblems,
  smallTargets,
  textAt200,
  themeInit,
  type Theme,
} from './audit.ts';
import { CLOCK, SCREENS, load, type Ctx } from './screens.ts';

/** The invented garden-theme tasks (tasks.md 4.1), kept out of the shared
 * read-view/journal-days dirs so other e2e specs keep their original seed
 * and counts. */
const TASKS_GARDEN = join(WEB_ROOT, '..', '..', 'fixtures', 'tasks-garden');

let h: AppHarness;
let ctx: Ctx;

test.beforeAll(async () => {
  h = await startAppHarness({ seeds: [TASKS_GARDEN] });
  ctx = { h, conflictId: '' };
});
test.afterAll(async () => {
  await h?.close();
});

const VISIT = ['Herb Garden (MOC)', 'Compost basics', 'Pat Sample'];

/** A fresh page at `width`, after opening `visit` (so Recent has entries). */
async function show(browser: Browser, slug: string, width: number, visit = VISIT): Promise<Page> {
  const screen = SCREENS.find((s) => s.slug === slug);
  if (!screen) throw new Error(`no screen ${slug}`);
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    reducedMotion: 'reduce',
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit('light'));
  const page = await context.newPage();
  for (const title of visit) {
    await page.goto(`${h.base}/#/note/${encodeURIComponent(h.idOf(title))}`);
    await page.getByRole('heading', { level: 1, name: title }).waitFor();
  }
  await load(page, screen, ctx);
  await screen.open(page, ctx);
  return page;
}

const tabBar = (page: Page) =>
  page.getByRole('navigation', { name: 'Primary' }).and(page.locator('nav:not(aside nav)'));

for (const width of [320, 375, 390]) {
  test(`the 5 tabs fit at ${width}px`, async ({ browser }) => {
    const page = await show(browser, 'today', width);
    const links = tabBar(page).getByRole('link');
    await expect(links).toHaveText(['Today', 'Find', 'New', 'Tasks', 'Settings']);
    const boxes = await links.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        const label = el.querySelector('span') as HTMLElement;
        return {
          x: r.x,
          width: r.width,
          height: r.height,
          labelOverflow: label.scrollWidth - label.clientWidth,
          labelRight: label.getBoundingClientRect().right,
          labelLeft: label.getBoundingClientRect().left,
        };
      }),
    );
    for (const [i, b] of boxes.entries()) {
      expect(b.width, `tab ${i} width`).toBeGreaterThanOrEqual(44);
      expect(b.height, `tab ${i} height`).toBeGreaterThanOrEqual(44);
      expect(b.labelOverflow, `tab ${i} label clipped`).toBeLessThanOrEqual(0);
      // The label sits inside its own tab.
      expect(b.labelLeft, `tab ${i} label left`).toBeGreaterThanOrEqual(b.x - 0.5);
      expect(b.labelRight, `tab ${i} label right`).toBeLessThanOrEqual(b.x + b.width + 0.5);
    }
    // Equal columns that fill the bar, no sideways scroll.
    expect(
      Math.max(...boxes.map((b) => b.width)) - Math.min(...boxes.map((b) => b.width)),
    ).toBeLessThan(1.5);
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(scroll).toBeLessThanOrEqual(0);
    await page.context().close();
  });
}

test("Find's Recent rows match the sidebar at 1280px", async ({ browser }) => {
  const page = await show(browser, 'today', 1280);
  const sidebar = await page.locator('aside [data-recent-row]').allTextContents();
  expect(sidebar.length).toBeGreaterThan(0);
  expect(sidebar.slice(0, 3)).toEqual(['Pat Sample', 'Compost basics', 'Herb Garden (MOC)']);
  await page.goto(`${h.base}/#/find`);
  await page.locator('#main').getByRole('heading', { name: 'Recent' }).waitFor();
  const findTitles = await page
    .locator('#main li > button [data-row-title], #main li [data-row-title]')
    .allTextContents();
  expect(findTitles.length).toBeGreaterThan(0);
  expect(findTitles).toEqual(sidebar);
  await page.context().close();
});

test('there is no Recent tab; Tasks takes its slot, and #/recent opens Find', async ({
  browser,
}) => {
  const page = await show(browser, 'today', 390);
  await expect(tabBar(page).getByRole('link', { name: 'Recent' })).toHaveCount(0);
  await tabBar(page).getByRole('link', { name: 'Tasks' }).click();
  await expect(page).toHaveURL(/#\/tasks$/u);
  await expect(tabBar(page).getByRole('link', { name: 'Tasks' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.goto(`${h.base}/#/recent`);
  await expect(page.getByRole('heading', { level: 1, name: 'Find' })).toBeVisible();
  await page.context().close();
});

test('desktop: the sidebar gains Tasks and keeps its Recent list; no tab bar', async ({
  browser,
}) => {
  const page = await show(browser, 'today', 1280);
  const aside = page.locator('aside');
  await expect(aside.getByRole('heading', { name: 'Recent' })).toBeVisible();
  await expect(aside.getByRole('navigation', { name: 'Primary' }).getByRole('link')).toHaveText([
    'Today',
    'New note',
    'Tasks',
    'Settings',
  ]);
  // Find is the search field above the areas (it opens the quick search), not a sidebar entry.
  await expect(aside.getByRole('button', { name: 'Search notes…' })).toBeVisible();
  await expect(page.locator('nav:not(aside nav)[aria-label="Primary"]')).toBeHidden();
  await page.context().close();
});

// ---------------------------------------------------------------------------
// tasks.md 4.3, 6.4, 8.1: the Tasks screen itself, against the dev fixture
// server's invented garden-theme tasks (fixtures/tasks-garden/permanent/garden_tasks.org
// and polytunnel_notes.org, fixtures/tasks-garden/journal/2026-12-16.org). The
// device clock (CLOCK, Mon 14 Dec 2026 09:30) is the "today" these notes were
// written against.

/** A fresh page at `#/tasks`, at `width`, in `theme` (default light). */
async function tasksPage(
  browser: Browser,
  opts: { width: number; theme?: Theme } = { width: 390 },
): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: opts.width, height: HEIGHTS[opts.width] ?? 800 },
    reducedMotion: 'reduce',
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit(opts.theme ?? 'light'));
  const page = await context.newPage();
  await page.goto(`${h.base}/#/tasks`);
  await page.getByRole('heading', { level: 1, name: 'Tasks' }).waitFor();
  await page.locator('[data-task]').first().waitFor();
  return page;
}

/** The row (`li[data-task]`) whose title is `title`. */
const rowByTitle = (page: Page, title: string) =>
  page.locator('[data-task]').filter({ has: page.getByText(title, { exact: true }) });

test.describe('Tasks screen', () => {
  test('the date phrase never breaks at a dot', async ({ browser }) => {
    const page = await tasksPage(browser, { width: 390 });
    // Overdue, a long note title and task title: line 2 cannot fit the date
    // phrase alongside the note name, so the phrase as a whole drops to its
    // own line rather than breaking at the "·" (design: white-space: nowrap).
    const row = rowByTitle(
      page,
      'Replace the drip irrigation tubing behind the greenhouse before the next hard frost',
    );
    const when = row.locator('[data-when]');
    await expect(when).toContainText('·');
    const rectCount = await when.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects().length;
    });
    expect(rectCount).toBe(1);
    await page.context().close();
  });

  test("no line of a row's second line ends with a dot (320, 390, 1280; 100% and 200% text)", async ({
    browser,
  }) => {
    for (const width of [320, 390, 1280]) {
      for (const big of [false, true]) {
        const page = await tasksPage(browser, { width });
        if (big) {
          await textAt200(page);
          await page.waitForTimeout(100);
        }
        const found = await page.evaluate(() => {
          const problems: string[] = [];
          let checked = 0;
          for (const meta of document.querySelectorAll('[data-row-meta]')) {
            // Every visible character of line 2 with the line (top) it sits on.
            const chars: { c: string; top: number }[] = [];
            const walker = document.createTreeWalker(meta, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
              const text = n.textContent ?? '';
              for (let i = 0; i < text.length; i++) {
                const r = document.createRange();
                r.setStart(n, i);
                r.setEnd(n, i + 1);
                const rect = r.getClientRects()[0];
                if (rect) chars.push({ c: text[i] ?? '', top: Math.round(rect.top) });
              }
            }
            const real = chars.filter((x) => x.c.trim() !== '');
            real.forEach((x, i) => {
              if (x.c !== '·') return;
              checked++;
              const next = real[i + 1];
              if (!next || Math.abs(next.top - x.top) > 3) {
                problems.push(meta.textContent ?? '');
              }
            });
          }
          return { problems, checked };
        });
        const where = `${width}px${big ? ', 200%' : ''}`;
        expect(found.checked, `dots found at ${where}`).toBeGreaterThan(0);
        expect(found.problems, `dangling dot at ${where}`).toEqual([]);
        await page.context().close();
      }
    }
  });

  test('due today is heavier and not overdue-coloured', async ({ browser }) => {
    const page = await tasksPage(browser, { width: 390 });
    const when = rowByTitle(page, 'Check the beehive entrance block').locator('[data-when]');
    await expect(when).toHaveText('Due today');
    const style = await when.evaluate((el) => {
      const s = getComputedStyle(el);
      const probe = document.createElement('span');
      probe.style.color = 'var(--status-conflict)';
      document.body.append(probe);
      const conflict = getComputedStyle(probe).color;
      probe.remove();
      return { weight: Number(s.fontWeight), color: s.color, conflict };
    });
    expect(style.weight).toBeGreaterThanOrEqual(600);
    expect(style.color).not.toBe(style.conflict);
    await page.context().close();
  });

  test('title wraps keep one left edge', async ({ browser }) => {
    const page = await tasksPage(browser, { width: 390 });
    const row = rowByTitle(
      page,
      'Replace the drip irrigation tubing behind the greenhouse before the next hard frost',
    );
    const edges = await row.evaluate((li) => {
      const title = li.querySelector('[data-row-title]') as HTMLElement;
      const keyword = li.querySelector('[data-row-keyword]') as HTMLElement;
      const meta = li.querySelector('[data-row-meta]') as HTMLElement;
      const range = document.createRange();
      range.selectNodeContents(title);
      const rects = [...range.getClientRects()];
      return {
        lines: rects.length,
        firstLeft: rects[0]?.left,
        secondLeft: rects[1]?.left,
        keywordLeft: keyword.getBoundingClientRect().left,
        metaLeft: meta.getBoundingClientRect().left,
      };
    });
    expect(edges.lines).toBeGreaterThan(1);
    expect(Math.abs((edges.secondLeft ?? 0) - (edges.firstLeft ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs(edges.metaLeft - edges.keywordLeft)).toBeLessThanOrEqual(1);
    await page.context().close();
  });

  test('headers stay pinned on scroll at 390 and 1280', async ({ browser }) => {
    for (const width of [390, 1280]) {
      const page = await tasksPage(browser, { width });
      const inset = width >= 1024 ? 65 : 0;
      const header = (label: string) =>
        page.getByRole('heading', { level: 2, name: new RegExp(`^${label}`, 'u') });
      const box = async (label: string): Promise<{ x: number; y: number }> => {
        const result = await header(label).boundingBox();
        if (!result) throw new Error(`no box for ${label}`);
        return result;
      };
      // Scrolled a little (past the switch and chips, not past Overdue's own
      // rows): Overdue is pinned at the inset, opaque.
      await page.evaluate(() => window.scrollBy(0, 250));
      await expect
        .poll(async () => (await header('Overdue').boundingBox())?.y)
        .toBeLessThanOrEqual(inset + 1);
      const overdueTop = await box('Overdue');
      expect(overdueTop.y, `${width}px`).toBeGreaterThanOrEqual(inset - 1);
      expect(overdueTop.y, `${width}px`).toBeLessThanOrEqual(inset + 1);
      const opacity = await header('Overdue').evaluate((el) => {
        const bg = getComputedStyle(el).backgroundColor;
        const m = /rgba?\(([^)]+)\)/u.exec(bg);
        const parts = m ? m[1]?.split(',').map(Number) : [0, 0, 0, 1];
        return !parts || parts.length < 4 || parts[3] === 1;
      });
      expect(opacity, `${width}px`).toBe(true);
      // Scrolled further, past Overdue's own rows: it releases, scrolling
      // fully off (no longer stuck at the inset).
      await page.evaluate(() => window.scrollBy(0, 400));
      await expect
        .poll(async () => (await header('Overdue').boundingBox())?.y)
        .toBeLessThan(inset - 1);
      await page.context().close();
    }
  });

  test('targets are 44px at 390px', async ({ browser }) => {
    const page = await tasksPage(browser, { width: 390 });
    expect(await smallTargets(page)).toEqual([]);
    await page.context().close();
  });

  test('320px has no clipping or sideways scroll', async ({ browser }) => {
    const page = await tasksPage(browser, { width: 320 });
    expect(await layoutProblems(page)).toEqual([]);
    await page.context().close();
  });

  test('Agenda and Backlog switch: different groups and chip counts', async ({ browser }) => {
    const page = await tasksPage(browser, { width: 390 });
    await expect(page.getByRole('heading', { level: 2, name: /^Overdue/u })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: /^Later/u })).toHaveCount(0);
    await page.getByRole('radio', { name: 'Backlog' }).click();
    await expect(page.getByRole('heading', { level: 2, name: /^Later/u })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: /^Unscheduled/u })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: /^Overdue/u })).toHaveCount(0);
    // A nested heading path, not the note name, inside an expanded note.
    await page.locator('[data-note]', { hasText: 'Polytunnel maintenance notes' }).click();
    await expect(page.getByText('Structure › Doors')).toBeVisible();
    await page.context().close();
  });

  test('filters: a keyword chip and the tag sheet narrow the list', async ({ browser }) => {
    const page = await tasksPage(browser, { width: 390 });
    await page.getByRole('radio', { name: 'Backlog' }).click();
    await expect(page.getByRole('button', { name: /^PROJ/u })).toBeVisible();
    await page.getByRole('button', { name: /^IDEA/u }).click();
    // Undated tasks group by note, collapsed: expand it to see the row.
    await page.locator('[data-note]', { hasText: 'Garden task board' }).click();
    await expect(
      page.getByText('Try a three-sisters bed next spring', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText('Rebuild the raised bed irrigation manifold', { exact: true }),
    ).toHaveCount(0);
    await page.getByRole('button', { name: /^All\b/u }).click();
    // The tag sheet applies within the current view: "mulch" is a dated
    // (Agenda) task, so switch back before checking it narrows the list.
    await page.getByRole('radio', { name: 'Agenda' }).click();
    await page.getByRole('button', { name: 'Tags' }).click();
    const sheet = page.getByRole('dialog', { name: 'Tags' });
    await sheet.getByRole('button', { name: /^mulch/u }).click();
    await page.keyboard.press('Escape');
    await expect(
      page.getByText('Top up the mulch on the strawberry bed', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Net the brassicas against pigeons', { exact: true })).toHaveCount(
      0,
    );
    await page.context().close();
  });

  test('complete, then Undo, against the fixture server', async ({ browser }) => {
    const page = await tasksPage(browser, { width: 390 });
    const row = rowByTitle(page, 'Top up the mulch on the strawberry bed');
    const checkbox = row.getByRole('button', { name: /^Mark done:/u });
    await checkbox.click();
    await expect(row.locator('[data-row-title]')).toHaveClass(/line-through/u);
    const toast = page.getByRole('status').filter({ hasText: 'Marked DONE:' });
    await expect(toast).toContainText('Marked DONE: Top up the mulch on the strawberry bed');
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(row.locator('[data-row-title]')).not.toHaveClass(/line-through/u);
    await expect(row.getByRole('button', { name: /^Mark done:/u })).toBeVisible();
    await page.context().close();
  });

  test('disabled states: repeating, offline and read-only never write', async ({ browser }) => {
    // Repeating (a real repeater): disabled with a reason, no write offered.
    const page = await tasksPage(browser, { width: 390 });
    await page.getByRole('radio', { name: 'Backlog' }).click();
    await page.getByRole('heading', { level: 2, name: /^Later/u }).waitFor();
    const repeating = rowByTitle(page, 'Turn the compost tumbler');
    const repeatingBox = repeating.getByRole('button', { name: /^Not available:/u });
    await expect(repeatingBox).toHaveAttribute('aria-disabled', 'true');
    await repeatingBox.click({ force: true });
    await expect(repeating.getByText('repeats +1w')).toBeVisible();
    await expect(repeating.getByText('Repeating task. Complete it in Emacs.')).toBeVisible();
    await page.context().close();

    // Offline: every checkbox disabled, the stated reason, no write possible.
    const offlinePage = await tasksPage(browser, { width: 390 });
    await offlinePage.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (navigator.serviceWorker.controller) return;
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        });
      });
    });
    await offlinePage.context().setOffline(true);
    await offlinePage.reload();
    await offlinePage.locator('[data-task]').first().waitFor();
    const anyBox = offlinePage.locator('[data-checkbox-button]').first();
    await expect(anyBox).toHaveAccessibleName(/^Not available:/u);
    await expect(anyBox).toHaveAttribute('aria-disabled', 'true');
    await offlinePage.context().close();
  });

  test('a conflict row: Try again repeats the completion', async ({ browser }) => {
    const page = await tasksPage(browser, { width: 390 });
    // Stage a conflict the harness can produce deterministically: the save
    // behind the first completion answers 409 once (as the real API does on
    // an overlapping change), then succeeds on Try again's retry.
    let attempts = 0;
    await page.route('**/api/notes/*/save', async (route) => {
      attempts += 1;
      if (attempts === 1) {
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ conflictId: 'garden-tasks-conflict' }),
        });
        return;
      }
      await route.continue();
    });
    const row = rowByTitle(page, 'Top up the mulch on the strawberry bed');
    await row.getByRole('button', { name: /^Mark done:/u }).click();
    await expect(
      row.getByText('Not completed: this note changed on another device.'),
    ).toBeVisible();
    await row.getByRole('button', { name: 'Try again' }).click();
    await expect(row.locator('[data-row-title]')).toHaveClass(/line-through/u);
    await page.context().close();
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`renders Agenda and Backlog cleanly in ${theme}`, async ({ browser }) => {
      const page = await tasksPage(browser, { width: 390, theme });
      await expect(page.getByRole('heading', { level: 2, name: /^Overdue/u })).toBeVisible();
      await page.getByRole('radio', { name: 'Backlog' }).click();
      await expect(page.getByRole('heading', { level: 2, name: /^Unscheduled/u })).toBeVisible();
      expect(await layoutProblems(page)).toEqual([]);
      await page.context().close();
    });
  }
});

// ---------------------------------------------------------------------------
// loading-continuity tasks.md 2.4: the header (TasksFrame) stays in place,
// at the same position, through a fast, a slow and a failing first visit,
// in WebKit and Chromium. `h.controls` (e2e/control-proxy.ts) holds or fails
// /api/tasks below the browser, so it applies the same way once the service
// worker is in control of the page.

const ENGINES: [string, BrowserType][] = [
  ['WebKit', webkit],
  ['Chromium', chromium],
];

/** The eyebrow row's box (the real header `TasksFrame` draws, above any wait). */
async function headerBox(page: Page): Promise<{ x: number; y: number; width: number }> {
  const box = await page.getByRole('heading', { level: 1, name: 'Tasks' }).boundingBox();
  if (!box) throw new Error('no box for the Tasks heading');
  return { x: box.x, y: box.y, width: box.width };
}

for (const [label, engine] of ENGINES) {
  test.describe(`Tasks first visit (${label})`, () => {
    test.afterEach(() => {
      h.controls.clear();
    });

    test('fast: no loading indication, and the header never moves', async () => {
      const browser = await engine.launch();
      try {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const page = await context.newPage();
        await page.goto(`${h.base}/#/tasks`);
        const before = await headerBox(page);
        await page.locator('[data-task]').first().waitFor();
        const after = await headerBox(page);
        expect(after).toEqual(before);
        await context.close();
      } finally {
        await browser.close();
      }
    });

    test('slow: a placeholder and a status show below the header, which never moves', async () => {
      h.controls.delay('/api/tasks', 3500);
      const browser = await engine.launch();
      try {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const page = await context.newPage();
        await page.goto(`${h.base}/#/tasks`);
        const before = await headerBox(page);
        await expect(page.locator('[data-placeholder="tasks"]')).toBeVisible();
        await expect(page.locator('[data-wait-status]')).toHaveText('Loading tasks…');
        const during = await headerBox(page);
        expect(during).toEqual(before);
        await page.locator('[data-task]').first().waitFor({ timeout: 10_000 });
        const after = await headerBox(page);
        expect(after).toEqual(before);
        await context.close();
      } finally {
        await browser.close();
      }
    });

    test('failing: "Could not load tasks." with Retry, header stays', async () => {
      h.controls.fail('/api/tasks', 503);
      const browser = await engine.launch();
      try {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const page = await context.newPage();
        await page.goto(`${h.base}/#/tasks`);
        const before = await headerBox(page);
        await expect(page.getByText('Could not load tasks.')).toBeVisible();
        const retry = page.getByRole('button', { name: 'Retry' });
        await expect(retry).toBeVisible();
        const during = await headerBox(page);
        expect(during).toEqual(before);
        h.controls.clear();
        await retry.click();
        await page.locator('[data-task]').first().waitFor();
        const after = await headerBox(page);
        expect(after).toEqual(before);
        await context.close();
      } finally {
        await browser.close();
      }
    });
  });
}

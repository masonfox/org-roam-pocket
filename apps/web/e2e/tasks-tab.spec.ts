/**
 * Tasks replaces Recent (task 3.2, change `add-tasks-tab`): the phone tab bar
 * now reads Today, Find, New, Tasks, More (no Recent tab), and Find's default
 * list carries the Recent notes the old Recent tab used to show (search spec,
 * "Recent notes by default"). Real browser, built app.
 *
 * Further tests land here as later groups of this change build them (4.3's
 * date-styling checks, 6.4's touch targets, 8.1's full Tasks flows).
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, themeInit } from './audit.ts';
import { CLOCK, SCREENS, load, type Ctx } from './screens.ts';

let h: AppHarness;
let ctx: Ctx;

test.beforeAll(async () => {
  h = await startAppHarness();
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
    await expect(links).toHaveText(['Today', 'Find', 'New', 'Tasks', 'More']);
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
    'Find',
    'New note',
    'Tasks',
    'More',
  ]);
  await expect(page.locator('nav:not(aside nav)[aria-label="Primary"]')).toBeHidden();
  await page.context().close();
});

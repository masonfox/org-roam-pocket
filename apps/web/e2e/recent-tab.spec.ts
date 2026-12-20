/**
 * The Recent tab (change `recent-tab`): Today no longer has a Recently edited
 * list; phones get a fifth tab, Recent, that lists what the sidebar lists;
 * the sidebar (1024px and above) is unchanged. Real browser, built app.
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

/** A fresh page at `width` (iPhone SE 1st gen is 320; 375 and 390 are common), after opening `visit`. */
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
  test(`the 5 tabs fit at ${width}px: equal columns, labels whole, targets at least 44px`, async ({
    browser,
  }) => {
    const page = await show(browser, 'today', width);
    const links = tabBar(page).getByRole('link');
    await expect(links).toHaveText(['Today', 'Find', 'New', 'Recent', 'More']);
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

test('tapping Recent opens the list: the same notes, in the same order, as the sidebar', async ({
  browser,
}) => {
  // The sidebar's list at desktop width.
  const wide = await show(browser, 'today', 1280);
  const sidebar = await wide.locator('aside [data-recent-row]').allTextContents();
  expect(sidebar.length).toBeGreaterThan(0);
  expect(sidebar.slice(0, 3)).toEqual(['Pat Sample', 'Compost basics', 'Herb Garden (MOC)']);
  await wide.context().close();

  const page = await show(browser, 'today', 390);
  await tabBar(page).getByRole('link', { name: 'Recent' }).click();
  await expect(page).toHaveURL(/#\/recent$/u);
  await expect(page.getByRole('heading', { level: 1, name: 'Recent' })).toBeVisible();
  await expect(tabBar(page).getByRole('link', { name: 'Recent' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(await page.locator('#main [data-recent-row]').allTextContents()).toEqual(sidebar);
  // A row opens its note.
  await page.locator('#main [data-recent-row]').first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pat Sample' })).toBeVisible();
  await page.context().close();
});

for (const width of [390, 1280]) {
  test(`Today has no Recently edited section at ${width}px`, async ({ browser }) => {
    const page = await show(browser, 'today', width);
    await expect(page.locator('[data-topic]').first()).toBeVisible();
    await expect(page.getByText(/recently edited/iu)).toHaveCount(0);
    await page.context().close();
  });
}

test('desktop: the sidebar keeps its Recent list and gains no Recent link; no tab bar', async ({
  browser,
}) => {
  const page = await show(browser, 'today', 1280);
  const aside = page.locator('aside');
  await expect(aside.getByRole('heading', { name: 'Recent' })).toBeVisible();
  await expect(aside.getByRole('navigation', { name: 'Primary' }).getByRole('link')).toHaveText([
    'Today',
    'Find',
    'New note',
    'More',
  ]);
  await expect(page.locator('nav:not(aside nav)[aria-label="Primary"]')).toBeHidden();
  await page.context().close();
});

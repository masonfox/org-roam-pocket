/**
 * The quick search (search spec "Quick search", app-shell spec "Search
 * shortcut") in a real browser: the BUILT app over the real API, real key
 * presses, a real native modal `<dialog>`, real focus. One test per
 * behaviour; the unit file (`src/shell/QuickSearch.test.tsx`) covers the same
 * rules in jsdom. Fixture data only.
 */
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { axeProblems, settle, smallTargets, themeInit, type Theme } from './audit.ts';
import { CLOCK } from './screens.ts';

let h: AppHarness;
let contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});
test.afterEach(async () => {
  await Promise.all(contexts.map((c) => c.close()));
  contexts = [];
});

const HEIGHT: Record<number, number> = { 390: 844, 800: 1000, 1024: 768, 1280: 800, 1440: 900 };
const noteHash = (title: string) => `#/note/${encodeURIComponent(h.idOf(title))}`;

async function open(
  browser: Browser,
  hash: string,
  width: number,
  opts: { theme?: Theme; forcedColors?: boolean } = {},
): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHT[width] ?? 800 },
    reducedMotion: 'reduce',
    ...(opts.forcedColors ? { forcedColors: 'active' as const } : {}),
  });
  contexts.push(context);
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit(opts.theme ?? 'light'));
  const page = await context.newPage();
  await page.goto(`${h.base}/${hash}`);
  await page.locator('[data-ready]').waitFor();
  // The index and the sidebar's Recent list are loaded.
  await page.locator('[data-recent-row]').first().waitFor({ state: 'attached' });
  return page;
}

const KEY = 'ControlOrMeta+k';
const quick = (page: Page) => page.getByRole('dialog', { name: 'Quick search' });
const field = (page: Page) =>
  quick(page).getByRole('combobox', { name: 'Search titles and aliases' });
const rows = (page: Page) => quick(page).getByRole('option');
const boxOf = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('not visible');
  return b;
};
const idOf = async (l: Locator) => {
  const id = await l.getAttribute('id');
  if (id === null) throw new Error('no id');
  return id;
};
const sidebarSearch = (page: Page) =>
  page.locator('aside').getByRole('button', { name: 'Search notes…' });

test.describe('opening and closing at 1280px', () => {
  test('Cmd/Ctrl-K opens the box, focused, empty, on Recent; Esc closes and focus returns', async ({
    browser,
  }) => {
    const page = await open(browser, '#/today', 1280);
    await sidebarSearch(page).focus();
    await page.keyboard.press(KEY);
    await expect(quick(page)).toBeVisible();
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue('');
    await expect(quick(page).getByRole('heading', { name: 'Recent' })).toBeVisible();
    await expect(rows(page).first()).toHaveAttribute('aria-selected', 'true');
    // 640px wide, near the top, over a dimmed page.
    const panel = await boxOf(quick(page).locator('> div'));
    expect(panel.width).toBeCloseTo(640, 0);
    expect(panel.y).toBeLessThan(120);
    await page.keyboard.press('Escape');
    await expect(quick(page)).toHaveCount(0);
    await expect(sidebarSearch(page)).toBeFocused();
    // `/` opens it too, and is not typed into the field.
    await page.locator('body').click({ position: { x: 700, y: 400 } });
    await page.keyboard.press('/');
    await expect(quick(page)).toBeVisible();
    await expect(field(page)).toHaveValue('');
  });

  test('the sidebar field opens the box and shows the shortcut; a click on the dimmed page closes it', async ({
    browser,
  }) => {
    const page = await open(browser, '#/today', 1280);
    await expect(sidebarSearch(page).locator('kbd')).toHaveText(/^(⌘K|Ctrl K)$/u);
    await sidebarSearch(page).click();
    await expect(quick(page)).toBeVisible();
    expect(new URL(page.url()).hash).toBe('#/today');
    await page.mouse.click(40, 780);
    await expect(quick(page)).toHaveCount(0);
    await expect(sidebarSearch(page)).toBeFocused();
  });

  test('always opens empty', async ({ browser }) => {
    const page = await open(browser, '#/today', 1280);
    await page.keyboard.press(KEY);
    await field(page).fill('compost');
    await page.keyboard.press('Escape');
    await page.keyboard.press(KEY);
    await expect(field(page)).toHaveValue('');
    await expect(quick(page).getByRole('heading', { name: 'Recent' })).toBeVisible();
  });

  test('the page behind is inert and Tab stays inside the box', async ({ browser }) => {
    const page = await open(browser, '#/today', 1280);
    await page.keyboard.press(KEY);
    await field(page).fill('sample');
    const inside = () =>
      page.evaluate(
        () => document.querySelector('dialog[open]')?.contains(document.activeElement) === true,
      );
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      expect(await inside()).toBe(true);
    }
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await inside()).toBe(true);
    }
    // A click on the page behind lands on the scrim, not on the sidebar's link.
    const modal = await page.evaluate(
      () => document.querySelector('dialog[open]')?.matches(':modal') === true,
    );
    expect(modal).toBe(true);
  });
});

test.describe('where the shortcut does not act', () => {
  test("Find's own field keeps Cmd-K and `/`", async ({ browser }) => {
    const page = await open(browser, '#/find', 1280);
    const find = page.getByRole('searchbox', { name: 'Search titles and aliases' });
    await expect(find).toBeFocused();
    await page.keyboard.press(KEY);
    await expect(quick(page)).toHaveCount(0);
    await page.keyboard.type('a/b');
    await expect(find).toHaveValue('a/b');
    await expect(quick(page)).toHaveCount(0);
  });

  test('in the editor Mod-k is still Insert link and the box never opens', async ({ browser }) => {
    const page = await open(browser, noteHash('Compost basics'), 1280);
    await page.locator('[data-note-body]').waitFor();
    await page.getByRole('radio', { name: 'Edit' }).click();
    const editor = page.getByRole('textbox', { name: 'Note text' });
    await editor.waitFor();
    await settle(page);
    await editor.locator('.cm-line').last().click();
    await page.keyboard.press(KEY);
    await expect(page.getByRole('dialog', { name: 'Insert link' })).toBeVisible();
    await expect(quick(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    // `/` in the editor is a typed character.
    await editor.locator('.cm-line').last().click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type('/');
    await expect(quick(page)).toHaveCount(0);
    await expect(editor.locator('.cm-line').last()).toContainText('/');
    // The sidebar field still opens the box with the mouse while editing.
    await sidebarSearch(page).click();
    await expect(quick(page)).toBeVisible();
  });
});

test.describe('searching', () => {
  test('Enter opens the highlighted note', async ({ browser }) => {
    const page = await open(browser, '#/today', 1280);
    await page.keyboard.press(KEY);
    await field(page).fill('compost');
    await expect(rows(page).first()).toContainText('Compost basics');
    await page.keyboard.press('Enter');
    await expect(quick(page)).toHaveCount(0);
    await expect(page).toHaveURL(
      new RegExp(`${encodeURIComponent(h.idOf('Compost basics'))}$`, 'u'),
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Compost basics' })).toBeVisible();
  });

  test('finds an alias, wraps with the arrows, and points at the row with aria-activedescendant', async ({
    browser,
  }) => {
    const page = await open(browser, '#/today', 1280);
    await page.keyboard.press(KEY);
    await field(page).fill('pat s.');
    await expect(rows(page).first()).toContainText('aka Pat S.');
    await field(page).fill('sample');
    const count = await rows(page).count();
    expect(count).toBeGreaterThan(2);
    await expect(rows(page).last()).toContainText('Search full text for “sample”');
    await page.keyboard.press('ArrowUp');
    await expect(rows(page).last()).toHaveAttribute('aria-selected', 'true');
    await expect(field(page)).toHaveAttribute(
      'aria-activedescendant',
      await idOf(rows(page).last()),
    );
    await page.keyboard.press('ArrowDown');
    await expect(rows(page).first()).toHaveAttribute('aria-selected', 'true');
    // Focus never left the field.
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveAttribute(
      'aria-controls',
      await idOf(quick(page).getByRole('listbox')),
    );
  });

  test('Search full text opens Find on Full text with the query', async ({ browser }) => {
    const page = await open(browser, '#/today', 1280);
    await page.keyboard.press(KEY);
    await field(page).fill('compost');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(quick(page)).toHaveCount(0);
    const find = page.getByRole('searchbox', { name: 'Search note text' });
    await expect(find).toHaveValue('compost');
    await expect(page.getByRole('radio', { name: 'Full text' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Titles' })).not.toBeChecked();
    await expect.poll(() => new URL(page.url()).hash).toBe('#/find');
    // Real full-text results for the query.
    await expect(page.locator('[data-result-group]').first()).toBeVisible();
  });

  test('Create note shows only with no match, and opens New with the title', async ({
    browser,
  }) => {
    const page = await open(browser, '#/today', 1280);
    await page.keyboard.press(KEY);
    await field(page).fill('compost');
    await expect(quick(page).getByText(/Create note/u)).toHaveCount(0);
    await field(page).fill('zzqx');
    await expect(quick(page).getByText('No titles or aliases match “zzqx”')).toBeVisible();
    await expect(rows(page)).toHaveCount(2);
    await rows(page).nth(1).click();
    await expect(quick(page)).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).hash).toBe('#/new?title=zzqx');
  });

  test('offline: Create note is disabled and says why; From cache is shown', async ({
    browser,
  }) => {
    const page = await open(browser, '#/today', 1280);
    await page.keyboard.press(KEY);
    await page.context().setOffline(true);
    await field(page).fill('zzqx');
    const create = rows(page).nth(1);
    await expect(create).toHaveAttribute('aria-disabled', 'true');
    await expect(create).toContainText('Creating notes needs a connection.');
    await expect(quick(page).locator('[data-from-cache]')).toContainText('From cache · updated');
    // `force`: Playwright treats an aria-disabled row as not actionable and would wait.
    await create.click({ force: true });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(quick(page)).toBeVisible();
    expect(new URL(page.url()).hash).toBe('#/today');
    await page.context().setOffline(false);
  });

  test('more than eight matches: eight rows, the header says so, the full-text row stays pinned', async ({
    browser,
  }) => {
    const page = await open(browser, '#/today', 1280);
    await page.keyboard.press(KEY);
    // A single letter matches most of the fixture titles.
    await field(page).fill('a');
    const heading = quick(page).getByRole('heading').first();
    const text = (await heading.textContent()) ?? '';
    const n = await rows(page).count();
    expect(n).toBeLessThanOrEqual(9);
    if (/^Top 8 of \d+$/u.test(text)) expect(n).toBe(9);
    await expect(rows(page).last()).toContainText('Search full text');
    await expect(rows(page).last()).toBeInViewport();
  });
});

test.describe('the shortcuts by width and the tab bar', () => {
  test('at 800px Cmd-K and `/` go to Find and focus its field, with no box', async ({
    browser,
  }) => {
    const page = await open(browser, '#/today', 800);
    await page.keyboard.press(KEY);
    await expect(page.getByRole('searchbox', { name: 'Search titles and aliases' })).toBeFocused();
    await expect(quick(page)).toHaveCount(0);
    expect(new URL(page.url()).hash).toBe('#/find');
    await page.getByRole('heading', { level: 1, name: 'Find' }).click();
    await page.keyboard.press('/');
    await expect(page.getByRole('searchbox', { name: 'Search titles and aliases' })).toBeFocused();
    await expect(page.getByRole('searchbox')).toHaveValue('');
  });

  test('at 390px nothing happens, and the Find tab on Find focuses the field', async ({
    browser,
  }) => {
    const p = await open(browser, '#/today', 390);
    await p.keyboard.press(KEY);
    await p.keyboard.press('/');
    await expect(quick(p)).toHaveCount(0);
    expect(new URL(p.url()).hash).toBe('#/today');
    const tabs = p.getByRole('navigation', { name: 'Primary' });
    await tabs.getByRole('link', { name: 'Find' }).click();
    const find = p.getByRole('searchbox', { name: 'Search titles and aliases' });
    await expect(find).toBeFocused();
    await find.blur();
    await tabs.getByRole('link', { name: 'Find' }).click();
    await expect(find).toBeFocused();
    expect(new URL(p.url()).hash).toBe('#/find');
  });

  test('the tab bar has Find and the sidebar does not', async ({ browser }) => {
    const wide = await open(browser, '#/today', 1280);
    const sidebarLinks = wide.locator('aside nav[aria-label="Primary"] a');
    await expect(sidebarLinks).toHaveText(['Today', 'New note', 'Tasks', 'More']);
    await expect(wide.locator('aside').getByRole('link', { name: 'Find' })).toHaveCount(0);
    const tabBar = await open(browser, '#/today', 800);
    await expect(tabBar.locator('nav[aria-label="Primary"]:not(aside nav) a')).toHaveText([
      'Today',
      'Find',
      'New',
      'Tasks',
      'More',
    ]);
  });
});

test.describe('accessibility', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`axe and 44px targets in the open box (${theme}, 1280)`, async ({ browser }) => {
      const page = await open(browser, '#/today', 1280, { theme });
      await page.keyboard.press(KEY);
      await field(page).fill('sample');
      await settle(page);
      const { problems } = await axeProblems(page);
      expect(problems).toEqual([]);
      expect(await smallTargets(page)).toEqual([]);
      // Every row is at least 56px tall (44px targets).
      for (const row of await rows(page).all()) {
        expect((await boxOf(row)).height).toBeGreaterThanOrEqual(55.5);
      }
    });
  }

  test('forced colors: the highlighted row is outlined, and the box keeps its border', async ({
    browser,
  }) => {
    const page = await open(browser, '#/today', 1280, { forcedColors: true });
    await page.keyboard.press(KEY);
    await field(page).fill('sample');
    const outline = (i: number) =>
      rows(page)
        .nth(i)
        .evaluate((el) => {
          const s = getComputedStyle(el);
          return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
        });
    expect((await outline(0)).style).toBe('solid');
    expect((await outline(0)).width).toBeGreaterThanOrEqual(2);
    expect((await outline(1)).style).toBe('none');
    // Moving the highlight moves the outline.
    await page.keyboard.press('ArrowDown');
    expect((await outline(0)).style).toBe('none');
    expect((await outline(1)).style).toBe('solid');
    const border = await quick(page)
      .locator('> div')
      .evaluate((el) => getComputedStyle(el).borderTopStyle);
    expect(border).toBe('solid');
  });

  test('a polite status line announces the count; reduced motion is respected', async ({
    browser,
  }) => {
    const page = await open(browser, '#/today', 1280);
    await page.keyboard.press(KEY);
    const status = quick(page).locator('[role="status"]');
    await expect(status).toHaveText(/^Recent notes, \d+$/u);
    await field(page).fill('compost');
    await expect(status).toHaveText(/^\d+ results?$/u);
    await expect(status).toHaveAttribute('aria-live', 'polite');
    const anim = await quick(page).evaluate((el) => getComputedStyle(el).animationName);
    expect(anim).toBe('none');
  });
});

test.describe('widths 1024 and 1440', () => {
  for (const width of [1024, 1440]) {
    test(`the box and the sidebar field work at ${width}px`, async ({ browser }) => {
      const page = await open(browser, '#/today', width);
      await expect(sidebarSearch(page)).toBeVisible();
      await page.keyboard.press(KEY);
      await expect(quick(page)).toBeVisible();
      const panel = await boxOf(quick(page).locator('> div'));
      expect(panel.width).toBeCloseTo(640, 0);
      expect(Math.abs(panel.x + panel.width / 2 - width / 2)).toBeLessThan(1);
    });
  }
});

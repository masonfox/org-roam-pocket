/**
 * The desktop sidebar and the note's side column (conformance batch B6,
 * finding C37) in a real browser: COMPUTED styles and boxes on the built app
 * at 1024, 1280 and 1440 px, one test per part of the finding, then a phone test
 * (390 x 844) that the batch leaves the phone layout as it was.
 */
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { settle, themeInit } from './audit.ts';
import { CLOCK } from './screens.ts';

let h: AppHarness;

test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

const WIDE = [1024, 1280, 1440] as const;
const HEIGHT: Record<number, number> = { 390: 844, 1024: 768, 1280: 800, 1440: 900 };

/** The fixture note with a parent MOC, and that MOC (which has none). */
const CHILD = 'Pat Sample';
const MAP = 'Sample Garden (MOC)';
const noteHash = (title: string) => `#/note/${encodeURIComponent(h.idOf(title))}`;

/** A new page at `hash` and `width`. Close its context after. */
async function open(browser: Browser, hash: string, width: number): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHT[width] ?? 800 },
    reducedMotion: 'reduce',
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit('light'));
  const page = await context.newPage();
  await page.goto(`${h.base}/${hash}`);
  await page.locator('[data-ready]').waitFor();
  return page;
}

async function openNote(browser: Browser, title: string, width: number): Promise<Page> {
  const page = await open(browser, noteHash(title), width);
  await page.getByRole('heading', { level: 1, name: title }).waitFor();
  await settle(page);
  return page;
}

/** A token's computed value, through a probe element. */
async function token(page: Page, name: string, prop: 'color' | 'border-top-left-radius') {
  return page.evaluate(
    ([n, p]) => {
      const probe = document.createElement('div');
      probe.style.setProperty(p as string, `var(${n})`);
      document.body.append(probe);
      const v = getComputedStyle(probe).getPropertyValue(p as string);
      probe.remove();
      return v;
    },
    [name, prop] as const,
  );
}
const color = (page: Page, name: string) => token(page, name, 'color');

const style = (l: Locator, prop: string) =>
  l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const family = async (l: Locator) =>
  ((await style(l, 'font-family')).split(',')[0] ?? '').replace(/"/gu, '').trim();
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('not visible');
  return b;
};

const sidebar = (page: Page) => page.locator('aside').first();

for (const width of WIDE) {
  test.describe(`C37 at ${width}px`, () => {
    test('a title set on Settings heads the sidebar at once, survives a reload, and a long one wraps inside the rail', async ({
      browser,
    }) => {
      const page = await open(browser, '#/settings', width);
      const title = sidebar(page).locator('[data-sidebar-title]');
      await expect(title).toHaveText('Notes');
      const field = page.getByRole('textbox', { name: 'Sidebar title' });
      const long = 'Garden Notes And Field Observations 2026 Spring'; // cut to 40 on save
      await field.fill(long);
      await field.press('Enter');
      const saved = long.slice(0, 40).trim();
      await expect(title).toHaveText(saved);
      // The long title wraps within the 17rem rail and does not push past it.
      const rail = await box(sidebar(page));
      const t = await box(title);
      expect(t.x + t.width).toBeLessThanOrEqual(rail.x + rail.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await page.reload();
      await expect(sidebar(page).locator('[data-sidebar-title]')).toHaveText(saved);
      // Blank resets to the default.
      const again = page.getByRole('textbox', { name: 'Sidebar title' });
      await again.fill('   ');
      await again.press('Enter');
      await expect(sidebar(page).locator('[data-sidebar-title]')).toHaveText('Notes');
      await page.context().close();
    });

    test("the title is the server's: set in one browser context, a fresh one (empty storage) shows it; offline locks the field", async ({
      browser,
    }) => {
      const first = await open(browser, '#/settings', width);
      const field = first.getByRole('textbox', { name: 'Sidebar title' });
      await field.fill('Shared Garden');
      await field.press('Enter');
      await expect(sidebar(first).locator('[data-sidebar-title]')).toHaveText('Shared Garden');
      // The server has it (what the second device reads).
      await expect
        .poll(async () => (await (await fetch(`${h.base}/api/settings`)).json()).sidebarTitle)
        .toBe('Shared Garden');
      // A second device: a new context with nothing stored. Its first paint has no copy, then the server's wins.
      const second = await open(browser, '#/today', width);
      await expect(sidebar(second).locator('[data-sidebar-title]')).toHaveText('Shared Garden');
      // Offline, the field cannot change it and says so; nothing is queued.
      await second.goto(`${h.base}/#/settings`);
      await second.context().setOffline(true);
      await second.evaluate(() => window.dispatchEvent(new Event('offline')));
      await expect(second.getByRole('textbox', { name: 'Sidebar title' })).toBeDisabled();
      await expect(second.getByText('Connect to change')).toBeVisible();
      // Still shown offline, from this device's copy.
      await expect(sidebar(second).locator('[data-sidebar-title]')).toHaveText('Shared Garden');
      await second.context().close();
      // Back to the default for the tests after this one.
      await field.fill('');
      await field.press('Enter');
      await expect(sidebar(first).locator('[data-sidebar-title]')).toHaveText('Notes');
      await expect
        .poll(async () => (await (await fetch(`${h.base}/api/settings`)).json()).sidebarTitle)
        .toBeNull();
      await first.context().close();
    });

    test('the old #/more address opens Settings with the address rewritten', async ({
      browser,
    }) => {
      const page = await open(browser, '#/more', width);
      await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
      expect(new URL(page.url()).hash).toBe('#/settings');
      await page.context().close();
    });

    test('the sidebar is titled "Notes", not the app name', async ({ browser }) => {
      const page = await openNote(browser, CHILD, width);
      const title = sidebar(page).locator('[data-sidebar-title]');
      await expect(title).toHaveText('Notes');
      await expect(sidebar(page).getByText('org-roam-pocket')).toHaveCount(0);
      await page.context().close();
    });

    test('a pill search field sits under the title and opens the quick search', async ({
      browser,
    }) => {
      const page = await openNote(browser, CHILD, width);
      const search = sidebar(page).getByRole('button', { name: 'Search notes…' });
      await expect(search).toBeVisible();
      expect(await style(search, 'border-top-left-radius')).toBe(
        await token(page, '--radius-pill', 'border-top-left-radius'),
      );
      expect(await style(search, 'border-top-width')).toBe('1px');
      expect(await style(search, 'border-top-color')).toBe(await color(page, '--border'));
      expect(await style(search, 'background-color')).toBe(await color(page, '--raised'));
      expect(await style(search, 'color')).toBe(await color(page, '--muted'));
      expect(await family(search)).toBe('Inter');
      const b = await box(search);
      expect(b.height).toBeGreaterThanOrEqual(44);
      // Under the title, above the areas.
      const titleBox = await box(sidebar(page).locator('[data-sidebar-title]'));
      const navBox = await box(sidebar(page).getByRole('navigation', { name: 'Primary' }));
      expect(b.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height - 1);
      expect(b.y + b.height).toBeLessThanOrEqual(navBox.y + 1);
      // It opens the quick search over the note; the page does not change.
      const url = page.url();
      await search.click();
      const field = page.getByRole('combobox', { name: 'Search titles and aliases' });
      await expect(field).toBeFocused();
      expect(page.url()).toBe(url);
      await page.context().close();
    });

    test('the current area sits on a sunken pill; Settings stays; a note marks no area', async ({
      browser,
    }) => {
      const page = await open(browser, '#/settings', width);
      const nav = sidebar(page).getByRole('navigation', { name: 'Primary' });
      // The current area (Find is not a sidebar entry any more: its search field opens the quick search).
      const find = nav.getByRole('link', { name: 'Settings' });
      await expect(find).toHaveAttribute('aria-current', 'page');
      expect(await style(find, 'background-color')).toBe(await color(page, '--sunken'));
      expect(await style(find, 'border-top-left-radius')).toBe(
        await token(page, '--radius-pill', 'border-top-left-radius'),
      );
      const today = nav.getByRole('link', { name: 'Today' });
      // No fill: as transparent as a probe with no background.
      expect(await style(today, 'background-color')).toBe(
        await page.evaluate(() => {
          const probe = document.body.appendChild(document.createElement('i'));
          const bg = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return bg;
        }),
      );
      expect(await style(today, 'color')).toBe(await color(page, '--muted'));
      await expect(nav.getByRole('link', { name: 'Settings' })).toBeVisible();
      await page.goto(`${h.base}/${noteHash(CHILD)}`);
      await page.getByRole('heading', { level: 1, name: CHILD }).waitFor();
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(0);
      await page.context().close();
    });

    test('under forced colors the current area keeps a visible outline; the others have none', async ({
      browser,
    }) => {
      const page = await open(browser, '#/settings', width);
      const nav = sidebar(page).getByRole('navigation', { name: 'Primary' });
      // The current area (Find is not a sidebar entry any more: its search field opens the quick search).
      const find = nav.getByRole('link', { name: 'Settings' });
      const today = nav.getByRole('link', { name: 'Today' });
      // Normal colours: no outline on either (the sunken pill is the cue).
      expect(await style(find, 'outline-style')).toBe('none');
      await page.emulateMedia({ forcedColors: 'active' });
      expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
      expect(await style(find, 'outline-style')).toBe('solid');
      expect(await style(find, 'outline-width')).toBe('1px');
      expect(await style(today, 'outline-style')).toBe('none');
      // Keyboard focus on the current area: the 2px focus ring with its 2px
      // offset, not the 1px cue (theming spec, "a 2px accent focus ring").
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab');
        if (await find.evaluate((el) => el === document.activeElement)) break;
      }
      await expect(find).toBeFocused();
      expect(await find.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
      expect(await style(find, 'outline-width')).toBe('2px');
      expect(await style(find, 'outline-offset')).toBe('2px');
      // Unfocused again, the 1px cue is back.
      await page.keyboard.press('Tab');
      await expect(find).not.toBeFocused();
      expect(await style(find, 'outline-style')).toBe('solid');
      expect(await style(find, 'outline-width')).toBe('1px');
      await page.context().close();
    });

    test('Recent rows are one line of muted Inter with the title only', async ({ browser }) => {
      const page = await openNote(browser, CHILD, width);
      const rows = sidebar(page).locator('[data-recent-row]');
      expect(await rows.count()).toBeGreaterThan(1);
      const first = rows.first();
      await expect(first).toHaveText(CHILD);
      for (let i = 0; i < (await rows.count()); i++) {
        const row = rows.nth(i);
        expect(await family(row)).toBe('Inter');
        expect(await style(row, 'color')).toBe(await color(page, '--muted'));
        // One line: the row is its 44px target, not a title over a type label.
        expect((await box(row)).height).toBe(44);
        await expect(row.locator('[data-type-label], .font-reading')).toHaveCount(0);
      }
      await page.context().close();
    });

    test('the footer reads "All changes saved" by the saved dot, with no "Sync" label', async ({
      browser,
    }) => {
      const page = await openNote(browser, CHILD, width);
      const footer = sidebar(page).locator('[data-sidebar-footer]');
      const text = footer.getByText('All changes saved');
      await expect(text).toBeVisible();
      await expect(footer.getByText('Sync', { exact: true })).toHaveCount(0);
      const status = footer.locator('[data-status="saved"]');
      await expect(status.locator('svg[data-glyph="dot"]')).toBeVisible();
      expect(await style(status, 'color')).toBe(await color(page, '--status-saved'));
      // The dot leads the text on one line.
      const dot = await box(status.locator('svg'));
      const t = await box(text);
      expect(dot.x).toBeLessThan(t.x);
      expect(Math.abs(dot.y + dot.height / 2 - (t.y + t.height / 2))).toBeLessThanOrEqual(2);
      // At the sidebar's bottom.
      const aside = await box(sidebar(page));
      expect(t.y + t.height).toBeGreaterThan(aside.y + aside.height - 60);
      await page.context().close();
    });

    test('a note has no "‹ Back" top bar; an area keeps its title bar', async ({ browser }) => {
      const page = await openNote(browser, CHILD, width);
      await expect(page.locator('header:not([data-note-header])')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0);
      await expect(page.locator('[data-back-link]')).toBeHidden();
      // The note's row is the first thing in main.
      const main = await box(page.locator('#main'));
      const row = await box(page.locator('[data-note-row]'));
      expect(row.y - main.y).toBeLessThanOrEqual(40);
      await page.goto(`${h.base}/#/find`);
      await expect(page.locator('header:not([data-note-header])')).toBeVisible();
      await page.context().close();
    });

    test('the side column is PARENT (a link to the parent MOC), OUTLINE, then LINKED FROM', async ({
      browser,
    }) => {
      const page = await openNote(browser, CHILD, width);
      const rail = page.getByRole('complementary', { name: 'About this note' });
      const parent = rail.locator('[data-rail-parent]');
      await expect(parent).toBeVisible();
      const heading = parent.getByRole('heading', { name: 'Parent' });
      expect(await style(heading, 'text-transform')).toBe('uppercase');
      expect(await style(heading, 'color')).toBe(await color(page, '--muted'));
      const link = parent.getByRole('link', { name: MAP });
      expect(await style(link, 'color')).toBe(await color(page, '--accent'));
      expect(await family(link)).toBe('Inter');
      const outline = rail.getByRole('navigation', { name: 'Outline' });
      const linked = rail.getByRole('heading', { name: /^Linked from/u });
      const p = await box(parent);
      const o = await box(outline);
      const l = await box(linked);
      // Beside the text, in this order, top first.
      const article = await box(page.locator('article').first());
      expect(p.x).toBeGreaterThan(article.x + article.width);
      expect(p.y).toBeLessThan(o.y);
      expect(o.y).toBeLessThan(l.y);
      await link.click();
      await page.getByRole('heading', { level: 1, name: MAP }).waitFor();
      await page.context().close();
    });

    test('a note without a parent MOC has no PARENT section', async ({ browser }) => {
      const page = await openNote(browser, MAP, width);
      const rail = page.getByRole('complementary', { name: 'About this note' });
      await expect(rail.locator('[data-rail-parent]')).toHaveCount(0);
      await expect(rail.getByRole('heading', { name: 'Parent' })).toHaveCount(0);
      await page.context().close();
    });
  });
}

test('C37 leaves the phone (390 x 844) as it was: no sidebar, the note back link, the parent in the header only', async ({
  browser,
}) => {
  const page = await openNote(browser, CHILD, 390);
  // The sidebar and the wide header are not drawn.
  await expect(page.locator('aside').first()).toBeHidden();
  expect(await style(page.locator('aside').first(), 'display')).toBe('none');
  await expect(page.locator('header:not([data-note-header])')).toBeHidden();
  // The tab bar and the note's "‹ <previous screen>" row stay.
  await expect(page.getByRole('navigation', { name: 'Primary' }).last()).toBeVisible();
  const back = page.locator('[data-back-link]');
  await expect(back).toBeVisible();
  expect(await style(back, 'color')).toBe(await color(page, '--muted'));
  // The status stays on the note's row.
  await expect(page.locator('[data-note-row] [data-status]')).toBeVisible();
  // The parent is in the header's "in <parent>"; the side column has no PARENT
  // and no outline, and Linked from follows the text as before.
  await expect(page.locator('[data-parent]')).toBeVisible();
  const rail = page.getByRole('complementary', { name: 'About this note' });
  await expect(rail.locator('[data-rail-parent]')).toBeHidden();
  await expect(rail.getByRole('heading', { name: 'Parent' })).toBeHidden();
  await expect(rail.getByRole('navigation', { name: 'Outline' })).toBeHidden();
  const linked = rail.getByRole('heading', { name: /^Linked from/u });
  await expect(linked).toBeVisible();
  const article = await box(page.locator('article').first());
  expect((await box(linked)).y).toBeGreaterThan(article.y + article.height);
  // The rail is a single column below the text, inside the 20px gutter.
  const r = await box(rail);
  expect(r.x).toBe(20);
  expect(r.width).toBe(350);
  // No horizontal scroll.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.context().close();
});

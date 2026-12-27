/**
 * The collapsible sidebar (app-shell spec, "Collapsible sidebar" to "Sidebar
 * shortcut setting") in a real browser: the BUILT app over the real API, real
 * key presses and focus. Test names start with their acceptance criterion
 * (openspec/changes/collapsible-sidebar/decision.md). Fixture data only.
 * `SIDEBAR_SHOTS=<dir>` also writes the captures there.
 */
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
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

const HEIGHT: Record<number, number> = { 390: 844, 820: 1180, 1023: 768, 1024: 768, 1280: 800 };
const NOTE = 'Pat Sample';
const noteHash = () => `#/note/${encodeURIComponent(h.idOf(NOTE))}`;
const TOGGLE = 'ControlOrMeta+Backslash';

async function open(
  browser: Browser,
  hash: string,
  width = 1280,
  opts: { theme?: Theme; collapsed?: boolean } = {},
): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHT[width] ?? 800 },
    reducedMotion: 'reduce',
  });
  contexts.push(context);
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit(opts.theme ?? 'light'));
  if (opts.collapsed) {
    await context.addInitScript(() => localStorage.setItem('orp-sidebar-collapsed', '1'));
  }
  const page = await context.newPage();
  await page.goto(`${h.base}/${hash}`);
  await page.locator('[data-ready]').waitFor();
  return page;
}

const aside = (page: Page) => page.locator('aside[data-sidebar]');
const hide = (page: Page) => page.getByRole('button', { name: 'Hide sidebar' });
const show = (page: Page) => page.getByRole('button', { name: 'Show sidebar' });
const quick = (page: Page) => page.getByRole('dialog', { name: 'Quick search' });
const stored = (page: Page) =>
  page.evaluate(() => localStorage.getItem('orp-sidebar-collapsed') ?? 'shown');
const noteTitle = (page: Page) => page.getByRole('heading', { level: 1, name: NOTE });
const sidebarRow = (page: Page) => page.getByRole('group', { name: 'Show or hide the sidebar' });
const change = (page: Page) =>
  sidebarRow(page).getByRole('button', { name: /Change shortcut|Press the new shortcut/u });
const shortcutBox = (page: Page) =>
  page.getByRole('checkbox', { name: 'Show or hide the sidebar' });

test('AC2: the button hides the sidebar and a note screen can bring it back', async ({
  browser,
}) => {
  const page = await open(browser, '#/today');
  await hide(page).click();
  await expect(aside(page)).toHaveCount(0);
  await expect(show(page)).toBeFocused();
  // Fully hidden, no rail: the content has the whole width.
  expect(
    await page.evaluate(() => document.querySelector('#main')?.parentElement?.clientWidth),
  ).toBe(1280);
  await page.goto(`${h.base}/${noteHash()}`);
  await noteTitle(page).waitFor();
  await expect(show(page)).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(show(page)).toBeInViewport();
  // A note keeps no bar with a rule (C37).
  await expect(page.getByRole('banner')).toHaveCSS('border-bottom-width', '0px');
  await show(page).click();
  await expect(aside(page)).toBeVisible();
  await expect(hide(page)).toBeFocused();
  await expect(page.getByRole('banner')).toHaveCount(0);
});

test('AC3: the collapsed state survives a reload', async ({ browser }) => {
  const page = await open(browser, '#/today');
  await hide(page).click();
  await page.reload();
  await page.locator('[data-ready]').waitFor();
  await expect(show(page)).toBeVisible();
  await expect(aside(page)).toHaveCount(0);
  await show(page).click();
  await page.reload();
  await page.locator('[data-ready]').waitFor();
  await expect(aside(page)).toBeVisible();
});

test('AC4: the shortcut toggles from the note editor without changing the text', async ({
  browser,
}) => {
  const page = await open(browser, noteHash());
  await noteTitle(page).waitFor();
  await page.getByRole('radio', { name: 'Edit' }).click();
  const content = page.locator('.cm-content');
  await content.click();
  await expect(content).toBeFocused();
  const before = await content.innerText();
  await page.keyboard.press(TOGGLE);
  await expect(aside(page)).toHaveCount(0);
  await expect(content).toBeFocused();
  expect(await content.innerText()).toBe(before);
  await page.keyboard.press(TOGGLE);
  await expect(aside(page)).toBeVisible();
  await expect(content).toBeFocused();
  expect(await content.innerText()).toBe(before);
});

test('AC4: the shortcut toggles from a text field on Settings', async ({ browser }) => {
  const page = await open(browser, '#/settings');
  const field = page.getByRole('textbox', { name: 'Sidebar title' });
  await field.click();
  await page.keyboard.press(TOGGLE);
  await expect(show(page)).toBeVisible();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
});

test('AC5: nothing happens under an open dialog', async ({ browser }) => {
  const page = await open(browser, '#/today');
  await page.keyboard.press('ControlOrMeta+k');
  await expect(quick(page)).toBeVisible();
  await page.keyboard.press(TOGGLE);
  await page.keyboard.press('Escape');
  await expect(quick(page)).toHaveCount(0);
  await expect(aside(page)).toBeVisible();
  expect(await stored(page)).toBe('shown');
});

test('AC6: a rebound shortcut toggles, the default no longer does, also after a reload', async ({
  browser,
}) => {
  const page = await open(browser, '#/settings/shortcuts');
  await change(page).click();
  await page.keyboard.press('Control+Alt+j');
  await expect(sidebarRow(page).locator('[data-shortcut-value]')).toHaveText(/J$/u);
  await page.reload();
  await page.locator('[data-ready]').waitFor();
  await expect(sidebarRow(page).locator('[data-shortcut-value]')).toHaveText(/J$/u);
  await page.keyboard.press(TOGGLE);
  await expect(aside(page)).toBeVisible();
  await page.keyboard.press('Control+Alt+j');
  await expect(aside(page)).toHaveCount(0);
  await page.keyboard.press('Control+Alt+j');
  await expect(aside(page)).toBeVisible();
  // It stays on this device: the server's settings file is not asked to keep it.
  const server = await (await fetch(`${h.base}/api/settings`)).json();
  expect(Object.keys(server)).toEqual(['sidebarTitle']);
  await sidebarRow(page)
    .getByRole('button', { name: /^Reset to default/u })
    .click();
  await page.keyboard.press(TOGGLE);
  await expect(aside(page)).toHaveCount(0);
});

test('AC6: a disabled shortcut does nothing; the buttons still work', async ({ browser }) => {
  const page = await open(browser, '#/settings/shortcuts');
  await shortcutBox(page).uncheck();
  await page.keyboard.press(TOGGLE);
  await expect(aside(page)).toBeVisible();
  expect(await stored(page)).toBe('shown');
  await page.reload();
  await page.locator('[data-ready]').waitFor();
  await expect(shortcutBox(page)).not.toBeChecked();
  await hide(page).click();
  await expect(show(page)).not.toHaveAttribute('aria-keyshortcuts', /.+/u);
  await page.keyboard.press(TOGGLE);
  await expect(aside(page)).toHaveCount(0);
  await show(page).click();
  await expect(aside(page)).toBeVisible();
});

test('AC7: refused keys say why, open nothing and leave the shortcut as it was', async ({
  browser,
}) => {
  const page = await open(browser, '#/settings/shortcuts');
  const message = sidebarRow(page).locator('[data-shortcut-message]');
  await change(page).click();
  await page.keyboard.press('j');
  await expect(message).toContainText('with a key');
  await page.keyboard.press('ControlOrMeta+k');
  await expect(message).toContainText('used by the quick search');
  await expect(quick(page)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+s');
  await expect(message).toContainText('used by the editor');
  await page.keyboard.press('Escape');
  await expect(change(page)).toHaveText('Change shortcut for Show or hide the sidebar');
  expect(await page.evaluate(() => localStorage.getItem('orp-sidebar-shortcut'))).toBeNull();
});

test('AC8: search while hidden, with Cmd-K or Ctrl-K and /', async ({ browser }) => {
  const page = await open(browser, noteHash(), 1280, { collapsed: true });
  await noteTitle(page).waitFor();
  for (const key of ['ControlOrMeta+k', '/']) {
    await page.keyboard.press(key);
    await expect(quick(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(quick(page)).toHaveCount(0);
  }
});

test('AC8: queued text shows while hidden and opens the queued items', async ({ browser }) => {
  const page = await open(browser, '#/today', 1280, { collapsed: true });
  await page.getByText(/Hard frost overnight/u).waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.context().setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.getByRole('textbox', { name: 'New topic for today' }).fill('Seed order');
  await page.getByRole('button', { name: 'Add to today', exact: true }).click();
  const queued = page.locator('header').getByRole('button', { name: /1 queued/u });
  await queued.click();
  await expect(page).toHaveURL(/#\/queue$/u);
});

test('AC9: focus is never left in the hidden sidebar', async ({ browser }) => {
  const page = await open(browser, '#/today');
  const inBody = () => page.evaluate(() => document.activeElement === document.body);
  // By shortcut, from a sidebar link and back.
  await aside(page).getByRole('link', { name: 'Tasks' }).focus();
  await page.keyboard.press(TOGGLE);
  await expect(show(page)).toBeFocused();
  await page.keyboard.press(TOGGLE);
  await expect(hide(page)).toBeFocused();
  // By the keyboard on the button.
  await page.keyboard.press('Enter');
  await expect(show(page)).toBeFocused();
  // Tab from the top reaches nothing hidden.
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await inBody()).toBe(false);
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-sidebar]'))).toBe(
      false,
    );
  }
  // Across the breakpoint with focus on the show button, and back.
  await show(page).focus();
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(show(page)).toHaveCount(0);
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-sidebar]'))).toBe(
    false,
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(show(page)).toBeVisible();
  await expect(aside(page)).toHaveCount(0);
});

for (const width of [390, 820, 1023]) {
  test(`AC1: below 1024px nothing changes (${width}px)`, async ({ browser }) => {
    const page = await open(browser, '#/today', width, { collapsed: true });
    await page.getByText(/Hard frost overnight/u).waitFor();
    await expect(show(page)).toHaveCount(0);
    await expect(hide(page)).toHaveCount(0);
    await expect(page.locator('[data-sidebar-collapsed]')).toHaveCount(0);
    await expect(page.locator('header')).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
    await page.keyboard.press(TOGGLE);
    expect(await stored(page)).toBe('1');
    await page.goto(`${h.base}/#/settings/sidebar`);
    await page.getByRole('textbox', { name: 'Sidebar title' }).waitFor();
    await expect(shortcutBox(page)).toHaveCount(0);
  });
}

test('AC2: the controls pass axe and are 44px, light and dark', async ({ browser }) => {
  for (const theme of ['light', 'dark'] as const) {
    for (const collapsed of [false, true]) {
      for (const hash of ['#/today', noteHash(), '#/settings/shortcuts']) {
        const page = await open(browser, hash, 1280, { theme, collapsed });
        await page.locator('#main').getByRole('heading').first().waitFor({ state: 'attached' });
        await settle(page);
        const where = `${theme} ${collapsed ? 'collapsed' : 'expanded'} ${hash}`;
        expect((await axeProblems(page)).problems, where).toEqual([]);
        const small = await smallTargets(page);
        expect(
          small.filter((s) => /sidebar|shortcut|Reset to default/iu.test(s)),
          where,
        ).toEqual([]);
      }
    }
  }
});

test('captures', async ({ browser }) => {
  const dir = process.env.SIDEBAR_SHOTS;
  test.skip(!dir, 'SIDEBAR_SHOTS is not set');
  for (const theme of ['light', 'dark'] as const) {
    for (const [name, hash, collapsed] of [
      ['expanded', '#/today', false],
      ['collapsed-today', '#/today', true],
      ['collapsed-note', noteHash(), true],
      ['settings', '#/settings/shortcuts', false],
    ] as const) {
      const page = await open(browser, hash, 1280, { theme, collapsed });
      if (hash === noteHash()) await noteTitle(page).waitFor();
      else if (name === 'settings') await shortcutBox(page).waitFor();
      else await page.getByText(/Hard frost overnight/u).waitFor();
      await settle(page);
      await page.screenshot({ path: `${dir}/${name}-${theme}.png` });
    }
  }
});

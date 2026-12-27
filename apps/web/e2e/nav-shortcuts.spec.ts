/**
 * Go to Today, New note and the Keyboard shortcuts section (app-shell spec) in
 * a real browser: the BUILT app over the real API. Test names start with their
 * acceptance criterion (openspec navigation-shortcuts, decision.md). Fixture
 * data only. `NAV_SHOTS=<dir>` also writes the captures there.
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

const NOTE = 'Pat Sample';
const noteHash = () => `#/note/${encodeURIComponent(h.idOf(NOTE))}`;
const TODAY = 'Alt+Shift+KeyT';
const NEW = 'Alt+Shift+KeyN';

async function open(
  browser: Browser,
  hash: string,
  opts: { width?: number; theme?: Theme; stored?: Record<string, string> } = {},
): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: opts.width ?? 1280, height: 800 },
    reducedMotion: 'reduce',
  });
  contexts.push(context);
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit(opts.theme ?? 'light'));
  if (opts.stored) {
    await context.addInitScript((stored) => {
      // Once: a reload must show what the app then stored.
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      for (const [k, v] of Object.entries(stored)) localStorage.setItem(k, v);
    }, opts.stored);
  }
  const page = await context.newPage();
  await page.goto(`${h.base}/${hash}`);
  await page.locator('[data-ready]').waitFor();
  return page;
}

const row = (page: Page, name: string) => page.getByRole('group', { name, exact: true });
const value = (page: Page, name: string) => row(page, name).locator('[data-shortcut-value]');
const message = (page: Page, name: string) => row(page, name).locator('[data-shortcut-message]');
const change = (page: Page, name: string) =>
  row(page, name).getByRole('button', { name: /Change shortcut|Press the new shortcut/u });
const choose = (page: Page) => page.getByRole('heading', { name: 'Choose a template' });
const settings = (browser: Browser, opts: Parameters<typeof open>[2] = {}) =>
  open(browser, '#/settings/shortcuts', opts);
const hashOf = (page: Page) => new URL(page.url()).hash;

async function editNote(page: Page): Promise<void> {
  await page.getByRole('heading', { level: 1, name: NOTE }).waitFor();
  await page.getByRole('radio', { name: 'Edit' }).click();
  await page.locator('.cm-content').click();
  await expect(page.locator('.cm-content')).toBeFocused();
}

const noteText = async () =>
  JSON.stringify(await (await fetch(`${h.base}/api/notes/${h.idOf(NOTE)}`)).json());

for (const [name, key, link, hash] of [
  ['Go to Today', TODAY, 'Today', '#/today'],
  ['New note', NEW, 'New note', '#/new'],
] as const) {
  for (const via of ['the sidebar link', 'the shortcut'] as const) {
    // The same expectations for both ways: the shortcut behaves as the link does.
    test(`AC2: ${name} from the editor by ${via} keeps the unsaved text`, async ({ browser }) => {
      const page = await open(browser, noteHash());
      await editNote(page);
      const typed = `Typed before ${name} by ${via}`;
      await page.keyboard.press('ControlOrMeta+ArrowDown');
      await page.keyboard.press('Enter');
      await page.keyboard.type(typed);
      if (via === 'the shortcut') await page.keyboard.press(key);
      else await page.locator('aside').getByRole('link', { name: link }).click();
      await expect.poll(() => hashOf(page)).toBe(hash);
      await expect.poll(noteText).toContain(typed);
      if (via === 'the shortcut') await expect(page.locator('#main')).toBeFocused();
    });
  }
}

test('AC2: text in Today’s new-topic field is still there after New note and back', async ({
  browser,
}) => {
  const page = await open(browser, '#/today');
  const field = page.getByRole('textbox', { name: 'New topic for today' });
  await field.fill('Seed order');
  // Already there: the key does nothing and the field keeps focus.
  await page.keyboard.press(TODAY);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Seed order');
  await page.keyboard.press(NEW);
  await expect(choose(page)).toBeVisible();
  await page.keyboard.press(TODAY);
  await expect(field).toHaveValue('Seed order');
});

test('AC1: the links name their shortcuts, and work with the sidebar hidden', async ({
  browser,
}) => {
  const page = await open(browser, '#/tasks');
  const aside = page.locator('aside');
  await expect(aside.getByRole('link', { name: 'Today' })).toHaveAttribute(
    'aria-keyshortcuts',
    'Alt+Shift+T',
  );
  await expect(aside.getByRole('link', { name: 'New note' })).toHaveAttribute(
    'aria-keyshortcuts',
    'Alt+Shift+N',
  );
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await page.keyboard.press(NEW);
  await expect(choose(page)).toBeVisible();
  await page.keyboard.press(TODAY);
  await expect.poll(() => hashOf(page)).toBe('#/today');
});

test('AC2: opened with no address is already Today, so the key leaves focus alone', async ({
  browser,
}) => {
  const page = await open(browser, '');
  const field = page.getByRole('textbox', { name: 'New topic for today' });
  await field.click();
  await page.keyboard.press(TODAY);
  await expect(field).toBeFocused();
});

test('AC3: nothing happens under a dialog or below 1024px', async ({ browser }) => {
  const page = await open(browser, '#/tasks');
  await page.keyboard.press('ControlOrMeta+k');
  const quick = page.getByRole('dialog', { name: 'Quick search' });
  await expect(quick).toBeVisible();
  await page.keyboard.press(TODAY);
  await page.keyboard.press(NEW);
  await expect(quick).toBeVisible();
  expect(hashOf(page)).toBe('#/tasks');
  const narrow = await open(browser, '#/tasks', { width: 1023 });
  await narrow.keyboard.press(TODAY);
  await narrow.keyboard.press(NEW);
  await narrow.waitForTimeout(300);
  expect(hashOf(narrow)).toBe('#/tasks');
});

test('AC4: rebound shortcuts act, the defaults no longer do, also after a reload', async ({
  browser,
}) => {
  const page = await settings(browser);
  await change(page, 'Go to Today').click();
  await page.keyboard.press('Control+Alt+j');
  await change(page, 'New note').click();
  await page.keyboard.press('Control+Alt+l');
  await page.reload();
  await page.locator('[data-ready]').waitFor();
  await expect(value(page, 'Go to Today')).toHaveText(/J$/u);
  await expect(value(page, 'New note')).toHaveText(/L$/u);
  await page.keyboard.press(TODAY);
  await page.keyboard.press(NEW);
  expect(hashOf(page)).toBe('#/settings/shortcuts');
  await page.keyboard.press('Control+Alt+l');
  await expect(choose(page)).toBeVisible();
  await page.keyboard.press('Control+Alt+j');
  await expect.poll(() => hashOf(page)).toBe('#/today');
  // Reset brings the default back.
  await page.goto(`${h.base}/#/settings/shortcuts`);
  await row(page, 'Go to Today')
    .getByRole('button', { name: /^Reset to default/u })
    .click();
  await page.keyboard.press(TODAY);
  await expect.poll(() => hashOf(page)).toBe('#/today');
});

test('AC4: a turned off shortcut does nothing, also after a reload', async ({ browser }) => {
  const page = await settings(browser);
  await row(page, 'Go to Today').getByRole('checkbox').uncheck();
  await row(page, 'New note').getByRole('checkbox').uncheck();
  await page.reload();
  await page.locator('[data-ready]').waitFor();
  await page.keyboard.press(TODAY);
  await page.keyboard.press(NEW);
  await page.waitForTimeout(300);
  expect(hashOf(page)).toBe('#/settings/shortcuts');
  const link = page.locator('aside').getByRole('link', { name: 'Today' });
  await expect(link).not.toHaveAttribute('aria-keyshortcuts', /.+/u);
  await link.click();
  await expect.poll(() => hashOf(page)).toBe('#/today');
});

test('AC5: a stored custom or turned off sidebar shortcut survives', async ({ browser }) => {
  const custom = await settings(browser, { stored: { 'orp-sidebar-shortcut': 'Ctrl-Alt-j' } });
  await expect(value(custom, 'Show or hide the sidebar')).toHaveText(/J$/u);
  await custom.keyboard.press('Control+Alt+j');
  await expect(custom.locator('aside')).toHaveCount(0);
  const off = await settings(browser, { stored: { 'orp-sidebar-shortcut-off': '1' } });
  await expect(row(off, 'Show or hide the sidebar').getByRole('checkbox')).not.toBeChecked();
  await off.keyboard.press('ControlOrMeta+Backslash');
  await expect(off.locator('aside')).toBeVisible();
});

test('AC6: recording refuses another shortcut’s or the app’s keys and says which', async ({
  browser,
}) => {
  const page = await settings(browser);
  await change(page, 'New note').click();
  await page.keyboard.press(TODAY);
  await expect(message(page, 'New note')).toContainText('used by “Go to Today”');
  await page.keyboard.press('ControlOrMeta+Backslash');
  await expect(message(page, 'New note')).toContainText('used by “Show or hide the sidebar”');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(message(page, 'New note')).toContainText('used by the editor');
  await page.keyboard.press('Escape');
  expect(hashOf(page)).toBe('#/settings/shortcuts');
  await expect(page.locator('aside')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('orp-new-shortcut'))).toBeNull();
});

test('AC7: Keyboard shortcuts is its own section with a nav entry', async ({ browser }) => {
  const page = await settings(browser);
  const section = page.getByRole('region', { name: 'Keyboard shortcuts' });
  await expect(section).toBeFocused();
  await expect(section.getByRole('group')).toHaveCount(3);
  await expect(
    page.getByRole('region', { name: 'Sidebar', exact: true }).getByRole('checkbox'),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('link', { name: 'Keyboard shortcuts' }),
  ).toHaveAttribute('aria-current', 'location');
});

test('AC7: the section passes axe and its targets are 44px, light and dark', async ({
  browser,
}) => {
  for (const theme of ['light', 'dark'] as const) {
    const page = await settings(browser, { theme });
    await row(page, 'New note').waitFor();
    await settle(page);
    expect((await axeProblems(page)).problems, theme).toEqual([]);
    const small = await smallTargets(page);
    expect(
      small.filter((s) => /shortcut|Reset to default|Today|New note/iu.test(s)),
      theme,
    ).toEqual([]);
    const dir = process.env.NAV_SHOTS;
    if (dir) await page.screenshot({ path: `${dir}/settings-shortcuts-${theme}.png` });
  }
});

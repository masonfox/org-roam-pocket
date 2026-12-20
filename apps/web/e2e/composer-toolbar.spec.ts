/**
 * The formatting toolbar in Today's composers (Quick Add and the subtopic
 * field), in a real browser against the real API and a temporary git remote.
 * A phone (touch, with an emulated 336px keyboard): the editor's accessory bar
 * sits on the keyboard, the field is above it, and the actions work on the
 * text (first line = heading). Wide, non-touch layouts keep the composers as
 * they were. The test that writes to the remote runs last.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle } from './audit.ts';
import { emulateKeyboard } from './keyboard-emulation.ts';
import { CLOCK } from './screens.ts';

const KEYBOARD = 336;
const BAR = 53;
const QUICK = 'New topic for today';

let h: AppHarness;
test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

async function open(browser: Browser, width = 390) {
  const touch = width === 390;
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    ...(touch ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: 'reduce',
  });
  await context.clock.setFixedTime(CLOCK);
  if (touch) await context.addInitScript(emulateKeyboard(KEYBOARD));
  const page = await context.newPage();
  await page.goto(`${h.base}/#/today`);
  await page.getByRole('textbox', { name: /^New topic for /u }).waitFor();
  await page.getByText(/Hard frost overnight/u).waitFor();
  await settle(page);
  return page;
}

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Formatting' });
const names = (page: Page) =>
  bar(page)
    .getByRole('button')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
const box = async (l: ReturnType<Page['locator']>) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('not visible');
  return b;
};
const focused = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');

test('AC1 phone: Quick Add shows the toolbar on the keyboard, and the field rests above it', async ({
  browser,
}) => {
  const page = await open(browser);
  const field = page.getByRole('textbox', { name: QUICK });
  await expect(bar(page)).toHaveCount(0);
  await field.click();
  await expect(bar(page)).toBeVisible();
  expect(await names(page)).toEqual(['Insert link', 'List item', 'Toggle TODO', 'Add tag']);
  const viewport = page.viewportSize() as { width: number; height: number };
  const b = await box(bar(page));
  // The bar's bottom edge is the keyboard's top; it is the editor's 53px bar.
  expect(Math.abs(b.y + b.height - (viewport.height - KEYBOARD))).toBeLessThanOrEqual(1);
  expect(Math.abs(b.height - BAR)).toBeLessThanOrEqual(1);
  // 44px targets.
  for (const btn of await bar(page).getByRole('button').all()) {
    expect((await box(btn)).height).toBeGreaterThanOrEqual(44);
  }
  // The dock (field and Add) rests on the bar, so the bar never covers them.
  const dock = await box(page.locator('[data-composer-dock]'));
  expect(dock.y + dock.height).toBeLessThanOrEqual(b.y + 1);
  const f = await box(field);
  expect(f.y + f.height).toBeLessThanOrEqual(b.y);
  const add = await box(page.locator('[data-composer-add]'));
  expect(add.y + add.height).toBeLessThanOrEqual(b.y);
  // Blur: the bar goes and the dock returns to the tab bar.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect(bar(page)).toHaveCount(0);
  await page.context().close();
});

test('AC3 AC4 AC5 phone: TODO, tag and list item work on Quick Add text and keep the keyboard up', async ({
  browser,
}) => {
  const page = await open(browser);
  const field = page.getByRole('textbox', { name: QUICK });
  await field.click();
  await field.fill('Buy milk');
  await bar(page).getByRole('button', { name: 'Toggle TODO' }).click();
  await expect(field).toHaveValue('TODO Buy milk');
  // The keyboard stays: the field still has the focus after a bar tap.
  expect(await focused(page)).toBe(QUICK);
  await bar(page).getByRole('button', { name: 'Toggle TODO' }).click();
  await expect(field).toHaveValue('DONE Buy milk');
  await bar(page).getByRole('button', { name: 'Toggle TODO' }).click();
  await expect(field).toHaveValue('Buy milk');

  await bar(page).getByRole('button', { name: 'Add tag' }).click();
  const prompt = page.getByRole('dialog', { name: 'Add tag' });
  await prompt.getByRole('textbox', { name: 'Tag' }).fill('home');
  await prompt.getByRole('textbox', { name: 'Tag' }).press('Enter');
  await expect(field).toHaveValue('Buy milk :home:');
  // The tag prompt's form did not add the topic.
  await expect(page.locator('[data-queued]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^Buy milk/u })).toHaveCount(0);

  // A list item: a body line under the heading, typed on from there.
  await expect(bar(page)).toBeVisible();
  await bar(page).getByRole('button', { name: 'List item' }).click();
  await expect(field).toHaveValue('Buy milk :home:\n- ');
  await page.keyboard.type('two litres');
  await expect(field).toHaveValue('Buy milk :home:\n- two litres');
  await page.context().close();
});

test('AC6 phone: Insert link writes a link to the picked note at the caret in Quick Add', async ({
  browser,
}) => {
  const page = await open(browser);
  const field = page.getByRole('textbox', { name: QUICK });
  await field.click();
  await field.fill('See ');
  await bar(page).getByRole('button', { name: 'Insert link' }).click();
  const picker = page.getByRole('dialog', { name: 'Insert link' });
  const combo = picker.getByRole('combobox');
  await combo.fill('Compost');
  await picker.getByRole('option', { name: /Compost basics/u }).click();
  await expect(field).toHaveValue(/^See \[\[id:[^\]]+\]\[Compost basics\]\]$/u);
  await page.context().close();
});

test('AC2 phone: the subtopic field has the same toolbar; TODO and list item act on its text', async ({
  browser,
}) => {
  const page = await open(browser);
  await page.getByRole('button', { name: 'Add under Frost' }).click();
  const field = page.getByRole('textbox', { name: 'New subtopic under Frost' });
  await expect(field).toBeFocused();
  await expect(bar(page)).toBeVisible();
  expect(await names(page)).toEqual(['Insert link', 'List item', 'Toggle TODO', 'Add tag']);
  const viewport = page.viewportSize() as { width: number; height: number };
  const b = await box(bar(page));
  expect(Math.abs(b.y + b.height - (viewport.height - KEYBOARD))).toBeLessThanOrEqual(1);
  // Add and Cancel scroll above the bar: the form keeps room for it.
  const margin = await page
    .locator('[data-journal-form="under"]')
    .evaluate((el) => parseFloat(getComputedStyle(el).scrollMarginBottom));
  expect(margin).toBeGreaterThanOrEqual(BAR + 96);
  await page.getByRole('button', { name: 'Add', exact: true }).scrollIntoViewIfNeeded();

  await field.fill('Fleece');
  await bar(page).getByRole('button', { name: 'Toggle TODO' }).click();
  await expect(field).toHaveValue('TODO Fleece');
  await bar(page).getByRole('button', { name: 'List item' }).click();
  await expect(field).toHaveValue('TODO Fleece\n- ');
  await page.keyboard.type('over everything');
  await expect(field).toHaveValue('TODO Fleece\n- over everything');
  await page.context().close();
});

test('AC8 desktop: no toolbar in either composer on a wide, non-touch layout', async ({
  browser,
}) => {
  const page = await open(browser, 1280);
  await page.getByRole('textbox', { name: QUICK }).click();
  await expect(bar(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Add under Frost' }).click();
  await expect(page.getByRole('textbox', { name: 'New subtopic under Frost' })).toBeFocused();
  await expect(bar(page)).toHaveCount(0);
  await page.context().close();
});

// Writes to the remote: last.
test('AC5 phone: what Add sends is the typed text, with no virtual heading and the tag and TODO on the heading', async ({
  browser,
}) => {
  const page = await open(browser);
  const field = page.getByRole('textbox', { name: QUICK });
  await field.click();
  await field.fill('Order seed');
  await bar(page).getByRole('button', { name: 'Toggle TODO' }).click();
  await bar(page).getByRole('button', { name: 'List item' }).click();
  await page.keyboard.type('beans');
  await expect(field).toHaveValue('TODO Order seed\n- beans');
  await page.getByRole('button', { name: 'Add to today' }).click();
  await expect(page.getByRole('heading', { name: /Order seed/u })).toBeVisible();
  await expect(field).toHaveValue('');
  await expect(page.getByText('beans')).toBeVisible();
  await page.context().close();
});

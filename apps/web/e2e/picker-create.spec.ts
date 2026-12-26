/**
 * "Create note" from the link picker in Today's writing fields, in a real
 * browser against the real API and a temporary git remote: the New note sheet
 * over the field (above the emulated keyboard on a phone), the link at the
 * cursor, and what reaches the remote. Phone flows run in WebKit (iPhone) and
 * Chromium; the desktop flow has real Escape and `[[`.
 *
 * Captures go to `$PICKER_SHOTS` when set.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  devices,
  expect,
  test,
  webkit,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { axeProblems, settle, smallTargets, themeInit } from './audit.ts';
import { emulateKeyboard, setKeyboard } from './keyboard-emulation.ts';
import { CLOCK } from './screens.ts';
import { chooseSectionAction } from './section-actions-helpers.ts';

const KEYBOARD = 336;
const SHOTS = process.env.PICKER_SHOTS;
const DAY = '2026-11-30';
const FILE = `journal/${DAY}.org`;

let h: AppHarness;
let seed: string;
let wk: Browser;
test.beforeAll(async () => {
  seed = mkdtempSync(join(tmpdir(), 'picker-create-'));
  mkdirSync(join(seed, 'journal'));
  writeFileSync(
    join(seed, FILE),
    `:PROPERTIES:\n:ID:       ${DAY}\n:END:\n#+title: November, 30 2026 (Mon)\n#+filetags: :journal:daily:\n\n` +
      '* Frost\nCovered the beds.\n* Seeds\nSorted the tin.\n* Walk\nLong one.\n',
  );
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  h = await startAppHarness({ seeds: [seed] });
  wk = await webkit.launch();
});
test.afterAll(async () => {
  await wk?.close();
  await h?.close();
  rmSync(seed, { recursive: true, force: true });
});

async function open(browser: Browser, phone: boolean) {
  const context = await browser.newContext({
    ...(phone
      ? { ...devices['iPhone 15'], viewport: { width: 390, height: 844 } }
      : { viewport: { width: 1280, height: 800 } }),
    reducedMotion: 'reduce',
    deviceScaleFactor: SHOTS ? 2 : 1,
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit('dark'));
  if (phone) await context.addInitScript(emulateKeyboard(KEYBOARD));
  const page = await context.newPage();
  await page.goto(`${h.base}/#/today/${DAY}`);
  await page.getByRole('heading', { name: 'Walk' }).waitFor();
  await settle(page);
  return page;
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const newNote = (page: Page) => page.getByRole('dialog', { name: 'New note' });
const picker = (page: Page) => page.getByRole('dialog', { name: 'Insert link' });
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) });
};

/** From the open picker: a title with no match, then "Create note". */
async function askToCreate(page: Page, title: string) {
  await picker(page).getByRole('combobox').fill(title);
  await button(page, `Create note “${title}”`).click();
  await expect(newNote(page)).toBeVisible();
}

/** Whether a tap in the middle of `target` would reach it (nothing is over it). */
const onTop = (target: Locator) =>
  target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return el.contains(hit);
  });

/** The template card, the title step (checked against the keyboard), Create. */
async function createIt(page: Page, title: string, phone: boolean, name?: string) {
  const sheet = newNote(page);
  if (name) await shot(page, `${name}-1-template`);
  await sheet.locator('[data-template-card="note"]').click();
  await expect(sheet.getByRole('textbox', { name: 'Title' })).toHaveValue(title);
  const create = sheet.getByRole('button', { name: 'Create note' });
  if (phone) {
    // The sheet sits on the keyboard, over the field's bar and header.
    const box = await sheet.boundingBox();
    if (!box) throw new Error('the sheet is not on screen');
    const room = (page.viewportSize()?.height ?? 0) - KEYBOARD;
    expect(box.y + box.height).toBeLessThanOrEqual(room + 0.5);
    await create.scrollIntoViewIfNeeded();
    expect(await onTop(create)).toBe(true);
    expect(await onTop(sheet.getByRole('button', { name: 'Close' }))).toBe(true);
    await sheet.getByRole('textbox', { name: 'Title' }).scrollIntoViewIfNeeded();
  }
  if (name) await shot(page, `${name}-2-title`);
  await create.click();
  await expect(sheet).toBeHidden();
  await expect(picker(page)).toBeHidden();
}

const linkTo = (title: string) => `[[id:${h.idOfFile(fileOf(title))}][${title}]]`;
const fileOf = (title: string) => `permanent/${title.toLowerCase().replaceAll(' ', '_')}.org`;
/** The link as written, once the file is on the remote. */
async function written(title: string) {
  await expect.poll(() => h.blob(fileOf(title))).not.toBeNull();
  const id = /:ID:\s+(\S+)/u.exec(h.blob(fileOf(title)) ?? '')?.[1] ?? '';
  return `[[id:${id}][${title}]]`;
}

test('WebKit iPhone: a section field, full screen', async () => {
  const page = await open(wk, true);
  await button(page, 'Edit “Frost”').click();
  const field = page.getByRole('textbox', { name: 'Edit “Frost”' });
  await expect(field).toBeFocused();
  await button(page, 'Full screen').click();
  await field.press('ArrowDown');
  await field.press('End');
  await page.keyboard.type(' See ');
  await button(page, 'Insert link').click();
  await askToCreate(page, 'Ground cover');
  await shot(page, 'section-full-0-sheet');
  expect(await smallTargets(page)).toEqual([]);
  expect(await axeProblems(page)).toEqual({ frozen: [], problems: [] });
  await createIt(page, 'Ground cover', true, 'section-full');
  const link = await written('Ground cover');
  await expect(field).toContainText('Covered the beds. See ');
  await expect(field).toBeFocused();
  await page.keyboard.type(' today.');
  await shot(page, 'section-full-3-linked');
  // Nothing of the day is written until Save.
  expect(h.blob(FILE)).not.toContain('Ground cover');
  await button(page, 'Save').click();
  await expect.poll(() => h.blob(FILE)).toContain(`Covered the beds. See ${link} today.\n`);
  await page.context().close();
});

test('WebKit iPhone: Quick Add, full screen', async () => {
  const page = await open(wk, true);
  await page.locator('[data-quick-add-open]').click();
  const field = page.locator('[data-quick-add] textarea');
  await expect(field).toBeFocused();
  await expect(page.getByRole('toolbar', { name: 'Formatting' })).toBeVisible();
  await settle(page);
  await button(page, 'Full screen').click();
  await expect(field).toBeFocused();
  await page.keyboard.type('Bought ');
  await button(page, 'Insert link').click();
  await askToCreate(page, 'Straw bale');
  await createIt(page, 'Straw bale', true, 'quick-full');
  const link = await written('Straw bale');
  await expect(field).toHaveValue(`Bought ${link}`);
  await expect(field).toBeFocused();
  await page.keyboard.type(' for the beds');
  await shot(page, 'quick-full-3-linked');
  await button(page, 'Add').click();
  await expect.poll(() => h.blob(FILE)).toContain(`* Bought ${link} for the beds`);
  await page.context().close();
});

test('phone: Add under, Cancel and a dropped connection', async ({ browser }) => {
  const page = await open(browser, true);
  await chooseSectionAction(page, 'Seeds', 'Add under');
  const field = page.getByRole('textbox', { name: 'New subtopic under Seeds' });
  await expect(field).toBeFocused();
  await page.keyboard.type('Order ');
  await button(page, 'Insert link').click();
  await askToCreate(page, 'Seed list');
  await newNote(page).getByRole('button', { name: 'Close' }).click();
  await expect(newNote(page)).toBeHidden();
  await expect(picker(page)).toBeVisible();
  await expect(field).toHaveValue('Order ');
  expect(h.blob(fileOf('Seed list'))).toBeNull();

  await button(page, 'Create note “Seed list”').click();
  await newNote(page).locator('[data-template-card="note"]').click();
  await page.context().setOffline(true);
  await expect(newNote(page).getByText('Creating notes needs a connection')).toBeVisible();
  await expect(newNote(page).getByRole('button', { name: 'Create note' })).toBeDisabled();
  await shot(page, 'under-offline');
  await page.context().setOffline(false);
  await newNote(page).getByRole('button', { name: 'Create note' }).click();
  await expect(picker(page)).toBeHidden();
  const link = await written('Seed list');
  await expect(field).toHaveValue(`Order ${link}`);
  await expect(field).toBeFocused();
  await setKeyboard(page, 0);
  await page.context().close();
});

test('desktop: `[[`, Escape closes the sheet only, a duplicate links', async ({ browser }) => {
  const page = await open(browser, false);
  await button(page, 'Edit “Walk”').click();
  const field = page.getByRole('textbox', { name: 'Edit “Walk”' });
  await expect(field).toBeFocused();
  await field.press('ArrowDown');
  await field.press('End');
  await page.keyboard.type(' [[');
  await askToCreate(page, 'Tow path');
  await page.keyboard.press('Escape');
  await expect(newNote(page)).toBeHidden();
  await expect(picker(page)).toBeVisible();
  await expect(field).toContainText('Long one. [[');
  await button(page, 'Create note “Tow path”').click();
  await shot(page, 'desktop-sheet');
  await createIt(page, 'Tow path', false);
  await expect(field).toContainText(`Long one. ${await written('Tow path')}`);
  await expect(field).toBeFocused();

  // The same title again: the existing note is linked.
  await page.keyboard.type(' ');
  await button(page, 'Insert link').click();
  await picker(page).getByRole('combobox').fill('Tow path!');
  await button(page, 'Create note “Tow path!”').click();
  await newNote(page).locator('[data-template-card="note"]').click();
  await newNote(page).getByRole('textbox', { name: 'Title' }).fill('Tow path');
  await newNote(page).getByRole('button', { name: 'Create note' }).click();
  await newNote(page).getByRole('button', { name: 'Link to “Tow path”' }).click();
  await expect(picker(page)).toBeHidden();
  await button(page, 'Save').click();
  const link = linkTo('Tow path');
  await expect.poll(() => h.blob(FILE)).toContain(`Long one. ${link} ${link}`);
  await page.context().close();
});

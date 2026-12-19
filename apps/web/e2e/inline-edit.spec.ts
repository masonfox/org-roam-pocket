/**
 * Pilot T7: the whole inline-edit feature together (pencil and Add-under from
 * T2, the shared toolbar from T4, the pill from T0) on a note's read view, in a
 * real browser against the real API and a temporary git remote. Phone 390,
 * iPad 820, desktop 1280, light/sepia/dark. The a11y lens: axe and layout
 * with the field open; focus returns to the pencil after save.
 *
 * On a phone the section card ends above the keyboard and Safari's form bar
 * (with and without the bar), toolbar docked under the text, Save rightmost.
 *
 * Screenshots go to docs/screenshots/t7-inline-edit/ only when `T7_SHOTS=1`
 * (regenerate: `T7_SHOTS=1 npx playwright test e2e/inline-edit.spec.ts`).
 * The test that writes to the remote runs last.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { emulateKeyboard, insideAbove, setKeyboard } from './keyboard-emulation.ts';
import { axeProblems, HEIGHTS, layoutProblems, settle, themeInit, type Theme } from './audit.ts';

const OUT = fileURLToPath(new URL('../../../docs/screenshots/t7-inline-edit/', import.meta.url));
const SHOTS = process.env.T7_SHOTS === '1';
const PLAIN = 'permanent/compost_basics.org';
const WIDTHS = [390, 820, 1280] as const;
const DEVICE = { 390: 'phone', 820: 'ipad', 1280: 'desktop' } as const;
const THEMES = ['light', 'sepia', 'dark'] as const;
/** The four actions a section field offers (no heading moves: the heading is not in the field). */
const TOOLBAR = ['Insert link', 'List item', 'Toggle TODO', 'Add tag'];

const KEYBOARD = 336;
/** Safari's form bar (up/down/done, autofill) above the keyboard: outside the visual viewport, not ours to remove. */
const FORM_BAR = 46;

let h: AppHarness;
test.beforeAll(async () => {
  h = await startAppHarness();
  if (SHOTS) mkdirSync(OUT, { recursive: true });
});
test.afterAll(async () => {
  await h?.close();
});

async function open(browser: Browser, width: number, theme: Theme = 'light') {
  const touch = width === 390;
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    ...(touch ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: 'reduce',
    deviceScaleFactor: SHOTS ? 2 : 1,
  });
  await context.addInitScript(...themeInit(theme));
  if (touch) await context.addInitScript(emulateKeyboard(KEYBOARD));
  const page = await context.newPage();
  await page.goto(`${h.base}/#/note/${encodeURIComponent(h.idOfFile(PLAIN))}`);
  await page.locator('[data-note-body]').waitFor();
  await settle(page);
  return page;
}

async function openField(page: Page) {
  await page.getByRole('button', { name: /^Edit “Notes from the book/u }).click();
  const field = page.getByRole('textbox', { name: /^Edit “Notes from the book/u });
  await field.waitFor();
  await settle(page);
  return field;
}

const toolbarNames = (page: Page) =>
  page
    .getByRole('toolbar', { name: 'Formatting' })
    .getByRole('button')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`T7 a11y and layout, field open, ${DEVICE[width]} ${theme}`, async ({ browser }) => {
      const page = await open(browser, width, theme);
      await openField(page);
      expect(await toolbarNames(page)).toEqual(TOOLBAR);
      expect(await layoutProblems(page)).toEqual([]);
      const { problems } = await axeProblems(page);
      expect(problems).toEqual([]);
      // Save and Cancel are present as buttons.
      await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
      if (SHOTS) {
        await page.keyboard.press('Enter');
        await page.keyboard.type('A line typed in the field.');
        await settle(page);
        await page.screenshot({ path: join(OUT, `${theme}-${DEVICE[width]}-edit-toolbar.png`) });
      }
      await page.context().close();
    });
  }
}

for (const theme of THEMES) {
  test(`T7 phone, keyboard up with and without the form bar: field, toolbar, Cancel and Save all in view, Save rightmost (${theme})`, async ({
    browser,
  }) => {
    const page = await open(browser, 390, theme);
    await openField(page);
    const part = async (sel: string) => {
      const b = await page.locator(sel).first().boundingBox();
      if (!b) throw new Error(`no box for ${sel}`);
      return b;
    };
    const check = async (below: number) => {
      const viewport = page.viewportSize() as { width: number; height: number };
      const card = await part('[data-section-editor]');
      const field = await part('[data-section-editor] [data-editor]');
      const toolbar = await part('[data-docked-toolbar]');
      const cancel = await part('[data-section-actions] button:has-text("Cancel")');
      const save = await part('[data-section-actions] button:has-text("Save")');
      for (const b of [card, field, toolbar, cancel, save]) {
        expect(insideAbove(b, viewport, below)).toBe(true);
      }
      expect(toolbar.y).toBeGreaterThanOrEqual(field.y + field.height - 1);
      expect(save.y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height - 1);
      expect(cancel.x + cancel.width).toBeLessThanOrEqual(save.x);
      expect(Math.abs(save.x + save.width - (card.x + card.width - 13))).toBeLessThanOrEqual(2);
      // 44px targets.
      expect(Math.min(save.height, cancel.height, toolbar.height - 10)).toBeGreaterThanOrEqual(44);
    };
    await check(KEYBOARD);
    if (SHOTS) {
      await page.screenshot({ path: join(OUT, `${theme}-phone-keyboard.png`) });
    }
    await setKeyboard(page, KEYBOARD, FORM_BAR);
    // The card is the visual viewport (layout height - keyboard - form bar) minus 16px.
    await expect
      .poll(async () => Math.round((await part('[data-section-editor]')).height))
      .toBe(844 - KEYBOARD - FORM_BAR - 16);
    await check(KEYBOARD + FORM_BAR);
    expect(await layoutProblems(page)).toEqual([]);
    if (SHOTS) {
      await page.screenshot({ path: join(OUT, `${theme}-phone-keyboard-formbar.png`) });
    }
    await page.context().close();
  });
}

test('T7 cancel: cancelling returns focus to the pencil and writes nothing', async ({
  browser,
}) => {
  const before = h.blob(PLAIN);
  const page = await open(browser, 820);
  await openField(page);
  await page.keyboard.type('never saved');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('[data-section-editor]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Edit “Notes from the book/u })).toBeFocused();
  expect(h.blob(PLAIN)).toBe(before);
  await page.context().close();
});

test('T7 toolbar then save: a list item lands in the one section, every other byte stays', async ({
  browser,
}) => {
  const before = h.blob(PLAIN) as string;
  const page = await open(browser, 1280);
  const field = await openField(page);
  await field.press('ControlOrMeta+End');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'List item' }).click();
  await page.keyboard.type('Check the pile');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-section-editor]')).toHaveCount(0);
  await page.getByText('Check the pile').waitFor();
  await expect.poll(() => h.blob(PLAIN)).not.toBe(before);
  const after = h.blob(PLAIN) as string;
  expect(after).toMatch(/\n- Check the pile/u);
  expect(after.replace(/\n- Check the pile/u, '')).toBe(before);
  // The save closed the field, and keyboard users land back on the pencil.
  await expect(page.getByRole('button', { name: /^Edit “Notes from the book/u })).toBeFocused();
  await page.context().close();
});

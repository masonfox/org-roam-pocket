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
/** Every action, as on every formatting toolbar. */
const TOOLBAR = [
  'Insert link',
  'H−, heading level down',
  'H+, heading level up',
  'New sibling heading',
  'List item',
  'Toggle TODO',
  'Add tag',
  'Bold',
  'Italic',
  'Block quote',
];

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
      const bar = await part('[data-accessory-bar]');
      const cancel = await part('[data-section-actions] button:has-text("Cancel")');
      const save = await part('[data-section-actions] button:has-text("Save")');
      for (const b of [bar, cancel, save]) expect(insideAbove(b, viewport, below)).toBe(true);
      // The bar sits on whatever is over the page's bottom.
      expect(Math.abs(bar.y + bar.height - (viewport.height - below))).toBeLessThanOrEqual(1);
      expect(cancel.x + cancel.width).toBeLessThanOrEqual(save.x);
      expect(Math.min(save.height, cancel.height)).toBeGreaterThanOrEqual(44);
    };
    await check(KEYBOARD);
    if (SHOTS) {
      await page.screenshot({ path: join(OUT, `${theme}-phone-keyboard.png`) });
    }
    await setKeyboard(page, KEYBOARD, FORM_BAR);
    await expect
      .poll(async () => {
        const b = await part('[data-accessory-bar]');
        return Math.round(b.y + b.height);
      })
      .toBe(844 - KEYBOARD - FORM_BAR);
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

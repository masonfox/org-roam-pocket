/**
 * The shared editing toolbar in a Today section field. On a phone (coarse
 * pointer, emulated on-screen keyboard) the toolbar is docked in the field's
 * card, under the text, and the card ends above the keyboard and Safari's
 * form bar, so Save and Cancel stay in view (also in landscape, where the
 * toolbar and the actions share one row). On a desktop it is the inline
 * toolbar above the field. The real iOS keyboard, rotation and offsetTop
 * jitter need a device. Screenshots are written to
 * docs/screenshots/t4-section-toolbar/ only when `T4_SHOTS=1`
 * (regenerate: `T4_SHOTS=1 npx playwright test e2e/section-toolbar.spec.ts`).
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { settle, themeInit, type Theme } from './audit.ts';
import { emulateKeyboard, insideAbove, setKeyboard } from './keyboard-emulation.ts';
import { CLOCK, SCREENS, load, type Ctx } from './screens.ts';

const OUT = fileURLToPath(
  new URL('../../../docs/screenshots/t4-section-toolbar/', import.meta.url),
);
const SHOTS = process.env.T4_SHOTS === '1';
const KEYBOARD = 336;
const NAMES = ['Insert link', 'List item', 'Toggle TODO', 'Add tag'];

/** Safari's form bar (up/down/done and autofill), outside the visual viewport. */
const FORM_BAR = 46;

let h: AppHarness;
let ctx: Ctx;
test.beforeAll(async () => {
  h = await startAppHarness();
  ctx = { h, conflictId: '' };
  if (SHOTS) mkdirSync(OUT, { recursive: true });
});
test.afterAll(async () => {
  await h?.close();
});

async function openSection(
  browser: import('@playwright/test').Browser,
  opts: { phone: boolean; theme: Theme; landscape?: boolean; keyboard?: number },
): Promise<Page> {
  const screen = SCREENS.find((s) => s.slug === 'today-section-edit');
  if (!screen) throw new Error('no today-section-edit screen');
  const context = await browser.newContext({
    viewport: opts.phone
      ? opts.landscape
        ? { width: 844, height: 390 }
        : { width: 390, height: 844 }
      : { width: 1280, height: 800 },
    ...(opts.phone ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: 'reduce',
    deviceScaleFactor: 2,
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit(opts.theme));
  if (opts.phone) await context.addInitScript(emulateKeyboard(opts.keyboard ?? KEYBOARD));
  const page = await context.newPage();
  await load(page, screen, ctx);
  await screen.open(page, ctx);
  await settle(page);
  return page;
}

const names = (page: Page) =>
  page
    .getByRole('toolbar', { name: 'Formatting' })
    .getByRole('button')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));

/** The card's parts as the page lays them out, and the viewport. */
async function geometry(page: Page) {
  const box = async (sel: string) => {
    const b = await page.locator(sel).first().boundingBox();
    if (!b) throw new Error(`no box for ${sel}`);
    return b;
  };
  return {
    viewport: page.viewportSize() as { width: number; height: number },
    card: await box('[data-section-editor]'),
    field: await box('[data-section-editor] [data-editor]'),
    toolbar: await box('[data-docked-toolbar]'),
    cancel: await box('[data-section-actions] button:has-text("Cancel")'),
    save: await box('[data-section-actions] button:has-text("Save")'),
  };
}

for (const theme of ['light', 'sepia', 'dark'] as const) {
  test(`phone: the toolbar is docked under the text, the card ends above the keyboard (${theme})`, async ({
    browser,
  }) => {
    const page = await openSection(browser, { phone: true, theme });
    await page.getByRole('textbox', { name: 'Edit “Garden”' }).focus();
    await expect(page.locator('[data-docked-toolbar]')).toBeVisible();
    // Nothing is fixed to the keyboard any more.
    await expect(page.locator('[data-accessory-bar]')).toHaveCount(0);
    await expect(page.locator('[data-inline-toolbar]')).toHaveCount(0);
    expect(await names(page)).toEqual(NAMES);
    const g = await geometry(page);
    expect(g.toolbar.y).toBeGreaterThanOrEqual(g.field.y + g.field.height - 1);
    expect(g.save.y).toBeGreaterThanOrEqual(g.toolbar.y + g.toolbar.height - 1);
    for (const b of [g.card, g.field, g.toolbar, g.cancel, g.save]) {
      expect(insideAbove(b, g.viewport, KEYBOARD)).toBe(true);
    }
    if (SHOTS) await page.screenshot({ path: join(OUT, `phone-${theme}.png`) });
    await setKeyboard(page, KEYBOARD, FORM_BAR);
    // The card is the visual viewport (layout height - keyboard - form bar) minus 16px.
    await expect
      .poll(async () => Math.round((await geometry(page)).card.height))
      .toBe(844 - KEYBOARD - FORM_BAR - 16);
    const withBar = await geometry(page);
    for (const b of [withBar.card, withBar.field, withBar.toolbar, withBar.cancel, withBar.save]) {
      expect(insideAbove(b, withBar.viewport, KEYBOARD + FORM_BAR)).toBe(true);
    }
    if (SHOTS) await page.screenshot({ path: join(OUT, `phone-formbar-${theme}.png`) });
    await page.context().close();
  });

  test(`desktop: the inline toolbar sits above the field (${theme})`, async ({ browser }) => {
    const page = await openSection(browser, { phone: false, theme });
    expect(await names(page)).toEqual(NAMES);
    await expect(page.locator('[data-accessory-bar]')).toHaveCount(0);
    const bar = await page.locator('[data-inline-toolbar]').boundingBox();
    const field = await page.locator('[data-section-editor] [data-editor]').boundingBox();
    expect(bar && field && bar.y + bar.height <= field.y + 1).toBe(true);
    if (SHOTS) await page.screenshot({ path: join(OUT, `desktop-${theme}.png`) });
    await page.context().close();
  });
}

test('a tag in the section field lands on its heading and the prompt does not save the field', async ({
  browser,
}) => {
  const page = await openSection(browser, { phone: false, theme: 'light' });
  const field = page.getByRole('textbox', { name: 'Edit “Garden”' });
  await page.getByRole('button', { name: 'Add tag' }).click();
  await page
    .getByRole('dialog', { name: 'Add tag' })
    .getByRole('textbox', { name: 'Tag' })
    .fill('t4check');
  await page.keyboard.press('Enter');
  await expect(field.locator('.cm-line').first()).toContainText(':t4check:');
  // The prompt's own Enter must not have saved the field.
  await expect(field).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
  await page.context().close();
});

test('phone: Save is the rightmost action, Cancel just left of it (DOM order = visual order)', async ({
  browser,
}) => {
  const page = await openSection(browser, { phone: true, theme: 'light' });
  const g = await geometry(page);
  expect(g.cancel.x + g.cancel.width).toBeLessThanOrEqual(g.save.x);
  // Right-aligned inside the card's padding, on one row.
  expect(Math.abs(g.save.x + g.save.width - (g.card.x + g.card.width - 13))).toBeLessThanOrEqual(2);
  expect(Math.abs(g.save.y - g.cancel.y)).toBeLessThanOrEqual(1);
  const order = await page
    .locator('[data-section-actions] button')
    .evaluateAll((els) => els.map((e) => e.textContent));
  expect(order).toEqual(['Cancel', 'Save']);
  await page.context().close();
});

test('phone: Tab goes text, the four toolbar buttons, Cancel, Save; Escape in the toolbar returns to the text', async ({
  browser,
}) => {
  const page = await openSection(browser, { phone: true, theme: 'light' });
  const field = page.getByRole('textbox', { name: 'Edit “Garden”' });
  await field.focus();
  const seen: string[] = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    seen.push(
      await page.evaluate(
        () =>
          document.activeElement?.getAttribute('aria-label') ??
          document.activeElement?.textContent ??
          '',
      ),
    );
  }
  expect(seen).toEqual([...NAMES, 'Cancel', 'Save']);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Escape');
  await expect(field).toBeFocused();
  await page.context().close();
});

test('phone: the toolbar stays mounted while the tag prompt has the focus, and docks with the keyboard down', async ({
  browser,
}) => {
  const page = await openSection(browser, { phone: true, theme: 'light' });
  await page.getByRole('textbox', { name: 'Edit “Garden”' }).focus();
  await page.getByRole('button', { name: 'Add tag' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add tag' });
  await expect(dialog).toBeVisible();
  // The text lost the focus to the prompt; the toolbar did not go away.
  await expect(page.locator('[data-docked-toolbar]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-docked-toolbar]')).toBeVisible();
  // Keyboard down: the card goes back into the page, the toolbar still under the field.
  await setKeyboard(page, 0);
  await expect(page.locator('[data-section-editor-fixed]')).toHaveCount(0);
  const g = await geometry(page);
  expect(g.toolbar.y).toBeGreaterThanOrEqual(g.field.y + g.field.height - 1);
  expect(g.save.y).toBeGreaterThanOrEqual(g.toolbar.y + g.toolbar.height - 1);
  await page.context().close();
});

test('phone: long text scrolls inside the field; the toolbar and the actions never move', async ({
  browser,
}) => {
  const page = await openSection(browser, { phone: true, theme: 'light' });
  const field = page.getByRole('textbox', { name: 'Edit “Garden”' });
  await field.focus();
  const before = await geometry(page);
  for (let i = 0; i < 40; i++) await page.keyboard.press('Enter');
  await page.keyboard.type('the last line');
  const after = await geometry(page);
  expect(after.card.height).toBe(before.card.height);
  expect(after.save.y).toBe(before.save.y);
  expect(after.toolbar.y).toBe(before.toolbar.y);
  for (const b of [after.card, after.toolbar, after.cancel, after.save]) {
    expect(insideAbove(b, after.viewport, KEYBOARD)).toBe(true);
  }
  // The caret line is inside the field box (the field scrolled to it).
  const caretIn = () =>
    page.evaluate(() => {
      const node = window.getSelection()?.focusNode ?? null;
      const el = node instanceof Element ? node : (node?.parentElement ?? null);
      const line = el?.closest('.cm-line')?.getBoundingClientRect();
      const host = document
        .querySelector('[data-section-editor] [data-editor]')
        ?.getBoundingClientRect();
      return !!line && !!host && line.bottom <= host.bottom + 1 && line.top >= host.top - 1;
    });
  await expect.poll(caretIn).toBe(true);
  await page.context().close();
});

test('phone landscape: toolbar left, Cancel and Save right, one row above the keyboard', async ({
  browser,
}) => {
  const page = await openSection(browser, {
    phone: true,
    theme: 'light',
    landscape: true,
    keyboard: 200,
  });
  await page.getByRole('textbox', { name: 'Edit “Garden”' }).focus();
  const g = await geometry(page);
  for (const b of [g.card, g.field, g.toolbar, g.cancel, g.save]) {
    expect(insideAbove(b, g.viewport, 200)).toBe(true);
  }
  // One row: the toolbar and the actions share a line, toolbar on the left.
  const mid = (b: { y: number; height: number }) => b.y + b.height / 2;
  expect(Math.abs(mid(g.toolbar) - mid(g.save))).toBeLessThanOrEqual(8);
  expect(g.toolbar.x + g.toolbar.width).toBeLessThanOrEqual(g.cancel.x);
  expect(g.cancel.x + g.cancel.width).toBeLessThanOrEqual(g.save.x);
  expect(g.field.height).toBeGreaterThanOrEqual(72 - 1);
  expect(g.field.y + g.field.height).toBeLessThanOrEqual(g.toolbar.y + 1);
  if (SHOTS) await page.screenshot({ path: join(OUT, 'phone-landscape-light.png') });
  await page.context().close();
});

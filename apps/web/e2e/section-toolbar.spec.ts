/**
 * A Today section edited in place. On a phone (coarse pointer, emulated
 * on-screen keyboard) the toolbar, Cancel and Save are one bar: on the
 * keyboard when it is up, on the tab bar when it is not. The field takes the
 * section's own place and type and grows with its text. On a desktop it is the
 * inline toolbar above the field. The real iOS keyboard needs a device.
 * Screenshots are written to docs/screenshots/t4-section-toolbar/ only when
 * `T4_SHOTS=1` (regenerate: `T4_SHOTS=1 npx playwright test e2e/section-toolbar.spec.ts`).
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { settle, textAt200, themeInit, type Theme } from './audit.ts';
import { emulateKeyboard, insideAbove, setKeyboard } from './keyboard-emulation.ts';
import { CLOCK, SCREENS, load, type Ctx } from './screens.ts';

const OUT = fileURLToPath(
  new URL('../../../docs/screenshots/t4-section-toolbar/', import.meta.url),
);
const SHOTS = process.env.T4_SHOTS === '1';
const KEYBOARD = 336;
const NAMES = [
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

/** The field and its bar as the page lays them out, and the viewport. */
async function geometry(page: Page) {
  const box = async (sel: string) => {
    const b = await page.locator(sel).first().boundingBox();
    if (!b) throw new Error(`no box for ${sel}`);
    return b;
  };
  return {
    viewport: page.viewportSize() as { width: number; height: number },
    field: await box('[data-section-editor] [data-editor]'),
    bar: await box('[data-accessory-bar]'),
    cancel: await box('[data-section-actions] button:has-text("Cancel")'),
    save: await box('[data-section-actions] button:has-text("Save")'),
  };
}

const bottom = (b: { y: number; height: number }) => Math.round(b.y + b.height);

for (const theme of ['light', 'sepia', 'dark'] as const) {
  test(`phone: one bar on the keyboard with the toolbar, Cancel and Save (${theme})`, async ({
    browser,
  }) => {
    const page = await openSection(browser, { phone: true, theme });
    await page.getByRole('textbox', { name: 'Edit “Garden”' }).focus();
    await expect(page.locator('[data-accessory-bar]')).toHaveCount(1);
    await expect(page.locator('[data-inline-toolbar]')).toHaveCount(0);
    expect(await names(page)).toEqual(NAMES);
    const g = await geometry(page);
    expect(bottom(g.bar)).toBe(844 - KEYBOARD);
    expect(Math.abs(g.bar.height - 53)).toBeLessThanOrEqual(1);
    for (const b of [g.cancel, g.save]) expect(insideAbove(b, g.viewport, KEYBOARD)).toBe(true);
    if (SHOTS) await page.screenshot({ path: join(OUT, `phone-${theme}.png`) });
    await setKeyboard(page, KEYBOARD, FORM_BAR);
    await expect
      .poll(async () => bottom((await geometry(page)).bar))
      .toBe(844 - KEYBOARD - FORM_BAR);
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

test('phone: the section is edited in place: heading and stars do not move, and focus changes nothing', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(emulateKeyboard(0));
  const page = await context.newPage();
  await page.goto(`${h.base}/#/today/2026-12-10`);
  await page.getByRole('button', { name: 'Edit “Garden”' }).waitFor();
  await settle(page);
  // Where the first glyph of an element's text starts.
  const textX = (sel: string, skip: number) =>
    page
      .locator(sel)
      .first()
      .evaluate((el, skip) => {
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let left = skip as number;
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const len = n.textContent?.length ?? 0;
          if (left < len) {
            const r = document.createRange();
            r.setStart(n, left);
            r.setEnd(n, left + 1);
            const b = r.getBoundingClientRect();
            return { x: b.x, y: b.y };
          }
          left -= len;
        }
        return null;
      }, skip);
  const section = '[data-day-body] section[data-section="0"]';
  const read = {
    title: await textX(`${section} .org-heading-row .org-heading`, 1),
    stars: await textX(`${section} [data-org="stars"]`, 0),
  };
  await page.getByRole('button', { name: 'Edit “Garden”' }).click();
  const field = page.getByRole('textbox', { name: 'Edit “Garden”' });
  await field.waitFor();
  await settle(page);
  const near = (a: { x: number; y: number } | null, b: { x: number; y: number } | null) => {
    expect(a && b && Math.abs(a.x - b.x)).toBeLessThanOrEqual(2);
    expect(a && b && Math.abs(a.y - b.y)).toBeLessThanOrEqual(4);
  };
  // "* Garden": the title's first letter is the third character.
  near(await textX('.cm-section-heading', 2), read.title);
  near(await textX('.cm-section-stars', 0), read.stars);
  const box = () => page.locator('[data-section-editor]').boundingBox();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const resting = await box();
  // With the keyboard down the bar rests on the tab bar.
  const bar = await page.locator('[data-accessory-bar]').boundingBox();
  const tabs = await page.getByRole('navigation').last().boundingBox();
  expect(bar && tabs && Math.abs(bar.y + bar.height - tabs.y)).toBeLessThanOrEqual(1);
  if (SHOTS) await page.screenshot({ path: join(OUT, 'phone-opened-keyboard-down.png') });
  await field.focus();
  await setKeyboard(page, KEYBOARD);
  const focused = await box();
  expect([focused?.width, focused?.height]).toEqual([resting?.width, resting?.height]);
  await context.close();
});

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
  expect(g.save.x + g.save.width).toBeLessThanOrEqual(g.viewport.width - 7);
  expect(Math.abs(g.save.y - g.cancel.y)).toBeLessThanOrEqual(1);
  const order = await page
    .locator('[data-section-actions] button')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent));
  expect(order).toEqual(['Full screen', 'Cancel', 'Save']);
  await page.context().close();
});

test('phone: Tab goes text, every toolbar button, Full screen, Cancel, Save; Escape in the toolbar returns to the text', async ({
  browser,
}) => {
  const page = await openSection(browser, { phone: true, theme: 'light' });
  const field = page.getByRole('textbox', { name: 'Edit “Garden”' });
  await field.focus();
  const seen: string[] = [];
  for (let i = 0; i < NAMES.length + 3; i++) {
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
  expect(seen).toEqual([...NAMES, 'Full screen', 'Cancel', 'Save']);
  // Back from Save over Cancel and Full screen into the row.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Escape');
  await expect(field).toBeFocused();
  await page.context().close();
});

test('phone: the bar stays while the tag prompt has the focus', async ({ browser }) => {
  const page = await openSection(browser, { phone: true, theme: 'light' });
  await page.getByRole('textbox', { name: 'Edit “Garden”' }).focus();
  await page.getByRole('button', { name: 'Add tag' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add tag' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('[data-accessory-bar]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-accessory-bar]')).toBeVisible();
  await page.context().close();
});

test('phone: with long text the field grows, the bar stays put and the cursor line stays above it', async ({
  browser,
}) => {
  const page = await openSection(browser, { phone: true, theme: 'light' });
  const field = page.getByRole('textbox', { name: 'Edit “Garden”' });
  await field.focus();
  const before = await geometry(page);
  for (let i = 0; i < 40; i++) await page.keyboard.press('Enter');
  await page.keyboard.type('the last line');
  const after = await geometry(page);
  expect(after.field.height).toBeGreaterThan(before.field.height + 500);
  expect(after.bar.y).toBe(before.bar.y);
  for (const b of [after.cancel, after.save]) {
    expect(insideAbove(b, after.viewport, KEYBOARD)).toBe(true);
  }
  const caretClear = () =>
    page.evaluate(() => {
      const node = window.getSelection()?.focusNode ?? null;
      const el = node instanceof Element ? node : (node?.parentElement ?? null);
      const line = el?.closest('.cm-line')?.getBoundingClientRect();
      const bar = document.querySelector('[data-accessory-bar]')?.getBoundingClientRect();
      return !!line && !!bar && line.top >= 0 && line.bottom <= bar.top + 1;
    });
  await expect.poll(caretClear).toBe(true);
  if (SHOTS) await page.screenshot({ path: join(OUT, 'phone-long-text.png') });
  await page.context().close();
});

test('phone landscape: one row above the keyboard, toolbar left, Cancel and Save right', async ({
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
  for (const b of [g.bar, g.cancel, g.save]) expect(insideAbove(b, g.viewport, 200)).toBe(true);
  expect(g.cancel.x + g.cancel.width).toBeLessThanOrEqual(g.save.x);
  if (SHOTS) await page.screenshot({ path: join(OUT, 'phone-landscape-light.png') });
  await page.context().close();
});

test('phone at 320px and 200% text: Cancel and Save stay inside the screen, above the keyboard', async ({
  browser,
}) => {
  const page = await openSection(browser, { phone: true, theme: 'light' });
  await page.setViewportSize({ width: 320, height: 700 });
  await textAt200(page);
  await page.getByRole('textbox', { name: 'Edit “Garden”' }).focus();
  const viewport = { width: 320, height: 700 };
  for (const name of ['Cancel', 'Save']) {
    const b = await page.getByRole('button', { name, exact: true }).boundingBox();
    expect(insideAbove(b, viewport, KEYBOARD), name).toBe(true);
  }
  await page.context().close();
});

/**
 * The shared editing toolbar in a Today section field (pilot T4): link, list,
 * TODO and tag only. On a phone (coarse pointer, emulated on-screen keyboard)
 * it is the accessory bar fixed on the keyboard with the cursor line above it;
 * on a desktop it is the inline toolbar above the field. Screenshots are
 * written to docs/screenshots/t4-section-toolbar/ only when `T4_SHOTS=1`
 * (regenerate: `T4_SHOTS=1 npx playwright test e2e/section-toolbar.spec.ts`).
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { settle, themeInit, type Theme } from './audit.ts';
import { CLOCK, SCREENS, load, type Ctx } from './screens.ts';

const OUT = fileURLToPath(
  new URL('../../../docs/screenshots/t4-section-toolbar/', import.meta.url),
);
const SHOTS = process.env.T4_SHOTS === '1';
const KEYBOARD = 336;
const NAMES = ['Insert link', 'List item', 'Toggle TODO', 'Add tag'];

/** A shorter visualViewport and a grey block where an on-screen keyboard would sit (a plain string for the page). */
const EMULATE_KEYBOARD = `(() => {
  const keyboard = ${KEYBOARD};
  if (typeof VisualViewport === 'undefined') return;
  Object.defineProperty(VisualViewport.prototype, 'height', {
    configurable: true,
    get: function () { return window.innerHeight - keyboard; },
  });
  document.addEventListener('DOMContentLoaded', function () {
    const kb = document.createElement('div');
    kb.setAttribute('aria-hidden', 'true');
    kb.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:' + keyboard + 'px;background:var(--border);z-index:40;pointer-events:none';
    document.body.appendChild(kb);
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
})();`;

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
  opts: { phone: boolean; theme: Theme },
): Promise<Page> {
  const screen = SCREENS.find((s) => s.slug === 'today-section-edit');
  if (!screen) throw new Error('no today-section-edit screen');
  const context = await browser.newContext({
    viewport: opts.phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    ...(opts.phone ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: 'reduce',
    deviceScaleFactor: 2,
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit(opts.theme));
  if (opts.phone) await context.addInitScript(EMULATE_KEYBOARD);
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

for (const theme of ['light', 'sepia', 'dark'] as const) {
  test(`phone: the bar sits on the keyboard, cursor line above it (${theme})`, async ({
    browser,
  }) => {
    const page = await openSection(browser, { phone: true, theme });
    await page.getByRole('textbox', { name: 'Edit “Garden”' }).focus();
    await expect(page.locator('[data-accessory-bar]')).toBeVisible();
    expect(await names(page)).toEqual(NAMES);
    await expect(page.locator('[data-inline-toolbar]')).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const bar = document.querySelector<HTMLElement>('[data-accessory-bar]');
          const node = window.getSelection()?.focusNode ?? null;
          const el = node instanceof Element ? node : (node?.parentElement ?? null);
          const line = el?.closest('.cm-line')?.getBoundingClientRect() ?? null;
          return {
            bottom: bar?.style.bottom,
            above: !!bar && !!line && line.bottom <= bar.getBoundingClientRect().top,
          };
        }),
      )
      .toEqual({ bottom: `${KEYBOARD}px`, above: true });
    if (SHOTS) await page.screenshot({ path: join(OUT, `phone-${theme}.png`) });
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

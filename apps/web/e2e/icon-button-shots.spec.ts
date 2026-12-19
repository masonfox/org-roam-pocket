/**
 * Today screenshots for the icon button pill (T0, mockup v3), light / sepia /
 * dark at phone width: the day with a nested heading three levels deep, a very
 * long heading that wraps, add-under unavailable (another edit open: both
 * halves disabled, the whole pill dims) and offline (only the pencil is
 * disabled). Written to docs/screenshots/t0-icon-button/ only when
 * `T0_SHOTS=1` (regenerate: `T0_SHOTS=1 npx playwright test e2e/icon-button-shots.spec.ts`).
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, type Browser } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle, themeInit, type Theme } from './audit.ts';
import { CLOCK, SCREENS, load, type Ctx } from './screens.ts';

const OUT = fileURLToPath(new URL('../../../docs/screenshots/t0-icon-button/', import.meta.url));

test.skip(process.env.T0_SHOTS !== '1', 'screenshots are written on demand (T0_SHOTS=1)');

let h: AppHarness;
let ctx: Ctx;
test.beforeAll(async () => {
  h = await startAppHarness();
  ctx = { h, conflictId: '' };
  mkdirSync(OUT, { recursive: true });
});
test.afterAll(async () => {
  await h?.close();
});

async function today(browser: Browser, theme: Theme) {
  const screen = SCREENS.find((s) => s.slug === 'today');
  if (!screen) throw new Error('no today screen');
  const context = await browser.newContext({
    viewport: { width: 390, height: HEIGHTS[390] ?? 844 },
    reducedMotion: 'reduce',
    deviceScaleFactor: 2,
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit(theme));
  const page = await context.newPage();
  await load(page, screen, ctx);
  await screen.open(page, ctx);
  await settle(page);
  return page;
}

for (const theme of ['light', 'sepia', 'dark'] as const) {
  test(`T0 screenshots: ${theme}`, async ({ browser }) => {
    // The day, with Frost > Beds > North bed (three levels deep).
    let page = await today(browser, theme);
    await page.screenshot({ path: join(OUT, `${theme}-today.png`) });
    await page.context().close();

    // Add-under unavailable: another section is open for editing, so every pill is disabled and dims.
    page = await today(browser, theme);
    await page
      .getByRole('button', { name: /^Edit “Frost/u })
      .first()
      .click();
    await page.getByRole('textbox', { name: /^Edit “Frost/u }).waitFor();
    await settle(page);
    await page.screenshot({ path: join(OUT, `${theme}-add-unavailable.png`) });
    await page.context().close();

    // Offline: only the pencil is disabled; the plus still queues.
    page = await today(browser, theme);
    await page.context().setOffline(true);
    await page
      .getByText(/^Offline\./u)
      .first()
      .waitFor();
    await settle(page);
    await page.screenshot({ path: join(OUT, `${theme}-offline.png`) });
    await page.context().close();
  });
}

// Last: adding a topic changes the day the harness serves for the later tests.
for (const theme of ['light', 'sepia', 'dark'] as const) {
  test(`T0 screenshots: long heading, ${theme}`, async ({ browser }) => {
    // A very long heading that wraps onto several lines; the pill follows it.
    const page = await today(browser, theme);
    const long = `Sowing the broad beans and peas under cover before the first hard frost arrives this year in ${theme}`;
    await page.getByRole('textbox', { name: 'New topic for today' }).fill(long);
    await page.getByRole('button', { name: 'Add to today' }).click();
    const heading = page
      .locator('[data-day-body]')
      .getByRole('heading', { name: new RegExp(long) });
    await heading.scrollIntoViewIfNeeded();
    await settle(page);
    await page.screenshot({ path: join(OUT, `${theme}-long-heading.png`) });
    await page.context().close();
  });
}

/**
 * Before and after captures for the Settings tab and the sidebar title (OpenSpec
 * `settings-tab-and-sidebar-title`): the phone tab bar at 390px and the sidebar
 * at 1280px, with the default title and with a custom one. Skipped unless
 * `ORP_SHOTS_DIR` is set, so the normal e2e run writes nothing:
 *
 *   ORP_SHOTS_DIR=docs/screenshots/settings-tab/after npx playwright test settings-tab-shots
 *
 * The same file captures the "before" build (main): it seeds the new
 * server setting (main has no such route and ignores it) and opens `ORP_SHOTS_HASH`
 * (`#/more` on main, `#/settings` by default). Harness captures with invented
 * titles, not device captures.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle } from './audit.ts';

const DIR = process.env.ORP_SHOTS_DIR;
const HASH = process.env.ORP_SHOTS_HASH ?? '#/settings';
test.skip(!DIR, 'set ORP_SHOTS_DIR to capture the Settings tab screenshots');

const CUSTOM = 'Garden Notes';

let h: AppHarness;
test.beforeAll(async () => {
  if (DIR) h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

for (const title of [null, CUSTOM]) {
  const label = title === null ? 'default' : 'custom';

  test(`tab bar 390px, ${label} title`, async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: HEIGHTS[390] ?? 844 },
      deviceScaleFactor: 2,
      reducedMotion: 'reduce',
      colorScheme: 'light',
    });
    await setServerTitle(title);
    const page = await context.newPage();
    await page.goto(`${h.base}/${HASH}`);
    await page.getByText('Appearance', { exact: true }).first().waitFor();
    await settle(page);
    mkdirSync(DIR ?? '.', { recursive: true });
    // The tab bar as drawn, with the screen above it (Settings is the current tab).
    await page.screenshot({ path: join(DIR ?? '.', `tabbar-390-${label}.png`) });
    await context.close();
  });

  test(`sidebar 1280px, ${label} title`, async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: HEIGHTS[1280] ?? 800 },
      reducedMotion: 'reduce',
      colorScheme: 'light',
    });
    await setServerTitle(title);
    const page = await context.newPage();
    await page.goto(`${h.base}/${HASH}`);
    await page.getByText('Appearance', { exact: true }).first().waitFor();
    await settle(page);
    mkdirSync(DIR ?? '.', { recursive: true });
    await page.screenshot({ path: join(DIR ?? '.', `sidebar-1280-${label}.png`) });
    await context.close();
  });
}

/** Sets the title on the server (the "after" build; main has no such route and ignores it). */
async function setServerTitle(title: string | null): Promise<void> {
  await fetch(`${h.base}/api/settings`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sidebarTitle: title }),
  }).catch(() => undefined);
}

// The Sidebar title field itself (after only: main has no such field), scrolled into view.
for (const width of [390, 1280]) {
  test(`Sidebar title field ${width}px`, async ({ browser }) => {
    await setServerTitle(CUSTOM);
    const context = await browser.newContext({
      viewport: { width, height: HEIGHTS[width] ?? 800 },
      deviceScaleFactor: width < 1024 ? 2 : 1,
      reducedMotion: 'reduce',
      colorScheme: 'light',
    });
    const page = await context.newPage();
    await page.goto(`${h.base}/${HASH}`);
    const field = page.getByRole('textbox', { name: 'Sidebar title' });
    test.skip((await field.count()) === 0, 'this build has no Sidebar title field');
    await field.scrollIntoViewIfNeeded();
    await settle(page);
    // A fresh context with empty storage: the title is the server's.
    await page.locator('[data-sidebar-title]').first().waitFor({ state: 'attached' });
    mkdirSync(DIR ?? '.', { recursive: true });
    await page.screenshot({ path: join(DIR ?? '.', `settings-field-${width}.png`) });
    await context.close();
  });
}

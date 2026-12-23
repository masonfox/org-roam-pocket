/**
 * Settings on phones (OpenSpec `settings-reorg`, L2): the grouped root fits an
 * iPhone screen with Sync now in view, and every sub-screen deep-links,
 * survives a reload and is left with its back link or the browser's Back.
 * Chromium and WebKit (the iPhone's engine) against the built app.
 */
import { chromium, expect, test, webkit, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';

let h: AppHarness;
const browsers = new Map<string, Browser>();

test.beforeAll(async () => {
  h = await startAppHarness();
  browsers.set('chromium', await chromium.launch());
  browsers.set('webkit', await webkit.launch());
});
test.afterAll(async () => {
  for (const b of browsers.values()) await b.close();
  await h?.close();
});

async function open(engine: 'chromium' | 'webkit', hash: string): Promise<Page> {
  const browser = browsers.get(engine);
  if (!browser) throw new Error(`no ${engine}`);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  await page.goto(`${h.base}/${hash}`);
  return page;
}

const SUB_SCREENS = [
  ['appearance', 'Appearance'],
  ['sidebar', 'Sidebar title'],
  ['sync', 'Sync details'],
  ['offline', 'Offline copy'],
] as const;

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const row = (page: Page, section: string) => page.locator(`a[data-settings-row="${section}"]`);
const hash = (page: Page) => new URL(page.url()).hash;

for (const engine of ['chromium', 'webkit'] as const) {
  test(`phone root fits 390x844 with Sync now in view (${engine})`, async () => {
    const page = await open(engine, '#/settings');
    await expect(page.getByText(/^Last synced (?!—)/u)).toBeVisible();
    await expect(page.getByText('Version', { exact: true })).toBeVisible();
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    console.log(`settings root scrollHeight (${engine}): ${height}`);
    expect(height).toBeLessThanOrEqual(844);
    await expect(page.getByRole('button', { name: 'Sync now' })).toBeInViewport({ ratio: 1 });
    for (const [section] of SUB_SCREENS) {
      const box = await row(page, section).boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    await page.context().close();
  });

  test(`drill in, back link and browser Back (${engine})`, async () => {
    const page = await open(engine, '#/settings');
    const tab = page.getByRole('navigation', { name: 'Primary' }).getByRole('link', {
      name: 'Settings',
    });
    for (const [section, name] of SUB_SCREENS) {
      await row(page, section).click();
      await expect(h1(page, name)).toBeFocused();
      expect(hash(page)).toBe(`#/settings/${section}`);
      await expect(tab).toHaveAttribute('aria-current', 'page');
      await page.getByRole('button', { name: 'Back to Settings' }).click();
      await expect(row(page, section)).toBeFocused();
      expect(hash(page)).toBe('#/settings');

      await row(page, section).click();
      await expect(h1(page, name)).toBeVisible();
      await page.goBack();
      await expect(row(page, section)).toBeFocused();
      expect(hash(page)).toBe('#/settings');
    }
    await page.context().close();
  });

  test(`the focus ring follows drill-in and Back for the keyboard, not a tap (${engine})`, async () => {
    const page = await open(engine, '#/settings');
    const ring = (locator: ReturnType<Page['locator']>) =>
      locator.evaluate((el) => el.matches(':focus-visible'));
    await row(page, 'sync').click();
    await expect(h1(page, 'Sync details')).toBeFocused();
    expect(await ring(h1(page, 'Sync details'))).toBe(false);
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(row(page, 'sync')).toBeFocused();
    expect(await ring(row(page, 'sync'))).toBe(false);

    await page.keyboard.press('Enter');
    await expect(h1(page, 'Sync details')).toBeFocused();
    expect(await ring(h1(page, 'Sync details'))).toBe(true);
    await page.goBack();
    await expect(row(page, 'sync')).toBeFocused();
    expect(await ring(row(page, 'sync'))).toBe(true);
    await page.context().close();
  });

  test(`a title still being typed is saved on leaving the sub-screen (${engine})`, async () => {
    const saved = async () =>
      ((await (await fetch(`${h.base}/api/settings`)).json()) as { sidebarTitle: string | null })
        .sidebarTitle;
    const page = await open(engine, '#/settings');
    const field = page.getByRole('textbox', { name: 'Sidebar title' });
    await row(page, 'sidebar').click();
    await field.fill(`Back link ${engine}`);
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await expect.poll(saved).toBe(`Back link ${engine}`);
    await row(page, 'sidebar').click();
    await field.fill(`Browser Back ${engine}`);
    await page.goBack();
    await expect.poll(saved).toBe(`Browser Back ${engine}`);
    await expect(row(page, 'sidebar')).toContainText(`Browser Back ${engine}`);
    await page.context().close();
  });

  test(`sub-screens deep-link and survive a reload; #/more is the root (${engine})`, async () => {
    const page = await open(engine, '#/today');
    for (const [section, name] of SUB_SCREENS) {
      await page.goto(`${h.base}/#/settings/${section}`);
      await expect(h1(page, name)).toBeVisible();
      await page.reload();
      await expect(h1(page, name)).toBeVisible();
      expect(hash(page)).toBe(`#/settings/${section}`);
    }
    // A reload after a drill-in still goes Back to the root it came from.
    await page.goto(`${h.base}/#/settings`);
    await row(page, 'sync').click();
    await expect(h1(page, 'Sync details')).toBeVisible();
    await page.reload();
    await expect(h1(page, 'Sync details')).toBeVisible();
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(row(page, 'sync')).toBeVisible();
    expect(hash(page)).toBe('#/settings');

    await page.context().close();

    // An old More link is a bookmark or a PWA link: a fresh load.
    const more = await open(engine, '#/more');
    await expect(row(more, 'appearance')).toBeVisible();
    await expect(h1(more, 'Settings')).toBeVisible();
    expect(hash(more)).toBe('#/settings');
    await more.context().close();
    const unknown = await open(engine, '#/settings/nothing');
    await expect(row(unknown, 'appearance')).toBeVisible();
    await expect(h1(unknown, 'Settings')).toBeVisible();
    await unknown.context().close();
  });
}

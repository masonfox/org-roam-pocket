/**
 * Settings (OpenSpec `settings-reorg`). Phones (L2): the grouped root fits an
 * iPhone screen with Sync now in view, and every sub-screen deep-links,
 * survives a reload and is left with its back link or the browser's Back.
 * Desktops (L3): one page with a sticky section nav, and section addresses.
 * Chromium and WebKit (the iPhone's engine) against the built app.
 */
import { chromium, expect, test, webkit, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { axeProblems, textAt200 } from './audit.ts';
import { APPEARANCE_KEY } from '../src/theme/prepaint.ts';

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

  // The card above the rows must not grow when the sync details arrive: a tap that
  // spans that moment would miss its row (the WebKit flake on the title test below).
  test(`the rows stay put while the sync details load (${engine})`, async () => {
    const browser = browsers.get(engine);
    if (!browser) throw new Error(`no ${engine}`);
    // A December time: its month is written longer than September's in some locales.
    const late = '2030-12-28T10:58:00';
    const earlier = '2029-12-28T10:58:00';
    for (const locale of ['en-US', 'zh-CN']) {
      // 768px has the time beside "Sync now", where any growth of the line shows as width.
      for (const width of [320, 390, 430, 768]) {
        const context = await browser.newContext({
          viewport: { width, height: 844 },
          locale,
          serviceWorkers: 'block',
        });
        const page = await context.newPage();
        let release!: () => void;
        const held = new Promise<void>((resolve) => (release = resolve));
        let served!: () => void;
        const detailsServed = new Promise<void>((resolve) => (served = resolve));
        // Two requests land here: the details (GET) and the pull on open (POST), which
        // answers with the details nested and overwrites what the GET showed. The pull
        // is always answered last, and only its time is in 2030, so 2030 shows both are in.
        await page.route('**/api/sync', async (route) => {
          await held;
          const pull = route.request().method() === 'POST';
          const response = await route.fetch();
          const json = (await response.json()) as { details?: object };
          const time = pull ? late : earlier;
          const times = { lastPullAt: time, lastPushAt: time };
          if (pull) await detailsServed;
          await route.fulfill({
            response,
            json: pull
              ? { ...json, details: { ...json.details, ...times } }
              : { ...json, ...times },
          });
          if (!pull) served();
        });
        await page.goto(`${h.base}/#/settings`);
        // The grid cell is always present (sized by the invisible sample spans), whatever
        // text it currently shows: nothing, then "Checking sync status…", then the answer.
        const line = page.locator('[data-status-card] p:not([data-status-reason])');
        await expect(line).not.toContainText('2030');
        const boxes = async () => [
          await line.boundingBox(),
          await row(page, 'sidebar').boundingBox(),
        ];
        const before = await boxes();
        release();
        await expect(line).toContainText('2030');
        expect(await boxes(), `${locale} at ${width}px`).toEqual(before);
        // A later request may still be on its way.
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await context.close();
      }
    }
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

const WIDE_SECTIONS = [
  'Sync',
  'Appearance',
  'Sidebar',
  'Keyboard shortcuts',
  'Offline',
  'About',
] as const;
/** A section's address: its name, but `shortcuts` for Keyboard shortcuts. */
const address = (name: string) =>
  name === 'Keyboard shortcuts' ? 'shortcuts' : name.toLowerCase();

async function openWide(
  engine: 'chromium' | 'webkit',
  hash: string,
  { width = 1280, appearance = 'light', motion = 'reduce' as 'reduce' | 'no-preference' } = {},
): Promise<Page> {
  const browser = browsers.get(engine);
  if (!browser) throw new Error(`no ${engine}`);
  const context = await browser.newContext({
    viewport: { width, height: 800 },
    reducedMotion: motion,
    serviceWorkers: 'block',
  });
  await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [
    APPEARANCE_KEY,
    appearance,
  ] as const);
  const page = await context.newPage();
  await page.goto(`${h.base}/${hash}`);
  return page;
}

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const nav = (page: Page) => page.getByRole('navigation', { name: 'Settings sections' });
const navLink = (page: Page, name: string) => nav(page).getByRole('link', { name, exact: true });
/** Loaded: the details are in, so nothing above a section will move again. */
const loaded = async (page: Page) => {
  await expect(page.getByText(/^Last synced (?!—)/u)).toBeVisible();
};
const boxOf = async (locator: ReturnType<Page['locator']>) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error('not shown');
  return box;
};
const top = async (page: Page, name: string) => (await boxOf(region(page, name))).y;
/** Where a section lands: under the sticky header, not behind it. */
const landed = async (page: Page, name: string) => {
  const header = await boxOf(page.locator('header'));
  await expect
    .poll(async () => {
      const atEnd = await page.evaluate(
        () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2,
      );
      const y = await top(page, name);
      const under = y >= header.y + header.height;
      return under && (atEnd || y <= header.y + header.height + 40)
        ? 'under the header'
        : `top ${y}, header foot ${header.y + header.height}, at end ${atEnd}`;
    })
    .toBe('under the header');
};

for (const engine of ['chromium', 'webkit'] as const) {
  test(`one page on a desktop (${engine})`, async () => {
    for (const width of [1024, 1280]) {
      const page = await openWide(engine, '#/settings', { width });
      await loaded(page);
      const headings = page.getByRole('main').getByRole('heading', { level: 2 });
      expect(await headings.allTextContents()).toEqual([...WIDE_SECTIONS]);
      const size = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      }));
      console.log(`settings page at ${width}x800 (${engine}): ${size.height}px tall`);
      expect(size.width).toBe(width);
      // Sixteen families, four tiles a row.
      const tiles = await page
        .locator('[role="radiogroup"] label')
        .evaluateAll((all) => all.map((l) => Math.round(l.getBoundingClientRect().top)));
      expect(new Set(tiles).size).toBe(4);
      // Two columns of details, the last error across both.
      const box = (term: string) =>
        boxOf(region(page, 'Sync').getByText(term, { exact: true }).locator('..'));
      expect((await box('Last pull')).y).toBe((await box('Last push')).y);
      expect((await box('Last push')).x).toBeGreaterThan((await box('Last pull')).x);
      expect((await box('Last error')).width).toBeGreaterThan(1.8 * (await box('Last pull')).width);
      // The status, Sync now and the Appearance control sit beside their headings.
      const middle = async (l: ReturnType<Page['locator']>) => {
        const b = await boxOf(l);
        return b.y + b.height / 2;
      };
      for (const [name, control] of [
        ['Sync', page.getByRole('button', { name: 'Sync now' })],
        ['Appearance', page.getByRole('group', { name: 'Appearance' })],
      ] as const) {
        const heading = page.getByRole('heading', { level: 2, name, exact: true });
        expect(Math.abs((await middle(heading)) - (await middle(control)))).toBeLessThan(8);
      }
      expect(await top(page, 'Offline')).toBe(await top(page, 'About'));
      // The nav stays in view at the foot of the page, and follows the scroll.
      await expect(navLink(page, 'Sync')).toHaveAttribute('aria-current', 'location');
      await page.mouse.move(width / 2, 400);
      await page.mouse.wheel(0, 5000);
      await expect(navLink(page, 'About')).toHaveAttribute('aria-current', 'location');
      await expect(navLink(page, 'Sync')).toBeInViewport({ ratio: 1 });
      await page.mouse.wheel(0, -5000);
      await expect(navLink(page, 'Sync')).toHaveAttribute('aria-current', 'location');
      await page.context().close();
    }
  });

  test(`the section nav scrolls, focuses and marks (${engine})`, async () => {
    for (const motion of ['reduce', 'no-preference'] as const) {
      const page = await openWide(engine, '#/settings', { motion });
      await loaded(page);
      for (const name of ['About', 'Sidebar', 'Offline', 'Appearance', 'Sync']) {
        await navLink(page, name).click();
        await expect(region(page, name)).toBeFocused();
        await landed(page, name);
        await expect(navLink(page, name)).toHaveAttribute('aria-current', 'location');
        // Choosing a section adds no history entry and leaves the address.
        expect(hash(page)).toBe('#/settings');
      }
      // The next Tab goes into the chosen section, not back through the nav.
      await navLink(page, 'Sidebar').focus();
      await page.keyboard.press('Enter');
      await expect(region(page, 'Sidebar')).toBeFocused();
      await page.keyboard.press('Tab');
      // WebKit's Tab skips links and buttons; the field is a stop in both engines.
      await expect(page.getByRole('textbox', { name: 'Sidebar title' })).toBeFocused();
      await page.context().close();
    }
  });

  test(`section address scrolls and focuses (${engine})`, async () => {
    for (const name of WIDE_SECTIONS) {
      const page = await openWide(engine, `#/settings/${address(name)}`);
      await loaded(page);
      await expect(region(page, name)).toBeFocused();
      await landed(page, name);
      await expect(navLink(page, name)).toHaveAttribute('aria-current', 'location');
      expect(hash(page)).toBe(`#/settings/${address(name)}`);
      await page.context().close();
    }
    // Typed while Settings is already open.
    const page = await openWide(engine, '#/settings');
    await loaded(page);
    await page.goto(`${h.base}/#/settings/sidebar`);
    await expect(region(page, 'Sidebar')).toBeFocused();
    await landed(page, 'Sidebar');
    await page.context().close();
    // About is a section on a desktop only.
    const phone = await open(engine, '#/settings/about');
    await expect(row(phone, 'appearance')).toBeVisible();
    await expect(h1(phone, 'Settings')).toBeVisible();
    await phone.context().close();
  });
}

test('the desktop page is axe clean in Light and Dark', async () => {
  for (const appearance of ['light', 'dark']) {
    const page = await openWide('chromium', '#/settings', { appearance });
    await loaded(page);
    expect((await axeProblems(page)).problems, appearance).toEqual([]);
    await page.context().close();
  }
});

test('200% text on a desktop: nothing scrolls sideways and the nav still works', async () => {
  for (const width of [1024, 1280]) {
    const page = await openWide('chromium', '#/settings', { width });
    await loaded(page);
    await textAt200(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    // The three Appearance options stay on one row.
    const options = await page
      .getByRole('group', { name: 'Appearance' })
      .locator('label')
      .evaluateAll((all) => all.map((l) => Math.round(l.getBoundingClientRect().top)));
    expect(new Set(options).size, `${width}px`).toBe(1);
    await navLink(page, 'Sidebar').click();
    await expect(region(page, 'Sidebar')).toBeFocused();
    await expect(region(page, 'Sidebar')).toBeInViewport();
    await page.context().close();
  }
});

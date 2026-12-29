/**
 * Quick Add on a phone in a real browser, against the real API and a temporary
 * git remote: the + button, writing in place and full screen in one column over
 * the visual viewport (an emulated 336px keyboard), the draft, Add, and the
 * theme's colours. The tests that write to the remote run last.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { FAMILIES } from '../src/styles/themes.generated.ts';
import { APPEARANCE_KEY, FAMILY_KEY } from '../src/theme/prepaint.ts';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { axeProblems, HEIGHTS, settle, textAt200 } from './audit.ts';
import { emulateKeyboard, setKeyboard } from './keyboard-emulation.ts';
import { CLOCK } from './screens.ts';

const KEYBOARD = 336;
const QUICK = 'New topic for today';

let h: AppHarness;
test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

interface Options {
  width?: number;
  hash?: string;
  family?: string;
  appearance?: 'light' | 'dark';
}

async function open(browser: Browser, options: Options = {}) {
  const { width = 390, hash = '#/today', family, appearance = 'light' } = options;
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(emulateKeyboard(KEYBOARD));
  if (family)
    await context.addInitScript(
      (pairs) => {
        for (const [k, v] of pairs) window.localStorage.setItem(k, v);
      },
      [
        [FAMILY_KEY, family],
        [APPEARANCE_KEY, appearance],
      ] as [string, string][],
    );
  const page = await context.newPage();
  await page.goto(`${h.base}/${hash}`);
  await page.locator('[data-day-title]').waitFor();
  await page.locator('[data-today] h2, [data-today] [data-empty-state]').first().waitFor();
  await settle(page);
  return page;
}

const plus = (page: Page) => page.locator('[data-quick-add-open]');
const field = (page: Page) => page.getByRole('textbox', { name: /^New topic for /u });
const column = (page: Page) => page.locator('[data-quick-add]');
const bar = (page: Page) => page.locator('[data-accessory-bar]');
const stars = (page: Page) => column(page).locator('.composer-stars');
const send = (page: Page) => page.getByRole('button', { name: 'Add', exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const box = async (l: ReturnType<Page['locator']>) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('not visible');
  return b;
};
const above = (page: Page) => (page.viewportSize()?.height ?? 0) - KEYBOARD;

async function openQuick(page: Page) {
  await plus(page).click();
  await expect(field(page)).toBeFocused();
  await expect(page.getByRole('toolbar', { name: 'Formatting' })).toBeVisible();
  await settle(page);
}

/** A token's colour as computed. */
const token = (page: Page, name: string) =>
  page.evaluate((n) => {
    const probe = document.createElement('div');
    probe.style.color = `var(${n})`;
    document.body.append(probe);
    const v = getComputedStyle(probe).color;
    probe.remove();
    return v;
  }, name);
const css = (l: ReturnType<Page['locator']>, prop: string) =>
  l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

test('at rest a + button sits above the tab bar, and the day ends clear of it', async ({
  browser,
}) => {
  const page = await open(browser);
  await expect(field(page)).toBeHidden();
  const b = await box(plus(page));
  expect(b.width).toBeGreaterThanOrEqual(44);
  expect(b.width).toBe(b.height);
  expect(await css(plus(page), 'box-shadow')).toBe('none');
  const tabs = await box(page.locator('nav[aria-label="Primary"]:visible'));
  // Inset from the right and lifted off the tab bar by --space-6 (24px); the
  // tab bar's 1px top rule is inside that space.
  expect(Math.round(390 - (b.x + b.width))).toBe(24);
  expect(Math.round(tabs.y - (b.y + b.height))).toBe(23);
  // Short enough that the day overflows, so its end has to scroll clear.
  await page.setViewportSize({ width: 390, height: 480 });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const last = await box(page.locator('[data-today] p').last());
  expect(last.y + last.height).toBeLessThanOrEqual((await box(plus(page))).y);
  await page.context().close();
});

test('+ writes in place: one column above the keyboard, nothing behind it scrolls, and Cancel returns with the draft', async ({
  browser,
}) => {
  const page = await open(browser);
  await page.evaluate(() => window.scrollTo(0, 40));
  const y = await page.evaluate(() => window.scrollY);
  await openQuick(page);
  const col = await box(column(page));
  expect([col.y, col.height]).toEqual([0, above(page)]);
  const b = await box(bar(page));
  expect(Math.abs(b.y + b.height - above(page))).toBeLessThanOrEqual(1);
  const f = await box(field(page));
  expect(f.y + f.height).toBeLessThanOrEqual(b.y + 1);
  // The page has nothing to scroll; the day scrolls inside the column.
  expect(
    await page.evaluate(() => [window.scrollY, document.documentElement.style.overflow]),
  ).toEqual([0, 'hidden']);
  // Long text grows in the column and its end stays above the bar.
  await field(page).fill(Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n'));
  await settle(page);
  const long = await box(field(page));
  expect(long.y + long.height).toBeLessThanOrEqual((await box(bar(page))).y + 1);
  // Keyboard down: the column takes the whole screen, the bar at its end.
  await setKeyboard(page, 0);
  await expect.poll(async () => (await box(column(page))).height).toBe(page.viewportSize()?.height);
  await setKeyboard(page, KEYBOARD);
  await field(page).fill('Buy milk');
  await button(page, 'Cancel').click();
  await expect(column(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
  await openQuick(page);
  await expect(field(page)).toHaveValue('Buy milk');
  await page.context().close();
});

test('full screen keeps the text, the caret and the star', async ({ browser }) => {
  const page = await open(browser);
  await openQuick(page);
  const star = css(stars(page), 'color');
  expect(await star).toBe(await token(page, '--org-star'));
  // The rule at the field's left: in place only.
  const rule = () =>
    column(page)
      .locator('.section-edit')
      .evaluate((el) => getComputedStyle(el, '::before').content);
  expect(await rule()).toBe('""');
  await field(page).fill('Buy milk');
  await field(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(3, 3));
  const node = await field(page).elementHandle();
  const inPlace = await box(field(page));
  const starInPlace = await box(stars(page));
  await button(page, 'Full screen').click();
  const dialog = page.getByRole('dialog', { name: QUICK });
  await expect(dialog).toBeVisible();
  await expect(field(page)).toBeFocused();
  expect(
    await node?.evaluate((el: HTMLTextAreaElement) => [el.isConnected, el.selectionStart]),
  ).toEqual([true, 3]);
  expect(await css(stars(page), 'color')).toBe(await token(page, '--org-star'));
  expect(await rule()).toBe('none');
  // The text does not move sideways, and the star keeps its place on the line.
  const full = await box(field(page));
  const starFull = await box(stars(page));
  expect(full.x).toBe(inPlace.x);
  expect(starFull.y - full.y).toBeCloseTo(starInPlace.y - inPlace.y, 0);
  // Cancel and Add are in the header; the text fills down to the bar.
  expect((await box(send(page))).y).toBeLessThan(full.y);
  expect(full.y + full.height).toBeLessThanOrEqual((await box(bar(page))).y + 1);
  await button(page, 'Back to the day').click();
  await expect(dialog).toHaveCount(0);
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue('Buy milk');
  await page.context().close();
});

/** The vertical centre of what is painted in `clip`, against its corner's colour. */
async function inkCentre(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
) {
  const png = (await page.screenshot({ clip, caret: 'hide', scale: 'device' })).toString('base64');
  const [top, bottom, height] = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const g = canvas.getContext('2d') as CanvasRenderingContext2D;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    const painted: number[] = [];
    for (let i = 0; i < d.length; i += 4)
      if ([0, 1, 2].reduce((sum, c) => sum + Math.abs(Number(d[i + c]) - Number(d[c])), 0) > 60)
        painted.push(Math.floor(i / 4 / img.width));
    return [Number(painted[0]), Number(painted.at(-1)), img.height];
  }, png);
  return clip.y + ((Number(top) + Number(bottom) + 1) / 2) * (clip.height / Number(height));
}

for (const kind of ['typed', 'placeholder'] as const) {
  test(`the star is level with the first line, ${kind}, in place and full screen`, async ({
    browser,
  }) => {
    const page = await open(browser);
    await openQuick(page);
    // Capitals and small letters: the star belongs between their two middles.
    for (const view of ['place', 'full']) {
      if (view === 'full') await button(page, 'Full screen').click();
      await settle(page);
      const centres: number[] = [];
      for (const glyphs of ['xxxx', 'HHHH']) {
        await field(page).fill(kind === 'typed' ? glyphs : '');
        await field(page).evaluate(
          (el: HTMLTextAreaElement, text) => (el.placeholder = text),
          kind === 'typed' ? '' : glyphs,
        );
        await settle(page);
        const f = await box(field(page));
        centres.push(await inkCentre(page, { x: f.x + 2, y: f.y + 2, width: 30, height: 40 }));
      }
      const s = await box(stars(page));
      const star = await inkCentre(page, { ...s, y: s.y - 4, height: s.height + 8 });
      const [small = 0, capital = 0] = centres;
      const middle = (small + capital) / 2;
      // Within 1px on iOS, where it was tuned; Chromium on Linux puts these
      // glyphs up to 1.5px apart, so the exact offset is pinned as well.
      expect(Math.abs(star - middle), view).toBeLessThanOrEqual(1.6);
      const line = await box(field(page));
      // The field still holds the placeholder's or the typed text, as `kind` says.
      expect(s.y - line.y, view).toBeCloseTo(kind === 'typed' ? 9.3 : 8, 1);
    }
    await page.context().close();
  });
}

const HALVES = FAMILIES.flatMap((f) =>
  (['light', 'dark'] as const).flatMap((appearance) =>
    f.halves[appearance] === undefined ? [] : [{ family: f.id, appearance }],
  ),
);

test('+ and Add wear the accent in every theme, dimmed while Add is disabled', async ({
  browser,
}) => {
  for (const { family, appearance } of HALVES) {
    const page = await open(browser, { family, appearance });
    const what = `${family} ${appearance}`;
    const accent = await token(page, '--accent');
    expect(await css(plus(page), 'background-color'), what).toBe(accent);
    await openQuick(page);
    await expect(send(page)).toBeDisabled();
    expect(await css(send(page), 'background-color'), what).toBe(accent);
    expect(await css(send(page), 'opacity'), what).toBe('0.5');
    expect(await css(stars(page), 'color'), what).toBe(await token(page, '--org-star'));
    await field(page).fill('Seed');
    await expect(send(page)).toBeEnabled();
    await expect.poll(() => css(send(page), 'opacity'), { message: what }).toBe('1');
    await page.context().close();
  }
});

test('in place and full screen pass axe, and fit 320px at 200% text', async ({ browser }) => {
  const page = await open(browser);
  await openQuick(page);
  expect((await axeProblems(page)).problems).toEqual([]);
  await button(page, 'Full screen').click();
  expect((await axeProblems(page)).problems).toEqual([]);
  await button(page, 'Back to the day').click();
  await page.setViewportSize({ width: 320, height: HEIGHTS[320] ?? 800 });
  await textAt200(page);
  await expect.poll(async () => (await box(column(page))).height).toBe(above(page));
  await settle(page);
  for (const name of ['Full screen', 'Cancel', 'Add']) {
    const b = await box(button(page, name));
    expect(b.x, name).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, name).toBeLessThanOrEqual(320);
    expect(b.y + b.height, name).toBeLessThanOrEqual(above(page) + 0.5);
  }
  await page.context().close();
});

test('landscape with the keyboard up: every control stays above it', async ({ browser }) => {
  const page = await open(browser);
  await page.setViewportSize({ width: 844, height: 560 });
  await openQuick(page);
  await expect.poll(async () => (await box(column(page))).height).toBe(above(page));
  for (const full of [false, true]) {
    if (full) await button(page, 'Full screen').click();
    for (const name of [full ? 'Back to the day' : 'Full screen', 'Cancel', 'Add']) {
      const b = await box(button(page, name));
      expect(b.y, name).toBeGreaterThanOrEqual(0);
      expect(b.y + b.height, name).toBeLessThanOrEqual(above(page) + 0.5);
    }
    const f = await box(field(page));
    expect(f.y).toBeGreaterThanOrEqual(0);
    expect(f.y + f.height).toBeLessThanOrEqual((await box(bar(page))).y + 1);
  }
  await page.context().close();
});

test('the New tab shortcut opens Quick Add on the field', async ({ browser }) => {
  const page = await open(browser);
  await page
    .locator('nav[aria-label="Primary"]:visible')
    .getByRole('link', { name: 'New' })
    .click();
  await page.getByRole('button', { name: /journal/iu }).click();
  await expect(column(page)).toBeVisible();
  await expect(field(page)).toBeFocused();
  await page.context().close();
});

// The tests from here write to the remote.

test('Add writes the topic, returns to the day and shows the new entry', async ({ browser }) => {
  const page = await open(browser);
  await openQuick(page);
  await field(page).fill('Net the brassicas');
  await send(page).click();
  await expect(column(page)).toHaveCount(0);
  await expect(plus(page)).toBeFocused();
  await expect(page.getByRole('heading', { name: /^Net the brassicas/u })).toBeInViewport();
  expect(h.blob('journal/2026-12-14.org')).toContain('* Net the brassicas');
  await openQuick(page);
  await expect(field(page)).toHaveValue('');
  await page.context().close();
});

test('on a day with no file, + adds its first topic', async ({ browser }) => {
  const page = await open(browser, { hash: '#/today/2026-11-20' });
  await openQuick(page);
  await field(page).fill('First line of the day');
  await send(page).click();
  await expect(page.getByRole('heading', { name: /^First line of the day/u })).toBeVisible();
  expect(h.blob('journal/2026-11-20.org')).toContain('* First line of the day');
  await page.context().close();
});

test('an Add the server cannot confirm queues the text and the composer frees at once (queue-first)', async ({
  browser,
}) => {
  // Superseded by queue-first-journal-adds (design decision 1): storage
  // always wins first, so the composer closes right away and a failure
  // the device could not clear surfaces later as a card, never as an
  // inline alert that keeps the composer open and the text in it.
  const page = await open(browser);
  await page.route('**/api/journal', (route) => route.fulfill({ status: 500, body: '{}' }));
  await openQuick(page);
  await field(page).fill('Lime the brassica bed');
  await send(page).click();
  await expect(plus(page)).toBeVisible();
  const card = page.locator('[data-queued]').filter({ hasText: 'Lime the brassica bed' });
  await expect(card).toBeVisible();
  await expect(card.locator('[data-queued-marker]')).toContainText('not sent yet');
  await page.context().close();
});

test('offline, Add queues the text and returns to the day', async ({ browser }) => {
  const page = await open(browser);
  await openQuick(page);
  await page.context().setOffline(true);
  await field(page).fill('Seed order for spring');
  await send(page).click();
  await expect(column(page)).toHaveCount(0);
  await expect(page.locator('[data-queued]')).toContainText('Seed order for spring');
  await page.context().close();
});

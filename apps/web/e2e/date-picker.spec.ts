/**
 * Issue #26 (OpenSpec change fix-date-picker-26): "Pick a date" on a phone.
 * iOS Safari has `showPicker()` but it does nothing for date inputs and
 * throws nothing, so the calendar must not depend on it: a tap has to land on
 * the native date input itself, which opens the platform's picker. Run in
 * iPhone (WebKit) and Pixel (Chromium) emulation with touch, on the built app
 * against the real API. A headless browser draws no native picker, so the
 * tests check what makes it open: the tap's hit target, the click's target and
 * focus are the date input, and `showPicker()` is not what the tap relies on.
 *
 * Playwright's Windows WebKit has no date input (`type=date` reports `text`);
 * nothing here depends on the input's type.
 */
import {
  chromium,
  devices,
  expect,
  test,
  webkit,
  type Browser,
  type BrowserType,
  type Page,
} from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { settle } from './audit.ts';
import { CLOCK } from './screens.ts';

let h: AppHarness;

test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

/**
 * Records where pointer events, clicks and focus land, whether a click on the
 * date input kept its default action (the picker opening), and every
 * showPicker() call.
 */
const TRACE = () => {
  const w = window as unknown as { __trace: string[] };
  w.__trace = [];
  const name = (el: EventTarget | null) =>
    el instanceof Element
      ? `${el.tagName.toLowerCase()}${el.hasAttribute('data-date-input') ? '[data-date-input]' : ''}`
      : String(el);
  for (const type of ['touchstart', 'pointerdown', 'click', 'focusin']) {
    document.addEventListener(type, (e) => w.__trace.push(`${type} ${name(e.target)}`), true);
  }
  // Bubble phase on window: after the app's handlers, so a preventDefault() anywhere shows.
  window.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.hasAttribute('data-date-input')) {
      w.__trace.push(`click-prevented ${e.defaultPrevented}`);
    }
  });
  const proto = HTMLInputElement.prototype as { showPicker?: () => void };
  const original = proto.showPicker;
  if (original) {
    proto.showPicker = function (this: HTMLInputElement) {
      w.__trace.push('showPicker');
      original.call(this);
    };
  }
};

const DEVICES: [string, BrowserType, (typeof devices)[string]][] = [
  ['iPhone 15 WebKit', webkit, devices['iPhone 15']],
  ['Pixel 7 Chromium', chromium, devices['Pixel 7']],
];

/** A day with no journal file per device (the remote is shared by the tests). */
const EMPTY_DAY: Record<string, { id: string; title: string; short: string }> = {
  'iPhone 15 WebKit': { id: '2026-11-19', title: 'November, 19 2026 (Thu)', short: 'Thu 19' },
  'Pixel 7 Chromium': { id: '2026-11-18', title: 'November, 18 2026 (Wed)', short: 'Wed 18' },
};

const dayTitle = (page: Page) => page.locator('[data-day-title]');

for (const [label, engine, device] of DEVICES) {
  test.describe(label, () => {
    let browser: Browser;
    let page: Page;

    test.beforeAll(async () => {
      browser = await engine.launch();
    });
    test.afterAll(async () => {
      await browser?.close();
    });
    test.beforeEach(async () => {
      const context = await browser.newContext({ ...device, reducedMotion: 'reduce' });
      await context.clock.setFixedTime(CLOCK);
      await context.addInitScript(TRACE);
      page = await context.newPage();
      await page.goto(`${h.base}/#/today`);
      await expect(dayTitle(page)).toHaveText('December, 14 2026 (Mon)');
    });
    test.afterEach(async () => {
      await page?.context().close();
    });

    test(`a tap on Pick a date lands on the native date input (${label})`, async () => {
      const control = page.getByLabel('Pick a date');
      await expect(control).toHaveCount(1);
      // Web fonts and the day's content can still move the rows after the title
      // shows (WebKit), so each attempt takes a box that holds still and hit
      // tests its centre, until both pass. A control that something covers for
      // good still fails.
      await page.evaluate(() => document.fonts.ready);
      let x = 0;
      let y = 0;
      let size = { width: 0, height: 0 };
      await expect(async () => {
        await settle(page);
        const before = await control.boundingBox();
        await settle(page);
        const box = await control.boundingBox();
        if (!box) throw new Error('Pick a date has no box');
        expect(box).toEqual(before);
        size = box;
        x = box.x + box.width / 2;
        y = box.y + box.height / 2;
        const hit = await page.evaluate(
          ([px, py]) => {
            const el = document.elementFromPoint(px ?? 0, py ?? 0);
            return el?.hasAttribute('data-date-input')
              ? 'date input'
              : (el?.outerHTML ?? 'nothing');
          },
          [x, y],
        );
        expect(hit).toBe('date input');
      }).toPass({ timeout: 5_000 });
      // The whole 44px calendar target is the input, not an icon or a button over it.
      expect(size.width).toBeGreaterThanOrEqual(44);
      expect(size.height).toBeGreaterThanOrEqual(44);

      await page.evaluate(() => {
        (window as unknown as { __trace: string[] }).__trace.length = 0;
      });
      await page.touchscreen.tap(x, y);
      const trace = await page.evaluate(() => (window as unknown as { __trace: string[] }).__trace);
      expect(trace).toContain('touchstart input[data-date-input]');
      expect(trace).toContain('click input[data-date-input]');
      // Nothing cancels the click's native activation.
      expect(trace).toContain('click-prevented false');
      expect(trace).not.toContain('click-prevented true');
      // A touch tap leaves the picker to the browser: iOS's showPicker() does nothing.
      expect(trace).not.toContain('showPicker');
      expect(
        await page.evaluate(() => document.activeElement?.hasAttribute('data-date-input')),
      ).toBe(true);
    });

    test(`picking a day without a file shows it, and its first text creates journal/<date>.org (${label})`, async () => {
      const day = EMPTY_DAY[label];
      if (!day) throw new Error(`no empty day for ${label}`);
      const file = `journal/${day.id}.org`;
      expect(h.blob(file)).toBeNull();
      await page.getByLabel('Pick a date').fill(day.id);
      await expect(dayTitle(page)).toHaveText(day.title);
      expect(new URL(page.url()).hash).toBe(`#/today/${day.id}`);
      await expect(page.getByText('Nothing written on this day yet')).toBeVisible();
      // Picking alone writes nothing.
      expect(h.blob(file)).toBeNull();

      const head = h.head();
      await page
        .getByRole('textbox', { name: `New topic for ${day.title}` })
        .fill('Picked day topic');
      await page.getByRole('button', { name: `Add to ${day.short}` }).tap();
      await expect(page.getByRole('heading', { name: 'Picked day topic' })).toBeVisible();
      await expect.poll(() => h.head()).not.toBe(head);
      expect(h.blob(file)).toContain('* Picked day topic');
    });

    test(`the stepper still steps after the change (${label})`, async () => {
      await page.getByRole('button', { name: 'Previous day, Sun 13' }).tap();
      await expect(dayTitle(page)).toHaveText('December, 13 2026 (Sun)');
      expect(new URL(page.url()).hash).toBe('#/today/2026-12-13');
      await page.getByRole('button', { name: 'Next day, Mon 14' }).tap();
      await page.getByRole('button', { name: 'Next day, Tue 15' }).tap();
      await expect(dayTitle(page)).toHaveText('December, 15 2026 (Tue)');
      const today = page.getByRole('button', { name: 'Today', exact: true });
      await expect(today).not.toHaveAttribute('aria-current', 'date');
      await today.tap();
      await expect(dayTitle(page)).toHaveText('December, 14 2026 (Mon)');
      await expect(today).toHaveAttribute('aria-current', 'date');
      expect(new URL(page.url()).hash).toBe('#/today');
    });
  });
}

test.describe('Desktop Chromium keyboard', () => {
  test('an arrow key on the date field is a draft; Enter commits it (WCAG 3.2.2)', async ({
    page,
  }) => {
    await page.clock.setFixedTime(CLOCK);
    await page.goto(`${h.base}/#/today`);
    await expect(dayTitle(page)).toHaveText('December, 14 2026 (Mon)');
    const input = page.getByLabel('Pick a date');
    await input.focus();
    const focused = () =>
      page.evaluate(() => document.activeElement?.hasAttribute('data-date-input') ?? false);
    // ArrowUp on the month segment changes the field only: no navigation, focus stays.
    await page.keyboard.press('ArrowUp');
    await expect(input).toHaveValue('2026-01-14');
    expect(new URL(page.url()).hash).toBe('#/today');
    await expect.poll(focused).toBe(true);
    await expect(dayTitle(page)).toHaveText('December, 14 2026 (Mon)');
    await page.keyboard.press('Enter');
    await expect(dayTitle(page)).toHaveText('January, 14 2026 (Wed)');
    await expect.poll(() => new URL(page.url()).hash).toBe('#/today/2026-01-14');
  });
});

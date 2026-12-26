/**
 * The phone `⋯` sheet and the `:ID:` delete confirm as the approved mockup
 * draws them (frames 2 and 5), measured in a real browser, in pocket light and
 * Gruvbox Dark. `SA_SHOTS=1` also writes the captures to
 * docs/screenshots/section-actions/.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { APPEARANCE_KEY, FAMILY_KEY } from '../src/theme/prepaint.ts';
import { settle } from './audit.ts';
import { startHarness, WEB_ROOT, type Harness } from './harness.ts';
import { chooseSectionAction, moreActionsFor } from './section-actions-helpers.ts';

const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures', 'section-actions-mockup');
const SHOTS_OUT = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'section-actions');
const SHOTS = process.env.SA_SHOTS === '1';

let h: Harness;
test.beforeAll(async () => {
  h = await startHarness({ seeds: [FIXTURES] });
  if (SHOTS) mkdirSync(SHOTS_OUT, { recursive: true });
});
test.afterAll(async () => {
  await h?.close();
});

const THEMES = [
  { suffix: '', appearance: 'light', family: 'pocket' },
  { suffix: '-dark', appearance: 'dark', family: 'gruvbox' },
] as const;

async function open(
  browser: Browser,
  theme: (typeof THEMES)[number],
  route: 'today' | 'note',
): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 780 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
    deviceScaleFactor: 2,
  });
  await context.addInitScript(
    (pairs) => {
      for (const [key, value] of pairs) window.localStorage.setItem(key, value);
    },
    [
      [APPEARANCE_KEY, theme.appearance],
      [FAMILY_KEY, theme.family],
    ] as [string, string][],
  );
  const page = await context.newPage();
  if (route === 'today') {
    await context.clock.setFixedTime(new Date('2026-12-14T09:00:00'));
    await page.goto(`${h.base}/#/today`);
    await page.getByRole('heading', { name: 'Beds' }).waitFor();
  } else {
    await page.goto(`${h.base}/#/note/${encodeURIComponent(h.idOf('Compost basics'))}`);
    await page.getByRole('heading', { name: 'Bins' }).waitFor();
  }
  await settle(page);
  return page;
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('not on screen');
  return box;
}

/** WCAG contrast of an element's text colour on the dialog panel's ground. */
function contrast(text: Locator): Promise<number> {
  return text.evaluate((el) => {
    const canvas = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
    const lum = (color: string) => {
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      const rgb = [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      const [r = 0, g = 0, b = 0] = rgb;
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    let ground: Element | null = el;
    // A transparent ground reads as four zeros.
    while (ground && /\b0, 0, 0, 0\)$/.test(getComputedStyle(ground).backgroundColor)) {
      ground = ground.parentElement;
    }
    const a = lum(getComputedStyle(el).color);
    const b = lum(getComputedStyle(ground as Element).backgroundColor);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}

/**
 * Themed palettes keep their authentic colours under the floor tier (status 3:1,
 * `npm run contrast`), so axe's 4.5:1 applies to pocket only, as in
 * theme-families.spec.ts. Gruvbox dark's red on the sheet is 3.81:1.
 */
async function seriousViolations(page: Page) {
  const themed = await page.evaluate(
    (key) => !['pocket', null].includes(window.localStorage.getItem(key)),
    FAMILY_KEY,
  );
  const axe = new AxeBuilder({ page }).include('dialog');
  const { violations } = await (themed ? axe.disableRules(['color-contrast']) : axe).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

for (const theme of THEMES) {
  const label = `${theme.family} ${theme.appearance}`;

  test(`⋯ sheet: rows, reason, groups, header and Cancel (${label})`, async ({ browser }) => {
    const page = await open(browser, theme, 'today');
    await moreActionsFor(page, 'Beds').tap();
    const sheet = page.getByRole('dialog', { name: 'Beds' });
    const item = (name: string | RegExp) => sheet.getByRole('button', { name, exact: true });
    await expect(item('Move')).toHaveCount(1);
    await expect(item('Move')).toBeEnabled();
    await item('Cancel').tap();
    // An only child: Move is disabled, with its reason.
    await moreActionsFor(page, 'North bed').tap();
    const only = page.getByRole('dialog', { name: 'North bed' });
    const move = only.getByRole('button', { name: 'Move', exact: true });
    const reason = only.getByText('Only heading under “Beds”');
    await expect(move).toBeDisabled();

    // The reason is on the same row as its label, at the row's right edge.
    const row = await boxOf(
      only.locator('li', { has: page.getByRole('button', { name: 'Move', exact: true }) }),
    );
    const text = await boxOf(move);
    const why = await boxOf(reason);
    expect(Math.abs(why.y + why.height / 2 - (text.y + text.height / 2))).toBeLessThan(4);
    expect(why.x).toBeGreaterThanOrEqual(text.x + text.width);
    expect(row.x + row.width - (why.x + why.width)).toBeLessThanOrEqual(10);

    expect(await contrast(move)).toBeGreaterThanOrEqual(4.5);
    expect(await contrast(reason)).toBeGreaterThanOrEqual(4.5);
    expect(await seriousViolations(page)).toEqual([]);
    await only.getByRole('button', { name: 'Cancel' }).tap();
    await moreActionsFor(page, 'Beds').tap();

    await expect(sheet.locator('[data-action-group]')).toHaveCount(3);
    await expect(sheet.locator('[data-action-group] button [data-icon]')).toHaveCount(3);
    for (const button of await sheet.getByRole('button').all()) {
      expect((await boxOf(button)).height).toBeGreaterThanOrEqual(44);
    }
    // Title, subtitle under it, and the rows' icons share one left edge.
    const title = await boxOf(sheet.getByRole('heading', { name: 'Beds' }));
    const subtitle = await boxOf(sheet.getByText('1 subtopic', { exact: true }));
    const icon = await boxOf(sheet.locator('[data-icon="addChild"]'));
    expect(subtitle.y).toBeGreaterThanOrEqual(title.y + title.height);
    expect(subtitle.x).toBe(title.x);
    expect(icon.x).toBe(title.x);
    // Cancel is the last thing, the full width of the sheet, near the bottom.
    await expect(item('Close')).toHaveCount(0);
    const cancel = await boxOf(item('Cancel'));
    expect(cancel.width).toBeGreaterThanOrEqual(390 - 2 * 16 - 1);
    expect(780 - (cancel.y + cancel.height)).toBeLessThanOrEqual(12);

    expect(await seriousViolations(page)).toEqual([]);
    if (SHOTS) await page.screenshot({ path: join(SHOTS_OUT, `2-sheet${theme.suffix}.png`) });

    await item('Cancel').tap();
    await expect(sheet).toHaveCount(0);

    // Esc, a tap on the scrim and a swipe down on the header close it too.
    await moreActionsFor(page, 'Beds').tap();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await moreActionsFor(page, 'Beds').tap();
    await page.touchscreen.tap(195, 60);
    await expect(sheet).toHaveCount(0);
    await moreActionsFor(page, 'Beds').tap();
    const header = await boxOf(sheet.locator('[data-sheet-swipe]'));
    const touch = await page.context().newCDPSession(page);
    const at = (y: number) => [{ x: header.x + header.width / 2, y }];
    const start = header.y + 12;
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(start) });
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: at(start + 60),
    });
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: at(start + 120),
    });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(sheet).toHaveCount(0);
    await page.context().close();
  });

  test(`:ID: delete confirm is a centred dialog (${label})`, async ({ browser }) => {
    const page = await open(browser, theme, 'note');
    await chooseSectionAction(page, 'Bins', /^Delete/u);
    const dialog = page.getByRole('dialog', { name: 'Delete “Bins”?' });
    await expect(dialog.getByRole('listitem')).toHaveCount(3);
    await settle(page);

    const box = await boxOf(dialog);
    expect(Math.abs(box.x - (390 - box.x - box.width))).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y - (780 - box.y - box.height))).toBeLessThanOrEqual(1);
    await expect(dialog.getByRole('button')).toHaveText(['Cancel', 'Delete']);
    const cancel = await boxOf(dialog.getByRole('button', { name: 'Cancel' }));
    const remove = dialog.getByRole('button', { name: 'Delete' });
    const del = await boxOf(remove);
    expect(del.y).toBe(cancel.y);
    expect(del.x).toBeGreaterThan(cancel.x + cancel.width);
    expect(box.x + box.width - (del.x + del.width)).toBeLessThanOrEqual(21);
    await expect(remove).not.toHaveCSS('background-color', /\b0, 0, 0, 0\)$/);
    expect(await contrast(remove)).toBeGreaterThanOrEqual(4.5);
    expect(await seriousViolations(page)).toEqual([]);
    if (SHOTS) {
      await page.screenshot({ path: join(SHOTS_OUT, `5-note-id-confirm${theme.suffix}.png`) });
    }
    await dialog.getByRole('button', { name: 'Cancel' }).tap();
    await expect(dialog).toHaveCount(0);
    await page.context().close();
  });
}

/**
 * The formatting toolbar is the same everywhere: every action, in one row that
 * scrolls sideways, with Cancel, Save or Add and Full screen always in view.
 * WebKit at 390px and 320px with an emulated 336px keyboard, the wide inline
 * toolbar, a real touch swipe (Chromium), and the bytes each new action saves.
 *
 * TOOLBAR_SHOTS=<dir> also writes screenshots there.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, webkit, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { settle } from './audit.ts';
import { emulateKeyboard } from './keyboard-emulation.ts';
import { chooseSectionAction } from './section-actions-helpers.ts';
import { CLOCK } from './screens.ts';

const SHOTS = process.env.TOOLBAR_SHOTS;
const KEYBOARD = 336;
const DAY = '2026-12-14';
const ALL = [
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
const HEAD =
  `:PROPERTIES:\n:ID:       ${DAY}\n:END:\n#+title: December, 14 2026 (Mon)\n` +
  '#+filetags: :journal:daily:\n\n';
const START = `${HEAD}* Pond\nStill water.\n** Frogs\nTwo of them.\n\n* Shed\nSwept.\n`;

let h: AppHarness;
let seed: string;
let wk: Browser;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  seed = mkdtempSync(join(tmpdir(), 'full-toolbar-'));
  mkdirSync(join(seed, 'journal'));
  writeFileSync(join(seed, 'journal', `${DAY}.org`), START);
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  h = await startAppHarness({ seeds: [seed] });
  wk = await webkit.launch();
});
test.afterAll(async () => {
  await wk?.close();
  await h?.close();
  rmSync(seed, { recursive: true, force: true });
});

type View = 'today' | 'note';

async function open(browser: Browser, width: number, view: View = 'today') {
  const phone = width < 1024;
  const context = await browser.newContext({
    viewport: { width, height: width === 320 ? 700 : phone ? 844 : 800 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: 'reduce',
    deviceScaleFactor: SHOTS ? 2 : 1,
  });
  await context.clock.setFixedTime(CLOCK);
  if (phone) await context.addInitScript(emulateKeyboard(KEYBOARD));
  const page = await context.newPage();
  const hash = view === 'today' ? '#/today' : `#/note/${h.idOfFile(`journal/${DAY}.org`)}`;
  await page.goto(`${h.base}/${hash}`);
  await page.getByRole('heading', { name: 'Shed' }).waitFor();
  await settle(page);
  return page;
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Formatting' });
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) });
};

/**
 * The toolbar on screen: every action in one row of 44px targets, each
 * reachable by scrolling the row, the page not scrolling sideways, and the
 * fixed buttons wholly in view.
 */
async function check(page: Page, fixed: readonly string[], name: string) {
  const bar = toolbar(page);
  await expect(bar).toBeVisible();
  await expect
    .poll(() =>
      bar.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))),
    )
    .toEqual(ALL);
  await settle(page);
  await shot(page, name);
  const found = await page.evaluate(() => {
    const bar = document.querySelector('[role="toolbar"][aria-label="Formatting"]') as HTMLElement;
    const row = (
      bar.matches('[data-scroll-row]') ? bar : bar.querySelector('[data-scroll-row]')
    ) as HTMLElement;
    const view = window.innerWidth;
    const more = row.scrollWidth - row.clientWidth > 1;
    const faded = row.hasAttribute('data-more-right');
    const boxes = [];
    for (const b of row.querySelectorAll('button')) {
      b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = b.getBoundingClientRect();
      const o = row.getBoundingClientRect();
      boxes.push({
        y: Math.round(r.y),
        w: r.width,
        h: r.height,
        inRow: r.left >= o.left - 1 && r.right <= o.right + 1 && r.right <= view + 1,
      });
    }
    row.scrollLeft = 0;
    const root = document.documentElement;
    return { boxes, more, faded, view, page: root.scrollWidth - root.clientWidth };
  });
  expect(new Set(found.boxes.map((b) => b.y)).size, 'one row').toBe(1);
  for (const b of found.boxes) {
    expect(b.w).toBeGreaterThanOrEqual(44);
    expect(b.h).toBeGreaterThanOrEqual(44);
    expect(b.inRow, 'reachable by scrolling').toBe(true);
  }
  expect(found.page, 'no sideways page scroll').toBeLessThanOrEqual(0);
  // Ten 44px targets cannot fit a phone: the row scrolls and says so.
  if (found.view < 440) {
    expect(found.more).toBe(true);
    expect(found.faded).toBe(true);
  }
  for (const label of fixed) {
    const b = await button(page, label).boundingBox();
    expect(b, label).not.toBeNull();
    const { x = -1, width = found.view } = b ?? {};
    expect(x, label).toBeGreaterThanOrEqual(0);
    expect(x + width, label).toBeLessThanOrEqual(found.view);
  }
}

for (const width of [390, 320]) {
  test(`${width}px: the full-note editor's bar`, async () => {
    const page = await open(wk, width, 'note');
    await page.getByText('Edit', { exact: true }).click();
    await page.getByRole('textbox', { name: 'Note text' }).click();
    await check(page, [], `${width}-note-editor`);
    await page.context().close();
  });

  for (const view of ['today', 'note'] as const) {
    test(`${width}px: a section field and Add under on ${view}, in place and full screen`, async () => {
      for (const kind of ['edit', 'under'] as const) {
        const page = await open(wk, width, view);
        if (kind === 'edit') await button(page, 'Edit “Frogs”').click();
        else await chooseSectionAction(page, 'Frogs', 'Add under');
        // Today's Add under is a composer: its send button reads Add, as the field's does.
        const send = kind === 'edit' ? 'Save' : 'Add';
        await check(page, ['Cancel', send, 'Full screen'], `${width}-${view}-${kind}`);
        await button(page, 'Full screen').click();
        await check(page, ['Cancel', send], `${width}-${view}-${kind}-full`);
        await page.context().close();
      }
    });
  }

  test(`${width}px: Quick Add, in place and full screen`, async () => {
    const page = await open(wk, width);
    await button(page, 'Add to today').click();
    await expect(page.getByRole('textbox', { name: 'New topic for today' })).toBeFocused();
    await check(page, ['Cancel', 'Add', 'Full screen'], `${width}-quick-add`);
    await button(page, 'Full screen').click();
    await check(page, ['Cancel', 'Add'], `${width}-quick-add-full`);
    await page.context().close();
  });
}

for (const view of ['today', 'note'] as const) {
  test(`wide: the inline toolbar over a section field and Add under on ${view}`, async () => {
    for (const kind of ['edit', 'under'] as const) {
      const page = await open(wk, 1280, view);
      if (kind === 'edit') await button(page, 'Edit “Frogs”').click();
      else await chooseSectionAction(page, 'Frogs', 'Add under');
      // Today's Add under without touch is a composer: its own inline toolbar and
      // "Add to today…"'s (e2e/composer-toolbar.spec.ts).
      if (view === 'today' && kind === 'under') await expect(toolbar(page)).toHaveCount(2);
      else await check(page, ['Cancel', kind === 'edit' ? 'Save' : 'Add'], `1280-${view}-${kind}`);
      await page.context().close();
    }
  });
}

test('wide: the inline toolbar of the full-note editor', async () => {
  const page = await open(wk, 1280, 'note');
  await page.getByText('Edit', { exact: true }).click();
  await check(page, [], '1280-note-editor');
  await page.context().close();
});

test('a swipe on the bar scrolls it: nothing fires and the field keeps the focus', async ({
  browser,
}) => {
  const page = await open(browser, 320);
  await button(page, 'Edit “Frogs”').click();
  const field = page.getByRole('textbox', { name: 'Edit “Frogs”' });
  await expect(field).toBeFocused();
  const before = await field.textContent();
  const row = toolbar(page);
  const b = await row.boundingBox();
  if (!b) throw new Error('not visible');
  const cdp = await page.context().newCDPSession(page);
  // The finger starts on a button and moves left. Raw touch events: the
  // synthetic scroll gesture moves nothing in CI's Linux Chromium.
  const y = b.y + b.height / 2;
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined ? [] : [{ x, y }],
    });
  const from = b.x + b.width - 20;
  await touch('touchStart', from);
  for (let i = 1; i <= 10; i++) await touch('touchMove', from - i * 15);
  await touch('touchEnd');
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(20);
  await expect(field).toBeFocused();
  expect(await field.textContent()).toBe(before);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row).toHaveAttribute('data-more-left', 'true');
  await page.context().close();
});

const file = () => h.blob(`journal/${DAY}.org`);

test('a section field saves exactly what heading, bold and quote actions leave in it', async () => {
  const page = await open(wk, 390);
  await button(page, 'Edit “Frogs”').click();
  const field = page.getByRole('textbox', { name: 'Edit “Frogs”' });
  await expect(field).toBeFocused();
  await button(page, 'H−, heading level down').click();
  await field.getByText('Two of them.').click();
  await button(page, 'Block quote').click();
  await button(page, 'New sibling heading').click();
  await page.keyboard.type('Newts');
  await button(page, 'Save').click();
  await expect(field).toHaveCount(0);
  await expect
    .poll(file)
    .toBe(
      `${HEAD}* Pond\nStill water.\n*** Frogs\n#+begin_quote\nTwo of them.\n#+end_quote\n` +
        '*** Newts\n\n* Shed\nSwept.\n',
    );
  await page.context().close();
});

test('a quote and a child heading from Quick Add reach the file', async () => {
  const before = file() as string;
  const page = await open(wk, 390);
  await button(page, 'Add to today').click();
  const field = page.getByRole('textbox', { name: 'New topic for today' });
  await field.fill('Weather');
  await button(page, 'Block quote').click();
  await page.keyboard.type('Clear and cold');
  await expect(field).toHaveValue('Weather\n#+begin_quote\nClear and cold\n#+end_quote');
  await button(page, 'Add').click();
  await expect
    .poll(file)
    .toBe(`${before}\n* Weather\n#+begin_quote\nClear and cold\n#+end_quote\n\n`);
  await page.context().close();
});

test('Add under: the heading shortcuts on the first line say why they do nothing', async () => {
  const page = await open(wk, 1280, 'note');
  await chooseSectionAction(page, 'Shed', 'Add under');
  const field = page.getByRole('textbox', { name: 'Add under Shed' });
  await field.pressSequentially('Tools');
  for (const key of ['Alt+ArrowRight', 'Alt+ArrowLeft']) {
    await field.press(key);
    await expect(page.getByText("The first line's level is set when it is added")).toBeVisible();
    await expect(field).toHaveText('Tools');
  }
  await page.context().close();
});

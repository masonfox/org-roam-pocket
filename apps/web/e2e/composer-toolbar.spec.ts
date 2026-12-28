/**
 * The formatting toolbar in Today's composers (Quick Add and the subtopic
 * field), in a real browser against the real API and a temporary git remote.
 * A phone (touch, with an emulated 336px keyboard): the editor's accessory bar
 * sits on the keyboard, the field is above it, and the actions work on the
 * text (first line = heading). Quick Add opens from its + button (its column
 * and full screen: e2e/quick-add.spec.ts). A desktop (mouse, 1280px): the editor's inline
 * toolbar above each composer, with Mod-k and [[. The test that writes to the remote runs
 * last.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { axeProblems, HEIGHTS, settle, textAt200 } from './audit.ts';
import { emulateKeyboard, setKeyboard } from './keyboard-emulation.ts';
import { openAddUnder } from './section-actions-helpers.ts';
import { CLOCK } from './screens.ts';

const KEYBOARD = 336;
const BAR = 53;
const QUICK = 'New topic for today';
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

let h: AppHarness;
test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

async function open(browser: Browser, width = 390) {
  const touch = width === 390;
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    ...(touch ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: 'reduce',
  });
  await context.clock.setFixedTime(CLOCK);
  if (touch) await context.addInitScript(emulateKeyboard(KEYBOARD));
  const page = await context.newPage();
  await page.goto(`${h.base}/#/today`);
  await page.getByText(/Hard frost overnight/u).waitFor();
  await settle(page);
  return page;
}

/** Quick Add on a phone: its + button, then the field. */
async function openQuick(page: Page) {
  await page.getByRole('button', { name: 'Add to today' }).click();
  const field = page.getByRole('textbox', { name: QUICK });
  await expect(field).toBeFocused();
  return field;
}
const send = (page: Page) => page.getByRole('button', { name: 'Add', exact: true });

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Formatting' });
const names = (page: Page) =>
  bar(page)
    .getByRole('button')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
const box = async (l: ReturnType<Page['locator']>) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('not visible');
  return b;
};
const focused = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');

test('AC1 phone: Quick Add shows the toolbar on the keyboard, and the field rests above it', async ({
  browser,
}) => {
  const page = await open(browser);
  await expect(bar(page)).toHaveCount(0);
  const field = await openQuick(page);
  await expect(bar(page)).toBeVisible();
  expect(await names(page)).toEqual(ALL);
  const viewport = page.viewportSize() as { width: number; height: number };
  const b = await box(page.locator('[data-accessory-bar]'));
  // The bar's bottom edge is the keyboard's top; it is the editor's 53px bar.
  expect(Math.abs(b.y + b.height - (viewport.height - KEYBOARD))).toBeLessThanOrEqual(1);
  expect(Math.abs(b.height - BAR)).toBeLessThanOrEqual(1);
  // 44px targets.
  for (const btn of await bar(page).getByRole('button').all()) {
    expect((await box(btn)).height).toBeGreaterThanOrEqual(44);
  }
  // The field ends above the bar, so the bar never covers it; Add is in the bar.
  const f = await box(field);
  expect(f.y + f.height).toBeLessThanOrEqual(b.y + 1);
  const add = await box(send(page));
  expect(add.y).toBeGreaterThanOrEqual(b.y);
  expect(add.y + add.height).toBeLessThanOrEqual(viewport.height - KEYBOARD);
  // Cancel: the bar goes and the + button is back.
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add to today' })).toBeVisible();
  await page.context().close();
});

test('phone: Add does not move when the toolbar arrives after the field has the focus', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: HEIGHTS[390] ?? 800 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
    // The route below must see the chunk's request.
    serviceWorkers: 'block',
  });
  await context.clock.setFixedTime(CLOCK);
  const page = await context.newPage();
  let release: () => void = () => undefined;
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(/\/ComposerToolbar-[^/]*\.js$/u, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`${h.base}/#/today`);
  await page.getByText(/Hard frost overnight/u).waitFor();
  await settle(page);
  await openQuick(page);
  const add = send(page);
  await settle(page);
  const before = await box(add);
  await expect(bar(page)).toHaveCount(0);
  release();
  await expect(bar(page)).toBeVisible();
  await settle(page);
  expect(await box(add)).toEqual(before);
  await context.close();
});

test('AC3 AC4 AC5 phone: TODO, tag and list item work on Quick Add text and keep the keyboard up', async ({
  browser,
}) => {
  const page = await open(browser);
  const field = await openQuick(page);
  await field.fill('Buy milk');
  await bar(page).getByRole('button', { name: 'Toggle TODO' }).click();
  await expect(field).toHaveValue('TODO Buy milk');
  // The keyboard stays: the field still has the focus after a bar tap.
  expect(await focused(page)).toBe(QUICK);
  await bar(page).getByRole('button', { name: 'Toggle TODO' }).click();
  await expect(field).toHaveValue('DONE Buy milk');
  await bar(page).getByRole('button', { name: 'Toggle TODO' }).click();
  await expect(field).toHaveValue('Buy milk');

  await bar(page).getByRole('button', { name: 'Add tag' }).click();
  const prompt = page.getByRole('dialog', { name: 'Add tag' });
  await prompt.getByRole('textbox', { name: 'Tag' }).fill('home');
  await prompt.getByRole('textbox', { name: 'Tag' }).press('Enter');
  await expect(field).toHaveValue('Buy milk :home:');
  // The tag prompt's form did not add the topic.
  await expect(page.locator('[data-queued]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^Buy milk/u })).toHaveCount(0);

  // A list item: a body line under the heading, typed on from there.
  await expect(bar(page)).toBeVisible();
  await bar(page).getByRole('button', { name: 'List item' }).click();
  await expect(field).toHaveValue('Buy milk :home:\n- ');
  await page.keyboard.type('two litres');
  await expect(field).toHaveValue('Buy milk :home:\n- two litres');
  await page.context().close();
});

test('AC6 phone: Insert link writes a link to the picked note at the caret in Quick Add', async ({
  browser,
}) => {
  const page = await open(browser);
  const field = await openQuick(page);
  await field.fill('See ');
  await bar(page).getByRole('button', { name: 'Insert link' }).click();
  const picker = page.getByRole('dialog', { name: 'Insert link' });
  const combo = picker.getByRole('combobox');
  await combo.fill('Compost');
  await picker.getByRole('option', { name: /Compost basics/u }).click();
  await expect(field).toHaveValue(/^See \[\[id:[^\]]+\]\[Compost basics\]\]$/u);
  await page.context().close();
});

test('AC2 phone: the subtopic field has the same toolbar; TODO and list item act on its text', async ({
  browser,
}) => {
  const page = await open(browser);
  await openAddUnder(page, 'Frost');
  const field = page.getByRole('textbox', { name: 'New subtopic under Frost' });
  await expect(field).toBeFocused();
  await expect(bar(page)).toBeVisible();
  expect(await names(page)).toEqual(ALL);
  const viewport = page.viewportSize() as { width: number; height: number };
  // The whole bar (chips, Cancel, Add); the toolbar role is its chips only.
  const whole = page.locator('[data-accessory-bar]');
  const b = await box(whole);
  expect(Math.abs(b.y + b.height - (viewport.height - KEYBOARD))).toBeLessThanOrEqual(1);
  // Full screen (an icon), Cancel and Add are at the end of that bar, not in the
  // form; Add is furthest right.
  const actions = page.locator('[data-accessory-bar] [data-composer-actions]');
  await expect(actions.getByRole('button')).toHaveText(['', 'Cancel', 'Add']);
  await expect(page.locator('[data-journal-form="under"] button')).toHaveCount(0);
  // Quick Add's + button is out of the way, as beside a section field.
  await expect(page.getByRole('button', { name: 'Add to today' })).toHaveCount(0);

  // The keyboard rising under the focused field leaves it above the bar.
  await setKeyboard(page, 0);
  await setKeyboard(page, KEYBOARD);
  await expect
    .poll(async () => {
      const f = await box(field);
      return f.y + f.height - (await box(whole)).y;
    })
    .toBeLessThanOrEqual(0);
  // The same box and place resting and focused.
  const at = async () => [await box(field), await box(whole)];
  const focusedBox = await at();
  await field.evaluate((el) => el.blur());
  await setKeyboard(page, KEYBOARD);
  expect(await at()).toEqual(focusedBox);
  await field.focus();
  expect(await at()).toEqual(focusedBox);

  // Long text: the field stops at six rows, and it and Add stay above the keyboard.
  const one = (await box(field)).height;
  await field.fill(Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n'));
  const long = await box(field);
  expect(long.height).toBeGreaterThan(one + 80);
  expect(long.height).toBeLessThanOrEqual(6 * 23.8 + 17);
  const top = (await box(whole)).y;
  await expect.poll(async () => (await box(field)).y + long.height).toBeLessThanOrEqual(top);
  const add = await box(page.getByRole('button', { name: 'Add', exact: true }));
  expect(add.y + add.height).toBeLessThanOrEqual(viewport.height - KEYBOARD);
  // Keyboard down: the bar rests on the tab bar, Add still in it.
  await field.evaluate((el) => el.blur());
  await setKeyboard(page, 0);
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeInViewport();
  await setKeyboard(page, KEYBOARD);
  await field.focus();

  await field.fill('Fleece');
  await bar(page).getByRole('button', { name: 'Toggle TODO' }).click();
  await expect(field).toHaveValue('TODO Fleece');
  await bar(page).getByRole('button', { name: 'List item' }).click();
  await expect(field).toHaveValue('TODO Fleece\n- ');
  await page.keyboard.type('over everything');
  await expect(field).toHaveValue('TODO Fleece\n- over everything');
  await page.context().close();
});

/** Both desktop composers: their field, and the toolbar above it. */
const COMPOSERS = [
  {
    which: 'Add to today',
    name: QUICK,
    open: async (page: Page) => {
      await page.getByRole('textbox', { name: QUICK }).click();
    },
    bar: (page: Page) => page.locator('[data-composer-dock] [role="toolbar"]'),
  },
  {
    which: 'subtopic',
    name: 'New subtopic under Frost',
    open: (page: Page) => openAddUnder(page, 'Frost'),
    bar: (page: Page) =>
      page
        .locator('[data-composer-toolbar]:has(+ [data-journal-form="under"])')
        .getByRole('toolbar'),
  },
] as const;

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const LINK = String.raw`\[\[id:[^\]]+\]\[Compost basics\]\]`;
const picker = (page: Page) => page.getByRole('dialog', { name: 'Insert link' });
async function pickCompost(page: Page) {
  await picker(page).getByRole('combobox').fill('Compost');
  await expect(picker(page).getByRole('option', { name: /Compost basics/u })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(picker(page)).toHaveCount(0);
}
const select = (field: ReturnType<Page['locator']>, from: number, to: number) =>
  field.evaluate(
    (el, [a, b]) => (el as HTMLTextAreaElement).setSelectionRange(a ?? 0, b ?? 0),
    [from, to],
  );

for (const c of COMPOSERS) {
  test(`desktop ${c.which}: toolbar above the field; Link, Mod-k and [[ link at the caret`, async ({
    browser,
  }) => {
    const page = await open(browser, 1280);
    await c.open(page);
    const field = page.getByRole('textbox', { name: c.name });
    const tools = c.bar(page);
    await expect(tools).toBeVisible();
    expect(
      await tools.getByRole('button').evaluateAll((els) => els.map((e) => e.ariaLabel)),
    ).toEqual(ALL);
    const t = await box(tools);
    expect(t.y + t.height).toBeLessThanOrEqual((await box(field)).y + 1);
    // Only the bound shortcut is named.
    await expect(tools.getByRole('button', { name: 'Toggle TODO' })).toHaveAttribute(
      'title',
      'Toggle TODO',
    );

    // Toolbar Link, at a caret in the middle of the text.
    await field.fill('See  now');
    await select(field, 4, 4);
    await tools.getByRole('button', { name: 'Insert link' }).click();
    await pickCompost(page);
    await expect(field).toHaveValue(new RegExp(`^See ${LINK} now$`, 'u'));
    await expect(field).toBeFocused();

    // Mod-k with a selection: it becomes the link's text.
    await field.fill('Read the layout today');
    await select(field, 5, 15);
    await page.keyboard.press(`${MOD}+k`);
    await picker(page).getByRole('combobox').fill('Compost');
    await picker(page)
      .getByRole('option', { name: /Compost basics/u })
      .click();
    await expect(field).toHaveValue(/^Read \[\[id:[^\]]+\]\[the layout\]\] today$/u);

    // Typed [[ on a second line: replaced by the link, caret after it.
    await field.fill('Seed\nsee ');
    await field.press('End');
    await page.keyboard.type('[[');
    await pickCompost(page);
    await expect(field).toHaveValue(new RegExp(`^Seed\\nsee ${LINK}$`, 'u'));
    await page.keyboard.type('!');
    await expect(field).toHaveValue(new RegExp(`${LINK}!$`, 'u'));
    await page.context().close();
  });

  test(`desktop ${c.which}: Escape in the picker or tag prompt keeps the text; Shift+Enter`, async ({
    browser,
  }) => {
    const page = await open(browser, 1280);
    await c.open(page);
    const field = page.getByRole('textbox', { name: c.name });
    await field.fill('Keep ');
    await page.keyboard.type('[[');
    await expect(picker(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    await expect(field).toHaveValue('Keep [[');
    await expect(field).toBeFocused();
    // Dismissed, it stays closed while typing goes on.
    await page.keyboard.type('x');
    await expect(picker(page)).toHaveCount(0);

    await c.bar(page).getByRole('button', { name: 'Add tag' }).click();
    const prompt = page.getByRole('dialog', { name: 'Add tag' });
    await expect(prompt).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(prompt).toHaveCount(0);
    await expect(field).toHaveValue('Keep [[x');

    await field.press('Shift+Enter');
    await expect(field).toHaveValue('Keep [[x\n');
    await page.context().close();
  });
}

for (const width of [1280, 820]) {
  test(`desktop ${width}px: no rule under the inline toolbar, on Today or in the note editor`, async ({
    browser,
  }) => {
    const page = await open(browser, width);
    const toolbar = page.locator('[data-inline-toolbar]');
    const noRule = async () => {
      await expect(toolbar).toHaveCount(1);
      await expect(toolbar).toBeVisible();
      await expect(toolbar).toHaveCSS('border-bottom-width', '0px');
    };
    await page.getByRole('textbox', { name: QUICK }).click();
    await noRule();
    await page.goto(`${h.base}/#/note/${encodeURIComponent(h.idOfFile('journal/2026-12-12.org'))}`);
    await page.getByText('Edit', { exact: true }).click();
    const card = page.locator('[data-editor]');
    await expect(card.locator('.cm-content')).toBeVisible();
    await noRule();
    // The editor card keeps its own edge (a full outline from 1024px).
    await expect(card).toHaveCSS('border-top-width', '1px');
    await expect(card).toHaveCSS('border-bottom-width', width >= 1024 ? '1px' : '0px');
    await page.context().close();
  });
}

test('narrow desktop: the day scrolls clear of the taller pinned composer', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 900, height: 600 } });
  await context.clock.setFixedTime(CLOCK);
  const page = await context.newPage();
  await page.goto(`${h.base}/#/today`);
  await page.getByText(/Hard frost overnight/u).waitFor();
  await expect(COMPOSERS[0].bar(page)).toBeVisible();
  await settle(page);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const dock = await box(page.locator('[data-composer-dock]'));
  const day = await box(page.locator('[data-today] p:visible').last());
  expect(day.y + day.height).toBeLessThanOrEqual(dock.y);
  await context.close();
});

test('desktop: a section field has the only toolbar, and nothing moves', async ({ browser }) => {
  const page = await open(browser, 1280);
  await expect(COMPOSERS[0].bar(page)).toBeVisible();
  const field = page.getByRole('textbox', { name: QUICK });
  const before = await box(field);
  await page.getByRole('button', { name: 'Edit “Frost”' }).click();
  await expect(page.locator('[data-section-editor] [data-editor]')).toBeVisible();
  await expect(page.locator('[data-inline-toolbar]')).toHaveCount(1);
  await expect(field).toBeDisabled();
  expect((await box(field)).y).toBe(before.y);
  await page.context().close();
});

test('desktop offline: no link button, and Mod-k and [[ open nothing', async ({ browser }) => {
  const page = await open(browser, 1280);
  const field = page.getByRole('textbox', { name: QUICK });
  const tools = COMPOSERS[0].bar(page);
  await field.click();
  await expect(tools.getByRole('button', { name: 'Insert link' })).toBeVisible();
  await page.context().setOffline(true);
  await expect(tools.getByRole('button', { name: 'Insert link' })).toHaveCount(0);
  await page.keyboard.press(`${MOD}+k`);
  await page.keyboard.type('[[');
  await expect(field).toHaveValue('[[');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.context().close();
});

test('desktop: a toolbar chunk that cannot load leaves both composers working', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: HEIGHTS[1280] ?? 800 },
    serviceWorkers: 'block',
  });
  await context.clock.setFixedTime(CLOCK);
  const page = await context.newPage();
  await page.route(/\/ComposerToolbar-[^/]*\.js$/u, (route) => route.abort());
  await page.goto(`${h.base}/#/today`);
  await page.getByText(/Hard frost overnight/u).waitFor();
  await settle(page);
  const field = page.getByRole('textbox', { name: QUICK });
  await field.fill('Still here');
  await openAddUnder(page, 'Frost');
  await expect(page.getByRole('textbox', { name: 'New subtopic under Frost' })).toBeFocused();
  await expect(field).toHaveValue('Still here');
  await expect(bar(page)).toHaveCount(0);
  await context.close();
});

test('phone: typing [[ in Quick Add and the subtopic field links the picked note', async ({
  browser,
}) => {
  const page = await open(browser);
  const field = await openQuick(page);
  await expect(bar(page)).toBeVisible();
  await page.keyboard.type('See [[');
  await pickCompost(page);
  await expect(field).toHaveValue(new RegExp(`^See ${LINK}$`, 'u'));
  await page.getByRole('button', { name: 'Cancel' }).click();
  await openAddUnder(page, 'Frost');
  const under = page.getByRole('textbox', { name: 'New subtopic under Frost' });
  await expect(bar(page)).toBeVisible();
  await page.keyboard.type('[[');
  await pickCompost(page);
  await expect(under).toHaveValue(new RegExp(`^${LINK}$`, 'u'));
  await page.context().close();
});

// Writes to the remote: last.
test('AC5 phone: what Add sends is the typed text, with no virtual heading and the tag and TODO on the heading', async ({
  browser,
}) => {
  const page = await open(browser);
  const field = await openQuick(page);
  await field.fill('Order seed');
  await bar(page).getByRole('button', { name: 'Toggle TODO' }).click();
  await bar(page).getByRole('button', { name: 'List item' }).click();
  await page.keyboard.type('beans');
  await expect(field).toHaveValue('TODO Order seed\n- beans');
  await send(page).click();
  await expect(page.getByRole('heading', { name: /Order seed/u })).toBeVisible();
  await expect(await openQuick(page)).toHaveValue('');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('beans')).toBeVisible();
  await page.context().close();
});

test('phone: the open subtopic composer passes axe and fits 320px at 200% text', async ({
  browser,
}) => {
  const page = await open(browser);
  await openAddUnder(page, 'Frost');
  await expect(bar(page)).toBeVisible();
  expect((await axeProblems(page)).problems).toEqual([]);
  await page.setViewportSize({ width: 320, height: HEIGHTS[320] ?? 800 });
  await textAt200(page);
  await settle(page);
  for (const name of ['Cancel', 'Add']) {
    const b = await box(page.getByRole('button', { name, exact: true }));
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(320);
  }
  await page.context().close();
});

test('phone: Add in the bar writes the subtopic; Cancel closes and brings Quick Add back', async ({
  browser,
}) => {
  const page = await open(browser);
  await openAddUnder(page, 'Frost');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add to today' })).toBeVisible();
  await openAddUnder(page, 'Frost');
  await page.getByRole('textbox', { name: 'New subtopic under Frost' }).fill('Bar added topic');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^Bar added topic/u })).toBeVisible();
  await expect(page.locator('[data-journal-form="under"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add to today' })).toBeVisible();
  await page.context().close();
});

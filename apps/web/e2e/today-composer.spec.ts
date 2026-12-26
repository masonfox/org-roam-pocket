/**
 * Today and the composer (conformance batch B4) in a real browser: COMPUTED
 * styles and boxes on the built app. One test per finding: tag chips in Read
 * and on Today, with Edit still showing the raw tags (C08), the composer dock
 * (C12) and the queued entry cards (C16).
 */
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle, textAt200, themeInit, type Theme } from './audit.ts';
import { openAddUnder } from './section-actions-helpers.ts';
import { CLOCK, SCREENS, load, type Ctx } from './screens.ts';

let h: AppHarness;
let ctx: Ctx;

test.beforeAll(async () => {
  h = await startAppHarness();
  ctx = { h, conflictId: '' };
});
test.afterAll(async () => {
  await h?.close();
});

/** A new page (phone-sized unless `width`) on the screen `slug`. Close its context after. */
async function show(browser: Browser, slug: string, width = 390, theme: Theme = 'light') {
  const screen = SCREENS.find((s) => s.slug === slug);
  if (!screen) throw new Error(`no screen ${slug}`);
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    reducedMotion: 'reduce',
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit(theme));
  const page = await context.newPage();
  await load(page, screen, ctx);
  await screen.open(page, ctx);
  await settle(page);
  return page;
}

/** A token's computed value as rgb() or px, via a probe element. */
async function token(page: Page, name: string, as: 'color' | 'radius'): Promise<string> {
  return page.evaluate(
    ([n, kind]) => {
      const probe = document.createElement('div');
      if (kind === 'color') probe.style.color = `var(${n})`;
      else probe.style.borderTopLeftRadius = `var(${n})`;
      document.body.append(probe);
      const s = getComputedStyle(probe);
      const v = kind === 'color' ? s.color : s.borderTopLeftRadius;
      probe.remove();
      return v;
    },
    [name, as] as const,
  );
}

const style = (l: Locator, prop: string, pseudo?: string) =>
  l.evaluate((el, [p, ps]) => getComputedStyle(el, ps ?? null).getPropertyValue(p as string), [
    prop,
    pseudo,
  ] as const);

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('not visible');
  return b;
};

/** A tag chip as the design draws it (C08). */
async function expectChip(page: Page, chip: Locator, word: string) {
  await expect(chip).toHaveText(word);
  expect(await chip.textContent()).not.toContain(':');
  expect(await style(chip, 'font-family')).toMatch(/^"?Inter/u);
  const size = parseFloat(await style(chip, 'font-size'));
  expect(size).toBeGreaterThanOrEqual(11);
  expect(size).toBeLessThanOrEqual(12);
  for (const side of ['top', 'right', 'bottom', 'left']) {
    expect(await style(chip, `border-${side}-width`), side).toBe('1px');
    expect(await style(chip, `border-${side}-style`), side).toBe('solid');
    expect(await style(chip, `border-${side}-color`), side).toBe(
      await token(page, '--border', 'color'),
    );
  }
  expect(await style(chip, 'border-top-left-radius')).toBe('4px');
  expect(await style(chip, 'border-top-left-radius')).toBe(
    await token(page, '--radius-sm', 'radius'),
  );
  // No fill: the surface shows through (the old chip was on --sunken).
  const bg = await style(chip, 'background-color');
  expect(bg).toMatch(/, 0\)$/u);
  expect(bg).not.toBe(await token(page, '--sunken', 'color'));
  const { height } = await box(chip);
  expect(height).toBeGreaterThanOrEqual(17);
  expect(height).toBeLessThanOrEqual(20);
}

test('C08: tag chips are the bare word, Inter 11-12px, a 1px --border outline, radius 4, about 18px tall, in Read and on Today; Edit shows the raw tags', async ({
  browser,
}) => {
  // Today: the topic's tags on its heading.
  const today = await show(browser, 'today');
  const frost = today.getByRole('heading', { name: /^Frost/u });
  const chips = frost.locator('[data-tag-chip]');
  await expect(chips).toHaveCount(2);
  await expectChip(today, chips.nth(0), 'garden');
  await expectChip(today, chips.nth(1), 'weather');
  // The heading's accessible name keeps the words apart.
  await expect(frost).toHaveAccessibleName(/^Frost\s+garden\s+weather$/u);
  await today.context().close();

  // Read: the file tags under the title and a heading's tag.
  const read = await show(browser, 'read-note');
  const fileTags = read.getByRole('list', { name: 'Tags' }).locator('[data-tag-chip]');
  await expect(fileTags).toHaveCount(2);
  await expectChip(read, fileTags.nth(0), 'garden');
  await expectChip(read, fileTags.nth(1), 'soil');
  await expectChip(
    read,
    read.getByRole('heading', { name: /Turn the pile/u }).locator('[data-tag-chip]'),
    'weekly',
  );
  await read.context().close();

  // Edit keeps the raw org text, colons and all.
  const edit = await show(browser, 'edit');
  const text = edit.locator('.cm-content');
  await expect(text).toContainText('#+filetags: :garden:soil:');
  await expect(text).toContainText(':weekly:');
  // No chips in the editor (the read header above it is B5's, C32).
  await expect(edit.locator('.cm-editor [data-tag-chip]')).toHaveCount(0);
  await edit.context().close();
});

test('C12: one raised pill holding the text and send, under a rule; the same box resting and focused; Enter adds', async ({
  browser,
}) => {
  for (const theme of ['light', 'dark', 'sepia'] as const) {
    const page = await show(browser, 'today', 390, theme);
    const dock = page.locator('[data-composer-dock]');
    const pill = page.locator('[data-composer-field]');
    const field = page.getByRole('textbox', { name: 'New topic for today' });
    // The separator rule above the dock.
    expect(await style(dock, 'border-top-width')).toBe('1px');
    expect(await style(dock, 'border-top-style')).toBe('solid');
    expect(await style(dock, 'border-top-color')).toBe(await token(page, '--border', 'color'));
    expect(await style(pill, 'background-color'), theme).toBe(
      await token(page, '--raised', 'color'),
    );
    expect(await style(pill, 'border-top-width')).toBe('1px');
    expect(await style(pill, 'border-top-color')).toBe(await token(page, '--border', 'color'));
    expect(await style(pill, 'border-top-left-radius')).toBe('22px');
    expect((await box(pill)).height).toBeLessThan(50);
    // The placeholder is in the UI face; typed text stays in the reading face.
    expect(await style(field, 'font-family', '::placeholder')).toMatch(/^"?Inter/u);
    expect(await style(field, 'font-family')).toMatch(/^"?Literata/u);
    // Send: a 44px target inside the pill.
    const add = page.getByRole('button', { name: 'Add to today' });
    const [ab, pb] = [await box(add), await box(pill)];
    expect(Math.round(ab.width)).toBe(44);
    expect(Math.round(ab.height)).toBe(44);
    expect(ab.x + ab.width).toBeLessThanOrEqual(pb.x + pb.width);
    // Focus moves nothing; only the border's colour changes.
    const resting = [await box(field), pb, ab];
    await field.focus();
    expect([await box(field), await box(pill), await box(add)]).toEqual(resting);
    await expect
      .poll(() => style(pill, 'border-top-color'))
      .toBe(await token(page, '--accent', 'color'));
    await page.context().close();
  }

  const page = await show(browser, 'today');
  const field = page.getByRole('textbox', { name: 'New topic for today' });
  const add = page.getByRole('button', { name: 'Add to today' });
  await expect(add).toBeDisabled();
  // The height follows the text: one row to six, then it scrolls.
  const height = async () => (await box(field)).height;
  const one = await height();
  await field.fill('a\nb\nc');
  const three = await height();
  expect(three).toBeGreaterThan(one + 40);
  await field.fill('a\nb\nc\nd\ne\nf\ng\nh\ni\nj');
  const capped = await height();
  expect(capped).toBeGreaterThan(three + 60);
  expect(capped).toBeLessThanOrEqual(6 * 23.8 + 21);
  expect(await field.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await field.fill('');
  expect(await height()).toBe(one);
  // Add is operable: a click adds the typed topic.
  await field.fill('Pill composer topic');
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.getByRole('heading', { name: /^Pill composer topic/u })).toBeVisible();
  await expect(field).toHaveValue('');
  // Keyboard submit still works: Enter adds; Shift+Enter is a new line.
  await field.focus();
  await page.keyboard.type('Keyboard composer topic');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Its body.');
  await expect(field).toHaveValue('Keyboard composer topic\nIts body.');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /^Keyboard composer topic/u })).toBeVisible();
  await expect(field).toHaveValue('');
  await page.context().close();
});

test('no composer hint: typing moves neither the composer nor the day under it, on phone and desktop', async ({
  browser,
}) => {
  for (const { width, touch } of [
    { width: 390, touch: true },
    { width: 390, touch: false },
    { width: 1280, touch: false },
  ]) {
    const context = await browser.newContext({
      viewport: { width, height: HEIGHTS[width] ?? 800 },
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: 'reduce',
    });
    await context.clock.setFixedTime(CLOCK);
    await context.addInitScript(...themeInit('light'));
    const page = await context.newPage();
    const screen = SCREENS.find((s) => s.slug === 'today');
    if (!screen) throw new Error('no screen today');
    await load(page, screen, ctx);
    await screen.open(page, ctx);
    await settle(page);
    const what = `${width}px${touch ? ' touch' : ''}`;
    const field = page.getByRole('textbox', { name: 'New topic for today' });
    const hint = page.getByText(/Enter adds|starts its text/u);
    const day = page.getByRole('heading', { name: /^Frost/u });
    // A phone has the + button and its column; elsewhere the pill under or over the day.
    const boxes = async () => [
      await box(touch ? field : page.locator('[data-composer-dock]')),
      await box(touch ? field : page.locator('[data-composer-field]')),
      await box(day),
    ];
    let focused;
    if (touch) {
      await page.locator('[data-quick-add-open]').click();
      await expect(page.getByRole('toolbar', { name: 'Formatting' })).toBeVisible();
      await settle(page);
      focused = await boxes();
    } else {
      const resting = await boxes();
      await field.click();
      await settle(page);
      focused = await boxes();
      expect(focused, what).toEqual(resting);
    }
    await expect(hint).toHaveCount(0);
    await page.keyboard.type('Seed order');
    await settle(page);
    expect(await boxes(), what).toEqual(focused);
    await expect(hint).toHaveCount(0);
    // The subtopic composer has none either, and points at no missing description.
    if (touch) await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await openAddUnder(page, 'Beds');
    const under = page.getByRole('textbox', { name: 'New subtopic under Beds' });
    await expect(under).toBeFocused();
    if (touch) await expect(page.getByRole('toolbar', { name: 'Formatting' })).toBeVisible();
    await settle(page);
    const form = page.locator('[data-journal-form="under"]');
    // Sizes only: the day's "Finish adding under … first." notice, which appears
    // above once this field holds text, moves the whole form down.
    const sizes = async () => {
      const [f, u] = [await box(form), await box(under)];
      return [f.width, f.height, u.width, u.height, u.y - f.y];
    };
    const empty = await sizes();
    await under.fill('Netting');
    await settle(page);
    expect(await sizes(), `${what} subtopic`).toEqual(empty);
    await expect(hint).toHaveCount(0);
    await expect(under).not.toHaveAttribute('aria-describedby');
    await context.close();
  }
});

test('C16: each queued entry is a dashed 1px --status-queued card with its marker at the right of the top row and a Literata 600 title', async ({
  browser,
}) => {
  for (const theme of ['light', 'dark', 'sepia'] as const) {
    const page = await show(browser, 'today-queued', 390, theme);
    const queued = await token(page, '--status-queued', 'color');
    const cards = page.locator('[data-queued]');
    await expect(cards).toHaveCount(2);
    for (const [level, label, title] of [
      ['1', 'queued', 'Seed order'],
      ['2', 'queued · under Frost', 'Fleece checked'],
    ] as const) {
      const card = page.locator(`[data-queued][data-level="${level}"]`);
      for (const side of ['top', 'right', 'bottom', 'left']) {
        expect(await style(card, `border-${side}-style`), side).toBe('dashed');
        expect(await style(card, `border-${side}-width`), side).toBe('1px');
        expect(await style(card, `border-${side}-color`), side).toBe(queued);
      }
      const radius = parseFloat(await style(card, 'border-top-left-radius'));
      expect(radius).toBeGreaterThanOrEqual(10);
      expect(radius).toBeLessThanOrEqual(16);
      // The title: Literata 600 (a topic used to be Inter).
      const t = card.locator('[data-queued-title]');
      await expect(t).toContainText(title);
      expect(await style(t, 'font-family'), level).toMatch(/^"?Literata/u);
      expect(await style(t, 'font-weight'), level).toBe('600');
      // The size of the org heading token of its level, 600 (Today's own rows are one
      // size at every level since the redesign, so a queued card no longer mirrors them).
      const want = await page.evaluate(
        (name) => {
          const probe = document.createElement('div');
          probe.style.fontSize = `var(${name})`;
          document.body.append(probe);
          const v = getComputedStyle(probe).fontSize;
          probe.remove();
          return v;
        },
        level === '1' ? '--org-h1-size' : '--org-h2-size',
      );
      expect(await style(t, 'font-size'), level).toBe(want);
      // The marker: Inter, the status colour, at the right of the card's top row.
      const mark = card.getByText(label, { exact: true });
      expect(await style(mark, 'font-family')).toMatch(/^"?Inter/u);
      expect(await style(mark, 'color')).toBe(queued);
      const cb = await box(card);
      const mb = await box(mark);
      const tb = await box(t);
      const padRight = parseFloat(await style(card, 'padding-right'));
      expect(Math.abs(cb.x + cb.width - 1 - padRight - (mb.x + mb.width))).toBeLessThanOrEqual(1);
      // In the top row: not below the title (beside it, or above it when both do not fit).
      expect(mb.y).toBeLessThanOrEqual(tb.y + tb.height / 2);
      // Before the entry's body text.
      const body = card.locator('p').last();
      if ((await body.getAttribute('data-queued-title')) === null) {
        expect(mb.y + mb.height).toBeLessThanOrEqual((await box(body)).y + 1);
      }
    }
    await page.context().close();
  }
});

test('C16 at 320px and 200% text: a long unbroken parent name wraps inside the queued card, which stays in the viewport', async ({
  browser,
}) => {
  const page = await show(browser, 'today', 320);
  const parent = 'Overwinteringbroadbeansundercoverbeforethehardfrost';
  const field = page.getByRole('textbox', { name: 'New topic for today' });
  await field.fill(parent);
  await page.getByRole('button', { name: 'Add to today' }).click();
  await expect(page.getByRole('heading', { name: new RegExp(`^${parent}`, 'u') })).toBeVisible();
  await page.context().setOffline(true);
  await expect(page.getByText(/^Offline\./u).first()).toBeVisible();
  await openAddUnder(page, parent);
  await page.getByRole('textbox', { name: `New subtopic under ${parent}` }).fill('Fleece');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const card = page.locator('[data-queued]');
  await expect(card).toHaveCount(1);
  await textAt200(page);
  await settle(page);
  const mark = card.locator('[data-queued-marker]');
  await expect(mark).toContainText(parent);
  const cb = await box(card);
  const mb = await box(mark);
  expect(mb.x + mb.width).toBeLessThanOrEqual(cb.x + cb.width);
  // Nothing in the card runs past its edge, and the card stays in the viewport.
  // (The day's own heading with the same word is outside this card and check.)
  expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(cb.x + cb.width).toBeLessThanOrEqual(320);
  await page.context().close();
});

test('C08 at 320px and 200% text: a long single-word tag wraps inside the reading column', async ({
  browser,
}) => {
  const page = await show(browser, 'read-note', 320);
  await textAt200(page);
  const long = 'companionplantingandcroprotationthroughtheseasons';
  const chips = [
    page.getByRole('list', { name: 'Tags' }).locator('[data-tag-chip]').first(),
    page.getByRole('heading', { name: /Turn the pile/u }).locator('[data-tag-chip]'),
  ];
  for (const chip of chips) {
    await chip.evaluate((el, word) => {
      el.textContent = word;
    }, long);
  }
  await settle(page);
  for (const chip of chips) {
    const b = await box(chip);
    expect(b.x + b.width).toBeLessThanOrEqual(320);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await page.context().close();
});

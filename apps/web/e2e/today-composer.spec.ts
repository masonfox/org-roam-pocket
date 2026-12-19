/**
 * Today and the composer (conformance batch B4) in a real browser: COMPUTED
 * styles and boxes on the built app. One test per finding: tag chips in Read
 * and on Today, with Edit still showing the raw tags (C08), the composer dock
 * (C12) and the queued entry cards (C16).
 */
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle, textAt200, themeInit, type Theme } from './audit.ts';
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

test('C12: the composer is a raised pill with a 1px border and an Inter placeholder under a rule; Add stays and works; Enter adds', async ({
  browser,
}) => {
  for (const theme of ['light', 'dark', 'sepia'] as const) {
    const page = await show(browser, 'today', 390, theme);
    const dock = page.locator('[data-composer-dock]');
    const field = page.getByRole('textbox', { name: 'New topic for today' });
    // The separator rule above the dock.
    expect(await style(dock, 'border-top-width')).toBe('1px');
    expect(await style(dock, 'border-top-style')).toBe('solid');
    expect(await style(dock, 'border-top-color')).toBe(await token(page, '--border', 'color'));
    // The field: raised (not sunken), a 1px --border outline, a pill while one row.
    const raised = await token(page, '--raised', 'color');
    expect(await style(field, 'background-color'), theme).toBe(raised);
    expect(await style(field, 'background-color'), theme).not.toBe(
      await token(page, '--sunken', 'color'),
    );
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(await style(field, `border-${side}-width`)).toBe('1px');
      expect(await style(field, `border-${side}-color`)).toBe(
        await token(page, '--border', 'color'),
      );
    }
    expect(await style(field, 'border-top-left-radius')).toBe(
      await token(page, '--radius-pill', 'radius'),
    );
    const { height } = await box(field);
    expect(height).toBeLessThan(50);
    // The placeholder is in the UI face; typed text stays in the reading face.
    expect(await style(field, 'font-family', '::placeholder')).toMatch(/^"?Inter/u);
    expect(await style(field, 'color', '::placeholder')).toBe(
      await token(page, '--muted', 'color'),
    );
    expect(await style(field, 'font-family')).toMatch(/^"?Literata/u);
    // Add: a separate raised 44px circle with a 1px border, beside the field.
    const add = page.getByRole('button', { name: 'Add to today' });
    await expect(add).toBeVisible();
    expect(await style(add, 'background-color')).toBe(raised);
    expect(await style(add, 'border-top-width')).toBe('1px');
    expect(await style(add, 'border-top-color')).toBe(await token(page, '--border', 'color'));
    const ab = await box(add);
    expect(Math.round(ab.width)).toBe(44);
    expect(Math.round(ab.height)).toBe(44);
    expect(await style(add, 'border-top-left-radius')).toBe(
      await token(page, '--radius-pill', 'radius'),
    );
    expect(await style(add.locator('svg'), 'color')).toBe(await token(page, '--accent', 'color'));
    const fb = await box(field);
    expect(ab.x).toBeGreaterThanOrEqual(fb.x + fb.width);
    await page.context().close();
  }

  const page = await show(browser, 'today');
  const field = page.getByRole('textbox', { name: 'New topic for today' });
  const add = page.getByRole('button', { name: 'Add to today' });
  await expect(add).toBeDisabled();
  // Focused, it grows to three rows and takes the card radius instead of the pill.
  await field.focus();
  await expect(field).toHaveAttribute('rows', '3');
  expect(await style(field, 'border-top-left-radius')).toBe(
    await token(page, '--radius-lg', 'radius'),
  );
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
      // The size and weight of an ordinary heading of the same level on the day.
      const real = page
        .locator(`[data-day-body] ${level === '1' ? 'h2' : 'h3'}.org-heading`)
        .first();
      expect(await style(t, 'font-size'), level).toBe(await style(real, 'font-size'));
      expect(await style(t, 'font-weight'), level).toBe(await style(real, 'font-weight'));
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
  await page.getByRole('button', { name: `Add under ${parent}` }).click();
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

/**
 * T0 (pill icon buttons, v2 mockup approved 2026-12-19): the pencil and plus
 * are 44px boxes overlapping by 6px, plus on top, each with a 32x26 pill.
 * A tap on a pill reaches that pill's control; this maps every x across both
 * boxes at a phone width, including the old 20px overlap zone (24-44px from
 * the pencil box's left edge), and then taps for real.
 */
test('T0: pencil and plus pills: a tap on a pill hits that control, including the old 20px overlap zone; 6px overlap goes to the plus', async ({
  browser,
}) => {
  for (const theme of ['light', 'sepia', 'dark'] as const) {
    const page = await show(browser, 'today', 390, theme);
    const pencil = page.getByRole('button', { name: /^Edit “/u }).first();
    const plus = page.getByRole('button', { name: /^Add under / }).first();
    const pb = await box(pencil);
    const lb = await box(plus);
    expect(Math.round(pb.width), theme).toBe(44);
    expect(Math.round(pb.height), theme).toBe(44);
    expect(Math.round(lb.width), theme).toBe(44);
    // The boxes overlap by 6px, not the old 20px.
    expect(Math.round(pb.x + pb.width - lb.x), theme).toBe(6);
    // The visible pill: 32x26, a pill radius, raised, 1px border, with depth.
    for (const [loc, name] of [
      [pencil, 'pencil'],
      [plus, 'plus'],
    ] as const) {
      expect(await style(loc, 'width', '::before'), `${theme} ${name}`).toBe('32px');
      expect(await style(loc, 'height', '::before'), `${theme} ${name}`).toBe('26px');
      expect(await style(loc, 'background-color', '::before'), `${theme} ${name}`).toBe(
        await token(page, '--raised', 'color'),
      );
      expect(await style(loc, 'border-top-width', '::before'), `${theme} ${name}`).toBe('1px');
      expect(await style(loc, 'border-top-left-radius', '::before'), `${theme} ${name}`).toBe(
        await token(page, '--radius-pill', 'radius'),
      );
      const shadow = await style(loc, 'box-shadow', '::before');
      expect(shadow, `${theme} ${name}`).not.toBe('none');
      expect(shadow.match(/rgba?\(/g)?.length, `${theme} ${name}`).toBeGreaterThanOrEqual(2);
      if (theme === 'dark') expect(shadow).toContain('inset');
    }
    // Hit-test every x across both boxes at the pill's mid-height and its edges.
    const cy = pb.y + pb.height / 2;
    const hit = (x: number, y: number) =>
      page.evaluate(
        ([px, py]) => {
          const el = document.elementFromPoint(px as number, py as number);
          return el?.closest('button')?.getAttribute('aria-label') ?? null;
        },
        [x, y] as const,
      );
    const pencilName = await pencil.getAttribute('aria-label');
    const plusName = await plus.getAttribute('aria-label');
    for (let dx = 0.5; dx < 44 + 38; dx += 1) {
      const x = pb.x + dx;
      // Pencil pill is dx 6..38; the 6px overlap (38..44) and the plus box (38..82) are the plus.
      // The browser snaps the edge to a device pixel: skip the pixel at the edge itself.
      if (Math.abs(x - lb.x) < 1) continue;
      const want = x < lb.x ? pencilName : plusName;
      for (const dy of [-12, 0, 12]) {
        expect(await hit(x, cy + dy), `${theme} x=${dx} y=${dy}`).toBe(want);
      }
    }
    // The old overlap zone (24-44): taps on the pill (24-38) are the pencil, as drawn.
    expect(await hit(pb.x + 30, cy)).toBe(pencilName);
    expect(await hit(pb.x + 41, cy)).toBe(plusName);
    // Real taps: the pencil's pill opens its field; the plus's pill opens its composer.
    if (theme === 'light') {
      await page.mouse.click(pb.x + 30, cy);
      await page.getByRole('textbox', { name: /^Edit “/u }).waitFor();
    }
    await page.context().close();
    if (theme === 'light') {
      const p2 = await show(browser, 'today', 390, 'light');
      const l2 = await box(p2.getByRole('button', { name: /^Add under / }).first());
      await p2.mouse.click(l2.x + 22, l2.y + 22);
      await p2.getByRole('textbox', { name: /^New subtopic under / }).waitFor();
      await p2.context().close();
    }
  }
});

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
 * T0 (icon button pill, v3 mockup approved 2026-12-19): the pencil and the plus
 * are the two 44px-wide, 44px-tall halves of ONE pill, side by side with no
 * overlap. Left half = pencil, right half = plus, the 1px divider belongs to
 * the plus. This maps every x across both halves at a phone width, at several
 * heights (including the 7px the halves stick out above and below the pill),
 * in three themes, then taps for real.
 */
const hit = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([px, py]) => {
      const el = document.elementFromPoint(px as number, py as number);
      return el?.closest('button')?.getAttribute('aria-label') ?? null;
    },
    [x, y] as const,
  );

test('T0: one pill, two halves: left half hits the pencil, right half the plus, the divider the plus, no tap in one half reaches the other', async ({
  browser,
}) => {
  for (const theme of ['light', 'sepia', 'dark'] as const) {
    const page = await show(browser, 'today', 390, theme);
    const pencil = page.getByRole('button', { name: /^Edit “/u }).first();
    const plus = page.getByRole('button', { name: /^Add under / }).first();
    const group = page.locator('[data-icon-button-group]').first();
    const pb = await box(pencil);
    const lb = await box(plus);
    const gb = await box(group);
    // Two 44px-wide, 44px-tall halves, side by side: no overlap zone.
    expect(Math.round(pb.width), theme).toBe(44);
    expect(Math.round(pb.height), theme).toBe(44);
    expect(Math.round(lb.width), theme).toBe(44);
    expect(Math.round(lb.height), theme).toBe(44);
    expect(Math.abs(lb.x - (pb.x + pb.width)), theme).toBeLessThan(0.5);
    expect(Math.abs(lb.y - pb.y), theme).toBeLessThan(0.5);
    // ONE visible pill behind both: 88 wide + 1px border, 30 tall, halves stick out 7px.
    expect(Math.round(gb.width), theme).toBe(90);
    expect(Math.round(gb.height), theme).toBe(30);
    expect(Math.round(pb.y - gb.y), theme).toBe(-7);
    expect(Math.round(gb.y + gb.height - (pb.y + pb.height)), theme).toBe(-7);
    expect(await style(group, 'background-color'), theme).toBe(
      await token(page, '--raised', 'color'),
    );
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(await style(group, `border-${side}-width`), theme).toBe('1px');
      expect(await style(group, `border-${side}-color`), theme).toBe(
        await token(page, '--border', 'color'),
      );
    }
    expect(await style(group, 'border-top-left-radius'), theme).toBe(
      await token(page, '--radius-pill', 'radius'),
    );
    const shadow = await style(group, 'box-shadow');
    expect(shadow, theme).not.toBe('none');
    expect(shadow.match(/rgba?\(/g)?.length, theme).toBeGreaterThanOrEqual(2);
    // The shadow is the soft one (not the heavier v2 one): blur radii at most 5px.
    expect(shadow, theme).not.toMatch(/\b(6|8)px rgba/u);
    // Icons stay muted; the halves have no fill of their own.
    for (const b of [pencil, plus]) {
      expect(await style(b, 'color'), theme).toBe(await token(page, '--muted', 'color'));
      expect(await style(b, 'background-color'), theme).toMatch(/, 0\)$|^transparent$/u);
    }
    // The hairline divider: the plus's left edge, 1px, --border; the pencil has none.
    expect(await style(plus, 'width', '::before'), theme).toBe('1px');
    expect(await style(plus, 'background-color', '::before'), theme).toBe(
      await token(page, '--border', 'color'),
    );
    expect(await style(pencil, 'content', '::before'), theme).toBe('none');

    const pencilName = await pencil.getAttribute('aria-label');
    const plusName = await plus.getAttribute('aria-label');
    // Hit-test every x across both halves at the pill's middle, near its edges,
    // and in the 7px the halves stick out above and below the pill.
    const mid = pb.y + pb.height / 2;
    for (let dx = 0.5; dx < 88; dx += 1) {
      const x = pb.x + dx;
      // The browser snaps the boundary to a device pixel: skip the pixel at the boundary itself.
      if (Math.abs(x - lb.x) < 1) continue;
      const want = x < lb.x ? pencilName : plusName;
      for (const dy of [-21, -14, 0, 14, 21]) {
        expect(await hit(page, x, mid + dy), `${theme} x=${dx} y=${dy}`).toBe(want);
      }
    }
    // The divider (the plus's left 1px) is the plus; the pixel just left of it is the pencil.
    expect(await hit(page, lb.x + 0.5, mid), theme).toBe(plusName);
    expect(await hit(page, lb.x - 1.5, mid), theme).toBe(pencilName);
    // Outside both halves (beyond 44px tall) neither control is hit.
    for (const dx of [10, 66]) {
      for (const dy of [-23, 23]) {
        expect(await hit(page, pb.x + dx, mid + dy), `${theme} outside y=${dy}`).toBeNull();
      }
    }
    // Real taps, light only: the pencil's half opens its field; the plus's half its composer.
    if (theme === 'light') {
      await page.mouse.click(pb.x + 6, pb.y + 4); // pencil half, high in its stick-out
      await page.getByRole('textbox', { name: /^Edit “/u }).waitFor();
    }
    await page.context().close();
    if (theme === 'light') {
      const p2 = await show(browser, 'today', 390, 'light');
      const l2 = await box(p2.getByRole('button', { name: /^Add under / }).first());
      await p2.mouse.click(l2.x + 38, l2.y + l2.height - 4); // plus half, low in its stick-out
      await p2.getByRole('textbox', { name: /^New subtopic under / }).waitFor();
      await p2.context().close();
    }
  }
});

test('T0 states: unavailable add-under dims the whole pill (disabled, not removed); offline disables only the pencil; a long wrapping heading and a deep one keep the pill intact and tappable', async ({
  browser,
}) => {
  for (const theme of ['light', 'sepia', 'dark'] as const) {
    // A deeply nested heading (North bed, level 3) keeps both halves and the hit map.
    let page = await show(browser, 'today', 390, theme);
    const deep = page.getByRole('button', { name: 'Add under North bed' });
    const deepPencil = page.getByRole('button', { name: /^Edit “North bed/u });
    const db = await box(deep);
    const dp = await box(deepPencil);
    expect(Math.abs(db.x - (dp.x + dp.width)), theme).toBeLessThan(0.5);
    expect(await hit(page, dp.x + 10, dp.y + 22), theme).toBe(
      await deepPencil.getAttribute('aria-label'),
    );
    expect(await hit(page, db.x + 34, db.y + 22), theme).toBe('Add under North bed');
    // Another edit open: add-under unavailable. The plus is DISABLED (not hidden) and
    // the whole pill dims with it, shadow included; the pill keeps its place.
    const kitchenGroup = page
      .getByRole('button', { name: 'Add under Kitchen' })
      .locator('xpath=..');
    const before = await box(kitchenGroup);
    await page
      .getByRole('button', { name: /^Edit “Frost/u })
      .first()
      .click();
    await page.getByRole('textbox', { name: /^Edit “Frost/u }).waitFor();
    const other = page.getByRole('button', { name: 'Add under Kitchen' });
    await expect(other).toBeDisabled();
    const group = other.locator('xpath=..');
    expect(await style(group, 'opacity'), theme).toBe('0.55');
    await expect(page.getByRole('button', { name: 'Edit “Kitchen”' })).toBeDisabled();
    const after = await box(group);
    expect(Math.round(after.width), theme).toBe(90);
    expect(Math.abs(after.x - before.x), theme).toBeLessThan(0.5);
    await page.context().close();

    // Offline: the plus still works (it queues); only the pencil is disabled.
    page = await show(browser, 'today', 390, theme);
    await page.context().setOffline(true);
    await expect(page.getByText(/^Offline\./u).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit “Frost”' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Add under Frost' })).toBeEnabled();
    const og = page.locator('[data-icon-button-group]').first();
    expect(await style(og, 'opacity'), theme).toBe('1');
    await page.context().close();

    // A very long heading that wraps (320px, 200% text): the pill stays whole, inside the
    // viewport, on the heading's last line, and both halves still hit their own control.
    page = await show(browser, 'today', 320, theme);
    const long = `Sowing the broad beans and peas under cover before the first hard frost arrives this year in ${theme}`;
    await page.getByRole('textbox', { name: 'New topic for today' }).fill(long);
    await page.getByRole('button', { name: 'Add to today' }).click();
    const heading = page
      .locator('[data-day-body]')
      .getByRole('heading', { name: new RegExp(`^${long}`, 'u') });
    await expect(heading).toBeVisible();
    await textAt200(page);
    await settle(page);
    const lp = page.getByRole('button', { name: `Edit “${long}”` });
    const ll = page.getByRole('button', { name: `Add under ${long}` });
    await lp.scrollIntoViewIfNeeded();
    const a = await box(lp);
    const c = await box(ll);
    expect(Math.round(a.width), theme).toBe(44);
    expect(Math.abs(c.x - (a.x + a.width)), theme).toBeLessThan(0.5);
    expect(c.x + c.width, theme).toBeLessThanOrEqual(320);
    expect(await heading.evaluate((el) => el.getClientRects().length), theme).toBeGreaterThan(1);
    expect(await hit(page, a.x + 10, a.y + 22), theme).toBe(`Edit “${long}”`);
    expect(await hit(page, c.x + 34, c.y + 22), theme).toBe(`Add under ${long}`);
    const wide = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      ...[...document.querySelectorAll('body *')]
        .filter((e) => e.getBoundingClientRect().right > 321)
        .slice(0, 6)
        .map(
          (e) =>
            `${e.tagName}.${String(e.className).slice(0, 30)} ${Math.round(e.getBoundingClientRect().right)}`,
        ),
    ]);
    expect(wide, `${theme}: scrollWidth then the elements past 320px`).toEqual([320]);
    await page.context().close();
  }
});

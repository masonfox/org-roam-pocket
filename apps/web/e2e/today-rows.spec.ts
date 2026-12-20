/**
 * Today's redesign (Mason 2026-12-20; mockups 1-rows-header, 2-nesting-T2) in a
 * real browser, at phone width: COMPUTED styles, boxes and hit tests on the
 * built app. Ghost row actions pinned right (44 by 44 px, a gap), a fixed marker
 * gutter, even rows, the header's icons right-aligned, and the T2 nesting (one
 * rail per top-level group, one tint for levels 2 and 3, two text colors).
 *
 * Screenshots (iPhone width, 2x) are written to docs/screenshots/today-redesign/
 * only when `TODAY_SHOTS=1`.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle, textAt200, themeInit, type Theme } from './audit.ts';
import { CLOCK, SCREENS, load, type Ctx } from './screens.ts';

const OUT = fileURLToPath(new URL('../../../docs/screenshots/today-redesign/', import.meta.url));
const SHOTS = process.env.TODAY_SHOTS === '1';

let h: AppHarness;
let ctx: Ctx;
test.beforeAll(async () => {
  h = await startAppHarness();
  ctx = { h, conflictId: '' };
  if (SHOTS) mkdirSync(OUT, { recursive: true });
});
test.afterAll(async () => {
  await h?.close();
});

async function show(browser: Browser, width: number, theme: Theme) {
  const screen = SCREENS.find((s) => s.slug === 'today');
  if (!screen) throw new Error('no today screen');
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 844 },
    reducedMotion: 'reduce',
    deviceScaleFactor: 2,
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit(theme));
  const page = await context.newPage();
  await load(page, screen, ctx);
  await screen.open(page, ctx);
  await page.locator('[data-day-body] .org-heading-row').first().waitFor();
  await settle(page);
  return page;
}

/** How many lines a heading's text wraps onto. */
const lines = (l: Locator) =>
  l.evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return new Set([...r.getClientRects()].map((x) => Math.round(x.top / 4))).size;
  });

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('not visible');
  return b;
};
const css = (l: Locator, prop: string, pseudo?: string) =>
  l.evaluate((el, [p, ps]) => getComputedStyle(el, ps ?? null).getPropertyValue(p as string), [
    prop,
    pseudo,
  ] as const);

/** The channels of a computed rgb()/rgba() color. */
const nums = (c: string) => (c.match(/[\d.]+/gu) ?? []).slice(0, 3).map(Number);

const hit = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([px, py]) =>
      document
        .elementFromPoint(px as number, py as number)
        ?.closest('button')
        ?.getAttribute('aria-label') ?? null,
    [x, y] as const,
  );

/** The day's headings in document order: stars, level, the row and its two actions. */
async function rows(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-day-body] .org-heading-row')].map((row) => {
      const r = row.getBoundingClientRect();
      const heading = row.querySelector<HTMLElement>('.org-heading') as HTMLElement;
      const stars = row.querySelector<HTMLElement>('.org-stars') as HTMLElement;
      const title = document.createRange();
      title.selectNodeContents(heading);
      const t = title.getBoundingClientRect();
      const buttons = [...row.querySelectorAll<HTMLElement>('button')].map((b) => {
        const br = b.getBoundingClientRect();
        return {
          label: b.getAttribute('aria-label') ?? '',
          x: br.x,
          y: br.y,
          w: br.width,
          h: br.height,
        };
      });
      // The first text node's left edge: where the title starts.
      const startsAt = (() => {
        const rg = document.createRange();
        const w = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          if (n.parentElement?.closest('.org-stars')) continue;
          if ((n.textContent ?? '').trim() === '') continue;
          rg.setStart(n, 0);
          rg.setEnd(n, 1);
          return rg.getBoundingClientRect().left;
        }
        return NaN;
      })();
      return {
        level: Number((row.closest('section') as HTMLElement).dataset.level),
        stars: stars.textContent ?? '',
        top: r.top,
        height: r.height,
        right: r.right,
        titleRight: t.right,
        startsAt,
        starsLeft: stars.getBoundingClientRect().left,
        headingLeft: heading.getBoundingClientRect().left,
        starsWidth: (() => {
          const g = document.createRange();
          g.selectNodeContents(stars);
          return g.getBoundingClientRect().width;
        })(),
        starsScroll: stars.scrollWidth,
        starsClient: stars.clientWidth,
        starsLines: (() => {
          const g = document.createRange();
          g.selectNodeContents(stars);
          return new Set([...g.getClientRects()].map((x) => Math.round(x.top / 4))).size;
        })(),
        buttons,
        color: getComputedStyle(heading).color,
        fontSize: getComputedStyle(heading).fontSize,
      };
    }),
  );
}

test('rows: ghost 44px actions in a fixed right column, a fixed marker gutter, even rows, 3 levels', async ({
  browser,
}) => {
  const page = await show(browser, 390, 'dark');
  const rs = await rows(page);
  // Frost > Beds > North bed, then Kitchen.
  expect(rs.map((r) => r.stars)).toEqual(['*', '**', '***', '*']);
  for (const r of rs) {
    expect(r.buttons.map((b) => b.label.split(/[ “]/u)[0])).toEqual(['Edit', 'Add']);
    for (const b of r.buttons) {
      expect(Math.round(b.w), b.label).toBeGreaterThanOrEqual(44);
      expect(Math.round(b.h), b.label).toBeGreaterThanOrEqual(44);
    }
    // A real gap between the two, and the same two x positions on every row.
    const [edit, add] = r.buttons as [(typeof r.buttons)[0], (typeof r.buttons)[0]];
    expect(add.x - (edit.x + edit.w), r.stars).toBeGreaterThanOrEqual(3.5);
    expect(edit.x, r.stars).toBeCloseTo((rs[0] as (typeof rs)[0]).buttons[0]?.x ?? 0, 0);
    expect(add.x, r.stars).toBeCloseTo((rs[0] as (typeof rs)[0]).buttons[1]?.x ?? 0, 0);
    // The title never runs under the controls.
    expect(r.titleRight, r.stars).toBeLessThanOrEqual(edit.x + 0.5);
    // Even rows: 56 to 60 px for a one-line title.
    expect(r.height, r.stars).toBeGreaterThanOrEqual(56);
    expect(r.height, r.stars).toBeLessThanOrEqual(60);
    // Ghost: the icon at about 55%, no pill, border or fill.
    expect(r.fontSize).toBe((rs[0] as (typeof rs)[0]).fontSize);
  }
  const edit = page.getByRole('button', { name: /^Edit “/u }).first();
  expect(await css(edit, 'opacity')).toBe('0.55');
  expect(await css(edit, 'background-color')).toMatch(/, 0\)$|^transparent$/u);
  expect(await css(edit, 'border-top-width')).toBe('0px');
  expect(await css(edit, 'box-shadow')).toBe('none');
  // The marker gutter is one width: titles of one level start at one x, and each
  // star run starts at the same x inside its row's indent.
  const byLevel = (l: number) => rs.filter((r) => r.level === l).map((r) => r.startsAt);
  expect(new Set(byLevel(1).map((x) => Math.round(x))).size).toBe(1);
  // The gutter is a fixed 34px (t_9e525f1e): the title starts 34px after its heading
  // box, and every star run fits inside it on one line, unclipped.
  for (const r of rs) {
    expect(Math.round(r.startsAt - r.headingLeft), r.stars).toBe(34);
    expect(r.starsWidth, r.stars).toBeLessThanOrEqual(34);
    expect(r.starsScroll, r.stars).toBeLessThanOrEqual(r.starsClient);
    expect(r.starsLines, r.stars).toBe(1);
  }
  // +6px per level.
  expect(Math.round((rs[1] as (typeof rs)[0]).startsAt - (rs[0] as (typeof rs)[0]).startsAt)).toBe(
    6,
  );
  expect(Math.round((rs[2] as (typeof rs)[0]).startsAt - (rs[1] as (typeof rs)[0]).startsAt)).toBe(
    6,
  );
  await page.context().close();
});

test('taps: both actions hit across their whole 44 by 44 px box and open their field', async ({
  browser,
}) => {
  const page = await show(browser, 390, 'light');
  for (const name of [/^Edit “/u, /^Add under /u]) {
    const b = await box(page.getByRole('button', { name }).first());
    const label = await page.getByRole('button', { name }).first().getAttribute('aria-label');
    for (const [dx, dy] of [
      [1, 1],
      [43, 1],
      [1, 43],
      [43, 43],
      [22, 22],
    ] as const) {
      expect(await hit(page, b.x + dx, b.y + dy), `${label} ${dx},${dy}`).toBe(label);
    }
  }
  // No regression: the pencil opens the section field, Add under opens its composer.
  await page
    .getByRole('button', { name: /^Edit “/u })
    .first()
    .click();
  await page.getByRole('textbox', { name: /^Edit “/u }).waitFor();
  await page.context().close();
  const p2 = await show(browser, 390, 'light');
  await p2
    .getByRole('button', { name: /^Add under /u })
    .first()
    .click();
  await p2.locator('[data-subtopic-composer], [data-level]').first().waitFor();
  await expect(p2.getByRole('textbox', { name: /^New (sub)?topic under /u })).toBeVisible();
  await p2.context().close();
});

test('nesting T2: one 3px rail per group, one tint for levels 2 and 3, two text colors', async ({
  browser,
}) => {
  const page = await show(browser, 390, 'dark');
  const groups = page.locator('[data-day-body] > section[data-level="1"]');
  expect(await groups.count()).toBe(2);
  const first = groups.first();
  const rail = async (l: Locator) => ({
    width: await css(l, 'width', '::before'),
    bg: await css(l, 'background-color', '::before'),
    opacity: await css(l, 'opacity', '::before'),
  });
  const r1 = await rail(first);
  expect([r1.width, r1.opacity]).toEqual(['3px', '0.8']);
  expect(nums(r1.bg)).toEqual([217, 116, 58]); // #d9743a
  // The rail spans the parent and all descendants: the group's own height, 6px in from both ends.
  expect([await css(first, 'top', '::before'), await css(first, 'bottom', '::before')]).toEqual([
    '6px',
    '6px',
  ]);
  expect(await css(first, 'position')).toBe('relative');
  const gb = await box(first);
  const last = await box(first.locator('section').last().locator('.org-heading-row'));
  expect(last.y + last.height).toBeLessThanOrEqual(gb.y + gb.height + 0.5);
  // Levels 2 and 3 share one tint and hairlines (#1a1d24, #21252c).
  for (const level of [2, 3]) {
    const s = first.locator(`section[data-level="${level}"]`).first();
    // Level 3 sits on level 2's tint (no second layer): one tint for both.
    const bg = nums(await css(s, 'background-color'));
    expect(level === 2 ? bg : bg.every((n) => n === 0) ? [26, 29, 36] : bg, `L${level}`).toEqual([
      26, 29, 36,
    ]); // #1a1d24
    expect(nums(await css(s, 'border-top-color')), `L${level}`).toEqual([33, 37, 44]); // #21252c
    expect(nums(await css(s, 'border-bottom-color')), `L${level}`).toEqual([33, 37, 44]);
    expect(await css(s, 'border-top-width'), `L${level}`).toBe('1px');
  }
  // A top-level row has no tint.
  expect(await css(first.locator('.org-heading-row').first(), 'background-color')).toMatch(
    /, 0\)$|^transparent$/u,
  );
  // Text: top line #d9c8a5, every lower level #b3a68a.
  const rs = await rows(page);
  expect(rs.map((r) => nums(r.color))).toEqual([
    [217, 200, 165],
    [179, 166, 138],
    [179, 166, 138],
    [217, 200, 165],
  ]);
  await page.context().close();
});

test('header: the date pill left, calendar and note icons right-aligned, ghost, 44px', async ({
  browser,
}) => {
  for (const theme of ['light', 'dark'] as const) {
    const page = await show(browser, 390, theme);
    const nav = page.getByRole('navigation', { name: 'Day' });
    const nb = await box(nav);
    const pill = await box(nav.locator('[data-day-stepper]'));
    const note = page.getByRole('link', { name: 'Open as note' });
    const cal = page.locator('[data-date-input]');
    const nt = await box(note);
    const cl = await box(cal);
    expect(pill.x - nb.x, theme).toBeLessThan(2);
    expect(Math.round(nt.width), theme).toBeGreaterThanOrEqual(44);
    expect(Math.round(nt.height), theme).toBeGreaterThanOrEqual(44);
    expect(Math.round(cl.width), theme).toBeGreaterThanOrEqual(44);
    expect(Math.round(cl.height), theme).toBeGreaterThanOrEqual(44);
    expect(nb.x + nb.width - (nt.x + nt.width), theme).toBeLessThan(2);
    expect(cl.x, theme).toBeGreaterThan(pill.x + pill.width);
    expect(await css(note.locator('svg'), 'opacity'), theme).toBe('0.55');
    await page.context().close();
  }
});

test('states: another edit open disables both actions and dims the column (kept in place); offline disables only the pencil', async ({
  browser,
}) => {
  for (const theme of ['light', 'dark'] as const) {
    let page = await show(browser, 390, theme);
    const deep = page.getByRole('button', { name: 'Add under North bed' });
    const before = await box(deep);
    await page
      .getByRole('button', { name: /^Edit “Frost/u })
      .first()
      .click();
    await page.getByRole('textbox', { name: /^Edit “Frost/u }).waitFor();
    const other = page.getByRole('button', { name: 'Add under Kitchen' });
    await expect(other).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Edit “Kitchen”' })).toBeDisabled();
    expect(await css(other.locator('xpath=..'), 'opacity'), theme).toBe('0.6');
    expect(Math.round((await box(other)).width), theme).toBe(44);
    expect(before.width).toBeGreaterThanOrEqual(44);
    await page.context().close();

    page = await show(browser, 390, theme);
    await page.context().setOffline(true);
    await expect(page.getByText(/^Offline\./u).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit “Kitchen”' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Add under Kitchen' })).toBeEnabled();
    await page.context().close();
  }
});

test('long titles wrap clear of the controls at 320px and 200% text, in every theme', async ({
  browser,
}) => {
  for (const theme of ['light', 'sepia', 'dark'] as const) {
    const page = await show(browser, 320, theme);
    const long = `Sowing the broad beans and peas under cover before the first hard frost arrives this year in ${theme}`;
    await page.getByRole('textbox', { name: 'New topic for today' }).fill(long);
    await page.getByRole('button', { name: 'Add to today' }).click();
    const heading = page
      .locator('[data-day-body]')
      .getByRole('heading', { name: new RegExp(long, 'u') });
    await expect(heading).toBeVisible();
    await textAt200(page);
    await settle(page);
    expect(await lines(heading), theme).toBeGreaterThan(2);
    const edit = await box(page.getByRole('button', { name: `Edit “${long}”` }));
    const add = await box(page.getByRole('button', { name: `Add under ${long}` }));
    expect(add.x + add.width, theme).toBeLessThanOrEqual(320);
    const right = await heading.evaluate((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return Math.max(...[...r.getClientRects()].map((x) => x.right));
    });
    expect(right, theme).toBeLessThanOrEqual(edit.x + 0.5);
    await page.context().close();
  }
});

if (SHOTS) {
  for (const theme of ['light', 'sepia', 'dark'] as const) {
    test(`shots: ${theme}`, async ({ browser }) => {
      const page = await show(browser, 390, theme);
      await page.screenshot({ path: join(OUT, `${theme}-today.png`) });
      await page.context().close();
      const p2 = await show(browser, 390, theme);
      await p2
        .getByRole('button', { name: /^Edit “Frost/u })
        .first()
        .click();
      await p2.getByRole('textbox', { name: /^Edit “Frost/u }).waitFor();
      await settle(p2);
      await p2.screenshot({ path: join(OUT, `${theme}-add-unavailable.png`) });
      await p2.context().close();
    });
  }
  // Last: adding a topic changes the day the harness serves for later tests.
  for (const theme of ['light', 'dark'] as const) {
    test(`shots: long title, ${theme}`, async ({ browser }) => {
      const page = await show(browser, 390, theme);
      const long = `Sowing the broad beans and peas under cover before the first hard frost arrives this year in ${theme}`;
      await page.getByRole('textbox', { name: 'New topic for today' }).fill(long);
      await page.getByRole('button', { name: 'Add to today' }).click();
      await page
        .locator('[data-day-body]')
        .getByRole('heading', { name: new RegExp(long, 'u') })
        .scrollIntoViewIfNeeded();
      await settle(page);
      await page.screenshot({ path: join(OUT, `${theme}-long-title.png`) });
      await page.context().close();
    });
  }
}

test('light: the rail and the markers use the darker orange token', async ({ browser }) => {
  const page = await show(browser, 390, 'light');
  const first = page.locator('[data-day-body] > section[data-level="1"]').first();
  expect(nums(await css(first, 'background-color', '::before'))).toEqual([180, 80, 28]); // #b4501c
  expect(nums(await css(first.locator('.org-stars').first(), 'color'))).toEqual([180, 80, 28]);
  await page.context().close();
});

// Last: it adds a topic, which changes the day the harness serves for later tests.
test('nesting goes deeper than 3 levels: a level-4 row sits on its parent tint, +6px more indent', async ({
  browser,
}) => {
  const page = await show(browser, 390, 'dark');
  await page.getByRole('button', { name: 'Add under North bed' }).click();
  await page.getByRole('textbox', { name: /^New (sub)?topic under /u }).fill('Heel of the bed');
  await page.getByRole('button', { name: /^Add$/u }).click();
  const four = page.locator('section[data-level="4"]').first();
  await four.waitFor();
  const rs = await rows(page);
  expect(rs.slice(0, 5).map((r) => r.stars)).toEqual(['*', '**', '***', '****', '*']);
  const [l3, l4] = [rs[2], rs[3]] as [(typeof rs)[0], (typeof rs)[0]];
  expect(Math.round(l4.startsAt - l3.startsAt)).toBe(6);
  // `****` fits the 34px gutter too: one line, not clipped, title still 34px after it.
  expect(l4.starsLines).toBe(1);
  expect(l4.starsWidth).toBeLessThanOrEqual(34);
  expect(l4.starsScroll).toBeLessThanOrEqual(l4.starsClient);
  expect(Math.round(l4.startsAt - l4.headingLeft)).toBe(34);
  expect(nums(l4.color)).toEqual([179, 166, 138]);
  // One tint: the level-4 section adds no second layer, and an ancestor carries the tint.
  expect(nums(await css(four, 'background-color')).every((n) => n === 0)).toBe(true);
  // ... the level-2 section above carries the one tint under levels 3, 4 and deeper.
  const two = page.locator('section[data-level="2"]').first();
  expect(nums(await css(two, 'background-color'))).toEqual([26, 29, 36]);
  expect(await two.locator('section[data-level="4"]').count()).toBe(1);
  expect(await css(four, 'border-top-width')).toBe('1px');
  expect((await box(four.locator('.org-heading-row'))).height).toBeGreaterThanOrEqual(56);
  if (SHOTS) await page.screenshot({ path: join(OUT, 'dark-four-levels.png') });
  await page.context().close();
});

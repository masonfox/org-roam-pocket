/**
 * Today's rows in a real browser, at phone width: COMPUTED styles, boxes and
 * hit tests on the built app. Ghost row actions pinned right (44 by 44 px, a
 * gap), the header's icons right-aligned, and, since 2026-12-21, STYLE PARITY
 * with the note view: the same org text gets the same heading sizes, colors,
 * stars and indent in both (Today only adds its controls).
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
import { chooseSectionAction, moreActionsFor } from './section-actions-helpers.ts';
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

test('rows: ghost 44px actions in a fixed right column, 3 levels', async ({ browser }) => {
  const page = await show(browser, 390, 'dark');
  const rs = await rows(page);
  // Frost > Beds > North bed, then Kitchen.
  expect(rs.map((r) => r.stars)).toEqual(['*', '**', '***', '*']);
  for (const r of rs) {
    expect(r.buttons.map((b) => b.label.split(/[ “]/u)[0])).toEqual(['Edit', 'More']);
    for (const b of r.buttons) {
      expect(Math.round(b.w), b.label).toBeGreaterThanOrEqual(44);
      expect(Math.round(b.h), b.label).toBeGreaterThanOrEqual(44);
    }
    // A real gap between the two, and the same two x positions on every row.
    const [edit, more] = r.buttons as [(typeof r.buttons)[0], (typeof r.buttons)[0]];
    expect(more.x - (edit.x + edit.w), r.stars).toBeGreaterThanOrEqual(3.5);
    expect(edit.x, r.stars).toBeCloseTo((rs[0] as (typeof rs)[0]).buttons[0]?.x ?? 0, 0);
    expect(more.x, r.stars).toBeCloseTo((rs[0] as (typeof rs)[0]).buttons[1]?.x ?? 0, 0);
    // The title never runs under the controls.
    expect(r.titleRight, r.stars).toBeLessThanOrEqual(edit.x + 0.5);
    // Stars sit in the margin, left of the title, on one line.
    expect(r.starsLeft, r.stars).toBeLessThan(r.startsAt);
    expect(r.starsLines, r.stars).toBe(1);
  }
  // Ghost: the icon at about 55%, no pill, border or fill.
  const edit = page.getByRole('button', { name: /^Edit “/u }).first();
  expect(await css(edit, 'opacity')).toBe('0.55');
  expect(await css(edit, 'background-color')).toMatch(/, 0\)$|^transparent$/u);
  expect(await css(edit, 'border-top-width')).toBe('0px');
  expect(await css(edit, 'box-shadow')).toBe('none');
  await page.context().close();
});

test('taps: both actions hit across their whole 44 by 44 px box and open their field', async ({
  browser,
}) => {
  const page = await show(browser, 390, 'light');
  for (const name of [/^Edit “/u, /^More actions for /u]) {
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
  // No regression: the pencil opens the section field, ⋯ > Add under opens its composer.
  await page
    .getByRole('button', { name: /^Edit “/u })
    .first()
    .click();
  await page.getByRole('textbox', { name: /^Edit “/u }).waitFor();
  await page.context().close();
  const p2 = await show(browser, 390, 'light');
  await p2
    .getByRole('button', { name: /^More actions for /u })
    .first()
    .click();
  const menuitem = p2.getByRole('menuitem', { name: 'Add under' });
  const item =
    (await menuitem.count()) > 0 ? menuitem : p2.getByRole('button', { name: 'Add under' });
  await item.click();
  await p2.locator('[data-subtopic-composer], [data-level]').first().waitFor();
  await expect(p2.getByRole('textbox', { name: /^New (sub)?topic under /u })).toBeVisible();
  await p2.context().close();
});

test('nesting: indent only, no rail, tint or hairlines on any level', async ({ browser }) => {
  const page = await show(browser, 390, 'dark');
  const groups = page.locator('[data-day-body] > section[data-level="1"]');
  expect(await groups.count()).toBe(2);
  const first = groups.first();
  // No rail: the group draws nothing before itself.
  expect(await css(first, 'content', '::before')).toMatch(/^(none|normal)$/u);
  expect(await css(first, 'position')).toBe('static');
  // Every section has the same (transparent) background and no borders.
  for (const level of [1, 2, 3]) {
    const s = page.locator(`section[data-level="${level}"]`).first();
    expect(await css(s, 'background-color'), `L${level}`).toMatch(/, 0\)$|^transparent$/u);
    expect(await css(s, 'border-top-width'), `L${level}`).toBe('0px');
    expect(await css(s, 'border-bottom-width'), `L${level}`).toBe('0px');
    expect(await css(s.locator('.org-heading-row').first(), 'background-color')).toMatch(
      /, 0\)$|^transparent$/u,
    );
  }
  // The stars are the pocket dark orange (#d9743a), as in the note view.
  for (const stars of await page.locator('[data-today] .org-heading-row .org-stars').all()) {
    expect(nums(await css(stars, 'color'))).toEqual([217, 116, 58]);
  }
  await page.context().close();
});

/** What the eye reads off a heading: size, weight, color, stars, the section's space and indent. */
async function look(page: Page) {
  return page.evaluate(() =>
    [1, 2, 3].map((level) => {
      // Level 1: the SECOND section (the first has no space above it in either view).
      const found = document.querySelectorAll<HTMLElement>(
        `[data-day-body] section[data-level="${level}"], [data-note-body] section[data-level="${level}"]`,
      );
      const section = (level === 1 ? found[1] : found[0]) as HTMLElement;
      const heading = section.querySelector<HTMLElement>('.org-heading') as HTMLElement;
      const stars = heading.querySelector<HTMLElement>('.org-stars') as HTMLElement;
      const hs = getComputedStyle(heading);
      const ss = getComputedStyle(stars);
      const sec = getComputedStyle(section);
      const body = section.querySelector<HTMLElement>(
        ':scope > :not(section):not(.org-heading-row):not(.org-heading)',
      );
      // Offsets inside the section, so a different column width does not matter.
      const left = section.getBoundingClientRect().left;
      return {
        level,
        tag: heading.tagName,
        font: `${hs.fontFamily}|${hs.fontSize}|${hs.fontWeight}|${hs.fontStyle}|${hs.color}`,
        stars: `${ss.fontFamily}|${ss.fontSize}|${ss.fontWeight}|${ss.color}|${ss.position}`,
        starsGap: Math.round(
          heading.getBoundingClientRect().left - stars.getBoundingClientRect().right,
        ),
        marginTop: sec.marginTop,
        paddingLeft: sec.paddingLeft,
        titleAt: Math.round(heading.getBoundingClientRect().left - left),
        bodyAt: body ? Math.round(body.getBoundingClientRect().left - left) : null,
        bodyColor: body ? getComputedStyle(body).color : null,
      };
    }),
  );
}

test('parity: a day reads the same on Today as it does as a note', async ({ browser }) => {
  for (const theme of ['light', 'sepia', 'dark'] as const) {
    const today = await show(browser, 390, theme);
    const onToday = await look(today);
    await today.context().close();

    const screen = SCREENS.find((s) => s.slug === 'read-journal');
    if (!screen) throw new Error('no read-journal screen');
    const context = await browser.newContext({
      viewport: { width: 390, height: HEIGHTS[390] ?? 844 },
      reducedMotion: 'reduce',
      deviceScaleFactor: 2,
    });
    await context.clock.setFixedTime(CLOCK);
    await context.addInitScript(...themeInit(theme));
    const note = await context.newPage();
    // The same day, 2026-12-14, as a note.
    await load(
      note,
      {
        ...screen,
        hash: () => `#/note/${encodeURIComponent(ctx.h.idOfFile('journal/2026-12-14.org'))}`,
      },
      ctx,
    );
    await note.locator('[data-note-body] .org-heading').first().waitFor();
    await settle(note);
    const onNote = await look(note);
    await context.close();

    expect(onToday, theme).toEqual(onNote);
  }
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
    const deep = moreActionsFor(page, 'North bed');
    const before = await box(deep);
    await page
      .getByRole('button', { name: /^Edit “Frost/u })
      .first()
      .click();
    await page.getByRole('textbox', { name: /^Edit “Frost/u }).waitFor();
    const other = moreActionsFor(page, 'Kitchen');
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
    await expect(moreActionsFor(page, 'Kitchen')).toBeEnabled();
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
    const more = await box(moreActionsFor(page, long));
    expect(more.x + more.width, theme).toBeLessThanOrEqual(320);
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

test('light: the markers use the darker orange token', async ({ browser }) => {
  const page = await show(browser, 390, 'light');
  const first = page.locator('[data-day-body] > section[data-level="1"]').first();
  expect(nums(await css(first.locator('.org-stars').first(), 'color'))).toEqual([180, 80, 28]);
  await page.context().close();
});

// Last: it adds a topic, which changes the day the harness serves for later tests.
test('nesting goes deeper than 3 levels: a level-4 row keeps the same background and gets the note view indent', async ({
  browser,
}) => {
  const page = await show(browser, 390, 'dark');
  await chooseSectionAction(page, 'North bed', 'Add under');
  await page.getByRole('textbox', { name: /^New (sub)?topic under /u }).fill('Heel of the bed');
  await page.getByRole('button', { name: /^Add$/u }).click();
  const four = page.locator('section[data-level="4"]').first();
  await four.waitFor();
  const rs = await rows(page);
  expect(rs.slice(0, 5).map((r) => r.stars)).toEqual(['*', '**', '***', '****', '*']);
  const [l3, l4] = [rs[2], rs[3]] as [(typeof rs)[0], (typeof rs)[0]];
  // One indent token per level, as in the note view.
  const indent = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--org-indent')),
  );
  expect(Math.round(l4.startsAt - l3.startsAt)).toBe(indent);
  expect(l4.starsLines).toBe(1);
  // No tint or hairline at any level.
  expect(nums(await css(four, 'background-color')).every((n) => n === 0)).toBe(true);
  const two = page.locator('section[data-level="2"]').first();
  expect(nums(await css(two, 'background-color')).every((n) => n === 0)).toBe(true);
  expect(await css(four, 'border-top-width')).toBe('0px');
  if (SHOTS) await page.screenshot({ path: join(OUT, 'dark-four-levels.png') });
  await page.context().close();
});

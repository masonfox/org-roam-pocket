/**
 * Shape and surface tokens (conformance batch B1) in a real browser: the
 * COMPUTED styles of the shared controls on the built app, against the token
 * values the page resolves (`--radius-pill`, `--raised`, `--surface`, ...).
 * One test per finding; every control keeps a 44 by 44 px hit area.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle, textAt200, themeInit } from './audit.ts';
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

/** A new phone-sized (or `width`) page on the screen `slug`. Close its context after. */
async function show(browser: Browser, slug: string, width = 390): Promise<Page> {
  const screen = SCREENS.find((s) => s.slug === slug);
  if (!screen) throw new Error(`no screen ${slug}`);
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    reducedMotion: 'reduce',
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit('light'));
  const page = await context.newPage();
  await load(page, screen, ctx);
  await screen.open(page, ctx);
  await settle(page);
  return page;
}

/** A token's computed value: a length as px, a colour as rgb(), via a probe element. */
async function token(page: Page, name: string, as: 'color' | 'radius'): Promise<string> {
  return page.evaluate(
    ([n, kind]) => {
      const probe = document.createElement('div');
      if (kind === 'color') probe.style.backgroundColor = `var(${n})`;
      else probe.style.borderTopLeftRadius = `var(${n})`;
      document.body.append(probe);
      const s = getComputedStyle(probe);
      const v = kind === 'color' ? s.backgroundColor : s.borderTopLeftRadius;
      probe.remove();
      return v;
    },
    [name, as] as const,
  );
}

interface Box {
  radius: string;
  bg: string;
  color: string;
  borderWidth: string;
  borderColor: string;
  width: number;
  height: number;
  letterSpacing: string;
  fontSize: string;
}

/** Computed style and size of the first element matching `selector`. */
async function box(page: Page, selector: string): Promise<Box> {
  return page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        radius: s.borderTopLeftRadius,
        bg: s.backgroundColor,
        color: s.color,
        borderWidth: s.borderTopWidth,
        borderColor: s.borderTopColor,
        width: r.width,
        height: r.height,
        letterSpacing: s.letterSpacing,
        fontSize: s.fontSize,
      };
    });
}

test('C14: buttons are pills (--radius-pill) and at least 44 px tall', async ({ browser }) => {
  const page = await show(browser, 'missing-link');
  const pill = await token(page, '--radius-pill', 'radius');
  expect(pill).toBe('999px');
  for (const name of ['Create as Note (permanent)', 'Choose a template…', 'Cancel']) {
    const b = page.getByRole('dialog').getByRole('button', { name, exact: true });
    const got = await b.evaluate((el) => ({
      radius: getComputedStyle(el).borderTopLeftRadius,
      height: el.getBoundingClientRect().height,
    }));
    expect(got.radius, name).toBe(pill);
    expect(got.height, name).toBeGreaterThanOrEqual(44);
  }
  await page.context().close();
});

test('C18: search fields are raised with a 1px border, pill radius, about 46 px tall', async ({
  browser,
}) => {
  for (const [slug, selector] of [
    ['find', 'input[type="search"]'],
    ['link-picker', 'dialog[open] input[type="search"]'],
  ] as const) {
    const page = await show(browser, slug);
    const field = await box(page, selector);
    expect(field.bg, slug).toBe(await token(page, '--raised', 'color'));
    expect(field.borderWidth, slug).toBe('1px');
    expect(field.borderColor, slug).toBe(await token(page, '--border', 'color'));
    expect(field.radius, slug).toBe(await token(page, '--radius-pill', 'radius'));
    expect(field.height, slug).toBeGreaterThanOrEqual(44);
    expect(field.height, slug).toBeLessThanOrEqual(48);
    await page.context().close();
  }
});

test('C20: filter chips are pills; active is ink with surface text, inactive is surface with a border', async ({
  browser,
}) => {
  const page = await show(browser, 'find');
  const group = '#main [role="group"][aria-label="Note type"]';
  const pill = await token(page, '--radius-pill', 'radius');
  const ink = await token(page, '--ink', 'color');
  const surface = await token(page, '--surface', 'color');
  const active = await box(page, `${group} button[aria-pressed="true"] > span`);
  expect(active.radius).toBe(pill);
  expect(active.bg).toBe(ink);
  expect(active.color).toBe(surface);
  const inactive = await box(page, `${group} button[aria-pressed="false"] > span`);
  expect(inactive.radius).toBe(pill);
  expect(inactive.bg).toBe(surface);
  expect(inactive.borderWidth).toBe('1px');
  expect(inactive.borderColor).toBe(await token(page, '--border', 'color'));
  const count = await box(page, `${group} button[aria-pressed="false"] > span > span`);
  expect(count.color).toBe(await token(page, '--muted', 'color'));
  const hit = await box(page, `${group} button`);
  expect(hit.height).toBeGreaterThanOrEqual(44);
  await page.context().close();
});

/** The visible chip faces (`> button > span`) of a filter row and their buttons. */
async function chipFaces(page: Page, group: string) {
  return page.locator(`${group} > button`).evaluateAll((els) =>
    els.map((el) => {
      const b = el.getBoundingClientRect();
      const f = (el.querySelector(':scope > span') as HTMLElement).getBoundingClientRect();
      return {
        button: { left: b.left, right: b.right, height: b.height },
        face: { left: f.left, right: f.right },
      };
    }),
  );
}

/**
 * The faces sit about 8 px apart, never overlap, and each face stays inside its
 * own button, so no part of a visible pill belongs to a neighbour's hit area.
 */
function expectSeparateFaces(rows: Awaited<ReturnType<typeof chipFaces>>, label: string) {
  expect(rows.length, label).toBeGreaterThan(1);
  for (const [i, { button, face }] of rows.entries()) {
    expect(face.left, `${label} face ${i} inside its button`).toBeGreaterThanOrEqual(
      button.left - 0.5,
    );
    expect(face.right, `${label} face ${i} inside its button`).toBeLessThanOrEqual(
      button.right + 0.5,
    );
    expect(button.height, `${label} hit ${i}`).toBeGreaterThanOrEqual(44);
    const before = rows[i - 1];
    if (before) {
      const gap = face.left - before.face.right;
      expect(gap, `${label} gap before face ${i}`).toBeGreaterThanOrEqual(7.5);
      expect(gap, `${label} gap before face ${i}`).toBeLessThanOrEqual(10);
    }
  }
}

test('C21: filter chip faces are about 8 px apart and never overlap, at 100% and 200% text', async ({
  browser,
}) => {
  for (const [slug, group] of [
    ['link-picker', 'dialog[open] [role="group"][aria-label="Note type"]'],
    ['find', '#main [role="group"][aria-label="Note type"]'],
  ] as const) {
    const page = await show(browser, slug);
    expectSeparateFaces(await chipFaces(page, group), `${slug} 100%`);
    await textAt200(page);
    await settle(page);
    expectSeparateFaces(await chipFaces(page, group), `${slug} 200%`);
    await page.context().close();
  }
});

test('C39: the Read/Edit toggle is a sunken pill track about 36 px tall with a raised pill thumb; 44 px hit area', async ({
  browser,
}) => {
  const page = await show(browser, 'read-person');
  const group = page.getByRole('group', { name: 'Note mode' }).first();
  const got = await group.evaluate((fs) => {
    const track = fs.querySelector('div') as HTMLElement;
    const label = fs.querySelector('label:has(input:checked)') as HTMLElement;
    // The visible thumb: the checked segment's face (the label itself if it has none).
    const thumb = (label.querySelector('span') as HTMLElement | null) ?? label;
    const t = getComputedStyle(track);
    const m = getComputedStyle(thumb);
    return {
      trackHeight: track.getBoundingClientRect().height,
      trackBg: t.backgroundColor,
      trackRadius: t.borderTopLeftRadius,
      thumbBg: m.backgroundColor,
      thumbRadius: m.borderTopLeftRadius,
      thumbShadow: m.boxShadow,
      hits: [...fs.querySelectorAll('label')].map((l) => {
        const r = l.getBoundingClientRect();
        return [r.width, r.height];
      }),
    };
  });
  const pill = await token(page, '--radius-pill', 'radius');
  expect(got.trackRadius).toBe(pill);
  expect(got.trackBg).toBe(await token(page, '--sunken', 'color'));
  expect(got.trackHeight).toBeGreaterThanOrEqual(34);
  expect(got.trackHeight).toBeLessThanOrEqual(38);
  expect(got.thumbRadius).toBe(pill);
  expect(got.thumbBg).toBe(await token(page, '--raised', 'color'));
  expect(got.thumbShadow).toBe('none');
  for (const [w, hgt] of got.hits) {
    expect(w).toBeGreaterThanOrEqual(44);
    expect(hgt).toBeGreaterThanOrEqual(44);
  }
  await page.context().close();
});

test('Day stepper: the track and the selected day are token-shaped pills with no ad hoc shadow', async ({
  browser,
}) => {
  const page = await show(browser, 'today');
  const pill = await token(page, '--radius-pill', 'radius');
  const track = await box(page, '[data-day-stepper]');
  expect(track.radius).toBe(pill);
  expect(track.bg).toBe(await token(page, '--sunken', 'color'));
  const today = await page.locator('[data-day-stepper] [aria-current="date"]').evaluate((el) => {
    const s = getComputedStyle(el);
    return { radius: s.borderTopLeftRadius, shadow: s.boxShadow };
  });
  expect(today.radius).toBe(pill);
  expect(today.shadow).toBe('none');
  await page.context().close();
});

test('C03: the tab bar is on --surface with a 1px --border top rule', async ({ browser }) => {
  const page = await show(browser, 'today');
  const bar = await box(page, 'nav[aria-label="Primary"]:visible');
  expect(bar.bg).toBe(await token(page, '--surface', 'color'));
  expect(bar.borderWidth).toBe('1px');
  expect(bar.borderColor).toBe(await token(page, '--border', 'color'));
  await page.context().close();
});

test('C05: tab labels have normal letter-spacing (tracking-normal beats type-label)', async ({
  browser,
}) => {
  const page = await show(browser, 'today');
  const tab = await box(page, 'nav[aria-label="Primary"]:visible a');
  expect(tab.letterSpacing).toBe('normal');
  const label = await box(page, 'nav[aria-label="Primary"]:visible a > span');
  expect(label.letterSpacing).toBe('normal');
  expect(label.fontSize).toBe('11px');
  await page.context().close();
});

test('Queued markers and capture times are 13 px and follow text size (fs-13, not a fixed size)', async ({
  browser,
}) => {
  const today = await show(browser, 'today-queued');
  const marker = '[data-queued] [data-queued-marker]';
  expect((await box(today, marker)).fontSize).toBe('13px');
  await textAt200(today);
  expect((await box(today, marker)).fontSize).toBe('26px');
  await today.context().close();
  const queue = await show(browser, 'queue-list');
  const item = '[data-queue-item]';
  const sizes = async () => [
    (await box(queue, `${item} > div > span`)).fontSize,
    (await box(queue, `${item} p:has-text("Captured")`)).fontSize,
  ];
  expect(await sizes()).toEqual(['13px', '13px']);
  await textAt200(queue);
  expect(await sizes()).toEqual(['26px', '26px']);
  await queue.context().close();
});

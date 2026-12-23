/**
 * The phone shell and the note header (conformance batch B3) in a real
 * browser: COMPUTED styles and boxes on the built app. One test per finding:
 * no phone title bar (C01), the 20px gutter (C02), the gear Settings tab
 * (C04), a glyph shape per sync state (C17), the one-row note header (C25),
 * the eyebrow parent (C26), the "…" menu by keyboard only (C28) and the
 * missing-link sheet (C31).
 */
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle, themeInit } from './audit.ts';
import { CLOCK, SCREENS, advance, load, type Ctx } from './screens.ts';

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

const style = (l: Locator, prop: string) =>
  l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('not visible');
  return b;
};

test('C01: no title bar on a phone; the eyebrow names the screen and carries the status', async ({
  browser,
}) => {
  for (const [slug, name] of [
    ['today', 'Today'],
    ['find', 'Find'],
    ['new', 'New note'],
    ['settings', 'Settings'],
  ] as const) {
    const page = await show(browser, slug);
    // No banner or header bar is drawn: every <header> but the note's is not rendered.
    const bars = await page.evaluate(() =>
      [...document.querySelectorAll('header:not([data-note-header])')]
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => el.getBoundingClientRect().height),
    );
    expect(bars, slug).toEqual([]);
    // Nothing is pinned at the top of the screen.
    const pinnedTop = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('body *')].some((el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return (
          (s.position === 'sticky' || s.position === 'fixed') &&
          r.height > 0 &&
          r.top <= 0 &&
          r.bottom < innerHeight / 2
        );
      }),
    );
    expect(pinnedTop, slug).toBe(false);
    const h1 = page.getByRole('heading', { level: 1, name });
    await expect(h1, slug).toBeVisible();
    expect(await style(h1, 'font-size'), slug).toBe('11px');
    expect(await style(h1, 'text-transform'), slug).toBe('uppercase');
    expect(await style(h1, 'font-family'), slug).toMatch(/Inter/);
    // The status sits on the eyebrow's row, at its right.
    const row = page.locator('[data-screen-row]').filter({ has: h1 });
    const status = row.locator('[data-status]');
    await expect(status, slug).toBeVisible();
    const [hb, sb] = [await box(h1), await box(status)];
    expect(Math.abs(hb.y + hb.height / 2 - (sb.y + sb.height / 2)), slug).toBeLessThan(4);
    expect(sb.x, slug).toBeGreaterThan(hb.x + hb.width);
    expect(sb.x + sb.width, slug).toBeGreaterThan(390 - 20 - 8);
    // The row is the first thing on the screen.
    expect(hb.y, slug).toBeLessThan(60);
    await page.context().close();
  }
  // Wide screens keep their header bar (desktop unchanged).
  const wide = await show(browser, 'find', 1280);
  const header = wide.locator('header:not([data-note-header])');
  await expect(header).toBeVisible();
  expect(await style(header, 'position')).toBe('sticky');
  await expect(header).toHaveText('Find');
  await expect(wide.getByRole('heading', { level: 1, name: 'Find' })).toHaveCount(1);
  await wide.context().close();
});

test('C02: a 20px phone gutter from --space-5', async ({ browser }) => {
  const page = await show(browser, 'find');
  const main = page.locator('#main');
  expect(await style(main, 'padding-left')).toBe('20px');
  expect(await style(main, 'padding-right')).toBe('20px');
  expect(await token(page, '--space-5', 'radius')).toBe('20px');
  const h1 = await box(page.getByRole('heading', { level: 1, name: 'Find' }));
  expect(Math.round(h1.x)).toBe(20);
  const row = await box(page.locator('[data-screen-row]'));
  expect(Math.round(row.x)).toBe(20);
  expect(Math.round(390 - row.x - row.width)).toBe(20);
  await page.context().close();
});

test('C04: the Settings tab is a gear', async ({ browser }) => {
  const page = await show(browser, 'today');
  const nav = page.getByRole('navigation', { name: 'Primary' }).last();
  const gear = nav.getByRole('link', { name: 'Settings' }).locator('svg');
  await expect(gear).toHaveAttribute('data-icon', 'settings');
  await expect(nav.getByRole('link', { name: 'More' })).toHaveCount(0);
  // Drawn: a gear about as wide and tall as the icon (not three stacked lines).
  const b = await box(gear.locator('path'));
  expect(b.width).toBeGreaterThan(14);
  expect(b.height).toBeGreaterThan(14);
  await page.context().close();
});

/** The status glyph's drawn shape on the page. */
async function glyph(page: Page) {
  const status = page.locator('[data-screen-row] [data-status], [data-note-row] [data-status]');
  const svg = status.first().locator('svg[data-glyph]');
  await expect(svg).toBeVisible();
  return svg.evaluate((el) => {
    const shape = el.firstElementChild as SVGGraphicsElement;
    return {
      kind: el.closest('[data-status]')?.getAttribute('data-status'),
      glyph: el.getAttribute('data-glyph'),
      tag: shape.tagName,
      fill: getComputedStyle(shape).fill,
      stroke: getComputedStyle(shape).stroke,
      color: getComputedStyle(el).color,
      size: el.getBoundingClientRect().width,
    };
  });
}

test('C25: the note header is one row: muted back link, status, compact pill toggle, "…"', async ({
  browser,
}) => {
  const page = await show(browser, 'read-person');
  const row = page.locator('[data-note-row]');
  const back = row.getByRole('button', { name: /^Back to / });
  const status = row.locator('[data-status]');
  const toggle = row.getByRole('group', { name: 'Note mode' });
  const more = row.getByRole('button', { name: 'More actions', exact: true });
  const first = await box(back);
  const boxes = [first, await box(status), await box(toggle), await box(more)];
  const mid = (b: { y: number; height: number }) => b.y + b.height / 2;
  for (const b of boxes) expect(Math.abs(mid(b) - mid(first))).toBeLessThan(4);
  // In order and not overlapping: each starts at or after the previous one's right edge.
  boxes.reduce((prev, b) => {
    expect(b.x).toBeGreaterThanOrEqual(prev.x + prev.width - 0.5);
    return b;
  });
  // Opened directly, Back goes to Today and says so: "‹ Today", muted UI text, not the accent.
  await expect(back).toHaveText('Today');
  expect(await style(back, 'color')).toBe(await token(page, '--muted', 'color'));
  expect(await style(back, 'color')).not.toBe(await token(page, '--accent', 'color'));
  expect(await style(back, 'font-size')).toBe('15px');
  expect(await style(back, 'font-family')).toMatch(/Inter/);
  // The title is below the row, not in it.
  const h1 = await box(page.getByRole('heading', { level: 1, name: 'Pat Sample' }));
  expect(h1.y).toBeGreaterThan(first.y + first.height);
  // The toggle: a sunken pill track about 36px tall, a raised pill thumb, 14px labels.
  const track = toggle.locator('div.bg-sunken');
  const t = await box(track);
  expect(t.height).toBeGreaterThanOrEqual(35);
  expect(t.height).toBeLessThanOrEqual(37);
  const pill = await token(page, '--radius-pill', 'radius');
  expect(await style(track, 'border-top-left-radius')).toBe(pill);
  expect(await style(track, 'background-color')).toBe(
    await page.evaluate(() => {
      const p = document.createElement('div');
      p.style.backgroundColor = 'var(--sunken)';
      document.body.append(p);
      const v = getComputedStyle(p).backgroundColor;
      p.remove();
      return v;
    }),
  );
  const thumb = toggle.locator('span.bg-raised');
  expect(await style(thumb, 'border-top-left-radius')).toBe(pill);
  expect(await style(thumb, 'font-size')).toBe('14px');
  expect(await style(thumb, 'font-family')).toMatch(/Inter/);
  // Back names the screen it returns to: from Find, "‹ Find", and it goes there.
  await page.goto(`${h.base}/#/find`);
  await page.getByRole('searchbox').fill('Pat');
  await page.locator('#main').getByText('Pat Sample', { exact: true }).first().click();
  await page.getByRole('heading', { level: 1, name: 'Pat Sample' }).waitFor();
  const fromFind = page.locator('[data-note-row]').getByRole('button', { name: 'Back to Find' });
  await expect(fromFind).toHaveText('Find');
  await fromFind.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Find' })).toBeVisible();
  await page.context().close();
});

test('C25: in Edit, Done stays beside the toggle in the row', async ({ browser }) => {
  const page = await show(browser, 'edit');
  const row = page.locator('[data-note-row]');
  const toggle = await box(row.getByRole('group', { name: 'Note mode' }));
  const done = await box(row.getByRole('button', { name: 'Done' }));
  expect(Math.abs(done.y + done.height / 2 - (toggle.y + toggle.height / 2))).toBeLessThan(4);
  expect(done.x).toBeGreaterThan(toggle.x + toggle.width - 1);
  await page.context().close();
});

test('C26: the eyebrow parent is UI caps at the label size, accent, not underlined', async ({
  browser,
}) => {
  const page = await show(browser, 'read-person');
  const parent = page.locator('[data-note-header] a[data-parent]');
  await expect(parent).toBeVisible();
  const label = page.locator('[data-note-header] p.type-label').first();
  expect(await style(parent, 'font-family')).toBe(await style(label, 'font-family'));
  expect(await style(parent, 'font-family')).toMatch(/Inter/);
  expect(await style(parent, 'font-size')).toBe('11px');
  expect(await style(parent, 'text-transform')).toBe('uppercase');
  expect(await style(parent, 'letter-spacing')).toBe(await style(label, 'letter-spacing'));
  expect(await style(parent, 'color')).toBe(await token(page, '--accent', 'color'));
  expect(await style(parent, 'text-decoration-line')).toBe('none');
  await page.context().close();
});

test('C28: the "…" menu works by keyboard only and holds the MOC actions and Move to…', async ({
  browser,
}) => {
  const page = await show(browser, 'read-person');
  // No MOC action buttons between the header and the body.
  await expect(page.getByRole('button', { name: 'Link to MOC' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Choose a different MOC' })).toHaveCount(0);
  const more = page.getByRole('button', { name: 'More actions', exact: true });
  await expect(more).toHaveAttribute('aria-haspopup', 'menu');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  // Tab to it.
  await page.locator('body').focus();
  let reached = false;
  for (let i = 0; i < 30 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = await more.evaluate((el) => el === document.activeElement);
  }
  expect(reached).toBe(true);
  expect(await style(more, 'outline-style')).not.toBe('none');
  // Enter opens it on its first item.
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  const items = menu.getByRole('menuitem');
  await expect(items).toHaveText([
    'Link to MOC',
    'Choose a different MOC',
    'Move to…',
    'Delete note',
  ]);
  await expect(items.first()).toBeFocused();
  // The focused item is visibly marked.
  expect(await style(items.first(), 'background-color')).toBe(
    await page.evaluate(() => {
      const p = document.createElement('div');
      p.style.backgroundColor = 'var(--sunken)';
      document.body.append(p);
      const v = getComputedStyle(p).backgroundColor;
      p.remove();
      return v;
    }),
  );
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  // Move to… (move-note) is third, Delete note (delete-note) last; one more wraps to the first.
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(2)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(3)).toBeFocused();
  // Past the last item the focus wraps to the first.
  await page.keyboard.press('ArrowDown');
  await expect(items.first()).toBeFocused();
  // Escape closes it and returns focus.
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  // Space opens it; Enter on "Choose a different MOC" opens the picker.
  await page.keyboard.press(' ');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Link to MOC' });
  await expect(dialog).toBeVisible();
  // Closing the picker returns focus to "…".
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();
  // A press outside closes the menu.
  await more.click();
  await expect(menu).toBeVisible();
  // The menu covers the title's right end: press at its left.
  await page
    .getByRole('heading', { level: 1, name: 'Pat Sample' })
    .click({ position: { x: 4, y: 4 } });
  await expect(menu).toHaveCount(0);
  await page.context().close();
});

test('C31: the missing-link sheet: eyebrow, 24px serif title, full-width 48px pills', async ({
  browser,
}) => {
  const page = await show(browser, 'missing-link');
  const dialog = page.getByRole('dialog', { name: "“Worm Bin” doesn't exist yet" });
  const eyebrow = dialog.locator('[data-sheet-eyebrow]');
  await expect(eyebrow).toHaveText('Link to a missing note');
  expect(await style(eyebrow, 'text-transform')).toBe('uppercase');
  expect(await style(eyebrow, 'font-size')).toBe('11px');
  const title = dialog.getByRole('heading', { name: "“Worm Bin” doesn't exist yet" });
  expect(await style(title, 'font-size')).toBe('24px');
  expect(await style(title, 'font-weight')).toBe('600');
  expect(await style(title, 'font-family')).toMatch(/Literata/);
  await expect(dialog.locator('[data-missing-explain] code')).toHaveText(['roam:', 'id:']);
  const content = dialog.locator('[data-sheet-content]');
  const width = await content.evaluate((el) => {
    const s = getComputedStyle(el);
    return el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
  });
  const pill = await token(page, '--radius-pill', 'radius');
  for (const name of ['Create as Note (permanent)', 'Choose a template…', 'Cancel']) {
    const b = dialog.getByRole('button', { name });
    const bb = await box(b);
    expect(Math.abs(bb.width - width), name).toBeLessThan(1);
    expect(Math.round(bb.height), name).toBe(48);
    expect(await style(b, 'border-top-left-radius'), name).toBe(pill);
  }
  await page.context().close();
});

// Review F5: a long previous-note title truncates in Back; the controls stay on its row.
test('C25: a long Back label truncates and the controls stay in the row', async ({ browser }) => {
  const long = 'W'.repeat(60);
  const page = await show(browser, 'today');
  await page.goto(`${h.base}/#/new/note?title=${long}`);
  await page.getByRole('button', { name: 'Create note', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: long }).waitFor();
  // An in-app step to another note: Back now names the long title.
  await page.evaluate((id) => (window.location.hash = `#/note/${id}`), h.idOf('Pat Sample'));
  await page.getByRole('heading', { level: 1, name: 'Pat Sample' }).waitFor();
  const row = page.locator('[data-note-row]');
  const back = row.getByRole('button', { name: `Back to ${long}` });
  await expect(back).toBeVisible();
  const boxes = [
    await box(back),
    await box(row.locator('[data-status]')),
    await box(row.getByRole('group', { name: 'Note mode' })),
    await box(row.getByRole('button', { name: 'More actions', exact: true })),
  ];
  const mid = (b: { y: number; height: number }) => b.y + b.height / 2;
  for (const b of boxes) expect(Math.abs(mid(b) - mid(boxes[0] ?? b))).toBeLessThanOrEqual(2);
  // The label is cut, not the row: Back keeps at least 44px and ends before the status.
  const label = back.locator('span.truncate');
  expect(await label.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  expect(boxes[0]?.width ?? 0).toBeGreaterThanOrEqual(44);
  await page.context().close();
});

test('C17: a glyph shape per sync state, in its status colour (saved, queued, conflict, not synced)', async ({
  browser,
}) => {
  const want = {
    saved: { glyph: 'dot', tag: 'circle', filled: true, token: '--status-saved' },
    queued: { glyph: 'ring', tag: 'circle', filled: false, token: '--status-queued' },
    conflict: { glyph: 'diamond', tag: 'path', filled: true, token: '--status-conflict' },
    'not-synced': { glyph: 'square', tag: 'rect', filled: true, token: '--status-error' },
  } as const;
  const check = async (page: Page, kind: keyof typeof want) => {
    const g = await glyph(page);
    const w = want[kind];
    expect(g.kind).toBe(kind);
    expect(g.glyph, kind).toBe(w.glyph);
    expect(g.tag, kind).toBe(w.tag);
    const colour = await token(page, w.token, 'color');
    expect(g.color, kind).toBe(colour);
    if (w.filled) expect(g.fill, kind).toBe(colour);
    else {
      expect(g.fill, kind).toBe('none');
      expect(g.stroke, kind).toBe(colour);
    }
    expect(g.size, kind).toBe(8);
  };
  let page = await show(browser, 'today');
  await check(page, 'saved');
  await page.context().close();
  page = await show(browser, 'today-queued');
  await check(page, 'queued');
  await page.context().close();
  await advance(ctx, 'conflict', 'clean');
  page = await show(browser, 'conflict-section');
  await check(page, 'conflict');
  await page.context().close();
  await advance(ctx, 'not-synced', 'conflict');
  // A queued entry the remote refused: the status is Not synced.
  page = await show(browser, 'flush-failed');
  await check(page, 'not-synced');
  await page.context().close();
});

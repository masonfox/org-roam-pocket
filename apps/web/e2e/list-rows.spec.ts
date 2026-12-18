/**
 * List rows and empty states (conformance batch B2) in a real browser: the
 * COMPUTED styles and boxes of the shared rows, the empty state, Find's
 * no-match and a MOC's Notes section on the built app. One test per finding.
 */
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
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

interface ShowOptions {
  width?: number;
  clock?: Date;
  /** Notes opened first, so Find's Recent and Today's Recently edited have rows. */
  visit?: string[];
}

/** A new page (phone-sized unless `width`) on the screen `slug`. Close its context after. */
async function show(browser: Browser, slug: string, opts: ShowOptions = {}): Promise<Page> {
  const screen = SCREENS.find((s) => s.slug === slug);
  if (!screen) throw new Error(`no screen ${slug}`);
  const width = opts.width ?? 390;
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    reducedMotion: 'reduce',
  });
  await context.clock.setFixedTime(opts.clock ?? CLOCK);
  await context.addInitScript(...themeInit('light'));
  const page = await context.newPage();
  for (const title of opts.visit ?? []) {
    await page.goto(`${h.base}/#/note/${encodeURIComponent(h.idOf(title))}`);
    await page.getByRole('heading', { level: 1, name: title }).waitFor();
  }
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

interface RowShape {
  height: number;
  svgs: number;
  /** Lines of meta under the title (a journal snippet may take two). */
  metaLines: number;
  align: string;
  titleFamily: string;
  titleWeight: string;
  titleSize: string;
  labelText: string;
  labelLeft: number;
  labelWidth: number;
  titleLeft: number;
  /** The label's and the title's text baselines, from a probe at the end of each. */
  labelBaseline: number;
  titleBaseline: number;
}

/** The C22 shape of every row (`li` frames or picker options) under `rows`. */
async function rowShapes(rows: Locator): Promise<RowShape[]> {
  return rows.evaluateAll((els) =>
    els.map((el) => {
      const body = el.querySelector('[data-row-body]');
      const title = body?.querySelector('[data-row-title]');
      if (!body || !title)
        throw new Error('row without the C22 body: ' + el.outerHTML.slice(0, 200));
      const label = body.querySelector('[data-row-label]');
      const baseline = (host: Element | null) => {
        if (!host) return Number.NaN;
        const probe = document.createElement('span');
        probe.style.display = 'inline-block';
        probe.style.height = '0';
        probe.style.width = '0';
        host.append(probe);
        const y = probe.getBoundingClientRect().bottom;
        probe.remove();
        return y;
      };
      const ts = getComputedStyle(title);
      // A picker option is its own frame; a wrapper li holds the row's button or div.
      const frame =
        (el.matches('li') && el.getAttribute('role') !== 'option' ? el.firstElementChild : el) ??
        el;
      return {
        height: frame.getBoundingClientRect().height,
        svgs: el.querySelectorAll('svg').length,
        metaLines: (() => {
          const meta = title.nextElementSibling;
          if (!meta) return 0;
          return Math.round(
            meta.getBoundingClientRect().height / parseFloat(getComputedStyle(meta).lineHeight),
          );
        })(),
        align: getComputedStyle(body).alignItems,
        titleFamily: (ts.fontFamily.split(',')[0] ?? '').replace(/"/g, '').trim(),
        titleWeight: ts.fontWeight,
        titleSize: ts.fontSize,
        labelText: label?.textContent ?? '',
        labelLeft: label?.getBoundingClientRect().left ?? Number.NaN,
        labelWidth: label?.getBoundingClientRect().width ?? Number.NaN,
        titleLeft: title.getBoundingClientRect().left,
        labelBaseline: baseline(label?.querySelector('[data-type-label]') ?? null),
        titleBaseline: baseline(title),
      };
    }),
  );
}

function expectC22(rows: RowShape[], where: string) {
  expect(rows.length, where).toBeGreaterThan(0);
  for (const [i, r] of rows.entries()) {
    const at = `${where} row ${i}`;
    expect(r.svgs, `${at}: no chevron`).toBe(0);
    expect(r.align, at).toBe('baseline');
    expect(r.titleFamily, at).toBe('Inter');
    expect(r.titleWeight, at).toBe('500');
    expect(r.titleSize, at).toBe('17px');
    // Label column on the left, about 72px wide, on the title's baseline.
    expect(r.labelText, at).not.toBe('');
    expect(r.labelLeft, at).toBeLessThan(r.titleLeft);
    expect(r.labelWidth, at).toBeGreaterThanOrEqual(71.5);
    expect(r.labelWidth, at).toBeLessThanOrEqual(80);
    expect(Math.abs(r.labelBaseline - r.titleBaseline), at).toBeLessThanOrEqual(1);
    // About 68px with one meta line; never taller without one.
    if (r.metaLines === 1) {
      expect(r.height, at).toBeGreaterThanOrEqual(64);
      expect(r.height, at).toBeLessThanOrEqual(72);
    } else if (r.metaLines === 0) {
      expect(r.height, at).toBeLessThanOrEqual(72);
    }
  }
}

const RECENT = ['Herb Garden (MOC)', 'Compost basics', 'Pat Sample'];

test('C22: Find rows are two columns (label, Inter 17/500 title), no chevron, about 68 px with meta', async ({
  browser,
}) => {
  for (const width of [390, 1280]) {
    const page = await show(browser, 'find', { width, visit: RECENT });
    const recent = await rowShapes(page.locator('#main [data-find] ul > li'));
    expectC22(recent, `Find Recent ${width}`);
    expect(recent.length, `Find Recent ${width}`).toBeGreaterThanOrEqual(RECENT.length);
    for (const [i, r] of recent.entries())
      expect(r.metaLines, `Find Recent ${width} row ${i}: one meta line`).toBe(1);
    await page.getByRole('searchbox').fill('com');
    await page
      .getByRole('button', { name: /Compost basics/u })
      .first()
      .waitFor();
    expectC22(await rowShapes(page.locator('#main [data-find] ul > li')), `Find results ${width}`);
    await page.context().close();
  }
});

test('C22: MOC Notes, Linked from and Today’s Recently edited rows follow the same shape', async ({
  browser,
}) => {
  let page = await show(browser, 'read-moc');
  expectC22(await rowShapes(page.locator('[data-moc-entries] ul > li')), 'MOC Notes');
  expectC22(await rowShapes(page.locator('[data-backlinks] ul > li')), 'MOC Linked from');
  await page.context().close();
  page = await show(browser, 'read-person');
  expectC22(await rowShapes(page.locator('[data-backlinks] ul > li')), 'Linked from');
  await page.context().close();
  page = await show(browser, 'today', { visit: RECENT });
  const recent = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Recently edited' }) })
    .last()
    .locator('ul > li');
  expectC22(await rowShapes(recent), 'Recently edited');
  await page.context().close();
});

test('C33: link picker rows follow C22', async ({ browser }) => {
  const page = await show(browser, 'link-picker');
  // A fresh device has nothing recent: type, so the picker lists results.
  await page.locator('dialog[open]').getByRole('combobox').fill('com');
  await page.locator('dialog[open] [role="option"]').first().waitFor();
  expectC22(await rowShapes(page.locator('dialog[open] [role="option"]')), 'Link picker');
  await page.context().close();
});

test('a11y-ux-2: at 200% text a link picker row shows its title through the day number (it drops under the label)', async ({
  browser,
}) => {
  const page = await show(browser, 'link-picker');
  await textAt200(page);
  await page.locator('dialog[open]').getByRole('combobox').fill('2026-12');
  const options = page.locator('dialog[open] [role="option"]');
  await options.first().waitFor();
  await settle(page);
  const rows = await options.evaluateAll((els) =>
    els.map((el) => {
      const title = el.querySelector<HTMLElement>('[data-row-title]');
      const label = el.querySelector<HTMLElement>('[data-row-label]');
      if (!title || !label) throw new Error('row parts missing');
      const t = title.getBoundingClientRect();
      const l = label.getBoundingClientRect();
      const text = title.textContent ?? '';
      // The distinguishing prefix of a journal title: up to and including the
      // day number ("December, 12" of "December, 12 2026 (Sat)").
      const day = /^\D*?(\d+)/u.exec(text);
      let prefixWidth = Number.NaN;
      if (day) {
        // A Range over the title's text from 0 to the end of the day digits.
        const range = document.createRange();
        const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
        let left = day[0].length;
        let first: Node | null = null;
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          first ??= n;
          const len = n.textContent?.length ?? 0;
          if (left <= len) {
            range.setStart(first, 0);
            range.setEnd(n, left);
            break;
          }
          left -= len;
        }
        prefixWidth = range.getBoundingClientRect().width;
      }
      return {
        text,
        day: day?.[1] ?? null,
        prefixWidth,
        clientWidth: title.clientWidth,
        em: Number.parseFloat(getComputedStyle(title).fontSize),
        complete: title.scrollWidth <= title.clientWidth + 1,
        wrapped: t.left < l.right && t.top >= l.bottom - 1,
      };
    }),
  );
  // At least two journal days with different day numbers: the day is what
  // tells otherwise alike titles apart.
  const days = new Set(rows.map((r) => r.day).filter((d) => d !== null));
  expect(days.size, JSON.stringify(rows)).toBeGreaterThanOrEqual(2);
  for (const r of rows) {
    if (r.complete) continue;
    // Truncated: it must have dropped under the label to get the row's full
    // width, and still show its day number clear of the ellipsis (~1em).
    expect(r.wrapped, r.text).toBe(true);
    expect(r.day, r.text).not.toBeNull();
    expect(r.prefixWidth, JSON.stringify(r)).toBeLessThanOrEqual(r.clientWidth - r.em);
  }
  await page.context().close();
});

const family = (f: string) => (f.split(',')[0] ?? '').replace(/"/g, '').trim();

test('C13: the empty day is left aligned with no card: 30px icon, Literata 23/600 title, no description, pill buttons', async ({
  browser,
}) => {
  // A day with no journal file (the fixtures have none on Dec 13).
  const page = await show(browser, 'today', { clock: new Date(2026, 11, 13, 9, 30) });
  const state = page.locator('[data-empty-state]');
  await expect(state).toHaveCount(1);
  const got = await state.evaluate((el) => {
    const s = getComputedStyle(el);
    const icon = el.querySelector(':scope > svg');
    const title = el.querySelector(':scope > p');
    const actions = title?.nextElementSibling;
    if (!icon || !title || !actions) throw new Error('empty state parts missing');
    const ts = getComputedStyle(title);
    return {
      align: s.textAlign,
      bg: s.backgroundColor,
      radius: s.borderTopLeftRadius,
      left: el.getBoundingClientRect().left,
      docWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      iconSize: [icon.getBoundingClientRect().width, icon.getBoundingClientRect().height],
      iconLeft: icon.getBoundingClientRect().left,
      title: {
        family: ts.fontFamily,
        weight: ts.fontWeight,
        size: ts.fontSize,
        align: ts.textAlign,
      },
      // The title is followed directly by the actions (no first-line description).
      paragraphs: el.querySelectorAll('p').length,
      codes: el.querySelectorAll('code').length,
      actionsHasButtons: actions.querySelectorAll('button').length,
      text: el.textContent ?? '',
      buttons: [...el.querySelectorAll('button')].map((b) => ({
        radius: getComputedStyle(b).borderTopLeftRadius,
        width: b.getBoundingClientRect().width,
        height: b.getBoundingClientRect().height,
        left: b.getBoundingClientRect().left,
      })),
    };
  });
  expect(got.align).toBe('left');
  // No card: a fully transparent background (alpha 0), not --sunken.
  expect(got.bg).toMatch(/, 0\)$/u);
  expect(got.bg).not.toBe(await token(page, '--sunken', 'color'));
  expect(got.radius).toBe('0px');
  expect(got.iconSize).toEqual([30, 30]);
  expect(got.iconLeft).toBeCloseTo(got.left, 0);
  expect(family(got.title.family)).toBe('Literata');
  expect(got.title.weight).toBe('600');
  expect(got.title.size).toBe('23px');
  expect(got.paragraphs).toBe(1);
  expect(got.codes).toBe(0);
  expect(got.actionsHasButtons).toBe(2);
  expect(got.text).not.toMatch(/first line|journal\//u);
  const pill = await token(page, '--radius-pill', 'radius');
  expect(got.buttons.map((b) => b.radius)).toEqual([pill, pill]);
  for (const b of got.buttons) {
    expect(b.height).toBeGreaterThanOrEqual(43.5);
    expect(b.width).toBeGreaterThanOrEqual(43.5);
    expect(b.height).toBeLessThanOrEqual(48);
  }
  // The first action starts at the state's left edge (not centred).
  expect(got.buttons[0]?.left).toBeCloseTo(got.left, 0);
  expect(got.docWidth, 'no horizontal scroll at 390px').toBeLessThanOrEqual(got.viewport);
  await page.context().close();
});

test('C24: Find no-match is left aligned; Search full text (secondary) then Create note (primary), full-width pills', async ({
  browser,
}) => {
  const page = await show(browser, 'find');
  await page.getByRole('searchbox').fill('zzqx nothing');
  const state = page.locator('#main [data-empty-state]');
  await state.getByRole('button', { name: /^Create note/u }).waitFor();
  await expect(state).toContainText('Try the full text, or make it a note.');
  const got = await state.evaluate((el) => {
    const s = getComputedStyle(el);
    const title = el.querySelector(':scope > p');
    if (!title) throw new Error('no title');
    const ts = getComputedStyle(title);
    return {
      align: s.textAlign,
      bg: s.backgroundColor,
      width: el.getBoundingClientRect().width,
      title: { family: ts.fontFamily, weight: ts.fontWeight, size: parseFloat(ts.fontSize) },
      buttons: [...el.querySelectorAll('button')].map((b) => ({
        text: b.textContent ?? '',
        bg: getComputedStyle(b).backgroundColor,
        radius: getComputedStyle(b).borderTopLeftRadius,
        width: b.getBoundingClientRect().width,
        height: b.getBoundingClientRect().height,
      })),
    };
  });
  expect(got.align).toBe('left');
  expect(got.bg).toMatch(/, 0\)$/u);
  expect(family(got.title.family)).toBe('Literata');
  expect(got.title.weight).toBe('600');
  expect(got.title.size).toBeGreaterThanOrEqual(22);
  expect(got.buttons.map((b) => b.text)).toEqual([
    'Search full text for “zzqx nothing”',
    'Create note “zzqx nothing”',
  ]);
  const [search, create] = got.buttons;
  expect(create?.bg, 'Create note is primary').toBe(await token(page, '--accent', 'color'));
  expect(search?.bg, 'Search full text is secondary').toBe(await token(page, '--raised', 'color'));
  const pill = await token(page, '--radius-pill', 'radius');
  for (const b of got.buttons) {
    expect(b.radius, b.text).toBe(pill);
    expect(b.width, b.text).toBeCloseTo(got.width, 0);
    expect(b.height, b.text).toBeGreaterThanOrEqual(43.5);
    expect(b.width, b.text).toBeGreaterThanOrEqual(43.5);
  }
  await page.context().close();
});

for (const { width, big } of [
  { width: 390, big: true },
  { width: 320, big: false },
]) {
  test(`overflow-1: an unbroken query wraps in Find's no-match at ${width}px${big ? ' with 200% text' : ''}`, async ({
    browser,
  }) => {
    const page = await show(browser, 'find', { width });
    if (big) await textAt200(page);
    const query = 'abcdefghijklmnopqrstuvwxyzabcd';
    await page.getByRole('searchbox').fill(query);
    const state = page.locator('#main [data-empty-state]');
    await state.getByRole('button', { name: /^Create note/u }).waitFor();
    await settle(page);
    const got = await state.evaluate((el) => {
      const message = el.querySelector(':scope > p');
      if (!message) throw new Error('no message');
      return {
        docWidth: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
        messageRight: message.getBoundingClientRect().right,
        stateRight: el.getBoundingClientRect().right,
        buttons: [...el.querySelectorAll('button')].map((b) => ({
          text: b.textContent ?? '',
          scroll: b.scrollWidth,
          client: b.clientWidth,
        })),
      };
    });
    expect(got.docWidth, 'no horizontal scroll').toBeLessThanOrEqual(got.viewport);
    expect(got.messageRight, 'message inside the state').toBeLessThanOrEqual(got.stateRight + 0.5);
    expect(got.buttons).toHaveLength(2);
    for (const b of got.buttons) expect(b.scroll, b.text).toBeLessThanOrEqual(b.client + 1);
    await page.context().close();
  });
}

test('C30: a MOC’s Notes heading is Literata 20/600 with the count right-aligned; Add is a quiet accent action', async ({
  browser,
}) => {
  const page = await show(browser, 'read-moc');
  const section = page.locator('[data-moc-entries]');
  const got = await section.evaluate((el) => {
    const h2 = el.querySelector('h2');
    const name = h2?.firstElementChild;
    const count = h2?.querySelector('[data-count]');
    const list = el.querySelector('ul');
    const add = [...el.querySelectorAll('button')].find((b) =>
      (b.textContent ?? '').includes('Add a note to this map'),
    );
    if (!h2 || !name || !count || !list || !add) throw new Error('MOC section parts missing');
    const hs = getComputedStyle(h2);
    const as = getComputedStyle(add);
    return {
      heading: {
        family: hs.fontFamily,
        weight: hs.fontWeight,
        size: hs.fontSize,
        transform: hs.textTransform,
        right: h2.getBoundingClientRect().right,
      },
      name: name.textContent,
      nameRight: name.getBoundingClientRect().right,
      count: count.textContent,
      countLeft: count.getBoundingClientRect().left,
      countRight: count.getBoundingClientRect().right,
      listWidth: list.getBoundingClientRect().width,
      add: {
        bg: as.backgroundColor,
        border: as.borderTopColor,
        color: as.color,
        icon: add.querySelectorAll('svg').length,
        iconPath: add.querySelector('svg path')?.getAttribute('d') ?? '',
        width: add.getBoundingClientRect().width,
        height: add.getBoundingClientRect().height,
      },
    };
  });
  expect(family(got.heading.family)).toBe('Literata');
  expect(got.heading.weight).toBe('600');
  expect(got.heading.size).toBe('20px');
  expect(got.heading.transform).toBe('none');
  expect(got.name).toBe('Notes');
  expect(got.count).toBe('2');
  // The count sits at the heading's right edge, apart from the name.
  expect(got.countRight).toBeCloseTo(got.heading.right, 0);
  expect(got.countLeft).toBeGreaterThan(got.nameRight + 100);
  // Quiet: no fill, no visible border, accent text, a leading icon, not full width.
  expect(got.add.bg).toMatch(/, 0\)$/u);
  expect(got.add.border).toMatch(/, 0\)$/u);
  expect(got.add.color).toBe(await token(page, '--accent', 'color'));
  expect(got.add.icon).toBe(1);
  // The plus glyph: Icon name="new" in src/components/icons.tsx.
  expect(got.add.iconPath).toBe('M12 5v14M5 12h14');
  expect(got.add.width).toBeLessThan(got.listWidth * 0.8);
  expect(got.add.height).toBeGreaterThanOrEqual(44);
  await page.context().close();
});

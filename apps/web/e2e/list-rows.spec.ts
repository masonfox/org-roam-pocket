/**
 * List rows and empty states (conformance batch B2) in a real browser: the
 * COMPUTED styles and boxes of the shared rows, the empty state, Find's
 * no-match and a MOC's Notes section on the built app. One test per finding.
 */
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle, themeInit } from './audit.ts';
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
      const frame = (el.matches('li') ? el.firstElementChild : el) ?? el;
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
    expect(recent.some((r) => r.metaLines === 1)).toBe(true);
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

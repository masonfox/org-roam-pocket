/**
 * Ghost edit / add-under controls on a note's headings (t_a071bf1b): the same
 * ghost icons as the Today rows, pinned to the right edge, never under a title.
 *
 * The note gets headings at three levels, one with a very long title that
 * wraps, by the product's own Add-under flow, then is reloaded. Hit tests run
 * per control: >= 44 by 44 px, every probed pixel of its box hits that control
 * (nothing overlaps it), it clears the title's text, and the two controls of a
 * heading have a real gap.
 *
 * Screenshots (390px; light, sepia, dark) are written to
 * docs/screenshots/note-heading-controls/ only when `NHC_SHOTS=1`.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, layoutProblems, settle, themeInit, type Theme } from './audit.ts';
import { chooseSectionAction, moreActionsFor } from './section-actions-helpers.ts';

const OUT = fileURLToPath(
  new URL('../../../docs/screenshots/note-heading-controls/', import.meta.url),
);
const SHOTS = process.env.NHC_SHOTS === '1';
const PLAIN = 'permanent/compost_basics.org';
const LONG =
  'A very long subtopic title that keeps going well past one line so that it has to wrap onto several lines at phone width without ever running under the pencil and arrow';

let h: AppHarness;
test.beforeAll(async () => {
  h = await startAppHarness();
  if (SHOTS) mkdirSync(OUT, { recursive: true });
});
test.afterAll(async () => {
  await h?.close();
});

async function open(browser: Browser, width: number, theme: Theme) {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    reducedMotion: 'reduce',
    deviceScaleFactor: SHOTS ? 2 : 1,
  });
  await context.addInitScript(...themeInit(theme));
  const page = await context.newPage();
  await page.goto(`${h.base}/#/note/${encodeURIComponent(h.idOfFile(PLAIN))}`);
  await page.locator('[data-note-body]').waitFor();
  await settle(page);
  return page;
}

async function addUnder(page: Page, parent: string, title: string) {
  await chooseSectionAction(page, parent, 'Add under');
  await page.getByRole('textbox', { name: /^Add under/u }).waitFor();
  await page.keyboard.type(title);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('heading', { name: title }).waitFor();
  await settle(page);
}

/** Build levels 1 to 3 plus one long wrapped title (writes to the remote). */
test.beforeAll(async ({ browser }) => {
  const page = await open(browser, 390, 'light');
  await addUnder(page, 'Ratios', 'Worm bin');
  await addUnder(page, 'Worm bin', 'Red wrigglers');
  await addUnder(page, 'Red wrigglers', LONG);
  await page.context().close();
});

interface Probe {
  name: string;
  controls: { label: string; w: number; h: number; hit: boolean[]; right: number }[];
  gap: number;
  textOverlap: boolean;
  rowRight: number;
  lines: number;
}

async function probe(page: Page): Promise<Probe[]> {
  return page.evaluate(() => {
    const out: Probe[] = [];
    for (const row of document.querySelectorAll('[data-note-body] [data-heading-row]')) {
      (row as HTMLElement).scrollIntoView({ block: 'center' });
      const heading = row.querySelector('.org-heading') as HTMLElement;
      const buttons = [...row.querySelectorAll<HTMLElement>('[data-row-action]')];
      const range = document.createRange();
      range.selectNodeContents(heading);
      // Skip the hanging star marker: it sits in the margin, left of the title.
      const textRects = [...range.getClientRects()].filter(
        (r) => r.width > 0 && !(r.right <= heading.getBoundingClientRect().left + 1),
      );
      const rects = buttons.map((b) => b.getBoundingClientRect());
      const controls = buttons.map((b, i) => {
        const r = rects[i] as DOMRect;
        const pts = [
          [r.left + 2, r.top + 2],
          [r.right - 2, r.top + 2],
          [r.left + 2, r.bottom - 2],
          [r.right - 2, r.bottom - 2],
          [r.left + r.width / 2, r.top + r.height / 2],
        ] as const;
        return {
          label: b.getAttribute('aria-label') ?? '',
          w: r.width,
          h: r.height,
          hit: pts.map(([x, y]) => {
            const el = document.elementFromPoint(x, y);
            return el === b || b.contains(el);
          }),
          right: r.right,
        };
      });
      const textOverlap = textRects.some((t) =>
        rects.some(
          (r) => t.left < r.right && t.right > r.left && t.top < r.bottom && t.bottom > r.top,
        ),
      );
      const [a, b] = rects as [DOMRect, DOMRect];
      const lineTops = new Set(textRects.map((t) => Math.round(t.top)));
      out.push({
        name: heading.textContent ?? '',
        controls,
        gap: b.left - a.right,
        textOverlap,
        rowRight: row.getBoundingClientRect().right,
        lines: lineTops.size,
      });
    }
    return out;
  });
}

for (const [width, theme] of [
  [390, 'light'],
  [390, 'sepia'],
  [390, 'dark'],
  [820, 'light'],
] as const) {
  test(`controls: ghost, >=44px, hit cleanly, clear of titles (${width}px ${theme})`, async ({
    browser,
  }) => {
    const page = await open(browser, width, theme);
    // Levels 1 to 3 and the long wrapped title are all there.
    await expect(page.locator('[data-note-body] [data-heading-row]')).toHaveCount(7);
    // Ghost: no pill, no shadow anywhere in the note body.
    await expect(page.locator('[data-icon-button-group]')).toHaveCount(0);
    expect(
      await page
        .locator('[data-note-body] [data-row-actions]')
        .evaluateAll((els) => els.map((e) => getComputedStyle(e).boxShadow)),
    ).toEqual(Array(7).fill('none'));
    const probes = await probe(page);
    expect(probes).toHaveLength(7);
    const long = probes.find((p) => p.name.includes('very long subtopic'));
    expect(long?.lines ?? 0).toBeGreaterThan(width === 390 ? 3 : 1);
    for (const p of probes) {
      expect(p.controls, p.name).toHaveLength(2);
      // The two controls are the pencil and `⋯` (section-actions replaced the
      // old standalone "Add under" button), in that order.
      expect(
        p.controls.map((c) => c.label.split(/[ “]/u)[0]),
        p.name,
      ).toEqual(['Edit', 'More']);
      for (const c of p.controls) {
        expect(c.w, `${p.name} ${c.label} width`).toBeGreaterThanOrEqual(44);
        expect(c.h, `${p.name} ${c.label} height`).toBeGreaterThanOrEqual(44);
        expect(c.hit, `${p.name} ${c.label} hit`).toEqual([true, true, true, true, true]);
      }
      expect(p.gap, `${p.name} gap`).toBeGreaterThanOrEqual(4);
      expect(p.textOverlap, `${p.name} text under controls`).toBe(false);
      // Pinned to the right edge of the row.
      expect(p.rowRight - (p.controls[1] as { right: number }).right, p.name).toBeLessThanOrEqual(
        1,
      );
    }
    expect(await layoutProblems(page)).toEqual([]);
    if (SHOTS && width === 390) {
      await page.screenshot({ path: join(OUT, `${theme}-phone-note.png`), fullPage: true });
    }
    await page.context().close();
  });
}

test('controls: dimmed while another edit is open, labels and behaviour unchanged', async ({
  browser,
}) => {
  const page = await open(browser, 390, 'dark');
  await page.getByRole('button', { name: /^Edit “Ratios/u }).click();
  await page.getByRole('textbox', { name: /^Edit “Ratios/u }).waitFor();
  const columns = page.locator('[data-note-body] [data-row-actions]');
  const states = await columns.evaluateAll((els) => els.map((e) => e.getAttribute('data-dimmed')));
  expect(states.every((s) => s === 'true')).toBe(true);
  await expect(moreActionsFor(page, 'Worm bin')).toBeDisabled();
  if (SHOTS) await page.screenshot({ path: join(OUT, 'dark-phone-note-dimmed.png') });
  await page.context().close();
});

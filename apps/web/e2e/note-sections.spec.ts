/**
 * Pilot T2: the pencil and Add-under on every heading of a note's read view, in
 * a real browser against the real API and a temporary git remote. A plain note
 * (Compost basics) and a map (Sample Garden, whose only heading is Notes).
 *
 * Screenshots (phone 390, iPad 820, desktop 1280; light, sepia, dark) are
 * written to docs/screenshots/t2-note-sections/ only when `T2_SHOTS=1`
 * (regenerate: `T2_SHOTS=1 npx playwright test e2e/note-sections.spec.ts`).
 * The tests that write to the remote run last.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { axeProblems, HEIGHTS, layoutProblems, settle, themeInit, type Theme } from './audit.ts';

const OUT = fileURLToPath(new URL('../../../docs/screenshots/t2-note-sections/', import.meta.url));
const SHOTS = process.env.T2_SHOTS === '1';
const PLAIN = 'permanent/compost_basics.org';
const MAP = 'maps/garden_sample.org';
const WIDTHS = [390, 820, 1280] as const;
const DEVICE = { 390: 'phone', 820: 'ipad', 1280: 'desktop' } as const;

let h: AppHarness;
test.beforeAll(async () => {
  h = await startAppHarness();
  if (SHOTS) mkdirSync(OUT, { recursive: true });
});
test.afterAll(async () => {
  await h?.close();
});

async function open(browser: Browser, file: string, width: number, theme: Theme = 'light') {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    reducedMotion: 'reduce',
    deviceScaleFactor: SHOTS ? 2 : 1,
  });
  await context.addInitScript(...themeInit(theme));
  const page = await context.newPage();
  await page.goto(`${h.base}/#/note/${encodeURIComponent(h.idOfFile(file))}`);
  await page.locator('[data-note-body]').waitFor();
  await settle(page);
  return page;
}

const actions = (page: Page) => page.locator('[data-row-actions]');

for (const width of WIDTHS) {
  test(`T2 layout at ${width}px: a ghost action pair per heading, in view, no overflow`, async ({
    browser,
  }) => {
    for (const [file, headings] of [
      [PLAIN, 4],
      [MAP, 1],
    ] as const) {
      const page = await open(browser, file, width);
      await expect(actions(page)).toHaveCount(headings);
      expect(await layoutProblems(page)).toEqual([]);
      for (const box of await actions(page).evaluateAll((els) =>
        els.map((e) => e.getBoundingClientRect().toJSON() as { left: number; right: number }),
      )) {
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width);
      }
      if (width === 390) {
        const { problems } = await axeProblems(page);
        expect(problems).toEqual([]);
      }
      await page.context().close();
    }
  });
}

test('T2 screenshots', async ({ browser }) => {
  test.skip(!SHOTS, 'screenshots are written on demand (T2_SHOTS=1)');
  for (const theme of ['light', 'sepia', 'dark'] as const) {
    for (const width of WIDTHS) {
      const dev = DEVICE[width];
      // Plain note, controls only.
      let page = await open(browser, PLAIN, width, theme);
      await page.screenshot({ path: join(OUT, `${theme}-${dev}-note.png`) });
      // Plain note, Add-under field open under a nested heading's parent.
      await page.getByRole('button', { name: /^Add under Ratios/u }).click();
      await page.getByRole('textbox', { name: /^Add under/u }).waitFor();
      await page.keyboard.type('Worm bin\nRed wrigglers eat the scraps.');
      await settle(page);
      await page.screenshot({ path: join(OUT, `${theme}-${dev}-note-add-under.png`) });
      await page.context().close();
      // Plain note, pencil open.
      page = await open(browser, PLAIN, width, theme);
      await page.getByRole('button', { name: /^Edit “Ratios/u }).click();
      await page.getByRole('textbox', { name: /^Edit “Ratios/u }).waitFor();
      await settle(page);
      await page.screenshot({ path: join(OUT, `${theme}-${dev}-note-edit.png`) });
      await page.context().close();
      // Map.
      page = await open(browser, MAP, width, theme);
      await page.screenshot({ path: join(OUT, `${theme}-${dev}-moc.png`) });
      await page.getByRole('button', { name: /^Add under Notes/u }).click();
      await page.getByRole('textbox', { name: /^Add under/u }).waitFor();
      await settle(page);
      await page.screenshot({ path: join(OUT, `${theme}-${dev}-moc-add-under.png`) });
      await page.context().close();
    }
    // Offline (phone): both actions of every heading wait, the column dims.
    const page = await open(browser, PLAIN, 390, theme);
    await page.context().setOffline(true);
    await expect(page.getByRole('button', { name: /^Add under Ratios/u })).toBeDisabled();
    await settle(page);
    await page.screenshot({ path: join(OUT, `${theme}-phone-note-offline.png`) });
    await page.context().close();
  }
});

test('T2 plain note: Add under a heading commits one subtopic after its subtree', async ({
  browser,
}) => {
  const before = h.blob(PLAIN) as string;
  const page = await open(browser, PLAIN, 390);
  await page.getByRole('button', { name: /^Add under Ratios/u }).click();
  await page.getByRole('textbox', { name: /^Add under/u }).waitFor();
  await page.keyboard.type('Worm bin\nRed wrigglers eat the scraps.');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('heading', { name: 'Worm bin' }).waitFor();
  await expect(page.locator('[data-section-editor]')).toHaveCount(0);
  await expect.poll(() => h.blob(PLAIN)).not.toBe(before);
  const after = h.blob(PLAIN) as string;
  // Ratios' subtree is its table; the subtopic follows it and "* TODO Turn the pile" stays next.
  expect(after).toContain(
    '| Kitchen scraps| green  |     1 |\n** Worm bin\nRed wrigglers eat the scraps.\n',
  );
  expect(after.replace(/\*\* Worm bin\nRed wrigglers eat the scraps\.\n/u, '')).toBe(before);
  await page.context().close();
});

test('T2 plain note: the pencil edits one section and every other byte stays', async ({
  browser,
}) => {
  const before = h.blob(PLAIN) as string;
  const page = await open(browser, PLAIN, 820);
  await page.getByRole('button', { name: /^Edit “Notes from the book/u }).click();
  await page.getByRole('textbox', { name: /^Edit “Notes from the book/u }).waitFor();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('\nA second line.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('A second line.').waitFor();
  await expect.poll(() => h.blob(PLAIN)).not.toBe(before);
  expect((h.blob(PLAIN) as string).replace('\nA second line.', '')).toBe(before);
  await page.context().close();
});

test('T2 map: the Notes heading takes a subtopic; the ID drawer and entries stay', async ({
  browser,
}) => {
  const before = h.blob(MAP) as string;
  const page = await open(browser, MAP, 1280);
  await page.getByRole('button', { name: /^Add under Notes/u }).click();
  await page.getByRole('textbox', { name: /^Add under/u }).waitFor();
  await page.keyboard.type('Reading list');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('heading', { name: 'Reading list' }).waitFor();
  await expect.poll(() => h.blob(MAP)).not.toBe(before);
  const after = h.blob(MAP) as string;
  expect(after.startsWith(before.replace(/\n+$/u, '\n'))).toBe(true);
  expect(after).toContain('\n** Reading list\n');
  await page.context().close();
});

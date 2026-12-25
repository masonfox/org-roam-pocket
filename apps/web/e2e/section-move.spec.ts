/**
 * Move mode as the eye sees it, on Today and in the note view, in WebKit at an
 * iPhone viewport and in Chromium: the headings on screen change place with
 * every arrow tap, and one tap of Done saves. Both views hold the same
 * invented headings, two of which share a name and are told apart by their
 * child. Nothing here commits except the two tests that say so, and each puts
 * the order back.
 *
 * `MOVE_SHOTS=<dir>` also writes captures (the sheet, move mode before and
 * after two steps; pocket light and Gruvbox Dark) into that directory.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, devices, expect, test, webkit, type Page } from '@playwright/test';
import { BRANCH } from '../../api/test/bare-remote.ts';
import { APPEARANCE_KEY, FAMILY_KEY } from '../src/theme/prepaint.ts';
import { settle } from './audit.ts';
import { startHarness, WEB_ROOT, type Harness } from './harness.ts';
import { chooseSectionAction, moreActionsFor } from './section-actions-helpers.ts';

const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures', 'section-move');
const SHOTS = process.env.MOVE_SHOTS;

let h: Harness;
test.beforeAll(async () => {
  h = await startHarness({ seeds: [FIXTURES] });
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
});
test.afterAll(async () => {
  await h?.close();
});

const ENGINES = [
  ['iPhone WebKit', webkit, devices['iPhone 13']],
  ['Pixel Chromium', chromium, devices['Pixel 7']],
] as const;

const VIEWS = [
  { name: 'Today', file: 'journal/2026-12-18.org', route: () => '/#/today' },
  {
    name: 'Note',
    file: 'permanent/move_order.org',
    route: () => `/#/note/${encodeURIComponent(h.idOf('Move order'))}`,
  },
] as const;

const AT_REST = ['Alpha', 'Same', 'Child one', 'Same', 'Child two', 'Bravo'];

function commits(): number {
  return Number(
    execFileSync('git', ['--git-dir', h.remote.bare, 'rev-list', '--count', BRANCH], {
      encoding: 'utf8',
    }).trim(),
  );
}

/** The headings as they sit on screen, top to bottom (by position, not by DOM order). */
function onScreen(page: Page): Promise<string[]> {
  return page
    .locator('[data-day-body] .org-heading, [data-note-body] .org-heading')
    .evaluateAll((els) =>
      els
        .map((e) => ({
          y: e.getBoundingClientRect().top,
          name: (e.textContent ?? '').replace(/^\*+/u, '').trim(),
        }))
        .sort((a, b) => a.y - b.y)
        .map((e) => e.name),
    );
}

const bar = (page: Page) => page.locator('[data-move-bar]');
const arrow = (page: Page, name: string, dir: 'up' | 'down') =>
  page.getByRole('button', { name: `Move “${name}” ${dir}` });
const done = (page: Page) => bar(page).getByRole('button').last();

/** The moving heading's row is inside the viewport and clear of the move bar. */
async function expectInView(page: Page): Promise<void> {
  const row = await page.locator('[data-move-highlight] [data-heading-row]').first().boundingBox();
  const barBox = await bar(page).boundingBox();
  expect(row, 'highlighted row').not.toBeNull();
  if (!row || !barBox) throw new Error('not on screen');
  expect(row.y).toBeGreaterThanOrEqual(0);
  expect(row.y + row.height).toBeLessThanOrEqual(barBox.y + 1);
}

for (const [label, engine, device] of ENGINES) {
  for (const view of VIEWS) {
    test.describe(`section move (${view.name}, ${label})`, () => {
      async function open(
        opts: { theme?: 'light' | 'dark'; height?: number; holdSaves?: Promise<void> } = {},
      ) {
        const browser = await engine.launch();
        const context = await browser.newContext({
          ...device,
          viewport: { width: 390, height: opts.height ?? 844 },
          reducedMotion: 'reduce',
          // The held save below has to pass through the page, not the worker.
          serviceWorkers: 'block',
        });
        if (opts.theme) {
          await context.addInitScript(
            (pairs) => {
              for (const [k, v] of pairs) window.localStorage.setItem(k, v);
            },
            [
              [APPEARANCE_KEY, opts.theme],
              [FAMILY_KEY, opts.theme === 'dark' ? 'gruvbox' : 'pocket'],
            ] as [string, string][],
          );
        }
        await context.clock.setFixedTime(new Date('2026-12-18T09:00:00'));
        const page = await context.newPage();
        page.setDefaultTimeout(20_000);
        const saves: string[] = [];
        page.on('request', (r) => {
          if (r.method() === 'POST' && r.url().endsWith('/save')) saves.push(r.url());
        });
        if (opts.holdSaves) {
          const held = opts.holdSaves;
          await page.route('**/save', async (route) => {
            await held;
            await route.continue();
          });
        }
        await page.goto(`${h.base}${view.route()}`);
        await page.getByRole('heading', { name: 'Alpha' }).waitFor();
        await settle(page);
        return { browser, page, saves };
      }

      test('each arrow tap moves the heading and its subtree on screen; Cancel puts it back', async () => {
        const before = h.blob(view.file);
        const count = commits();
        const { browser, page, saves } = await open();
        expect(await onScreen(page)).toEqual(AT_REST);

        await chooseSectionAction(page, 'Bravo', /^Move$/u);
        await expect(bar(page)).toBeVisible();
        // Move mode alone moves nothing.
        expect(await onScreen(page)).toEqual(AT_REST);

        await arrow(page, 'Bravo', 'up').tap();
        expect(await onScreen(page)).toEqual([
          'Alpha',
          'Same',
          'Child one',
          'Bravo',
          'Same',
          'Child two',
        ]);
        await arrow(page, 'Bravo', 'up').tap();
        expect(await onScreen(page)).toEqual([
          'Alpha',
          'Bravo',
          'Same',
          'Child one',
          'Same',
          'Child two',
        ]);
        await expect(page.locator('[data-move-highlight]')).toHaveText(/Bravo/u);

        await bar(page).getByRole('button', { name: 'Cancel' }).tap();
        await expect(bar(page)).toHaveCount(0);
        expect(await onScreen(page)).toEqual(AT_REST);
        expect(saves).toHaveLength(0);
        expect(commits()).toBe(count);
        expect(h.blob(view.file)).toBe(before);
        await browser.close();
      });

      test('by keyboard: the order follows each Alt+Up, and focus follows the row', async () => {
        const { browser, page } = await open();
        await page.getByRole('button', { name: 'Edit “Bravo”' }).focus();
        await page.keyboard.press('Alt+ArrowUp');
        expect(await onScreen(page)).toEqual([
          'Alpha',
          'Same',
          'Child one',
          'Bravo',
          'Same',
          'Child two',
        ]);
        await page.keyboard.press('Alt+ArrowUp');
        expect(await onScreen(page)).toEqual([
          'Alpha',
          'Bravo',
          'Same',
          'Child one',
          'Same',
          'Child two',
        ]);
        await expect(arrow(page, 'Bravo', 'up')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(bar(page)).toHaveCount(0);
        expect(await onScreen(page)).toEqual(AT_REST);
        await expect(page.getByRole('button', { name: 'Edit “Bravo”' })).toBeFocused();
        await browser.close();
      });

      test('two headings with one name: the chosen one moves, with its own child', async () => {
        const { browser, page } = await open();
        await moreActionsFor(page, 'Same').nth(1).click();
        await page.getByRole('button', { name: /^Move$/u }).click();
        await expect(page.locator('[data-move-highlight]').first()).toContainText('Child two');
        await arrow(page, 'Same', 'up').tap();
        expect(await onScreen(page)).toEqual([
          'Alpha',
          'Same',
          'Child two',
          'Same',
          'Child one',
          'Bravo',
        ]);
        const moving = page.locator('[data-move-highlight]').first();
        await expect(moving).toContainText('Child two');
        await expect(moving).not.toContainText('Child one');
        await browser.close();
      });

      test('the moving heading stays in view on a short screen', async () => {
        const { browser, page } = await open({ height: 480 });
        await chooseSectionAction(page, 'Alpha', /^Move$/u);
        for (let i = 0; i < 3; i++) {
          await arrow(page, 'Alpha', 'down').tap();
          await expectInView(page);
        }
        await browser.close();
      });

      test('a heading with no siblings: Move is disabled and says why', async () => {
        const { browser, page } = await open();
        await moreActionsFor(page, 'Child one').click();
        await expect(page.getByRole('button', { name: /^Move$/u })).toBeDisabled();
        await expect(page.getByText('Only heading under “Same”')).toBeVisible();
        await browser.close();
      });

      test('one tap of Done saves once and shows it is saving, however slow the save', async () => {
        const original = h.blob(view.file);
        const count = commits();
        let release: () => void = () => undefined;
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        const { browser, page, saves } = await open({ holdSaves: held });
        await chooseSectionAction(page, 'Bravo', /^Move$/u);
        await arrow(page, 'Bravo', 'up').tap();
        const moved = await onScreen(page);

        await done(page).tap();
        await expect(done(page)).toHaveText('Saving…');
        await expect(done(page)).toBeDisabled();
        await expect(bar(page).getByRole('status')).toHaveText('Saving…');
        await expect(arrow(page, 'Bravo', 'up')).toBeDisabled();
        // Escape cannot cancel a save that is already out.
        await page.keyboard.press('Escape');
        await expect(bar(page)).toBeVisible();
        expect(await onScreen(page)).toEqual(moved);

        release();
        await expect(bar(page)).toHaveCount(0);
        // The old order never comes back, not even as move mode ends.
        expect(await onScreen(page)).toEqual(moved);
        expect(saves).toHaveLength(1);
        expect(commits()).toBe(count + 1);
        expect(h.blob(view.file)).not.toBe(original);
        await expect(page.getByRole('button', { name: 'Edit “Bravo”' })).toBeEnabled();

        // Put it back for the tests that follow.
        await chooseSectionAction(page, 'Bravo', /^Move$/u);
        await arrow(page, 'Bravo', 'down').tap();
        await done(page).tap();
        await expect(bar(page)).toHaveCount(0);
        expect(h.blob(view.file)).toBe(original);
        await browser.close();
      });

      test('a step up and a step down write nothing', async () => {
        const count = commits();
        const { browser, page, saves } = await open();
        await chooseSectionAction(page, 'Bravo', /^Move$/u);
        await arrow(page, 'Bravo', 'up').tap();
        await arrow(page, 'Bravo', 'down').tap();
        await done(page).tap();
        await expect(bar(page)).toHaveCount(0);
        expect(saves).toHaveLength(0);
        expect(commits()).toBe(count);
        await browser.close();
      });

      if (view.name === 'Today') {
        // The move bar has the bottom of a phone screen: Quick Add is out of
        // sight and out of reach until move mode ends, and keeps its text.
        test('Quick Add is hidden while a heading moves, and comes back with its text', async () => {
          const original = h.blob(view.file);
          const { browser, page } = await open();
          const dock = page.locator('[data-composer-dock]');
          const field = dock.locator('textarea');
          const text = 'Unsent entry\nwith a second line\nand a third';
          const focusTakes = () =>
            field.evaluate((el: HTMLTextAreaElement) => {
              el.focus();
              const took = document.activeElement === el;
              el.blur();
              return took;
            });
          const expectBack = async () => {
            await expect(bar(page)).toHaveCount(0);
            await expect(dock).toBeVisible();
            await expect(field).toHaveValue(text);
            await field.tap();
            await expect(field).toBeFocused();
            await field.blur();
          };
          await field.fill(text);
          await field.blur();

          await chooseSectionAction(page, 'Bravo', /^Move$/u);
          await expect(bar(page)).toBeVisible();
          await expect(dock).toBeHidden();
          expect(await focusTakes()).toBe(false);
          await bar(page).getByRole('button', { name: 'Cancel' }).tap();
          await expectBack();

          await chooseSectionAction(page, 'Bravo', /^Move$/u);
          await arrow(page, 'Bravo', 'up').tap();
          await expect(dock).toBeHidden();
          await done(page).tap();
          await expectBack();

          // Put the order back for the tests that follow.
          await chooseSectionAction(page, 'Bravo', /^Move$/u);
          await arrow(page, 'Bravo', 'down').tap();
          await done(page).tap();
          await expect(bar(page)).toHaveCount(0);
          expect(h.blob(view.file)).toBe(original);
          await browser.close();
        });
      }

      for (const theme of ['light', 'dark'] as const) {
        test(`captures (${theme})`, async () => {
          test.skip(!SHOTS || label !== 'iPhone WebKit', 'only with MOVE_SHOTS, WebKit');
          const { browser, page } = await open({ theme });
          const shot = (step: string) =>
            page.screenshot({
              path: join(SHOTS ?? '', `${view.name.toLowerCase()}-${theme}-${step}.png`),
            });
          await moreActionsFor(page, 'Bravo').tap();
          await page.getByRole('dialog').waitFor();
          await shot('1-sheet');
          await page.getByRole('button', { name: /^Move$/u }).tap();
          await expect(bar(page)).toBeVisible();
          await shot('2-move-mode');
          await arrow(page, 'Bravo', 'up').tap();
          await arrow(page, 'Bravo', 'up').tap();
          await shot('3-after-two-steps');
          await browser.close();
        });
      }
    });
  }
}

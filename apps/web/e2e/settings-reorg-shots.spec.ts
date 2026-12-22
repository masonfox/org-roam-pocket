/**
 * Before and after captures for the Settings reorganisation (OpenSpec
 * `settings-reorg`): Settings at 390px and 1280px in Light and Dark, in the
 * states the change names. Skipped unless `ORP_SHOTS_DIR` is set:
 *
 *   ORP_SHOTS_DIR=$PWD/../../docs/screenshots/settings-reorg/l1/after \
 *     npx playwright test settings-reorg-shots
 *
 * The same file captures the "before" build (main). It also writes
 * `appearance.json`: the Appearance section's height and tile rows. `/api/sync`
 * is stubbed only for the writes-disabled, long-error and loading states.
 * Harness captures with invented titles, not device captures.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle, textAt200 } from './audit.ts';
import { APPEARANCE_KEY, FAMILY_KEY } from '../src/theme/prepaint.ts';

const DIR = process.env.ORP_SHOTS_DIR;
test.skip(!DIR, 'set ORP_SHOTS_DIR to capture the Settings screenshots');

/** Exactly 40 characters, the sidebar title's limit. */
const LONG_TITLE = 'Garden Notes for the Allotment and Shed!';
const LONG_ERROR =
  'The remote refused the push: the branch moved on while this device was writing. Pull again, then retry; nothing on this device was lost.';

let h: AppHarness;
const metrics: Record<string, unknown> = {};

test.beforeAll(async () => {
  if (!DIR) return;
  h = await startAppHarness();
  mkdirSync(DIR, { recursive: true });
});
test.afterAll(async () => {
  if (DIR) writeFileSync(join(DIR, 'appearance.json'), `${JSON.stringify(metrics, null, 2)}\n`);
  await h?.close();
});

interface State {
  name: string;
  family?: string;
  big?: boolean;
  title?: string;
  sync?: 'writes-disabled' | 'loading';
  offline?: boolean;
}

const STATES: State[] = [
  { name: 'default' },
  { name: 'sepia', family: 'sepia' },
  { name: 'modus', family: 'modus' },
  { name: 'text200', big: true },
  { name: 'long-values-writes-disabled', title: LONG_TITLE, sync: 'writes-disabled' },
  { name: 'loading', sync: 'loading' },
  { name: 'offline', title: LONG_TITLE, offline: true },
];

async function setServerTitle(title: string | null): Promise<void> {
  const res = await fetch(`${h.base}/api/settings`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sidebarTitle: title }),
  });
  expect(res.ok).toBe(true);
}

async function stubSync(page: Page, kind: NonNullable<State['sync']>): Promise<void> {
  // Read once up front; the page's own requests are answered from it.
  const body = (await (await fetch(`${h.base}/api/sync`)).json()) as Record<string, unknown>;
  await page.route('**/api/sync', async (route) => {
    // "loading": the answer never comes, so the details stay dashes.
    if (kind === 'loading') return;
    await route.fulfill({
      json: {
        ...body,
        lastError: { cause: 'rejected', message: LONG_ERROR, at: '2026-12-21T13:35:00Z' },
        writes: {
          enabled: false,
          reason: 'no-key',
          message: 'Writes disabled: no deploy key is set up.',
        },
      },
    });
  });
}

async function shoot(
  page: Page,
  width: number,
  name: string,
  appearance: 'light' | 'dark',
): Promise<void> {
  await settle(page);
  const slug = `settings-${width}-${appearance}-${name}`;
  // The window scrolls: a full page shows the whole screen (the tab bar stays at the first fold).
  await page.screenshot({ path: join(DIR ?? '.', `${slug}.png`), fullPage: true, scale: 'css' });
  metrics[slug] = await page.evaluate(() => {
    const group = document.querySelector('[role="radiogroup"]');
    const section = group?.closest('section');
    const tiles = Array.from(group?.querySelectorAll('label') ?? []).map((l) =>
      l.getBoundingClientRect(),
    );
    const rows = new Set(tiles.map((t) => Math.round(t.top)));
    return {
      sectionHeight: Math.round(section?.getBoundingClientRect().height ?? 0),
      tileRows: rows.size,
      tilesPerRow: tiles.filter((t) => Math.round(t.top) === Math.min(...rows)).length,
      tileWidth: Math.round(tiles[0]?.width ?? 0),
      tileHeights: [...new Set(tiles.map((t) => Math.round(t.height)))],
    };
  });
}

for (const width of [390, 1280]) {
  for (const appearance of ['light', 'dark'] as const) {
    for (const state of STATES) {
      test(`Settings ${width}px ${appearance} ${state.name}`, async ({ browser }) => {
        await setServerTitle(state.title ?? null);
        const context = await browser.newContext({
          viewport: { width, height: HEIGHTS[width] ?? 800 },
          deviceScaleFactor: width < 1024 ? 2 : 1,
          reducedMotion: 'reduce',
          colorScheme: 'light',
          serviceWorkers: 'block',
        });
        await context.addInitScript(
          (entries) => {
            for (const [k, v] of entries) localStorage.setItem(k, v);
          },
          [
            [APPEARANCE_KEY, appearance],
            [FAMILY_KEY, state.family ?? 'pocket'],
          ] as [string, string][],
        );
        const page = await context.newPage();
        if (state.sync) await stubSync(page, state.sync);
        await page.goto(`${h.base}/#/settings`);
        await page.getByRole('radiogroup', { name: 'Theme' }).waitFor();
        if (state.title) await expect(page.locator(`input[value="${state.title}"]`)).toBeAttached();
        if (state.sync === 'writes-disabled') {
          await expect(page.getByText('Writes disabled: no deploy key is set up.')).toBeVisible();
        }
        if (state.offline) {
          await context.setOffline(true);
          await expect(page.getByText(/Connect to change/u)).toBeVisible();
        }
        if (state.big) await textAt200(page);
        await shoot(page, width, state.name, appearance);
        await context.close();
      });
    }
  }
}

// Not synced is a real state on the temporary remote, so it runs last.
test.describe('not synced', () => {
  test.beforeAll(async () => {
    if (DIR) await h.refuseAndSave();
  });
  for (const width of [390, 1280]) {
    for (const appearance of ['light', 'dark'] as const) {
      test(`Settings ${width}px ${appearance} not-synced`, async ({ browser }) => {
        await setServerTitle(null);
        const context = await browser.newContext({
          viewport: { width, height: HEIGHTS[width] ?? 800 },
          deviceScaleFactor: width < 1024 ? 2 : 1,
          reducedMotion: 'reduce',
          colorScheme: appearance,
          serviceWorkers: 'block',
        });
        const page = await context.newPage();
        await page.goto(`${h.base}/#/settings`);
        await page.getByRole('radiogroup', { name: 'Theme' }).waitFor();
        await expect(page.locator('[data-status="not-synced"]:visible').first()).toBeVisible();
        await shoot(page, width, 'not-synced', appearance);
        await context.close();
      });
    }
  }
});

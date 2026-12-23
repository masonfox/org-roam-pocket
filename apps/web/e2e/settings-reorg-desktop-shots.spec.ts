/**
 * Captures for the Settings desktop page (OpenSpec `settings-reorg`, L3):
 * 1280px in Light and Dark in every state the change names, and the 390px root
 * (which this layer leaves alone). Skipped unless `ORP_SHOTS_DIR` is set; run
 * on the parent layer's build for `before`, on this one for `after`:
 *
 *   ORP_SHOTS_DIR=$PWD/../../docs/screenshots/settings-reorg/l3/after \
 *     npx playwright test settings-reorg-desktop-shots
 *
 * It also writes `heights.json`: each capture's page size and theme tile rows.
 * `/api/sync` is stubbed only for the writes-disabled, long-error and loading
 * states. Harness captures with invented titles, not device captures.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle, textAt200 } from './audit.ts';
import { APPEARANCE_KEY, FAMILY_KEY } from '../src/theme/prepaint.ts';

const DIR = process.env.ORP_SHOTS_DIR;
test.skip(!DIR, 'set ORP_SHOTS_DIR to capture the Settings screenshots');

/** Exactly 40 characters, the sidebar title's limit. */
const LONG_TITLE = 'Garden Notes for the Allotment and Shed!';
const LONG_ERROR =
  'The remote refused the push: the branch moved on while this device was writing. Pull again, then retry; nothing on this device was lost.';

interface State {
  name: string;
  widths: number[];
  family?: string;
  /** Only in this appearance (default: both). */
  only?: 'dark';
  big?: boolean;
  title?: string;
  sync?: 'long-error' | 'loading';
  offline?: boolean;
}

const STATES: State[] = [
  { name: 'default', widths: [1280, 390] },
  { name: 'sepia-in-dark', widths: [1280], family: 'sepia', only: 'dark' },
  { name: 'text200', widths: [1280, 390], big: true },
  { name: 'long-values-writes-disabled', widths: [1280], title: LONG_TITLE, sync: 'long-error' },
  { name: 'loading', widths: [1280], sync: 'loading' },
  { name: 'offline', widths: [1280], title: LONG_TITLE, offline: true },
];

let h: AppHarness;
const sizes: Record<string, unknown> = {};

test.beforeAll(async () => {
  if (!DIR) return;
  h = await startAppHarness();
  mkdirSync(DIR, { recursive: true });
});
test.afterAll(async () => {
  if (DIR) {
    // A failed test restarts the worker: keep what earlier ones measured.
    const file = join(DIR, 'heights.json');
    const before = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as object) : {};
    writeFileSync(file, `${JSON.stringify({ ...before, ...sizes }, null, 2)}\n`);
  }
  await h?.close();
});

async function setServerTitle(title: string | null): Promise<void> {
  const res = await fetch(`${h.base}/api/settings`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sidebarTitle: title }),
  });
  expect(res.ok).toBe(true);
}

async function stubSync(page: Page, kind: NonNullable<State['sync']>): Promise<void> {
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

async function newPage(
  browser: Browser,
  width: number,
  appearance: 'light' | 'dark',
  family = 'pocket',
): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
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
      [FAMILY_KEY, family],
    ] as [string, string][],
  );
  return context.newPage();
}

/** Settings is up: the theme picker on a desktop (and the old page), the card on a phone. */
async function ready(page: Page): Promise<void> {
  await page
    .getByRole('radiogroup', { name: 'Theme' })
    .or(page.locator('[data-status-card]'))
    .waitFor();
}

async function shoot(page: Page, width: number, appearance: string, state: string): Promise<void> {
  await settle(page);
  const slug = `settings-${width}-${appearance}-${state}`;
  sizes[slug] = await page.evaluate(() => {
    const tiles = Array.from(document.querySelectorAll('[role="radiogroup"] label'), (l) =>
      Math.round(l.getBoundingClientRect().top),
    );
    return {
      scrollHeight: document.documentElement.scrollHeight,
      scrollWidth: document.documentElement.scrollWidth,
      tileRows: new Set(tiles).size,
    };
  });
  await page.screenshot({ path: join(DIR ?? '.', `${slug}.png`), fullPage: true, scale: 'css' });
}

for (const appearance of ['light', 'dark'] as const) {
  for (const state of STATES) {
    if (state.only && state.only !== appearance) continue;
    for (const width of state.widths) {
      test(`${width} ${appearance} ${state.name}`, async ({ browser }) => {
        await setServerTitle(state.title ?? null);
        const page = await newPage(browser, width, appearance, state.family);
        if (state.sync) await stubSync(page, state.sync);
        await page.goto(`${h.base}/#/settings`);
        await ready(page);
        if (state.sync === 'long-error') {
          await expect(
            page.getByText('Writes disabled: no deploy key is set up.').first(),
          ).toBeVisible();
        } else if (state.sync !== 'loading') {
          await expect(page.getByText(/^Last (pull|synced)/u).first()).toBeVisible();
        }
        if (state.title && width >= 1024) {
          await expect(page.locator(`input[value="${state.title}"]`)).toBeAttached();
        }
        if (state.offline) {
          await page.context().setOffline(true);
          await expect(page.getByText(/Connect to change/u)).toBeVisible();
        }
        if (state.big) await textAt200(page);
        await shoot(page, width, appearance, state.name);
        await page.context().close();
      });
    }
  }
}

// Queued, conflict and not synced are real states, so they run last: each
// changes the device or the temporary remote.
test.describe('queued, conflict, not synced', () => {
  for (const appearance of ['light', 'dark'] as const) {
    test(`queued ${appearance}`, async ({ browser }) => {
      await setServerTitle(null);
      const page = await newPage(browser, 1280, appearance);
      await page.goto(`${h.base}/#/today`);
      const field = page.getByRole('textbox', { name: /^New topic for /u });
      await field.waitFor();
      await page.context().setOffline(true);
      await field.fill('Seed order');
      await page.getByRole('button', { name: 'Add to today' }).click();
      await page.locator('[data-queued]').first().waitFor();
      await page
        .getByRole('navigation', { name: 'Primary' })
        .getByRole('link', { name: 'Settings' })
        .click();
      await ready(page);
      await expect(page.locator('[data-status="queued"]:visible').first()).toBeVisible();
      await shoot(page, 1280, appearance, 'queued');
      await page.context().close();
    });
  }

  let conflictId = '';
  for (const kind of ['conflict', 'not-synced'] as const) {
    test.describe(kind, () => {
      test.beforeAll(async () => {
        if (!DIR) return;
        if (kind === 'conflict') conflictId = await h.makeConflict();
        else {
          await h.dropConflict(conflictId);
          await h.refuseAndSave();
        }
      });
      for (const appearance of ['light', 'dark'] as const) {
        test(`${appearance} ${kind}`, async ({ browser }) => {
          const page = await newPage(browser, 1280, appearance);
          await page.goto(`${h.base}/#/settings`);
          await ready(page);
          await expect(page.locator(`[data-status="${kind}"]:visible`).first()).toBeVisible();
          await shoot(page, 1280, appearance, kind);
          await page.context().close();
        });
      }
    });
  }
});

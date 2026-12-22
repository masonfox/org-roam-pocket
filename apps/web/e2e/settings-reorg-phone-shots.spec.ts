/**
 * Captures for the Settings phone root and sub-screens (OpenSpec
 * `settings-reorg`, L2): 390px, Light and Dark, in the states the change
 * names. Skipped unless `ORP_SHOTS_DIR` is set:
 *
 *   ORP_SHOTS_DIR=$PWD/../../docs/screenshots/settings-reorg/l2 \\
 *     npx playwright test settings-reorg-phone-shots
 *
 * It also writes `heights.json`: the page's scroll height in each capture.
 * With `ORP_SHOTS_BEFORE=1` (run on the base build) it captures only the old
 * one-page Settings. `/api/sync` is stubbed only for the writes-disabled,
 * long-error and loading states. Harness captures with invented titles, not
 * device captures.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { settle, textAt200 } from './audit.ts';
import { APPEARANCE_KEY, FAMILY_KEY } from '../src/theme/prepaint.ts';

const DIR = process.env.ORP_SHOTS_DIR;
const BEFORE = !!process.env.ORP_SHOTS_BEFORE;
test.skip(!DIR, 'set ORP_SHOTS_DIR to capture the Settings screenshots');

/** Exactly 40 characters, the sidebar title's limit. */
const LONG_TITLE = 'Garden Notes for the Allotment and Shed!';
const LONG_ERROR =
  'The remote refused the push: the branch moved on while this device was writing. Pull again, then retry; nothing on this device was lost.';

type View = 'root' | 'appearance' | 'sidebar' | 'sync' | 'offline';

interface State {
  name: string;
  views: View[];
  family?: string;
  /** Only in this appearance (default: both). */
  only?: 'dark';
  big?: boolean;
  title?: string;
  sync?: 'long-error' | 'loading';
  offline?: boolean;
}

const STATES: State[] = [
  { name: 'default', views: ['root', 'appearance', 'sidebar', 'sync', 'offline'] },
  { name: 'sepia-in-dark', views: ['root', 'appearance'], family: 'sepia', only: 'dark' },
  { name: 'text200', views: ['root', 'appearance', 'sidebar', 'sync', 'offline'], big: true },
  {
    name: 'long-values-writes-disabled',
    views: ['root', 'sidebar', 'sync'],
    title: LONG_TITLE,
    sync: 'long-error',
  },
  { name: 'loading', views: ['root', 'sync'], sync: 'loading' },
  { name: 'offline', views: ['root', 'sidebar', 'sync'], title: LONG_TITLE, offline: true },
];

let h: AppHarness;
const heights: Record<string, number> = {};

test.beforeAll(async () => {
  if (!DIR) return;
  h = await startAppHarness();
  mkdirSync(DIR, { recursive: true });
});
test.afterAll(async () => {
  if (DIR) {
    // A failed test restarts the worker: keep what earlier ones measured.
    const file = join(DIR, 'heights.json');
    const before = existsSync(file)
      ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, number>)
      : {};
    writeFileSync(file, `${JSON.stringify({ ...before, ...heights }, null, 2)}\n`);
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
  appearance: 'light' | 'dark',
  family = 'pocket',
): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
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

async function ready(page: Page, view: View): Promise<void> {
  if (BEFORE) return void (await page.getByRole('radiogroup', { name: 'Theme' }).waitFor());
  const shown = {
    root: page.locator('[data-status-card]'),
    appearance: page.getByRole('radiogroup', { name: 'Theme' }),
    sidebar: page.getByRole('textbox', { name: 'Sidebar title' }),
    sync: page.getByText('Last pull', { exact: true }),
    offline: page.locator('[data-persistence]'),
  };
  await shown[view].waitFor();
}

async function shoot(page: Page, view: View, state: string, appearance: string): Promise<void> {
  await settle(page);
  const slug = `${BEFORE ? 'before' : view}-390-${appearance}-${state}`;
  heights[slug] = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.screenshot({ path: join(DIR ?? '.', `${slug}.png`), fullPage: true, scale: 'css' });
}

for (const appearance of ['light', 'dark'] as const) {
  for (const state of STATES) {
    if (state.only && state.only !== appearance) continue;
    for (const view of BEFORE ? (['root'] as const) : state.views) {
      test(`${view} ${appearance} ${state.name}`, async ({ browser }) => {
        await setServerTitle(state.title ?? null);
        const page = await newPage(browser, appearance, state.family);
        if (state.sync) await stubSync(page, state.sync);
        await page.goto(`${h.base}/#/settings${view === 'root' ? '' : `/${view}`}`);
        await ready(page, view);
        if (state.title && view === 'root' && !BEFORE) {
          await expect(page.locator('a[data-settings-row="sidebar"]')).toContainText(state.title);
        }
        if (state.sync === 'long-error') {
          await expect(
            page.getByText('Writes disabled: no deploy key is set up.').first(),
          ).toBeAttached({ attached: view !== 'sidebar' });
        }
        if (state.offline) {
          await page.context().setOffline(true);
          if (BEFORE || view === 'sidebar') {
            await expect(page.getByText(/Connect to change/u)).toBeVisible();
          } else {
            await expect(page.getByRole('button', { name: 'Sync now' })).toBeDisabled();
          }
        }
        if (state.big) await textAt200(page);
        await shoot(page, view, state.name, appearance);
        await page.context().close();
      });
    }
  }
}

// Queued, conflict and not synced are real states, so they run last: each
// changes the device or the temporary remote.
test.describe('queued, conflict, not synced', () => {
  const views = BEFORE ? (['root'] as const) : (['root', 'sync'] as const);

  for (const appearance of ['light', 'dark'] as const) {
    test(`queued ${appearance}`, async ({ browser }) => {
      await setServerTitle(null);
      const page = await newPage(browser, appearance);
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
      await expect(page.locator('[data-status="queued"]:visible').first()).toBeVisible();
      for (const view of views) {
        if (view === 'sync') await page.locator('a[data-settings-row="sync"]').click();
        await ready(page, view);
        await shoot(page, view, 'queued', appearance);
      }
      await page.context().close();
    });
  }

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
        for (const view of views) {
          test(`${view} ${appearance} ${kind}`, async ({ browser }) => {
            const page = await newPage(browser, appearance);
            await page.goto(`${h.base}/#/settings${view === 'root' ? '' : `/${view}`}`);
            await ready(page, view);
            await expect(page.locator(`[data-status="${kind}"]:visible`).first()).toBeVisible();
            await shoot(page, view, kind, appearance);
            await page.context().close();
          });
        }
      }
    });
  }
});

let conflictId = '';

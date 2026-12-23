/**
 * The end-to-end smoke path (ci-pipeline spec, "End-to-end smoke"): Today
 * add-topic, search, read a link, edit and save, in the built app against the
 * real API over a temporary git remote. Batch 11's tests cover the offline
 * queue. Each step waits for what the page shows or the remote holds, never
 * for time; the remote is read after each write.
 */
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { buildDefines } from '../build-info.ts';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { CLOCK } from './screens.ts';

let h: AppHarness;

test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

test('End-to-end smoke: Today add-topic, search, read a link, edit and save', async ({
  page,
  context,
}) => {
  await context.clock.setFixedTime(CLOCK);
  await page.setViewportSize({ width: 390, height: 844 });

  // Today: add a topic; it is committed to the day's file on the remote.
  await page.goto(`${h.base}/#/today`);
  const composer = page.getByRole('textbox', { name: 'New topic for today' });
  await composer.fill('Sample smoke topic');
  const head = h.head();
  await page.getByRole('button', { name: 'Add to today' }).click();
  await expect(page.getByRole('heading', { name: 'Sample smoke topic' })).toBeVisible();
  await expect.poll(() => h.head()).not.toBe(head);
  expect(h.blob('journal/2026-12-14.org')).toContain('* Sample smoke topic');

  // Find: search a title and open the note.
  await page.getByRole('link', { name: 'Find' }).click();
  await page.getByRole('searchbox').fill('compost');
  await page
    .getByRole('button', { name: /Compost basics/u })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Compost basics' })).toBeVisible();

  // Read a link: follow the id link to the person note.
  await page.getByRole('link', { name: 'Pat Sample' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pat Sample' })).toBeVisible();

  // Edit and save: type at the end, Done; the remote has the line.
  const before = h.head();
  await page.getByText('Edit', { exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'Note text' });
  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nMet at the sample allotment gate.');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Met at the sample allotment gate.')).toBeVisible();
  await expect.poll(() => h.head()).not.toBe(before);
  expect(h.blob('people/pat_sample.org')).toMatch(/\nMet at the sample allotment gate\.\n?$/u);
});

test('Settings > About names the build: the root package version and its commit (pocket-real-version)', async ({
  page,
}) => {
  const root = JSON.parse(
    readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
  ) as { version: string };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${h.base}/#/settings`);
  // The phone root: the Version row, under About.
  const version = page
    .locator('dt', { hasText: /^Version$/u })
    .locator('xpath=following-sibling::dd');
  // The label this checkout's `vite build` (run first by `npm run e2e`) stamped:
  // same environment, same git HEAD, same resolver.
  const d = buildDefines();
  const expected = `${JSON.parse(d.__APP_VERSION__ ?? '""') as string} (${JSON.parse(d.__APP_COMMIT__ ?? '""') as string})`;
  await expect(version).toHaveText(expected);
  const text = (await version.textContent()) ?? '';
  expect(text.startsWith(`${root.version} (`)).toBe(true);
  expect(text).not.toContain('0.0.0');
});

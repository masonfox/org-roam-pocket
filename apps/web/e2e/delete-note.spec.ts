/**
 * delete-note in a real browser against the real API (read-view "Delete note",
 * sync-and-conflict "Note deletion"): the "…" menu's Delete note, the
 * confirmation, going back with the toast and Undo, a note changed behind the
 * screen's back, and the disabled item offline. Each test uses its own
 * fixture note (the remote is shared by this file, in order).
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle } from './audit.ts';

let h: AppHarness;
test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

async function openNoteFromToday(browser: Browser, file: string, width = 1280) {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await page.goto(`${h.base}/#/today`);
  await page.getByRole('textbox', { name: /^New topic for /u }).waitFor();
  // An in-app step, so going back returns to Today.
  await page.evaluate((id) => {
    window.location.hash = `#/note/${encodeURIComponent(id)}`;
  }, h.idOfFile(file));
  await page.locator('[data-note-body]').waitFor();
  await settle(page);
  return { page, context };
}

const menuButton = (page: Page) => page.getByRole('button', { name: 'More actions', exact: true });

async function chooseDelete(page: Page, title: string) {
  await menuButton(page).click();
  await page.getByRole('menuitem', { name: 'Delete note' }).click();
  const dialog = page.getByRole('dialog', { name: `Delete ${title}?` });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('delete returns to the previous screen with the toast; Undo puts the file back byte for byte', async ({
  browser,
}) => {
  const file = 'permanent/compost_basics.org';
  const before = h.blob(file);
  expect(before).not.toBeNull();
  const { page, context } = await openNoteFromToday(browser, file);
  const dialog = await chooseDelete(page, 'Compost basics');
  await expect(dialog.locator('[data-link-count]')).toHaveText(
    /^(\d+ notes? links? here and will show a missing link\.|No other notes link here\.)$/u,
  );
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(page).toHaveURL(/#\/today$/u);
  const toast = page.getByRole('status').filter({ hasText: 'Deleted Compost basics' });
  await expect(toast).toBeVisible();
  await expect.poll(() => h.blob(file)).toBeNull();

  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Restored Compost basics' }),
  ).toBeVisible();
  await expect.poll(() => h.blob(file)).toBe(before);
  await context.close();
});

test('the toast closes after 4 seconds', async ({ browser }) => {
  const file = 'permanent/seed_starting.org';
  const { page, context } = await openNoteFromToday(browser, file);
  const dialog = await chooseDelete(page, 'Seed starting indoors');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  const toast = page.getByRole('status').filter({ hasText: 'Deleted Seed starting indoors' });
  await expect(toast).toBeVisible();
  await expect(toast).toBeHidden({ timeout: 6000 });
  expect(h.blob(file)).toBeNull();
  await context.close();
});

test('keyboard: Cancel has focus, Tab reaches Delete and stays in the dialog, Escape cancels and focus returns to "…"', async ({
  browser,
}) => {
  const file = 'permanent/raised_beds.org';
  const before = h.blob(file);
  const { page, context } = await openNoteFromToday(browser, file);
  await menuButton(page).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Delete note' })).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Delete Raised bed layout?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Delete', exact: true })).toBeFocused();
  // Tab does not leave the modal dialog.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('dialog'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
  expect(h.blob(file)).toBe(before);
  await context.close();
});

test('changed since opened: nothing is deleted, the server sentence shows, the note is read again', async ({
  browser,
}) => {
  const file = 'literature/garden_book.org';
  const { page, context } = await openNoteFromToday(browser, file);
  const text = h.blob(file);
  expect(text).not.toBeNull();
  // Someone else edits the note after this screen loaded.
  await h.remote.emacs.commit(file, `${text}\nAdded from Emacs after the screen loaded.\n`);
  const dialog = await chooseDelete(
    page,
    await page.getByRole('heading', { level: 1 }).innerText(),
  );
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText(/This note changed since you opened it/u)).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('Added from Emacs after the screen loaded.')).toBeVisible();
  expect(h.blob(file)).toContain('Added from Emacs');
  await context.close();
});

test('offline: Delete note is disabled with "Deleting needs a connection."', async ({
  browser,
}) => {
  const { page, context } = await openNoteFromToday(browser, 'people/pat_sample.org');
  await context.setOffline(true);
  await menuButton(page).click();
  const item = page.getByRole('menuitem', { name: 'Delete note' });
  await expect(item).toHaveAttribute('aria-disabled', 'true');
  await expect(item).toHaveAccessibleDescription('Deleting needs a connection.');
  await item.click({ force: true });
  await expect(page.getByRole('dialog')).toBeHidden();
  await context.close();
});

test('the root note has no Delete note item', async ({ browser }) => {
  const { page, context } = await openNoteFromToday(browser, 'maps/sample_root.org');
  await menuButton(page).click();
  await expect(page.getByRole('menuitem', { name: 'Delete note' })).toHaveCount(0);
  await context.close();
});

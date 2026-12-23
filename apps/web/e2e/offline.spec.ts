/**
 * Batch 11 (11.1 to 11.3) in a real browser: the built app, its service
 * worker and IndexedDB, with the network switched off (`context.setOffline`).
 * Every wait is on something the page shows or stores, never on time.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { join } from 'node:path';
import { startHarness, WEB_ROOT, type Harness } from './harness.ts';
import { openAddUnder } from './section-actions-helpers.ts';

/** tasks.md 6.2, 8.1's Tasks offline test needs the invented garden-theme
 * tasks, kept out of the shared read-view/journal-days dirs. */
const TASKS_GARDEN = join(WEB_ROOT, '..', '..', 'fixtures', 'tasks-garden');

let h: Harness;
const CLOCK = new Date(2026, 11, 14, 9, 30);

test.beforeAll(async () => {
  h = await startHarness({ seeds: [TASKS_GARDEN] });
});
test.afterAll(async () => {
  await h?.close();
});

async function open(context: BrowserContext, hash: string): Promise<Page> {
  await context.clock.setFixedTime(CLOCK);
  const page = await context.newPage();
  await page.goto(`${h.base}/${hash}`);
  return page;
}

/** The "Add to …" composer of the day shown, and its button. */
const composer = (page: Page) => page.getByRole('textbox', { name: /^New topic for /u });
const addButton = (page: Page) =>
  page.getByRole('button', { name: /^Add to (today|\w{3} \d{1,2})$/u });

/** The service worker controls the page and the device holds a copy of the notes. */
async function ready(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        }),
      );
    }
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const req = indexedDB.open('orp-offline');
            req.onsuccess = () => {
              const db = req.result;
              if (!db.objectStoreNames.contains('kv')) return resolve(false);
              const get = db.transaction('kv').objectStore('kv').get('copy');
              get.onsuccess = () => resolve(get.result !== undefined);
              get.onerror = () => resolve(false);
            };
            req.onerror = () => resolve(false);
          }),
      ),
    )
    .toBe(true);
}

test('spec: Airplane mode read: the app opens offline, a cached note and a linked one read "From cache"', async ({
  context,
}) => {
  const page = await open(context, `#/note/${encodeURIComponent(h.idOf('Pat Sample'))}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Pat Sample' })).toBeVisible();
  await ready(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Pat Sample' })).toBeVisible();
  await expect(page.locator('[data-from-cache]')).toContainText('From cache');
  await page.locator('[data-note-body]').getByRole('link', { name: 'compost' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Compost basics' })).toBeVisible();
  await expect(page.locator('[data-from-cache]')).toContainText('From cache');
  // Find: full text from the device copy.
  await page.goto(`${h.base}/#/find?q=compost`);
  await expect(page.getByText('Compost basics').first()).toBeVisible();
});

test('spec: Not yet cached: a note this device never had says it is not available offline', async ({
  context,
}) => {
  const page = await open(context, '#/');
  await ready(page);
  await context.setOffline(true);
  await page.goto(`${h.base}/#/note/note-added-after-sync`);
  await expect(page.getByText('This note is not available offline.')).toBeVisible();
});

test('offline text is queued, shown in Today and the status; back online it is added once, in order', async ({
  context,
}) => {
  const page = await open(context, '#/today/2026-12-14');
  await expect(page.getByText(/Hard frost overnight/u)).toBeVisible();
  await ready(page);
  await context.setOffline(true);
  await expect(
    page.getByText('Offline. Reading from cache; new journal text is queued.'),
  ).toBeVisible();
  const field = composer(page);
  for (const text of ['Browser queued one', 'Browser queued two']) {
    await field.fill(text);
    await addButton(page).click();
    await expect(field).toHaveValue('');
  }
  await expect(page.locator('[data-queued]')).toHaveCount(2);
  await expect(page.locator('[data-status="queued"]:visible').first()).toContainText('2 queued');
  await openAddUnder(page, 'Kitchen');
  await page
    .getByRole('textbox', { name: 'New subtopic under Kitchen' })
    .fill('Queued under kitchen');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('queued · under Kitchen')).toBeVisible();
  // Edit needs a connection.
  await expect(page.getByRole('button', { name: 'Edit “Frost”' })).toBeDisabled();

  await context.setOffline(false);
  await expect(page.locator('[data-queued]')).toHaveCount(0);
  await expect(page.locator('[data-status="saved"]:visible').first()).toBeVisible();
  const day = h.blob('journal/2026-12-14.org') ?? '';
  const one = day.indexOf('* Browser queued one');
  const two = day.indexOf('* Browser queued two');
  expect(one).toBeGreaterThan(0);
  expect(two).toBeGreaterThan(one);
  expect(day.split('Browser queued one').length).toBe(2);
  // Under Kitchen, before the topics queued ahead of it (never a second Kitchen).
  expect(day).toContain(
    '* Kitchen\nLeek and potato soup, enough for three days.\n\n** Queued under kitchen\n\n* Browser queued one\n',
  );
  expect(day.split('* Kitchen').length).toBe(2);
});

test('spec: Crash after push: the client dies after the server confirmed; reopened, the text is not added twice', async ({
  context,
}) => {
  const page = await open(context, '#/today/2026-12-15');
  await ready(page);
  await context.setOffline(true);
  const field = composer(page);
  await field.fill('Sent before the crash');
  await addButton(page).click();
  await expect(page.locator('[data-queued]')).toHaveCount(1);
  // The flush sends it; the server writes and pushes; the page dies before
  // it hears back (so before the entry is cleared).
  let confirmed!: () => void;
  const pushed = new Promise<void>((resolve) => (confirmed = resolve));
  await page.route('**/api/journal', async (route) => {
    await route.fetch();
    confirmed();
  });
  await context.setOffline(false);
  await pushed;
  await page.close();
  expect(h.blob('journal/2026-12-15.org')).toContain('* Sent before the crash');
  // Reopened: the entry is still on the device; it flushes on open and the
  // server answers already applied.
  const again = await open(context, '#/today/2026-12-15');
  await expect(again.getByRole('heading', { name: 'Sent before the crash' })).toBeVisible();
  await expect(again.locator('[data-queued]')).toHaveCount(0);
  expect((h.blob('journal/2026-12-15.org') ?? '').split('Sent before the crash').length).toBe(2);
});

test('spec: Push fails on flush: the entry stays queued, the status shows Not synced; Retry adds it', async ({
  context,
}) => {
  const page = await open(context, '#/today/2026-12-11');
  await ready(page);
  await context.setOffline(true);
  const field = composer(page);
  await field.fill('Waits for the remote');
  await addButton(page).click();
  await expect(page.locator('[data-queued]')).toHaveCount(1);
  h.refusePushes(true);
  try {
    await context.setOffline(false);
    await expect(page.locator('[data-status="not-synced"]:visible').first()).toBeVisible();
    await expect(page.locator('[data-queued]')).toHaveCount(1);
    await page.locator('[data-status="not-synced"]:visible').first().click();
    await expect(page.locator('[data-queue-failed]')).toContainText('Waits for the remote');
  } finally {
    h.refusePushes(false);
  }
  await page.getByRole('button', { name: 'Retry now' }).click();
  await expect.poll(() => h.blob('journal/2026-12-11.org')).toContain('* Waits for the remote');
});

// tasks.md 6.2, 8.1: Tasks offline, against the dev fixture server's garden
// tasks (fixtures/tasks-garden/permanent/garden_tasks.org and
// fixtures/tasks-garden/journal/2026-12-16.org). The spec's offline line
// ("Reading offline"), rows opening cached notes, and the existing
// not-yet-cached pattern for a note the device never had.
test('Tasks reads from the cache offline', async ({ context }) => {
  const page = await open(context, '#/tasks');
  await page.getByRole('heading', { level: 1, name: 'Tasks' }).waitFor();
  await page.locator('[data-task]').first().waitFor();
  await ready(page);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('heading', { level: 1, name: 'Tasks' }).waitFor();
  // The from-cache line (spec "Reading offline"): Offline, From cache with
  // the age, and that completing needs a connection.
  const fromCache = page.locator('[data-from-cache]');
  await expect(fromCache).toContainText('Offline.');
  await expect(fromCache).toContainText('From cache, updated');
  await expect(fromCache).toContainText('Completing needs a connection.');
  // Rows open their notes from the cache.
  await page
    .locator('[data-task]')
    .filter({ hasText: 'Replace the drip irrigation tubing' })
    .getByRole('button', { name: /Garden task board/u })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Garden task board' })).toBeVisible();
  await expect(page.locator('[data-from-cache]')).toContainText('From cache');
  // A note this device never had still says so (the same pattern as reading
  // any other note offline, "Not yet cached").
  await page.goto(`${h.base}/#/note/note-added-after-sync`);
  await expect(page.getByText('This note is not available offline.')).toBeVisible();
});

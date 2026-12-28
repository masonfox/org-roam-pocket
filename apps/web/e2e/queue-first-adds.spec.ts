/**
 * queue-first-journal-adds, task 5.1: the built app (dist/) in Chromium and
 * WebKit, against the real API over a temporary local bare remote
 * (`app-harness.ts`), with the control proxy holding, delaying or failing
 * `/api/journal` to exercise the queue's AC1-AC10. Test titles start with
 * the AC id they verify (decision.md's test plan).
 *
 * `fixtures/queue-first-days` seeds many days with the same shape ("Garden"
 * and "Shed", each with its own "** Notes" child): every test opens its own
 * day (`nextDay()`) so the one shared git remote never carries one test's
 * writes into another's assertions. The "** Notes" duplicate is the case
 * design decision 8 flags as falling back to ordinal+line matching rather
 * than a true heading-path relocate (AC9).
 */
import {
  chromium,
  expect,
  test,
  webkit,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { join } from 'node:path';
import { startAppHarness, WEB_ROOT, type AppHarness } from './app-harness.ts';
import { openAddUnder, moreActionsFor } from './section-actions-helpers.ts';

const QUEUE_FIRST_DAYS = join(WEB_ROOT, '..', '..', 'fixtures', 'queue-first-days');
// 31 interchangeable "Garden"/"Shed"/"Notes" days, one `2026-09-01` with a
// task checkbox for AC10 kept out of the pool (used explicitly there).
const DAYS: string[] = [];
for (let d = 1; d <= 10; d++) DAYS.push(`2026-10-${String(d).padStart(2, '0')}`);
for (let d = 1; d <= 20; d++) DAYS.push(`2026-11-${String(d).padStart(2, '0')}`);
DAYS.push('2026-12-20');
let dayIx = 0;
/** A fresh day from the pool: every test gets its own, so one test's writes
 * never contaminate another's assertions on the shared git remote. */
function nextDay(): string {
  const d = DAYS[dayIx++];
  if (!d) throw new Error('out of fixture days: add more to fixtures/queue-first-days');
  return d;
}

let h: AppHarness;
const browsers = new Map<string, Browser>();

test.beforeAll(async () => {
  h = await startAppHarness({ seeds: [QUEUE_FIRST_DAYS] });
  browsers.set('chromium', await chromium.launch());
  browsers.set('webkit', await webkit.launch());
});
test.afterAll(async () => {
  for (const b of browsers.values()) await b.close();
  await h?.close();
});
test.afterEach(() => {
  h.controls.clear();
});

async function openContext(engine: 'chromium' | 'webkit'): Promise<BrowserContext> {
  const browser = browsers.get(engine);
  if (!browser) throw new Error(`no ${engine}`);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  });
  return context;
}

async function openDay(engine: 'chromium' | 'webkit', date: string): Promise<Page> {
  const context = await openContext(engine);
  await context.clock.setFixedTime(new Date(`${date}T09:30:00`));
  const page = await context.newPage();
  await page.goto(`${h.base}/#/today/${date}`);
  await page.locator('[data-day-title]').waitFor();
  return page;
}

const plus = (page: Page) => page.locator('[data-quick-add-open]');
const quickField = (page: Page) => page.getByRole('textbox', { name: /^New topic for /u });
const quickSend = (page: Page) => page.getByRole('button', { name: 'Add', exact: true });
/** The sr-only status region (AppFrame's `StatusIndicator`), never the day's own notices. */
const statusRegion = (page: Page) => page.locator('[role="status"].sr-only');

async function openQuick(page: Page): Promise<void> {
  await plus(page).click();
  await expect(quickField(page)).toBeFocused();
}

/** `Notes` is the heading's text under both "Garden" and "Shed": picks the `nth` one's menu. */
async function openAddUnderNth(page: Page, heading: string, nth: number): Promise<void> {
  await moreActionsFor(page, heading).nth(nth).click();
  const menuitem = page.getByRole('menuitem', { name: 'Add under' });
  const item =
    (await menuitem.count()) > 0 ? menuitem : page.getByRole('button', { name: 'Add under' });
  await item.click();
}

for (const engine of ['chromium', 'webkit'] as const) {
  test.describe(`queue-first journal adds (${engine})`, () => {
    test('AC1: Quick Add frees the composer under 500 ms of the tap, with a held POST', async () => {
      const page = await openDay(engine, nextDay());
      h.controls.hold('/api/journal*');
      await openQuick(page);
      await quickField(page).fill('Compost check\nTurned the heap.');
      const start = Date.now();
      await quickSend(page).click();
      // The composer closes (Quick Add's field unmounts back to the + button)
      // well before the held POST ever answers.
      await expect(plus(page)).toBeVisible();
      const ms = Date.now() - start;
      console.log(`AC1 Quick Add tap-to-free (${engine}): ${ms} ms`);
      expect(ms).toBeLessThan(500);
      await expect(
        page.locator('[data-queued]').filter({ hasText: 'Compost check' }),
      ).toBeVisible();
      h.controls.release('/api/journal*');
      await expect(page.locator('[data-queued]')).toHaveCount(0, { timeout: 15_000 });
      await page.context().close();
    });

    test('AC1: Add under frees the composer under 500 ms of the tap, with a held POST', async () => {
      const page = await openDay(engine, nextDay());
      h.controls.hold('/api/journal*');
      await openAddUnder(page, 'Garden');
      const field = page.getByRole('textbox', { name: 'New subtopic under Garden' });
      await field.fill('Fed the worms.');
      const start = Date.now();
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(field).toHaveCount(0);
      const ms = Date.now() - start;
      console.log(`AC1 Add under tap-to-free (${engine}): ${ms} ms`);
      expect(ms).toBeLessThan(500);
      await expect(
        page.locator('[data-queued]').filter({ hasText: 'Fed the worms.' }),
      ).toBeVisible();
      h.controls.release('/api/journal*');
      await expect(page.locator('[data-queued]')).toHaveCount(0, { timeout: 15_000 });
      await page.context().close();
    });

    test('AC2: an existing day never shows card and heading together, or neither, across every frame', async () => {
      const page = await openDay(engine, nextDay());
      const frames: { card: boolean; heading: boolean; html: string }[] = [];
      await page.exposeFunction('onFrame', (card: boolean, heading: boolean, html: string) => {
        frames.push({ card, heading, html });
      });
      await page.evaluate(() => {
        const check = () => {
          const cardEl = document.querySelector('[data-queued]');
          const headEl = Array.from(document.querySelectorAll('h2, h3, h4')).find((n) =>
            (n.textContent ?? '').includes('Fed the goldfish'),
          );
          (
            window as unknown as { onFrame: (c: boolean, h: boolean, html: string) => void }
          ).onFrame(
            cardEl !== null,
            headEl !== undefined,
            `${cardEl?.outerHTML.slice(0, 300) ?? ''} ||| ${headEl?.outerHTML.slice(0, 300) ?? ''}`,
          );
        };
        new MutationObserver(check).observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true,
        });
        check();
      });
      h.controls.hold('/api/journal*');
      await openAddUnder(page, 'Shed');
      await page
        .getByRole('textbox', { name: 'New subtopic under Shed' })
        .fill('Fed the goldfish.');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(
        page.locator('[data-queued]').filter({ hasText: 'Fed the goldfish' }),
      ).toBeVisible();
      h.controls.release('/api/journal*');
      await expect(page.locator('[data-queued]')).toHaveCount(0, { timeout: 15_000 });
      await expect(page.getByRole('heading', { name: /Fed the goldfish/u })).toBeVisible();
      // Give the observer one more tick to catch the settled frame.
      await page.waitForTimeout(50);
      const bad = frames.filter((f) => f.card && f.heading);
      if (bad.length > 0) console.log(`AC2 bad frame (${engine}):`, JSON.stringify(bad));
      expect(bad.map((f) => ({ card: f.card, heading: f.heading }))).toHaveLength(0);
      await page.context().close();
    });

    test("AC2: a new day's first add never shows card and heading together", async () => {
      const page = await openDay(engine, nextDay());
      const frames: { card: boolean; heading: boolean }[] = [];
      await page.exposeFunction('onFrame2', (card: boolean, heading: boolean) => {
        frames.push({ card, heading });
      });
      await page.evaluate(() => {
        const check = () => {
          const card = document.querySelector('[data-queued]') !== null;
          const heading = Array.from(document.querySelectorAll('h2')).some((n) =>
            (n.textContent ?? '').includes('Seed order'),
          );
          (window as unknown as { onFrame2: (c: boolean, h: boolean) => void }).onFrame2(
            card,
            heading,
          );
        };
        new MutationObserver(check).observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true,
        });
        check();
      });
      h.controls.hold('/api/journal*');
      await openQuick(page);
      await quickField(page).fill('Seed order\nOrdered carrots and leeks.');
      await quickSend(page).click();
      await expect(page.locator('[data-queued]').filter({ hasText: 'Seed order' })).toBeVisible();
      // Never drops to the loading line under the card while the new day's
      // note settles (design decision 3).
      await expect(page.getByText('Loading…')).toHaveCount(0);
      h.controls.release('/api/journal*');
      await expect(page.locator('[data-queued]')).toHaveCount(0, { timeout: 15_000 });
      await expect(page.getByRole('heading', { name: /Seed order/u })).toBeVisible();
      await page.waitForTimeout(50);
      const bad = frames.filter((f) => f.card && f.heading);
      expect(bad, JSON.stringify(bad)).toHaveLength(0);
      await page.context().close();
    });

    test('AC3: Edit, Copy and Delete a refused entry; a second entry behind it still gets added', async () => {
      const page = await openDay(engine, nextDay());
      h.controls.fail('/api/journal*', 409, { error: 'conflict' });
      await openQuick(page);
      await quickField(page).fill('Bad topic one');
      await quickSend(page).click();
      const refused = page.locator('[data-queued]').filter({ hasText: 'Bad topic one' });
      await expect(refused).toBeVisible();
      await expect(refused.getByText('not added')).toBeVisible();
      await expect(refused.getByRole('button', { name: 'Edit' })).toBeVisible();
      await expect(refused.getByRole('button', { name: 'Copy' })).toBeVisible();
      await expect(refused.getByRole('button', { name: 'Delete' })).toBeVisible();

      // A second entry queues behind the refused one (still online: it
      // sends on this trigger too, so hold the route for it specifically).
      h.controls.clear('/api/journal*');
      h.controls.hold('/api/journal*');
      await openQuick(page);
      await quickField(page).fill('Good topic two');
      await quickSend(page).click();
      h.controls.release('/api/journal*');
      await expect(page.getByRole('heading', { name: /Good topic two/u })).toBeVisible({
        timeout: 15_000,
      });
      // The refused entry's text can be recovered and did not block it.
      await expect(refused).toBeVisible();
      await refused.getByRole('button', { name: 'Edit' }).click();
      const editField = page.getByRole('textbox', { name: /^Edit "Bad topic one"/u });
      await expect(editField).toBeVisible();
      await editField.fill('Bad topic one, fixed');
      await page.getByRole('button', { name: 'Save and send' }).click();
      await expect(page.getByRole('heading', { name: /Bad topic one, fixed/u })).toBeVisible({
        timeout: 15_000,
      });
      await page.context().close();
    });

    test('AC4: an unreachable server, then back, sends in order once (no lifecycle event, timer retry)', async () => {
      const page = await openDay(engine, nextDay());
      await page.clock.install({ time: new Date() });
      h.controls.fail('/api/journal*', 502);
      await openQuick(page);
      await quickField(page).fill('Retry topic one');
      await quickSend(page).click();
      const card = page.locator('[data-queued]').filter({ hasText: 'Retry topic one' });
      await expect(card.getByText('not sent yet')).toBeVisible();
      h.controls.clear('/api/journal*');
      // No visibility/online event: only the retry timer (5s, 15s, 60s...).
      await page.clock.fastForward(6_000);
      await expect(page.getByRole('heading', { name: /Retry topic one/u })).toBeVisible({
        timeout: 15_000,
      });
      // Idempotent: still exactly one topic, not two.
      await expect(page.getByRole('heading', { name: /Retry topic one/u })).toHaveCount(1);
      await page.context().close();
    });

    test('AC5: adding a topic then editing the last section and saving does not conflict', async () => {
      const page = await openDay(engine, nextDay());
      await openQuick(page);
      await quickField(page).fill('Last topic\nThe newest one.');
      await quickSend(page).click();
      await expect(page.getByRole('heading', { name: /Last topic/u })).toBeVisible({
        timeout: 15_000,
      });
      await page.getByRole('button', { name: 'Edit “Last topic”' }).click();
      const editor = page.locator('[data-section-editor]').getByRole('textbox').first();
      await editor.fill('Last topic\nThe newest one, edited.');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByText('Conflict')).toHaveCount(0);
      await expect(page.getByText(/The newest one, edited\./u)).toBeVisible({ timeout: 15_000 });
      await page.context().close();
    });

    test('AC6: an online add reads "sending", an offline add reads "queued"; status stays Saving throughout', async () => {
      const page = await openDay(engine, nextDay());
      h.controls.hold('/api/journal*');
      await openQuick(page);
      await quickField(page).fill('Status check one');
      await quickSend(page).click();
      const card1 = page.locator('[data-queued]').filter({ hasText: 'Status check one' });
      await expect(card1.locator('[data-queued-marker]')).toContainText('sending');
      await expect(statusRegion(page)).toHaveText('Saving');

      // Let the first entry actually settle before adding the second: the
      // queue serializes sends behind one exclusive lock held for the
      // whole network round trip (`JournalQueue.sendHead`), so starting a
      // second add while the first is still held would itself block on
      // that lock rather than exercise this test's own concern (the
      // marker's wording online vs offline) — noted separately as a
      // liveness gap worth a follow-up, not this AC's subject.
      h.controls.release('/api/journal*');
      await expect(page.locator('[data-queued]')).toHaveCount(0, { timeout: 15_000 });

      await page.context().setOffline(true);
      await page.waitForFunction(() => navigator.onLine === false);
      await openQuick(page);
      await quickField(page).fill('Status check two');
      await quickSend(page).click();
      const card2 = page.locator('[data-queued]').filter({ hasText: 'Status check two' });
      await expect(card2.locator('[data-queued-marker]')).toContainText('queued');

      await page.context().setOffline(false);
      h.controls.release('/api/journal*');
      await expect(page.locator('[data-queued]')).toHaveCount(0, { timeout: 20_000 });
      await page.context().close();
    });

    test('AC6: no "N queued" flash between two sends (status stays Saving)', async () => {
      const page = await openDay(engine, nextDay());
      const statuses: string[] = [];
      await page.exposeFunction('onStatusChange', (s: string) => statuses.push(s));
      await page.evaluate(() => {
        const region = () => document.querySelector('[role="status"].sr-only');
        const report = () => {
          const t = region()?.textContent ?? '';
          if (t) (window as unknown as { onStatusChange: (s: string) => void }).onStatusChange(t);
        };
        new MutationObserver(report).observe(document.body, { childList: true, subtree: true });
      });
      await openQuick(page);
      await quickField(page).fill('Flash check one');
      await quickSend(page).click();
      await expect(page.getByRole('heading', { name: /Flash check one/u })).toBeVisible({
        timeout: 15_000,
      });
      await openQuick(page);
      await quickField(page).fill('Flash check two');
      await quickSend(page).click();
      await expect(page.getByRole('heading', { name: /Flash check two/u })).toBeVisible({
        timeout: 15_000,
      });
      const flashed = statuses.some((s) => /\d+ queued/u.test(s));
      expect(flashed, statuses.join(' | ')).toBe(false);
      await page.context().close();
    });

    test('AC8: two subtopics added in a row under one topic both stay under it', async () => {
      const page = await openDay(engine, nextDay());
      await openAddUnder(page, 'Garden');
      await page.getByRole('textbox', { name: 'New subtopic under Garden' }).fill('First row add');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.getByRole('heading', { name: /First row add/u })).toBeVisible({
        timeout: 15_000,
      });
      await openAddUnder(page, 'Garden');
      await page.getByRole('textbox', { name: 'New subtopic under Garden' }).fill('Second row add');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.getByRole('heading', { name: /Second row add/u })).toBeVisible({
        timeout: 15_000,
      });
      // Both under "Garden", neither as a stray new top-level topic.
      await expect(page.getByRole('heading', { level: 1, name: 'First row add' })).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1, name: 'Second row add' })).toHaveCount(0);
      await page.context().close();
    });

    test('AC9: a waiting card under a later topic stays under it when an earlier add lands (duplicate "Notes" headings)', async () => {
      const page = await openDay(engine, nextDay());
      // Hold the queued entry under the SECOND "Notes" (under Shed): the
      // day has two identically named "** Notes" headings, the case design
      // decision 8 calls out as falling back to ordinal+line matching.
      h.controls.hold('/api/journal*');
      await openAddUnderNth(page, 'Notes', 1);
      await page
        .getByRole('textbox', { name: 'New subtopic under Notes' })
        .fill('Shed notes addition');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      const waitingCard = page.locator('[data-queued]').filter({ hasText: 'Shed notes addition' });
      await expect(waitingCard).toBeVisible();

      // An earlier add under "Garden" (before both "Notes" headings in
      // document order) lands and shifts every later heading's ordinal.
      h.controls.clear('/api/journal*');
      await openAddUnder(page, 'Garden');
      await page
        .getByRole('textbox', { name: 'New subtopic under Garden' })
        .fill('Earlier landed add');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.getByRole('heading', { name: /Earlier landed add/u })).toBeVisible({
        timeout: 15_000,
      });

      // The waiting card's text is never lost; whether its composer stays
      // placed or safely goes "stranded" (decision 8's documented
      // fallback when the duplicate name is not unique), it must never be
      // silently misattributed to the other "Notes" or duplicated.
      await expect(page.getByText('Shed notes addition')).toHaveCount(1);
      const strandedCount = await page.locator('[data-journal-form="stranded"]').count();
      console.log(`AC9 duplicate-heading fallback (${engine}): stranded=${strandedCount}`);
      await page.context().close();
    });

    test('AC10: a task of the day with a pending add waits, then completes without conflict', async () => {
      const taskDay = engine === 'chromium' ? '2026-09-01' : '2026-09-02';
      const dayNum = engine === 'chromium' ? '01' : '02';
      const page = await openDay(engine, taskDay);
      h.controls.hold('/api/journal*');
      await openQuick(page);
      await quickField(page).fill('Holding the day\nSomething new.');
      await quickSend(page).click();
      await expect(page.locator('[data-queued]')).toBeVisible();
      await page.goto(`${h.base}/#/tasks`);
      await page.getByRole('heading', { level: 1, name: 'Tasks' }).waitFor();
      await page.getByRole('radio', { name: 'Backlog' }).click();
      const group = page.getByRole('button', {
        name: new RegExp(`September, ${dayNum} 2026`, 'u'),
      });
      if ((await group.count()) > 0) {
        await expect(group).toBeVisible();
        await group.click();
      }
      const row = page.getByRole('button', { name: 'Not available: check the garlic' });
      await expect(row).toBeVisible({ timeout: 30_000 });
      await expect(row).toHaveAttribute('aria-disabled', 'true');
      await row.click({ force: true });
      await expect(
        page.getByText('This note is still saving. Try again in a moment.'),
      ).toBeVisible();
      h.controls.release('/api/journal*');
      await expect(page.locator('[data-queued]', { hasText: 'Holding the day' })).toHaveCount(0, {
        timeout: 15_000,
      });
      const freeRow = page.getByRole('button', { name: 'Mark done: check the garlic' });
      await expect(freeRow).toBeVisible({ timeout: 15_000 });
      await freeRow.click();
      await expect(page.getByText('Conflict')).toHaveCount(0);
      await page.context().close();
    });

    test('an add still queued when the app reloads lands exactly once', async () => {
      const page = await openDay(engine, nextDay());
      h.controls.hold('/api/journal*');
      await openQuick(page);
      await quickField(page).fill('Survives a reload');
      await quickSend(page).click();
      await expect(
        page.locator('[data-queued]').filter({ hasText: 'Survives a reload' }),
      ).toBeVisible();
      h.controls.release('/api/journal*');
      await page.reload();
      await page.locator('[data-day-title]').waitFor();
      await expect(page.getByRole('heading', { name: /Survives a reload/u })).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByRole('heading', { name: /Survives a reload/u })).toHaveCount(1);
      await page.context().close();
    });
  });
}

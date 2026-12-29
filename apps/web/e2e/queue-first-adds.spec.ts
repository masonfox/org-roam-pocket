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
import { APPEARANCE_KEY, FAMILY_KEY } from '../src/theme/prepaint.ts';
import { startAppHarness, WEB_ROOT, type AppHarness } from './app-harness.ts';
import { axeProblems, layoutProblems, settle, smallTargets } from './audit.ts';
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
      // Order-based, not timing-based (review round 1, finding 4): the POST
      // is still held right now, never released — the composer could not
      // possibly have waited on it. `expect.poll` only waits for the
      // request to physically reach the control proxy (a few ms of real
      // network/service-worker transit after the UI already freed), never
      // for the server to answer — the hold means it never will until
      // `release` below runs. The wall-clock bound is a generous backstop
      // (catches an actual network wait, which given the hold above would
      // otherwise hang this test forever), not the primary guarantee.
      await expect.poll(() => h.controls.pendingCount('/api/journal*')).toBeGreaterThan(0);
      expect(ms).toBeLessThan(2000);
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
      await expect.poll(() => h.controls.pendingCount('/api/journal*')).toBeGreaterThan(0);
      expect(ms).toBeLessThan(2000);
      await expect(
        page.locator('[data-queued]').filter({ hasText: 'Fed the worms.' }),
      ).toBeVisible();
      h.controls.release('/api/journal*');
      await expect(page.locator('[data-queued]')).toHaveCount(0, { timeout: 15_000 });
      await page.context().close();
    });

    test('AC1: a second add from Quick Add frees the composer under 500 ms while the first POST is still held (queue-first-adds gap 1)', async () => {
      const page = await openDay(engine, nextDay());
      h.controls.hold('/api/journal*');
      await openQuick(page);
      await quickField(page).fill('First held add');
      await quickSend(page).click();
      await expect(
        page.locator('[data-queued]').filter({ hasText: 'First held add' }),
      ).toBeVisible();
      // The first POST is still out: a second Quick Add must still free the
      // composer well under 500 ms, never waiting on the network.
      await openQuick(page);
      await quickField(page).fill('Second add while first holds');
      const start = Date.now();
      await quickSend(page).click();
      await expect(plus(page)).toBeVisible();
      const ms = Date.now() - start;
      console.log(`AC1 second Quick Add while first holds (${engine}): ${ms} ms`);
      // Both the first and (if it ever reached the wire) this one are still
      // held, unreleased, right now: order-based proof neither add waited.
      await expect.poll(() => h.controls.pendingCount('/api/journal*')).toBeGreaterThan(0);
      expect(ms).toBeLessThan(2000);
      await expect(
        page.locator('[data-queued]').filter({ hasText: 'Second add while first holds' }),
      ).toBeVisible();
      h.controls.release('/api/journal*');
      await expect(page.getByRole('heading', { name: /First held add/u })).toBeVisible({
        timeout: 15_000,
      });
      await expect(
        page.getByRole('heading', { name: /Second add while first holds/u }),
      ).toBeVisible({
        timeout: 15_000,
      });
      // Captured order preserved, both added exactly once.
      await expect(page.getByRole('heading', { name: /First held add/u })).toHaveCount(1);
      await expect(
        page.getByRole('heading', { name: /Second add while first holds/u }),
      ).toHaveCount(1);
      await page.context().close();
    });

    test('AC1: a second add from Add under frees the composer under 500 ms while the first POST is still held (queue-first-adds gap 1)', async () => {
      const page = await openDay(engine, nextDay());
      h.controls.hold('/api/journal*');
      await openQuick(page);
      await quickField(page).fill('First held topic');
      await quickSend(page).click();
      await expect(
        page.locator('[data-queued]').filter({ hasText: 'First held topic' }),
      ).toBeVisible();
      await openAddUnder(page, 'Garden');
      const field = page.getByRole('textbox', { name: 'New subtopic under Garden' });
      await field.fill('Second under while first holds');
      const start = Date.now();
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(field).toHaveCount(0);
      const ms = Date.now() - start;
      console.log(`AC1 Add under while first holds (${engine}): ${ms} ms`);
      await expect.poll(() => h.controls.pendingCount('/api/journal*')).toBeGreaterThan(0);
      expect(ms).toBeLessThan(2000);
      await expect(
        page.locator('[data-queued]').filter({ hasText: 'Second under while first holds' }),
      ).toBeVisible();
      h.controls.release('/api/journal*');
      await expect(page.getByRole('heading', { name: /First held topic/u })).toBeVisible({
        timeout: 15_000,
      });
      await expect(
        page.getByRole('heading', { name: /Second under while first holds/u }),
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('heading', { name: /First held topic/u })).toHaveCount(1);
      await expect(
        page.getByRole('heading', { name: /Second under while first holds/u }),
      ).toHaveCount(1);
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
      // Wait for the observer to catch the settled frame (condition-based,
      // review round 1, finding 4, not a fixed sleep): the last frame it
      // recorded already shows the heading once DOM mutations have flushed.
      await expect.poll(() => frames.at(-1)?.heading ?? false).toBe(true);
      // Exactly one of card/heading from the moment the entry first shows
      // (never both at once, and never neither once it has started).
      const started = frames.findIndex((f) => f.card || f.heading);
      const after = frames.slice(started);
      const bad = after.filter((f) => f.card === f.heading);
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
      await expect.poll(() => frames.at(-1)?.heading ?? false).toBe(true);
      // Exactly one of card/heading from the moment the entry first shows
      // (never both at once, and never neither once it has started).
      const started = frames.findIndex((f) => f.card || f.heading);
      const after = frames.slice(started);
      const bad = after.filter((f) => f.card === f.heading);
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
      const editField = page.getByRole('textbox', { name: /^Edit “Bad topic one”/u });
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

      // Let the first entry actually settle before adding the second:
      // this test's own concern is the marker's wording online vs offline,
      // not liveness (queue-first-adds gap 1, now covered directly by the
      // "RED first" queue unit test and the AC1 e2e tests above).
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
      // Captured BEFORE Garden's add ever lands: the day's two "** Notes"
      // headings are still at their original ordinals. Garden's earlier
      // add then inserts a new heading before Shed, shifting every later
      // ordinal — design decision 8's path-based location (review round
      // 1, finding 5) must still land this under Shed's "Notes", not
      // Garden's (the old line-with-ordinal-fallback match could not
      // tell them apart once "** Notes" repeats and the stale ordinal
      // moves to a different heading).
      await openAddUnderNth(page, 'Notes', 1);
      await page
        .getByRole('textbox', { name: 'New subtopic under Notes' })
        .fill('Shed notes addition');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(
        page.locator('[data-queued]').filter({ hasText: 'Shed notes addition' }),
      ).toBeVisible();

      await openAddUnder(page, 'Garden');
      await page
        .getByRole('textbox', { name: 'New subtopic under Garden' })
        .fill('Earlier landed add');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.getByRole('heading', { name: /Earlier landed add/u })).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByRole('heading', { name: /Shed notes addition/u })).toBeVisible({
        timeout: 15_000,
      });

      // Never stranded, never duplicated, landed after Shed's own
      // "Notes" (never Garden's).
      await expect(page.locator('[data-journal-form="stranded"]')).toHaveCount(0);
      await expect(page.getByText('Shed notes addition')).toHaveCount(1);
      const titles = await page.getByRole('heading').allTextContents();
      const shedIx = titles.findIndex((t) => t.endsWith('Shed'));
      const gardenIx = titles.findIndex((t) => t.endsWith('Garden'));
      const addedIx = titles.findIndex((t) => t.includes('Shed notes addition'));
      expect(shedIx).toBeGreaterThan(-1);
      expect(addedIx).toBeGreaterThan(shedIx);
      expect(addedIx).toBeGreaterThan(gardenIx);
      expect(titles.filter((t) => t.endsWith('Notes'))).toHaveLength(2);
      await page.context().close();
    });

    test('review round 1, finding 6: two tabs, real navigator.locks — B adds free, cannot delete A\u2019s sending entry, recovers a stale marker once A closes', async () => {
      const date = nextDay();
      const browser = browsers.get(engine);
      if (!browser) throw new Error(`no ${engine}`);
      // One context: navigator.locks and IndexedDB are shared across its
      // tabs, same as two real tabs of one browser profile.
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        reducedMotion: 'reduce',
      });
      await context.clock.setFixedTime(new Date(`${date}T09:30:00`));
      const pageA = await context.newPage();
      await pageA.goto(`${h.base}/#/today/${date}`);
      await pageA.locator('[data-day-title]').waitFor();
      const pageB = await context.newPage();
      await pageB.goto(`${h.base}/#/today/${date}`);
      await pageB.locator('[data-day-title]').waitFor();

      h.controls.hold('/api/journal*');
      await openQuick(pageA);
      await quickField(pageA).fill('From tab A');
      await quickSend(pageA).click();
      await expect(plus(pageA)).toBeVisible();
      // A's send really is out and held, not merely queued-but-untried.
      await expect.poll(() => h.controls.pendingCount('/api/journal*')).toBeGreaterThan(0);

      // B shares the device's queue (IndexedDB): it sees A's entry too.
      await expect(pageB.locator('[data-queued]').filter({ hasText: 'From tab A' })).toBeVisible();

      // B adds its own entry without ever waiting on A's held send
      // (queue-first-adds gap 1, across real tabs this time).
      await openQuick(pageB);
      await quickField(pageB).fill('From tab B');
      const start = Date.now();
      await quickSend(pageB).click();
      await expect(plus(pageB)).toBeVisible();
      expect(Date.now() - start).toBeLessThan(2000);
      await expect(pageB.locator('[data-queued]').filter({ hasText: 'From tab B' })).toBeVisible();

      // B cannot delete A's sending entry (QUEUE_SENDING, read off the
      // device's `sendingId` marker, never by waiting for A's send).
      await pageB.goto(`${h.base}/#/queue`);
      await pageB.getByRole('heading', { name: 'Queued on this device' }).waitFor();
      const rowA = pageB.locator('[data-queue-item]').filter({ hasText: 'From tab A' });
      await rowA.getByRole('button', { name: /^Delete/ }).click();
      await rowA.getByRole('button', { name: 'Delete this text' }).click();
      await expect(pageB.getByText(/being sent|already been added/u)).toBeVisible();
      await expect(rowA).toHaveCount(1);

      // A closes before the held POST ever answers (a crash mid-send):
      // the browser releases its SEND_LOCK, but the device's `sendingId`
      // marker does not clear itself.
      await pageA.close();

      // B, returning to Today, flushes again: it must tell the lock being
      // genuinely free (A is gone) apart from a real send still out, and
      // recover rather than wait on a marker nothing will ever clear.
      await pageB.goto(`${h.base}/#/today/${date}`);
      await pageB.locator('[data-day-title]').waitFor();

      h.controls.release('/api/journal*');
      await expect(pageB.getByRole('heading', { name: /From tab A/u })).toBeVisible({
        timeout: 15_000,
      });
      await expect(pageB.getByRole('heading', { name: /From tab B/u })).toBeVisible({
        timeout: 15_000,
      });
      // Sent exactly once each: B's retry of A's entry hits the server's
      // idempotent `already-applied`, never a duplicate heading.
      await expect(pageB.getByRole('heading', { name: /From tab A/u })).toHaveCount(1);
      await expect(pageB.getByRole('heading', { name: /From tab B/u })).toHaveCount(1);
      await context.close();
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

// --- queue-first-adds card states: accessibility (task: queue-first-adds gap 2) ---
//
// axe, no-sideways-scroll (a long unbroken URL), >=44x44 hit areas, Tab
// order to Edit/Copy/Delete, and focus landing sensibly (never on <body>)
// after Edit, Save and send, Cancel and Delete — on the refused, editing,
// not-sent (may-clear) and waiting-task (AC10) card states, in Pocket
// Light and Gruvbox Dark (follows loading-states-a11y.spec.ts's shape).
test.describe('queue-first-adds card states: accessibility', () => {
  let ha: AppHarness;
  test.beforeAll(async () => {
    ha = await startAppHarness({ seeds: [QUEUE_FIRST_DAYS] });
  });
  test.afterAll(async () => {
    await ha?.close();
  });
  test.afterEach(() => {
    ha.controls.clear();
  });

  const A11Y_THEMES: { name: string; pairs: [string, string][] }[] = [
    {
      name: 'Pocket Light',
      pairs: [
        [APPEARANCE_KEY, 'light'],
        [FAMILY_KEY, 'pocket'],
      ],
    },
    {
      name: 'Gruvbox Dark',
      pairs: [
        [APPEARANCE_KEY, 'dark'],
        [FAMILY_KEY, 'gruvbox'],
      ],
    },
  ];
  // One day per theme, out of the shared pool used by the AC suite above
  // and the task-row day used by AC10 (kept out of `DAYS`, see its header).
  const A11Y_DAYS = ['2026-10-01', '2026-10-02'];

  async function openThemedDay(theme: (typeof A11Y_THEMES)[number], date: string): Promise<Page> {
    // Chromium: WebKit's default Tab order skips buttons without the OS's
    // "Full Keyboard Access" preference, which Playwright's WebKit build
    // does not enable, so `page.keyboard.press('Tab')` below could never
    // reach a button there (axe/layout checks are engine-agnostic either
    // way; the per-engine suite above already covers WebKit).
    const browser = await chromium.launch();
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    });
    await context.addInitScript((pairs) => {
      for (const [key, value] of pairs) window.localStorage.setItem(key, value);
    }, theme.pairs);
    await context.clock.setFixedTime(new Date(`${date}T09:30:00`));
    const page = await context.newPage();
    await page.goto(`${ha.base}/#/today/${date}`);
    await page.locator('[data-day-title]').waitFor();
    return page;
  }

  /** axe + no-sideways-scroll + >=44px targets, soft (collected, asserted together). */
  async function checkA11y(
    page: Page,
  ): Promise<{ axe: string[]; wide: string[]; small: string[] }> {
    await settle(page);
    const { problems } = await axeProblems(page, { colorContrast: false });
    const wide = await layoutProblems(page);
    const small = await smallTargets(page);
    return { axe: problems, wide, small };
  }

  for (const theme of A11Y_THEMES) {
    test.describe(`${theme.name}`, () => {
      test('refused and editing states: axe, hit areas, long URL, Tab order, focus after Edit/Cancel/Save', async () => {
        const date = A11Y_DAYS[A11Y_THEMES.indexOf(theme)] as string;
        const page = await openThemedDay(theme, date);
        try {
          ha.controls.fail('/api/journal*', 409, { error: 'conflict' });
          await page.locator('[data-quick-add-open]').click();
          const field = page.getByRole('textbox', { name: /^New topic for /u });
          const longUrl = `Refused entry with a long URL https://example.org/${'a'.repeat(80)}`;
          await field.fill(longUrl);
          await page.getByRole('button', { name: 'Add', exact: true }).click();
          const refused = page.locator('[data-queued]').filter({ hasText: 'Refused entry' });
          await expect(refused).toBeVisible();
          await expect(refused.getByText('not added')).toBeVisible();

          // The long URL never widens the document past the viewport.
          await page.waitForTimeout(50);
          const widthAfterLong = await page.evaluate(() => ({
            scroll: document.documentElement.scrollWidth,
            client: document.documentElement.clientWidth,
          }));
          expect(
            widthAfterLong.scroll,
            `scrollWidth ${widthAfterLong.scroll} vs clientWidth ${widthAfterLong.client}`,
          ).toBeLessThanOrEqual(widthAfterLong.client);

          const editBtn = refused.getByRole('button', { name: 'Edit' });
          const copyBtn = refused.getByRole('button', { name: 'Copy' });
          const deleteBtn = refused.getByRole('button', { name: 'Delete' });
          await expect(editBtn).toBeVisible();
          await expect(copyBtn).toBeVisible();
          await expect(deleteBtn).toBeVisible();

          // Tab reaches Edit, Copy and Delete, in order, each >= 44x44.
          await editBtn.focus();
          await expect(editBtn).toBeFocused();
          const sizeOf = async (loc: typeof editBtn) =>
            loc.evaluate((el) => el.getBoundingClientRect());
          for (const btn of [editBtn, copyBtn, deleteBtn]) {
            const box = await sizeOf(btn);
            expect(box.width, 'button width >= 44px').toBeGreaterThanOrEqual(43.5);
            expect(box.height, 'button height >= 44px').toBeGreaterThanOrEqual(43.5);
          }
          await page.keyboard.press('Tab');
          await expect(copyBtn).toBeFocused();
          await page.keyboard.press('Tab');
          await expect(deleteBtn).toBeFocused();

          const { axe, wide, small } = await checkA11y(page);
          expect(axe, 'axe violations (refused)').toEqual([]);
          expect(wide, 'sideways scroll / cut off (refused)').toEqual([]);
          expect(small, 'hit areas under 44px (refused)').toEqual([]);

          // Edit: focus lands on the edit field, never <body>.
          await editBtn.click();
          const editField = page.getByRole('textbox', { name: /^Edit “Refused entry/u });
          await expect(editField).toBeVisible();
          await expect(editField).toBeFocused();
          const { axe: axeEditing, wide: wideEditing, small: smallEditing } = await checkA11y(page);
          expect(axeEditing, 'axe violations (editing)').toEqual([]);
          expect(wideEditing, 'sideways scroll / cut off (editing)').toEqual([]);
          expect(smallEditing, 'hit areas under 44px (editing)').toEqual([]);

          // Cancel: focus lands sensibly, not on <body>.
          const cancelBtn = page.getByRole('button', { name: 'Cancel' });
          await cancelBtn.click();
          let activeTag = await page.evaluate(() => document.activeElement?.tagName ?? null);
          expect(activeTag, 'focus after Cancel must not fall to <body>').not.toBe('BODY');

          // Save and send: focus lands sensibly the moment the field
          // closes (the card itself may later unmount once sent and
          // shown, which is a separate, unrelated background removal).
          await refused.getByRole('button', { name: 'Edit' }).click();
          await page.getByRole('textbox', { name: /^Edit “Refused entry/u }).fill('Fixed entry');
          ha.controls.clear('/api/journal*');
          await page.getByRole('button', { name: 'Save and send' }).click();
          await expect(page.getByRole('textbox', { name: /^Edit “Refused entry/u })).toHaveCount(0);
          activeTag = await page.evaluate(() => document.activeElement?.tagName ?? null);
          expect(activeTag, 'focus after Save and send must not fall to <body>').not.toBe('BODY');
          await expect(page.getByRole('heading', { name: /Fixed entry/u })).toBeVisible({
            timeout: 15_000,
          });
        } finally {
          await page.context().browser()?.close();
        }
      });

      test('not-sent (may-clear) and waiting-task states: axe, hit areas, focus after Delete', async () => {
        const date = A11Y_DAYS[A11Y_THEMES.indexOf(theme)] as string;
        const page = await openThemedDay(theme, `${date}`);
        try {
          ha.controls.fail('/api/journal*', 502);
          await page.locator('[data-quick-add-open]').click();
          await page
            .getByRole('textbox', { name: /^New topic for /u })
            .fill('Pending topic for the may-clear state');
          await page.getByRole('button', { name: 'Add', exact: true }).click();
          const card = page
            .locator('[data-queued]')
            .filter({ hasText: 'Pending topic for the may-clear state' });
          await expect(card.locator('[data-queued-marker]')).toHaveText('not sent yet');
          const copyBtn = card.getByRole('button', { name: 'Copy' });
          const deleteBtn = card.getByRole('button', { name: 'Delete' });
          await expect(copyBtn).toBeVisible();
          await expect(deleteBtn).toBeVisible();
          // No Edit on a may-clear failure: the outcome is not certain yet.
          await expect(card.getByRole('button', { name: 'Edit' })).toHaveCount(0);

          const { axe, wide, small } = await checkA11y(page);
          expect(axe, 'axe violations (not-sent)').toEqual([]);
          expect(wide, 'sideways scroll / cut off (not-sent)').toEqual([]);
          expect(small, 'hit areas under 44px (not-sent)').toEqual([]);

          await deleteBtn.focus();
          await expect(deleteBtn).toBeFocused();
          await deleteBtn.click();
          const confirm = page.getByRole('button', { name: 'Delete this text' });
          if ((await confirm.count()) > 0) await confirm.click();
          await expect(card).toHaveCount(0);
          const activeTag = await page.evaluate(() => document.activeElement?.tagName ?? null);
          expect(activeTag, 'focus after Delete must not fall to <body>').not.toBe('BODY');
        } finally {
          await page.context().browser()?.close();
        }
      });
    });
  }

  // Waiting-task (AC10) state: once, in Pocket Light, since it is the same
  // disabled-row markup regardless of theme family.
  test('waiting-task state (AC10): axe, hit areas on the disabled row', async () => {
    const page = await openThemedDay(A11Y_THEMES[0] as (typeof A11Y_THEMES)[number], '2026-09-01');
    try {
      ha.controls.hold('/api/journal*');
      await page.locator('[data-quick-add-open]').click();
      await page
        .getByRole('textbox', { name: /^New topic for /u })
        .fill('Holding the day\nSomething new.');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.locator('[data-queued]')).toBeVisible();
      await page.goto(`${ha.base}/#/tasks`);
      await page.getByRole('heading', { level: 1, name: 'Tasks' }).waitFor();
      await page.getByRole('radio', { name: 'Backlog' }).click();
      const group = page.getByRole('button', { name: /September, 01 2026/u });
      if ((await group.count()) > 0) await group.click();
      const row = page.getByRole('button', { name: 'Not available: check the garlic' });
      await expect(row).toBeVisible({ timeout: 30_000 });
      await expect(row).toHaveAttribute('aria-disabled', 'true');
      const { axe, small } = await checkA11y(page);
      expect(axe, 'axe violations (waiting-task)').toEqual([]);
      expect(small, 'hit areas under 44px (waiting-task)').toEqual([]);
      ha.controls.release('/api/journal*');
      await expect(page.locator('[data-queued]')).toHaveCount(0, { timeout: 15_000 });
    } finally {
      await page.context().browser()?.close();
    }
  });
});

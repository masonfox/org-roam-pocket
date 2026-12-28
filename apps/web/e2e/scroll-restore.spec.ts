/**
 * loading-continuity (t_8717d38c), tasks.md 7.3: scroll position on return
 * (design 6, session-preview spec "Scroll position on return") for a long
 * note and a long day, by Back and by opening again, with an identical and
 * a changed server answer, in WebKit (the iPhone's engine) and Chromium.
 *
 * Scrolling uses a real mouse wheel (`page.mouse.wheel`), not
 * `scrollIntoView`: headless Chromium does not reliably fire a `scroll`
 * event for the latter, which this feature (like a real user's scroll)
 * depends on.
 */
import { chromium, expect, test, webkit, type Browser, type Page } from '@playwright/test';
import { join } from 'node:path';
import { startAppHarness, WEB_ROOT, type AppHarness } from './app-harness.ts';

const SCROLL_LONG = join(WEB_ROOT, '..', '..', 'fixtures', 'scroll-long');
const LONG_NOTE_FILE = 'permanent/long_note.org';

let h: AppHarness;
const browsers = new Map<string, Browser>();

test.beforeAll(async () => {
  h = await startAppHarness({ seeds: [SCROLL_LONG] });
  browsers.set('chromium', await chromium.launch());
  browsers.set('webkit', await webkit.launch());
});
test.afterAll(async () => {
  for (const b of browsers.values()) await b.close();
  await h?.close();
});

async function openPage(engine: 'chromium' | 'webkit'): Promise<Page> {
  const browser = browsers.get(engine);
  if (!browser) throw new Error(`no ${engine}`);
  // The iPhone's viewport for WebKit; Chromium gets the same so the two are comparable.
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  return context.newPage();
}

const apiResponse = (page: Page, method: string, path: RegExp) =>
  page.waitForResponse(
    (r) => r.request().method() === method && path.test(new URL(r.url()).pathname),
  );

/**
 * Opens Today first and waits for its opening pull (sync-and-conflict "Pull
 * on open") to finish, exactly as `note-preview-return.spec.ts` does: a
 * write race with that pull's own generation bump (design 3) would
 * otherwise refuse the very preview offer this spec relies on.
 */
async function openReady(page: Page, hash: string): Promise<void> {
  const opened = [
    apiResponse(page, 'POST', /\/api\/sync$/u),
    apiResponse(page, 'GET', /\/api\/sync$/u),
  ];
  await page.goto(`${h.base}/#/today`);
  await Promise.all(opened);
  await page.goto(`${h.base}/${hash}`);
}

/** A middling heading's current top, in CSS pixels from the viewport top. */
async function topOf(page: Page, heading: string): Promise<number> {
  const box = await page.getByRole('heading', { name: heading }).first().boundingBox();
  if (!box) throw new Error(`"${heading}" not visible`);
  return box.y;
}

/** A real mouse wheel scroll, so the app's own `scroll` listener sees it (unlike `scrollIntoView`). */
async function wheelDown(page: Page, amount: number): Promise<void> {
  await page.mouse.move(195, 400);
  await page.mouse.wheel(0, amount);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  // DEBUG: prove/disprove WebKit momentum scrolling after the wheel event.
  const samples: number[] = [];
  for (let i = 0; i < 6; i++) {
    samples.push(await page.evaluate(() => window.scrollY));
    await page.waitForTimeout(150);
  }
  console.log('DEBUG wheelDown settle samples', JSON.stringify(samples));
}

test.describe('scroll position on return: a long note', () => {
  for (const engine of ['chromium', 'webkit'] as const) {
    test(`by Back, identical answer, stays within 2px (${engine})`, async () => {
      const page = await openPage(engine);
      page.on('console', (m) => console.log(`[PAGE ${engine}]`, m.text()));
      const id = h.idOfFile(LONG_NOTE_FILE);
      await openReady(page, `#/note/${id}`);
      await page.getByRole('heading', { level: 1, name: 'Long Garden Journal' }).waitFor();
      await wheelDown(page, 1200);
      const before = await topOf(page, 'Section 10');
      await page.evaluate(() => {
        console.log(
          'DEBUG before',
          JSON.stringify({
            innerWidth: window.innerWidth,
            clientWidth: document.documentElement.clientWidth,
            fontsReady: document.fonts?.status,
            fontsSize: document.fonts?.size,
          }),
        );
      });

      await page.getByRole('link', { name: 'Today' }).first().click();
      await page.getByRole('heading', { level: 1, name: 'Today' }).waitFor();
      await page.goBack();
      await page.getByRole('heading', { level: 1, name: 'Long Garden Journal' }).waitFor();
      await page.evaluate(() => {
        console.log(
          'DEBUG after-waitFor',
          JSON.stringify({
            innerWidth: window.innerWidth,
            clientWidth: document.documentElement.clientWidth,
            fontsReady: document.fonts?.status,
            fontsSize: document.fonts?.size,
            scrollY: window.scrollY,
          }),
        );
      });
      let lastDiff = -1;
      let polls = 0;
      await expect
        .poll(async () => {
          const diff = Math.abs((await topOf(page, 'Section 10')) - before);
          polls++;
          if (diff !== lastDiff || polls % 20 === 0) {
            lastDiff = diff;
            const debug = await page.evaluate(() => {
              const headings = [...document.querySelectorAll('.org-heading[id]')].map((el) => {
                const r = el.getBoundingClientRect();
                return { text: el.textContent?.trim().slice(0, 20), top: Math.round(r.top) };
              });
              return {
                headings,
                scrollY: window.scrollY,
                bodyScrollHeight: document.body.scrollHeight,
                readyState: document.readyState,
              };
            });
            console.log('DEBUG poll', JSON.stringify({ diff, before, polls, ...debug }));
          }
          return diff;
        })
        .toBeLessThanOrEqual(2);
      await page.context().close();
    });

    test(`by opening again, identical answer, stays within 2px (${engine})`, async () => {
      const page = await openPage(engine);
      const id = h.idOfFile(LONG_NOTE_FILE);
      await openReady(page, `#/note/${id}`);
      await page.getByRole('heading', { level: 1, name: 'Long Garden Journal' }).waitFor();
      await wheelDown(page, 1700);
      const before = await topOf(page, 'Section 14');

      await page.goto(`${h.base}/#/today`);
      await page.getByRole('heading', { level: 1, name: 'Today' }).waitFor();
      await page.goto(`${h.base}/#/note/${id}`);
      await page.getByRole('heading', { level: 1, name: 'Long Garden Journal' }).waitFor();
      await expect
        .poll(async () => Math.abs((await topOf(page, 'Section 14')) - before))
        .toBeLessThanOrEqual(2);
      await page.context().close();
    });

    test(`by Back, a changed answer keeps the same heading's place (${engine})`, async () => {
      const page = await openPage(engine);
      const id = h.idOfFile(LONG_NOTE_FILE);
      await openReady(page, `#/note/${id}`);
      await page.getByRole('heading', { level: 1, name: 'Long Garden Journal' }).waitFor();
      await wheelDown(page, 1000);
      const before = await topOf(page, 'Section 08');

      await page.getByRole('link', { name: 'Today' }).first().click();
      await page.getByRole('heading', { level: 1, name: 'Today' }).waitFor();
      // Emacs changes the note's body (not the heading text) while away; a
      // periodic pull is simulated so the server already knows of it. The
      // replacement text includes the engine, so re-running this test for
      // the other engine (same shared note) finds a fresh line to match.
      const original = h.blob(LONG_NOTE_FILE) ?? '';
      const changed = `Row eight, rewritten by Emacs (${engine}).`;
      const updated = original.replace(/^Row eight.*$/mu, changed);
      if (updated === original) throw new Error('"Row eight..." line not found to replace');
      await h.remote.emacs.commit(LONG_NOTE_FILE, updated);
      await page.request.post(`${h.base}/api/sync`, { data: { push: false } });

      await page.goBack();
      await page.getByRole('heading', { level: 1, name: 'Long Garden Journal' }).waitFor();
      await expect(page.getByText(changed)).toBeVisible();
      await expect
        .poll(async () => Math.abs((await topOf(page, 'Section 08')) - before))
        .toBeLessThanOrEqual(2);
      await page.context().close();
    });
  }
});

test.describe('scroll position on return: a long day', () => {
  for (const engine of ['chromium', 'webkit'] as const) {
    test(`by Back, identical answer, stays within 2px (${engine})`, async () => {
      const page = await openPage(engine);
      await openReady(page, '#/today/2026-11-01');
      await page.getByText('First entry of the long day.').waitFor();
      await wheelDown(page, 1400);
      const before = await topOf(page, 'Topic 12');

      await page.getByRole('link', { name: 'Find' }).first().click();
      await page.getByRole('searchbox').waitFor();
      await page.goBack();
      await page.getByText('First entry of the long day.').waitFor();
      await expect
        .poll(async () => Math.abs((await topOf(page, 'Topic 12')) - before))
        .toBeLessThanOrEqual(2);
      await page.context().close();
    });

    test(`by opening again, identical answer, stays within 2px (${engine})`, async () => {
      const page = await openPage(engine);
      await openReady(page, '#/today/2026-11-01');
      await page.getByText('First entry of the long day.').waitFor();
      await wheelDown(page, 1900);
      const before = await topOf(page, 'Topic 16');

      await page.goto(`${h.base}/#/find`);
      await page.getByRole('searchbox').waitFor();
      await page.goto(`${h.base}/#/today/2026-11-01`);
      await page.getByText('First entry of the long day.').waitFor();
      await expect
        .poll(async () => Math.abs((await topOf(page, 'Topic 16')) - before))
        .toBeLessThanOrEqual(2);
      await page.context().close();
    });
  }
});

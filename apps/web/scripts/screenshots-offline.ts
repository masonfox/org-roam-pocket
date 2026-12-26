/**
 * Regenerates docs/screenshots/batch11/ (offline cache and queue; tasks 11.1
 * to 11.4) from the BUILT app, with its service worker, against the REAL API
 * (e2e/harness.ts: a temporary local bare remote seeded from
 * fixtures/read-view and fixtures/journal-days, deleted afterwards), in
 * Playwright Chromium. These are harness captures, not device captures.
 *
 * Every capture is a fresh browser context: the app is opened online first
 * (the service worker installs and the device copy of the notes is made),
 * then the network is switched off (`context.setOffline`) and the state is
 * made the way a person would make it. A failed flush is made with the
 * temporary remote refusing pushes (a pre-receive hook), then removed.
 *
 * `SHOT_ONLY=<slug>` captures one state only (the README then lists only it:
 * for trying a state, not for publishing).
 *
 * Needs Chromium for Playwright once: `npx playwright install chromium`.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { format, resolveConfig } from 'prettier';
import { startHarness, WEB_ROOT, type Harness } from '../e2e/harness.ts';
import { publishDir } from './publish-dir.ts';
import { auditTouchTargets } from './touch-audit.ts';

const OUT_DIR = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'batch11');
const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];
/** Inline links in running text are exempt, as in screenshots-read.ts. */
const INLINE = '[data-inline]';
const CLOCK = new Date(2026, 11, 14, 9, 30);

interface View {
  width: number;
  height: number;
  phone: boolean;
  slug: string;
}

const VIEWS: View[] = [
  { width: 390, height: 844, phone: true, slug: 'phone' },
  { width: 820, height: 1180, phone: false, slug: 'ipad' },
  { width: 1280, height: 800, phone: false, slug: 'desktop' },
];

interface State {
  slug: string;
  task: string;
  shows: string;
  /** Where the app is opened online first (the copy is made there). */
  warm: (h: Harness) => string;
  /** Puts the page in this state (online at `warm` on entry). */
  run: (page: Page, ctx: BrowserContext, h: Harness) => Promise<void>;
}

const noteHash = (h: Harness, title: string) => `#/note/${encodeURIComponent(h.idOf(title))}`;
const status = (page: Page, kind: string) =>
  page.locator(`[data-status="${kind}"]:visible`).first().waitFor();

/** Offline, then a fresh load of `hash` (the shell from the worker, the data from the device). */
async function offlineAt(page: Page, ctx: BrowserContext, h: Harness, hash: string) {
  await ctx.setOffline(true);
  await page.goto(`${h.base}/${hash}`);
  await page.reload();
}

/** Today's new-topic field (a phone's opens from its + button), filled and added. */
async function addTopic(page: Page, text: string) {
  const plus = page.locator('[data-quick-add-open]');
  const phone = (await plus.count()) > 0;
  if (phone) await plus.click();
  await page.getByRole('textbox', { name: 'New topic for today' }).fill(text);
  await page.getByRole('button', { name: phone ? 'Add' : 'Add to today', exact: true }).click();
}

/** Two entries queued on Today offline: a topic, and a line under Frost. */
async function queueTwo(page: Page) {
  await addTopic(page, 'Seed order\nOnions, leeks and broad beans.');
  await page.locator('[data-queued]').first().waitFor();
  await page.getByRole('button', { name: 'More actions for “Frost”' }).click();
  await page
    .getByRole('menuitem', { name: 'Add under' })
    .or(page.getByRole('button', { name: 'Add under' }))
    .click();
  await page
    .getByRole('textbox', { name: 'New subtopic under Frost' })
    .fill('Fleece checked\nStill pegged down at noon.');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByText('queued · under Frost').waitFor();
}

const STATES: State[] = [
  {
    slug: 'read-offline',
    task: '11.1',
    shows:
      'A note read with the network off: the app shell from the service worker, the note from this device, "From cache · saved on this device just now" under the header',
    warm: (h) => noteHash(h, 'Pat Sample'),
    run: async (page, ctx, h) => {
      await offlineAt(page, ctx, h, noteHash(h, 'Pat Sample'));
      await page.locator('[data-from-cache]').waitFor();
    },
  },
  {
    slug: 'not-yet-cached',
    task: '11.1',
    shows:
      'Offline, a link to a note added after the last sync: "This note is not available offline." and why',
    warm: () => '#/',
    run: async (page, ctx, h) => {
      await offlineAt(page, ctx, h, '#/note/note-added-after-sync');
      await page.getByText('This note is not available offline.').waitFor();
    },
  },
  {
    slug: 'today-queued',
    task: '11.2',
    shows:
      'Today offline with two queued entries: the sentence "Offline. Reading from cache; new journal text is queued." and "Editing needs a connection.", the pencils disabled, a subtopic under Frost marked "queued · under Frost", a new topic at the end marked "queued", and the status "2 queued"',
    warm: () => '#/',
    run: async (page, ctx, h) => {
      await offlineAt(page, ctx, h, '#/');
      await page.getByText(/Hard frost overnight/u).waitFor();
      await queueTwo(page);
      await status(page, 'queued');
    },
  },
  {
    slug: 'queue-list',
    task: '11.4',
    shows:
      'The queue (from the "2 queued" status): each entry\'s day, where it goes, its text and when it was captured, and Delete; the first entry\'s Delete pressed, asking "Delete this text? It cannot be undone."',
    warm: () => '#/',
    run: async (page, ctx, h) => {
      await offlineAt(page, ctx, h, '#/');
      await page.getByText(/Hard frost overnight/u).waitFor();
      await queueTwo(page);
      await page.locator('[data-status="queued"]:visible').first().click();
      await page.getByRole('heading', { name: 'Queued on this device' }).waitFor();
      await page.getByRole('button', { name: 'Delete “Seed order”' }).click();
      await page.getByText('Delete this text? It cannot be undone.').waitFor();
    },
  },
  {
    slug: 'more-offline',
    task: '11.1, 11.4',
    shows:
      'Settings offline with one entry queued: Queued 1 with Show, and the Offline section: the notes kept on this device, and Storage ("Kept: the browser will not clear it", asked with the first queued text)',
    warm: () => '#/',
    run: async (page, ctx, h) => {
      await offlineAt(page, ctx, h, '#/');
      await page.getByText(/Hard frost overnight/u).waitFor();
      await addTopic(page, 'Seed order');
      await page.locator('[data-queued]').first().waitFor();
      await page.goto(`${h.base}/#/settings/offline`);
      await page.locator('[data-persistence]').waitFor();
    },
  },
  {
    slug: 'new-offline',
    task: '11.2',
    shows:
      'New offline: the template cards disabled with "Creating notes needs a connection"; "Or add a topic to today\'s journal" stays enabled',
    warm: () => '#/',
    run: async (page, ctx, h) => {
      await offlineAt(page, ctx, h, '#/new');
      await page.getByText('Creating notes needs a connection').first().waitFor();
    },
  },
  {
    slug: 'edit-offline',
    task: '11.2',
    shows:
      'A note\'s Edit offline: "Editing needs a connection" with "Add to today\'s journal instead" (it opens Today\'s composer with the note\'s link) and "Back to Read"',
    warm: (h) => noteHash(h, 'Compost basics'),
    run: async (page, ctx, h) => {
      await offlineAt(page, ctx, h, noteHash(h, 'Compost basics'));
      await page.getByRole('heading', { level: 1, name: 'Compost basics' }).waitFor();
      await page.getByRole('radio', { name: 'Edit' }).click();
      await page.getByRole('button', { name: "Add to today's journal instead" }).waitFor();
    },
  },
  {
    slug: 'add-instead',
    task: '11.2',
    shows:
      "After \"Add to today's journal instead\": Today's composer opened with the note's link prefilled as [[id:<ID>][Compost basics]]",
    warm: (h) => noteHash(h, 'Compost basics'),
    run: async (page, ctx, h) => {
      await offlineAt(page, ctx, h, noteHash(h, 'Compost basics'));
      await page.getByRole('heading', { level: 1, name: 'Compost basics' }).waitFor();
      await page.getByRole('radio', { name: 'Edit' }).click();
      await page.getByRole('button', { name: "Add to today's journal instead" }).click();
      const field = page.getByRole('textbox', { name: 'New topic for today' });
      await field.waitFor();
      await page.waitForFunction(() =>
        (
          document.querySelector(
            'textarea[aria-label="New topic for today"]',
          ) as HTMLTextAreaElement | null
        )?.value.startsWith('[[id:'),
      );
    },
  },
  {
    slug: 'flush-failed',
    task: '11.3',
    shows:
      'A flush the remote refused (pre-receive hook on the temporary remote): the Not synced detail lists the queued entry with its reason under "Queued on this device, not added yet", with Show queued items and Retry now; the status shows Not synced',
    warm: () => '#/',
    run: async (page, ctx, h) => {
      await offlineAt(page, ctx, h, '#/');
      await page.getByText(/Hard frost overnight/u).waitFor();
      await addTopic(page, 'Seed order');
      await page.locator('[data-queued]').first().waitFor();
      h.refusePushes(true);
      try {
        await ctx.setOffline(false);
        await status(page, 'not-synced');
      } finally {
        h.refusePushes(false);
      }
      await page.locator('[data-status="not-synced"]:visible').first().click();
      await page.locator('[data-queue-failed]').waitFor();
    },
  },
];

interface Shot {
  file: string;
  view: View;
  theme: Theme;
  state: State;
}

const SHOTS: Shot[] = STATES.filter(
  (s) => !process.env.SHOT_ONLY || s.slug === process.env.SHOT_ONLY,
).flatMap((state) =>
  VIEWS.flatMap((view) =>
    THEMES.map((theme): Shot => ({
      file: `11-${state.slug}-${view.slug}-${view.width}-${theme}.png`,
      view,
      theme,
      state,
    })),
  ),
);

/** As in screenshots-picker.ts: finish running animations, then paint two frames. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let round = 0; round < 10; round++) {
      const running = document.getAnimations().filter((a) => a.playState !== 'finished');
      if (running.length === 0) break;
      for (const a of running) {
        try {
          a.finish();
        } catch {
          a.cancel();
        }
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
}

/** The worker controls the page and the device holds the copy of the notes. */
async function warmed(page: Page): Promise<void> {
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
  // Polled with evaluate (awaited): waitForFunction would take the promise itself as truthy.
  for (;;) {
    const copied = await page.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          const req = indexedDB.open('orp-offline');
          req.onsuccess = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('kv')) {
              db.close();
              return resolve(false);
            }
            const get = db.transaction('kv').objectStore('kv').get('copy');
            get.onsuccess = () => {
              db.close();
              resolve(get.result !== undefined);
            };
            get.onerror = () => {
              db.close();
              resolve(false);
            };
          };
          req.onerror = () => resolve(false);
        }),
    );
    if (copied) return;
    await page.waitForTimeout(250);
  }
}

function readme(shots: Shot[]): string {
  const rows = shots.map(
    (s) =>
      `| \`${s.file}\` | ${s.state.task} | ${s.view.width}px | ${s.theme} | ${s.state.shows} |`,
  );
  return [
    '# Batch 11 screenshots (offline cache and queue)',
    '',
    'These are **harness captures, not device captures**: Playwright Chromium (headless) against the',
    'built app (with its service worker) served by `vite preview`, with `/api` proxied (review proxy)',
    'to the real API (`buildApp`, `NotesRepo`, `ServedIndex`, writes enabled) over a temporary local',
    'bare remote seeded from `fixtures/read-view/` and `fixtures/journal-days/` and deleted afterwards.',
    'Regenerate with `npm run screenshots` (script: `apps/web/scripts/screenshots-offline.ts`).',
    '',
    '- **390×844** (scale 2, touch), **820×1180** (scale 2, no touch), **1280×800** (scale 1).',
    '- The device clock is fixed to 14 December 2026, 09:30.',
    '- Each capture is a fresh browser: the app is opened online once (the service worker installs,',
    '  the device copy of the notes is made), then the network is switched off and the state is made',
    '  as a person would. The failed flush is made with the temporary remote refusing pushes.',
    '- Animations are finished before each capture; reduced motion is on. The harness checks every',
    '  visible control is at least 44×44 px. All content is invented sample text.',
    '',
    '| File | Task | Width | Theme | Shows |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

async function main(): Promise<void> {
  const h = await startHarness();
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const staging = join(dirname(OUT_DIR), `.batch11-staging-${process.pid}`);
  const backup = join(dirname(OUT_DIR), `.batch11-backup-${process.pid}`);
  try {
    browser = await chromium.launch();
    rmSync(staging, { recursive: true, force: true });
    mkdirSync(staging, { recursive: true });
    let touchFailures = 0;
    let touchMeasured = 0;
    for (const shot of SHOTS) {
      const { view, state } = shot;
      const ctx = await browser.newContext({
        viewport: { width: view.width, height: view.height },
        deviceScaleFactor: view.width < 1024 ? 2 : 1,
        hasTouch: view.phone,
        isMobile: view.phone,
        reducedMotion: 'reduce',
        colorScheme: 'light',
      });
      try {
        await ctx.clock.setFixedTime(CLOCK);
        await ctx.addInitScript((theme) => {
          window.localStorage.setItem('orp-theme', theme);
        }, shot.theme);
        const page = await ctx.newPage();
        await page.goto(`${h.base}/${state.warm(h)}`);
        await warmed(page);
        await state.run(page, ctx, h);
        await page.evaluate(() => document.fonts.ready);
        await settle(page);
        await page.screenshot({ path: join(staging, shot.file), caret: 'hide' });
        const [measured, failed] = await auditTouchTargets(page, shot.file, INLINE);
        touchMeasured += measured;
        touchFailures += failed;
      } finally {
        await ctx.close();
      }
      console.log(`captured ${shot.file}`);
    }
    if (touchFailures) {
      throw new Error(`touch-target audit failed: ${touchFailures} problem(s), see above`);
    }
    console.log(
      `touch targets ok: ${touchMeasured} visible controls measured, all at least 44x44 px`,
    );
    const readmePath = join(OUT_DIR, 'README.md');
    const options = { ...(await resolveConfig(readmePath)), filepath: readmePath };
    writeFileSync(join(staging, 'README.md'), await format(readme(SHOTS), options));
    publishDir(staging, OUT_DIR, backup);
    console.log(`wrote ${SHOTS.length} screenshots and README.md to ${OUT_DIR}`);
  } finally {
    rmSync(staging, { recursive: true, force: true });
    await browser?.close();
    await h.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

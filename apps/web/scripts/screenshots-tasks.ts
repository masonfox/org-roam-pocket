/**
 * Regenerates docs/screenshots/tasks-tab/ (task 8.2, OpenSpec `add-tasks-tab`):
 * every state of the approved mockup (decisions-v3.md "States recaptured",
 * S01 to S14) from the BUILT app against the REAL API: `npm run screenshots`
 * builds apps/web, then this script starts the API (`buildApp`, `NotesRepo`,
 * `ServedIndex`, an in-memory FTS store) over a local bare remote seeded from
 * fixtures, serves dist/ with `vite preview` proxying /api to it, and
 * captures with Playwright Chromium. These are harness captures, not device
 * captures, modelled on screenshots-today.ts / screenshots-find.ts /
 * screenshots-offline.ts.
 *
 * Five seeds, five short-lived API instances, run one after another (not
 * concurrently, so each gets the preview port to itself):
 *   - MAIN (writes enabled): fixtures/read-view + fixtures/journal-days plus
 *     fixtures/tasks-garden (tasks.md 4.1's own fixtures: garden_tasks.org
 *     and polytunnel_notes.org, kept out of the shared read-view and
 *     journal-days dirs so other fixture consumers keep their original
 *     counts) plus fixtures/tasks-screens-extra (a new, tasks-only note this
 *     script added so Backlog's "Later" group has real rows at the design's
 *     own clock; see that file's own header comment).
 *     Used for every state except the four below: nothing on it is pushed
 *     for real except S09's own completion, which is undone again before the
 *     browser context closes.
 *   - READONLY (writes disabled), the same seed: S07.
 *   - UNDO (writes enabled), the same seed again (its own clone): S09 only,
 *     so a real completion-then-undo never touches MAIN's data.
 *   - EMPTY (writes enabled), fixtures/tasks-empty (a new note with no TODO
 *     heading at all): S04, the brand-new-user zero-tasks state.
 *   - NOTHING_DUE (writes enabled), fixtures/tasks-nothing-due (a new note,
 *     every task undated or more than 7 days out): S05, Agenda empty with
 *     Backlog non-empty ("8 in Backlog", matching the note's own 8 tasks).
 *
 * Device clock: Sun 20 Dec 2026, 09:30 (decisions-v3.md's own capture
 * clock, ported from the prototype's capture-agenda.ts), not the Mon
 * 14 Dec clock the tasks-tab e2e spec uses; the same fixtures regroup
 * cleanly at the later date (more of garden_tasks.org's dated tasks land in
 * Overdue, which conveniently gives S02 a long list to cap and pin without
 * inventing yet another fixture).
 *
 * Needs Chromium for Playwright once: `npx playwright install chromium`.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { format, resolveConfig } from 'prettier';
import { preview, type PreviewServer } from 'vite';
import { NotesRepo } from '../../api/src/git/repo.ts';
import { ServedIndex } from '../../api/src/notes.ts';
import { FtsStore } from '../../api/src/search/store.ts';
import { buildApp, refreshIndex } from '../../api/src/server.ts';
import { APP_AUTHOR, BRANCH, makeRemote } from '../../api/test/bare-remote.ts';
import { apiProxy } from './api-proxy.ts';
import { publishDir } from './publish-dir.ts';
import { auditTouchTargets } from './touch-audit.ts';

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_DIR = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'tasks-tab');
const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures');
const SEED_MAIN = [
  join(FIXTURES, 'read-view'),
  join(FIXTURES, 'journal-days'),
  join(FIXTURES, 'tasks-garden'),
  join(FIXTURES, 'tasks-screens-extra'),
];
const SEED_EMPTY = [join(FIXTURES, 'tasks-empty')];
const SEED_NOTHING_DUE = [join(FIXTURES, 'tasks-nothing-due')];
/** Sun 20 Dec 2026, 09:30: decisions-v3.md's own capture clock. */
const CLOCK = new Date(2026, 11, 20, 9, 30);

interface ViewSpec {
  width: number;
  height: number;
  phone: boolean;
  scale: number;
  slug: string;
}
const V320: ViewSpec = { width: 320, height: 568, phone: true, scale: 2, slug: '320' };
const V390: ViewSpec = { width: 390, height: 844, phone: true, scale: 2, slug: '390' };
const V820: ViewSpec = { width: 820, height: 1180, phone: false, scale: 2, slug: '820' };
const V1280: ViewSpec = { width: 1280, height: 800, phone: false, scale: 1, slug: '1280' };

interface ThemeSpec {
  key: string;
  appearance: 'light' | 'dark';
  family: string;
}
const LIGHT: ThemeSpec = { key: 'light', appearance: 'light', family: 'pocket' };
const DARK: ThemeSpec = { key: 'dark', appearance: 'dark', family: 'pocket' };
const SEPIA: ThemeSpec = { key: 'sepia', appearance: 'light', family: 'sepia' };
const MODUS_DARK: ThemeSpec = { key: 'modus-dark', appearance: 'dark', family: 'modus' };
const LD = [LIGHT, DARK];

type ApiGroup = 'main' | 'undo' | 'empty' | 'nothingDue';

type Ready = 'tasks' | 'empty' | 'nothing-due';

interface Shot {
  file: string;
  view: ViewSpec;
  theme: ThemeSpec;
  api: ApiGroup;
  /** What to wait for once `#/tasks` loads, before `run` (default 'tasks': at least one row). */
  ready: Ready;
  /** Resizes the viewport to the content's full height before capturing (decisions-v3 "full length"). */
  full?: boolean;
  /** Runs right after the page is created, before `#/tasks` loads (route interception). */
  preNav?: (page: Page) => Promise<void>;
  shows: string;
  run: (page: Page, ctx: BrowserContext) => Promise<void>;
}

/** Opens `#/tasks` and waits for the screen to settle into `ready`'s state. */
async function openTasks(page: Page, base: string, ready: Ready = 'tasks'): Promise<void> {
  await page.goto(`${base}/#/tasks`);
  await page.getByRole('heading', { level: 1, name: 'Tasks' }).waitFor();
  if (ready === 'tasks') await page.locator('[data-task]').first().waitFor();
  else if (ready === 'empty') await page.getByText('No tasks yet', { exact: true }).waitFor();
  else await page.getByText('Nothing due').waitFor();
}

const backlog = (page: Page) => page.getByRole('radio', { name: 'Backlog' }).click();
const rowByTitle = (page: Page, title: string) =>
  page.locator('[data-task]').filter({ has: page.getByText(title, { exact: true }) });

function shotsFor(
  stem: string,
  shows: string,
  api: ApiGroup,
  views: readonly ViewSpec[],
  themes: readonly ThemeSpec[],
  run: Shot['run'],
  opts: { full?: boolean; ready?: Ready; preNav?: Shot['preNav'] } = {},
): Shot[] {
  return views.flatMap((view) =>
    themes.map((theme) => ({
      file: `${stem}-${view.width}-${theme.key}.png`,
      view,
      theme,
      api,
      full: opts.full ?? false,
      ready: opts.ready ?? 'tasks',
      ...(opts.preNav ? { preNav: opts.preNav } : {}),
      shows,
      run,
    })),
  );
}

const SHOTS: Shot[] = [
  // S01 Agenda happy path: every width the design named, plus Sepia and one
  // generated theme (Modus) at 390, plus iPad 820 (task 8.2's own extras
  // beyond decisions-v3's own widths).
  ...shotsFor(
    'S01-happy',
    'Agenda happy path: switch, chips with view counts, Overdue/Today/Next 7 days groups, two-line rows, the Backlog foot link',
    'main',
    [V390, V320, V1280, V820],
    LD,
    async () => undefined,
    { full: true },
  ),
  // S01 at 390, plain viewport (not full-length), light and dark: the design's
  // own S01-390-light.png is the plain 390x844 viewport, not resized to the
  // page's full content height, so the first screenful (and its whole-row
  // count, 6 in the design) is captured as the device actually shows it.
  ...[LIGHT, DARK].map((theme): Shot => ({
    file: `S01-happy-390-${theme.key}-viewport.png`,
    view: V390,
    theme,
    api: 'main',
    ready: 'tasks',
    shows:
      "Agenda happy path, the plain 390x844 viewport (not full-length): the design's own framing, to count whole rows on the first screen",
    run: async () => undefined,
  })),
  ...shotsFor(
    'S01-happy',
    'Agenda happy path in Sepia and the Modus generated theme (390 only)',
    'main',
    [V390],
    [SEPIA, MODUS_DARK],
    async () => undefined,
    { full: true },
  ),
  // S02 Agenda long list: Overdue over the cap, pinned header, scrolled.
  ...shotsFor(
    'S02-pinned-scrolled',
    'Agenda long list: Overdue over the 5-row cap, its header pinned under the eyebrow/desktop header while scrolled',
    'main',
    [V390, V1280],
    LD,
    async (page) => {
      await page.evaluate(() => window.scrollBy(0, 260));
      await page.waitForTimeout(50);
    },
  ),
  // S03 Backlog with one note expanded: a heading path, not the note name.
  ...shotsFor(
    'S03-backlog-note-expanded',
    'Backlog, "Polytunnel maintenance notes" expanded: its nested task shows the heading path "Structure › Doors" as line 2, not the note name',
    'main',
    [V390, V1280],
    LD,
    async (page) => {
      await backlog(page);
      await page.getByRole('heading', { level: 2, name: /^Unscheduled/u }).waitFor();
      await page.locator('[data-note]', { hasText: 'Polytunnel maintenance notes' }).click();
      await page.getByText('Structure › Doors').waitFor();
    },
  ),
  // S04 brand-new user, zero tasks anywhere: no switch, no chips.
  ...shotsFor(
    'S04-zero-tasks',
    'Brand-new user: no tasks anywhere, no switch and no chips, just the EmptyState',
    'empty',
    [V390, V1280],
    LD,
    async () => undefined,
    { ready: 'empty' },
  ),
  // S05 Agenda empty, Backlog not.
  ...shotsFor(
    'S05-agenda-empty',
    'Agenda empty, Backlog holds all 8: "Nothing due" with the Backlog count and "Open Backlog"',
    'nothingDue',
    [V390, V1280],
    LD,
    async () => undefined,
    { ready: 'nothing-due' },
  ),
  // S06 offline: the device reads its cached copy; completing is unavailable.
  ...shotsFor(
    'S06-offline',
    'Offline: "Offline. From cache, updated …", checkboxes disabled',
    'main',
    [V390],
    LD,
    async (page, ctx) => {
      // The worker must control the page and the device must hold the task list
      // before the network goes away, or the reload below has nothing to serve
      // (flaky on a fast runner otherwise: net::ERR_INTERNET_DISCONNECTED).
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
      for (;;) {
        const cached = await page.evaluate(
          () =>
            new Promise<boolean>((resolve) => {
              const req = indexedDB.open('orp-offline');
              req.onerror = () => resolve(false);
              req.onsuccess = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('kv')) {
                  db.close();
                  return resolve(false);
                }
                const get = db.transaction('kv').objectStore('kv').get('tasks');
                get.onsuccess = () => {
                  db.close();
                  resolve(get.result !== undefined);
                };
                get.onerror = () => {
                  db.close();
                  resolve(false);
                };
              };
            }),
        );
        if (cached) break;
        await page.waitForTimeout(100);
      }
      await ctx.setOffline(true);
      await page.reload();
      await page.locator('[data-task]').first().waitFor();
      await page.locator('[data-from-cache]').waitFor();
    },
  ),
  // S07 read-only: the server's checkout is blocked (GET /api/sync answers
  // `blocked`, as e2e/screens.ts's routeBlocked does for batch13's screens).
  ...shotsFor(
    'S07-read-only',
    'Read-only (blocked checkout): the checkbox disabled with the server\'s own "Saving is paused…" sentence',
    'main',
    [V390],
    LD,
    async (page) => {
      const row = page.locator('[data-task]').first();
      await row.getByRole('button', { name: /^Not available:/u }).click({ force: true });
      await row.getByRole('note').waitFor();
    },
    {
      preNav: async (page) => {
        // Both GET (the status query) and POST (the shell's periodic pull,
        // useSync.ts) must answer blocked: patching only GET lets the pull's
        // real, unblocked `details` race it and the read-only state flickers
        // back off within a second or two (confirmed by probing it directly).
        await page.route('**/api/sync', async (route) => {
          try {
            const res = await route.fetch();
            const body = (await res.json()) as Record<string, unknown>;
            const blocked = {
              error: 'blocked',
              message:
                'Saving is paused: the notes checkout has changes in no commit. Reading still works.',
            };
            if (route.request().method() === 'GET') {
              await route.fulfill({ response: res, json: { ...body, blocked } });
              return;
            }
            const details = body.details as Record<string, unknown> | undefined;
            await route.fulfill({
              response: res,
              json: details ? { ...body, details: { ...details, blocked } } : body,
            });
          } catch {
            // The page or context closed while this pull was in flight.
          }
        });
      },
    },
  ),
  // S08 repeating: disabled checkbox, "repeats +1w", the stated reason.
  ...shotsFor(
    'S08-repeating',
    'A real repeater ("Turn the compost tumbler"): disabled checkbox, "repeats +1w", "Repeating task. Complete it in Emacs." on tap',
    'main',
    [V390],
    LD,
    async (page) => {
      const row = rowByTitle(page, 'Turn the compost tumbler');
      await row.scrollIntoViewIfNeeded();
      await row.getByRole('button', { name: /^Not available:/u }).click({ force: true });
      await row.getByRole('note').waitFor();
    },
  ),
  // S10 sync conflict: the real save path, a 409 faked once for this page only (no write lands).
  // The conflicted task is the FIRST row in Overdue (as in the approved
  // capture, S10-390-light.png), so "Not completed: …" with Review and Try
  // again sit above the tab bar with nothing covering them: at this script's
  // clock (Sun 20 Dec, 09:30) garden_tasks.org's earliest-overdue task is
  // "Replace the drip irrigation tubing…" (SCHEDULED Dec 10), ahead of
  // "Top up the mulch…" (Dec 15) that the e2e spec uses at its own, earlier clock.
  ...shotsFor(
    'S10-sync-conflict',
    'A completion the server refused with a conflict, as the FIRST row in Overdue: "Not completed: this note changed on another device." with Review and Try again',
    'main',
    [V390],
    LD,
    async (page) => {
      let attempts = 0;
      await page.route('**/api/notes/*/save', async (route) => {
        attempts += 1;
        if (attempts === 1) {
          await route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({ conflictId: 'tasks-screenshot-conflict' }),
          });
          return;
        }
        await route.abort();
      });
      const row = rowByTitle(
        page,
        'Replace the drip irrigation tubing behind the greenhouse before the next hard frost',
      );
      await row.scrollIntoViewIfNeeded();
      await row.getByRole('button', { name: /^Mark done:/u }).click();
      await row.getByText('Not completed: this note changed on another device.').waitFor();
    },
  ),
  // S11 tag sheet: AND filters, counts, removable chips.
  ...shotsFor(
    'S11-tag-sheet',
    'The tag sheet open: every tag present in the current view with its count',
    'main',
    [V390],
    LD,
    async (page) => {
      await page.getByRole('button', { name: 'Tags' }).click();
      await page.getByRole('dialog', { name: 'Tags' }).waitFor();
    },
  ),
  // S12 no matches: a keyword and a tag that together match nothing.
  ...shotsFor(
    'S12-no-matches',
    'No tasks match these filters (LOOP keyword + "mulch" tag, which only a TODO carries): "No tasks match these filters", "Clear filters"',
    'main',
    [V390],
    LD,
    async (page) => {
      await page
        .getByRole('group', { name: 'Task filters' })
        .getByRole('button', { name: /^LOOP/u })
        .click();
      await page.getByRole('button', { name: 'Tags' }).click();
      const sheet = page.getByRole('dialog', { name: 'Tags' });
      await sheet.getByRole('button', { name: /^mulch/u }).click();
      await page.keyboard.press('Escape');
      await page.getByText('No tasks match these filters').waitFor();
    },
  ),
  // S14 Backlog collapsed: Later plus Unscheduled grouped by note, nothing expanded.
  ...shotsFor(
    'S14-backlog-collapsed',
    'Backlog collapsed: Later (dated more than 7 days out) and Unscheduled grouped by source note, nothing expanded',
    'main',
    [V390, V1280],
    LD,
    async (page) => {
      await backlog(page);
      await page.getByRole('heading', { level: 2, name: /^Unscheduled/u }).waitFor();
    },
  ),
];

/** S09 Undo toast: its own writer group (real completion, then real Undo), 390 only. */
const UNDO_SHOTS: Shot[] = shotsFor(
  'S09-undo-toast',
  'The Undo toast right after completing a task: "Marked DONE: <title>" with Undo, the row struck through',
  'undo',
  [V390],
  LD,
  async () => undefined,
);

/** S13 Find default (where Recent lives), plus the sidebar Recent list at 1280. Runs on MAIN. */
const FIND_SHOTS: Shot[] = shotsFor(
  'S13-find-recent',
  "Find's default list: Recent, with the sidebar's own Recent list visible at 1280",
  'main',
  [V390, V1280],
  LD,
  async () => undefined,
);

interface Api {
  url: string;
  ids: Map<string, string>;
  close: () => Promise<void>;
}

async function startApi(seed: readonly string[], writesEnabled: boolean): Promise<Api> {
  const remote = await makeRemote(seed);
  let fts: ReturnType<typeof FtsStore.open> | undefined;
  let app: ReturnType<typeof buildApp> | undefined;
  try {
    const repo = new NotesRepo({
      dir: remote.appDir,
      remote: remote.bare,
      branch: BRANCH,
      author: APP_AUTHOR,
      canPush: true,
    });
    fts = FtsStore.open(null);
    const index = new ServedIndex(fts);
    await repo.ensureClone();
    await refreshIndex(repo, index, true);
    app = buildApp({
      repo,
      index,
      writes: writesEnabled
        ? { enabled: true, keyFile: '(none: local temporary remote)' }
        : { enabled: false, reason: 'no deploy key', message: 'Writes disabled: no deploy key' },
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = app.server.address() as AddressInfo;
    const started = { app, fts };
    const ids = new Map(
      index
        .snapshot()
        .nodes.filter((n) => n.level === 0)
        .map((n) => [n.title, n.id]),
    );
    return {
      url: `http://127.0.0.1:${port}`,
      ids,
      close: async () => {
        await started.app.close();
        started.fts.close();
        remote.cleanup();
      },
    };
  } catch (err) {
    await app?.close().catch(() => undefined);
    fts?.close();
    remote.cleanup();
    throw err;
  }
}

/** As in screenshots-picker.ts/screenshots-today.ts: finish animations, then paint two frames. */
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

function readme(shots: readonly Shot[]): string {
  const rows = shots.map(
    (s) => `| \`${s.file}\` | 8.2 | ${s.view.width}px | ${s.theme.key} | ${s.shows} |`,
  );
  return [
    "# Tasks tab screenshots (task 8.2, the approved mockup's states S01 to S14)",
    '',
    'These are **harness captures, not device captures**: Playwright Chromium (headless) against the',
    'built app served by `vite preview`, with `/api` proxied to the real API (`buildApp`, `NotesRepo`,',
    '`ServedIndex`, an in-memory SQLite FTS5 store) over local bare remotes seeded from',
    '`fixtures/read-view/`, `fixtures/journal-days/`, `fixtures/tasks-garden/` and',
    '`fixtures/tasks-screens-extra/` (the main set), or `fixtures/tasks-empty/` (S04) or',
    '`fixtures/tasks-nothing-due/` (S05). Regenerate with',
    '`npm run screenshots` (script: `apps/web/scripts/screenshots-tasks.ts`).',
    '',
    '- **320×568**, **390×844**, **820×1180** (all device scale 2, touch except 820), **1280×800**',
    '  (scale 1).',
    "- The device clock is fixed to Sun 20 Dec 2026, 09:30 (decisions-v3.md's own capture clock).",
    '- S01 is captured at the viewport resized to the page\'s full content height ("full length" in',
    '  the design); every other state is the plain viewport, S02 scrolled so its pinned group header',
    '  shows mid-scroll.',
    '- S07 is its own API instance with writes disabled; S09 (Undo) is its own instance where a real',
    "  completion is made and then undone before the browser context closes, so no other state's data",
    "  moves; S10's conflict is a real save request answered 409 once by `page.route` (as the",
    '  `tasks-tab.spec.ts` e2e test does), with no second attempt made, so nothing is actually written.',
    '- Animations are finished before each capture; reduced motion is on. The harness checks every',
    '  visible control is at least 44×44 px. All content is invented sample text.',
    '',
    '| File | Task | Width | Theme | Shows |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

async function withPreview<T>(apiUrl: string, fn: (base: string) => Promise<T>): Promise<T> {
  const server: PreviewServer = await preview({
    root: WEB_ROOT,
    logLevel: 'warn',
    preview: {
      port: 4198,
      strictPort: false,
      proxy: { '/api': apiProxy(apiUrl, { allowSave: true }) },
    },
  });
  const base = server.resolvedUrls?.local[0]?.replace(/\/$/, '');
  try {
    if (!base) throw new Error('vite preview did not report a URL');
    return await fn(base);
  } finally {
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
  }
}

async function captureGroup(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  base: string,
  shots: readonly Shot[],
  staging: string,
  touch: { measured: number; failed: number },
): Promise<void> {
  for (const shot of shots) {
    const ctx = await browser.newContext({
      viewport: { width: shot.view.width, height: shot.view.height },
      deviceScaleFactor: shot.view.scale,
      hasTouch: shot.view.phone,
      isMobile: shot.view.phone,
      reducedMotion: 'reduce',
      colorScheme: shot.theme.appearance,
    });
    try {
      await ctx.clock.setFixedTime(CLOCK);
      await ctx.addInitScript(
        ([appearance, family]) => {
          window.localStorage.setItem('orp-appearance', appearance);
          window.localStorage.setItem('orp-theme-family', family);
        },
        [shot.theme.appearance, shot.theme.family] as const,
      );
      const page = await ctx.newPage();
      await shot.preNav?.(page);
      await openTasks(page, base, shot.ready);
      await page.evaluate(() => document.fonts.ready);
      await shot.run(page, ctx);
      await settle(page);
      if (shot.full) {
        const h = await page.evaluate(() => document.documentElement.scrollHeight);
        await page.setViewportSize({
          width: shot.view.width,
          height: Math.max(shot.view.height, h),
        });
        await page.waitForTimeout(150);
        await settle(page);
      }
      await page.screenshot({ path: join(staging, shot.file), caret: 'hide' });
      const [measured, failed] = await auditTouchTargets(page, shot.file);
      touch.measured += measured;
      touch.failed += failed;
      console.log(`captured ${shot.file}`);
    } finally {
      await ctx.close();
    }
  }
}

/** S09 only: complete a real task, capture the toast, then Undo it before closing. Each theme
 * gets its own fresh API/remote (not shared), so a completion never needs to be undone across runs. */
async function captureUndo(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  staging: string,
  touch: { measured: number; failed: number },
): Promise<void> {
  for (const shot of UNDO_SHOTS) {
    const api = await startApi(SEED_MAIN, true);
    try {
      await withPreview(api.url, async (base) => {
        const ctx = await browser.newContext({
          viewport: { width: shot.view.width, height: shot.view.height },
          deviceScaleFactor: shot.view.scale,
          hasTouch: shot.view.phone,
          isMobile: shot.view.phone,
          reducedMotion: 'reduce',
          colorScheme: shot.theme.appearance,
        });
        try {
          await ctx.clock.setFixedTime(CLOCK);
          await ctx.addInitScript(
            ([appearance, family]) => {
              window.localStorage.setItem('orp-appearance', appearance);
              window.localStorage.setItem('orp-theme-family', family);
            },
            [shot.theme.appearance, shot.theme.family] as const,
          );
          const page = await ctx.newPage();
          await openTasks(page, base);
          await page.evaluate(() => document.fonts.ready);
          const row = rowByTitle(page, 'Order a replacement pane for the cold frame');
          await row.scrollIntoViewIfNeeded();
          await row.getByRole('button', { name: /^Mark done:/u }).click();
          const toast = page.getByRole('status').filter({ hasText: 'Marked DONE:' });
          await toast.waitFor();
          await settle(page);
          await page.screenshot({ path: join(staging, shot.file), caret: 'hide' });
          const [measured, failed] = await auditTouchTargets(page, shot.file);
          touch.measured += measured;
          touch.failed += failed;
          console.log(`captured ${shot.file}`);
          // Undo it for a clean remote, even though this instance is about to close.
          await toast.getByRole('button', { name: 'Undo' }).click();
          await row.getByRole('button', { name: /^Mark done:/u }).waitFor();
        } finally {
          await ctx.close();
        }
      });
    } finally {
      await api.close();
    }
  }
}

/** S13 only: Find's default view, not Tasks (its own navigation, its own localStorage). */
async function captureFind(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  base: string,
  ids: Map<string, string>,
  staging: string,
  touch: { measured: number; failed: number },
): Promise<void> {
  const idOf = (title: string) => {
    const id = ids.get(title);
    if (!id) throw new Error(`fixture note "${title}" not in the index`);
    return id;
  };
  const recent = JSON.stringify(
    [
      { id: idOf('Garden task board'), at: CLOCK.getTime() - 2 * 3_600_000 },
      { id: idOf('Polytunnel maintenance notes'), at: CLOCK.getTime() - 20 * 3_600_000 },
      { id: idOf('Orchard plan'), at: CLOCK.getTime() - 4 * 24 * 3_600_000 },
    ].sort((a, b) => b.at - a.at),
  );
  for (const shot of FIND_SHOTS) {
    const ctx = await browser.newContext({
      viewport: { width: shot.view.width, height: shot.view.height },
      deviceScaleFactor: shot.view.scale,
      hasTouch: shot.view.phone,
      isMobile: shot.view.phone,
      reducedMotion: 'reduce',
      colorScheme: shot.theme.appearance,
    });
    try {
      await ctx.clock.setFixedTime(CLOCK);
      await ctx.addInitScript(
        ([appearance, family, recentJson]) => {
          window.localStorage.setItem('orp-appearance', appearance);
          window.localStorage.setItem('orp-theme-family', family);
          window.localStorage.setItem('orp-recent', recentJson);
        },
        [shot.theme.appearance, shot.theme.family, recent] as const,
      );
      const page = await ctx.newPage();
      await page.goto(`${base}/#/find`);
      await page.locator('#main').getByRole('heading', { name: 'Recent' }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      await settle(page);
      await page.screenshot({ path: join(staging, shot.file), caret: 'hide' });
      const [measured, failed] = await auditTouchTargets(page, shot.file);
      touch.measured += measured;
      touch.failed += failed;
      console.log(`captured ${shot.file}`);
    } finally {
      await ctx.close();
    }
  }
}

async function main(): Promise<void> {
  const browser = await chromium.launch();
  const staging = join(dirname(OUT_DIR), `.tasks-tab-staging-${process.pid}`);
  const backup = join(dirname(OUT_DIR), `.tasks-tab-backup-${process.pid}`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  const touch = { measured: 0, failed: 0 };
  let count = 0;
  try {
    const mainShots = SHOTS.filter((s) => s.api === 'main');
    const emptyShots = SHOTS.filter((s) => s.api === 'empty');
    const nothingDueShots = SHOTS.filter((s) => s.api === 'nothingDue');

    const main_ = await startApi(SEED_MAIN, true);
    try {
      await withPreview(main_.url, async (base) => {
        await captureGroup(browser, base, mainShots, staging, touch);
        await captureFind(browser, base, main_.ids, staging, touch);
      });
      count += mainShots.length + FIND_SHOTS.length;
    } finally {
      await main_.close();
    }

    await captureUndo(browser, staging, touch);
    count += UNDO_SHOTS.length;

    const empty = await startApi(SEED_EMPTY, true);
    try {
      await withPreview(empty.url, (base) =>
        captureGroup(browser, base, emptyShots, staging, touch),
      );
      count += emptyShots.length;
    } finally {
      await empty.close();
    }

    const nothingDue = await startApi(SEED_NOTHING_DUE, true);
    try {
      await withPreview(nothingDue.url, (base) =>
        captureGroup(browser, base, nothingDueShots, staging, touch),
      );
      count += nothingDueShots.length;
    } finally {
      await nothingDue.close();
    }

    if (touch.failed) {
      throw new Error(`touch-target audit failed: ${touch.failed} problem(s), see above`);
    }
    console.log(
      `touch targets ok: ${touch.measured} visible controls measured, all at least 44x44 px`,
    );

    const all = [...mainShots, ...FIND_SHOTS, ...UNDO_SHOTS, ...emptyShots, ...nothingDueShots];
    const readmePath = join(OUT_DIR, 'README.md');
    const options = { ...(await resolveConfig(readmePath)), filepath: readmePath };
    writeFileSync(join(staging, 'README.md'), await format(readme(all), options));
    publishDir(staging, OUT_DIR, backup);
    console.log(`wrote ${count} screenshots and README.md to ${OUT_DIR}`);
  } finally {
    rmSync(staging, { recursive: true, force: true });
    await browser.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

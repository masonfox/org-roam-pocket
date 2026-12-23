/**
 * Regenerates docs/screenshots/batch10/ (sync status, conflict view, error
 * states; tasks 10.1 to 10.4 and Q94) from the BUILT app against the REAL
 * API: `npm run screenshots` builds apps/web, then this script starts the API
 * over a local bare remote seeded from fixtures/read-view and
 * fixtures/journal-days (deleted afterwards), serves dist/ with `vite
 * preview` proxying /api through the review proxy, and captures with
 * Playwright Chromium. These are harness captures, not device captures.
 *
 * The states are made on the temporary remote, in order: Saved; Saving (a
 * Today save held in flight by the browser); a conflict (an "Emacs" commit,
 * then a save from the revision before it) shown in the status, the conflict
 * view in both modes and Merge by hand; the conflict dropped; then pushes
 * refused by a pre-receive hook in the temporary bare remote and a save kept
 * unpushed: Not synced, its detail, the error toast after Sync now and Settings'
 * sync details. "N queued" has no source until batch 11 (display only), so it
 * is captured from the story page's status indicator row. The blocked banner
 * (Q94) is captured with the browser answering `GET /api/sync` with a
 * blocked checkout; every other request reaches the real API.
 *
 * Needs Chromium for Playwright once: `npx playwright install chromium`.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright';
import { format, resolveConfig } from 'prettier';
import { preview } from 'vite';
import { NotesRepo } from '../../api/src/git/repo.ts';
import { ServedIndex } from '../../api/src/notes.ts';
import { FtsStore } from '../../api/src/search/store.ts';
import { buildApp, refreshIndex } from '../../api/src/server.ts';
import { APP_AUTHOR, BRANCH, makeRemote } from '../../api/test/bare-remote.ts';
import { apiProxy } from './api-proxy.ts';
import { publishDir } from './publish-dir.ts';
import { auditTouchTargets } from './touch-audit.ts';

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_DIR = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'batch10');
const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures', 'read-view');
const JOURNAL_DAYS = join(WEB_ROOT, '..', '..', 'fixtures', 'journal-days');
const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];
/** Inline links in running text are exempt, as in screenshots-read.ts. */
const INLINE = '[data-inline]';
const CLOCK = new Date(2026, 11, 14, 9, 30);
const CONFLICT_FILE = 'permanent/raised_beds.org';
const UNPUSHED_FILE = 'permanent/seed_starting.org';
/** The note "Emacs" deletes after an unpushed save (round 1, JC). */
const DELETED_FILE = 'literature/garden_book.org';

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

type Api = Awaited<ReturnType<typeof startApi>>;

interface State {
  slug: string;
  task: string;
  shows: string;
  /** Changes the temporary remote before this state's captures (once). */
  setup?: (api: Api) => Promise<void>;
  hash: (api: Api) => string;
  /** Puts the page in this state once it has loaded. */
  run: (page: Page) => Promise<void>;
  /** Capture only this element (the story row). */
  element?: (page: Page) => ReturnType<Page['locator']>;
}

const status = (page: Page, kind: string) =>
  page.locator(`[data-status="${kind}"]:visible`).first().waitFor();

const STATES: State[] = [
  {
    slug: 'saved-more',
    task: '10.1, 10.4',
    shows:
      'Settings with everything synced: the status is Saved (the 6px dot only, here and in the header or sidebar), and the sync details: last pull, last push, branch and remote head, Not pushed 0, Queued 0, Last error None, Sync now',
    hash: () => '#/settings/sync',
    run: async (page) => {
      await page.getByText('Last pull', { exact: true }).waitFor();
      await status(page, 'saved');
      await page.getByText('None', { exact: true }).waitFor();
    },
  },
  {
    slug: 'saving',
    task: '10.1',
    shows:
      'Today, a section saved with the request held in flight by the browser: the status shows Saving',
    hash: () => '#/today/2026-12-10',
    run: async (page) => {
      await page.route('**/api/notes/*/save', () => undefined);
      await page.getByRole('button', { name: 'Edit “Garden”' }).click();
      const field = page.getByRole('textbox', { name: 'Edit “Garden”' });
      await field.click();
      await page.keyboard.press('Control+End');
      await page.keyboard.type(' Mulched the beds.');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await status(page, 'saving');
    },
  },
  {
    slug: 'all-states-story',
    task: '10.1',
    shows:
      'The status indicator in every state, from the story page: Saved (dot only), Saving, 2 queued (display only until batch 11), Conflict and Not synced (buttons)',
    hash: () => '../stories.html',
    run: async (page) => {
      await page.getByRole('heading', { name: 'Status indicator' }).waitFor();
    },
    element: (page) =>
      page
        .getByRole('heading', { name: 'Status indicator' })
        .locator('xpath=ancestor::*[self::section or self::article][1]'),
  },
  {
    slug: 'conflict-status',
    task: '10.1',
    setup: async (api) => {
      await api.makeConflict();
    },
    shows:
      'Today after "Emacs" and this device changed the same line of Raised beds: the status shows Conflict (a button that opens the conflict view)',
    hash: () => '#/today',
    run: async (page) => {
      await status(page, 'conflict');
    },
  },
  {
    slug: 'conflict-section',
    task: '10.2',
    shows:
      'Conflict view, Changed section: "This note changed in Emacs · desktop while you were editing", the changed line from each side with two lines around it, Merge by hand, Keep mine, Keep Emacs · desktop',
    hash: (api) => `#/conflict/${api.conflictId()}`,
    run: async (page) => {
      await page.getByRole('button', { name: 'Keep mine' }).waitFor();
    },
  },
  {
    slug: 'conflict-file',
    task: '10.2',
    shows: 'Conflict view, Whole file: both versions in full, side by side at 1280px',
    hash: (api) => `#/conflict/${api.conflictId()}`,
    run: async (page) => {
      await page.getByRole('radio', { name: 'Whole file' }).click();
      await page.getByRole('heading', { level: 2 }).first().waitFor();
    },
  },
  {
    slug: 'merge-by-hand',
    task: '10.2',
    shows:
      'Merge by hand: the editor with both versions between marker lines (yours first), Done disabled while any marker line is left',
    hash: (api) => `#/conflict/${api.conflictId()}`,
    run: async (page) => {
      await page.getByRole('button', { name: 'Merge by hand' }).click();
      await page.locator('[data-merge-editor] .cm-content').waitFor();
    },
  },
  {
    slug: 'not-synced-detail',
    task: '10.3',
    setup: async (api) => {
      await api.dropConflict();
      await api.refusePushes();
    },
    shows:
      'Not synced detail after a save the temporary remote refused (pre-receive hook): the cause in one sentence ("The repository rejected the push."), the file not pushed yet, Retry now; the status shows Not synced',
    hash: () => '#/not-synced',
    run: async (page) => {
      await page.getByRole('heading', { name: 'Not synced' }).waitFor();
      await page.getByText(UNPUSHED_FILE).waitFor();
      await status(page, 'not-synced');
    },
  },
  {
    slug: 'error-toast',
    task: '10.3',
    shows:
      'Settings, Sync now with the remote still refusing: the toast "Couldn\'t push to the repo." with Retry above the tab bar; the status stays Not synced',
    hash: () => '#/settings/sync',
    run: async (page) => {
      await page.getByText('Last pull', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Sync now' }).click();
      await page.getByText("Couldn't push to the repo.").waitFor();
    },
  },
  {
    slug: 'more-not-synced',
    task: '10.4',
    shows:
      "Settings' sync details while a save waits: Not pushed 1, Last error from the server, the status Not synced",
    hash: () => '#/settings/sync',
    run: async (page) => {
      await page.getByText('The repository rejected the push.').waitFor();
      await status(page, 'not-synced');
    },
  },
  {
    slug: 'blocked-banner',
    task: 'Q94',
    shows:
      'A note in Read mode while the server reports a blocked checkout (GET /api/sync answered by the browser): the banner "The server needs attention, so saving is paused. You can still read your notes." above the note, which is still served',
    hash: (api) => `#/note/${encodeURIComponent(api.idOf('Compost basics'))}`,
    run: async (page) => {
      await page.getByRole('heading', { level: 1, name: 'Compost basics' }).waitFor();
      await page.locator('[data-banner="blocked"]').waitFor();
    },
  },
  {
    slug: 'conflict-deleted',
    task: '10.2 (round 1, JC)',
    setup: async (api) => {
      await api.makeDeletedConflict();
    },
    shows:
      'A conflict whose note "Emacs" deleted after a save this device had not pushed: "This note was deleted in Emacs · desktop while you were editing", your version in full, Restore mine and Accept deletion',
    hash: (api) => `#/conflict/${api.deletedConflictId()}`,
    run: async (page) => {
      await page.getByRole('button', { name: 'Restore mine' }).waitFor();
    },
  },
];

interface Shot {
  file: string;
  view: View;
  theme: Theme;
  state: State;
}

const SHOTS: Shot[] = STATES.flatMap((state) =>
  VIEWS.flatMap((view) =>
    THEMES.map((theme): Shot => ({
      file: `10-${state.slug}-${view.slug}-${view.width}-${theme}.png`,
      view,
      theme,
      state,
    })),
  ),
);

/** As in screenshots-picker.ts: finish running animations, then paint two frames. */
async function settle(page: Page): Promise<void> {
  // No named helper inside: tsx would add a __name call the page lacks.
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

async function startApi() {
  const remote = await makeRemote([FIXTURES, JOURNAL_DAYS]);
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
    const server = buildApp({
      repo,
      index,
      writes: { enabled: true, keyFile: '(none: local temporary remote)' },
    });
    app = server;
    await server.listen({ host: '127.0.0.1', port: 0 });
    const { port } = server.server.address() as AddressInfo;
    const idOf = (title: string) => {
      const id = index.snapshot().nodes.find((n) => n.level === 0 && n.title === title)?.id;
      if (!id) throw new Error(`fixture note "${title}" not in the index`);
      return id;
    };
    const idOfFile = (file: string) => {
      const id = index.snapshot().nodes.find((n) => n.level === 0 && n.file === file)?.id;
      if (!id) throw new Error(`fixture file ${file} not in the index`);
      return id;
    };
    const getNote = async (id: string) =>
      (
        await server.inject({ method: 'GET', url: `/api/notes/${encodeURIComponent(id)}` })
      ).json() as {
        rev: string;
        text: string;
      };
    const save = (id: string, text: string, baseRev: string) =>
      server.inject({
        method: 'POST',
        url: `/api/notes/${encodeURIComponent(id)}/save`,
        payload: { text, baseRev, device: 'iPhone' },
      });
    let conflict: string | null = null;
    let deleted: string | null = null;
    const hook = join(remote.bare, 'hooks', 'pre-receive');
    const started = { server, fts };
    return {
      url: `http://127.0.0.1:${port}`,
      idOf,
      conflictId: () => {
        if (!conflict) throw new Error('no conflict made yet');
        return conflict;
      },
      /** "Emacs" and this device change the same line of `CONFLICT_FILE`. */
      makeConflict: async () => {
        const id = idOfFile(CONFLICT_FILE);
        const note = await getNote(id);
        const edit = (suffix: string) =>
          note.text.replace(/^(Three beds, each 1.2 m wide)/mu, (line) => `${line}${suffix}`);
        const theirs = edit(' (and drain well after rain)');
        const mine = edit(' (and are easier on the back)');
        if (theirs === note.text) throw new Error(`${CONFLICT_FILE}: the sample line moved`);
        await remote.emacs.commit(CONFLICT_FILE, theirs);
        const res = await save(id, mine, note.rev);
        const body = res.json() as { conflictId?: string };
        if (res.statusCode !== 409 || !body.conflictId) {
          throw new Error(`expected a conflict, got ${res.statusCode}`);
        }
        conflict = body.conflictId;
      },
      dropConflict: async () => {
        const url = `/api/conflicts/${encodeURIComponent(conflict ?? '')}`;
        const shown = (await server.inject({ method: 'GET', url })).json() as {
          path: string;
          theirsRev: string;
        };
        const res = await server.inject({
          method: 'POST',
          url: `${url}/discard`,
          payload: { path: shown.path, theirsRev: shown.theirsRev },
        });
        if (res.statusCode !== 200) throw new Error(`discard failed: ${res.statusCode}`);
      },
      /** The temporary remote refuses pushes; one save is committed and kept unpushed. */
      refusePushes: async () => {
        writeFileSync(hook, '#!/bin/sh\necho "pushes are closed" >&2\nexit 1\n', { mode: 0o755 });
        const id = idOfFile(UNPUSHED_FILE);
        const note = await getNote(id);
        const res = await save(id, `${note.text}Sowed a second tray of sample seeds.\n`, note.rev);
        if (res.statusCode !== 202) throw new Error(`expected 202, got ${res.statusCode}`);
      },
      deletedConflictId: () => {
        if (!deleted) throw new Error('no deleted-note conflict made yet');
        return deleted;
      },
      /**
       * Pushes accepted again (the waiting save goes), then a save of
       * `DELETED_FILE` the remote refuses, which "Emacs" then deletes: the
       * pull captures mine with the other side deleted (round 1, JC).
       */
      makeDeletedConflict: async () => {
        rmSync(hook, { force: true });
        await server.inject({ method: 'POST', url: '/api/sync', payload: { push: true } });
        writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
        const id = idOfFile(DELETED_FILE);
        const note = await getNote(id);
        const res = await save(
          id,
          `${note.text}A note on sowing depth, typed offline.\n`,
          note.rev,
        );
        rmSync(hook, { force: true });
        if (res.statusCode !== 202) throw new Error(`expected 202, got ${res.statusCode}`);
        await remote.emacs.remove(DELETED_FILE);
        const pull = await server.inject({
          method: 'POST',
          url: '/api/sync',
          payload: { push: false },
        });
        const ids = (pull.json() as { conflictIds?: string[] }).conflictIds ?? [];
        if (pull.statusCode !== 409 || !ids[0]) {
          throw new Error(`expected a deleted-note conflict, got ${pull.statusCode}`);
        }
        deleted = ids[0];
      },
      head: () =>
        execFileSync('git', ['--git-dir', remote.bare, 'rev-parse', BRANCH], {
          encoding: 'utf8',
        }).trim(),
      close: async () => {
        await started.server.close();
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

function readme(shots: Shot[]): string {
  const rows = shots.map(
    (s) =>
      `| \`${s.file}\` | ${s.state.task} | ${s.view.width}px | ${s.theme} | ${s.state.shows} |`,
  );
  return [
    '# Batch 10 screenshots (sync status, conflict view, error states)',
    '',
    'These are **harness captures, not device captures**: Playwright Chromium (headless) against the',
    'built app served by `vite preview`, with `/api` proxied (review proxy) to the real API',
    '(`buildApp`, `NotesRepo`, `ServedIndex`, writes enabled) over a temporary local bare remote',
    'seeded from `fixtures/read-view/` and `fixtures/journal-days/` and deleted afterwards. Regenerate',
    'with `npm run screenshots` (script: `apps/web/scripts/screenshots-sync.ts`).',
    '',
    '- **390×844** (scale 2, touch), **820×1180** (scale 2, no touch), **1280×800** (scale 1).',
    '- The device clock is fixed to 14 December 2026, 09:30. Commit times (the "pushed" label, last',
    "  pull) are the harness machine's real time, so the conflict view shows the date with them.",
    '- The states are made on the temporary remote in the order of the table: a conflict from an',
    '  "Emacs" commit and a save from the revision before it; Not synced from a pre-receive hook in',
    '  the temporary bare remote that refuses pushes. Saving is a Today save the browser holds in',
    '  flight. **N queued** has no source until batch 11 (display only), so it is shown from the',
    "  story page's status indicator row. The blocked banner (Q94) is shown with the browser",
    '  answering `GET /api/sync` with a blocked checkout; the note itself comes from the real API.',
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
  const api = await startApi();
  let server: Awaited<ReturnType<typeof preview>> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    await capture(
      api,
      (s) => (server = s),
      (b) => (browser = b),
    );
  } finally {
    await browser?.close();
    if (server) {
      const http = server.httpServer;
      await new Promise<void>((resolve) => http.close(() => resolve()));
    }
    await api.close();
  }
}

async function capture(
  api: Api,
  setServer: (s: Awaited<ReturnType<typeof preview>>) => void,
  setBrowser: (b: Awaited<ReturnType<typeof chromium.launch>>) => void,
): Promise<void> {
  const server = await preview({
    root: WEB_ROOT,
    preview: {
      port: 4194,
      strictPort: false,
      proxy: { '/api': apiProxy(api.url, { allowSave: true }) },
    },
  });
  const base = server.resolvedUrls?.local[0]?.replace(/\/$/, '');
  setServer(server);
  if (!base) throw new Error('vite preview did not report a URL');
  const browser = await chromium.launch();
  setBrowser(browser);
  const staging = join(dirname(OUT_DIR), `.batch10-staging-${process.pid}`);
  const backup = join(dirname(OUT_DIR), `.batch10-backup-${process.pid}`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  try {
    let touchFailures = 0;
    let touchMeasured = 0;
    let setUp: State | null = null;
    for (const shot of SHOTS) {
      const { view, state } = shot;
      if (setUp !== state) {
        await state.setup?.(api);
        setUp = state;
      }
      const ctx = await browser.newContext({
        viewport: { width: view.width, height: view.height },
        deviceScaleFactor: view.width < 1024 ? 2 : 1,
        hasTouch: view.phone,
        isMobile: view.phone,
        reducedMotion: 'reduce',
        colorScheme: 'light',
      });
      await ctx.clock.setFixedTime(CLOCK);
      await ctx.addInitScript((theme) => {
        window.localStorage.setItem('orp-theme', theme);
      }, shot.theme);
      const page = await ctx.newPage();
      if (state.slug === 'blocked-banner') {
        await page.route('**/api/sync', async (route) => {
          if (route.request().method() !== 'GET') return route.continue();
          const res = await route.fetch();
          const body = (await res.json()) as Record<string, unknown>;
          await route.fulfill({
            response: res,
            json: {
              ...body,
              blocked: {
                error: 'blocked',
                message:
                  'Saving is paused: the notes checkout has changes in no commit. Reading still works.',
              },
            },
          });
        });
      }
      const hash = state.hash(api);
      await page.goto(hash.startsWith('..') ? `${base}/stories.html` : `${base}/${hash}`);
      await page.evaluate(() => document.fonts.ready);
      await state.run(page);
      await settle(page);
      if (state.element) {
        await state.element(page).screenshot({ path: join(staging, shot.file) });
      } else {
        await page.screenshot({ path: join(staging, shot.file), caret: 'hide' });
        const [measured, failed] = await auditTouchTargets(page, shot.file, INLINE);
        touchMeasured += measured;
        touchFailures += failed;
      }
      await ctx.close();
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
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

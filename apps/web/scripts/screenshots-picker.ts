/**
 * Regenerates docs/screenshots/batch7/ (the link picker, tasks 7.1 to 7.3)
 * from the BUILT app against the REAL API: `npm run screenshots` builds
 * apps/web, then this script starts the API (writes disabled) over a local
 * bare remote seeded from fixtures/read-view (deleted afterwards), serves dist/
 * with `vite preview` proxying /api through the default GET/HEAD-only proxy,
 * and captures with Playwright Chromium. These are harness captures, not
 * device captures.
 *
 * The note is "Compost basics" in Edit. Two notes were opened before it on
 * this device (the Recent store is seeded), and the device clock is fixed to
 * 2026-12-13 so "yesterday" is a fixture journal day. States: the picker with
 * an empty query (Recent and related), a query matching only an alias, the MOCs
 * chip, and a query with no match (the create row; since batch 8 it creates a
 * real note, so the harness does not tap it: see docs/screenshots/batch8/).
 *
 * 390 px is a phone with an EMULATED on-screen keyboard (the picker field has
 * focus, so the keyboard would be up): the sheet sits on it. 820 and 1280 px
 * open the picker with Ctrl+K: a popover at the cursor.
 *
 * Checks before publishing: every visible control is at least 44x44 px; the
 * picker sends no write (no non-GET request at all).
 *
 * Needs Chromium for Playwright once: `npx playwright install chromium`.
 */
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
const OUT_DIR = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'batch7');
const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures', 'read-view');
const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];
const KEYBOARD = 336;
const NOTE = 'Compost basics';
/** Opened on this device before the note (the Recent store). */
const OPENED = ['Seed starting indoors', 'Pat Sample'];
/** Device clock: yesterday is the fixture journal day 2026-12-12. */
const CLOCK = new Date(2026, 11, 13, 9, 30);

interface View {
  width: number;
  height: number;
  phone: boolean;
  slug: string;
  how: string;
}

const VIEWS: View[] = [
  {
    width: 390,
    height: 844,
    phone: true,
    slug: 'phone',
    how: 'bottom sheet with grab handle, on an emulated 336 px keyboard (grey block), opened from the accessory bar',
  },
  {
    width: 820,
    height: 1180,
    phone: false,
    slug: 'ipad',
    how: 'popover at the cursor, opened with Ctrl+K',
  },
  {
    width: 1280,
    height: 800,
    phone: false,
    slug: 'desktop',
    how: 'popover at the cursor, opened with Ctrl+K',
  },
];

interface State {
  slug: string;
  task: string;
  shows: string;
  /** Puts the open picker in this state. */
  run: (page: Page) => Promise<void>;
}

const field = (page: Page) =>
  page.getByRole('dialog', { name: 'Insert link' }).getByRole('combobox');

/**
 * Waits for the UI to settle before a capture: every running CSS animation or
 * transition (the reduced-motion rule makes every style change a 0.01 ms
 * transition, and the fixed clock can leave one unfinished, as with the
 * MOCs chip's colour) is taken to its end state, then two frames are painted.
 * Only the page under capture is touched, never app code.
 */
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

const STATES: State[] = [
  {
    slug: 'empty',
    task: '7.1',
    shows:
      'empty query: "Recent and related" (the parent MOC first, two notes opened before, linked notes, yesterday\'s journal day last; decision 51), type chips',
    run: async () => undefined,
  },
  {
    slug: 'alias',
    task: '7.1',
    shows:
      'query `Pat S.` matching only an alias: the title with `aka Pat S.` beneath (decision 59), and `Create note “Pat S.”` below the results (decision 56)',
    run: async (page) => {
      await field(page).fill('Pat S.');
    },
  },
  {
    slug: 'moc',
    task: '7.1',
    shows: 'MOCs chip with an empty query: only maps, A–Z',
    run: async (page) => {
      await page
        .getByRole('dialog', { name: 'Insert link' })
        .getByRole('button', { name: 'MOCs' })
        .click();
      // The chip reports itself selected before the capture (see settle()).
      await page
        .getByRole('dialog', { name: 'Insert link' })
        .getByRole('button', { name: 'MOCs', pressed: true })
        .waitFor();
    },
  },
  {
    slug: 'create',
    task: '7.3',
    shows:
      'query with no match: `Create note “Mulch depth”` (not tapped: since batch 8 it opens note creation)',
    run: async (page) => {
      await field(page).fill('Mulch depth');
      await page.getByRole('button', { name: 'Create note “Mulch depth”' }).waitFor();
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
      file: `7-picker-${state.slug}-${view.slug}-${view.width}-${theme}.png`,
      view,
      theme,
      state,
    })),
  ),
);

async function startApi() {
  const remote = await makeRemote(FIXTURES);
  // Everything acquired after the temporary remote is released if start-up fails.
  let fts: ReturnType<typeof FtsStore.open> | undefined;
  let app: ReturnType<typeof buildApp> | undefined;
  try {
    const repo = new NotesRepo({
      dir: remote.appDir,
      remote: remote.bare,
      branch: BRANCH,
      author: APP_AUTHOR,
      canPush: false,
    });
    fts = FtsStore.open(null);
    const index = new ServedIndex(repo.dir, fts);
    await repo.ensureClone();
    await refreshIndex(repo, index, true);
    app = buildApp({
      repo,
      index,
      writes: {
        enabled: false,
        reason: 'no deploy key',
        message: 'Writes disabled: no deploy key',
      },
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = app.server.address() as AddressInfo;
    const idOf = (title: string) => {
      const id = index.snapshot().nodes.find((n) => n.level === 0 && n.title === title)?.id;
      if (!id) throw new Error(`fixture note "${title}" not in the index`);
      return id;
    };
    const started = { app, fts };
    return {
      url: `http://127.0.0.1:${port}`,
      idOf,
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

/** As in screenshots-edit.ts: a shorter visualViewport and a grey block where the keyboard sits. */
const EMULATE_KEYBOARD = `(() => {
  const keyboard = ${KEYBOARD};
  if (typeof VisualViewport === 'undefined') return;
  Object.defineProperty(VisualViewport.prototype, 'height', {
    configurable: true,
    get: function () { return window.innerHeight - keyboard; },
  });
  document.addEventListener('DOMContentLoaded', function () {
    const kb = document.createElement('div');
    kb.id = 'emulated-keyboard';
    kb.setAttribute('aria-hidden', 'true');
    kb.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:' + keyboard + 'px;background:var(--border);z-index:2147483647;pointer-events:none';
    document.body.appendChild(kb);
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
})();`;

function readme(shots: Shot[]): string {
  const rows = shots.map(
    (s) =>
      `| \`${s.file}\` | ${s.state.task} | ${s.view.width}px | ${s.theme} | ${s.state.shows}; ${s.view.how} |`,
  );
  return [
    '# Batch 7 screenshots (link picker)',
    '',
    'These are **harness captures, not device captures**: Playwright Chromium (headless) against the',
    'built app served by `vite preview`, with `/api` proxied (default proxy: GET and HEAD only) to',
    'the real API (`buildApp`, `NotesRepo`, `ServedIndex`, writes disabled) over a temporary local',
    'bare remote seeded from `fixtures/read-view/`. Regenerate with `npm run screenshots` (script:',
    '`apps/web/scripts/screenshots-picker.ts`).',
    '',
    `- **390×844** (scale 2, touch): the on-screen keyboard is **emulated** (\`visualViewport\` reports`,
    `  a ${KEYBOARD} px shorter height; a grey block marks it). The picker opens from the accessory`,
    '  bar and sits on the keyboard. Real iOS keyboard behaviour is not verified by these images.',
    '- **820×1180** (scale 2, no touch) and **1280×800** (scale 1): opened with Ctrl+K, a popover',
    '  at the cursor.',
    '',
    `The note is "${NOTE}" in Edit, cursor at the end of its first paragraph. Before it,`,
    `${OPENED.map((t) => `"${t}"`).join(' and ')} were opened on this device (the Recent store is`,
    'seeded), and the device clock is fixed to 13 December 2026, so "yesterday" is the fixture',
    'journal day of 12 December. The theme is set the way a user sets it (localStorage). Reduced',
    'motion is on. All content is invented sample text. The harness checks every visible control',
    'is at least 44×44 px and that the picker sends no write request.',
    '',
    '| File | Task | Width | Theme | Shows |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

async function main(): Promise<void> {
  const api = await startApi();
  // Everything after the temporary remote exists runs under the cleanup below,
  // so a failed preview or browser launch still deletes it.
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
  api: Awaited<ReturnType<typeof startApi>>,
  setServer: (s: Awaited<ReturnType<typeof preview>>) => void,
  setBrowser: (b: Awaited<ReturnType<typeof chromium.launch>>) => void,
): Promise<void> {
  const server = await preview({
    root: WEB_ROOT,
    preview: { port: 4192, strictPort: false, proxy: { '/api': apiProxy(api.url) } },
  });
  const base = server.resolvedUrls?.local[0]?.replace(/\/$/, '');
  setServer(server);
  if (!base) throw new Error('vite preview did not report a URL');
  const browser = await chromium.launch();
  setBrowser(browser);
  const staging = join(dirname(OUT_DIR), `.batch7-staging-${process.pid}`);
  const backup = join(dirname(OUT_DIR), `.batch7-backup-${process.pid}`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  const nonGet: string[] = [];
  const noteId = api.idOf(NOTE);
  const opened = OPENED.map((t, i) => ({ id: api.idOf(t), at: CLOCK.getTime() - (i + 1) * 3.6e6 }));
  try {
    let touchFailures = 0;
    let touchMeasured = 0;
    for (const shot of SHOTS) {
      const { view } = shot;
      const ctx = await browser.newContext({
        viewport: { width: view.width, height: view.height },
        deviceScaleFactor: view.width < 1024 ? 2 : 1,
        hasTouch: view.phone,
        isMobile: view.phone,
        reducedMotion: 'reduce',
        colorScheme: 'light',
      });
      await ctx.clock.setFixedTime(CLOCK);
      await ctx.addInitScript(
        ([theme, recent]) => {
          window.localStorage.setItem('orp-theme', theme);
          // Only on the first load: the app keeps the store current afterwards.
          if (!window.localStorage.getItem('orp-recent'))
            window.localStorage.setItem('orp-recent', recent);
        },
        [shot.theme, JSON.stringify(opened)] as const,
      );
      if (view.phone) await ctx.addInitScript(EMULATE_KEYBOARD);
      const page = await ctx.newPage();
      page.on('request', (req) => {
        if (req.url().includes('/api/') && req.method() !== 'GET') {
          nonGet.push(`${req.method()} ${new URL(req.url()).pathname}`);
        }
      });
      await page.goto(`${base}/#/note/${encodeURIComponent(noteId)}`);
      await page.getByRole('heading', { level: 1, name: NOTE }).waitFor();
      await page.getByText('Edit', { exact: true }).click();
      const editor = page.getByRole('textbox', { name: 'Note text' });
      await editor.waitFor();
      await page.evaluate(() => document.fonts.ready);
      // Cursor at the end of the first paragraph's first line.
      await editor.locator('.cm-line', { hasText: 'Compost is' }).click();
      await page.keyboard.press('End');
      if (view.phone) {
        await page
          .locator('[data-accessory-bar]')
          .getByRole('button', { name: 'Insert link' })
          .click();
      } else {
        await page.keyboard.press('Control+k');
      }
      const dialog = page.getByRole('dialog', { name: 'Insert link' });
      await dialog.waitFor();
      await shot.state.run(page);
      // Index loaded and rows rendered (or the no-match state).
      await dialog.locator('[role="listbox"], [data-no-match]').first().waitFor();
      await settle(page);
      await page.screenshot({ path: join(staging, shot.file), caret: 'hide' });
      const [measured, failed] = await auditTouchTargets(page, shot.file);
      touchMeasured += measured;
      touchFailures += failed;
      await ctx.close();
      console.log(`captured ${shot.file}`);
    }
    if (nonGet.length) throw new Error(`the picker sent writes: ${nonGet.join(', ')}`);
    if (touchFailures) {
      throw new Error(`touch-target audit failed: ${touchFailures} problem(s), see above`);
    }
    console.log(
      `touch targets ok: ${touchMeasured} visible controls measured, all at least 44x44 px`,
    );
    console.log('no write requests: the picker only reads');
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

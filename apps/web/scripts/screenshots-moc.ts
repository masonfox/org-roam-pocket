/**
 * Regenerates docs/screenshots/batch12/ (link to MOC, task 12.3, and the
 * picker's "Link to “X”", review question 76) from the BUILT app against the
 * REAL API: `npm run screenshots` builds apps/web, then this script starts the
 * API over a local bare remote seeded from fixtures/moc-link/before (its root
 * note as ROOT_NOTE_PATH; deleted afterwards), serves dist/ with `vite
 * preview` proxying /api through the review proxy, and captures with
 * Playwright Chromium. These are harness captures, not device captures.
 *
 * Writes: the Undo toast needs a real link, so that state links a note and,
 * after the capture, the harness undoes it through the API (a new commit that
 * restores the bytes); the picker state sends one create the server refuses
 * as a duplicate before writing. Nothing else writes, and the harness checks
 * afterwards that the remote's tree is the one it started with.
 *
 * Needs Chromium for Playwright once: `npx playwright install chromium`.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type BrowserContext, type Page } from 'playwright';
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
import { isApiWrite } from './api-writes.ts';

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_DIR = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'batch12');
const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures', 'moc-link', 'before');
const ROOT_NOTE = 'maps/sample_root.org';
/** Seeded as opened before, newest first. */
const OPENED = ['Soup stock', 'Seed saving', 'Thyme drying'];
const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];
/** Device clock: the preview's #+created shows this minute. */
/** Inline links in running text are exempt, as in screenshots-read.ts. */
const INLINE = '[data-inline]';
const CLOCK = new Date(2026, 11, 13, 9, 30);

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
  /** Hash to open. */
  hash: (idOf: (title: string) => string) => string;
  /** Puts the page in this state once it has loaded. */
  run: (page: Page, ctx: BrowserContext) => Promise<void>;
}

/** Opens note `title` and waits for its heading. */
const noteHash = (title: string) => (idOf: (t: string) => string) =>
  `#/note/${encodeURIComponent(idOf(title))}`;
const heading = (page: Page, title: string) =>
  page.getByRole('heading', { level: 1, name: title }).waitFor();
/** The MOC picker is open and its rows (or no-match message) are drawn. */
async function pickerReady(page: Page, name: string) {
  const dialog = page.getByRole('dialog', { name });
  await dialog.waitFor();
  await dialog.locator('[role="listbox"], [data-no-match]').first().waitFor();
  return dialog;
}

const STATES: State[] = [
  {
    slug: 'note-actions',
    task: '12.3',
    shows:
      '"Mint runners" (parent "Herb Garden (MOC)"), the header\'s "…" menu open: "Link to MOC" opens its parent, "Choose a different MOC" opens the picker',
    hash: noteHash('Mint runners'),
    run: async (page) => {
      await heading(page, 'Mint runners');
      await page.getByRole('button', { name: 'More actions' }).click();
      await page.getByRole('menuitem', { name: 'Choose a different MOC' }).waitFor();
    },
  },
  {
    slug: 'link-picker',
    task: '12.3',
    shows:
      '"Basil cuttings" (no parent), "Link to MOC" tapped: the picker lists only maps, the root note first, then A–Z',
    hash: noteHash('Basil cuttings'),
    run: async (page) => {
      await heading(page, 'Basil cuttings');
      await page.getByRole('button', { name: 'More actions' }).click();
      await page.getByRole('menuitem', { name: 'Link to MOC' }).click();
      await pickerReady(page, 'Link to MOC');
    },
  },
  {
    slug: 'add-to-map',
    task: '12.3',
    shows:
      '"Herb Garden (MOC)", "Add a note to this map" tapped: the picker of file notes, three opened before under "Recent", type chips',
    hash: noteHash('Herb Garden (MOC)'),
    run: async (page) => {
      await heading(page, 'Herb Garden (MOC)');
      await page.getByRole('button', { name: 'Add a note to this map' }).click();
      await pickerReady(page, 'Add a note to this map');
    },
  },
  {
    slug: 'parent-field',
    task: '12.3',
    shows:
      'Person title step for "Robin Sample" with "Herb Garden (MOC)" chosen as parent: the preview has the `#+parent:` line (Change, Remove)',
    hash: () => '#/new/person?title=Robin+Sample',
    run: async (page) => {
      await page.getByRole('button', { name: /Choose a parent MOC/u }).click();
      const dialog = await pickerReady(page, 'Link to MOC');
      await dialog.getByRole('option', { name: /Herb Garden/u }).click();
      await page.locator('[data-parent-chosen]').waitFor();
      await page.locator('[data-preview-text]', { hasText: '#+parent:' }).waitFor();
    },
  },
  {
    slug: 'undo-toast',
    task: '12.3',
    shows:
      '"Basil cuttings" just linked to "Herb Garden (MOC)": the toast "Linked to Herb Garden (MOC)" with Undo (the harness undoes it after the capture)',
    hash: noteHash('Basil cuttings'),
    run: async (page) => {
      await heading(page, 'Basil cuttings');
      await page.getByRole('button', { name: 'More actions' }).click();
      await page.getByRole('menuitem', { name: 'Link to MOC' }).click();
      const dialog = await pickerReady(page, 'Link to MOC');
      await dialog.getByRole('option', { name: /Herb Garden/u }).click();
      await page.getByRole('button', { name: 'Undo' }).waitFor();
    },
  },
  {
    slug: 'picker-link-to',
    task: 'Q76',
    shows:
      'Editing "Seed saving", Insert link, "Create note “Mint runners!”", Note, Create: the file name is taken by "Mint runners", so the sheet offers "Link to “Mint runners”" (it inserts the link and stays in the editor)',
    hash: noteHash('Seed saving'),
    run: async (page) => {
      await heading(page, 'Seed saving');
      await page.getByText('Edit', { exact: true }).click();
      const editor = page.getByRole('textbox', { name: 'Note text' });
      await editor.waitFor();
      await editor.locator('.cm-line').last().click();
      await page.keyboard.press('Control+End');
      const bar = page.locator('[data-accessory-bar]').getByRole('button', { name: 'Insert link' });
      if (await bar.isVisible()) await bar.click();
      else await page.keyboard.press('Control+k');
      const picker = page.getByRole('dialog', { name: 'Insert link' });
      await picker.waitFor();
      await picker.getByRole('combobox').fill('Mint runners!');
      await picker.getByRole('button', { name: 'Create note “Mint runners!”' }).click();
      const sheet = page.getByRole('dialog', { name: 'New note' });
      await sheet.getByRole('button', { name: /^Note/u }).first().click();
      await sheet.getByRole('button', { name: 'Create note', exact: true }).click();
      const linkTo = sheet.getByRole('button', { name: 'Link to “Mint runners”' });
      await linkTo.waitFor();
      await linkTo.scrollIntoViewIfNeeded();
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
      file: `12-${state.slug}-${view.slug}-${view.width}-${theme}.png`,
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
  const remote = await makeRemote(FIXTURES);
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
      writes: { enabled: true, keyFile: '(none: local temporary remote)' },
      rootNotePath: ROOT_NOTE,
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = app.server.address() as AddressInfo;
    const idOf = (title: string) => {
      const id = index.snapshot().nodes.find((n) => n.level === 0 && n.title === title)?.id;
      if (!id) throw new Error(`fixture note "${title}" not in the index`);
      return id;
    };
    const rev = (what: string) =>
      execFileSync('git', ['--git-dir', remote.bare, 'rev-parse', what], {
        encoding: 'utf8',
      }).trim();
    const head = () => rev(BRANCH);
    const tree = () => rev(`${BRANCH}^{tree}`);
    const started = { app, fts };
    /** Undoes the link the Undo-toast state made (a new commit restoring the bytes). */
    const undoLast = async () => {
      const res = await started.app.inject({
        method: 'POST',
        url: '/api/link/undo',
        payload: { rev: head() },
      });
      if (res.statusCode !== 200) throw new Error(`undo failed: ${res.statusCode} ${res.body}`);
    };
    return {
      url: `http://127.0.0.1:${port}`,
      idOf,
      head,
      tree,
      undoLast,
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

function readme(shots: Shot[]): string {
  const rows = shots.map(
    (s) =>
      `| \`${s.file}\` | ${s.state.task} | ${s.view.width}px | ${s.theme} | ${s.state.shows} |`,
  );
  return [
    '# Batch 12 screenshots (link to MOC)',
    '',
    'These are **harness captures, not device captures**: Playwright Chromium (headless) against the',
    'built app served by `vite preview`, with `/api` proxied (review proxy) to the real API',
    '(`buildApp`, `NotesRepo`, `ServedIndex`, writes enabled, `ROOT_NOTE_PATH` =',
    '`maps/sample_root.org`) over a temporary local bare remote seeded from',
    '`fixtures/moc-link/before/` and deleted afterwards. Regenerate with `npm run screenshots`',
    '(script: `apps/web/scripts/screenshots-moc.ts`).',
    '',
    '- **390×844** (scale 2, touch), **820×1180** (scale 2, no touch), **1280×800** (scale 1).',
    '- The on-screen keyboard is **not** emulated in this set.',
    '- The device clock is fixed to 13 December 2026, 09:30 (the parent-field preview shows',
    '  `#+created: [2026-12-13 Sun]`).',
    '- Writes: the Undo-toast state links "Basil cuttings" to "Herb Garden (MOC)" for real and the',
    '  harness undoes it through the API after each capture; the picker state sends one create that',
    "  the server refuses as a duplicate before writing. The harness checks the remote's tree is the",
    '  one it started with. The toast is captured within its 4 seconds. Animations are finished',
    '  before each capture; reduced motion is on. The harness checks every visible control is at',
    '  least 44×44 px. All content is invented sample text.',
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
  api: Awaited<ReturnType<typeof startApi>>,
  setServer: (s: Awaited<ReturnType<typeof preview>>) => void,
  setBrowser: (b: Awaited<ReturnType<typeof chromium.launch>>) => void,
): Promise<void> {
  const server = await preview({
    root: WEB_ROOT,
    preview: {
      port: 4193,
      strictPort: false,
      proxy: { '/api': apiProxy(api.url, { allowSave: true }) },
    },
  });
  const base = server.resolvedUrls?.local[0]?.replace(/\/$/, '');
  setServer(server);
  if (!base) throw new Error('vite preview did not report a URL');
  const browser = await chromium.launch();
  setBrowser(browser);
  const staging = join(dirname(OUT_DIR), `.batch12-staging-${process.pid}`);
  const backup = join(dirname(OUT_DIR), `.batch12-backup-${process.pid}`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  const before = api.tree();
  // Notes opened before on this device (the Recent rows of "Add a note to this map").
  const opened = OPENED.map((t, i) => ({ id: api.idOf(t), at: CLOCK.getTime() - (i + 1) * 3.6e6 }));
  const writes: string[] = [];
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
      const page = await ctx.newPage();
      page.on('request', (req) => {
        if (isApiWrite(req)) {
          writes.push(`${shot.state.slug}: ${req.method()} ${new URL(req.url()).pathname}`);
        }
      });
      await page.goto(`${base}/${shot.state.hash(api.idOf)}`);
      await page.evaluate(() => document.fonts.ready);
      await shot.state.run(page, ctx);
      await settle(page);
      await page.screenshot({ path: join(staging, shot.file), caret: 'hide' });
      const [measured, failed] = await auditTouchTargets(page, shot.file, INLINE);
      touchMeasured += measured;
      touchFailures += failed;
      await ctx.close();
      if (shot.state.slug === 'undo-toast') await api.undoLast();
      console.log(`captured ${shot.file}`);
    }
    const expected = ['undo-toast: POST /api/link', 'picker-link-to: POST /api/notes'];
    const unexpected = writes.filter((w) => !expected.includes(w));
    if (unexpected.length) throw new Error(`unexpected writes: ${unexpected.join(', ')}`);
    if (api.tree() !== before) throw new Error("the temporary remote's tree changed");
    if (touchFailures) {
      throw new Error(`touch-target audit failed: ${touchFailures} problem(s), see above`);
    }
    console.log(
      `touch targets ok: ${touchMeasured} visible controls measured, all at least 44x44 px`,
    );
    console.log(
      `writes: ${writes.length} (links undone, duplicates refused); remote tree unchanged`,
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

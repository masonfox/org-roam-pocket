/**
 * Regenerates docs/screenshots/batch8/ (note creation, tasks 8.2 and 8.4)
 * from the BUILT app against the REAL API: `npm run screenshots` builds
 * apps/web, then this script starts the API over a local bare remote seeded
 * from fixtures/read-view (deleted afterwards), serves dist/ with `vite
 * preview` proxying /api through the review proxy (reads, saves and creates),
 * and captures with Playwright Chromium. These are harness captures, not
 * device captures.
 *
 * Writes are enabled so the create controls are live, but the harness never
 * creates a note: the only write it sends is the duplicate attempt, which the
 * server refuses before writing. It checks afterwards that the temporary
 * remote's branch did not move.
 *
 * States: the New tab (template cards and the journal stub), the title step
 * with its preview for each template, the duplicate message, the offline
 * state, and the missing-link sheet with its create buttons.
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
const OUT_DIR = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'batch8');
const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures', 'read-view');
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

/** The title step's field (labelled "Name" for a person, "Title" otherwise, C35). */
const titleField = (page: Page) => page.locator('[data-title-step] input[type="text"]');

/** Title step for a template, opened with ?title= (as Find's "Create note" does). */
function titleState(kind: string, label: string, title: string, path: string): State {
  return {
    slug: `title-${kind}`,
    task: '8.2',
    shows: `${label} title step for "${title}": the preview of \`${path}\` rendered by the same renderTemplate as the server (ID placeholder, created at the device clock)`,
    hash: () => `#/new/${kind}?title=${encodeURIComponent(title).replace(/%20/g, '+')}`,
    run: async (page) => {
      await titleField(page).waitFor();
      await page.locator('[data-preview-text]').waitFor();
    },
  };
}

const STATES: State[] = [
  {
    slug: 'new-tab',
    task: '8.2',
    shows:
      'New tab: four template cards (Note, Literature, Map of content, Person) and the disabled journal shortcut with its reason',
    hash: () => '#/new',
    run: async (page) => {
      await page.getByText('Map of content', { exact: true }).first().waitFor();
    },
  },
  titleState('note', 'Note', 'Mulch depth', 'permanent/mulch_depth.org'),
  titleState('literature', 'Literature', 'Sample Novel', 'literature/sample_novel.org'),
  titleState('moc', 'Map of content', 'Soil topics', 'maps/soil_topics.org'),
  titleState('person', 'Person', 'Robin Sample', 'people/robin_sample.org'),
  {
    slug: 'duplicate',
    task: '8.2',
    shows:
      'Note titled "Compost basics": the server found permanent/compost_basics.org after pulling and refused (409); the message names the existing note, with "Open “Compost basics”"',
    hash: () => '#/new/note?title=Compost+basics',
    run: async (page) => {
      await page.getByRole('button', { name: 'Create note', exact: true }).click();
      await page.locator('[data-duplicate]').waitFor();
    },
  },
  {
    slug: 'offline',
    task: '8.2',
    shows:
      'Literature title step with the device offline: Create disabled and "Creating notes needs a connection"',
    hash: () => '#/new/literature?title=Sample+Novel',
    run: async (page, ctx) => {
      await titleField(page).waitFor();
      await ctx.setOffline(true);
      await page.getByText('Creating notes needs a connection', { exact: false }).waitFor();
    },
  },
  {
    slug: 'missing-link',
    task: '8.4',
    shows:
      '"Compost basics", `[[roam:Worm Bin]]` tapped: "Create as Note (permanent)" and "Choose a template…" enabled, Cancel',
    hash: (idOf) => `#/note/${encodeURIComponent(idOf('Compost basics'))}`,
    run: async (page) => {
      await page.getByRole('heading', { level: 1, name: 'Compost basics' }).waitFor();
      await page.getByRole('button', { name: /^Worm Bin/ }).click();
      await page.getByRole('dialog', { name: "“Worm Bin” doesn't exist yet" }).waitFor();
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
      file: `8-${state.slug}-${view.slug}-${view.width}-${theme}.png`,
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
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = app.server.address() as AddressInfo;
    const idOf = (title: string) => {
      const id = index.snapshot().nodes.find((n) => n.level === 0 && n.title === title)?.id;
      if (!id) throw new Error(`fixture note "${title}" not in the index`);
      return id;
    };
    const head = () =>
      execFileSync('git', ['--git-dir', remote.bare, 'rev-parse', BRANCH], {
        encoding: 'utf8',
      }).trim();
    const started = { app, fts };
    return {
      url: `http://127.0.0.1:${port}`,
      idOf,
      head,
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
    '# Batch 8 screenshots (note creation)',
    '',
    'These are **harness captures, not device captures**: Playwright Chromium (headless) against the',
    'built app served by `vite preview`, with `/api` proxied (review proxy: reads, saves and creates)',
    'to the real API (`buildApp`, `NotesRepo`, `ServedIndex`, writes enabled) over a temporary local',
    'bare remote seeded from `fixtures/read-view/` and deleted afterwards. Regenerate with',
    '`npm run screenshots` (script: `apps/web/scripts/screenshots-create.ts`).',
    '',
    '- **390×844** (scale 2, touch), **820×1180** (scale 2, no touch), **1280×800** (scale 1).',
    '- The on-screen keyboard is **not** emulated in this set.',
    '- The device clock is fixed to 13 December 2026, 09:30, so the previews show',
    '  `#+created: [2026-12-13 Sun 09:30]` (Person: `[2026-12-13 Sun]`). The real file gets a new',
    '  ID where the preview shows `(new ID on create)`.',
    '- Offline is Playwright `setOffline(true)` after the page loaded.',
    '- No note is created: the only write sent is the duplicate attempt, which the server refuses',
    "  before writing; the harness checks the remote's branch did not move. Animations are finished",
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
  const staging = join(dirname(OUT_DIR), `.batch8-staging-${process.pid}`);
  const backup = join(dirname(OUT_DIR), `.batch8-backup-${process.pid}`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  const before = api.head();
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
      await ctx.addInitScript((theme) => {
        window.localStorage.setItem('orp-theme', theme);
      }, shot.theme);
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
      console.log(`captured ${shot.file}`);
    }
    const unexpected = writes.filter((w) => !w.startsWith('duplicate: POST /api/notes'));
    if (unexpected.length) throw new Error(`unexpected writes: ${unexpected.join(', ')}`);
    if (api.head() !== before) throw new Error('the temporary remote moved: a note was created');
    if (touchFailures) {
      throw new Error(`touch-target audit failed: ${touchFailures} problem(s), see above`);
    }
    console.log(
      `touch targets ok: ${touchMeasured} visible controls measured, all at least 44x44 px`,
    );
    console.log(`writes: ${writes.length} duplicate attempt(s), all refused; remote unchanged`);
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

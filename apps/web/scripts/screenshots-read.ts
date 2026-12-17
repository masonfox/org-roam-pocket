/**
 * Regenerates docs/screenshots/batch4/ (the read view, tasks 4.1 to 4.4)
 * from the BUILT app against the REAL API: `npm run screenshots` builds
 * apps/web, then this script starts the API (buildApp, NotesRepo,
 * ServedIndex) over a local bare remote seeded from fixtures/read-view,
 * serves dist/ with `vite preview` proxying /api to it, and captures with
 * Playwright Chromium. These are harness captures, not device captures.
 *
 * Checks before publishing: the note opens in Read mode; at 1024px and 1280px
 * the outline column and the backlinks are visible beside the body; at 390px
 * and 1023px the outline is hidden and the backlinks sit below the body;
 * every request the read view sends is a GET; every visible control is at
 * least 44x44 px (inline links in running text are exempt, WCAG 2.5.8).
 *
 * Needs Chromium for Playwright once: `npx playwright install chromium`.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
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
const OUT_DIR = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'batch4');
const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures', 'read-view');
const THEMES = ['light', 'sepia', 'dark'] as const;
type Theme = (typeof THEMES)[number];
const HEIGHTS: Record<number, number> = { 390: 844, 820: 1180, 1280: 800 };
const FIXED_NOW = new Date('2026-12-14T09:30:00');
/** Inline links in running text: exempt from the 44px rule (WCAG 2.5.8 "inline"). */
const INLINE = '[data-inline]';

interface NoteShot {
  slug: string;
  title: string;
  task: string;
  shows: string;
  /** Open the missing-link sheet by tapping this link text before capturing. */
  tapMissing?: string;
}

const NOTES: NoteShot[] = [
  {
    slug: 'person',
    title: 'Pat Sample',
    task: '4.2',
    shows:
      'Person note: "Person · in Sample Garden (MOC)", aka and created line, tag chip, checklist, Linked from with journal snippets',
  },
  {
    slug: 'moc',
    title: 'Sample Garden (MOC)',
    task: '4.2',
    shows: 'MOC note: Notes · 5 as rows with type labels, disabled "Add a note to this map"',
  },
  {
    slug: 'missing-link',
    title: 'Compost basics',
    task: '4.1/4.3',
    shows:
      'Note with missing links (dashed): table, TODO heading with tag chip and SCHEDULED date, DONE heading, quote, external link',
  },
];

interface Shot {
  file: string;
  title: string;
  width: number;
  theme: Theme;
  task: string;
  shows: string;
  tapMissing?: string;
}

const SHOTS: Shot[] = [
  ...NOTES.flatMap((n) =>
    // 820: the heading hierarchy at tablet width (batch 9, Mason 2026-12-16).
    [390, 820, 1280].flatMap((width) =>
      THEMES.map((theme): Shot => ({
        file: `4-${n.slug}-${width}-${theme}.png`,
        title: n.title,
        width,
        theme,
        task: width >= 1024 ? `${n.task}, 4.4` : n.task,
        shows: `${n.shows}${width >= 1024 ? '; outline column and backlinks beside the body' : ''}`,
      })),
    ),
  ),
  ...(['light', 'dark'] as const).flatMap((theme) =>
    [390, 1280].map((width): Shot => ({
      file: `4.3-missing-link-sheet-${width}-${theme}.png`,
      title: 'Compost basics',
      width,
      theme,
      task: '4.3',
      shows:
        'Missing roam: link sheet: "“Worm Bin” doesn\'t exist yet", "Create as Note (permanent)" and "Choose a template…" (enabled since batch 8; this harness runs with writes disabled, so a tap would be refused), Cancel',
      tapMissing: 'Worm Bin',
    })),
  ),
];

async function startApi(): Promise<{
  url: string;
  ids: Map<string, string>;
  close: () => Promise<void>;
}> {
  const remote = await makeRemote(FIXTURES);
  const repo = new NotesRepo({
    dir: remote.appDir,
    remote: remote.bare,
    branch: BRANCH,
    author: APP_AUTHOR,
    canPush: false,
  });
  // Full-text search in memory: nothing to clean up on exit.
  const fts = FtsStore.open(null);
  const index = new ServedIndex(fts);
  await repo.ensureClone();
  await refreshIndex(repo, index, true);
  // Writes disabled: the harness only reads.
  const app = buildApp({
    repo,
    index,
    writes: { enabled: false, reason: 'no deploy key', message: 'Writes disabled: no deploy key' },
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address() as AddressInfo;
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
      await app.close();
      fts.close();
      remote.cleanup();
    },
  };
}

async function openNote(page: Page, base: string, id: string): Promise<void> {
  await page.goto(`${base}/#/note/${encodeURIComponent(id)}`);
  await page.waitForSelector('[data-note-header]');
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Read mode by default; outline and backlinks beside the body from 1024px;
 * below that the outline is hidden and the backlinks start below the body.
 */
async function checkLayout(
  browser: Browser,
  base: string,
  ids: Map<string, string>,
): Promise<void> {
  const id = ids.get('Compost basics');
  if (!id) throw new Error('fixture note "Compost basics" not in the index');
  for (const width of [390, 1023, 1024, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: HEIGHTS[width] ?? 800 } });
    const page = await ctx.newPage();
    await openNote(page, base, id);
    // No named helper functions in here: tsx would wrap them in __name(), which
    // does not exist in the page.
    const got = await page.evaluate(() => {
      const read = document.querySelector<HTMLInputElement>('input[type="radio"][value="read"]');
      const ob = document.querySelector('[data-outline]')?.getBoundingClientRect() ?? null;
      const bodyEl = document.querySelector('[data-note-body]');
      const body = bodyEl?.getBoundingClientRect() ?? null;
      const bodyStyle = bodyEl ? getComputedStyle(bodyEl) : null;
      const bl = document.querySelector('[data-backlinks]')?.getBoundingClientRect() ?? null;
      return {
        read: read?.checked ?? false,
        outlineVisible: !!ob && ob.width > 0 && ob.height > 0,
        outlineLeft: ob?.left ?? 0,
        outlineTop: ob?.top ?? 0,
        bodyVisible:
          !!body &&
          body.width > 0 &&
          body.height > 0 &&
          bodyStyle?.visibility === 'visible' &&
          bodyStyle.display !== 'none',
        bodyRight: body?.right ?? 0,
        bodyBottom: body?.bottom ?? 0,
        backlinksVisible: !!bl && bl.height > 0,
        backlinksLeft: bl?.left ?? 0,
        backlinksTop: bl?.top ?? 0,
        viewportHeight: window.innerHeight,
      };
    });
    await ctx.close();
    const wide = width >= 1024;
    const ok =
      got.read &&
      got.backlinksVisible &&
      got.bodyVisible &&
      (wide
        ? got.outlineVisible &&
          got.outlineLeft >= got.bodyRight &&
          got.backlinksLeft >= got.bodyRight &&
          got.outlineTop < got.viewportHeight
        : !got.outlineVisible && got.backlinksTop >= got.bodyBottom);
    if (!ok) throw new Error(`read-view layout check failed at ${width}px: ${JSON.stringify(got)}`);
    console.log(
      `layout ok at ${width}px: Read mode, ${wide ? 'outline and backlinks in the column right of the body' : 'outline hidden, backlinks below the body'}`,
    );
  }
}

function readme(shots: Shot[]): string {
  const rows = shots.map(
    (s) => `| \`${s.file}\` | ${s.task} | ${s.width}px | ${s.theme} | ${s.shows} |`,
  );
  return [
    '# Batch 4 screenshots (read view)',
    '',
    'These are **harness captures, not device captures**: Playwright Chromium (headless) against the',
    'built app served by `vite preview`, with `/api` proxied to the real API (`buildApp`, `NotesRepo`,',
    '`ServedIndex`) over a local bare remote seeded from `fixtures/read-view/`. Regenerate with',
    '`npm run screenshots` (script: `apps/web/scripts/screenshots-read.ts`). Viewports are 390×844',
    '(phone, device scale 2) and 1280×800 (desktop, scale 1). The theme is set the way a user sets it',
    '(the saved setting in localStorage). Reduced motion is on. Headless Chromium reports zero',
    'safe-area insets. All content is invented sample text from `fixtures/read-view/`.',
    '',
    'To open the same notes in a browser yourself (`npm run dev`), see',
    '[`docs/run-read-view.md`](../../run-read-view.md).',
    '',
    '| File | Task | Width | Theme | Shows |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

async function main(): Promise<void> {
  const api = await startApi();
  const server = await preview({
    root: WEB_ROOT,
    preview: { port: 4189, strictPort: false, proxy: { '/api': apiProxy(api.url) } },
  });
  const base = server.resolvedUrls?.local[0]?.replace(/\/$/, '');
  if (!base) throw new Error('vite preview did not report a URL');
  const browser = await chromium.launch();
  const staging = join(dirname(OUT_DIR), `.batch4-staging-${process.pid}`);
  const backup = join(dirname(OUT_DIR), `.batch4-backup-${process.pid}`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  const nonGet: string[] = [];
  try {
    await checkLayout(browser, base, api.ids);
    let touchFailures = 0;
    let touchMeasured = 0;
    for (const shot of SHOTS) {
      const id = api.ids.get(shot.title);
      if (!id) throw new Error(`fixture note "${shot.title}" not in the index`);
      const ctx = await browser.newContext({
        viewport: { width: shot.width, height: HEIGHTS[shot.width] ?? 800 },
        deviceScaleFactor: shot.width < 1024 ? 2 : 1,
        reducedMotion: 'reduce',
        colorScheme: 'light',
      });
      await ctx.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
        'orp-theme',
        shot.theme,
      ] as const);
      const page = await ctx.newPage();
      page.on('request', (req) => {
        if (isApiWrite(req)) {
          nonGet.push(`${req.method()} ${req.url()}`);
        }
      });
      await page.clock.setFixedTime(FIXED_NOW);
      await openNote(page, base, id);
      if (shot.tapMissing) {
        await page.getByRole('button', { name: new RegExp(`^${shot.tapMissing}`) }).click();
        await page.getByRole('dialog').waitFor();
      }
      await page.screenshot({ path: join(staging, shot.file) });
      const [measured, failed] = await auditTouchTargets(page, shot.file, INLINE);
      touchMeasured += measured;
      touchFailures += failed;
      await ctx.close();
      console.log(`captured ${shot.file}`);
    }
    if (nonGet.length) throw new Error(`the read view sent non-GET requests: ${nonGet.join(', ')}`);
    console.log('read-only ok: every /api request the read view sent was a GET');
    if (touchFailures) {
      throw new Error(`touch-target audit failed: ${touchFailures} problem(s), see above`);
    }
    console.log(
      `touch targets ok: ${touchMeasured} visible controls measured (inline links exempt), all at least 44x44 px`,
    );
    const readmePath = join(OUT_DIR, 'README.md');
    const options = { ...(await resolveConfig(readmePath)), filepath: readmePath };
    writeFileSync(join(staging, 'README.md'), await format(readme(SHOTS), options));
    publishDir(staging, OUT_DIR, backup);
    console.log(`wrote ${SHOTS.length} screenshots and README.md to ${OUT_DIR}`);
  } finally {
    rmSync(staging, { recursive: true, force: true });
    await browser.close();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    await api.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

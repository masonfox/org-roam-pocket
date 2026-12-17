/**
 * Regenerates docs/screenshots/batch5/ (the Find screen, task 5.3) from the
 * BUILT app against the REAL API: `npm run screenshots` builds apps/web, then
 * this script starts the API (buildApp, NotesRepo, ServedIndex and an
 * in-memory FTS store) over a local bare remote seeded from
 * fixtures/read-view, serves dist/ with `vite preview` proxying /api to it,
 * and captures with Playwright Chromium. These are harness captures, not
 * device captures.
 *
 * Checks before publishing: the search field is focused when Find opens and
 * Titles is selected; the type chips sit in one row at every width; full text
 * sends one debounced request per query; every request Find sends is a GET;
 * every visible control is at least 44x44 px.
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
import { isApiWrite } from './api-writes.ts';

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_DIR = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'batch5');
const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures', 'read-view');
const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];
const WIDTHS = [390, 1280] as const;
const HEIGHTS: Record<number, number> = { 390: 844, 1280: 800 };
const FIXED_NOW = new Date('2026-12-14T09:30:00');
const HOUR = 3_600_000;

interface State {
  slug: string;
  shows: string;
  mode: 'titles' | 'text';
  query: string;
  /** Wait for this text before capturing. */
  ready: string;
}

const STATES: State[] = [
  {
    slug: 'recent',
    shows:
      'Find on open: field focused, Titles selected, chips with counts in one row, Recent with "<relative date> · <n> backlinks" (a MOC: "<n> notes")',
    mode: 'titles',
    query: '',
    ready: 'Recent',
  },
  {
    slug: 'titles',
    shows:
      'Titles results for "sample": prefix match first, then word-start matches; chip counts follow the query',
    mode: 'titles',
    query: 'sample',
    ready: '3 titles',
  },
  {
    slug: 'full-text',
    shows:
      'Full text for "roadmap": "2 notes", groups with type label and title, snippets with the matched word marked, heading name over a heading hit',
    mode: 'text',
    query: 'roadmap',
    ready: '2 notes',
  },
  {
    slug: 'no-result',
    shows:
      'No title match for "worm bin": the sentence, "Search full text for …" and "Create note …" (enabled since batch 8: it opens the title step)',
    mode: 'titles',
    query: 'worm bin',
    ready: 'No titles or aliases match',
  },
];

interface Shot {
  file: string;
  state: State;
  width: number;
  theme: Theme;
}

const SHOTS: Shot[] = STATES.flatMap((state) =>
  WIDTHS.flatMap((width) =>
    THEMES.map((theme): Shot => ({
      file: `5.3-find-${state.slug}-${width}-${theme}.png`,
      state,
      width,
      theme,
    })),
  ),
);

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
  const fts = FtsStore.open(null);
  const index = new ServedIndex(fts);
  await repo.ensureClone();
  await refreshIndex(repo, index, true);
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

/** Field focused and Titles selected on open; chips in one row. */
async function checkOpen(page: Page, label: string): Promise<void> {
  const got = await page.evaluate(() => {
    const active = document.activeElement;
    const titles = document.querySelector<HTMLInputElement>('input[type="radio"][value="titles"]');
    const boxes = [...document.querySelectorAll('[data-chips] > button > span')].map((b) =>
      b.getBoundingClientRect(),
    );
    const chips = boxes.map((b) => b.top);
    // Each chip face starts after the previous one ends (no squeezed, overlapping chips).
    const overlap = boxes.some((b, i) => i > 0 && b.left < (boxes[i - 1]?.right ?? 0) - 0.5);
    return {
      focused: active instanceof HTMLInputElement && active.type === 'search',
      titles: titles?.checked ?? false,
      chips: chips.length,
      rows: new Set(chips.map((t) => Math.round(t))).size,
      overlap,
    };
  });
  if (!got.focused || !got.titles || got.chips !== 6 || got.rows !== 1 || got.overlap) {
    throw new Error(`Find open check failed on ${label}: ${JSON.stringify(got)}`);
  }
}

function readme(shots: Shot[]): string {
  const rows = shots.map(
    (s) => `| \`${s.file}\` | 5.3 | ${s.width}px | ${s.theme} | ${s.state.shows} |`,
  );
  return [
    '# Batch 5 screenshots (Find)',
    '',
    'These are **harness captures, not device captures**: Playwright Chromium (headless) against the',
    'built app served by `vite preview`, with `/api` proxied to the real API (`buildApp`, `NotesRepo`,',
    '`ServedIndex`, an in-memory SQLite FTS5 store) over a local bare remote seeded from',
    '`fixtures/read-view/`. Regenerate with `npm run screenshots` (script:',
    '`apps/web/scripts/screenshots-find.ts`). Viewports are 390×844 (phone, device scale 2) and',
    '1280×800 (desktop, scale 1). The clock is fixed at 2026-12-14 09:30 and three notes are marked',
    'as opened on this device (Recent dates). The theme is set the way a user sets it (the saved',
    'setting in localStorage). Reduced motion is on. All content is invented sample text from',
    '`fixtures/read-view/`.',
    '',
    'To try the same searches in a browser yourself (`npm run dev`), see the "Search"',
    'section of [`docs/run-read-view.md`](../../run-read-view.md).',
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
    preview: { port: 4190, strictPort: false, proxy: { '/api': apiProxy(api.url) } },
  });
  const base = server.resolvedUrls?.local[0]?.replace(/\/$/, '');
  if (!base) throw new Error('vite preview did not report a URL');
  const viewed = [
    { title: 'Pat Sample', at: FIXED_NOW.getTime() - 20 * HOUR },
    { title: 'Compost basics', at: FIXED_NOW.getTime() - 2 * HOUR },
    { title: 'Sample Garden (MOC)', at: FIXED_NOW.getTime() - 4 * 24 * HOUR },
  ]
    .sort((a, b) => b.at - a.at)
    .map(({ title, at }) => {
      const id = api.ids.get(title);
      if (!id) throw new Error(`fixture note "${title}" not in the index`);
      return { id, at };
    });
  const browser = await chromium.launch();
  const staging = join(dirname(OUT_DIR), `.batch5-staging-${process.pid}`);
  const backup = join(dirname(OUT_DIR), `.batch5-backup-${process.pid}`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  const nonGet: string[] = [];
  try {
    let touchFailures = 0;
    let touchMeasured = 0;
    for (const shot of SHOTS) {
      const ctx = await browser.newContext({
        viewport: { width: shot.width, height: HEIGHTS[shot.width] ?? 800 },
        deviceScaleFactor: shot.width < 1024 ? 2 : 1,
        reducedMotion: 'reduce',
        colorScheme: 'light',
      });
      await ctx.addInitScript(
        ([theme, recent]) => {
          window.localStorage.setItem('orp-theme', theme);
          window.localStorage.setItem('orp-recent', recent);
        },
        [shot.theme, JSON.stringify(viewed)] as const,
      );
      const page = await ctx.newPage();
      const searches: string[] = [];
      page.on('request', (req) => {
        if (!req.url().includes('/api/')) return;
        if (isApiWrite(req)) nonGet.push(`${req.method()} ${req.url()}`);
        if (req.url().includes('/api/search')) searches.push(req.url());
      });
      await page.clock.setFixedTime(FIXED_NOW);
      await page.goto(`${base}/#/find`);
      await page.locator('#main').getByRole('heading', { name: 'Recent' }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      await checkOpen(page, shot.file);
      if (shot.state.mode === 'text') await page.getByText('Full text', { exact: true }).click();
      if (shot.state.query) {
        await page.getByRole('searchbox').pressSequentially(shot.state.query, { delay: 20 });
      }
      await page.locator('#main').getByText(shot.state.ready).first().waitFor();
      if (shot.state.mode === 'text' && searches.length !== 1) {
        throw new Error(
          `expected one debounced search on ${shot.file}, got ${searches.join(', ')}`,
        );
      }
      if (shot.state.mode === 'titles' && searches.length !== 0) {
        throw new Error(`title search sent requests on ${shot.file}: ${searches.join(', ')}`);
      }
      // Leave the field focused (as on a device), but hide the caret blink from the capture.
      await page.screenshot({ path: join(staging, shot.file), caret: 'hide' });
      const [measured, failed] = await auditTouchTargets(page, shot.file);
      touchMeasured += measured;
      touchFailures += failed;
      await ctx.close();
      console.log(`captured ${shot.file}`);
    }
    if (nonGet.length) throw new Error(`Find sent non-GET requests: ${nonGet.join(', ')}`);
    console.log('read-only ok: every /api request Find sent was a GET');
    console.log(
      'open ok: field focused, Titles selected, chips in one row without overlap at every width',
    );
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
    await browser.close();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    await api.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

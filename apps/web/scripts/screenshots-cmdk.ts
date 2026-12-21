/**
 * Regenerates docs/screenshots/cmdk-search/ (the quick search, `cmdk-quick-search`)
 * from the BUILT app (dist/, run `npm run build -w @org-roam-pocket/web` first)
 * against the REAL API: the API (buildApp, NotesRepo, ServedIndex and an
 * in-memory FTS store) runs over a local bare remote seeded from
 * fixtures/quick-search, `vite preview` serves dist/ with /api proxied to it,
 * and Playwright Chromium captures. Keyboard states are real key presses
 * (Meta+k, typing, arrows, Enter). Harness captures, not device captures.
 *
 * Output: docs/screenshots/cmdk-search/ by default (the committed set);
 * `CMDK_OUT=<dir>` writes elsewhere and `CMDK_ALL=1` captures every state
 * (the QA set, not committed).
 *
 * Needs Chromium for Playwright once: `npx playwright install chromium`.
 */
import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright';
import { preview } from 'vite';
import { NotesRepo } from '../../api/src/git/repo.ts';
import { ServedIndex } from '../../api/src/notes.ts';
import { FtsStore } from '../../api/src/search/store.ts';
import { buildApp, refreshIndex } from '../../api/src/server.ts';
import { APP_AUTHOR, BRANCH, makeRemote } from '../../api/test/bare-remote.ts';
import { apiProxy } from './api-proxy.ts';

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures', 'quick-search');
const OUT =
  process.env.CMDK_OUT ?? join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'cmdk-search');
const ALL = process.env.CMDK_ALL === '1';
const FIXED_NOW = new Date('2026-12-14T09:30:00');
const HOUR = 3_600_000;
const HEIGHTS: Record<number, number> = { 390: 844, 800: 900, 1024: 768, 1440: 900 };
const LONG_QUERY = 'replacing the second wheelbarrow before the spring planting season starts';

type Theme = 'light' | 'dark';

interface Shot {
  file: string;
  width: number;
  theme: Theme;
  /** `today`, `find` or a fixture note's title. */
  page: string;
  platform?: string;
  run: (page: Page, ctx: Ctx) => Promise<void>;
}
interface Ctx {
  offline: (on: boolean) => Promise<void>;
}

const open = async (page: Page) => {
  await page.keyboard.press('Meta+k');
  await page.locator('dialog[data-quick-search]').waitFor();
};
const field = (page: Page) => page.getByRole('combobox', { name: 'Search titles and aliases' });
const type = async (page: Page, q: string) => {
  await field(page).pressSequentially(q, { delay: 15 });
};
const rows = (page: Page) => page.locator('dialog[data-quick-search] [role="option"]');
const resultsHeader = (page: Page) =>
  page.locator('dialog[data-quick-search] h2').filter({ hasText: /titles?$|^Top \d+ of \d+$/u });

/** The states. `committed`: part of the set kept in docs/ (the rest is the QA set). */
const STATES: {
  slug: string;
  committed: boolean;
  run: (page: Page, ctx: Ctx) => Promise<void>;
}[] = [
  {
    slug: '01-rest',
    committed: true,
    run: async (page) => void (await page.locator('[data-sidebar-search]').waitFor()),
  },
  {
    slug: '02-empty-recent',
    committed: true,
    run: async (page) => {
      await open(page);
      await page.locator('dialog[data-quick-search] h2', { hasText: 'Recent' }).waitFor();
    },
  },
  {
    slug: '03-results-mix',
    committed: true,
    run: async (page) => {
      await open(page);
      await type(page, 'garden');
      await resultsHeader(page).waitFor();
    },
  },
  {
    slug: '04-alias',
    committed: false,
    run: async (page) => {
      await open(page);
      await type(page, 'pat');
      await page.getByText('aka Pat').first().waitFor();
    },
  },
  {
    slug: '05-long-title',
    committed: false,
    run: async (page) => {
      await open(page);
      await type(page, 'garden tool');
      await page.getByText('Garden tool shed inventory').first().waitFor();
    },
  },
  {
    slug: '06-long-query-no-match',
    committed: false,
    run: async (page) => {
      await open(page);
      await field(page).fill(LONG_QUERY);
      await page.getByText('No titles or aliases match').waitFor();
    },
  },
  {
    slug: '07-no-match',
    committed: true,
    run: async (page) => {
      await open(page);
      await type(page, 'worm bin');
      await page.getByText('No titles or aliases match').waitFor();
    },
  },
  {
    slug: '08-offline-from-cache',
    committed: false,
    run: async (page, ctx) => {
      await ctx.offline(true);
      await open(page);
      await type(page, 'garden');
      await page.locator('[data-from-cache]').waitFor();
    },
  },
  {
    slug: '08b-offline-no-match',
    committed: true,
    run: async (page, ctx) => {
      await ctx.offline(true);
      await open(page);
      await type(page, 'worm bin');
      await page.getByText('Creating notes needs a connection.').waitFor();
    },
  },
  {
    slug: '09-keyboard-vs-hover',
    committed: false,
    run: async (page) => {
      await open(page);
      await type(page, 'garden');
      await resultsHeader(page).waitFor();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await rows(page).nth(4).hover();
    },
  },
  {
    slug: '10-before-full-text',
    committed: true,
    run: async (page) => {
      await open(page);
      await type(page, 'garden');
      await resultsHeader(page).waitFor();
      await page.keyboard.press('ArrowUp'); // wraps to the last row
    },
  },
  {
    slug: '11-after-full-text-in-find',
    committed: true,
    run: async (page) => {
      await open(page);
      await type(page, 'garden');
      await resultsHeader(page).waitFor();
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Enter');
      await page.locator('#main [data-find]').waitFor();
      await page
        .locator('#main')
        .getByText(/\d+ notes?$/u)
        .first()
        .waitFor();
    },
  },
];

function shots(): Shot[] {
  const out: Shot[] = [];
  for (const width of [1440, 1024] as const) {
    for (const theme of ['light', 'dark'] as const) {
      for (const s of STATES) {
        if (!ALL && !s.committed) continue;
        out.push({
          file: `A-${s.slug}-${width}-${theme}.png`,
          width,
          theme,
          page: s.slug === '01-rest' ? 'today' : 'Raised bed layout',
          run: s.run,
        });
      }
    }
  }
  // The shortcut's name off Apple platforms.
  out.push({
    file: 'A-01-rest-ctrl-hint-1440-light.png',
    width: 1440,
    theme: 'light',
    page: 'today',
    platform: 'Win32',
    run: async (page) => void (await page.locator('[data-sidebar-search]').waitFor()),
  });
  // 768 to 1023px: Cmd-K goes to Find, field focused, no box.
  out.push({
    file: 'tablet-800-cmdk-goes-to-find-light.png',
    width: 800,
    theme: 'light',
    page: 'today',
    run: async (page) => {
      await page.keyboard.press('Meta+k');
      await page.locator('#main [data-find]').waitFor();
      if ((await page.locator('dialog[data-quick-search]').count()) !== 0) {
        throw new Error('the box opened below 1024');
      }
      if (!(await page.evaluate(() => document.activeElement?.getAttribute('type') === 'search'))) {
        throw new Error("Cmd-K did not focus Find's field");
      }
    },
  });
  // Phone: tapping Find while on Find focuses the field.
  for (const theme of ['light', 'dark'] as const) {
    out.push({
      file: `mobile-390-find-focused-${theme}.png`,
      width: 390,
      theme,
      page: 'find',
      run: async (page) => {
        await page.getByRole('searchbox').blur();
        await page.getByRole('link', { name: 'Find' }).click();
        const focused = await page.evaluate(
          () => document.activeElement?.getAttribute('type') === 'search',
        );
        if (!focused) throw new Error('tapping Find did not focus the field');
      },
    });
  }
  return out;
}

async function startApi() {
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

async function main() {
  mkdirSync(OUT, { recursive: true });
  const api = await startApi();
  const server = await preview({
    root: WEB_ROOT,
    preview: { port: 4191, strictPort: false, proxy: { '/api': apiProxy(api.url) } },
  });
  const base = server.resolvedUrls?.local[0]?.replace(/\/$/, '');
  if (!base) throw new Error('vite preview did not report a URL');
  const id = (t: string) => {
    const v = api.ids.get(t);
    if (!v) throw new Error(`fixture note "${t}" not in the index`);
    return v;
  };
  const viewed = [
    { title: 'Compost basics', at: FIXED_NOW.getTime() - 2 * HOUR },
    { title: 'Pat Sample', at: FIXED_NOW.getTime() - 20 * HOUR },
    { title: 'Garden bed rotation plan', at: FIXED_NOW.getTime() - 30 * HOUR },
    { title: 'Sample Garden (MOC)', at: FIXED_NOW.getTime() - 4 * 24 * HOUR },
    { title: 'Seed starting indoors', at: FIXED_NOW.getTime() - 6 * 24 * HOUR },
  ].map(({ title, at }) => ({ id: id(title), at }));
  const browser = await chromium.launch();
  try {
    for (const shot of shots()) {
      const context = await browser.newContext({
        viewport: { width: shot.width, height: HEIGHTS[shot.width] ?? 800 },
        deviceScaleFactor: shot.width < 800 ? 2 : 1,
        reducedMotion: 'reduce',
        colorScheme: 'light',
      });
      await context.addInitScript(
        ([theme, recent, platform]) => {
          window.localStorage.setItem('orp-theme', theme);
          window.localStorage.setItem('orp-recent', recent);
          if (platform) Object.defineProperty(navigator, 'platform', { get: () => platform });
        },
        [shot.theme, JSON.stringify(viewed), shot.platform ?? ''] as const,
      );
      const page = await context.newPage();
      await page.clock.setFixedTime(FIXED_NOW);
      const hash =
        shot.page === 'today' || shot.page === 'find'
          ? `#/${shot.page}`
          : `#/note/${encodeURIComponent(id(shot.page))}`;
      await page.goto(`${base}/${hash}`);
      await page.locator(shot.page === 'find' ? '#main [data-find]' : '#main').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(400);
      await shot.run(page, {
        offline: async (on) => {
          // Offline for the index age line: now = index build + 2h, so "updated 2 hours ago".
          await page.clock.setFixedTime(new Date(Date.now() + 2 * HOUR));
          await context.setOffline(on);
          await page.evaluate((o) => window.dispatchEvent(new Event(o ? 'offline' : 'online')), on);
        },
      });
      await page.waitForTimeout(250);
      await page.screenshot({ path: join(OUT, shot.file), caret: 'hide' });
      await context.close();
      console.log(`captured ${shot.file}`);
    }
  } finally {
    await browser.close();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    await api.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

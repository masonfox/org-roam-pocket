/**
 * Regenerates docs/screenshots/batch9/ (journal and Today, task 9.2) from the
 * BUILT app against the REAL API: `npm run screenshots` builds apps/web, then
 * this script starts the API over a local bare remote seeded from
 * fixtures/read-view plus fixtures/journal-days (deleted afterwards), serves
 * dist/ with `vite preview` proxying /api through the review proxy, and
 * captures with Playwright Chromium. These are harness captures, not device
 * captures.
 *
 * Writes are enabled so the add controls are live, but the harness never
 * sends one: it opens the forms and stops. It checks afterwards that no write
 * request was sent and the temporary remote's branch did not move.
 *
 * States: Today with topics, an empty today, the new-topic field focused, the
 * "Add under" field of a topic, a past date picked with the date input, and
 * offline. It also counts the taps from launch to a focused new-topic field on
 * the phone (journal-today "Time to first keystroke": at most two) and fails
 * when it takes more.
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

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_DIR = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'batch9');
const FIXTURES = join(WEB_ROOT, '..', '..', 'fixtures');
const SEED = [join(FIXTURES, 'read-view'), join(FIXTURES, 'journal-days')];
const THEMES = ['light', 'sepia', 'dark'] as const;
type Theme = (typeof THEMES)[number];
/** Inline links in running text are exempt, as in screenshots-read.ts. */
const INLINE = '[data-inline]';
/** Device clock: today is Monday 14 December 2026, a day with two topics. */
const CLOCK = new Date(2026, 11, 14, 9, 30);
/** The empty state: Wednesday 16 December 2026 has no file. */
const EMPTY_CLOCK = new Date(2026, 11, 16, 9, 30);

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
  shows: string;
  /** Hash to open. */
  hash: string;
  /** Device clock (default CLOCK). */
  clock?: Date;
  /** Puts the page in this state once it has loaded. */
  run: (page: Page, ctx: BrowserContext) => Promise<void>;
}

const dayTitle = (page: Page, title: string) =>
  page.locator('[data-day-title]', { hasText: title }).waitFor();
/** "Add to today": full width under the title on phones, beside it from 768 px. */
const addButton = (page: Page, name: string) => page.locator('button:visible', { hasText: name });

const STATES: State[] = [
  {
    slug: 'today',
    shows:
      'Today (Monday 14 December 2026): title, day stepper, date input, "Open as note"; the heading hierarchy (* Frost h2, ** Beds h3, *** North bed h4, each smaller and indented, stars in the margin), a quiet pencil after every heading, one quiet "Add under <topic>" after each topic; "Add to today", recently edited',
    hash: '#/',
    run: async (page) => {
      await dayTitle(page, 'December, 14 2026 (Mon)');
      await page.locator('[data-topic]').first().waitFor();
    },
  },
  {
    slug: 'empty-today',
    shows:
      'Today on a day with no file (Wednesday 16 December 2026): "Nothing written today yet", the file it will create, "Start a topic" and "Open yesterday"',
    hash: '#/',
    clock: EMPTY_CLOCK,
    run: async (page) => {
      await dayTitle(page, 'December, 16 2026 (Wed)');
      await page.getByText('Nothing written today yet').waitFor();
    },
  },
  {
    slug: 'add-focused',
    shows:
      '"Add to today" tapped: the "New topic for today" field has focus, with "Text (optional)", Add and Cancel (the on-screen keyboard is not emulated)',
    hash: '#/',
    run: async (page) => {
      await dayTitle(page, 'December, 14 2026 (Mon)');
      await addButton(page, 'Add to today').click();
      await page.getByRole('textbox', { name: 'New topic for today' }).waitFor();
      await page.getByRole('textbox', { name: 'New topic for today' }).fill('Seed order');
    },
  },
  {
    slug: 'add-under',
    shows:
      '"Add under Frost" tapped: its field opens at the end of the topic (after the "Beds" and "North bed" subheadings, where the subtopic will go), with focus',
    hash: '#/',
    run: async (page) => {
      await dayTitle(page, 'December, 14 2026 (Mon)');
      await page.getByRole('button', { name: 'Add under Frost' }).click();
      const field = page.getByRole('textbox', { name: 'New subtopic under “Frost”' });
      await field.waitFor();
      await field.fill('Fleece back on the brassicas.');
    },
  },
  {
    slug: 'edit-section',
    shows:
      'The pencil "Edit “Frost”" tapped: "Frost" and its own line open in place as a field (raw Org, the editor\'s styling) with Save and Cancel; its "Beds" subheading stays below with its own pencil; the adds and other pencils wait with "Finish editing “Frost” first." Nothing is typed, so nothing is saved',
    hash: '#/',
    run: async (page) => {
      await dayTitle(page, 'December, 14 2026 (Mon)');
      await page.getByRole('button', { name: 'Edit “Frost”' }).click();
      await page.getByRole('textbox', { name: 'Edit “Frost”' }).waitFor();
      await page.getByText('Finish editing “Frost” first.').waitFor();
    },
  },
  {
    slug: 'past-date',
    shows:
      'A past date picked with the date input (Friday 11 December 2026, a day whose file has a UUID ID): its title, its topic in the read view, "Add a topic"',
    hash: '#/',
    run: async (page) => {
      await dayTitle(page, 'December, 14 2026 (Mon)');
      await page.getByLabel('Pick a date').fill('2026-12-11');
      await dayTitle(page, 'December, 11 2026 (Fri)');
      await page.locator('[data-topic]').first().waitFor();
    },
  },
  {
    slug: 'offline',
    shows:
      'Today with the device offline: the day still reads, "Add to today", "Add under" and the pencils disabled, and "Adding to or editing the journal needs a connection"',
    hash: '#/',
    run: async (page, ctx) => {
      await dayTitle(page, 'December, 14 2026 (Mon)');
      await page.locator('[data-topic]').first().waitFor();
      await ctx.setOffline(true);
      await page.getByText('Adding to or editing the journal needs a connection').waitFor();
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
      file: `9-${state.slug}-${view.slug}-${view.width}-${theme}.png`,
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
  const remote = await makeRemote(SEED);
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
    const head = () =>
      execFileSync('git', ['--git-dir', remote.bare, 'rev-parse', BRANCH], {
        encoding: 'utf8',
      }).trim();
    const started = { app, fts };
    return {
      url: `http://127.0.0.1:${port}`,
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
    (s) => `| \`${s.file}\` | 9.2 | ${s.view.width}px | ${s.theme} | ${s.state.shows} |`,
  );
  return [
    '# Batch 9 screenshots (journal and Today)',
    '',
    'These are **harness captures, not device captures**: Playwright Chromium (headless) against the',
    'built app served by `vite preview`, with `/api` proxied (review proxy: reads and writes) to the',
    'real API (`buildApp`, `NotesRepo`, `ServedIndex`, writes enabled) over a temporary local bare',
    'remote seeded from `fixtures/read-view/` plus `fixtures/journal-days/` and deleted afterwards.',
    'Regenerate with `npm run screenshots` (script: `apps/web/scripts/screenshots-today.ts`).',
    '',
    '- **390×844** (scale 2, touch), **820×1180** (scale 2, no touch), **1280×800** (scale 1).',
    '- The on-screen keyboard is **not** emulated in this set.',
    '- The device clock is fixed to Monday 14 December 2026, 09:30 (the empty state: Wednesday',
    '  16 December 2026, a day with no file).',
    '- Offline is Playwright `setOffline(true)` after the page loaded.',
    '- Nothing is written: the forms are opened and filled but never sent; the harness checks no',
    "  write request was made and the remote's branch did not move. Animations are finished before",
    '  each capture; reduced motion is on. The harness checks every visible control is at least',
    '  44×44 px. All content is invented sample text.',
    `- Tap count (390 px, touch): ${TAPS.note}`,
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

/** Filled in by countTaps, for the README. */
const TAPS = { note: '' };

/**
 * journal-today "Time to first keystroke": on the phone, from launch (the app
 * opened at its start URL), taps until the new-topic field has focus. Fails
 * when it takes more than two.
 */
async function countTaps(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  base: string,
  writes: string[],
): Promise<void> {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  });
  try {
    await ctx.clock.setFixedTime(CLOCK);
    const page = await ctx.newPage();
    page.on('request', (req) => {
      if (req.url().includes('/api/') && req.method() !== 'GET') {
        writes.push(`tap count: ${req.method()} ${new URL(req.url()).pathname}`);
      }
    });
    await page.goto(`${base}/`);
    await dayTitle(page, 'December, 14 2026 (Mon)');
    let taps = 0;
    const focused = () =>
      page.evaluate(() => {
        const el = document.activeElement;
        return el instanceof HTMLInputElement && el.closest('[data-journal-form="topic"]') !== null;
      });
    // Tap 1: "Add to today", under the title.
    await addButton(page, 'Add to today').tap();
    taps++;
    if (!(await focused()))
      throw new Error('tap count: the new-topic field has no focus after "Add to today"');
    await page.keyboard.type('Q');
    const typed = await page.getByRole('textbox', { name: 'New topic for today' }).inputValue();
    if (typed !== 'Q') throw new Error(`tap count: typing went elsewhere (field holds "${typed}")`);
    if (taps > 2) throw new Error(`tap count: ${taps} taps, the spec allows two`);
    TAPS.note = `launch at \`/\` (Today), then ${taps} tap on "Add to today" (full width under the title): the "New topic for today" field has focus and a typed key lands in it (spec: at most two taps). The harness fails when it takes more.`;
    console.log(`tap count ok: ${taps} tap from launch to a focused new-topic field`);
  } finally {
    await ctx.close();
  }
}

/**
 * Mason's batch 9 layout: from 820 px "Add to today" shares the title's row,
 * right of it and centred with it, and the day controls sit on one row below;
 * at 390 px the button is full width under the title. Fails otherwise.
 */
async function checkLayout(page: Page, view: View, file: string): Promise<void> {
  const box = async (sel: string) => {
    const b = await page.locator(sel).first().boundingBox();
    if (!b) throw new Error(`layout ${file}: ${sel} not visible`);
    return b;
  };
  const title = await box('[data-day-title]');
  const add = await box('[data-today] button:has-text("Add to today")');
  const controls = await page
    .locator('nav[aria-label="Day"] > *')
    .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
  const problems: string[] = [];
  // The title never wraps to make room for the button (one line at these widths).
  const titleLines = await page
    .locator('[data-day-title]')
    .evaluate((el) =>
      Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
    );
  if (titleLines !== 1) problems.push(`the title wraps onto ${titleLines} lines`);
  if (view.phone) {
    if (add.y < title.y + title.height - 1) problems.push('Add to today is not under the title');
    if (add.width < view.width - 64)
      problems.push(`Add to today is not full width (${add.width}px)`);
  } else {
    const mid = (b: { y: number; height: number }) => b.y + b.height / 2;
    if (Math.abs(mid(add) - mid(title)) > 8)
      problems.push('Add to today is not centred with the title');
    if (add.x < title.x + title.width) problems.push('Add to today is not right of the title');
    const rows = new Set(controls.map((t) => Math.round(t / 4)));
    if (rows.size !== 1) problems.push(`the day controls wrap onto ${rows.size} rows`);
  }
  if (problems.length) throw new Error(`layout ${file}: ${problems.join('; ')}`);
}

/**
 * The heading hierarchy (Mason, 2026-12-16), measured: each level smaller,
 * a child indented by --org-indent (20 px, 12 px on phones), body text at its
 * own heading's indent, stars 10 px left of the heading text and inside the
 * viewport, more space above a heading than below, and the add button quiet
 * (muted, at least 32 px tall).
 */
async function checkHierarchy(page: Page, view: View, file: string): Promise<void> {
  // tsx keeps function names with an `__name` helper the page does not have.
  await page.evaluate('window.__name = (f) => f');
  const m = await page.evaluate(() => {
    const q = (sel: string) => document.querySelector<HTMLElement>(sel);
    const heading = (name: string) =>
      [...document.querySelectorAll<HTMLElement>('[data-day-body] .org-heading')].find((h) =>
        h.textContent?.includes(name),
      );
    const textLeft = (el: HTMLElement) => {
      // The left of the heading's text: after the absolutely placed stars.
      const r = document.createRange();
      const node = [...el.childNodes].find(
        (n) => !(n instanceof HTMLElement && n.dataset.org === 'stars'),
      );
      if (!node) return el.getBoundingClientRect().left;
      r.selectNodeContents(node);
      return r.getBoundingClientRect().left;
    };
    const one = (name: string) => {
      const h = heading(name);
      if (!h) return null;
      const stars = h.querySelector<HTMLElement>('[data-org="stars"]');
      const cs = getComputedStyle(h);
      const sec = h.closest('section') as HTMLElement;
      const before = sec.previousElementSibling?.getBoundingClientRect().bottom ?? null;
      const next = (h.closest('[data-heading-row]') ?? h).nextElementSibling as HTMLElement | null;
      return {
        tag: h.tagName,
        size: parseFloat(cs.fontSize),
        weight: cs.fontWeight,
        style: cs.fontStyle,
        left: textLeft(h),
        top: h.getBoundingClientRect().top,
        bottom: (h.closest('[data-heading-row]') ?? h).getBoundingClientRect().bottom,
        aboveGap: before === null ? null : h.getBoundingClientRect().top - before,
        nextTop: next && next.tagName !== 'SECTION' ? next.getBoundingClientRect().top : null,
        nextLeft: next && next.tagName !== 'SECTION' ? next.getBoundingClientRect().left : null,
        starsRight: stars?.getBoundingClientRect().right ?? null,
        starsLeft: stars?.getBoundingClientRect().left ?? null,
        starsHidden: stars?.getAttribute('aria-hidden') ?? null,
        starsColor: stars ? getComputedStyle(stars).color : null,
      };
    };
    const add = q('[data-day-body] [data-topic] > button:last-child');
    const muted = getComputedStyle(document.documentElement).getPropertyValue('--muted');
    const probe = document.createElement('span');
    probe.style.color = muted;
    document.body.append(probe);
    const mutedRgb = getComputedStyle(probe).color;
    probe.remove();
    return {
      frost: one('Frost'),
      beds: one('Beds'),
      north: one('North bed'),
      addHeight: add?.getBoundingClientRect().height ?? 0,
      addColor: add ? getComputedStyle(add).color : '',
      addText: add?.textContent ?? '',
      mutedRgb,
    };
  });
  const problems: string[] = [];
  const { frost, beds, north } = m;
  if (!frost || !beds || !north) throw new Error(`hierarchy ${file}: headings not found`);
  const phone = view.width < 480;
  const indent = phone ? 12 : 20;
  const near = (a: number, b: number, tol = 1.5) => Math.abs(a - b) <= tol;
  if (`${frost.tag}${beds.tag}${north.tag}` !== 'H2H3H4')
    problems.push('levels are not h2, h3, h4');
  if (!(frost.size > beds.size && beds.size >= north.size)) problems.push('sizes do not step down');
  if (!near(frost.size, phone ? 20 : 22, 0.1) || !near(beds.size, phone ? 17 : 18, 0.1))
    problems.push(`sizes ${frost.size}/${beds.size}`);
  if (north.style !== 'italic' || north.weight !== '400') problems.push('*** is not italic 400');
  if (!near(beds.left - frost.left, indent)) problems.push(`** indent ${beds.left - frost.left}`);
  if (!near(north.left - beds.left, indent)) problems.push(`*** indent ${north.left - beds.left}`);
  for (const [name, h] of [
    ['Frost', frost],
    ['Beds', beds],
    ['North bed', north],
  ] as const) {
    if (h.nextLeft !== null && !near(h.nextLeft, h.left))
      problems.push(`${name}: body not at its indent`);
    if (h.starsRight === null || !near(h.left - h.starsRight, 10, 2))
      problems.push(`${name}: stars not 10px left of the text`);
    if ((h.starsLeft ?? -1) < 0) problems.push(`${name}: stars clipped`);
    if (h.starsHidden !== 'true') problems.push(`${name}: stars not aria-hidden`);
    const below = h.nextTop === null ? null : h.nextTop - h.bottom;
    if (h.aboveGap !== null && below !== null && !(h.aboveGap > below))
      problems.push(`${name}: ${h.aboveGap}px above is not more than ${below}px below`);
  }
  if (m.addHeight < 32) problems.push(`add button ${m.addHeight}px tall`);
  if (m.addColor !== m.mutedRgb) problems.push(`add button colour ${m.addColor} is not --muted`);
  if (!m.addText.startsWith('Add under Frost')) problems.push(`add button reads "${m.addText}"`);
  if (problems.length) throw new Error(`hierarchy ${file}: ${problems.join('; ')}`);
}

/**
 * "Today title and Add to today share a row at 1280" (Mason, batch 9), also at
 * 1440 (the width he checked): the layout check without a capture.
 */
async function checkWideToday(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  base: string,
): Promise<void> {
  for (const width of [1280, 1440]) {
    const ctx = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: 'reduce',
    });
    try {
      await ctx.clock.setFixedTime(CLOCK);
      const page = await ctx.newPage();
      await page.goto(`${base}/`);
      await dayTitle(page, 'December, 14 2026 (Mon)');
      await page.evaluate(() => document.fonts.ready);
      await checkLayout(
        page,
        { width, height: 900, phone: false, slug: 'wide' },
        `today at ${width}px`,
      );
      console.log(
        `layout ok at ${width}px: the title and "Add to today" share a row, the controls one row`,
      );
    } finally {
      await ctx.close();
    }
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
  const staging = join(dirname(OUT_DIR), `.batch9-staging-${process.pid}`);
  const backup = join(dirname(OUT_DIR), `.batch9-backup-${process.pid}`);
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
      await ctx.clock.setFixedTime(shot.state.clock ?? CLOCK);
      await ctx.addInitScript((theme) => {
        window.localStorage.setItem('orp-theme', theme);
      }, shot.theme);
      const page = await ctx.newPage();
      page.on('request', (req) => {
        if (req.url().includes('/api/') && req.method() !== 'GET') {
          writes.push(`${shot.state.slug}: ${req.method()} ${new URL(req.url()).pathname}`);
        }
      });
      await page.goto(`${base}/${shot.state.hash}`);
      await page.evaluate(() => document.fonts.ready);
      await shot.state.run(page, ctx);
      await settle(page);
      if (shot.state.slug === 'today') {
        await checkLayout(page, view, shot.file);
        await checkHierarchy(page, view, shot.file);
      }
      await page.screenshot({ path: join(staging, shot.file), caret: 'hide' });
      const [measured, failed] = await auditTouchTargets(page, shot.file, INLINE);
      touchMeasured += measured;
      touchFailures += failed;
      await ctx.close();
      console.log(`captured ${shot.file}`);
    }
    await countTaps(browser, base, writes);
    await checkWideToday(browser, base);
    if (writes.length) throw new Error(`unexpected writes: ${writes.join(', ')}`);
    if (api.head() !== before) throw new Error('the temporary remote moved: something was written');
    if (touchFailures) {
      throw new Error(`touch-target audit failed: ${touchFailures} problem(s), see above`);
    }
    console.log(
      `touch targets ok: ${touchMeasured} visible controls measured, all at least 44x44 px`,
    );
    console.log('writes: none sent; remote unchanged');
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

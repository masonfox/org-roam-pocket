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
 * States: Today with topics, an empty today, the "Add to today…" composer
 * focused, a heading's "Add under" chosen (its composer where the subtopic lands), a
 * section open for editing, a past date picked, and offline. It also counts
 * the taps from launch to a focused composer on the phone (journal-today "Time
 * to first keystroke": at most two), and checks the day header (one compact
 * row, no visible date input), the composer's place (pinned above the tab bar
 * below 1024 px, under the header from 1024 px) and the heading hierarchy.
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
/** The "Add to today…" composer's field. */
const composerField = (page: Page) => page.getByRole('textbox', { name: 'New topic for today' });
/** A phone's + button (the field is behind it); absent elsewhere. */
const plus = (page: Page) => page.locator('[data-quick-add-open]');

const STATES: State[] = [
  {
    slug: 'today',
    shows:
      'Today (Monday 14 December 2026): the kicker and title, one compact row ("‹ Sun 13 | Today | Tue 15 ›" with Today highlighted, the calendar button, a quiet "Open as note"); the "Add to today…" composer (pinned above the tab bar below 1024 px, under the header from 1024 px); the heading hierarchy (* Frost h2, ** Beds h3, *** North bed h4, each smaller and indented, stars in the margin) with a quiet pencil and ⋯ after every heading',
    hash: '#/',
    run: async (page) => {
      await dayTitle(page, 'December, 14 2026 (Mon)');
      await page.locator('[data-topic]').first().waitFor();
    },
  },
  {
    slug: 'empty-today',
    shows:
      'Today on a day with no file (Wednesday 16 December 2026): "Nothing written today yet" with no description below it, "Start a topic" and "Open yesterday"',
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
      'The "Add to today…" composer tapped: focused and expanded, a first line typed and its text on the next line (Shift+Enter) (the on-screen keyboard is not emulated)',
    hash: '#/',
    run: async (page) => {
      await dayTitle(page, 'December, 14 2026 (Mon)');
      if (await plus(page).count()) await plus(page).click();
      else await composerField(page).click();
      await page.keyboard.type('Seed order');
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type('Onions, leeks and broad beans.');
    },
  },
  {
    slug: 'add-under',
    shows:
      '"Add under" chosen from the ⋯ of Beds: the composer opens where the subtopic will land, after "North bed" (the end of Beds\' subtree), indented to level 3 with *** in the margin, focused, placeholder "New subtopic under Beds"',
    hash: '#/',
    run: async (page) => {
      await dayTitle(page, 'December, 14 2026 (Mon)');
      await page.getByRole('button', { name: 'More actions for “Beds”' }).click();
      await page
        .getByRole('menuitem', { name: 'Add under' })
        .or(page.getByRole('button', { name: 'Add under' }))
        .click();
      const field = page.getByRole('textbox', { name: 'New subtopic under Beds' });
      await field.waitFor();
      await field.fill('Netting');
    },
  },
  {
    slug: 'edit-section',
    shows:
      'The pencil "Edit “Frost”" tapped: "Frost" and its own line open in place as a field (raw Org, the editor\'s styling) with Save and Cancel; its "Beds" subheading stays below with its own pencil; the adds and other pencils wait (from 1024 px with "Finish editing “Frost” first."). Nothing is typed, so nothing is saved',
    hash: '#/',
    run: async (page) => {
      await dayTitle(page, 'December, 14 2026 (Mon)');
      await page.getByRole('button', { name: 'Edit “Frost”' }).click();
      await page.getByRole('textbox', { name: 'Edit “Frost”' }).waitFor();
      // Not shown on a phone, where nothing may push the open section down.
      await page.getByText('Finish editing “Frost” first.').waitFor({ state: 'attached' });
    },
  },
  {
    slug: 'past-date',
    shows:
      'A past date picked with the calendar button (Friday 11 December 2026, a day whose file has a UUID ID): its title with the kicker "Journal", the stepper "‹ Thu 10 | Today | Sat 12 ›" (Today not highlighted), its topic, and the composer "Add to Fri 11…"',
    hash: '#/',
    run: async (page) => {
      await dayTitle(page, 'December, 14 2026 (Mon)');
      // The calendar's native date input (transparent over the icon; a tap opens its picker).
      await page.locator('[data-date-input]').fill('2026-12-11');
      await dayTitle(page, 'December, 11 2026 (Fri)');
      await page.locator('[data-topic]').first().waitFor();
    },
  },
  {
    slug: 'offline',
    shows:
      'Today with the device offline (batch 11): the day reads from the device, the pencils disabled, new text is queued, and "Offline. Reading from cache; new journal text is queued."',
    hash: '#/',
    run: async (page, ctx) => {
      await dayTitle(page, 'December, 14 2026 (Mon)');
      await page.locator('[data-topic]').first().waitFor();
      await ctx.setOffline(true);
      await page.getByText('Offline. Reading from cache; new journal text is queued.').waitFor();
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
      if (isApiWrite(req)) {
        writes.push(`tap count: ${req.method()} ${new URL(req.url()).pathname}`);
      }
    });
    await page.goto(`${base}/`);
    await dayTitle(page, 'December, 14 2026 (Mon)');
    let taps = 0;
    const focused = () =>
      page.evaluate(() => {
        const el = document.activeElement;
        return el instanceof HTMLTextAreaElement && el.closest('[data-quick-add]') !== null;
      });
    // Tap 1: the + button above the tab bar.
    await plus(page).tap();
    taps++;
    if (!(await focused())) throw new Error('tap count: the composer has no focus after one tap');
    await page.keyboard.type('Q');
    const typed = await composerField(page).inputValue();
    if (typed !== 'Q') throw new Error(`tap count: typing went elsewhere (field holds "${typed}")`);
    if (taps > 2) throw new Error(`tap count: ${taps} taps, the spec allows two`);
    TAPS.note = `launch at \`/\` (Today), then ${taps} tap on the + button above the tab bar: the new-topic field has focus and a typed key lands in it (spec: at most two taps). The harness fails when it takes more.`;
    console.log(`tap count ok: ${taps} tap from launch to a focused new-topic field`);
  } finally {
    await ctx.close();
  }
}

/**
 * The day header and the composer (Mason, 2026-12-16): the title on one line;
 * the stepper, calendar and "Open as note" on one row under it; no visible
 * date input; the composer pinned just above the tab bar below 1024 px, and
 * under the header row, the width of the content, from 1024 px. Fails otherwise.
 */
async function checkLayout(page: Page, view: View, file: string): Promise<void> {
  // tsx keeps function names with an `__name` helper the page does not have.
  await page.evaluate('window.__name = (f) => f');
  const m = await page.evaluate(() => {
    const rect = (el: Element | null | undefined) => el?.getBoundingClientRect() ?? null;
    const title = document.querySelector<HTMLElement>('[data-day-title]');
    const nav = document.querySelector('nav[aria-label="Day"]');
    // The pinned or in-page field; on a phone, the + button.
    const dock = document.querySelector('[data-composer-dock], [data-quick-add-open]');
    const tabbar = [...document.querySelectorAll('nav[aria-label="Primary"]')].find(
      (n) => n.closest('aside') === null,
    );
    const tabVisible = tabbar ? getComputedStyle(tabbar).display !== 'none' : false;
    const content = document.querySelector('[data-today]');
    const dateInputs = [...document.querySelectorAll('input[type="date"]')].map((el) => ({
      opacity: getComputedStyle(el).opacity,
    }));
    return {
      titleLines: title
        ? Math.round(
            title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight),
          )
        : 0,
      rowTops: nav
        ? [...nav.children].map((c) => {
            const r = c.getBoundingClientRect();
            return Math.round((r.top + r.height / 2) / 4);
          })
        : [],
      navRight: rect(nav)?.right ?? 0,
      navBottom: rect(nav)?.bottom ?? 0,
      dock: rect(dock),
      dockPosition: dock ? getComputedStyle(dock).position : '',
      tabTop: tabVisible ? (rect(tabbar)?.top ?? null) : null,
      content: rect(content),
      viewport: window.innerWidth,
      dateInputs,
    };
  });
  const problems: string[] = [];
  if (m.titleLines !== 1) problems.push(`the title wraps onto ${m.titleLines} lines`);
  if (new Set(m.rowTops).size !== 1) problems.push('the day row wraps');
  if (m.navRight > m.viewport) problems.push('the day row overflows the screen');
  if (m.dateInputs.length !== 1 || m.dateInputs[0]?.opacity !== '0')
    problems.push('a visible date input remains');
  if (!m.dock) problems.push('no composer');
  else if (view.phone) {
    if (m.dockPosition !== 'fixed') problems.push('the + button is not pinned');
    if (m.tabTop === null) problems.push('no tab bar');
    else if (m.dock.bottom > m.tabTop) problems.push('the + button covers the tab bar');
  } else if (view.width < 1024) {
    if (m.dockPosition !== 'fixed') problems.push('the composer is not pinned');
    if (m.tabTop === null) problems.push('no tab bar');
    else if (Math.abs(m.dock.bottom - m.tabTop) > 1)
      problems.push(`the composer is not just above the tab bar (${m.dock.bottom} vs ${m.tabTop})`);
  } else {
    if (m.dockPosition === 'fixed') problems.push('the composer is pinned at desktop width');
    if (m.dock.top < m.navBottom) problems.push('the composer is not under the day row');
    if (m.dock.top - m.navBottom > 40)
      problems.push('the composer is not directly under the day row');
    if (m.content && Math.abs(m.dock.width - m.content.width) > 1)
      problems.push(
        `the composer is not the content's width (${m.dock.width} vs ${m.content.width})`,
      );
  }
  if (problems.length) throw new Error(`layout ${file}: ${problems.join('; ')}`);
  console.log(
    `layout ok at ${view.width}px: title one line, one day row, no visible date input, composer ${view.width < 1024 ? 'pinned above the tab bar' : 'under the header'}`,
  );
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
        rowTop: (h.closest('[data-heading-row]') ?? h).getBoundingClientRect().top,
        aboveGap: before === null ? null : h.getBoundingClientRect().top - before,
        nextTop: next && next.tagName !== 'SECTION' ? next.getBoundingClientRect().top : null,
        nextLeft: next && next.tagName !== 'SECTION' ? next.getBoundingClientRect().left : null,
        starsRight: stars?.getBoundingClientRect().right ?? null,
        starsLeft: stars?.getBoundingClientRect().left ?? null,
        starsHidden: stars?.getAttribute('aria-hidden') ?? null,
        starsColor: stars ? getComputedStyle(stars).color : null,
      };
    };
    const add = q('[data-day-body] button[aria-label="More actions for “Frost”"]');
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
      addWidth: add?.getBoundingClientRect().width ?? 0,
      mutedRgb,
      indent: parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--org-indent'),
      ),
      // What the shared rules give `*`, `**` and `***`: the h1, h2 and h3 size tokens.
      want: ['--org-h1-size', '--org-h2-size', '--org-h3-size'].map((token) => {
        const p = document.createElement('span');
        p.style.fontSize = `var(${token})`;
        document.body.append(p);
        const px = parseFloat(getComputedStyle(p).fontSize);
        p.remove();
        return px;
      }),
    };
  });
  const problems: string[] = [];
  const { frost, beds, north } = m;
  if (!frost || !beds || !north) throw new Error(`hierarchy ${file}: headings not found`);
  // Today shares the note view's heading styles (2026-12-21): sizes step down by level,
  // `***` is italic 400 like a note's h4, each level indents by --org-indent,
  // and the stars sit in the margin just before the title; rows are at least 44px (the controls).
  const near = (a: number, b: number, tol = 1.5) => Math.abs(a - b) <= tol;
  if (`${frost.tag}${beds.tag}${north.tag}` !== 'H2H3H4')
    problems.push('levels are not h2, h3, h4');
  const [w1 = 0, w2 = 0, w3 = 0] = m.want;
  if (!near(frost.size, w1, 0.1) || !near(beds.size, w2, 0.1) || !near(north.size, w3, 0.1))
    problems.push(
      `sizes ${frost.size}/${beds.size}/${north.size} are not the tokens ${w1}/${w2}/${w3}`,
    );
  if (north.style !== 'italic' || north.weight !== '400') problems.push('*** is not italic 400');
  if (!near(beds.left - frost.left, m.indent)) problems.push(`** indent ${beds.left - frost.left}`);
  if (!near(north.left - beds.left, m.indent))
    problems.push(`*** indent ${north.left - beds.left}`);
  for (const [name, h] of [
    ['Frost', frost],
    ['Beds', beds],
    ['North bed', north],
  ] as const) {
    if (h.nextLeft !== null && !near(h.nextLeft, h.left))
      problems.push(`${name}: body not at its indent`);
    // The stars sit 10px left of the title, as in a note (`.org-stars`: margin-right 10px).
    if (h.starsRight === null || !near(h.left - h.starsRight, 10, 1.5))
      problems.push(`${name}: stars not 10px before the text`);
    if ((h.starsLeft ?? -1) < 0) problems.push(`${name}: stars clipped`);
    if (h.starsHidden !== 'true') problems.push(`${name}: stars not aria-hidden`);
    if (h.bottom - h.rowTop < 43.5) problems.push(`${name}: row ${h.bottom - h.rowTop}px < 44px`);
  }
  if (m.addHeight < 44 || m.addWidth < 44) problems.push(`⋯ ${m.addWidth}x${m.addHeight}px`);
  if (m.addColor !== m.mutedRgb) problems.push(`⋯ colour ${m.addColor} is not --muted`);
  if (problems.length) throw new Error(`hierarchy ${file}: ${problems.join('; ')}`);
}

/**
 * The day header and composer at 1280 (Mason, batch 9), also at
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
        if (isApiWrite(req)) {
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

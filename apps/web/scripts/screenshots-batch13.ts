/**
 * Regenerates docs/screenshots/batch13/ (task 13.1: every MVP screen at 390,
 * 820 and 1280 px, Light and Dark) from the BUILT app against the REAL API:
 * `npm run screenshots` builds apps/web, then this script starts the e2e
 * harness (e2e/app-harness.ts: the API over a temporary local bare remote
 * seeded from fixtures/read-view, fixtures/journal-days and
 * fixtures/moc-link/before, deleted afterwards; dist/ served by `vite preview`)
 * and captures the screens of e2e/screens.ts with Playwright Chromium. These
 * are harness captures, not device captures.
 *
 * Each capture is also checked as the e2e suite checks it (layout: nothing
 * past the screen edge, cut off or overlapping; every control at least 44 by
 * 44 px on the phone); a problem fails the run.
 *
 * Needs Chromium for Playwright once: `npx playwright install chromium`.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';
import { format, resolveConfig } from 'prettier';
import { WEB_ROOT, startAppHarness } from '../e2e/app-harness.ts';
import {
  HEIGHTS,
  layoutProblems,
  settle,
  smallTargets,
  textAt200,
  themeInit,
} from '../e2e/audit.ts';
import {
  CLOCK,
  SCREENS,
  advance,
  load,
  routeBlocked,
  type Ctx,
  type RemoteState,
} from '../e2e/screens.ts';
import { publishDir } from './publish-dir.ts';

const OUT_DIR = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'batch13');
const THEMES = ['light', 'dark'] as const;
const VIEWS = [
  { width: 390, slug: 'phone', phone: true, scale: 2 },
  { width: 820, slug: 'ipad', phone: false, scale: 1 },
  { width: 1280, slug: 'desktop', phone: false, scale: 1 },
] as const;

/** Screens also captured at 200% text (Light, phone and desktop): dynamic type, task 13.2. */
const TEXT_200 = new Set([
  'today',
  'read-note',
  'find-results',
  'edit',
  'new-title',
  'settings',
  'today-queued',
  'flush-failed',
]);

const file = (slug: string, view: (typeof VIEWS)[number], theme: string, big = false) =>
  `13-${slug}-${view.slug}-${view.width}-${theme}${big ? '-text200' : ''}.png`;

/** The captures of one screen: every view in both themes, and 200% text where listed. */
function shotsOf(slug: string) {
  return VIEWS.flatMap((view) => [
    ...THEMES.map((theme) => ({ view, theme, big: false })),
    ...(TEXT_200.has(slug) && view.width !== 820
      ? [{ view, theme: 'light' as const, big: true }]
      : []),
  ]);
}

function readme(): string {
  const rows = SCREENS.map(
    (s) =>
      `| ${s.slug} | ${s.shows} | ${shotsOf(s.slug)
        .map(
          (x) =>
            `[${x.view.width} ${x.theme}${x.big ? ' 200% text' : ''}](${file(s.slug, x.view, x.theme, x.big)})`,
        )
        .join(' · ')} |`,
  );
  return [
    '# Batch 13 screenshots (every MVP screen at 390, 820 and 1280 px)',
    '',
    'These are **harness captures, not device captures**: Playwright Chromium (headless) against the',
    'built app served by `vite preview`, with `/api` proxied (review proxy) to the real API',
    '(`buildApp`, `NotesRepo`, `ServedIndex`, writes enabled, `ROOT_NOTE_PATH` = the sample root map)',
    'over a temporary local bare remote seeded from `fixtures/read-view/`, `fixtures/journal-days/` and',
    '`fixtures/moc-link/before/`, deleted afterwards. Regenerate with `npm run screenshots` (script:',
    '`apps/web/scripts/screenshots-batch13.ts`; the screens are `apps/web/e2e/screens.ts`, the same',
    'list the e2e accessibility tests check).',
    '',
    '- **390×844** (scale 2, touch), **820×1180** (scale 1, no touch), **1280×800** (scale 1).',
    "- The device clock is fixed to 14 December 2026, 09:30. Commit times (the conflict view's",
    '  "pushed" label, Settings\'s last pull) are the harness machine\'s real time.',
    '- The remote moves on in the order of the table: a conflict ("Emacs" and this device change one',
    '  line of Raised bed layout), then Not synced (a pre-receive hook refuses pushes, one save waits).',
    '  The blocked banner is shown with the browser answering `GET /api/sync` with a blocked checkout.',
    "- Batch 11's offline screens (read-offline to add-instead, and flush-failed) are opened online",
    '  first (the service worker takes the page, the device copies the notes), then with the network',
    '  off; queued entries live in that browser context only. flush-failed goes back online while the',
    '  remote refuses pushes.',
    '- Eight screens are also captured at 200% text (the root text size doubled, as a device text size',
    '  setting does; files ending `-text200`), at 390 and 1280 px in Light.',
    '- Animations are finished before each capture; reduced motion is on. Each capture passes the',
    '  layout checks of the e2e suite, and on the phone every control is at least 44×44 px. All content',
    '  is invented sample text.',
    '',
    '| Screen | Shows | Captures |',
    '| --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

async function main(): Promise<void> {
  // The Tasks screens in e2e/screens.ts read the Tasks dev fixtures (tasks.md 8.1).
  const h = await startAppHarness({
    seeds: [join(WEB_ROOT, '..', '..', 'fixtures', 'tasks-garden')],
  });
  const browser = await chromium.launch();
  const staging = join(dirname(OUT_DIR), `.batch13-staging-${process.pid}`);
  const backup = join(dirname(OUT_DIR), `.batch13-backup-${process.pid}`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  try {
    const ctx: Ctx = { h, conflictId: '' };
    let state: RemoteState = 'clean';
    const problems: string[] = [];
    let count = 0;
    for (const screen of SCREENS) {
      await advance(ctx, screen.state, state);
      state = screen.state;
      for (const { view, theme, big } of shotsOf(screen.slug)) {
        const context = await browser.newContext({
          viewport: { width: view.width, height: HEIGHTS[view.width] ?? 800 },
          deviceScaleFactor: view.scale,
          hasTouch: view.phone,
          isMobile: view.phone,
          reducedMotion: 'reduce',
          colorScheme: 'light',
        });
        await context.clock.setFixedTime(CLOCK);
        await context.addInitScript(...themeInit(theme));
        // tsx names the audits' inner functions with a __name helper the page lacks.
        await context.addInitScript({ content: 'globalThis.__name = (f) => f;' });
        const page = await context.newPage();
        if (screen.blocked) await routeBlocked(page);
        await load(page, screen, ctx);
        if (big) await textAt200(page);
        await page.evaluate(() => document.fonts.ready);
        await screen.open(page, ctx);
        await settle(page);
        const name = file(screen.slug, view, theme, big);
        await page.screenshot({ path: join(staging, name), caret: 'hide' });
        for (const p of await layoutProblems(page)) problems.push(`${name}: ${p}`);
        if (view.phone && !big) {
          for (const p of await smallTargets(page)) problems.push(`${name}: under 44px: ${p}`);
        }
        await context.close();
        count += 1;
        console.log(`captured ${name}`);
      }
    }
    if (problems.length > 0) {
      for (const p of problems) console.error(p);
      throw new Error(`layout check failed: ${problems.length} problem(s), see above`);
    }
    const readmePath = join(OUT_DIR, 'README.md');
    const options = { ...(await resolveConfig(readmePath)), filepath: readmePath };
    writeFileSync(join(staging, 'README.md'), await format(readme(), options));
    publishDir(staging, OUT_DIR, backup);
    console.log(`wrote ${count} screenshots and README.md to ${OUT_DIR}`);
  } finally {
    rmSync(staging, { recursive: true, force: true });
    await browser.close();
    await h.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

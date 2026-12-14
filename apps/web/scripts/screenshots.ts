/**
 * Regenerates docs/screenshots/batch3/ from the BUILT app: `npm run screenshots`
 * (builds apps/web, serves dist/ with `vite preview`, captures with Playwright
 * Chromium). These are harness captures, not device captures.
 *
 * Before capturing it checks "no flash on load": with every script except the
 * inline pre-paint script blocked, the first paint must already carry the saved
 * theme (data-theme and the body background resolved from tokens.css).
 *
 * Needs Chromium for Playwright once: `npx playwright install chromium`.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import { format, resolveConfig } from 'prettier';
import { preview } from 'vite';

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_DIR = join(WEB_ROOT, '..', '..', 'docs', 'screenshots', 'batch3');
const THEMES = ['light', 'sepia', 'dark'] as const;
type Theme = (typeof THEMES)[number];
const FIXED_NOW = new Date('2026-12-14T09:30:00');
const HEIGHTS: Record<number, number> = { 390: 844, 820: 1180, 1280: 800 };

interface Shot {
  task: string;
  file: string;
  path: string;
  width: number;
  theme: Theme;
  fullPage?: boolean;
  /** Device scale factor; defaults to 2 below 1024px and 1 above. */
  scale?: number;
  shows: string;
}

const SHOTS: Shot[] = [
  ...THEMES.map((theme): Shot => ({
    task: '3.1',
    file: `3.1-theme-390-${theme}.png`,
    path: '/#/more',
    width: 390,
    theme,
    shows: `Theme setting (System / Light / Sepia / Dark) on More at 390px, ${theme} saved`,
  })),
  ...[390, 820, 1280].flatMap((width) =>
    THEMES.map((theme): Shot => ({
      task: '3.2',
      file: `3.2-shell-${width}-${theme}.png`,
      path: '/#/today',
      width,
      theme,
      shows: `Navigation shell on Today at ${width}px, ${theme}: ${
        width >= 1024
          ? 'sidebar (Today, Find, New note, More, Recent, sync status)'
          : 'header with sync status, bottom tab bar, Add to today'
      }`,
    })),
  ),
  ...THEMES.map((theme): Shot => ({
    task: '3.3',
    file: `3.3-stories-${theme}.png`,
    path: '/stories.html',
    width: 820,
    scale: 1,
    theme,
    fullPage: true,
    shows: `Story page, full length, ${theme}: status and org syntax colours on each background (for 3.5), status indicator, org sample, buttons, Read/Edit toggle, search field, chips, list rows, backlink rows, empty state, toast, sheet`,
  })),
];

async function checkNoFlash(browser: Browser, base: string): Promise<void> {
  for (const theme of THEMES) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
      'orp-theme',
      theme,
    ] as const);
    const page = await ctx.newPage();
    // Block the app bundle: only the inline pre-paint script and CSS can run.
    await page.route('**/*.js', (route) => route.abort());
    await page.goto(base + '/');
    const got = await page.evaluate(() => ({
      theme: document.documentElement.getAttribute('data-theme'),
      bg: getComputedStyle(document.body).backgroundColor,
      surface: getComputedStyle(document.documentElement).getPropertyValue('--surface').trim(),
    }));
    await ctx.close();
    if (got.theme !== theme || !got.surface) {
      throw new Error(`no-flash check failed for ${theme}: ${JSON.stringify(got)}`);
    }
    console.log(`no-flash ok: ${theme} (data-theme=${got.theme}, body ${got.bg})`);
  }
}

/**
 * Measures every visible interactive control on the page: each hit area must be
 * at least 44 by 44 CSS px (theming spec, "Touch target"). Screen-reader-only
 * controls (the skip link before it is focused) are skipped.
 */
async function auditTouchTargets(page: Page, label: string): Promise<[number, number]> {
  const [measured, small] = await page.evaluate(() => {
    const selector =
      'a[href], button, input:not([type="radio"]), select, textarea, label:has(input[type="radio"])';
    const out: string[] = [];
    let n = 0;
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue; // sr-only or not rendered
      if (getComputedStyle(el).visibility === 'hidden') continue;
      n += 1;
      if (r.width < 43.5 || r.height < 43.5) {
        const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40);
        out.push(
          `${el.tagName.toLowerCase()} "${name}" ${r.width.toFixed(1)}x${r.height.toFixed(1)}`,
        );
      }
    }
    return [n, out] as const;
  });
  for (const s of small) console.error(`touch target under 44px on ${label}: ${s}`);
  return [measured, small.length];
}

function readme(shots: Shot[]): string {
  const rows = shots.map((s) => `| \`${s.file}\` | ${s.task} | ${s.width}px | ${s.shows} |`);
  return [
    '# Batch 3 screenshots',
    '',
    'These are **harness captures, not device captures**: Playwright Chromium (headless) against the',
    'built app served by `vite preview`, regenerated with `npm run screenshots` (script:',
    '`apps/web/scripts/screenshots.ts`). Viewports are 390×844 (phone), 820×1180 (iPad portrait) and',
    '1280×800 (desktop); 390 and 820 are captured at device scale 2 (story pages at 1). The theme is set the way a user',
    'sets it (the saved setting in localStorage), so the pre-paint script applies it. Reduced motion is',
    'on so nothing is captured mid-animation. Headless Chromium reports zero safe-area insets, so the',
    'notch and home-indicator padding is not visible here. All content is invented sample text.',
    '',
    '| File | Task | Width | Shows |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

async function main(): Promise<void> {
  const server = await preview({ root: WEB_ROOT, preview: { port: 4179, strictPort: false } });
  const base = server.resolvedUrls?.local[0]?.replace(/\/$/, '');
  if (!base) throw new Error('vite preview did not report a URL');
  const browser = await chromium.launch();
  try {
    await checkNoFlash(browser, base);
    rmSync(OUT_DIR, { recursive: true, force: true });
    mkdirSync(OUT_DIR, { recursive: true });
    let touchFailures = 0;
    let touchMeasured = 0;
    for (const shot of SHOTS) {
      const ctx = await browser.newContext({
        viewport: { width: shot.width, height: HEIGHTS[shot.width] ?? 800 },
        deviceScaleFactor: shot.scale ?? (shot.width < 1024 ? 2 : 1),
        reducedMotion: 'reduce',
        colorScheme: 'light',
      });
      await ctx.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
        'orp-theme',
        shot.theme,
      ] as const);
      const page = await ctx.newPage();
      // A fixed device-local date keeps the Today heading stable between runs.
      await page.clock.setFixedTime(FIXED_NOW);
      await page.goto(base + shot.path);
      await page.waitForSelector('[data-ready]');
      await page.evaluate(() => document.fonts.ready);
      const file = join(OUT_DIR, shot.file);
      mkdirSync(dirname(file), { recursive: true });
      await page.screenshot({ path: file, fullPage: shot.fullPage ?? false });
      const [measured, failed] = await auditTouchTargets(page, shot.file);
      touchMeasured += measured;
      touchFailures += failed;
      await ctx.close();
      console.log(`captured ${shot.file}`);
    }
    // Formatted like the rest of the repo, so `prettier --check` stays green.
    const readmePath = join(OUT_DIR, 'README.md');
    const options = { ...(await resolveConfig(readmePath)), filepath: readmePath };
    if (touchFailures) throw new Error(`${touchFailures} control(s) under the 44px touch target`);
    console.log(
      `touch targets ok: ${touchMeasured} visible controls measured, all at least 44x44 px`,
    );
    writeFileSync(readmePath, await format(readme(SHOTS), options));
  } finally {
    await browser.close();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

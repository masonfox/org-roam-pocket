/**
 * Regenerates docs/screenshots/batch3/ from the BUILT app: `npm run screenshots`
 * (builds apps/web, serves dist/ with `vite preview`, captures with Playwright
 * Chromium). These are harness captures, not device captures.
 *
 * Before capturing it checks "no flash on load": with every script except the
 * inline pre-paint script blocked, the first paint must already carry the saved
 * theme (data-theme, and the body background equal to that theme's --surface in
 * tokens.css), and the built HTML entries must start <head> with that script.
 *
 * Needs Chromium for Playwright once: `npx playwright install chromium`.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import { format, resolveConfig } from 'prettier';
import { preview } from 'vite';
import { PREPAINT_SCRIPT } from '../src/theme/prepaint.ts';
import { publishDir } from './publish-dir.ts';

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

/** Each theme's `--surface` from tokens.css, as [r, g, b]. */
function surfaceColors(): Record<Theme, [number, number, number]> {
  const css = readFileSync(join(WEB_ROOT, 'src', 'styles', 'tokens.css'), 'utf8');
  const out = {} as Record<Theme, [number, number, number]>;
  for (const theme of THEMES) {
    const block = new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`).exec(css)?.[1];
    const hex = block && /--surface:\s*#([0-9a-fA-F]{6})\b/.exec(block)?.[1];
    if (!hex) throw new Error(`no 6-digit --surface for ${theme} in tokens.css`);
    out[theme] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [
      number,
      number,
      number,
    ];
  }
  return out;
}

/**
 * The built HTML entries must start <head> with the inline pre-paint script,
 * before any stylesheet or module script (design D10).
 */
function checkPrepaintFirst(): void {
  for (const file of ['index.html', 'stories.html']) {
    const html = readFileSync(join(WEB_ROOT, 'dist', file), 'utf8');
    const head = /<head>\s*<script>([\s\S]*?)<\/script>/.exec(html);
    if (!head || head[1] !== PREPAINT_SCRIPT) {
      throw new Error(`dist/${file}: the first element in <head> is not the pre-paint script`);
    }
    console.log(`pre-paint first ok: dist/${file}`);
  }
}

async function checkNoFlash(browser: Browser, base: string): Promise<void> {
  checkPrepaintFirst();
  const surfaces = surfaceColors();
  // Both built entries, each with every saved theme.
  for (const [entry, theme] of ['/', '/stories.html'].flatMap((e) =>
    THEMES.map((t) => [e, t] as const),
  )) {
    const label = `${theme} on ${entry}`;
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    // Runs before any page script: saves the theme, then records every data-theme
    // value set on <html> (with its time) until load, and every paint entry.
    await ctx.addInitScript(
      ([key, value]) => {
        window.localStorage.setItem(key, value);
        const w = window as unknown as {
          __orpThemes: { value: string | null; at: number }[];
          __orpPaint: Record<string, number>;
        };
        w.__orpThemes = [];
        w.__orpPaint = {};
        const observer = new MutationObserver((records) => {
          for (const r of records) {
            const el = r.target as Element;
            if (el !== document.documentElement) continue;
            w.__orpThemes.push({ value: el.getAttribute('data-theme'), at: performance.now() });
          }
        });
        observer.observe(document, {
          attributes: true,
          subtree: true,
          attributeFilter: ['data-theme'],
        });
        window.addEventListener('load', () => {
          for (const r of observer.takeRecords()) {
            const el = r.target as Element;
            if (el !== document.documentElement) continue;
            w.__orpThemes.push({ value: el.getAttribute('data-theme'), at: performance.now() });
          }
          observer.disconnect();
        });
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) w.__orpPaint[e.name] = e.startTime;
        }).observe({ type: 'paint', buffered: true });
      },
      ['orp-theme', theme] as const,
    );
    const page = await ctx.newPage();
    // Block the app bundle: only the inline pre-paint script and CSS can run.
    await page.route('**/*.js', (route) => route.abort());
    await page.goto(base + entry);
    const painted = await page
      .waitForFunction(
        () => 'first-paint' in (window as unknown as { __orpPaint: object }).__orpPaint,
        undefined,
        { timeout: 5000 },
      )
      .then(
        () => true,
        () => false,
      );
    const got = await page.evaluate(() => {
      const w = window as unknown as {
        __orpThemes: { value: string | null; at: number }[];
        __orpPaint: Record<string, number>;
      };
      return {
        theme: document.documentElement.getAttribute('data-theme'),
        bg: getComputedStyle(document.body).backgroundColor,
        surface: getComputedStyle(document.documentElement).getPropertyValue('--surface').trim(),
        changes: w.__orpThemes,
        paint: w.__orpPaint,
      };
    });
    await ctx.close();
    if (!painted) {
      throw new Error(`no-flash check for ${label}: Chromium reported no first-paint entry`);
    }
    const paints = ['first-paint', 'first-contentful-paint']
      .map((name) => [name, got.paint[name]] as const)
      .filter((entry): entry is readonly [string, number] => entry[1] !== undefined);
    // What each paint showed: the latest data-theme value set at or before
    // its startTime must be the saved theme (changes that no paint saw do not
    // matter), and the final attribute is the saved theme.
    const first = got.changes[0];
    const seen = paints.map(([name, at]) => {
      const before = got.changes.filter((c) => c.at <= at).at(-1);
      return { name, at, value: before?.value ?? null };
    });
    const early =
      first !== undefined && seen.every((p) => p.value === theme) && got.theme === theme;
    if (!early) {
      throw new Error(
        `no-flash check failed for ${label}: a paint did not show the saved theme: ${JSON.stringify({ seen, changes: got.changes, final: got.theme })}`,
      );
    }
    // Computed colours come back as "rgb(r, g, b)": compare the channels.
    const channels = (got.bg.match(/\d+(\.\d+)?/g) ?? []).map(Number);
    const want = surfaces[theme];
    const sameBg =
      channels.length === 3 &&
      channels.every((c, i) => Math.abs(c - (want[i] ?? Number.NaN)) < 0.5);
    if (got.theme !== theme || !got.surface || !sameBg) {
      throw new Error(
        `no-flash check failed for ${label}: ${JSON.stringify(got)}, expected body background ${want.join(',')}`,
      );
    }
    console.log(
      `no-flash ok: ${label} (data-theme=${got.theme} at ${first.at.toFixed(1)}ms, ${got.changes.length} change(s), ${paints
        .map(([name, at]) => `${name} ${at.toFixed(1)}ms`)
        .join(', ')}; body ${got.bg})`,
    );
  }
}

/**
 * The tab bar and the sidebar switch at 1024px (app-shell spec): at 1023px the
 * tab bar (the Primary nav outside the aside) is visible and the sidebar is
 * not; at 1024px the reverse.
 */
async function checkBreakpoint(browser: Browser, base: string): Promise<void> {
  for (const width of [1023, 1024]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(base + '/#/today');
    await page.waitForSelector('[data-ready]');
    const tabBar = await page.locator('nav[aria-label="Primary"]:not(aside nav)').isVisible();
    const sidebar = await page.locator('aside').isVisible();
    await ctx.close();
    const wide = width >= 1024;
    if (tabBar === wide || sidebar !== wide) {
      throw new Error(
        `breakpoint check failed at ${width}px: tab bar ${tabBar ? 'visible' : 'hidden'}, sidebar ${sidebar ? 'visible' : 'hidden'}`,
      );
    }
    console.log(`breakpoint ok: ${width}px shows the ${wide ? 'sidebar' : 'tab bar'} only`);
  }
}

/**
 * Skip to content, used from the keyboard after scrolling down, must leave the
 * first content of main below the sticky header, not under it.
 */
async function checkSkipLink(browser: Browser, base: string): Promise<void> {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 390 } });
  const page = await ctx.newPage();
  await page.goto(base + '/#/today');
  await page.waitForSelector('[data-ready]');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const scrolled = await page.evaluate(() => window.scrollY);
  await page.keyboard.press('Tab');
  const focused = await page.evaluate(() => document.activeElement?.textContent?.trim());
  if (focused !== 'Skip to content') {
    await ctx.close();
    throw new Error(`skip-link check: first Tab focused "${focused}", not the skip link`);
  }
  await page.keyboard.press('Enter');
  const got = await page.evaluate(() => {
    const main = document.getElementById('main');
    const header = document.querySelector('header');
    const first = main?.firstElementChild;
    return {
      onMain: document.activeElement === main,
      hash: window.location.hash,
      headerBottom: header?.getBoundingClientRect().bottom ?? Number.NaN,
      firstTop: first?.getBoundingClientRect().top ?? Number.NaN,
    };
  });
  await ctx.close();
  if (
    scrolled <= 0 ||
    !got.onMain ||
    got.hash !== '#/today' ||
    !(got.firstTop >= got.headerBottom - 0.5)
  ) {
    throw new Error(
      `skip-link check failed (scrolled ${scrolled}px first): ${JSON.stringify(got)}`,
    );
  }
  console.log(
    `skip link ok: focus on main, first content top ${got.firstTop}px >= header bottom ${got.headerBottom}px`,
  );
}

/**
 * The sheet is a native modal dialog, so the browser keeps Tab inside it. With
 * a radio group split around a button and a tabindex=2 control appended, 12
 * Tab and 12 Shift+Tab presses must never move focus out of the dialog.
 */
async function checkSheetFocus(browser: Browser, base: string): Promise<void> {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const page = await ctx.newPage();
  await page.goto(base + '/stories.html');
  await page.waitForSelector('[data-ready]');
  await page.getByRole('button', { name: 'Open the sheet' }).click();
  await page.getByRole('dialog', { name: 'Link to MOC' }).waitFor();
  await page.evaluate(() => {
    const content = document.querySelector('dialog[open] [data-sheet-content]');
    if (!content) return;
    // One insert, no named helpers: tsx would wrap them in __name(), which does
    // not exist in the page.
    content.insertAdjacentHTML(
      'beforeend',
      [
        '<label><input type="radio" name="probe-group"> Group first</label>',
        '<button type="button">Between</button>',
        '<label><input type="radio" name="probe-group"> Group last</label>',
        '<button type="button" tabindex="2">Tabindex two</button>',
      ].join(''),
    );
  });
  const escapes: string[] = [];
  let wraps = 0;
  for (const shift of [false, true]) {
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press(shift ? 'Shift+Tab' : 'Tab');
      const where = await page.evaluate(() => {
        const a = document.activeElement;
        return {
          inside: document.querySelector('dialog[open]')?.contains(a) ?? false,
          // At the wrap point Chromium moves focus out of the page to the
          // browser itself: then no element of the page has focus.
          outOfPage: a === document.body && !document.hasFocus(),
          what: `${a?.tagName.toLowerCase()} "${a?.textContent?.trim().slice(0, 30)}"`,
        };
      });
      if (where.outOfPage) wraps += 1;
      else if (!where.inside) {
        escapes.push(`${shift ? 'Shift+Tab' : 'Tab'} #${i + 1}: ${where.what}`);
      }
    }
  }
  await ctx.close();
  if (escapes.length) {
    throw new Error(
      `sheet focus check failed, focus reached the page behind: ${escapes.join('; ')}`,
    );
  }
  console.log(
    `sheet focus ok: 12 Tab and 12 Shift+Tab presses never reached the page behind the dialog (${wraps} wrap(s) through the browser itself)`,
  );
}

/**
 * Only a press that starts and ends on the backdrop closes the sheet: a real
 * drag from the heading to the backdrop leaves it open, a backdrop click
 * closes it.
 */
async function checkSheetBackdrop(browser: Browser, base: string): Promise<void> {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const page = await ctx.newPage();
  await page.goto(base + '/stories.html');
  await page.waitForSelector('[data-ready]');
  await page.getByRole('button', { name: 'Open the sheet' }).click();
  const dialog = page.getByRole('dialog', { name: 'Link to MOC' });
  await dialog.waitFor();
  const heading = await dialog.getByRole('heading', { name: 'Link to MOC' }).boundingBox();
  const panelTop = await page.evaluate(
    () => document.querySelector('dialog[open]')?.getBoundingClientRect().top ?? 0,
  );
  // A point on the backdrop, well above the sheet.
  const backdrop = { x: 195, y: Math.max(20, panelTop / 2) };
  if (!heading || panelTop < 60) {
    await ctx.close();
    throw new Error(`sheet backdrop check: no room above the sheet (top ${panelTop}px)`);
  }
  const headingPoint = { x: heading.x + heading.width / 2, y: heading.y + heading.height / 2 };
  await page.mouse.move(headingPoint.x, headingPoint.y);
  await page.mouse.down();
  await page.mouse.move(backdrop.x, backdrop.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  const openAfterDragOut = await dialog.isVisible();
  // The reverse: pressed on the backdrop, released on the heading.
  await page.mouse.move(backdrop.x, backdrop.y);
  await page.mouse.down();
  await page.mouse.move(headingPoint.x, headingPoint.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  const openAfterDragIn = await dialog.isVisible();
  const openAfterDrag = openAfterDragOut && openAfterDragIn;
  await page.mouse.click(backdrop.x, backdrop.y);
  await page.waitForTimeout(100);
  const openAfterClick = await page.locator('dialog[open]').count();
  await ctx.close();
  if (!openAfterDrag || openAfterClick !== 0) {
    throw new Error(
      `sheet backdrop check failed: open after drag out ${openAfterDragOut}, after drag in ${openAfterDragIn}, open dialogs after backdrop click ${openAfterClick}`,
    );
  }
  console.log(
    'sheet backdrop ok: drags heading -> backdrop and backdrop -> heading keep it open, a backdrop click closes it',
  );
}

/**
 * A touch that starts on the backdrop just above the sheet and ends just inside
 * it must leave the sheet open, even though implicit pointer capture keeps the
 * touch's events on the dialog element.
 */
async function checkSheetTouch(browser: Browser, base: string): Promise<void> {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    hasTouch: true,
  });
  const page = await ctx.newPage();
  await page.goto(base + '/stories.html');
  await page.waitForSelector('[data-ready]');
  await page.getByRole('button', { name: 'Open the sheet' }).click();
  const dialog = page.getByRole('dialog', { name: 'Link to MOC' });
  await dialog.waitFor();
  const top = await page.evaluate(
    () => document.querySelector('dialog[open]')?.getBoundingClientRect().top ?? 0,
  );
  const cdp = await ctx.newCDPSession(page);
  const x = 195;
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
  await touch('touchStart', top - 4);
  await touch('touchMove', top + 4);
  await touch('touchEnd', top + 4);
  await page.waitForTimeout(150);
  const openAfterTouch = await page.locator('dialog[open]').count();
  await ctx.close();
  if (openAfterTouch !== 1) {
    throw new Error(`sheet touch check failed: a touch from the backdrop into the sheet closed it`);
  }
  console.log('sheet touch ok: a touch from the backdrop into the sheet keeps it open');
}

/**
 * A sheet with tall content stays inside the viewport (story page, 390x844):
 * its top, heading and Close button are on screen, and only the content
 * scrolls (computed overflow-y auto or scroll), down to the last row with the
 * mouse wheel.
 */
async function checkTallSheet(browser: Browser, base: string): Promise<void> {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const page = await ctx.newPage();
  await page.goto(base + '/stories.html');
  await page.waitForSelector('[data-ready]');
  await page.getByRole('button', { name: 'Open the sheet' }).click();
  const dialog = page.getByRole('dialog', { name: 'Link to MOC' });
  await dialog.waitFor();
  const before = await page.evaluate(() => {
    const d = document.querySelector<HTMLElement>('dialog[open]');
    const list = d?.querySelector('ul');
    const row = list?.querySelector('li');
    if (!d || !list || !row) return null;
    for (let i = 0; i < 60; i++) list.appendChild(row.cloneNode(true));
    (list.lastElementChild as HTMLElement).setAttribute('data-last-row', '');
    const scroller = d.querySelector<HTMLElement>('[data-sheet-content]');
    const heading = d.querySelector('h2');
    const close = d.querySelector('button[aria-label="Close"]');
    if (!scroller || !heading || !close) return null;
    const vh = window.innerHeight;
    // No named helper functions in here: tsx would wrap them in __name(), which
    // does not exist in the page.
    const [headingOn, closeOn] = [heading, close].map(
      (el) => el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().bottom <= vh,
    );
    const box = scroller.getBoundingClientRect();
    return {
      dialogTop: d.getBoundingClientRect().top,
      heading: headingOn === true,
      close: closeOn === true,
      overflowY: getComputedStyle(scroller).overflowY,
      scrollable: scroller.scrollHeight > scroller.clientHeight,
      scrollTop: scroller.scrollTop,
      x: box.left + box.width / 2,
      y: box.top + box.height / 2,
    };
  });
  if (!before) {
    await ctx.close();
    throw new Error('tall-sheet check: dialog, list, heading, Close or content not found');
  }
  // Scroll the way a user does, with the wheel over the content: this only
  // moves content that really scrolls (overflow auto or scroll).
  await page.mouse.move(before.x, before.y);
  const lastVisible = () =>
    page.evaluate(() => {
      const d = document.querySelector('dialog[open]');
      const scroller = d?.querySelector('[data-sheet-content]');
      const last = d?.querySelector('[data-last-row]');
      if (!scroller || !last) return false;
      const box = scroller.getBoundingClientRect();
      const lr = last.getBoundingClientRect();
      return (
        lr.top >= box.top - 0.5 && lr.bottom <= box.bottom + 0.5 && lr.bottom <= window.innerHeight
      );
    });
  for (let i = 0; i < 40 && !(await lastVisible()); i++) {
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(50);
  }
  const after = await page.evaluate(() => {
    const d = document.querySelector('dialog[open]');
    const scroller = d?.querySelector<HTMLElement>('[data-sheet-content]');
    const heading = d?.querySelector('h2');
    const r = heading?.getBoundingClientRect();
    return {
      scrollTop: scroller?.scrollTop ?? 0,
      headingOnScreen: r !== undefined && r.top >= 0 && r.bottom <= window.innerHeight,
    };
  });
  const lastRowVisible = await lastVisible();
  await ctx.close();
  const got = { ...before, ...after, scrollTopBefore: before.scrollTop, lastRowVisible };
  if (
    got.dialogTop < 0 ||
    !got.heading ||
    !got.close ||
    !['auto', 'scroll'].includes(got.overflowY) ||
    !got.scrollable ||
    !(after.scrollTop > before.scrollTop) ||
    !got.lastRowVisible ||
    !got.headingOnScreen
  ) {
    throw new Error(`tall-sheet check failed: ${JSON.stringify(got)}`);
  }
  console.log(
    `tall sheet ok: top ${got.dialogTop.toFixed(1)}px, heading and Close on screen, overflow-y ${got.overflowY}, wheel scrolled ${before.scrollTop} -> ${after.scrollTop}px to the last row`,
  );
}

/**
 * Focuses the skip link from the keyboard (the first Tab on a fresh page) and
 * measures it while visible: it must be at least 44 by 44 CSS px too.
 */
async function auditFocusedSkipLink(page: Page, label: string): Promise<number> {
  await page.keyboard.press('Tab');
  const got = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const r = el?.getBoundingClientRect();
    return { text: el?.textContent?.trim() ?? '', width: r?.width ?? 0, height: r?.height ?? 0 };
  });
  if (got.text !== 'Skip to content') {
    console.error(`skip link not focused by the first Tab on ${label}: "${got.text}"`);
    return 1;
  }
  if (got.width < 43.5 || got.height < 43.5) {
    console.error(
      `touch target under 44px on ${label}: focused skip link ${got.width.toFixed(1)}x${got.height.toFixed(1)}`,
    );
    return 1;
  }
  return 0;
}

/**
 * Measures every visible interactive control on the page: each hit area must be
 * at least 44 by 44 CSS px (theming spec, "Touch target"). Only controls that are
 * not rendered (no boxes, visibility hidden) or visually hidden by computed
 * style (the element or an ancestor clipped to inset(50%), or, when absolutely
 * or fixed positioned, to rect(0 0 0 0), as
 * `sr-only` does; the skip link before it is focused) are skipped; a page where
 * nothing was measured fails.
 */
async function auditTouchTargets(page: Page, label: string): Promise<[number, number]> {
  const [measured, small] = await page.evaluate(() => {
    const selector =
      'a[href], button, input:not([type="radio"]), select, textarea, label:has(input[type="radio"])';
    const out: string[] = [];
    let n = 0;
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      if (el.getClientRects().length === 0 || getComputedStyle(el).visibility === 'hidden') {
        continue;
      }
      let clipped = false;
      for (let e: Element | null = el; e && !clipped; e = e.parentElement) {
        const s = getComputedStyle(e);
        // `clip` only applies to absolutely or fixed positioned boxes.
        const positioned = s.position === 'absolute' || s.position === 'fixed';
        clipped =
          (positioned && /^rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)$/.test(s.clip)) ||
          s.clipPath === 'inset(50%)';
      }
      if (clipped) continue;
      const r = el.getBoundingClientRect();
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
  if (measured === 0) {
    console.error(`no controls measured on ${label}`);
    return [0, 1];
  }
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
  // Capture into a staging directory beside OUT_DIR (same volume, so it can be
  // renamed into place); the committed set is replaced only after every capture
  // and check has passed, so a failed run leaves it intact. Staging is removed
  // in `finally`; publishDir deletes the backup itself once the new set is in
  // place, and keeps it (naming it in the error) if a rollback fails. Both are
  // git-ignored.
  const staging = join(dirname(OUT_DIR), `.batch3-staging-${process.pid}`);
  const backup = join(dirname(OUT_DIR), `.batch3-backup-${process.pid}`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  try {
    await checkNoFlash(browser, base);
    await checkBreakpoint(browser, base);
    await checkSkipLink(browser, base);
    await checkTallSheet(browser, base);
    await checkSheetFocus(browser, base);
    await checkSheetBackdrop(browser, base);
    await checkSheetTouch(browser, base);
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
      const file = join(staging, shot.file);
      mkdirSync(dirname(file), { recursive: true });
      await page.screenshot({ path: file, fullPage: shot.fullPage ?? false });
      const [measured, failed] = await auditTouchTargets(page, shot.file);
      touchMeasured += measured;
      touchFailures += failed;
      if (!shot.path.startsWith('/stories')) {
        touchFailures += await auditFocusedSkipLink(page, shot.file);
        touchMeasured += 1;
      }
      await ctx.close();
      console.log(`captured ${shot.file}`);
    }
    // Formatted like the rest of the repo, so `prettier --check` stays green.
    const readmePath = join(OUT_DIR, 'README.md');
    const options = { ...(await resolveConfig(readmePath)), filepath: readmePath };
    if (touchFailures)
      throw new Error(`touch-target audit failed: ${touchFailures} problem(s), see above`);
    console.log(
      `touch targets ok: ${touchMeasured} visible controls measured, all at least 44x44 px`,
    );
    writeFileSync(join(staging, 'README.md'), await format(readme(SHOTS), options));
    publishDir(staging, OUT_DIR, backup);
    console.log(`wrote ${SHOTS.length} screenshots and README.md to ${OUT_DIR}`);
  } finally {
    rmSync(staging, { recursive: true, force: true });
    await browser.close();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

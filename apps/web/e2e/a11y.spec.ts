/**
 * Batch 13 (tasks 13.1 and 13.2) in a real browser: every MVP screen of the
 * built app against the real API over a temporary git remote (e2e/screens.ts),
 * checked at 390, 820 and 1280 px, in Light and Dark, at 200% text, with axe,
 * by keyboard and with reduced motion. Every wait is on something the page
 * shows, never on time.
 *
 * Tests run in file order in one worker. The remote moves forward once
 * (clean, then a conflict, then a refused push); after a failure Playwright
 * starts a new worker, and so a new harness, and `ensure` makes the state again.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { join } from 'node:path';
import { startAppHarness, WEB_ROOT, type AppHarness } from './app-harness.ts';
import {
  HEIGHTS,
  axeProblems,
  headingProblems,
  layoutProblems,
  settle,
  smallTargets,
  textAt200,
  themeInit,
  type Theme,
} from './audit.ts';
import {
  CLOCK,
  SCREENS,
  advance,
  load,
  routeBlocked,
  type Ctx,
  type RemoteState,
  type Screen,
} from './screens.ts';

/** tasks-agenda/tasks-backlog in SCREENS need the invented garden-theme
 * tasks, kept out of the shared read-view/journal-days dirs. */
const TASKS_GARDEN = join(WEB_ROOT, '..', '..', 'fixtures', 'tasks-garden');

let h: AppHarness;
let ctx: Ctx;
let state: RemoteState = 'clean';

test.beforeAll(async () => {
  h = await startAppHarness({ seeds: [TASKS_GARDEN] });
  ctx = { h, conflictId: '' };
  state = 'clean';
});
test.afterAll(async () => {
  await h?.close();
});

async function ensure(to: RemoteState): Promise<void> {
  const order: RemoteState[] = ['clean', 'conflict', 'not-synced'];
  while (state !== to) {
    const next = order[order.indexOf(state) + 1];
    if (!next || order.indexOf(to) < order.indexOf(state)) {
      throw new Error(`the remote is already past ${to} (${state})`);
    }
    await advance(ctx, next, state);
    state = next;
  }
}

interface View {
  width: number;
  theme?: Theme;
  big?: boolean;
  reducedMotion?: 'reduce' | 'no-preference';
}

/** A new page at `view`, on `screen`, in the screen's state. Close its context after. */
async function show(browser: Browser, screen: Screen, view: View): Promise<Page> {
  await ensure(screen.state);
  const context = await browser.newContext({
    viewport: { width: view.width, height: HEIGHTS[view.width] ?? 800 },
    reducedMotion: view.reducedMotion ?? 'reduce',
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit(view.theme ?? 'light'));
  const page = await context.newPage();
  if (screen.blocked) await routeBlocked(page);
  await load(page, screen, ctx);
  if (view.big) await textAt200(page);
  await screen.open(page, ctx);
  await settle(page);
  return page;
}

const byId = (slug: string) => {
  const s = SCREENS.find((x) => x.slug === slug);
  if (!s) throw new Error(`no screen ${slug}`);
  return s;
};

test.describe('keyboard', () => {
  test('spec: Focus ring by keyboard only', async ({ browser }) => {
    for (const slug of [
      'today',
      'read-note',
      'find-results',
      'edit',
      'new-title',
      'settings',
      'settings-appearance',
      'settings-sync',
    ]) {
      for (const width of [390, 1280]) {
        const page = await show(browser, byId(slug), { width });
        // From the top of the page: every stop Tab reaches draws the 2px accent ring.
        // Start at the top left corner (not a control).
        await page.mouse.click(1, 1);
        const seen = new Set<string>();
        for (let i = 0; i < 40; i++) {
          await page.keyboard.press('Tab');
          const stop = await page.evaluate(() => {
            const el = document.activeElement as HTMLElement | null;
            if (!el || el === document.body) return null;
            // A date input's day, month and year are Tab stops in one element (#26).
            if (el.hasAttribute('data-tab-last') && el.matches('input[type="date"]')) return null;
            document.querySelector('[data-tab-last]')?.removeAttribute('data-tab-last');
            el.setAttribute('data-tab-last', '');
            if (el.hasAttribute('data-tab-seen'))
              return { again: true, name: '', ring: true, accent: true };
            el.setAttribute('data-tab-seen', '');
            const name = `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}"`;
            // The editor's text: its caret shows where focus is (no ring, design D6).
            if (el.closest('.cm-editor')) return { again: false, name, ring: true, accent: true };
            // A segmented control draws the ring on the label around its radio.
            // So does the calendar on the label around its transparent date input (#26).
            // And Quick Add's pill around its text.
            const drawn = el.matches('input[type="radio"], input[type="date"]')
              ? (el.closest('label') ?? el)
              : (el.closest('[data-composer-field] > textarea')?.parentElement ?? el);
            const s = getComputedStyle(drawn);
            const probe = document.createElement('span');
            probe.style.color = 'var(--accent)';
            document.body.append(probe);
            const accent = getComputedStyle(probe).color;
            probe.remove();
            return {
              again: false,
              name,
              ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2,
              accent: s.outlineColor === accent,
            };
          });
          if (!stop) continue;
          if (stop.again) break;
          seen.add(stop.name);
          expect.soft(stop, `${slug} at ${width}px: ${stop.name}`).toMatchObject({
            ring: true,
            accent: true,
          });
        }
        expect(
          seen.size,
          `${slug} at ${width}px: Tab reached ${[...seen].join(', ')}`,
        ).toBeGreaterThan(2);
        // A tap (pointer) focuses without the ring.
        // Let go of the last Tab stop first: a tap on the control the keyboard
        // already holds keeps its ring.
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        const first = page.locator('#main').getByRole('button').first();
        await first.click({ trial: false, force: true }).catch(() => undefined);
        const tapped = await page.evaluate(() => {
          const el = document.activeElement;
          return el && el !== document.body && !el.closest('.cm-editor')
            ? el.matches(':focus-visible') && !el.matches('input, textarea, [contenteditable]')
            : false;
        });
        expect.soft(tapped, `${slug} at ${width}px: ring after a tap`).toBe(false);
        await page.context().close();
      }
    }
  });

  test('Tab order: skip link first, then the navigation, then the screen; the skip link moves focus to the content', async ({
    browser,
  }) => {
    for (const [width, nav] of [
      [390, null],
      // The hide button (beside the title), then the search field (C37), then the areas.
      [1280, ['Hide sidebar', 'Search notes…', 'Today', 'New note', 'Tasks', 'Settings']],
    ] as const) {
      const page = await show(browser, byId('settings'), { width });
      const names: string[] = [];
      for (let i = 0; i < 7; i++) {
        await page.keyboard.press('Tab');
        // The search field's text carries its shortcut hint (⌘K, or Ctrl K off Apple platforms).
        names.push(
          (
            await page.evaluate(() =>
              (
                document.activeElement?.getAttribute('aria-label') ??
                document.activeElement?.textContent ??
                ''
              ).trim(),
            )
          ).replace(/(⌘K|Ctrl K)$/u, ''),
        );
      }
      expect(names[0]).toBe('Skip to content');
      if (nav) expect(names.slice(1, 1 + nav.length)).toEqual(nav);
      // The skip link: Enter moves focus to the content, and the next Tab is in it.
      await page.reload();
      await byId('settings').open(page, ctx);
      await page.keyboard.press('Tab');
      await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#main')).toBeFocused();
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('#main'))).toBe(true);
      await page.context().close();
    }
  });

  test('Escape closes each sheet and focus returns to its opener', async ({ browser }) => {
    for (const screen of SCREENS) {
      const sheet = screen.sheet;
      if (!sheet) continue;
      for (const width of [390, 1280]) {
        const page = await show(browser, screen, { width });
        const dialog = page.getByRole('dialog', { name: sheet.name });
        await expect(dialog).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(sheet.opener(page), `${screen.slug} at ${width}px`).toBeFocused();
        // Opened again from the keyboard: Enter on the opener (through its menu
        // for a menu item), Escape, focus back.
        for (const key of sheet.reopen ?? ['Enter']) await page.keyboard.press(key);
        await expect(dialog).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(sheet.opener(page)).toBeFocused();
        await page.context().close();
      }
    }
  });

  test('Escape closes the link picker and the editor has focus again', async ({ browser }) => {
    for (const width of [390, 1280]) {
      const page = await show(browser, byId('link-picker'), { width });
      const dialog = page.getByRole('dialog', { name: 'Insert link' });
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('textbox', { name: 'Note text' })).toBeFocused();
      await page.context().close();
    }
  });
});

test.describe('motion', () => {
  test('spec: Reduced motion on', async ({ browser }) => {
    const screen = byId('missing-link');
    const running = (page: Page) =>
      page.evaluate(() => ({
        animations: document.getAnimations().length,
        sheet: getComputedStyle(document.querySelector('dialog[open]') ?? document.body)
          .animationName,
        transitions: [...document.querySelectorAll('button, a')].filter(
          (el) => parseFloat(getComputedStyle(el).transitionDuration) > 0,
        ).length,
      }));
    for (const width of [390, 1280]) {
      // No preference: the sheet slides or fades in (so this test can see motion).
      const moving = await show(browser, screen, { width, reducedMotion: 'no-preference' });
      expect((await running(moving)).sheet).not.toBe('none');
      await moving.context().close();
      // Reduced motion: no animation and no transition anywhere; the sheet appears in place.
      const page = await show(browser, screen, { width, reducedMotion: 'reduce' });
      expect(await running(page)).toEqual({ animations: 0, sheet: 'none', transitions: 0 });
      await page.context().close();
    }
  });
});

test.describe('dynamic type', () => {
  test('text doubles at 200% and the layout follows it (390 and 1280 px)', async ({ browser }) => {
    const sizes = async (page: Page) =>
      page.evaluate(() => ({
        title: parseFloat(getComputedStyle(document.querySelector('h1') ?? document.body).fontSize),
        body: parseFloat(getComputedStyle(document.body).fontSize),
      }));
    for (const width of [390, 1280]) {
      const normal = await show(browser, byId('read-note'), { width });
      const at100 = await sizes(normal);
      await normal.context().close();
      const big = await show(browser, byId('read-note'), { width, big: true });
      const at200 = await sizes(big);
      expect(at200.title).toBeCloseTo(at100.title * 2, 0);
      expect(at200.body).toBeCloseTo(at100.body * 2, 0);
      await big.context().close();
    }
  });

  // Review r1, correctness-1: at 1024 px and 200% text a 19rem side column left
  // about 32 px for Read and Edit. The side column now goes below the text when
  // the text would keep less than 18rem beside it. Review r2, correctness-1: the
  // outline and Linked from stay shown on a wide screen (read-view "Desktop read
  // view", note-editor "Desktop and iPad editing layout"), below the text there.
  test('note view at 1024 and 1280 px, 100% and 200% text: usable text width; outline and Linked from shown, beside or below the text', async ({
    browser,
  }) => {
    interface Box {
      left: number;
      right: number;
      top: number;
      bottom: number;
    }
    const measure = (page: Page) =>
      page.evaluate(() => {
        const box = (el: Element | null | undefined) => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        };
        const shown = (el: Element | null | undefined) => {
          if (!el) return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
        };
        const article = document.querySelector('[data-note] > article');
        const aside = document.querySelector('[data-note] > aside');
        // The Read and Edit control (a fieldset of two radios).
        const toggle = [...(article?.querySelectorAll('fieldset') ?? [])].find((f) =>
          /Read[\s\S]*Edit/u.test(f.textContent ?? ''),
        );
        const outline = aside?.querySelector('nav[aria-label="Outline"]');
        const linkedFrom = [...(aside?.querySelectorAll('h2, h3') ?? [])].find((h) =>
          /Linked from/u.test(h.textContent ?? ''),
        );
        return {
          rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
          article: box(article),
          toggle: box(toggle),
          aside: box(aside),
          outline: box(outline),
          outlineShown: shown(outline),
          linkedFrom: box(linkedFrom),
          linkedFromShown: shown(linkedFrom),
        };
      });
    const overlap = (a: Box, b: Box) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    for (const width of [1024, 1280]) {
      for (const slug of ['read-note', 'edit']) {
        for (const big of [false, true]) {
          const page = await show(browser, byId(slug), { width, big });
          const m = await measure(page);
          const where = `${slug} at ${width}px${big ? ', 200%' : ''}`;
          expect(m.article, where).not.toBeNull();
          expect(m.aside, where).not.toBeNull();
          const article = m.article as Box;
          const aside = m.aside as Box;
          // At least 18rem of text (18 root ems at the user's text size).
          expect.soft(article.right - article.left, where).toBeGreaterThanOrEqual(18 * m.rem - 1);
          expect.soft(overlap(article, aside), where).toBe(false);
          // Read and Edit fit inside the text column.
          expect.soft(m.toggle, where).not.toBeNull();
          if (m.toggle) expect.soft(m.toggle.right, where).toBeLessThanOrEqual(article.right + 1);
          // The outline and Linked from are shown, in the side column.
          expect.soft(m.outlineShown, `${where}: outline shown`).toBe(true);
          expect.soft(m.linkedFromShown, `${where}: Linked from shown`).toBe(true);
          // 100%: beside the text. 200%: below it.
          if (big) {
            expect.soft(aside.top, where).toBeGreaterThanOrEqual(article.bottom);
            if (m.outline) expect.soft(m.outline.top, where).toBeGreaterThanOrEqual(article.bottom);
            if (m.linkedFrom) {
              expect.soft(m.linkedFrom.top, where).toBeGreaterThanOrEqual(article.bottom);
            }
          } else {
            expect.soft(aside.left, where).toBeGreaterThan(article.right);
          }
          expect.soft(await layoutProblems(page), where).toEqual([]);
          await page.context().close();
        }
      }
    }
  });
});

// Every screen last: the remote moves on (conflict, then Not synced) as the list goes.
for (const screen of SCREENS) {
  test.describe(screen.slug, () => {
    test('spec: iPad portrait (usable layout at 390, 820 and 1280 px)', async ({ browser }) => {
      for (const width of [390, 820, 1280]) {
        const page = await show(browser, screen, { width });
        expect.soft(await layoutProblems(page), `${screen.slug} at ${width}px`).toEqual([]);
        await page.context().close();
      }
    });

    test('spec: Touch target (44 by 44 px on a phone)', async ({ browser }) => {
      const page = await show(browser, screen, { width: 390 });
      expect(await smallTargets(page)).toEqual([]);
      await page.context().close();
    });

    test('axe: no serious or critical violations, headings in order (Light and Dark)', async ({
      browser,
    }) => {
      for (const [width, theme] of [
        [390, 'light'],
        [390, 'dark'],
        [1280, 'light'],
        [1280, 'dark'],
      ] as const) {
        const page = await show(browser, screen, { width, theme });
        const { problems, frozen } = await axeProblems(page);
        const where = `${screen.slug} at ${width}px, ${theme}`;
        expect.soft(problems, where).toEqual([]);
        // Frozen status and org-syntax colours (task 3.5) are reported, not failed.
        for (const f of frozen) console.log(`OPEN ITEM (frozen colour) ${where}: ${f}`);
        expect.soft(await headingProblems(page), where).toEqual([]);
        await page.context().close();
      }
    });

    test('dynamic type: nothing clipped or overlapping at 200% text (390 and 1280 px)', async ({
      browser,
    }) => {
      for (const width of [390, 1280]) {
        const page = await show(browser, screen, { width, big: true });
        expect.soft(await layoutProblems(page), `${screen.slug} at ${width}px, 200%`).toEqual([]);
        await page.context().close();
      }
    });
  });
}

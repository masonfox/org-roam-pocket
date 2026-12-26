/**
 * Full screen for a section field and Add under on a phone, in a real browser
 * against the real API and a temporary git remote, with an emulated 336px
 * keyboard: on Today and on the note view, near the top and the bottom of a
 * long day. The tests that write to the remote run last.
 *
 * Captures go to `$FULL_SHOTS` when set.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { axeProblems, HEIGHTS, settle, smallTargets, textAt200, themeInit } from './audit.ts';
import { emulateKeyboard, setKeyboard } from './keyboard-emulation.ts';
import { CLOCK } from './screens.ts';
import { chooseSectionAction } from './section-actions-helpers.ts';

const KEYBOARD = 336;
const SHOTS = process.env.FULL_SHOTS;
const DAY = '2026-11-30';
const NAMES = Array.from({ length: 14 }, (_, i) => `Bed ${i + 1}`);
const TOP = 'Bed 1';
const BOTTOM = 'Bed 14';

let h: AppHarness;
let seed: string;
test.beforeAll(async () => {
  seed = mkdtempSync(join(tmpdir(), 'full-screen-'));
  mkdirSync(join(seed, 'journal'));
  writeFileSync(
    join(seed, 'journal', `${DAY}.org`),
    `:PROPERTIES:\n:ID:       ${DAY}\n:END:\n#+title: November, 30 2026 (Mon)\n#+filetags: :journal:daily:\n\n` +
      NAMES.map(
        (n) => `* ${n}\nTurned the soil and raked it level.\nA second line for ${n}.\n`,
      ).join(''),
  );
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  h = await startAppHarness({ seeds: [seed] });
});
test.afterAll(async () => {
  await h?.close();
  rmSync(seed, { recursive: true, force: true });
});

type View = 'today' | 'note';
type Kind = 'edit' | 'under';
const VIEWS: View[] = ['today', 'note'];
const KINDS: Kind[] = ['edit', 'under'];

async function open(
  browser: Browser,
  view: View,
  { theme = 'light' as 'light' | 'dark', width = 390, touch = true } = {},
) {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    ...(touch ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: 'reduce',
    deviceScaleFactor: SHOTS ? 2 : 1,
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit(theme));
  if (touch) await context.addInitScript(emulateKeyboard(KEYBOARD));
  const page = await context.newPage();
  const hash = view === 'today' ? `#/today/${DAY}` : `#/note/${h.idOfFile(`journal/${DAY}.org`)}`;
  await page.goto(`${h.base}/${hash}`);
  await page.getByRole('heading', { name: BOTTOM }).waitFor();
  await settle(page);
  return page;
}

const field = (page: Page, kind: Kind, name: string) =>
  page.getByRole('textbox', {
    name: kind === 'edit' ? `Edit “${name}”` : new RegExp(`(Add|topic) under ${name}$`, 'u'),
  });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const frame = (page: Page) => page.locator('[data-full-screen]');
const bar = (page: Page) => page.locator('[data-accessory-bar]');
const above = (page: Page) => (page.viewportSize()?.height ?? 0) - KEYBOARD;
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('not visible');
  return b;
};
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

async function openField(page: Page, kind: Kind, name: string) {
  const heading = page.getByRole('heading', { name, exact: true });
  await heading.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  if (kind === 'edit') await button(page, `Edit “${name}”`).click();
  else await chooseSectionAction(page, name, 'Add under');
  const f = field(page, kind, name);
  await expect(f).toBeFocused();
  await expect(page.getByRole('toolbar', { name: 'Formatting' })).toBeVisible();
  await settle(page);
  return f;
}

/** What is typed, whichever editor the field is. */
const textOf = (f: Locator) =>
  f.evaluate((el) => (el instanceof HTMLTextAreaElement ? el.value : (el.textContent ?? '')));

/** The page's position and the column's boxes on each of 20 frames, and any scroll off the top. */
const watch = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ positions: string[]; scrolls: number }>((resolve) => {
        const positions = new Set<string>();
        let scrolls = 0;
        // Only a scroll away from the top: under load the event of the column's
        // own `scrollTo(0)` can arrive late, with nothing having moved.
        const count = () => {
          if (window.scrollY !== 0) scrolls++;
        };
        window.addEventListener('scroll', count);
        let n = 0;
        const tick = () => {
          const parts = ['[data-full-screen]', '[data-accessory-bar]', '[data-full-header]'];
          positions.add(
            `${window.scrollY};` +
              parts
                .map((s) =>
                  [...document.querySelectorAll(s)]
                    .filter((e) => e.getClientRects().length > 0)
                    .map((e) => {
                      const r = e.getBoundingClientRect();
                      return `${r.top},${r.height}`;
                    }),
                )
                .join('|'),
          );
          if (++n < 20) requestAnimationFrame(tick);
          else {
            window.removeEventListener('scroll', count);
            resolve({ positions: [...positions], scrolls });
          }
        };
        requestAnimationFrame(tick);
      }),
  );

for (const view of VIEWS) {
  for (const kind of KINDS) {
    for (const name of [TOP, BOTTOM]) {
      test(`${view} ${kind} ${name}: full screen and back keeps the field, and nothing jitters`, async ({
        browser,
      }) => {
        const page = await open(browser, view);
        const f = await openField(page, kind, name);
        await page.keyboard.type(kind === 'under' && view === 'note' ? '* Mulch it' : 'Mulch it');
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('ArrowLeft');
        await settle(page);
        const text = await textOf(f);
        const node = await f.elementHandle();
        const inPlace = await box(f);
        const y = await scrollY(page);

        await button(page, 'Full screen').click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await expect(f).toBeFocused();
        expect(await node?.evaluate((el) => el.isConnected)).toBe(true);
        expect(await textOf(f)).toBe(text);
        await settle(page);
        const col = await box(frame(page));
        expect([col.y, col.height]).toEqual([0, above(page)]);
        const b = await box(bar(page));
        expect(Math.abs(b.y + b.height - above(page))).toBeLessThanOrEqual(1);
        expect((await box(button(page, 'Cancel'))).y).toBeLessThan(60);
        // No rail, and nothing of the page shows through or over the column.
        const rails = await frame(page).evaluate((el) =>
          [el, ...el.querySelectorAll('.section-edit')]
            .filter((e) => e.matches('.section-edit'))
            .map((e) => getComputedStyle(e, '::before').content),
        );
        expect(rails).toEqual(['none']);
        const outside = await page.evaluate((bottom) => {
          const at: string[] = [];
          for (let x = 5; x < window.innerWidth; x += 60)
            for (let py = 5; py < bottom; py += 40) {
              const hit = document.elementFromPoint(x, py);
              if (!hit?.closest('[data-full-screen]')) at.push(`${x},${py} ${hit?.tagName}`);
            }
          return at;
        }, above(page));
        expect(outside).toEqual([]);
        // Nor can the keyboard or a screen reader reach it.
        const reachable = await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              'a[href], button, input, textarea, [contenteditable="true"]',
            ),
          ]
            .filter((e) => !e.closest('[data-full-screen]') && !e.closest('[inert]'))
            .filter((e) => e.getClientRects().length > 0)
            .map((e) => e.outerHTML.slice(0, 80)),
        );
        expect(reachable).toEqual([]);
        // Typing lands at the kept caret.
        await page.keyboard.type('X');
        expect(await textOf(f)).toContain('Mulch Xit');
        await page.keyboard.press('Backspace');
        const still = await watch(page);
        expect(still.positions).toHaveLength(1);
        expect(still.scrolls).toBe(0);
        // Keyboard down and up: the column follows, the page does not scroll.
        await setKeyboard(page, 0);
        await expect
          .poll(async () => (await box(frame(page))).height)
          .toBe(page.viewportSize()?.height);
        await setKeyboard(page, KEYBOARD);
        await expect.poll(async () => (await box(frame(page))).height).toBe(above(page));
        const again = await watch(page);
        expect(again.positions).toHaveLength(1);
        expect(again.scrolls).toBe(0);
        expect(await scrollY(page)).toBe(0);

        await button(
          page,
          view === 'today' && kind === 'under' ? 'Back to the day' : 'Back to the page',
        ).click();
        await expect(frame(page)).toHaveCount(0);
        await expect(f).toBeFocused();
        expect(await textOf(f)).toBe(text);
        await settle(page);
        // In place again, where it was, with its rail and the bar on the keyboard.
        expect(Math.abs((await scrollY(page)) - y)).toBeLessThanOrEqual(1);
        const back = await box(f);
        expect([back.x, back.width]).toEqual([inPlace.x, inPlace.width]);
        expect(Math.abs(back.y - inPlace.y)).toBeLessThanOrEqual(1);
        const barBack = await box(bar(page));
        expect(Math.abs(barBack.y + barBack.height - above(page))).toBeLessThanOrEqual(1);
        expect(await bar(page).evaluate((el) => getComputedStyle(el).position)).toBe('fixed');

        // Cancel from full screen returns to the same place.
        await button(page, 'Full screen').click();
        await button(page, 'Cancel').click();
        await expect(frame(page)).toHaveCount(0);
        await expect(f).toHaveCount(0);
        await settle(page);
        const end = await page.evaluate(
          () => document.documentElement.scrollHeight - window.innerHeight,
        );
        expect(Math.abs((await scrollY(page)) - Math.min(y, end))).toBeLessThanOrEqual(80);
        expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('');
        expect(await page.locator('[inert]').count()).toBe(0);
        await expect.poll(() => page.evaluate(() => document.body.style.minHeight)).toBe('');
        await expect(page.getByRole('heading', { name, exact: true })).toBeInViewport();
        await page.context().close();
      });
    }

    test(`${view} ${kind}: the tag prompt and the link picker work in full screen`, async ({
      browser,
    }) => {
      const page = await open(browser, view);
      const f = await openField(page, kind, TOP);
      await page.keyboard.type(kind === 'under' && view === 'note' ? '* Sow' : 'Sow');
      await button(page, 'Full screen').click();
      await button(page, 'Add tag').click();
      const tag = page.getByRole('dialog').getByRole('textbox').last();
      await tag.fill('garden');
      await tag.press('Enter');
      await expect.poll(() => textOf(f)).toContain(':garden:');
      await expect(frame(page)).toHaveCount(1);
      await button(page, 'Insert link').click();
      const search = page.getByRole('combobox');
      await expect(search).toBeFocused();
      await search.fill('raised');
      // The note view hands its section field no index, so its picker lists
      // nothing (on main too, not this change): there only that it opens over
      // the column and closes is checked.
      if (view === 'note') await search.press('Escape');
      else {
        await page
          .getByRole('option', { name: /raised/iu })
          .first()
          .click();
        await expect.poll(() => textOf(f)).toContain('Raised');
      }
      await expect(frame(page)).toHaveCount(1);
      await page.context().close();
    });

    for (const theme of ['light', 'dark'] as const) {
      test(`${view} ${kind} ${theme}: in place and full screen pass axe`, async ({ browser }) => {
        const page = await open(browser, view, { theme });
        await openField(page, kind, TOP);
        // Past the heading's own line, so the capture reads as written.
        if (kind === 'edit') await page.keyboard.press('Enter');
        await page.keyboard.type(
          kind === 'under' && view === 'note'
            ? '* Lay straw between rows'
            : 'Lay straw between rows',
        );
        const shot = async (state: string) => {
          await settle(page);
          if (SHOTS)
            await page.screenshot({
              path: join(SHOTS, `${view}-${kind}-${state}-${theme}.png`),
              caret: 'initial',
            });
        };
        await shot('place');
        // The expand button costs the formatting chips no room at this width.
        const chips = page.getByRole('toolbar', { name: 'Formatting' });
        expect(await chips.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
          0,
        );
        expect((await axeProblems(page)).problems).toEqual([]);
        await button(page, 'Full screen').click();
        await shot('full');
        expect((await axeProblems(page)).problems).toEqual([]);
        expect(await smallTargets(page)).toEqual([]);
        await page.context().close();
      });
    }

    test(`${view} ${kind}: fits 320px at 200% text and landscape`, async ({ browser }) => {
      const page = await open(browser, view);
      await openField(page, kind, TOP);
      const back = view === 'today' && kind === 'under' ? 'Back to the day' : 'Back to the page';
      const primary =
        view === 'today' && kind === 'edit' ? 'Save' : kind === 'edit' ? 'Save' : 'Add';
      await page.keyboard.type(kind === 'under' && view === 'note' ? '* Sow' : 'Sow');
      await button(page, 'Full screen').click();
      for (const size of [
        { width: 844, height: 560 },
        { width: 320, height: 700 },
      ]) {
        await page.setViewportSize(size);
        if (size.width === 320) await textAt200(page);
        await expect.poll(async () => (await box(frame(page))).height).toBe(above(page));
        await settle(page);
        for (const n of [back, 'Cancel', primary]) {
          const b = await box(button(page, n));
          expect(b.x, n).toBeGreaterThanOrEqual(0);
          expect(b.x + b.width, n).toBeLessThanOrEqual(size.width);
          expect(b.y, n).toBeGreaterThanOrEqual(0);
          expect(b.y + b.height, n).toBeLessThanOrEqual(above(page) + 0.5);
        }
      }
      await page.context().close();
    });
  }
}

test('turned to 1024px, full screen ends and does not come back on its own', async ({
  browser,
}) => {
  for (const [view, kind] of [
    ['note', 'edit'],
    ['today', 'under'],
  ] as const) {
    const page = await open(browser, view);
    const f = await openField(page, kind, TOP);
    await page.keyboard.type('Sow');
    await button(page, 'Full screen').click();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(frame(page)).toHaveCount(0);
    await expect(page.locator('[inert]')).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(button(page, 'Full screen')).toBeVisible();
    await expect(frame(page)).toHaveCount(0);
    expect(await textOf(f)).toContain('Sow');
    await page.context().close();
  }
});

test('Escape in the text leaves full screen and keeps the field', async ({ browser }) => {
  const page = await open(browser, 'note');
  const f = await openField(page, 'edit', TOP);
  await button(page, 'Full screen').click();
  await page.keyboard.press('Escape');
  await expect(frame(page)).toHaveCount(0);
  await expect(f).toBeFocused();
  await page.context().close();
});

test('closed and opened again within one frame, the page keeps its height', async ({ browser }) => {
  const page = await open(browser, 'today');
  await openField(page, 'edit', BOTTOM);
  await button(page, 'Full screen').click();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const click = (name: string) =>
          document.querySelector<HTMLElement>(`[aria-label="${name}"]`)?.click();
        requestAnimationFrame(() => {
          click('Back to the page');
          queueMicrotask(() => {
            click('Full screen');
            resolve();
          });
        });
      }),
  );
  await expect(frame(page)).toHaveCount(1);
  await settle(page);
  expect(await page.evaluate(() => document.body.style.minHeight)).not.toBe('');
  await page.context().close();
});

test('a long field in full screen keeps its caret just above the bar', async ({ browser }) => {
  const page = await open(browser, 'note');
  await openField(page, 'edit', TOP);
  await button(page, 'Full screen').click();
  for (let i = 0; i < 30; i++) await page.keyboard.press('Enter');
  await page.keyboard.type('the last line');
  await settle(page);
  const gap = await page.evaluate(() => {
    const caret = window.getSelection()?.getRangeAt(0).getBoundingClientRect();
    const top = document.querySelector('[data-accessory-bar]')?.getBoundingClientRect().top;
    return (top ?? 0) - (caret?.bottom ?? 0);
  });
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(48);
  await page.context().close();
});

test('a mouse, and a touch device from 1024px, have no full screen', async ({ browser }) => {
  for (const options of [
    { width: 1280, touch: false },
    { width: 1280, touch: true },
  ]) {
    const page = await open(browser, 'note', options);
    await button(page, `Edit “${TOP}”`).click();
    await expect(field(page, 'edit', TOP)).toBeFocused();
    await expect(button(page, 'Cancel')).toBeVisible();
    await expect(button(page, 'Full screen')).toHaveCount(0);
    await page.context().close();
  }
});

/** The vertical centre of what is painted in `clip`, against its corner's colour. */
async function inkCentre(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
) {
  const png = (await page.screenshot({ clip, caret: 'hide', scale: 'device' })).toString('base64');
  const [top, bottom, height] = (await page.evaluate(
    `(async () => {
    const img = new Image();
    img.src = 'data:image/png;base64,${png}';
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const g = canvas.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    const painted = [];
    for (let i = 0; i < d.length; i += 4)
      if ([0, 1, 2].reduce((sum, c) => sum + Math.abs(d[i + c] - d[c]), 0) > 60)
        painted.push(Math.floor(i / 4 / img.width));
    return [painted[0], painted.at(-1), img.height];
  })()` as string,
  )) as [number, number, number];
  return clip.y + ((top + bottom + 1) / 2) * (clip.height / height);
}

for (const kind of ['typed', 'placeholder'] as const) {
  test(`Today's Add under star is level with the first line, ${kind}`, async ({ browser }) => {
    const page = await open(browser, 'today');
    const f = await openField(page, 'under', TOP);
    const star = page.locator('[data-journal-form="under"] [data-org="stars"]');
    for (const view of ['place', 'full']) {
      if (view === 'full') await button(page, 'Full screen').click();
      await settle(page);
      const centres: number[] = [];
      for (const glyphs of ['xxxx', 'HHHH']) {
        await f.fill(kind === 'typed' ? glyphs : '');
        await f.evaluate(
          (el: HTMLTextAreaElement, text) => (el.placeholder = text),
          kind === 'typed' ? '' : glyphs,
        );
        await settle(page);
        const b = await box(f);
        centres.push(await inkCentre(page, { x: b.x + 2, y: b.y + 2, width: 30, height: 40 }));
      }
      const s = await box(star);
      const ink = await inkCentre(page, { ...s, y: s.y - 4, height: s.height + 8 });
      const middle = ((centres[0] ?? 0) + (centres[1] ?? 0)) / 2;
      const line = await box(f);
      console.log(
        `star ${kind} ${view}: off by ${(ink - middle).toFixed(2)}px, top ${s.y - line.y}`,
      );
      expect(Math.abs(ink - middle), view).toBeLessThanOrEqual(1.6);
    }
    await page.context().close();
  });
}

// The tests from here write to the remote.

test('a conflict keeps its banner and both actions in full screen', async ({ browser }) => {
  const page = await open(browser, 'today');
  const f = await openField(page, 'edit', 'Bed 3');
  await page.keyboard.type(' mine');
  const file = `journal/${DAY}.org`;
  await h.remote.emacs.commit(file, (h.blob(file) as string).replace('* Bed 3', '* Bed 3 theirs'));
  await button(page, 'Full screen').click();
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(frame(page)).toHaveCount(1);
  await expect(button(page, 'Close')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the conflict' })).toBeVisible();
  await button(page, 'Back to the page').click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(await textOf(f)).toContain('mine');
  await button(page, 'Full screen').click();
  await button(page, 'Close').click();
  await expect(frame(page)).toHaveCount(0);
  await page.context().close();
});

test('Save and Add from full screen return to the page where it was', async ({ browser }) => {
  for (const [view, kind, primary] of [
    ['today', 'edit', 'Save'],
    ['today', 'under', 'Add'],
  ] as const) {
    const page = await open(browser, view);
    await openField(page, kind, BOTTOM);
    // Past the heading's own line, so its name stays.
    if (kind === 'edit') await page.keyboard.press('Enter');
    await page.keyboard.type(`Saved ${kind}`);
    await settle(page);
    const y = await scrollY(page);
    await button(page, 'Full screen').click();
    await button(page, primary).click();
    await expect(frame(page)).toHaveCount(0);
    await expect(page.locator('[data-section-editor], [data-journal-form="under"]')).toHaveCount(0);
    await settle(page);
    await expect(page.getByText(`Saved ${kind}`)).toBeInViewport();
    // Where it was, or the new end of the page (the keyboard's room is gone).
    const end = await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    expect(Math.abs((await scrollY(page)) - Math.min(y, end))).toBeLessThanOrEqual(80);
    await page.context().close();
  }
});

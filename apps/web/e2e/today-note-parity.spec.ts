/**
 * Today vs note, same journal day (fixtures/journal-parity/journal/2026-12-09.org:
 * levels 1 to 4, a list with a nested item and a checkbox, a source block and a
 * table), in the built app: COMPUTED styles of every element of the day body,
 * compared one to one between Today and the note view, at 390 and 1280 px in
 * the light, sepia and dark themes. Today may add only its controls and
 * composers (buttons, forms); everything else must look the same.
 *
 * This guards DIVERGENCE: a rule that reaches only one of the two views (a `[data-today]`
 * override, a Today-only wrapper) fails here. A change to a rule both views share moves both
 * sides together and is not this test's job: `note-sections.spec.ts`, `today-rows.spec.ts`
 * and the screenshots cover those.
 *
 * Side-by-side captures are written only when `PARITY_SHOTS=<dir>` is set.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { settle, themeInit, type Theme } from './audit.ts';
import { CLOCK } from './screens.ts';

const FIXTURES = fileURLToPath(new URL('../../../fixtures/', import.meta.url));
const DAY = '2026-12-09';
const FILE = `journal/${DAY}.org`;
const SHOTS = process.env.PARITY_SHOTS ?? '';
/** Tall enough that the whole day fits without scrolling. */
const SIZES = [
  { width: 390, height: 1500 },
  { width: 1280, height: 1100 },
] as const;
const THEMES: readonly Theme[] = ['light', 'sepia', 'dark'];

let h: AppHarness;
test.beforeAll(async () => {
  h = await startAppHarness({ seeds: [join(FIXTURES, 'journal-parity')] });
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
});
test.afterAll(async () => {
  await h?.close();
});

type Kind = 'today' | 'note';

async function open(browser: Browser, kind: Kind, size: (typeof SIZES)[number], theme: Theme) {
  const context = await browser.newContext({
    viewport: size,
    reducedMotion: 'reduce',
    deviceScaleFactor: size.width < 600 ? 2 : 1,
    hasTouch: size.width < 600,
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit(theme));
  const page = await context.newPage();
  const hash =
    kind === 'today' ? `#/today/${DAY}` : `#/note/${encodeURIComponent(h.idOfFile(FILE))}`;
  await page.goto(`${h.base}/${hash}`);
  const body = page.locator(kind === 'today' ? '[data-day-body]' : '[data-note-body]');
  await body.locator('.org-heading').first().waitFor();
  // The day's src block is coloured by a lazy chunk: compare once its spans are there on both.
  await body.locator('pre[data-lang] span').first().waitFor();
  await settle(page);
  return page;
}

/** One element of the day body, as the eye reads it. */
interface Seen {
  at: string;
  tag: string;
  text: string;
  style: Record<string, string>;
  /** Offsets from the body's left edge and its own box. */
  left: number;
  /** The body's own width (the note's outline rail makes its column narrower at 1280). */
  column: number;
  width: number;
  height: number;
}

const PROPS = [
  'display',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'lineHeight',
  'letterSpacing',
  'color',
  'backgroundColor',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'paddingTop',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'borderTopWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'borderTopColor',
  'borderBottomColor',
  'borderLeftColor',
  'borderRadius',
  'textDecorationLine',
  'whiteSpace',
  'overflowX',
  'listStyleType',
  'textAlign',
  'position',
] as const;

/**
 * Every element of the day body except Today's additions: the row buttons and
 * the composers (forms). A heading row's own box is its controls' strip, so rows
 * compare by their heading; the row's height is reported separately.
 */
async function seen(page: Page, kind: Kind): Promise<Seen[]> {
  return page.evaluate(
    ([sel, props]) => {
      const root = document.querySelector<HTMLElement>(sel as string) as HTMLElement;
      const rootLeft = root.getBoundingClientRect().left;
      const out: Seen[] = [];
      for (const el of root.querySelectorAll<HTMLElement>('*')) {
        if (el.closest('button, form, svg, [data-journal-form], [aria-hidden="true"] svg'))
          continue;
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        // Nothing to see: an empty box with no height (the note's preamble paragraph).
        if (r.height < 1 && (el.textContent ?? '').trim() === '') continue;
        // The strip that holds the row's controls: Today's own addition.
        if (el.querySelector('button') && (el.textContent ?? '').trim() === '') continue;
        const style: Record<string, string> = {};
        for (const p of props as readonly string[]) {
          style[p] = (cs as unknown as Record<string, string>)[p] ?? '';
        }
        out.push({
          at: el.tagName.toLowerCase() + '.' + [...el.classList].join('.'),
          tag: el.tagName.toLowerCase(),
          text: (el.textContent ?? '').trim().slice(0, 24),
          style,
          left: Math.round((r.left - rootLeft) * 10) / 10,
          column: Math.round(root.getBoundingClientRect().width * 10) / 10,
          width: Math.round(r.width * 10) / 10,
          height: Math.round(r.height * 10) / 10,
        });
      }
      return out;
    },
    [kind === 'today' ? '[data-day-body]' : '[data-note-body]', PROPS] as const,
  ) as Promise<Seen[]>;
}

/** Each heading row's controls: label, size and distance from the row's right edge and its middle. */
async function controls(page: Page, kind: Kind) {
  return page.evaluate(
    (sel) => {
      const root = document.querySelector<HTMLElement>(sel) as HTMLElement;
      return [...root.querySelectorAll<HTMLElement>('.org-heading-row')].map((row) => {
        const r = row.getBoundingClientRect();
        return [...row.querySelectorAll<HTMLElement>('button')].map((b) => {
          const br = b.getBoundingClientRect();
          return {
            label: b.getAttribute('aria-label') ?? '',
            w: Math.round(br.width),
            h: Math.round(br.height),
            fromRight: Math.round(r.right - br.right),
            fromMiddle: Math.round(br.top + br.height / 2 - (r.top + r.height / 2)),
            opacity: getComputedStyle(b).opacity,
            color: getComputedStyle(b).color,
          };
        });
      });
    },
    kind === 'today' ? '[data-day-body]' : '[data-note-body]',
  );
}

/** Differences between two views of the same text: empty when they look the same. */
export function drift(a: Seen[], b: Seen[]): string[] {
  const out: string[] = [];
  if (a.length !== b.length) out.push(`element count ${a.length} vs ${b.length}`);
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i] as Seen;
    const y = b[i] as Seen;
    const id = `#${i} ${x.tag} “${x.text}”`;
    if (x.tag !== y.tag || x.text !== y.text) {
      out.push(`${id}: structure ${x.tag}/${y.tag} “${y.text}”`);
      continue;
    }
    // The first section's top margin depends on what is above it (the note's title block,
    // Today's day header), so it is not a style of the text.
    const first = i === 0 && x.tag === 'section';
    for (const p of PROPS) {
      if (first && p === 'marginTop') continue;
      if (x.style[p] !== y.style[p]) out.push(`${id}: ${p} ${x.style[p]} vs ${y.style[p]}`);
    }
    // Table columns share the column's width, so a narrower column moves them.
    const cell = x.tag === 'th' || x.tag === 'td';
    if (x.left !== y.left && !cell) out.push(`${id}: left ${x.left} vs ${y.left}`);
    // A full-width block's width: how far its right edge is from the column's, which does not depend on
    // how wide the column is (a table at 60% of the column would show here).
    const block = ['p', 'ul', 'ol', 'pre', 'table', 'section', 'blockquote'].includes(x.tag);
    const gap = (v: Seen) => Math.round(v.column - v.left - v.width);
    if (block && Math.abs(gap(x) - gap(y)) > 1) out.push(`${id}: right gap ${gap(x)} vs ${gap(y)}`);
  }
  return out;
}

for (const size of SIZES) {
  for (const theme of THEMES) {
    test(`parity ${size.width}px ${theme}: every element of ${DAY} looks the same on Today and as a note`, async ({
      browser,
    }) => {
      const opened: Page[] = [];
      try {
        const today = await open(browser, 'today', size, theme);
        opened.push(today);
        const onToday = await seen(today, 'today');
        const note = await open(browser, 'note', size, theme);
        opened.push(note);
        const onNote = await seen(note, 'note');
        if (SHOTS) {
          await today.screenshot({ path: join(SHOTS, `${size.width}-${theme}-today.png`) });
          await note.screenshot({ path: join(SHOTS, `${size.width}-${theme}-note.png`) });
        }
        const diffs = drift(onToday, onNote);
        // Today adds no control a note lacks: the same two ghost buttons, the same boxes.
        const [ct, cn] = [await controls(today, 'today'), await controls(note, 'note')];
        if (JSON.stringify(ct) !== JSON.stringify(cn)) diffs.push('row controls differ');
        if (SHOTS) console.log(`DRIFT ${size.width} ${theme}: ${diffs.join('; ') || 'none'}`);
        expect(diffs).toEqual([]);
        // One column on a phone. At 1280 the note view's outline rail narrows its column, so only
        // the elements' own styles are compared there, not the column's width.
        if (size.width < 600) expect(onToday[0]?.column).toBe(onNote[0]?.column);
      } finally {
        for (const page of opened) await page.context().close();
      }
    });
  }
}

/**
 * The page never scrolls sideways on a phone, in WebKit at 390px:
 * - every text field computes to 16px or more, so iOS does not zoom in on
 *   focus (a zoom that can stay, leaving the page pannable);
 * - a long unbroken string in any text on the page wraps instead of widening it.
 *
 * Code blocks, tables and the filter chip rows keep their own scrollers; they
 * do not widen the page, so the document measurement leaves them alone.
 */
import { join } from 'node:path';
import { expect, test, webkit, devices, type Browser, type Page } from '@playwright/test';
import { startAppHarness, WEB_ROOT, type AppHarness } from './app-harness.ts';
import { settle, themeInit } from './audit.ts';
import { CLOCK, SCREENS, load, type Ctx } from './screens.ts';
import { openAddUnder } from './section-actions-helpers.ts';

const LONG = `https://example.org/${'a'.repeat(80)}`;
const WIDTH = 390;

let h: AppHarness;
let ctx: Ctx;
let browser: Browser;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  h = await startAppHarness({ seeds: [join(WEB_ROOT, '..', '..', 'fixtures', 'tasks-garden')] });
  ctx = { h, conflictId: '' };
  browser = await webkit.launch();
});
test.afterAll(async () => {
  await browser?.close();
  await h?.close();
});

interface Field {
  name: string;
  size: number;
}

/** Every text field in the document, with its computed font size. */
function fields(page: Page): Promise<Field[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        'input:not([type=radio],[type=checkbox],[type=hidden]), textarea, select, [contenteditable]:not([contenteditable=false])',
      ),
    ).map((el) => ({
      name: `${el.tagName.toLowerCase()} ${el.getAttribute('aria-label') ?? el.getAttribute('placeholder') ?? el.getAttribute('type') ?? ''}`,
      size: parseFloat(getComputedStyle(el).fontSize),
    })),
  );
}

/** The fields with the user's text size set to `rootPx` (the root's size). */
async function fieldsAt(page: Page, rootPx: number): Promise<Field[]> {
  await page.evaluate((px) => (document.documentElement.style.fontSize = `${px}px`), rootPx);
  const found = await fields(page);
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  return found;
}

/**
 * Puts `long` in place of each text node in turn and reports the ones that
 * widen the page (or the open dialog), with the tag that holds each.
 */
function widening(page: Page): Promise<{ probed: string[]; wide: string[] }> {
  return page.evaluate((long) => {
    const root = document.documentElement;
    const overflow = () => {
      let worst = root.scrollWidth - root.clientWidth;
      for (const d of document.querySelectorAll('dialog[open]'))
        worst = Math.max(worst, d.scrollWidth - d.clientWidth);
      return worst;
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    const probed = new Set<string>();
    const wide: string[] = [];
    if (overflow() > 0) wide.push(`as loaded: ${overflow()}px`);
    for (const node of nodes) {
      const el = node.parentElement;
      const was = node.data;
      if (!el || !was.trim() || el.closest('script, style, svg, .sr-only')) continue;
      if (el.getClientRects().length === 0) continue;
      // Text the notes can fill: note text, headings, paragraphs, lists, links
      // and row titles. Buttons and controls outside those show the app's own
      // fixed labels.
      const tags = ['p', 'li', 'a', 'h1', 'h2', 'h3', 'h4', '[data-row-title]'].filter((t) =>
        el.closest(t),
      );
      if (!tags.length && !el.closest('[data-note-body]')) continue;
      // Fixed bits inside a list item (a task row's separator dot, a show-more
      // button). Note text, headings, links and row titles are never skipped.
      const fixed = el.closest('button') !== null || el.matches('[data-meta-item] > [aria-hidden]');
      if (fixed && !el.closest('[data-note-body], [data-row-title], h1, h2, h3, h4, a')) continue;
      for (const t of tags) probed.add(t);
      node.data = long;
      const by = overflow();
      if (by > 0) wide.push(`${el.tagName.toLowerCase()} "${was.trim().slice(0, 30)}": ${by}px`);
      node.data = was;
    }
    return { probed: [...probed], wide };
  }, LONG);
}

async function open(slug: string): Promise<Page> {
  const screen = SCREENS.find((s) => s.slug === slug);
  if (!screen) throw new Error(`no screen ${slug}`);
  const context = await browser.newContext({
    ...devices['iPhone 13'],
    viewport: { width: WIDTH, height: 844 },
    reducedMotion: 'reduce',
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit('light'));
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  await load(page, screen, ctx);
  await screen.open(page, ctx);
  await settle(page);
  return page;
}

/** States beyond the shared screens that show a field of their own. */
const EXTRA: Record<string, { from: string; act: (page: Page) => Promise<unknown> }> = {
  'today-under-composer': {
    from: 'today',
    act: async (page) => {
      await openAddUnder(page, 'Frost');
      await page.getByRole('textbox', { name: 'New subtopic under Frost' }).waitFor();
    },
  },
  'today-tag-prompt': {
    from: 'today',
    act: async (page) => {
      await page.getByRole('textbox', { name: /^New topic for /u }).click();
      await page.getByRole('button', { name: 'Add tag' }).click();
      await page.getByRole('dialog', { name: 'Add tag' }).waitFor();
    },
  },
  'link-edit': {
    from: 'edit',
    act: async (page) => {
      const editor = page.getByRole('textbox', { name: 'Note text' });
      await editor.getByText('an invented guide').click();
      const bar = page.locator('[data-accessory-bar]').getByRole('button', { name: 'Insert link' });
      if (await bar.isVisible()) await bar.click();
      else await page.keyboard.press('ControlOrMeta+k');
      await page
        .getByRole('dialog', { name: 'Edit link' })
        .getByRole('textbox', { name: 'Target' })
        .waitFor();
    },
  },
  'link-picker-web': {
    from: 'link-picker',
    act: async (page) => {
      await page.getByRole('dialog').getByRole('combobox').fill(LONG);
      await page.getByRole('textbox', { name: 'Text (optional)' }).waitFor();
    },
  },
};

const SHARED = [
  'today',
  'today-section-edit',
  'read-note',
  'read-journal',
  'read-person',
  'read-moc',
  'read-literature',
  'missing-link',
  'find',
  'find-results',
  'find-full-text',
  'edit',
  'link-picker',
  'create-sheet',
  'moc-picker',
  'delete-confirm',
  'new',
  'new-title',
  'settings',
  'settings-appearance',
  'settings-sidebar',
  'settings-sync',
  'tasks-agenda',
  'tasks-backlog',
  'tasks-done',
  'tasks-tag-sheet',
  // The conflict is made on the remote before these two, so they come last.
  'conflict-section',
  'merge-by-hand',
];

test('WebKit at 390px: fields are 16px or more and long text never widens the page', async () => {
  const sizes: string[] = [];
  const small: string[] = [];
  const stuck: string[] = [];
  const wide: string[] = [];
  const probed = new Set<string>();
  const slugs = [...SHARED.slice(0, -2), ...Object.keys(EXTRA), ...SHARED.slice(-2)];
  for (const slug of slugs) {
    if (slug === 'conflict-section') ctx.conflictId = await h.makeConflict();
    const extra = EXTRA[slug];
    const page = await open(extra?.from ?? slug);
    if (extra) {
      await extra.act(page);
      await settle(page);
    }
    const usual = await fields(page);
    for (const f of usual) sizes.push(`${slug}: ${f.name} = ${f.size}`);
    // Smaller than the default (a 16px root): still no field under 16px.
    for (const f of await fieldsAt(page, 14))
      if (f.size < 16) small.push(`${slug}: ${f.name} = ${f.size}`);
    // Twice the default: every field grows with it.
    const large = await fieldsAt(page, 32);
    large.forEach((f, i) => {
      if (f.size < 30) stuck.push(`${slug}: ${f.name} = ${f.size} (was ${usual[i]?.size})`);
    });
    const result = await widening(page);
    for (const tag of result.probed) probed.add(tag);
    if (result.wide.length) {
      const worst = Math.max(...result.wide.map((w) => parseInt(w.split(': ').pop() ?? '0', 10)));
      const some = result.wide.slice(0, 4).join('; ');
      wide.push(`${slug}: ${result.wide.length} texts, worst ${worst}px, e.g. ${some}`);
    }
    await page.context().close();
  }
  console.log(`fields:\n${[...new Set(sizes)].join('\n')}\nwide:\n${wide.join('\n') || 'none'}`);
  // The probes reached every kind of text, and the fields were there to measure.
  expect([...probed].sort()).toEqual(['[data-row-title]', 'a', 'h1', 'h2', 'h3', 'h4', 'li', 'p']);
  expect(sizes.length).toBeGreaterThan(10);
  expect.soft(sizes.filter((s) => Number(s.split(' = ').pop()) < 16)).toEqual([]);
  expect.soft(small).toEqual([]);
  expect.soft(stuck).toEqual([]);
  expect.soft(wide).toEqual([]);
});

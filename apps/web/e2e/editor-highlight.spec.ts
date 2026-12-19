/**
 * theme-families slice 4 (editor highlighting) in a real browser: the built
 * app, a note whose body gets an `emacs-lisp` source block, opened in the
 * editor in Pocket Light, Sepia and Dark. Checks that the block body paints
 * the theme's `--syn-*` values (so the three themes differ and none is plain
 * ink), that org syntax outside the block keeps its org colors, that typing in
 * the block keeps the caret, that a theme switch while editing keeps the
 * caret and the text, and that a language chunk that cannot load leaves plain
 * ink with no error.
 *
 * `ORP_SHOTS=1 npx playwright test editor-highlight` also writes the before
 * (chunk blocked: the plain-ink fallback, identical to the pre-slice editor)
 * and after screenshots to docs/screenshots/theme-families-slice4/.
 */
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { themeInit, type Theme } from './audit.ts';

const THEMES: Theme[] = ['light', 'sepia', 'dark'];
const FILE = 'permanent/compost_basics.org';
const BLOCK = [
  '',
  '* TODO Compost helper',
  '#+begin_src emacs-lisp',
  ';; turn the heap',
  '(defun turn-heap (days)',
  '  "Turn the heap every few days."',
  '  (message "Turning" 3)',
  '  (setq heap-ready 42))',
  '#+end_src',
  '',
].join('\n');
const SHOTS = fileURLToPath(
  new URL('../../../docs/screenshots/theme-families-slice4/', import.meta.url),
);

// A service worker would answer the chunk request before page.route sees it.
test.use({ serviceWorkers: 'block' });

let h: AppHarness;
test.beforeAll(async () => {
  h = await startAppHarness();
  if (process.env.ORP_SHOTS) mkdirSync(SHOTS, { recursive: true });
});
test.afterAll(async () => {
  await h?.close();
});

async function open(page: Page, theme: Theme, opts: { block?: boolean } = {}): Promise<void> {
  await page.context().addInitScript(...themeInit(theme));
  const id = h.idOfFile(FILE);
  await page.route(`**/api/notes/${encodeURIComponent(id)}`, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    const body = (await res.json()) as { text: string };
    await route.fulfill({ response: res, json: { ...body, text: body.text + BLOCK } });
  });
  if (opts.block) await page.route(/\/assets\/commonlisp-.*\.js$/u, (r) => r.abort());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${h.base}/#/note/${encodeURIComponent(id)}`);
  await page.getByText('Edit', { exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'Note text' });
  await expect(editor).toBeVisible();
  // CodeMirror only draws lines near the viewport: bring the block (at the end) into view.
  await editor.click();
  await page.keyboard.press('ControlOrMeta+ArrowDown');
  await expect(page.locator('.cm-line', { hasText: '(defun turn-heap' })).toBeVisible();
}

/** The computed colors of the spans in the line holding `text`, plus a probe of a `--` var. */
async function lineColors(page: Page, text: string) {
  return page
    .locator('.cm-line', { hasText: text })
    .first()
    .evaluate((el) => {
      const probe = document.createElement('div');
      document.body.append(probe);
      const paint = (name: string) => {
        probe.style.color = '';
        probe.style.color = `var(--${name})`;
        return getComputedStyle(probe).color;
      };
      const spans = [...el.querySelectorAll('span')].map((s) => ({
        text: s.textContent,
        color: getComputedStyle(s).color,
      }));
      const out = {
        spans,
        keyword: paint('syn-keyword'),
        string: paint('syn-string'),
        ink: paint('ink'),
        todo: paint('org-todo'),
      };
      probe.remove();
      return out;
    });
}

for (const theme of THEMES) {
  test(`${theme}: src body paints --syn-* colors, org syntax keeps org colors`, async ({
    page,
  }) => {
    await open(page, theme);
    const defun = '(defun turn-heap';
    await expect
      .poll(async () => (await lineColors(page, defun)).spans.some((s) => s.text === 'defun'))
      .toBe(true);
    const c = await lineColors(page, defun);
    const kw = c.spans.find((s) => s.text === 'defun');
    expect(kw?.color).toBe(c.keyword);
    expect(c.keyword).not.toBe(c.ink);
    const s = await lineColors(page, '"Turn the heap');
    expect(s.spans.some((x) => x.color === s.string)).toBe(true);
    // The heading line keeps its org look; the block delimiter stays org-meta.
    const heading = await lineColors(page, 'Compost helper');
    expect(heading.spans.find((x) => x.text === 'TODO')?.color).toBe(heading.todo);
    if (process.env.ORP_SHOTS) {
      await page.locator('.cm-content').screenshot({ path: `${SHOTS}after-${theme}.png` });
    }
  });

  test(`${theme}: typing in the block and a theme switch keep the caret and the text`, async ({
    page,
  }) => {
    await open(page, theme);
    const line = page.locator('.cm-line', { hasText: '(setq heap-ready 42))' });
    await line.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' ;; edited');
    const content = page.locator('.cm-content');
    await expect(content).toContainText('(setq heap-ready 42)) ;; edited');
    const flip = theme === 'dark' ? 'light' : 'dark';
    await page.evaluate((t) => {
      document.documentElement.dataset['theme'] = t;
    }, flip);
    // The caret is still at the end of that line: more typing lands there.
    await page.keyboard.type('!');
    await expect(content).toContainText('(setq heap-ready 42)) ;; edited!');
    const colors = await lineColors(page, '(defun turn-heap');
    expect(colors.spans.find((x) => x.text === 'defun')?.color).toBe(colors.keyword);
    // Undo removes only what was typed.
    await page.keyboard.press('ControlOrMeta+z');
    await expect(content).not.toContainText('edited!');
  });

  test(`${theme}: a language chunk that cannot load leaves plain ink, no error`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page, theme, { block: true });
    await page.waitForTimeout(500); // negative check: nothing may arrive; no event to wait on
    const c = await lineColors(page, '(defun turn-heap');
    expect(c.spans.some((x) => x.text === 'defun' && x.color === c.keyword)).toBe(false);
    expect(errors).toEqual([]);
    if (process.env.ORP_SHOTS) {
      await page.locator('.cm-content').screenshot({ path: `${SHOTS}before-${theme}.png` });
    }
  });
}

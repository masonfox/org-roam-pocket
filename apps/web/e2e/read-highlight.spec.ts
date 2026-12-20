/**
 * theme-families slice 3 (read-view highlighting) in a real browser: the built
 * app, a note whose body gets an `emacs-lisp` source block, in Pocket Light,
 * Sepia and Dark. Checks that each token span paints its theme's `--syn-*`
 * value (so the three themes differ and none is plain ink), that the text is
 * unchanged, that axe is clean, that a language chunk that cannot load leaves
 * plain ink with no error, and that the service worker precaches the chunks.
 *
 * `ORP_SHOTS=1 npx playwright test read-highlight` also writes the before
 * (chunk blocked: the plain-ink fallback, identical to the pre-slice render)
 * and after screenshots to docs/screenshots/theme-families-slice3/.
 */
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { axeProblems, settle, themeInit, type Theme } from './audit.ts';

const THEMES: Theme[] = ['light', 'sepia', 'dark'];
const FILE = 'permanent/compost_basics.org';
const BLOCK = [
  '',
  '* Compost helper',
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
  new URL('../../../docs/screenshots/theme-families-slice3/', import.meta.url),
);
/** class on the span -> the token whose value it must paint. */
const TOKENS = {
  'text-syn-keyword': 'syn-keyword',
  'text-syn-string': 'syn-string',
  'text-syn-number': 'syn-number',
  'text-syn-comment': 'syn-comment',
} as const;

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
  if (opts.block) await page.route(/\/assets\/(commonlisp|engine)-.*\.js$/u, (r) => r.abort());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${h.base}/#/note/${encodeURIComponent(id)}`);
  await expect(page.locator('pre[data-lang="emacs-lisp"]')).toBeVisible();
}

for (const theme of THEMES) {
  test(`${theme}: tokens paint their own --syn-* colors, text unchanged, axe clean`, async ({
    page,
  }) => {
    await open(page, theme);
    const code = page.locator('pre[data-lang="emacs-lisp"] code');
    const plain = await code.evaluate((el) => el.textContent);
    await expect(code.locator('span.text-syn-keyword').first()).toBeVisible();
    expect(await code.evaluate((el) => el.textContent)).toBe(plain);
    const seen = await code.evaluate(
      (el, tokens) => {
        const probe = document.createElement('div');
        document.body.append(probe);
        const paint = (name: string) => {
          probe.style.color = '';
          probe.style.color = `var(--${name})`;
          return getComputedStyle(probe).color;
        };
        const ink = getComputedStyle(el).color;
        const out: Record<string, { got: string[]; want: string }> = {};
        for (const [cls, token] of Object.entries(tokens)) {
          const spans = [...el.querySelectorAll(`span.${cls}`)];
          out[cls] = { got: spans.map((s) => getComputedStyle(s).color), want: paint(token) };
        }
        probe.remove();
        return { ink, out };
      },
      TOKENS as Record<string, string>,
    );
    for (const [cls, { got, want }] of Object.entries(seen.out)) {
      expect(got.length, `${theme} ${cls} spans`).toBeGreaterThan(0);
      for (const c of got) expect(c, `${theme} ${cls}`).toBe(want);
      expect(want, `${theme} ${cls} differs from ink`).not.toBe(seen.ink);
    }
    expect(
      await code
        .locator('span.text-syn-comment')
        .first()
        .evaluate((e) => getComputedStyle(e).fontStyle),
    ).toBe('italic');
    await settle(page);
    const { problems } = await axeProblems(page);
    expect(problems).toEqual([]);
    if (process.env.ORP_SHOTS) {
      await page
        .locator('pre[data-lang="emacs-lisp"]')
        .screenshot({ path: `${SHOTS}after-${theme}.png` });
    }
  });

  // No service worker here: once it claims the page (it precaches every chunk,
  // then `clients.claim()`), the lazy chunk request is answered from its cache
  // and `page.route` never sees it, so the abort below would race the claim
  // (t_147fb9fa). The page's own failed import is what this test is about.
  test.describe(`${theme} blocked chunk`, () => {
    test.use({ serviceWorkers: 'block' });
    test(`${theme}: a language chunk that cannot load leaves plain ink, no error`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await open(page, theme, { block: true });
      const code = page.locator('pre[data-lang="emacs-lisp"] code');
      await expect(code).toContainText('(defun turn-heap (days)');
      await page.waitForTimeout(500); // negative check: nothing may arrive; no event to wait on
      expect(await code.locator('span').count()).toBe(0);
      expect(errors).toEqual([]);
      if (process.env.ORP_SHOTS) {
        await page
          .locator('pre[data-lang="emacs-lisp"]')
          .screenshot({ path: `${SHOTS}before-${theme}.png` });
      }
    });
  });
}

test('the service worker precaches every language chunk', async ({ page }) => {
  await page.goto(`${h.base}/#/today`);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const cached = await page.evaluate(async () => {
    const out: string[] = [];
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) out.push(new URL(req.url).pathname);
    }
    return out;
  });
  for (const mode of ['commonlisp', 'scheme', 'clojure', 'shell', 'python', 'javascript']) {
    expect(
      cached.some((p) => new RegExp(`/assets/${mode}-[^/]+\\.js$`, 'u').test(p)),
      mode,
    ).toBe(true);
  }
  expect(cached.some((p) => /\/assets\/engine-[^/]+\.js$/u.test(p))).toBe(true);
});

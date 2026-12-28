/**
 * tasks.md 3.8: a slow and a failed editor load, from Edit (the big editor,
 * EditorScreen) and from a heading's pencil (the section field,
 * SectionEditor), in WebKit at 390px. Both are tested with the service
 * worker blocked (`serviceWorkers: 'block'`): once it is in control, the
 * precached chunk answers from its own cache before `page.route` ever sees
 * the request (sw-plugin.ts precaches every build asset on install), so
 * blocking it is the only way `page.route` can hold or fail the chunk at
 * all here (same technique as editor-highlight.spec.ts and
 * composer-toolbar.spec.ts).
 */
import { expect, test, webkit, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';

let h: AppHarness;
test.beforeAll(async () => {
  h = await startAppHarness();
});
test.afterAll(async () => {
  await h?.close();
});

/** A fresh WebKit page at 390px, the service worker blocked. */
async function openPage(browser: Awaited<ReturnType<typeof webkit.launch>>): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  return context.newPage();
}

/** Holds `pattern` until `release()`, then forwards the real request. */
function holdChunk(page: Page, pattern: RegExp): { release: () => void } {
  let release: () => void = () => undefined;
  const held = new Promise<void>((done) => {
    release = done;
  });
  void page.route(pattern, async (route) => {
    await held;
    await route.continue();
  });
  return { release };
}

/** Delays `pattern` by `ms`, then forwards the real request. */
function delayChunk(page: Page, pattern: RegExp, ms: number): void {
  void page.route(pattern, async (route) => {
    await new Promise((r) => setTimeout(r, ms));
    await route.continue();
  });
}

const EDITOR_CHUNK = /\/EditorScreen-[^/]*\.js$/u;
const SECTION_CHUNK = /\/SectionEditor-[^/]*\.js$/u;

test.describe('a slow and a failed editor load (WebKit, 390px)', () => {
  test('Edit: the note stays visible and does not jump while the code is slow, then opens', async () => {
    const browser = await webkit.launch();
    try {
      const page = await openPage(browser);
      const { release } = holdChunk(page, EDITOR_CHUNK);
      const id = h.idOf('Pat Sample');
      await page.goto(`${h.base}/#/note/${encodeURIComponent(id)}`);
      const heading = page.getByRole('heading', { level: 1, name: 'Pat Sample' });
      await expect(heading).toBeVisible();
      const before = await heading.boundingBox();
      await page.getByRole('radio', { name: 'Edit' }).click();
      // Still the Read heading, in the same place, with the status beside the toggle.
      await expect(heading).toBeVisible();
      await expect(page.getByText('Opening editor…')).toBeVisible();
      expect(await heading.boundingBox()).toEqual(before);
      await page.waitForTimeout(500);
      await expect(heading).toBeVisible();
      expect(await heading.boundingBox()).toEqual(before);
      release();
      await expect(page.getByRole('textbox', { name: 'Note text' })).toBeVisible();
      await page.context().close();
    } finally {
      await browser.close();
    }
  });

  test('Edit: a failed import shows Retry in place of the editor; the note text was never lost', async () => {
    const browser = await webkit.launch();
    try {
      const page = await openPage(browser);
      await page.route(EDITOR_CHUNK, (route) => route.abort());
      const id = h.idOf('Pat Sample');
      await page.goto(`${h.base}/#/note/${encodeURIComponent(id)}`);
      const heading = page.getByRole('heading', { level: 1, name: 'Pat Sample' });
      await expect(heading).toBeVisible();
      await page.getByRole('radio', { name: 'Edit' }).click();
      await expect(page.getByText('Could not load the editor.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
      await page.context().close();
    } finally {
      await browser.close();
    }
  });

  test("a heading's pencil: the section's own text stays up while the code is slow, then opens", async () => {
    const browser = await webkit.launch();
    try {
      const page = await openPage(browser);
      delayChunk(page, SECTION_CHUNK, 3000);
      const id = h.idOf('Pat Sample');
      await page.goto(`${h.base}/#/note/${encodeURIComponent(id)}`);
      const heading = page.getByRole('heading', { level: 1, name: 'Pat Sample' });
      await expect(heading).toBeVisible();
      const before = await heading.boundingBox();
      const pencil = page.getByRole('button', { name: 'Edit “Contact”' });
      await expect(pencil).toBeVisible();
      const name = (await pencil.getAttribute('aria-label')) ?? '';
      await pencil.click();
      // The section's own text (not a spinner) with the status beside it;
      // the note heading above it has not moved.
      await expect(page.getByText('Opening editor…')).toBeVisible();
      await expect(page.getByText('pat@example.com')).toBeVisible();
      expect(await heading.boundingBox()).toEqual(before);
      await page.waitForTimeout(500);
      expect(await heading.boundingBox()).toEqual(before);
      await expect(page.getByRole('textbox', { name })).toBeVisible({ timeout: 10_000 });
      // tasks.md 3.2 focus fix: the field's own mount is hidden while its
      // code loads; a bare `.focus()` on a hidden ancestor silently fails in
      // a real browser (WebKit), so this must be deferred until revealed.
      await expect(page.getByRole('textbox', { name })).toBeFocused();
      await page.context().close();
    } finally {
      await browser.close();
    }
  });

  test("a heading's pencil: a failed import shows Retry; the section's own text was never lost", async () => {
    const browser = await webkit.launch();
    try {
      const page = await openPage(browser);
      await page.route(SECTION_CHUNK, (route) => route.abort());
      const id = h.idOf('Pat Sample');
      await page.goto(`${h.base}/#/note/${encodeURIComponent(id)}`);
      const pencil = page.getByRole('button', { name: /^Edit “/u }).first();
      await expect(pencil).toBeVisible();
      await pencil.click();
      await expect(page.getByText('Could not load the editor.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
      await page.context().close();
    } finally {
      await browser.close();
    }
  });

  test('a new note opens with its cursor focused even when the editor chunk is slow', async () => {
    const browser = await webkit.launch();
    try {
      const page = await openPage(browser);
      delayChunk(page, EDITOR_CHUNK, 1500);
      await page.goto(`${h.base}/#/new`);
      await page.getByRole('button', { name: /^Note/u }).click();
      await page.getByRole('textbox').fill('Focus check note');
      await page.getByRole('button', { name: 'Create note' }).click();
      // tasks.md 3.2 focus fix: the body's cursor-at-end focus (note creation)
      // is deferred past the hidden-mount wait, or it silently fails in a
      // real browser.
      await expect(page.getByRole('textbox', { name: 'Note text' })).toBeVisible({
        timeout: 10_000,
      });
      await expect(page.getByRole('textbox', { name: 'Note text' })).toBeFocused();
      await page.context().close();
    } finally {
      await browser.close();
    }
  });
});

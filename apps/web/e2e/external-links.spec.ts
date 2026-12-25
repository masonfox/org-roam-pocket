/**
 * add-external-links-to-picker: the link action in a real browser against the
 * real API and a temporary git remote. Insert (select a word, Mod-k, paste a
 * URL, Enter; a pasted URL with and without text; the ID-line refusal),
 * edit (an existing external link: save, retarget to a note, remove, cancel),
 * and the note-insert regression, on a phone (390) and a desktop (1280). The
 * URLs are invented. Each test gets its own app and remote: the editor
 * autosaves, so a shared remote would make one test's save a conflict in the next.
 */
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { axeProblems, settle } from './audit.ts';

const PLAIN = 'permanent/compost_basics.org';
const GUIDE = '[[https://compost.example.com/guide][an invented guide]]';
const URL_A = 'https://stables.example.invalid/features';

let h: AppHarness;
let contexts: BrowserContext[] = [];
test.beforeEach(async () => {
  h = await startAppHarness();
});
test.afterEach(async () => {
  await Promise.all(contexts.map((c) => c.close()));
  contexts = [];
  await h?.close();
});

async function open(browser: Browser, width: number): Promise<Page> {
  const touch = width === 390;
  const context = await browser.newContext({
    // Tall enough on a phone for CodeMirror to render the whole note at the
    // 16px touch size: `docText` reads the rendered lines.
    viewport: { width, height: touch ? 1200 : 800 },
    ...(touch ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: 'reduce',
  });
  contexts.push(context);
  const page = await context.newPage();
  await page.goto(`${h.base}/#/note/${encodeURIComponent(h.idOfFile(PLAIN))}`);
  await page.locator('[data-note-body]').waitFor();
  await page.getByRole('radio', { name: 'Edit' }).click();
  await page.getByRole('textbox', { name: 'Note text' }).waitFor();
  await settle(page);
  return page;
}

/** The editor's text, line by line. */
const docText = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('.cm-content .cm-line'))
      .map((l) => l.textContent ?? '')
      .join('\n'),
  );

/**
 * Where the middle of `text` is on screen (the first line that holds it,
 * scrolled into view: on a phone the note is taller than the screen).
 */
async function centreOf(page: Page, text: string): Promise<{ x: number; y: number }> {
  const line = page.locator('.cm-content .cm-line').filter({ hasText: text }).first();
  await line.scrollIntoViewIfNeeded();
  const box = await line.evaluate((el, w) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = (n.textContent ?? '').indexOf(w);
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + w.length);
      const b = r.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }
    return null;
  }, text);
  if (!box) throw new Error(`no text “${text}” in the editor`);
  return box;
}

/** Selects `word` (the first one in the text) with a double click, as a thumb does. */
async function selectWord(page: Page, word: string): Promise<void> {
  const { x, y } = await centreOf(page, word);
  await page.mouse.dblclick(x, y);
}

/** Puts the cursor inside `text` (the middle of its first occurrence). */
async function clickInside(page: Page, text: string): Promise<void> {
  const { x, y } = await centreOf(page, text);
  await page.mouse.click(x, y);
}

/**
 * Delivers a paste of `text` to `field`, as a browser does: the paste event
 * first, and when nothing cancelled it the text is typed in at the selection
 * (the browser's default action; a script cannot trigger the real one).
 */
async function paste(field: ReturnType<Page['getByRole']>, text: string): Promise<void> {
  await field.evaluate((el, t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    const event = new ClipboardEvent('paste', {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    });
    el.dispatchEvent(event);
    if (!event.defaultPrevented) {
      (el as HTMLElement).focus();
      document.execCommand('insertText', false, t);
    }
  }, text);
}

const modK = (page: Page) => page.keyboard.press('ControlOrMeta+k');
const insertDialog = (page: Page) => page.getByRole('dialog', { name: 'Insert link' });
const editDialog = (page: Page) => page.getByRole('dialog', { name: 'Edit link' });
const searchField = (page: Page) =>
  insertDialog(page).getByRole('combobox', { name: 'Search titles and aliases' });

for (const width of [390, 1280] as const) {
  const device = width === 390 ? 'phone' : 'desktop';

  test(`insert, ${device}: select a word, Mod-k, paste a URL, Enter gives [[url][word]] and no Text field`, async ({
    browser,
  }) => {
    const page = await open(browser, width);
    const before = await docText(page);
    await selectWord(page, 'sponge');
    await modK(page);
    await expect(insertDialog(page)).toBeVisible();
    await expect(searchField(page)).toHaveValue('sponge');
    await expect(searchField(page)).toHaveAttribute('placeholder', 'Search notes or paste a link');
    await paste(searchField(page), URL_A);
    await expect(searchField(page)).toHaveValue(URL_A);
    // The Web link row is first and highlighted; the selection supplies the text.
    const row = insertDialog(page).locator('[data-web-link-row]');
    await expect(row).toHaveAttribute('aria-selected', 'true');
    await expect(insertDialog(page).getByRole('textbox', { name: 'Text (optional)' })).toHaveCount(
      0,
    );
    await page.keyboard.press('Enter');
    await expect(insertDialog(page)).toHaveCount(0);
    expect(await docText(page)).toBe(before.replace('sponge', `[[${URL_A}][sponge]]`));
  });

  test(`insert, ${device}: paste a URL with no selection, add text, Enter gives [[url][text]]; without text [[url]]`, async ({
    browser,
  }) => {
    const page = await open(browser, width);
    const before = await docText(page);
    await clickInside(page, 'Missing link to');
    await page.keyboard.press('ControlOrMeta+End');
    await modK(page);
    await expect(insertDialog(page)).toBeVisible();
    await paste(searchField(page), URL_A);
    const text = insertDialog(page).getByRole('textbox', { name: 'Text (optional)' });
    await expect(text).toBeVisible();
    await text.fill('Stables');
    await page.keyboard.press('Enter');
    await expect(insertDialog(page)).toHaveCount(0);
    const after = await docText(page);
    expect(after).toBe(`${before}[[${URL_A}][Stables]]`);
    // Once more, without text.
    await modK(page);
    await paste(searchField(page), URL_A);
    await searchField(page).press('Enter');
    await expect(insertDialog(page)).toHaveCount(0);
    expect(await docText(page)).toBe(`${before}[[${URL_A}][Stables]][[${URL_A}]]`);
  });

  test(`insert, ${device}: the picker with a long URL stays inside the screen and passes axe`, async ({
    browser,
  }) => {
    const page = await open(browser, width);
    await clickInside(page, 'Missing link to');
    await modK(page);
    const long = `https://stables.example.invalid/${'segment-'.repeat(60)}end`;
    await paste(searchField(page), long);
    const row = insertDialog(page).locator('[data-web-link-row]');
    await expect(row).toBeVisible();
    const fits = await insertDialog(page).evaluate((d) => {
      const vw = document.documentElement.clientWidth;
      const box = d.getBoundingClientRect();
      const url = d.querySelector('[data-web-link-url]') as HTMLElement;
      const u = url.getBoundingClientRect();
      return {
        dialogInside: box.left >= -1 && box.right <= vw + 1,
        urlInside: u.left >= box.left - 1 && u.right <= box.right + 1,
        scrolls: d.scrollWidth > d.clientWidth + 1,
        // A wrapped URL is more than one line tall.
        lines: Math.round(u.height / parseFloat(getComputedStyle(url).lineHeight)),
      };
    });
    expect(fits.dialogInside).toBe(true);
    expect(fits.urlInside).toBe(true);
    expect(fits.scrolls).toBe(false);
    expect(fits.lines).toBeGreaterThan(1);
    const { problems } = await axeProblems(page);
    expect(problems).toEqual([]);
  });

  test(`insert, ${device}: the ID line refuses a web link, shows why and changes nothing`, async ({
    browser,
  }) => {
    const page = await open(browser, width);
    const before = await docText(page);
    await clickInside(page, ':ID:');
    await modK(page);
    await paste(searchField(page), URL_A);
    await page.keyboard.press('Enter');
    await expect(insertDialog(page)).toHaveCount(0);
    await expect(page.getByText("Links can't go in the ID line")).toBeVisible();
    expect(await docText(page)).toBe(before);
  });

  test(`insert, ${device}: a note is still inserted by title, with no Web link row (regression)`, async ({
    browser,
  }) => {
    const page = await open(browser, width);
    const before = await docText(page);
    await clickInside(page, 'Missing link to');
    await page.keyboard.press('ControlOrMeta+End');
    await modK(page);
    await searchField(page).fill('Pat Sample');
    await expect(insertDialog(page).locator('[data-web-link-row]')).toHaveCount(0);
    await expect(insertDialog(page).getByRole('option').first()).toContainText('Pat Sample');
    await page.keyboard.press('Enter');
    await expect(insertDialog(page)).toHaveCount(0);
    const after = await docText(page);
    const link = `[[id:${h.idOf('Pat Sample')}][Pat Sample]]`;
    // Written at the end of the text, where the cursor was, and nowhere else.
    expect(after).toBe(`${before}${link}`);
  });

  test(`edit, ${device}: Mod-k inside an external link opens Edit link; Save changes only that link`, async ({
    browser,
  }) => {
    const page = await open(browser, width);
    const before = await docText(page);
    await clickInside(page, 'invented guide');
    await modK(page);
    const dialog = editDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: 'Target' })).toHaveValue(
      'https://compost.example.com/guide',
    );
    await expect(dialog.getByRole('textbox', { name: 'Text' })).toHaveValue('an invented guide');
    await dialog
      .getByRole('textbox', { name: 'Target' })
      .fill('https://compost.example.com/pricing');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await docText(page)).toBe(
      before.replace(GUIDE, '[[https://compost.example.com/pricing][an invented guide]]'),
    );
  });

  test(`edit, ${device}: Link to a note instead keeps the text; Remove keeps the description; Cancel changes nothing`, async ({
    browser,
  }) => {
    const page = await open(browser, width);
    const before = await docText(page);
    // Retarget to a note.
    await clickInside(page, 'invented guide');
    await modK(page);
    await editDialog(page).getByRole('button', { name: 'Link to a note instead' }).click();
    await editDialog(page).getByRole('combobox').fill('Pat Sample');
    await page.keyboard.press('Enter');
    await expect(editDialog(page)).toHaveCount(0);
    const retargeted = before.replace(GUIDE, `[[id:${h.idOf('Pat Sample')}][an invented guide]]`);
    expect(await docText(page)).toBe(retargeted);
    // The retargeted link edits as a note: its target is shown as the title.
    await clickInside(page, 'invented guide');
    await modK(page);
    await expect(editDialog(page).getByRole('textbox', { name: 'Target' })).toHaveValue(
      'Pat Sample',
    );
    // Cancel changes nothing.
    await editDialog(page).getByRole('textbox', { name: 'Text' }).fill('something else');
    await editDialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(editDialog(page)).toHaveCount(0);
    expect(await docText(page)).toBe(retargeted);
    // Remove keeps the description as plain text.
    await clickInside(page, 'invented guide');
    await modK(page);
    await editDialog(page).getByRole('button', { name: 'Remove' }).click();
    await expect(editDialog(page)).toHaveCount(0);
    expect(await docText(page)).toBe(before.replace(GUIDE, 'an invented guide'));
  });

  test(`edit, ${device}: a long target stays inside the Edit link sheet and the sheet passes axe`, async ({
    browser,
  }) => {
    const page = await open(browser, width);
    await clickInside(page, 'invented guide');
    await modK(page);
    const dialog = editDialog(page);
    const long = `https://stables.example.invalid/${'segment-'.repeat(60)}end`;
    await dialog.getByRole('textbox', { name: 'Target' }).fill(long);
    const inside = await dialog.evaluate((d) => {
      const vw = document.documentElement.clientWidth;
      const box = d.getBoundingClientRect();
      return box.left >= -1 && box.right <= vw + 1 && d.scrollWidth <= d.clientWidth + 1;
    });
    expect(inside).toBe(true);
    const { problems } = await axeProblems(page);
    expect(problems).toEqual([]);
  });
}

test('the link works with no connection: a pasted URL is inserted with the network off', async ({
  browser,
}) => {
  const page = await open(browser, 1280);
  const before = await docText(page);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.context().setOffline(true);
  await clickInside(page, 'Missing link to');
  await page.keyboard.press('ControlOrMeta+End');
  await modK(page);
  await expect(insertDialog(page)).toBeVisible();
  await paste(searchField(page), URL_A);
  await page.keyboard.press('Enter');
  await expect(insertDialog(page)).toHaveCount(0);
  expect(await docText(page)).toBe(`${before}[[${URL_A}]]`);
  // Nothing was fetched for the URL: no request mentions it.
  expect(requests.filter((u) => u.includes('stables.example.invalid'))).toEqual([]);
});

test('an inserted web link and an edited one are saved to the remote file on Done', async ({
  browser,
}) => {
  const page = await open(browser, 1280);
  const before = h.blob(PLAIN);
  expect(before).toContain(GUIDE);
  await selectWord(page, 'sponge');
  await modK(page);
  await paste(searchField(page), URL_A);
  await page.keyboard.press('Enter');
  await expect(insertDialog(page)).toHaveCount(0);
  await clickInside(page, 'invented guide');
  await modK(page);
  await editDialog(page)
    .getByRole('textbox', { name: 'Target' })
    .fill('https://compost.example.com/new');
  await editDialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(editDialog(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect
    .poll(() => h.blob(PLAIN), { timeout: 60_000 })
    .toBe(
      (before as string)
        .replace('sponge', `[[${URL_A}][sponge]]`)
        .replace(GUIDE, '[[https://compost.example.com/new][an invented guide]]'),
    );
});

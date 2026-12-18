/**
 * The template chooser, New person, the conflict view and Edit (conformance
 * batch B5) in a real browser: COMPUTED styles and boxes on the built app,
 * one test per finding (C34, C35, C32, then C36, which puts a conflict on
 * the remote, so it runs last). The conflict actions themselves are covered
 * by the batch 10 and 13 tests (sync-flow, smoke, a11y).
 */
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { startAppHarness, type AppHarness } from './app-harness.ts';
import { HEIGHTS, settle, textAt200, themeInit, type Theme } from './audit.ts';
import { CLOCK, type Ctx } from './screens.ts';

let h: AppHarness;
let ctx: Ctx;

test.beforeAll(async () => {
  h = await startAppHarness();
  ctx = { h, conflictId: '' };
});
test.afterAll(async () => {
  await h?.close();
});

/** A new page (phone-sized unless `width`) at `hash`. Close its context after. */
async function open(browser: Browser, hash: string, width = 390, theme: Theme = 'light') {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 800 },
    reducedMotion: 'reduce',
  });
  await context.clock.setFixedTime(CLOCK);
  await context.addInitScript(...themeInit(theme));
  const page = await context.newPage();
  await page.goto(`${h.base}/${hash}`);
  return page;
}

/** A CSS value as the browser computes it, through a probe element. */
async function computed(page: Page, prop: string, value: string): Promise<string> {
  return page.evaluate(
    ([p, v]) => {
      const probe = document.createElement('div');
      probe.style.setProperty(p as string, v as string);
      document.body.append(probe);
      const out = getComputedStyle(probe).getPropertyValue(p as string);
      probe.remove();
      return out;
    },
    [prop, value] as const,
  );
}
const color = (page: Page, name: string) => computed(page, 'color', `var(${name})`);
const radius = (page: Page, name: string) =>
  computed(page, 'border-top-left-radius', `var(${name})`);

const style = (l: Locator, prop: string, pseudo?: string) =>
  l.evaluate((el, [p, ps]) => getComputedStyle(el, ps ?? null).getPropertyValue(p as string), [
    prop,
    pseudo,
  ] as const);

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('not visible');
  return b;
};

/** Font family (first name), size in px and weight. */
async function font(l: Locator): Promise<{ family: string; size: number; weight: string }> {
  return {
    family: ((await style(l, 'font-family')).split(',')[0] ?? '').replace(/"/gu, '').trim(),
    size: parseFloat(await style(l, 'font-size')),
    weight: await style(l, 'font-weight'),
  };
}

/**
 * An edge-to-edge band cancels main's own side padding exactly and pads its
 * content back by the same amount, so it meets both edges whatever the
 * safe-area insets (review correctness-1).
 */
async function expectCancelsMainPadding(page: Page, l: Locator, what: string) {
  const main = page.locator('main');
  for (const side of ['left', 'right']) {
    const pad = await style(main, `padding-${side}`);
    expect(await style(l, `margin-${side}`), `${what} margin-${side}`).toBe(`-${pad}`);
    expect(await style(l, `padding-${side}`), `${what} padding-${side}`).toBe(pad);
  }
}

/** Side safe-area insets as on a notched phone held sideways (headless has none). */
async function sideInsets(page: Page, px: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: px, right: px } });
  await expect(page.locator('main')).toHaveCSS('padding-left', `${px}px`);
}

async function expectBorder(page: Page, l: Locator) {
  const border = await color(page, '--border');
  for (const side of ['top', 'right', 'bottom', 'left']) {
    expect(await style(l, `border-${side}-width`), side).toBe('1px');
    expect(await style(l, `border-${side}-style`), side).toBe('solid');
    expect(await style(l, `border-${side}-color`), side).toBe(border);
  }
}

test('C34: New is the NEW NOTE eyebrow, "Choose a template" in Literata 26/600, then four raised bordered cards in the template order', async ({
  browser,
}) => {
  for (const theme of ['light', 'dark', 'sepia'] as const) {
    const page = await open(browser, '#/new', 390, theme);
    const main = page.locator('#main');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('New note');
    expect(await style(main.getByRole('heading', { level: 1 }), 'text-transform')).toBe(
      'uppercase',
    );
    const title = main.getByRole('heading', { level: 2, name: 'Choose a template' });
    await expect(title).toBeVisible();
    expect(await font(title)).toEqual({ family: 'Literata', size: 26, weight: '600' });
    // The old prose and section label are gone.
    await expect(main.getByText('Pick a template.')).toHaveCount(0);
    await expect(main.getByRole('heading', { name: 'Templates' })).toHaveCount(0);

    const cards = page.getByRole('list', { name: 'Templates' }).getByRole('button');
    await expect(cards).toHaveCount(4);
    const names = await cards.evaluateAll((els) =>
      els.map((el) => el.querySelector('[data-card-title]')?.textContent),
    );
    expect(names).toEqual(['Note', 'Literature', 'Map of content', 'Person']);
    const raised = await color(page, '--raised');
    const lg = await radius(page, '--radius-lg');
    for (let i = 0; i < 4; i++) {
      const card = cards.nth(i);
      // Named by its visible text, the template first.
      await expect(card).toHaveAccessibleName(
        `${names[i]} ${await card.locator('[data-card-detail]').textContent()} ${await card.locator('[data-card-meta]').textContent()}`,
      );
      expect(await style(card, 'background-color'), theme).toBe(raised);
      await expectBorder(page, card);
      expect(await style(card, 'border-top-left-radius')).toBe(lg);
      for (const side of ['top', 'right', 'bottom', 'left']) {
        expect(await style(card, `padding-${side}`)).toBe('20px');
      }
      expect(await font(card.locator('[data-card-title]'))).toEqual({
        family: 'Literata',
        size: 20,
        weight: '600',
      });
      const detail = await font(card.locator('[data-card-detail]'));
      expect([detail.family, detail.size]).toEqual(['Inter', 15]);
      const meta = card.locator('[data-card-meta]');
      const m = await font(meta);
      expect(m.family).toBe('IBM Plex Mono');
      expect(m.size).toBeGreaterThanOrEqual(11);
      expect(m.size).toBeLessThanOrEqual(13);
      // `folder/ · :tag:`, or the folder alone for a template with no file tag.
      await expect(meta).toHaveText(/^[a-z]+\/( · :[a-z]+:)?$/u);
    }
    await expect(cards.nth(3).locator('[data-card-meta]')).toHaveText('people/ · :person:');
    await expect(cards.nth(0).locator('[data-card-meta]')).toHaveText('permanent/');
    await page.context().close();
  }

  // Still buttons: Enter on a focused card opens its title step.
  const page = await open(browser, '#/new');
  const person = page.getByRole('button', { name: /^Person /u });
  await person.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/new\/person$/u);
  await page.context().close();
});

test('C35: New person: muted back link, "New person", a sentence-case Name field, a Parent MOC row, Will write from the start and a full-width Create note pill', async ({
  browser,
}) => {
  for (const theme of ['light', 'dark', 'sepia'] as const) {
    const page = await open(browser, '#/new/person', 390, theme);
    const step = page.locator('[data-title-step]');
    await step.waitFor();
    const back = step.getByRole('button', { name: 'Templates' });
    expect(await style(back, 'color'), theme).toBe(await color(page, '--muted'));
    expect(await style(back, 'color')).not.toBe(await color(page, '--accent'));
    const title = step.getByRole('heading', { level: 2, name: 'New person' });
    expect(await font(title)).toEqual({ family: 'Literata', size: 26, weight: '600' });

    const field = page.getByLabel('Name', { exact: true });
    await expect(field).toBeVisible();
    const label = step.locator('label');
    await expect(label).toHaveText('Name');
    expect(await style(label, 'text-transform')).toBe('none');
    expect(await field.getAttribute('placeholder')).toBeTruthy();

    const row = step.getByRole('button', { name: /Choose a parent MOC/u });
    await expect(row).toContainText('Parent MOC');
    await expect(row).toContainText('None');
    expect(await style(row, 'background-color'), theme).toBe(await color(page, '--raised'));
    await expectBorder(page, row);

    // "Will write" before any name: placeholders for the name, the ID's own words.
    const preview = step.getByRole('region', { name: 'Will write' });
    await expect(preview).toBeVisible();
    const block = preview.locator('[data-preview]');
    expect(await style(block, 'background-color'), theme).toBe(await color(page, '--sunken'));
    expect((await font(block.locator('[data-preview-text]'))).family).toBe('IBM Plex Mono');
    await expect(block.locator('[data-preview-path]')).toHaveText('people/‹name›.org');
    await expect(block.locator('[data-preview-text]')).toContainText('#+title: ‹name›');
    await expect(block.locator('[data-preview-text]')).toContainText('(new ID on create)');
    await expect(block.locator('[data-preview-text]')).toContainText('#+created: [2026-12-14 Mon]');

    const create = step.getByRole('button', { name: 'Create note', exact: true });
    await expect(create).toBeDisabled();
    const cb = await box(create);
    const sb = await box(step);
    expect(Math.abs(cb.width - sb.width)).toBeLessThanOrEqual(1);
    expect(Math.round(cb.height)).toBe(48);
    expect(await style(create, 'border-top-left-radius')).toBe(await radius(page, '--radius-pill'));
    expect(await style(create, 'background-color')).toBe(await color(page, '--accent'));

    await field.fill('Robin Sample');
    await expect(create).toBeEnabled();
    await expect(block.locator('[data-preview-path]')).toHaveText('people/robin_sample.org');
    await expect(block.locator('[data-preview-text]')).toContainText('#+title: Robin Sample');
    await page.context().close();
  }

  // The parent row keeps the batch 12 picker: choosing one names it in the row.
  const page = await open(browser, '#/new/person?title=Robin+Sample');
  await page.getByRole('button', { name: /Choose a parent MOC/u }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('option').first().click();
  const row = page.locator('[data-parent-row]');
  await expect(row.locator('[data-parent-chosen]')).not.toHaveText('');
  await expect(row).toHaveAccessibleName(/^Parent MOC .+ Change$/u);
  await expect(page.getByRole('button', { name: 'Remove' })).toBeVisible();
  await expect(page.locator('[data-preview-text]')).toContainText('#+parent: [[id:');
  await page.context().close();
});

test('C32: Edit hides the read header and shows the title as a muted Literata sub-header over a raised editor; Read is unchanged', async ({
  browser,
}) => {
  const hash = `#/note/${encodeURIComponent(h.idOf('Compost basics'))}`;
  for (const theme of ['light', 'dark', 'sepia'] as const) {
    const page = await open(browser, hash, 390, theme);
    const header = page.locator('[data-note-header]');
    // Read: the type label, the display title, the meta line and the tag chips.
    await expect(page.getByRole('heading', { level: 1, name: 'Compost basics' })).toBeVisible();
    expect(await font(page.getByRole('heading', { level: 1 }))).toEqual({
      family: 'Literata',
      size: 26,
      weight: '600',
    });
    await expect(header.locator('[data-type-label]')).toBeVisible();
    await expect(header.locator('[data-note-meta]')).toBeVisible();
    await expect(header.getByRole('list', { name: 'Tags' })).toBeVisible();

    await page.getByRole('radio', { name: 'Edit' }).click();
    await page.getByRole('textbox', { name: 'Note text' }).waitFor();
    // Edit: the row stays, the read header goes.
    await expect(header.getByRole('group', { name: 'Note mode' })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Done' })).toBeVisible();
    await expect(header.locator('[data-type-label]')).toHaveCount(0);
    await expect(header.locator('[data-note-meta]')).toHaveCount(0);
    await expect(header.getByRole('list', { name: 'Tags' })).toHaveCount(0);
    const sub = header.getByRole('heading', { level: 1, name: 'Compost basics' });
    await expect(sub).toHaveAttribute('data-edit-title');
    const f = await font(sub);
    expect(f.family).toBe('Literata');
    expect(f.size).toBeLessThan(26);
    expect(await style(sub, 'color'), theme).toBe(await color(page, '--muted'));
    // The text on the raised surface, the raw tags in it.
    const editor = page.locator('[data-editor]');
    expect(await style(editor, 'background-color'), theme).toBe(await color(page, '--raised'));
    await expect(editor.locator('.cm-content')).toContainText('#+filetags: :garden:soil:');
    // Edge to edge on a phone.
    const eb = await box(editor);
    expect(Math.round(eb.x)).toBe(0);
    expect(Math.round(eb.width)).toBe(390);
    await expectCancelsMainPadding(page, editor, 'editor');
    if (theme === 'light') {
      // Still edge to edge with side insets wider than the page padding.
      await sideInsets(page, 47);
      await expectCancelsMainPadding(page, editor, 'editor, insets');
      const ib = await box(editor);
      expect(Math.round(ib.x)).toBe(0);
      expect(Math.round(ib.width)).toBe(390);
    }
    // Back to Read: the read header returns.
    await page.getByRole('radio', { name: 'Read' }).click();
    await expect(header.locator('[data-type-label]')).toBeVisible();
    await page.context().close();
  }
});

test('C36: conflict view: "‹ <note>" back, a Literata 26/600 headline, side card header rows, a "+" gutter on tinted changed lines, Keep mine first and primary in the dock', async ({
  browser,
}) => {
  ctx.conflictId = await h.makeConflict();
  const note = `#/note/${encodeURIComponent(h.idOfFile('permanent/raised_beds.org'))}`;
  for (const theme of ['light', 'dark', 'sepia'] as const) {
    const page = await open(browser, note, 390, theme);
    await page.getByRole('heading', { level: 1, name: 'Raised bed layout' }).waitFor();
    // Opened from the note (as its editor and status lead here): Back names it.
    await page.evaluate((id) => {
      window.location.hash = `#/conflict/${id}`;
    }, ctx.conflictId);
    const keepMine = page.getByRole('button', { name: 'Keep mine' });
    await keepMine.waitFor();
    await settle(page);
    const back = page.locator('[data-back-link]');
    await expect(back).toHaveText('Raised bed layout');
    expect(await style(back, 'color'), theme).toBe(await color(page, '--muted'));

    const headline = page.getByRole('heading', { level: 1 });
    await expect(headline).toHaveText(/^This note changed in .+ while you were editing$/u);
    expect(await font(headline)).toEqual({ family: 'Literata', size: 26, weight: '600' });
    const explanation = page.locator('[data-explanation]');
    expect((await font(explanation)).family).toBe('Literata');
    expect(await style(explanation, 'color')).toBe(await color(page, '--muted'));
    await expect(explanation).toContainText('Raised bed layout');

    // Each side: a header row, label (Inter 15/600) left and time right.
    const sides = page.locator('[data-side]');
    await expect(sides).toHaveCount(2);
    const theirs = sides.nth(1);
    const label = theirs.getByRole('heading', { level: 2 });
    await expect(label).toHaveText(/^Emacs · /u);
    expect(await font(label)).toEqual({ family: 'Inter', size: 15, weight: '600' });
    const time = theirs.locator('[data-side-time]');
    await expect(time).toHaveText(/^pushed (\w{3} \d+, )?\d{1,2}:\d\d$/u);
    const lb = await box(label);
    const tb = await box(time);
    expect(tb.x).toBeGreaterThan(lb.x + lb.width);
    expect(Math.abs(tb.y + tb.height / 2 - (lb.y + lb.height / 2))).toBeLessThan(6);

    // Changed lines: "+" in the gutter on the accent tint; context lines plain.
    const changed = theirs.locator('[data-diff-line="changed"]');
    await expect(changed.first()).toBeVisible();
    await expect(changed.first().locator('[data-gutter]')).toHaveText('+');
    const tint = await computed(
      page,
      'background-color',
      'color-mix(in oklab, var(--accent) 12%, transparent)',
    );
    expect(await style(changed.first(), 'background-color'), theme).toBe(tint);
    expect(await style(changed.first().locator('[data-gutter]'), 'color')).toBe(
      await color(page, '--accent'),
    );

    // The dock: Keep mine first, full width, 48px, accent pill; then the secondary pills.
    const dock = page.locator('[data-action-dock]');
    const buttons = dock.getByRole('button');
    await expect(buttons).toHaveText(['Keep mine', 'Merge by hand', /^Keep Emacs · /u]);
    expect(await style(keepMine, 'background-color')).toBe(await color(page, '--accent'));
    expect(await style(keepMine, 'border-top-left-radius')).toBe(
      await radius(page, '--radius-pill'),
    );
    const kb = await box(keepMine);
    expect(Math.round(kb.height)).toBe(48);
    expect(await style(buttons.nth(1), 'background-color')).toBe(await color(page, '--raised'));
    // "Keep Emacs · desktop" (F2) is wider than half a 390px row: one per row, full width.
    const merge = await box(buttons.nth(1));
    const keepOther = await box(buttons.nth(2));
    expect(merge.y).toBeGreaterThan(kb.y + kb.height - 1);
    expect(keepOther.y).toBeGreaterThan(merge.y + merge.height - 1);
    expect(Math.abs(merge.width - kb.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(keepOther.width - kb.width)).toBeLessThanOrEqual(1);
    // The dock spans the screen, its hairline edge to edge, with or without side insets.
    const db = await box(dock);
    expect(Math.round(db.x)).toBe(0);
    expect(Math.round(db.width)).toBe(390);
    await expectCancelsMainPadding(page, dock, 'dock');
    if (theme === 'light') {
      await sideInsets(page, 47);
      await expectCancelsMainPadding(page, dock, 'dock, insets');
      const ib = await box(dock);
      expect(Math.round(ib.x)).toBe(0);
      expect(Math.round(ib.width)).toBe(390);
    }
    await page.context().close();
  }

  // Where both fit (1280): half width each, on one row under Keep mine.
  {
    const page = await open(browser, `#/conflict/${ctx.conflictId}`, 1280);
    await page.getByRole('button', { name: 'Keep mine' }).waitFor();
    await settle(page);
    const buttons = page.locator('[data-action-dock]').getByRole('button');
    const kb = await box(buttons.nth(0));
    const merge = await box(buttons.nth(1));
    const other = await box(buttons.nth(2));
    expect(Math.round(merge.y)).toBe(Math.round(other.y));
    expect(merge.y).toBeGreaterThan(kb.y + kb.height - 1);
    expect(Math.abs(merge.width - other.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(merge.width + other.width + 8 - kb.width)).toBeLessThanOrEqual(2);
    await page.context().close();
  }

  // A short screen (a phone held sideways) has no room for a sticky dock: it
  // scrolls with the page there, and stays sticky on a tall phone (review a11y-ux-1).
  for (const [width, height, position] of [
    [640, 320, 'static'],
    [390, 844, 'sticky'],
  ] as const) {
    const page = await open(browser, `#/conflict/${ctx.conflictId}`, width);
    await page.setViewportSize({ width, height });
    await page.getByRole('button', { name: 'Keep mine' }).waitFor();
    await expect(page.locator('[data-action-dock]'), `${width}x${height}`).toHaveCSS(
      'position',
      position,
    );
    await page.context().close();
  }

  // 200% text: the secondary actions wrap to rows of their own, inside the screen.
  const page = await open(browser, `#/conflict/${ctx.conflictId}`);
  await page.getByRole('button', { name: 'Keep mine' }).waitFor();
  await textAt200(page);
  await settle(page);
  const buttons = page.locator('[data-action-dock]').getByRole('button');
  const merge = await box(buttons.nth(1));
  const other = await box(buttons.nth(2));
  for (const b of [await box(buttons.nth(0)), merge, other]) {
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
  }
  expect(other.y).toBeGreaterThan(merge.y + merge.height - 1);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await page.context().close();
});

/**
 * Every MVP screen (task 13.1), as the batch 13 accessibility tests and the
 * batch 13 screenshots reach it: a URL hash on the built app and the steps
 * that put the page in the state shown. Each `open` ends waiting for
 * something the page shows, never for time.
 *
 * `state` names the remote state a screen needs (made once, in this order, by
 * the caller): none, then a conflict, then a refused push (Not synced).
 *
 * Batch 11's offline screens (`offline`) are opened online at `offline.warm`
 * first, so the service worker controls the page and the device holds its
 * copy; then the network is switched off and the screen's hash is loaded again
 * from the worker and the device (`load`).
 */
import { expect, type Page } from '@playwright/test';
import type { AppHarness } from './app-harness.ts';
import { openAddUnder } from './section-actions-helpers.ts';

/** The device clock in every test and capture (a day with a journal file). */
export const CLOCK = new Date(2026, 11, 14, 9, 30);

export type RemoteState = 'clean' | 'conflict' | 'not-synced';

export interface Ctx {
  h: AppHarness;
  /** The conflict made on the remote (state "conflict" only). */
  conflictId: string;
}

export interface Screen {
  slug: string;
  /** What the screen shows, for the screenshot README. */
  shows: string;
  state: RemoteState;
  hash(ctx: Ctx): string;
  /** Put the loaded page in this state. */
  open(page: Page, ctx: Ctx): Promise<void>;
  /** A modal sheet is open: Escape closes it and focus returns to its opener. */
  sheet?: {
    name: string | RegExp;
    opener: (page: Page) => ReturnType<Page['getByRole']>;
    /** Keys on the focused opener that open the sheet again (default Enter). */
    reopen?: string[];
  };
  /** Answer GET /api/sync with a blocked checkout (the blocked banner). */
  blocked?: boolean;
  /** Batch 11: shown with the network off, after a first online visit at `warm`. */
  offline?: { warm(ctx: Ctx): string };
}

const note = (title: string) => (ctx: Ctx) => `#/note/${encodeURIComponent(ctx.h.idOf(title))}`;
const file = (path: string) => (ctx: Ctx) => `#/note/${encodeURIComponent(ctx.h.idOfFile(path))}`;
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name }).waitFor();

/** Today's new-topic field (a phone's opens from its + button), filled and added. */
async function addTopic(page: Page, text: string): Promise<void> {
  const plus = page.locator('[data-quick-add-open]');
  const phone = (await plus.count()) > 0;
  if (phone) await plus.click();
  await page.getByRole('textbox', { name: 'New topic for today' }).fill(text);
  await page.getByRole('button', { name: phone ? 'Add' : 'Add to today', exact: true }).click();
}

/** Offline on Today: one topic queued. */
async function queueOne(page: Page): Promise<void> {
  await page.getByText(/Hard frost overnight/u).waitFor();
  await addTopic(page, 'Seed order');
  await page.locator('[data-queued]').first().waitFor();
}

/** Offline on Today: two entries queued, a topic and a line under Frost. */
async function queueTwo(page: Page): Promise<void> {
  await page.getByText(/Hard frost overnight/u).waitFor();
  await addTopic(page, 'Seed order\nOnions, leeks and broad beans.');
  await page.locator('[data-queued]').first().waitFor();
  await openAddUnder(page, 'Frost');
  await page
    .getByRole('textbox', { name: 'New subtopic under Frost' })
    .fill('Fleece checked\nStill pegged down at noon.');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByText('queued · under Frost').waitFor();
}

async function edit(page: Page, name: string): Promise<void> {
  await title(page, name);
  await page.getByText('Edit', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Note text' }).waitFor();
}

/** Opens the link picker at the end of the note text (the bar button, or Ctrl+K). */
async function picker(page: Page): Promise<void> {
  const editor = page.getByRole('textbox', { name: 'Note text' });
  await editor.locator('.cm-line').last().click();
  await page.keyboard.press('ControlOrMeta+End');
  const bar = page.locator('[data-accessory-bar]').getByRole('button', { name: 'Insert link' });
  if (await bar.isVisible()) await bar.click();
  else await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('dialog', { name: 'Insert link' }).getByRole('combobox').waitFor();
}

export const SCREENS: Screen[] = [
  {
    slug: 'today',
    shows: 'Today: the day stepper, the day’s topics and the Add to today composer',
    state: 'clean',
    hash: () => '#/today',
    open: async (page) => {
      // Quick Add: the pinned field, or a phone's + button.
      await page.locator('[data-composer-dock], [data-quick-add-open]').first().waitFor();
    },
  },
  {
    slug: 'today-section-edit',
    shows: 'Today, a past day with one topic open in its section editor',
    state: 'clean',
    hash: () => '#/today/2026-12-10',
    open: async (page) => {
      await page.getByRole('button', { name: 'Edit “Garden”' }).click();
      await page.getByRole('textbox', { name: 'Edit “Garden”' }).waitFor();
      // The field takes focus on open. The harness has no on-screen keyboard,
      // so capture the field unfocused, in the page (the bar with
      // the keyboard up: e2e/section-toolbar.spec.ts).
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    },
  },
  {
    slug: 'read-note',
    shows: 'Read, a permanent note with headings, links, tags and Linked from',
    state: 'clean',
    hash: note('Compost basics'),
    open: (page) => title(page, 'Compost basics'),
  },
  {
    slug: 'read-journal',
    shows: 'Read, a journal day',
    state: 'clean',
    hash: file('journal/2026-12-12.org'),
    open: async (page) => {
      await page.getByRole('heading', { level: 1 }).waitFor();
    },
  },
  {
    slug: 'read-person',
    shows: 'Read, a person note',
    state: 'clean',
    hash: note('Pat Sample'),
    open: (page) => title(page, 'Pat Sample'),
  },
  {
    slug: 'read-moc',
    shows: 'Read, a MOC with its entries and Add a note to this map',
    state: 'clean',
    hash: note('Herb Garden (MOC)'),
    open: (page) => title(page, 'Herb Garden (MOC)'),
  },
  {
    slug: 'read-literature',
    shows: 'Read, a literature (book) note with its source',
    state: 'clean',
    hash: file('literature/garden_book.org'),
    open: async (page) => {
      await page.getByRole('heading', { level: 1 }).waitFor();
    },
  },
  {
    slug: 'missing-link',
    shows: 'Read, a link to a note that does not exist yet: the sheet offering to create it',
    state: 'clean',
    hash: note('Compost basics'),
    open: async (page) => {
      await title(page, 'Compost basics');
      await page.getByRole('button', { name: /^Worm Bin/u }).click();
      await page.getByRole('dialog', { name: "“Worm Bin” doesn't exist yet" }).waitFor();
    },
    sheet: {
      name: "“Worm Bin” doesn't exist yet",
      opener: (page) => page.getByRole('button', { name: /^Worm Bin/u }),
    },
  },
  {
    slug: 'find',
    shows: 'Find with no query: Recent',
    state: 'clean',
    hash: () => '#/find',
    open: async (page) => {
      await page.locator('#main').getByRole('heading', { name: 'Recent' }).waitFor();
    },
  },
  {
    slug: 'find-results',
    shows: 'Find, titles matching “com”',
    state: 'clean',
    hash: () => '#/find',
    open: async (page) => {
      await page.getByRole('searchbox').fill('com');
      await page
        .getByRole('button', { name: /Compost basics/u })
        .first()
        .waitFor();
    },
  },
  {
    slug: 'find-full-text',
    shows: 'Find, full text for “beds”, with snippets',
    state: 'clean',
    hash: () => '#/find',
    open: async (page) => {
      await page.getByText('Full text', { exact: true }).click();
      await page.getByRole('searchbox').fill('beds');
      await page.locator('#main mark').first().waitFor();
    },
  },
  {
    slug: 'edit',
    shows: 'Edit, the editor on a note',
    state: 'clean',
    hash: note('Compost basics'),
    open: (page) => edit(page, 'Compost basics'),
  },
  {
    slug: 'link-picker',
    shows: 'Edit, the link picker open',
    state: 'clean',
    hash: note('Seed saving'),
    open: async (page) => {
      await edit(page, 'Seed saving');
      await picker(page);
    },
  },
  {
    slug: 'create-sheet',
    shows: 'Edit, the create sheet opened from the link picker (template choice)',
    state: 'clean',
    hash: note('Seed saving'),
    open: async (page) => {
      await edit(page, 'Seed saving');
      await picker(page);
      const dialog = page.getByRole('dialog', { name: 'Insert link' });
      await dialog.getByRole('combobox').fill('Sample sprouts');
      await dialog.getByRole('button', { name: 'Create note “Sample sprouts”' }).click();
      await page.getByRole('dialog', { name: 'New note' }).waitFor();
    },
  },
  {
    slug: 'moc-picker',
    shows: 'Read, Link to MOC: the MOC picker',
    state: 'clean',
    hash: note('Basil cuttings'),
    open: async (page) => {
      await title(page, 'Basil cuttings');
      // The note's actions are in the header's "…" menu (C28).
      await page.getByRole('button', { name: 'More actions', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Link to MOC' }).click();
      const dialog = page.getByRole('dialog', { name: 'Link to MOC' });
      await dialog.locator('[role="listbox"], [data-no-match]').first().waitFor();
    },
    sheet: {
      name: 'Link to MOC',
      // Focus returns to the menu's button, where the action was chosen.
      opener: (page) => page.getByRole('button', { name: 'More actions', exact: true }),
      // Enter opens the menu on "Link to MOC", Enter chooses it.
      reopen: ['Enter', 'Enter'],
    },
  },
  {
    slug: 'note-menu',
    shows:
      'Read, the header\'s "…" menu open: Link to MOC, then Delete note last in the danger colour',
    state: 'clean',
    hash: note('Compost basics'),
    open: async (page) => {
      await title(page, 'Compost basics');
      await page.getByRole('button', { name: 'More actions', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Delete note' }).waitFor();
    },
  },
  {
    slug: 'delete-confirm',
    shows:
      'Read, Delete note chosen: "Delete <title>?" with how many notes link to it, Cancel focused',
    state: 'clean',
    hash: note('Compost basics'),
    open: async (page) => {
      await title(page, 'Compost basics');
      await page.getByRole('button', { name: 'More actions', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Delete note' }).click();
      const dialog = page.getByRole('dialog', { name: 'Delete Compost basics?' });
      await dialog.getByRole('button', { name: 'Cancel' }).waitFor();
      await dialog.locator('[data-link-count]').waitFor();
    },
    sheet: {
      name: 'Delete Compost basics?',
      // Focus returns to the menu's button, where the action was chosen.
      opener: (page) => page.getByRole('button', { name: 'More actions', exact: true }),
      // Enter opens the menu on its first item, End moves to Delete note, Enter chooses it.
      reopen: ['Enter', 'End', 'Enter'],
    },
  },
  {
    slug: 'new',
    shows: 'New: the template cards',
    state: 'clean',
    hash: () => '#/new',
    open: async (page) => {
      await page.getByRole('button', { name: /^Note/u }).first().waitFor();
    },
  },
  {
    slug: 'new-title',
    shows: 'New, the title step for a note, with the optional parent MOC',
    state: 'clean',
    hash: () => '#/new/note?title=Sample+sprouts',
    open: async (page) => {
      await page.getByRole('button', { name: 'Create note', exact: true }).waitFor();
    },
  },
  {
    slug: 'settings',
    shows: 'Settings: on a phone the status card and grouped rows; on a desktop the one page',
    state: 'clean',
    hash: () => '#/settings',
    open: async (page) => {
      await page.getByRole('button', { name: 'Sync now' }).waitFor();
      await page.getByText('Version', { exact: true }).waitFor();
    },
  },
  {
    slug: 'settings-appearance',
    shows: 'Settings > Appearance: the control, the theme tiles and the note',
    state: 'clean',
    hash: () => '#/settings/appearance',
    open: async (page) => {
      await page.getByRole('radiogroup', { name: 'Theme' }).waitFor();
    },
  },
  {
    slug: 'settings-sidebar',
    shows: 'Settings > Sidebar title: the field and Reset',
    state: 'clean',
    hash: () => '#/settings/sidebar',
    open: async (page) => {
      await page.getByRole('textbox', { name: 'Sidebar title' }).waitFor();
    },
  },
  {
    slug: 'settings-sync',
    shows: 'Settings > Sync details: the rows and Sync now',
    state: 'clean',
    hash: () => '#/settings/sync',
    open: async (page) => {
      await page.getByText('Last pull', { exact: true }).waitFor();
    },
  },
  {
    slug: 'blocked-banner',
    shows: 'A note while the server reports a blocked checkout: the banner above it',
    state: 'clean',
    blocked: true,
    hash: note('Compost basics'),
    open: async (page) => {
      await title(page, 'Compost basics');
      await page.locator('[data-banner="blocked"]').waitFor();
    },
  },
  // Tasks (OpenSpec `add-tasks-tab`, task 6.4): empty, Agenda, Backlog, each disabled state.
  {
    slug: 'tasks-empty',
    shows: 'Tasks, zero tasks anywhere: the empty state with no switch or chips',
    state: 'clean',
    hash: () => '#/tasks',
    open: async (page) => {
      await page.route('**/api/tasks', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ rev: 'r0', builtAt: '2026-12-14T09:00:00.000Z', tasks: [] }),
        });
      });
      await page.reload();
      await page.getByText('No tasks yet').waitFor();
    },
  },
  {
    slug: 'tasks-agenda',
    shows: 'Tasks, Agenda: Overdue, Today, Next 7 days, the Backlog link',
    state: 'clean',
    hash: () => '#/tasks',
    open: async (page) => {
      await page.getByRole('group', { name: 'Tasks view' }).waitFor();
      await page.getByRole('heading', { level: 2, name: /Overdue/u }).waitFor();
    },
  },
  {
    slug: 'tasks-backlog',
    shows: 'Tasks, Backlog: Later, then Unscheduled grouped by note',
    state: 'clean',
    hash: () => '#/tasks',
    open: async (page) => {
      await page.getByRole('radio', { name: 'Backlog' }).click();
      await page.getByRole('heading', { level: 2, name: /Unscheduled/u }).waitFor();
    },
  },
  {
    slug: 'tasks-disabled-offline',
    shows: 'Tasks offline: every checkbox disabled, "Completing needs a connection."',
    state: 'clean',
    offline: { warm: () => '#/tasks' },
    hash: () => '#/tasks',
    open: async (page) => {
      await page.locator('[data-task]').first().waitFor();
      await page.locator('[data-checkbox-button][aria-disabled="true"]').first().waitFor();
    },
  },
  {
    slug: 'tasks-disabled-readonly',
    shows: 'Tasks read-only: every checkbox disabled, "Saving is paused…"',
    state: 'clean',
    blocked: true,
    hash: () => '#/tasks',
    open: async (page) => {
      await page.locator('[data-task]').first().waitFor();
      await page.locator('[data-checkbox-button][aria-disabled="true"]').first().waitFor();
    },
  },
  {
    slug: 'tasks-tag-sheet',
    shows: 'Tasks, the tag sheet open: every tag present in the current view with its count',
    state: 'clean',
    hash: () => '#/tasks',
    open: async (page) => {
      await page.getByRole('group', { name: 'Tasks view' }).waitFor();
      await page.getByRole('button', { name: 'Tags' }).click();
      await page.getByRole('dialog', { name: 'Tags' }).waitFor();
    },
    sheet: {
      name: 'Tags',
      opener: (page) => page.getByRole('button', { name: 'Tags' }),
    },
  },
  {
    slug: 'tasks-done',
    shows: 'Tasks, the Done chip selected: the flat list of recently closed tasks',
    state: 'clean',
    hash: () => '#/tasks',
    open: async (page) => {
      await page.getByRole('group', { name: 'Tasks view' }).waitFor();
      await page.getByRole('button', { name: /^Done/u }).click();
      await page.getByText('Clean and oil the hand tools', { exact: true }).waitFor();
    },
  },
  {
    slug: 'tasks-conflict-row',
    shows: 'Tasks online: a completion refused with a conflict, Review and Try again',
    state: 'clean',
    hash: () => '#/tasks',
    open: async (page) => {
      let attempts = 0;
      await page.route('**/api/notes/*/save', async (route) => {
        attempts += 1;
        if (attempts === 1) {
          await route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({ conflictId: 'tasks-a11y-conflict' }),
          });
          return;
        }
        await route.abort();
      });
      const row = page
        .locator('[data-task]')
        .filter({ has: page.getByText('Top up the mulch on the strawberry bed', { exact: true }) });
      await row.scrollIntoViewIfNeeded();
      await row.getByRole('button', { name: /^Mark done:/u }).click();
      await row.getByText('Not completed: this note changed on another device.').waitFor();
    },
  },
  {
    slug: 'tasks-repeating-row',
    shows: 'Tasks online: a repeating task, disabled checkbox with its reason shown',
    state: 'clean',
    hash: () => '#/tasks',
    open: async (page) => {
      await page.getByRole('radio', { name: 'Backlog' }).click();
      await page.getByRole('heading', { level: 2, name: /^Later/u }).waitFor();
      const row = page
        .locator('[data-task]')
        .filter({ has: page.getByText('Turn the compost tumbler', { exact: true }) });
      await row.scrollIntoViewIfNeeded();
      await row.getByRole('button', { name: /^Not available:/u }).click({ force: true });
      await row.getByRole('note').waitFor();
    },
  },
  // Batch 11: offline (the app shell from the service worker, the data from the device).
  {
    slug: 'read-offline',
    shows: 'Offline, a note read from this device: “From cache · saved on this device …”',
    state: 'clean',
    offline: { warm: note('Pat Sample') },
    hash: note('Pat Sample'),
    open: async (page) => {
      await page.locator('[data-from-cache]').waitFor();
    },
  },
  {
    slug: 'not-yet-cached',
    shows: 'Offline, a note added after the last sync: “This note is not available offline.”',
    state: 'clean',
    offline: { warm: () => '#/' },
    hash: () => '#/note/note-added-after-sync',
    open: async (page) => {
      await page.getByText('This note is not available offline.').waitFor();
    },
  },
  {
    slug: 'today-queued',
    shows: 'Today offline with two queued entries (a topic, a line under Frost) and “2 queued”',
    state: 'clean',
    offline: { warm: () => '#/' },
    hash: () => '#/',
    open: async (page) => {
      await queueTwo(page);
      await page.locator('[data-status="queued"]:visible').first().waitFor();
    },
  },
  {
    slug: 'queue-list',
    shows: 'The queue: each entry’s day, place, text and capture time; a Delete asking to confirm',
    state: 'clean',
    offline: { warm: () => '#/' },
    hash: () => '#/',
    open: async (page) => {
      await queueTwo(page);
      await page.locator('[data-status="queued"]:visible').first().click();
      await page.getByRole('heading', { name: 'Queued on this device' }).waitFor();
      await page.getByRole('button', { name: 'Delete “Seed order”' }).click();
      await page.getByText('Delete this text? It cannot be undone.').waitFor();
    },
  },
  {
    slug: 'settings-offline',
    shows: 'Settings offline with one entry queued: Queued, notes on this device, Storage',
    state: 'clean',
    offline: { warm: () => '#/' },
    hash: () => '#/',
    open: async (page, ctx) => {
      await queueOne(page);
      // A hash change: no reload, the page stays offline on the worker's shell.
      await page.goto(`${ctx.h.base}/#/settings/offline`);
      await page.locator('[data-persistence]').waitFor();
    },
  },
  {
    slug: 'new-offline',
    shows: 'New offline: the template cards disabled, “Or add a topic to today’s journal” enabled',
    state: 'clean',
    offline: { warm: () => '#/' },
    hash: () => '#/new',
    open: async (page) => {
      await page.getByText('Creating notes needs a connection').first().waitFor();
    },
  },
  {
    slug: 'edit-offline',
    shows: 'Edit offline: “Editing needs a connection” with Add to today’s journal instead',
    state: 'clean',
    offline: { warm: note('Compost basics') },
    hash: note('Compost basics'),
    open: async (page) => {
      await title(page, 'Compost basics');
      await page.getByRole('radio', { name: 'Edit' }).click();
      await page.getByRole('button', { name: "Add to today's journal instead" }).waitFor();
    },
  },
  {
    slug: 'add-instead',
    shows: 'After “Add to today’s journal instead”: Today’s composer with the note’s link',
    state: 'clean',
    offline: { warm: note('Compost basics') },
    hash: note('Compost basics'),
    open: async (page) => {
      await title(page, 'Compost basics');
      await page.getByRole('radio', { name: 'Edit' }).click();
      await page.getByRole('button', { name: "Add to today's journal instead" }).click();
      await expect(page.getByRole('textbox', { name: 'New topic for today' })).toHaveValue(
        /^\[\[id:/u,
      );
    },
  },
  {
    slug: 'conflict-section',
    shows: 'Conflict view, Changed section',
    state: 'conflict',
    hash: (ctx) => `#/conflict/${ctx.conflictId}`,
    open: async (page) => {
      await page.getByRole('button', { name: 'Keep mine' }).waitFor();
    },
  },
  {
    slug: 'conflict-file',
    shows: 'Conflict view, Whole file',
    state: 'conflict',
    hash: (ctx) => `#/conflict/${ctx.conflictId}`,
    open: async (page) => {
      await page.getByRole('radio', { name: 'Whole file' }).click();
      await page.getByRole('heading', { level: 2 }).first().waitFor();
    },
  },
  {
    slug: 'merge-by-hand',
    shows: 'Conflict view, Merge by hand',
    state: 'conflict',
    hash: (ctx) => `#/conflict/${ctx.conflictId}`,
    open: async (page) => {
      await page.getByRole('button', { name: 'Merge by hand' }).click();
      await page.locator('[data-merge-editor] .cm-content').waitFor();
    },
  },
  {
    slug: 'not-synced',
    shows: 'Not synced detail after a save the remote refused',
    state: 'not-synced',
    hash: () => '#/not-synced',
    open: async (page) => {
      await page.getByRole('heading', { name: 'Not synced' }).waitFor();
    },
  },
  {
    slug: 'flush-failed',
    shows: 'A queued entry the remote refused on flush: listed with its reason in Not synced',
    // The remote refuses pushes in this state (a pre-receive hook).
    state: 'not-synced',
    offline: { warm: () => '#/' },
    hash: () => '#/',
    open: async (page) => {
      await queueOne(page);
      await page.context().setOffline(false);
      await page.locator('[data-status="not-synced"]:visible').first().click();
      await page.locator('[data-queue-failed]').waitFor();
    },
  },
];

/**
 * Loads `screen` (its hash; for an offline screen, a first online visit, then
 * the network off and the hash loaded again).
 */
export async function load(page: Page, screen: Screen, ctx: Ctx): Promise<void> {
  const base = ctx.h.base;
  if (!screen.offline) {
    await page.goto(`${base}/${screen.hash(ctx)}`);
  } else {
    await page.goto(`${base}/${screen.offline.warm(ctx)}`);
    await deviceReady(page);
    await page.context().setOffline(true);
    await page.goto(`${base}/${screen.hash(ctx)}`);
    await page.reload();
  }
  await loadFonts(page);
}

/**
 * Loads every web font before the first tap. A font that swaps in between a
 * tap's press and release reflows the text, the release lands beside the
 * control, and no click happens. `document.fonts.ready` alone is not enough
 * here: it can resolve before the app has rendered the text that asks for one.
 */
async function loadFonts(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await Promise.allSettled(Array.from(document.fonts, (font) => font.load()));
  });
}

/** The service worker controls the page and the device holds a copy of the notes. */
async function deviceReady(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>((resolve) => {
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
        once: true,
      });
    });
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const req = indexedDB.open('orp-offline');
            req.onsuccess = () => {
              const db = req.result;
              if (!db.objectStoreNames.contains('kv')) return resolve(false);
              const get = db.transaction('kv').objectStore('kv').get('copy');
              get.onsuccess = () => resolve(get.result !== undefined);
              get.onerror = () => resolve(false);
            };
            req.onerror = () => resolve(false);
          }),
      ),
    )
    .toBe(true);
}

/** Answers GET /api/sync with a blocked checkout; everything else reaches the real API.
 * Also answers POST /api/sync (the shell's own periodic pull, `useSync.ts`) the same way:
 * without this, the pull's real (unblocked) `details` races the GET's faked one and the
 * read-only state flickers back off within a second or two (seen capturing Tasks' S07).
 * Swallows disposed-context errors from a pull still in flight when a test's page closes. */
export async function routeBlocked(page: Page): Promise<void> {
  await page.route('**/api/sync', async (route) => {
    try {
      const res = await route.fetch();
      const body = (await res.json()) as Record<string, unknown>;
      const blocked = {
        error: 'blocked',
        message:
          'Saving is paused: the notes checkout has changes in no commit. Reading still works.',
      };
      if (route.request().method() === 'GET') {
        await route.fulfill({ response: res, json: { ...body, blocked } });
        return;
      }
      const details = body.details as Record<string, unknown> | undefined;
      await route.fulfill({
        response: res,
        json: details ? { ...body, details: { ...details, blocked } } : body,
      });
    } catch {
      // The page or context closed while this pull was in flight: nothing to answer.
    }
  });
}

/** Puts the remote in `state` (clean → conflict → not-synced, in that order). */
export async function advance(ctx: Ctx, to: RemoteState, from: RemoteState): Promise<void> {
  if (to === from) return;
  if (from === 'clean' && to === 'conflict') {
    ctx.conflictId = await ctx.h.makeConflict();
    return;
  }
  if (from === 'conflict' && to === 'not-synced') {
    await ctx.h.dropConflict(ctx.conflictId);
    await ctx.h.refuseAndSave();
    return;
  }
  throw new Error(`no way from ${from} to ${to}`);
}

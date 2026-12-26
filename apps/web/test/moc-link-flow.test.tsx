/** @vitest-environment jsdom */
/**
 * Batch 12 end to end (task 12.3): the app against the REAL API over a fixture
 * remote (fixtures/moc-link/before, root note maps/sample_root.org). "Link to
 * MOC" on a note, "Choose a different MOC", "Add a note to this map" on a MOC,
 * the toast with Undo, the draft guard, and the optional parent on create.
 * Tests wait on the write's own promise (a real commit and push), never on a
 * fixed time limit (c03-flake.md).
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotesApi } from '../src/api/client';
import { App } from '../src/App';
import { TOAST_MS } from '../src/components/Toast';
import { beginSave, NOTE_STILL_SAVING } from '../src/editor/pending-saves';
import { LINK_NEEDS_CONNECTION, LINK_SELF, LINK_UNDONE } from '../src/moc/useMocLinking';
import { markOpenedEntry } from '../src/shell/history';
import { appReady, flushQueued, installDialogPolyfill, installMatchMedia } from '../src/test-utils';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { MOC_LINK, MOC_LINK_ROOT, startFixtureApi, type FixtureApi } from './fixture-api';

const id = (n: string) => `ffffffff-1200-4000-8000-0000000000${n}`;
const ROOT = id('01');
const HERB = id('02');
const BASIL = id('11');
const MINT = id('12');
const SOUP = id('13');

let fx: FixtureApi;
let restoreDialog: () => void;
let mq: { restore(): void };

beforeEach(async () => {
  window.localStorage.clear();
  mq = installMatchMedia(false);
  restoreDialog = installDialogPolyfill();
  fx = await startFixtureApi(MOC_LINK, { rootNotePath: MOC_LINK_ROOT });
  // The picker is a lazy chunk: load it up front, so a test waits for the write, not a module.
  await import('../src/moc/MocPicker');
});
afterEach(async () => {
  cleanup();
  await fx.settled();
  await fx.close();
  mq.restore();
  restoreDialog();
  vi.restoreAllMocks();
  window.location.hash = '';
});

const fileOnRemote = (path: string) =>
  execFileSync('git', ['-C', fx.remote.bare, 'cat-file', 'blob', `main:${path}`], {
    encoding: 'utf8',
  });

/** The fixture API with every link write's promise kept, to await as a signal. */
function tracked(base: NotesApi = fx.api) {
  const pending: Promise<unknown>[] = [];
  const keep = <T,>(p: Promise<T>) => {
    pending.push(p);
    return p;
  };
  const api: NotesApi = {
    ...base,
    linkToMoc: (body) => keep(base.linkToMoc!(body)),
    undoLink: (rev) => keep(base.undoLink!(rev)),
    createNote: (body) => keep(base.createNote(body)),
  };
  return {
    api,
    written: async () => {
      await act(async () => {
        await Promise.all(pending);
      });
    },
  };
}

async function openNote(noteId: string, api: NotesApi = fx.api) {
  act(() => {
    window.location.hash = `#/note/${noteId}`;
    markOpenedEntry();
  });
  render(
    <ThemeProvider>
      <App api={api} />
    </ThemeProvider>,
  );
  await appReady();
  await screen.findByRole('heading', { level: 1 });
}

/** The open picker dialog and its option titles. */
async function pickerOptions(): Promise<{ dialog: HTMLElement; titles: string[] }> {
  const dialog = await screen.findByRole('dialog');
  const list = await within(dialog).findByRole('listbox');
  const titles = within(list)
    .getAllByRole('option')
    .map((o) => o.querySelector('[data-row-title]')?.textContent ?? '');
  return { dialog, titles };
}

/** The note header's "…" menu (C28), opened if closed, and its item. */
async function menuItem(name: string): Promise<HTMLElement> {
  const button = screen.getByRole('button', { name: 'More actions' });
  if (button.getAttribute('aria-expanded') !== 'true') await userEvent.click(button);
  return screen.getByRole('menuitem', { name });
}

/** Chooses a note action from the "…" menu. */
async function chooseAction(name: string): Promise<void> {
  await userEvent.click(await menuItem(name));
}

/** The "…" menu's item names; the menu is closed again (Escape). */
async function menuNames(): Promise<string[]> {
  const button = screen.getByRole('button', { name: 'More actions' });
  if (button.getAttribute('aria-expanded') !== 'true') await userEvent.click(button);
  const names = screen.getAllByRole('menuitem').map((i) => i.textContent ?? '');
  await userEvent.keyboard('{Escape}');
  return names;
}

const posts = () => fx.calls.filter((c) => c.method === 'POST').map((c) => c.url);

describe('Link to MOC on a note (moc-linking)', () => {
  it('spec: Picker restriction: only MOC-tagged notes and the root note are offered', async () => {
    await openNote(BASIL);
    await chooseAction('Link to MOC');
    const { dialog, titles } = await pickerOptions();
    expect(within(dialog).getByRole('heading', { name: 'Link to MOC' })).toBeTruthy();
    // The root note first, then the MOCs A to Z; no plain notes.
    expect(titles).toEqual([
      'Sample Index',
      'Herb Garden (MOC)',
      'Kitchen Map (MOC)',
      'Pantry Staples (MOC)',
      'Sauce Shelf (MOC)',
      'Seed Map (MOC)',
      'Spice Rack (MOC)',
    ]);
    // Typing searches only those too.
    await userEvent.type(within(dialog).getByRole('combobox'), 'soup');
    await waitFor(() =>
      expect(dialog.querySelector('[data-no-match]')?.textContent).toBe(
        'No titles or aliases match “soup”',
      ),
    );
    expect(within(dialog).queryByRole('button', { name: /Create note/u })).toBeNull();
  });

  it('spec: Already linked: with a parent, "Link to MOC" opens the parent', async () => {
    await openNote(MINT);
    await chooseAction('Link to MOC');
    await waitFor(() => expect(window.location.hash).toBe(`#/note/${HERB}`));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Herb Garden (MOC)' }),
    ).toBeTruthy();
  });

  it('spec: Picker restriction ("Choose a different MOC"): relinks to the picked MOC, old MOC untouched', async () => {
    const t = tracked();
    const herbBefore = fileOnRemote('maps/herb_garden.org');
    await openNote(MINT, t.api);
    await chooseAction('Choose a different MOC');
    const { dialog } = await pickerOptions();
    await userEvent.click(within(dialog).getByRole('option', { name: /Kitchen Map/u }));
    await t.written();
    expect(await screen.findByText('Linked to Kitchen Map (MOC)')).toBeTruthy();
    expect(fileOnRemote('permanent/mint_runners.org')).toContain(
      `#+parent: [[id:${id('03')}][Kitchen Map (MOC)]]`,
    );
    expect(fileOnRemote('maps/herb_garden.org')).toBe(herbBefore);
  });

  it('spec: Self link: nothing is written and the message is shown', async () => {
    await openNote(HERB);
    await chooseAction('Link to MOC');
    const { dialog } = await pickerOptions();
    await userEvent.click(within(dialog).getByRole('option', { name: /Herb Garden/u }));
    expect(await screen.findByText(LINK_SELF)).toBeTruthy();
    expect(LINK_SELF).toBe("A note can't be its own MOC");
    await flushQueued();
    expect(posts()).toEqual([]);
  });

  it('spec: Undo: "Linked to <MOC title>" with Undo restores both files with a follow-up commit', async () => {
    const t = tracked();
    const before = {
      basil: fileOnRemote('permanent/basil_cuttings.org'),
      herb: fileOnRemote('maps/herb_garden.org'),
    };
    await openNote(BASIL, t.api);
    expect(document.querySelector('[data-status="saved"]')).not.toBeNull();
    await chooseAction('Link to MOC');
    const { dialog } = await pickerOptions();
    await userEvent.click(within(dialog).getByRole('option', { name: /Herb Garden/u }));
    await t.written();
    const toast = await screen.findByText('Linked to Herb Garden (MOC)');
    expect(fileOnRemote('permanent/basil_cuttings.org')).not.toBe(before.basil);
    const linkedHead = await fx.remoteHead();
    // The screen shows the new parent once its own GET lands.
    await waitFor(async () => expect(await menuNames()).toContain('Choose a different MOC'));
    const undo = within(toast.closest('[role="status"]') as HTMLElement).getByRole('button', {
      name: 'Undo',
    });
    await userEvent.click(undo);
    await t.written();
    expect(await screen.findByText(LINK_UNDONE)).toBeTruthy();
    expect(fileOnRemote('permanent/basil_cuttings.org')).toBe(before.basil);
    expect(fileOnRemote('maps/herb_garden.org')).toBe(before.herb);
    // A new commit on top of the link: history kept.
    const head = await fx.remoteHead();
    expect(
      execFileSync('git', ['-C', fx.remote.bare, 'rev-parse', `${head}^`], {
        encoding: 'utf8',
      }).trim(),
    ).toBe(linkedHead);
    expect(posts()).toEqual(['/api/link', '/api/link/undo']);
  });

  it('an older reload arriving after the Undo reload never replaces the undone note (round 1, KF)', async () => {
    const base = tracked();
    // The GET after the link is held until the Undo's GET has landed.
    let hold = false;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const gets: Promise<unknown>[] = [];
    const api: NotesApi = {
      ...base.api,
      getNote: (noteId) => {
        const p = fx.api.getNote(noteId);
        if (hold && noteId === BASIL) {
          hold = false;
          const late = p.then(async (fresh) => {
            await held;
            return fresh;
          });
          return late;
        }
        gets.push(p);
        return p;
      },
    };
    await openNote(BASIL, api);
    await chooseAction('Link to MOC');
    const { dialog } = await pickerOptions();
    hold = true;
    await userEvent.click(within(dialog).getByRole('option', { name: /Herb Garden/u }));
    await base.written();
    const toast = await screen.findByText('Linked to Herb Garden (MOC)');
    expect(hold).toBe(false);
    gets.length = 0;
    await userEvent.click(
      within(toast.closest('[role="status"]') as HTMLElement).getByRole('button', {
        name: 'Undo',
      }),
    );
    await base.written();
    expect(await screen.findByText(LINK_UNDONE)).toBeTruthy();
    // The Undo's own GET lands first, then the older one after the link.
    await waitFor(() => expect(gets.length).toBeGreaterThan(0));
    await act(async () => {
      await Promise.all(gets);
    });
    await act(async () => {
      release();
      await held;
      await new Promise((r) => setTimeout(r, 0));
    });
    await flushQueued();
    // The undone note stays: no parent, so no "Choose a different MOC"; Move to… then Delete note.
    expect(await menuNames()).toEqual(['Link to MOC', 'Move to…', 'Delete note']);
  });

  it('the toast and its Undo go after 4 seconds', async () => {
    const t = tracked();
    await openNote(BASIL, t.api);
    await chooseAction('Link to MOC');
    const { dialog } = await pickerOptions();
    await userEvent.click(within(dialog).getByRole('option', { name: /Herb Garden/u }));
    await t.written();
    await screen.findByText('Linked to Herb Garden (MOC)');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
    // The toast's own 4 s timer (TOAST_MS), no git involved: gone with its Undo.
    await waitFor(() => expect(screen.queryByText('Linked to Herb Garden (MOC)')).toBeNull(), {
      timeout: TOAST_MS * 3,
    });
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('draft guard: while a save of the chosen MOC is out, nothing is sent', async () => {
    await openNote(BASIL);
    const end = beginSave(HERB);
    try {
      await chooseAction('Link to MOC');
      const { dialog } = await pickerOptions();
      await userEvent.click(within(dialog).getByRole('option', { name: /Herb Garden/u }));
      expect(await screen.findByText(NOTE_STILL_SAVING)).toBeTruthy();
      await flushQueued();
      expect(posts()).toEqual([]);
    } finally {
      end();
    }
  });

  it('draft guard: while a save of the note is out, the item waits and nothing opens', async () => {
    await openNote(BASIL);
    let end: () => void = () => undefined;
    act(() => {
      end = beginSave(BASIL);
    });
    try {
      const item = await menuItem('Link to MOC');
      expect(item.getAttribute('aria-disabled')).toBe('true');
      await userEvent.click(item);
      expect(screen.queryByRole('dialog')).toBeNull();
      await flushQueued();
      expect(posts()).toEqual([]);
    } finally {
      act(() => end());
    }
  });

  it('offline: Link to MOC waits with "Linking notes needs a connection"', async () => {
    await openNote(BASIL);
    act(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
      window.dispatchEvent(new Event('offline'));
    });
    try {
      const button = await menuItem('Link to MOC');
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(document.getElementById(button.getAttribute('aria-describedby')!)?.textContent).toBe(
        `${LINK_NEEDS_CONNECTION}. Moving needs a connection.`,
      );
    } finally {
      act(() => {
        Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
        window.dispatchEvent(new Event('online'));
      });
    }
  });

  it('spec: MVP scope: no extract-heading action on a note', async () => {
    await openNote(BASIL);
    expect(screen.queryByRole('button', { name: /extract/iu })).toBeNull();
  });
});

describe('Add a note to this map (read-view)', () => {
  it('spec: Add a note to a map: the picker opens and the chosen note is linked on both sides', async () => {
    const t = tracked();
    await openNote(HERB, t.api);
    await userEvent.click(screen.getByRole('button', { name: 'Add a note to this map' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Add a note to this map' })).toBeTruthy();
    await userEvent.type(within(dialog).getByRole('combobox'), 'soup');
    await userEvent.click(await within(dialog).findByRole('option', { name: /Soup stock/u }));
    await t.written();
    expect(await screen.findByText('Linked to Herb Garden (MOC)')).toBeTruthy();
    expect(fileOnRemote('permanent/soup_stock.org')).toContain(
      `#+parent: [[id:${HERB}][Herb Garden (MOC)]]`,
    );
    expect(fileOnRemote('maps/herb_garden.org')).toContain(
      `- [[id:${id('15')}][Thyme drying]]\n- [[id:${SOUP}][Soup stock]]\n`,
    );
    // The map shows the new entry once its own GET lands.
    const entries = document.querySelector('[data-moc-entries]') as HTMLElement;
    expect(await within(entries).findByRole('button', { name: /Soup stock/u })).toBeTruthy();
  });

  it('the root note takes a MOC under * Maps of Content (spec: Link a MOC under root)', async () => {
    const t = tracked();
    await openNote(id('06'), t.api);
    await chooseAction('Link to MOC');
    const { dialog } = await pickerOptions();
    await userEvent.click(within(dialog).getByRole('option', { name: /Sample Index/u }));
    await t.written();
    await screen.findByText('Linked to Sample Index');
    expect(fileOnRemote(MOC_LINK_ROOT)).toContain(`- [[id:${id('06')}][Spice Rack (MOC)]]\n`);
    expect(fileOnRemote('maps/spice_rack.org')).toContain('#+filetags: :moc:kitchen:top:');
    expect(ROOT).toBe(id('01'));
  });
});

describe('the configured root outside maps/ (round 1, KG)', () => {
  it('an untagged root.org offers "Add a note to this map" and links a note under it', async () => {
    // The root note at the top level, with no moc tag: a plain note by type.
    const ROOT_FILE = 'root.org';
    const TOP_ROOT = id('09');
    const layer = mkdtempSync(join(tmpdir(), 'orp-root-'));
    try {
      writeFileSync(
        join(layer, ROOT_FILE),
        [
          ':PROPERTIES:',
          `:ID:       ${TOP_ROOT}`,
          ':END:',
          '#+title: Top Index',
          '',
          '* Other Higher-Order Notes',
          '',
        ].join('\n'),
      );
      await fx.close();
      fx = await startFixtureApi([MOC_LINK, layer], { rootNotePath: ROOT_FILE });
    } finally {
      rmSync(layer, { recursive: true, force: true });
    }
    const t = tracked();
    await openNote(TOP_ROOT, t.api);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a note to this map' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('combobox'), 'soup');
    await userEvent.click(await within(dialog).findByRole('option', { name: /Soup stock/u }));
    await t.written();
    expect(await screen.findByText('Linked to Top Index')).toBeTruthy();
    expect(fileOnRemote(ROOT_FILE)).toContain(
      `* Other Higher-Order Notes\n- [[id:${SOUP}][Soup stock]]\n`,
    );
  });
});

describe('Optional parent on create (note-creation)', () => {
  it('spec: Create a person under a MOC (through the screen): the preview and the file have #+parent, the MOC lists the person', async () => {
    const t = tracked();
    act(() => {
      window.location.hash = '#/new/person';
      markOpenedEntry();
    });
    render(
      <ThemeProvider>
        <App api={t.api} />
      </ThemeProvider>,
    );
    await appReady();
    await userEvent.type(await screen.findByRole('textbox'), 'Robin Sample');
    await userEvent.click(screen.getByRole('button', { name: /Choose a parent MOC/u }));
    const { dialog } = await pickerOptions();
    await userEvent.click(within(dialog).getByRole('option', { name: /Herb Garden/u }));
    expect(document.querySelector('[data-parent-chosen]')?.textContent).toBe('Herb Garden (MOC)');
    const preview = document.querySelector('[data-preview-text]')?.textContent ?? '';
    expect(preview).toContain(`#+parent: [[id:${HERB}][Herb Garden (MOC)]]\n`);
    await userEvent.click(screen.getByRole('button', { name: 'Create note' }));
    await t.written();
    const newId = await waitFor(() => {
      const m = /^#\/note\/(.+)$/u.exec(window.location.hash);
      if (!m) throw new Error('not opened yet');
      return decodeURIComponent(m[1] as string);
    });
    expect(fileOnRemote('people/robin_sample.org')).toBe(
      preview.replace('(new ID on create)', newId),
    );
    expect(fileOnRemote('maps/herb_garden.org')).toContain(`- [[id:${newId}][Robin Sample]]\n`);
  });
});

/** @vitest-environment jsdom */
/**
 * The quick search (search spec, "Quick search"; app-shell spec, "Search
 * shortcut"): the real app over the read-view fixture API, with the viewport's
 * width set through `matchMedia` (jsdom has none).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { IndexNode, IndexSnapshot } from '../api/client';
import { recentNotes } from '../read/recent';
import {
  appReady,
  installDialogPolyfill,
  installMatchMedia,
  type FakeDarkQuery,
} from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import { READ_VIEW, startFixtureApi, type FixtureApi } from '../../test/fixture-api';
import { isEditableTarget, shortcutTarget } from './quick-search';
import { QUICK_MAX_ROWS, quickAnnouncement, quickResults } from './quick-results';

let fx: FixtureApi;
let index: IndexSnapshot;
let mq: FakeDarkQuery;
let restoreDialog: () => void;

beforeAll(async () => {
  fx = await startFixtureApi(READ_VIEW);
  index = await fx.api.getIndex();
});
afterAll(async () => {
  await fx.close();
});
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '';
  mq = installMatchMedia(false);
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  mq.restore();
  restoreDialog();
  vi.restoreAllMocks();
});

/** The viewport's width, as `(min-width: Npx)` queries answer it. */
function setWidth(px: number) {
  const base = window.matchMedia;
  window.matchMedia = ((query: string) => {
    const m = /\(min-width:\s*(\d+)px\)/u.exec(query);
    if (!m) return base(query);
    return {
      matches: px >= Number(m[1]),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
}

async function renderApp(hash = '#/today') {
  act(() => {
    window.location.hash = hash;
  });
  render(
    <ThemeProvider>
      <App api={fx.api} />
    </ThemeProvider>,
  );
  await appReady();
  // The index and Recent are loaded.
  await waitFor(() => expect(document.querySelector('[data-recent-row]')).not.toBeNull());
  return userEvent.setup();
}

const opened = () => screen.findByRole('dialog', { name: 'Quick search' });
const box = () => screen.queryByRole('dialog', { name: 'Quick search' });
const combo = () => screen.getByRole('combobox', { name: 'Search titles and aliases' });
const options = () => within(screen.getByRole('listbox')).getAllByRole('option');
const optionTitles = () => options().map((o) => o.textContent ?? '');
const selected = () => options().filter((o) => o.getAttribute('aria-selected') === 'true');

const recentTitles = () => recentNotes(index, []).map((n) => n.title);

describe('opening the box (AC1, AC2)', () => {
  it('Cmd-K opens a modal box with the field focused, empty, on Recent', async () => {
    setWidth(1280);
    const user = await renderApp();
    expect(box()).toBeNull();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    expect(box()).not.toBeNull();
    expect(box()!.hasAttribute('open')).toBe(true);
    expect(document.activeElement).toBe(combo());
    expect((combo() as HTMLInputElement).value).toBe('');
    expect(within(box()!).getByRole('heading', { name: 'Recent' })).toBeTruthy();
    // The same notes, in the same order, as the sidebar's Recent list (capped at eight rows).
    const expected = recentTitles().slice(0, QUICK_MAX_ROWS);
    expect(expected.length).toBeGreaterThan(0);
    const rows = [...document.querySelectorAll('[data-quick-search] [data-row-title]')];
    expect(rows.map((r) => r.textContent)).toEqual(expected);
    expect(window.location.hash).toBe('#/today');
  });

  it('Ctrl-K and "/" open it too', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Control>}k{/Control}');
    await opened();
    expect(box()).not.toBeNull();
    await user.keyboard('{Escape}');
    expect(box()).toBeNull();
    await user.keyboard('/');
    await opened();
    expect(box()).not.toBeNull();
    // The slash opens the box; it is not typed into the field.
    expect((combo() as HTMLInputElement).value).toBe('');
  });

  it('does not open from an editable field: Find\'s own field keeps Cmd-K and "/"', async () => {
    setWidth(1280);
    const user = await renderApp('#/find');
    const field = await screen.findByRole('searchbox', { name: 'Search titles and aliases' });
    expect(document.activeElement).toBe(field);
    // Not taken: the key is not prevented, so the field or the browser keeps it.
    expect(fireEvent.keyDown(field, { key: 'k', metaKey: true })).toBe(true);
    expect(box()).toBeNull();
    await user.keyboard('a/b');
    expect(box()).toBeNull();
    expect((field as HTMLInputElement).value).toBe('a/b');
  });

  it('shortcutTarget: ignores an editor (contenteditable), a modifier it does not use and composition', () => {
    setWidth(1280);
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    const inner = document.createElement('span');
    editor.append(inner);
    document.body.append(editor);
    const key = (over: Partial<KeyboardEvent>) => ({
      key: 'k',
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      isComposing: false,
      defaultPrevented: false,
      target: document.body as EventTarget,
      ...over,
    });
    expect(shortcutTarget(key({}), 'wide')).toBe('overlay');
    // The editor's Mod-k is Insert link: never taken, whether the key is on the editor or inside it.
    expect(shortcutTarget(key({ target: editor }), 'wide')).toBeNull();
    expect(shortcutTarget(key({ target: inner }), 'wide')).toBeNull();
    expect(isEditableTarget(inner)).toBe(true);
    expect(shortcutTarget(key({ altKey: true }), 'wide')).toBeNull();
    expect(shortcutTarget(key({ shiftKey: true }), 'wide')).toBeNull();
    expect(shortcutTarget(key({ isComposing: true }), 'wide')).toBeNull();
    expect(shortcutTarget(key({ defaultPrevented: true }), 'wide')).toBeNull();
    expect(shortcutTarget(key({ key: '/', metaKey: false }), 'wide')).toBe('overlay');
    expect(shortcutTarget(key({ key: '/', metaKey: true }), 'wide')).toBeNull();
    expect(shortcutTarget(key({ key: 'j' }), 'wide')).toBeNull();
    // 768 to 1023px: Find. Below: nothing.
    expect(shortcutTarget(key({}), 'mid')).toBe('find');
    expect(shortcutTarget(key({}), 'narrow')).toBeNull();
    // Another modal dialog is open: the shortcut stays out of it.
    const other = document.createElement('dialog');
    other.setAttribute('open', '');
    document.body.append(other);
    expect(shortcutTarget(key({}), 'wide')).toBeNull();
    other.remove();
    editor.remove();
  });

  it('opens from the sidebar field without a shortcut and does not leave the page', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.click(
      within(document.querySelector('aside')!).getByRole('button', { name: 'Search notes…' }),
    );
    await opened();
    expect(window.location.hash).toBe('#/today');
  });

  it('always opens empty: no remembered query', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    await user.type(combo(), 'compost');
    expect((combo() as HTMLInputElement).value).toBe('compost');
    await user.keyboard('{Escape}');
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    expect((combo() as HTMLInputElement).value).toBe('');
    expect(within(box()!).getByRole('heading', { name: 'Recent' })).toBeTruthy();
  });
});

describe('the shortcuts by width (AC8)', () => {
  it('768 to 1023px: Cmd-K and "/" go to Find with its field focused, and show no box', async () => {
    setWidth(800);
    const user = await renderApp('#/today');
    await user.keyboard('{Meta>}k{/Meta}');
    expect(box()).toBeNull();
    await waitFor(() => expect(window.location.hash).toBe('#/find'));
    const field = await screen.findByRole('searchbox', { name: 'Search titles and aliases' });
    await waitFor(() => expect(document.activeElement).toBe(field));
    // On Find already: the key puts focus in the field again.
    (document.activeElement as HTMLElement).blur();
    await user.keyboard('/');
    expect(box()).toBeNull();
    expect(document.activeElement).toBe(field);
    expect((field as HTMLInputElement).value).toBe('');
  });

  it('below 768px: nothing changes', async () => {
    setWidth(390);
    const user = await renderApp('#/today');
    await user.keyboard('{Meta>}k{/Meta}');
    await user.keyboard('/');
    expect(box()).toBeNull();
    expect(window.location.hash).toBe('#/today');
  });

  it('tapping the Find tab while on Find focuses the field', async () => {
    setWidth(390);
    const user = await renderApp('#/find');
    const field = await screen.findByRole('searchbox', { name: 'Search titles and aliases' });
    field.blur();
    const tabBar = screen
      .getAllByRole('navigation', { name: 'Primary' })
      .find((n) => n.closest('aside') === null)!;
    await user.click(within(tabBar).getByRole('link', { name: 'Find' }));
    expect(document.activeElement).toBe(field);
    expect(window.location.hash).toBe('#/find');
  });
});

describe('searching (AC3)', () => {
  it('ranks with titleSearch; the first row is selected; Enter opens it', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    await user.type(combo(), 'compost');
    const titles = optionTitles();
    expect(titles[0]).toContain('Compost basics');
    expect(selected()).toHaveLength(1);
    expect(selected()[0]).toBe(options()[0]);
    await user.keyboard('{Enter}');
    expect(box()).toBeNull();
    await waitFor(() =>
      expect(window.location.hash).toBe(`#/note/${encodeURIComponent(fx.idOf('Compost basics'))}`),
    );
  });

  it('finds a note by alias and says which alias matched', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    await user.type(combo(), 'pat s.');
    expect(optionTitles()[0]).toContain('Pat Sample');
    expect(optionTitles()[0]).toContain('aka Pat S.');
  });

  it('arrow keys wrap: Up from the first row lands on the pinned last row, Down returns', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    await user.type(combo(), 'sample');
    const rows = options();
    expect(rows.length).toBeGreaterThan(2);
    const last = rows[rows.length - 1]!;
    expect(last.textContent).toContain('Search full text for “sample”');
    await user.keyboard('{ArrowUp}');
    expect(selected()).toEqual([last]);
    await user.keyboard('{ArrowDown}');
    expect(selected()).toEqual([rows[0]]);
    await user.keyboard('{ArrowDown}');
    expect(selected()).toEqual([rows[1]]);
  });

  it('the mouse does not move the selection; a click opens the row', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    await user.type(combo(), 'sample');
    const rows = options();
    await user.hover(rows[1]!);
    expect(selected()).toEqual([rows[0]]);
    await user.click(rows[1]!);
    expect(box()).toBeNull();
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/note\//u));
  });

  it('at most eight title rows, headed "Top 8 of N"; the full-text row stays last', () => {
    const many: IndexSnapshot = {
      ...index,
      nodes: Array.from({ length: 30 }, (_, i): IndexNode => ({
        id: `n${i}`,
        title: `Bulb ${String(i).padStart(3, '0')}`,
        aliases: [],
        file: `notes/n${i}.org`,
        level: 0,
        olp: null,
        tags: [],
        type: 'note',
      })),
    };
    const results = quickResults('bulb', many, []);
    expect(results.total).toBe(30);
    expect(results.items.filter((i) => i.kind === 'note')).toHaveLength(QUICK_MAX_ROWS);
    expect(results.items.at(-1)?.kind).toBe('text');
    expect(results.items.some((i) => i.kind === 'create')).toBe(false);
    expect(quickAnnouncement('bulb', results)).toBe('30 results, showing the top 8');
  });
});

describe('full text and Create (AC4, AC5)', () => {
  it('Search full text opens Find on Full text with the query, and the address is a plain #/find', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    await user.type(combo(), 'compost');
    await user.keyboard('{ArrowUp}{Enter}');
    expect(box()).toBeNull();
    const field = await screen.findByRole('searchbox', { name: 'Search note text' });
    expect((field as HTMLInputElement).value).toBe('compost');
    expect((screen.getByRole('radio', { name: 'Full text' }) as HTMLInputElement).checked).toBe(
      true,
    );
    await waitFor(() => expect(window.location.hash).toBe('#/find'));
    // Find's own state keeps what is typed from here.
    await user.type(field, 's');
    expect((field as HTMLInputElement).value).toBe('composts');
  });

  it('Create note shows only when nothing matches, and opens New with the query as title', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    await user.type(combo(), 'compost');
    expect(screen.queryByText(/Create note/u)).toBeNull();
    await user.clear(combo());
    await user.type(combo(), 'zzqx');
    expect(screen.getByText('No titles or aliases match “zzqx”')).toBeTruthy();
    const rows = options();
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Search full text for “zzqx”'),
      expect.stringContaining('Create note “zzqx”'),
    ]);
    await user.click(rows[1]!);
    expect(box()).toBeNull();
    await waitFor(() => expect(window.location.hash).toBe('#/new?title=zzqx'));
  });

  it('offline: Create note is disabled and says why; Enter on it does nothing; the cache is labelled', async () => {
    setWidth(1280);
    const user = await renderApp();
    vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => false);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    await user.type(combo(), 'zzqx');
    const create = options()[1]!;
    expect(create.getAttribute('aria-disabled')).toBe('true');
    expect(create.textContent).toContain('Creating notes needs a connection.');
    expect(create.getAttribute('aria-describedby')).not.toBeNull();
    await user.click(create);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(box()).not.toBeNull();
    expect(window.location.hash).toBe('#/today');
    expect(document.querySelector('[data-from-cache]')!.textContent).toMatch(
      /^From cache · updated /u,
    );
    // Full text stays available offline (Find searches the device's copy).
    expect(options()[0]!.getAttribute('aria-disabled')).toBeNull();
  });
});

describe('closing (AC6)', () => {
  it('Esc closes and returns focus to where it was', async () => {
    setWidth(1280);
    const user = await renderApp();
    const search = within(document.querySelector('aside')!).getByRole('button', {
      name: 'Search notes…',
    });
    search.focus();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    expect(box()).not.toBeNull();
    await user.keyboard('{Escape}');
    expect(box()).toBeNull();
    expect(document.activeElement).toBe(search);
  });

  it('a click on the scrim closes it and returns focus; a click inside does not', async () => {
    setWidth(1280);
    const user = await renderApp();
    const search = within(document.querySelector('aside')!).getByRole('button', {
      name: 'Search notes…',
    });
    await user.click(search);
    await opened();
    await user.click(screen.getByRole('listbox'));
    expect(box()).not.toBeNull();
    await user.click(box()!);
    expect(box()).toBeNull();
    expect(document.activeElement).toBe(search);
  });

  it('opening a note does not hand focus back to the opener (only a dismissal does)', async () => {
    setWidth(1280);
    const user = await renderApp();
    const search = within(document.querySelector('aside')!).getByRole('button', {
      name: 'Search notes…',
    });
    search.focus();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    await user.type(combo(), 'compost');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/note\//u));
    expect(box()).toBeNull();
    expect(document.activeElement).not.toBe(search);
  });

  it('Escape belongs to an input method that is composing', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    await user.type(combo(), 'compost');
    expect(fireEvent.keyDown(combo(), { key: 'Escape', isComposing: true })).toBe(true);
    expect(box()).not.toBeNull();
    expect((combo() as HTMLInputElement).value).toBe('compost');
    fireEvent.keyDown(combo(), { key: 'Escape' });
    expect(box()).toBeNull();
  });

  it('closes when the window shrinks below 1024px', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    expect(box()).not.toBeNull();
    setWidth(800);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(box()).toBeNull();
  });
});

describe('accessibility (AC9)', () => {
  it('is a combobox over one listbox, pointing at the selected option', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    const field = combo();
    const list = screen.getByRole('listbox');
    expect(field.getAttribute('aria-expanded')).toBe('true');
    expect(field.getAttribute('aria-controls')).toBe(list.id);
    expect(field.getAttribute('aria-autocomplete')).toBe('list');
    expect(field.getAttribute('aria-activedescendant')).toBe(options()[0]!.id);
    await user.type(field, 'sample');
    await user.keyboard('{ArrowDown}');
    expect(field.getAttribute('aria-activedescendant')).toBe(selected()[0]!.id);
    expect(selected()[0]).toBe(options()[1]);
    // Focus stays in the field; the rows hold none.
    expect(document.activeElement).toBe(field);
    // A modal dialog with a name, whose controls are not tab stops on the rows.
    expect(box()!.getAttribute('aria-label')).toBe('Quick search');
    expect(options().every((o) => o.querySelector('button, a') === null)).toBe(true);
  });

  it('keeps Tab inside the box', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    await user.type(combo(), 'sample');
    const clear = within(box()!).getByRole('button', { name: 'Clear search' });
    await user.tab();
    expect(document.activeElement).toBe(clear);
    await user.tab();
    expect(document.activeElement).toBe(combo());
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(clear);
  });

  it('announces the result count in a polite status region once typing settles', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    const status = () => box()!.querySelector('[role="status"]')!;
    expect(status().getAttribute('aria-live')).toBe('polite');
    await waitFor(() => expect(status().textContent).toMatch(/^Recent notes, \d+$/u));
    await user.type(combo(), 'compost');
    await waitFor(() => expect(status().textContent).toMatch(/^\d+ results?$/u));
    await user.clear(combo());
    await user.type(combo(), 'zzqx');
    await waitFor(() =>
      expect(status().textContent).toBe(
        'No titles or aliases match zzqx. Search full text or create a note.',
      ),
    );
  });

  it('draws the selected row so it survives forced colors, with 56px rows and a 44px field', async () => {
    setWidth(1280);
    const user = await renderApp();
    await user.keyboard('{Meta>}k{/Meta}');
    await opened();
    await user.type(combo(), 'sample');
    const row = selected()[0]!;
    expect(row.className).toContain('forced-colors:outline-2');
    expect(row.className).toContain('forced-colors:outline-current');
    expect(row.className).toContain('min-h-14');
    expect(combo().className).toContain('min-h-11');
  });
});

/** @vitest-environment jsdom */
/**
 * Tasks 7.1 and 7.3: the link picker component (specs/link-picker "Picker
 * sheet", "Default results", "Fuzzy search", "Type filters", "No match offers
 * creation"), with invented index nodes and a stub create handler.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { popoverPlacement } from '../components/Sheet';
import { installDialogPolyfill } from '../test-utils';
import { CREATE_ARRIVES, CREATE_NEEDS_CONNECTION, type CreateNoteHandler } from './create-note';
import { INDEX_FAILED, LinkPicker, RECENT_AND_RELATED, type LinkPickerProps } from './LinkPicker';
import { EDITED_TEXT, NOW, PICKER_NODES } from './picker-fixture';
import { recentAndRelated } from './picker-model';
import { addDays, dayIdOf, orgIdLink } from '@org-roam-pocket/org';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
  setOnline(true);
});
afterEach(() => {
  cleanup();
  restoreDialog();
  setOnline(true);
});

function setOnline(on: boolean) {
  Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });
  window.dispatchEvent(new Event(on ? 'online' : 'offline'));
}

const related = recentAndRelated({
  nodes: PICKER_NODES,
  viewed: [{ id: 'n-person', at: 1 }],
  noteId: 'n-edit',
  file: 'permanent/raised_bed_notes.org',
  text: EDITED_TEXT,
  now: NOW,
});

function open(props: Partial<LinkPickerProps> = {}) {
  const onPick = vi.fn();
  const onClose = vi.fn();
  render(
    <LinkPicker
      open
      nodes={PICKER_NODES}
      related={related}
      onPick={onPick}
      onClose={onClose}
      {...props}
    />,
  );
  const field = screen.getByRole('combobox', { name: 'Search titles and aliases' });
  return { onPick, onClose, field };
}

const options = () => screen.queryAllByRole('option');
const titlesOf = () => options().map((o) => o.querySelector('[data-row-title]')?.textContent ?? '');

describe('link picker sheet (task 7.1)', () => {
  it('spec: Open from the accessory bar: focus in the search field, sheet with grab handle', () => {
    const { field } = open();
    expect(document.activeElement).toBe(field);
    const dialog = screen.getByRole('dialog', { name: 'Insert link' });
    expect(dialog.dataset.presentation).toBe('dialog');
    expect(dialog.querySelector('[data-grab-handle]')).not.toBeNull();
    // Chips in spec order.
    const chips = within(screen.getByRole('group', { name: 'Note type' })).getAllByRole('button');
    expect(chips.map((c) => c.textContent)).toEqual([
      'All',
      'People',
      'MOCs',
      'Notes',
      'Books',
      'Journal',
    ]);
  });

  it('wide screens with an anchor: a popover at the cursor', () => {
    open({ anchor: { left: 200, top: 300, bottom: 320 } });
    const dialog = screen.getByRole('dialog', { name: 'Insert link' });
    expect(dialog.dataset.presentation).toBe('popover');
    expect(dialog.style.getPropertyValue('--pop-left')).toBe('200px');
    expect(dialog.style.getPropertyValue('--pop-top')).toBe('328px');
  });

  it('popover placement: below the cursor, or above it when the room is there', () => {
    expect(popoverPlacement({ left: 900, top: 100, bottom: 120 }, 1280, 800)).toEqual({
      '--pop-left': '816px',
      '--pop-top': '128px',
      '--pop-max': '560px',
    });
    expect(popoverPlacement({ left: 10, top: 600, bottom: 620 }, 1280, 800)).toEqual({
      '--pop-left': '16px',
      '--pop-bottom': '208px',
      '--pop-max': '560px',
    });
  });

  it('a short window keeps the popover at the cursor: on the roomier side, as tall as that side', () => {
    // 1280 x 400 with the cursor mid-window: 166 px above and below.
    expect(popoverPlacement({ left: 200, top: 190, bottom: 210 }, 1280, 400)).toEqual({
      '--pop-left': '200px',
      '--pop-top': '218px',
      '--pop-max': '166px',
    });
    // Lower down, more room above: the popover sits above the cursor's line.
    expect(popoverPlacement({ left: 200, top: 300, bottom: 320 }, 1280, 400)).toEqual({
      '--pop-left': '200px',
      '--pop-bottom': '108px',
      '--pop-max': '276px',
    });
    const height = Object.getOwnPropertyDescriptor(window, 'innerHeight');
    Object.defineProperty(window, 'innerHeight', { value: 400, configurable: true });
    onTestFinished(() => {
      if (height) Object.defineProperty(window, 'innerHeight', height);
    });
    open({ anchor: { left: 200, top: 190, bottom: 210 } });
    const dialog = screen.getByRole('dialog', { name: 'Insert link' });
    expect(dialog.dataset.presentation).toBe('popover');
    expect(dialog.style.getPropertyValue('--pop-max')).toBe('166px');
  });

  it('the results never shrink below 110 px with two rows or more, nor below their own height', async () => {
    const { field } = open();
    const results = () =>
      screen.getByRole('dialog').querySelector<HTMLElement>('[data-picker-results]')!;
    const classes = () => results().className.split(/\s+/);
    // Recent and related: several rows, so the minimum is two rows' worth.
    expect(options().length).toBeGreaterThan(1);
    expect(classes()).toContain('min-h-[110px]');
    expect(classes()).not.toContain('shrink-0');
    // One row: it does not shrink at all (its own height is less than 110 px).
    await userEvent.type(field, 'Sample Note');
    expect(options()).toHaveLength(1);
    expect(classes()).toContain('shrink-0');
    expect(classes()).not.toContain('min-h-[110px]');
    // No match: the Create row block does not shrink either.
    await userEvent.clear(field);
    await userEvent.type(field, 'Mulch depth');
    expect(screen.getByRole('button', { name: /Create note/ })).toBeTruthy();
    expect(results().contains(screen.getByRole('button', { name: /Create note/ }))).toBe(true);
    expect(classes()).toContain('shrink-0');
  });

  it('phones: the sheet sits on the on-screen keyboard (visualViewport)', () => {
    const vv = Object.assign(new EventTarget(), { height: 500, offsetTop: 0 });
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
    try {
      open();
      const dialog = screen.getByRole('dialog', { name: 'Insert link' });
      expect(dialog.style.getPropertyValue('--kb')).toBe('344px');
    } finally {
      Object.defineProperty(window, 'visualViewport', { value: undefined, configurable: true });
    }
  });

  it('spec: Empty query: "Recent and related", each row with a type label and title', () => {
    open();
    expect(screen.getByRole('heading', { name: RECENT_AND_RELATED })).toBeTruthy();
    // Decision 51: the parent MOC first, then recent, linked, yesterday last.
    expect(titlesOf()).toEqual([
      'Kitchen Garden (MOC)',
      'Robin Placeholder',
      'Soil testing',
      'Watering schedule',
      'December, 14 2026 (Mon)',
    ]);
    for (const o of options()) expect(o.querySelector('[data-type-label]')).not.toBeNull();
    expect(options().length).toBeLessThanOrEqual(12);
    // A heading node says which note it is in.
    expect(options()[3]!.textContent).toContain('in Soil testing');
  });

  it('starts from the query typed after [[', () => {
    const { field } = open({ initialQuery: 'soil' });
    expect(field).toHaveProperty('value', 'soil');
    expect(titlesOf()[0]).toBe('Soil testing');
  });

  it('spec: Match through an alias: title with "aka <alias>" beneath (decision 29/59)', async () => {
    const { field, onPick } = open();
    await userEvent.type(field, 'SN');
    const row = options()[0]!;
    expect(row.textContent).toContain('Sample Note');
    expect(row.textContent).toContain('aka SN');
    expect(row.textContent).not.toContain('alias:');
    await userEvent.click(row);
    expect(onPick).toHaveBeenCalledWith({ id: 'n-sample', description: 'SN' });
  });

  it('picking a title match describes the link with the title', async () => {
    const { field, onPick } = open();
    await userEvent.type(field, 'Sample');
    await userEvent.click(options()[0]!);
    expect(onPick).toHaveBeenCalledWith({ id: 'n-sample', description: 'Sample Note' });
  });

  it('spec: MOC filter: only moc notes are listed', async () => {
    const { field } = open();
    await userEvent.click(screen.getByRole('button', { name: 'MOCs' }));
    expect(titlesOf()).toEqual(['Kitchen Garden (MOC)', 'Pantry Shelf (MOC)']);
    await userEvent.type(field, 'a');
    expect(options().length).toBeGreaterThan(0);
    expect(options().every((o) => o.textContent?.includes('MOC'))).toBe(true);
    expect(titlesOf().every((t) => t.endsWith('(MOC)'))).toBe(true);
  });

  it('Journal chip: picking a day hands over its date ID', async () => {
    const { onPick } = open();
    await userEvent.click(screen.getByRole('button', { name: 'Journal' }));
    await userEvent.click(options().find((o) => o.textContent?.includes('09 2026'))!);
    expect(onPick).toHaveBeenCalledWith({
      id: '2026-12-09',
      description: 'December, 09 2026 (Wed)',
    });
  });

  it('decision 57: typed results leave out the note being edited, not its headings', async () => {
    const { field } = open({ noteId: 'n-edit' });
    await userEvent.type(field, 'raised bed');
    expect(titlesOf()).toEqual(['Raised bed sizes']);
    expect(options()[0]!.textContent).toContain('in Raised bed notes');
    // The Notes chip's A–Z list leaves it out too.
    await userEvent.clear(field);
    await userEvent.click(screen.getByRole('button', { name: 'Notes' }));
    expect(titlesOf()).not.toContain('Raised bed notes');
    expect(titlesOf()).toContain('Raised bed sizes');
  });

  it('decision 53: the Journal chip finds days by ISO date, a prefix of one, and yesterday', async () => {
    const { field, onPick } = open({ now: NOW });
    await userEvent.click(screen.getByRole('button', { name: 'Journal' }));
    await userEvent.type(field, '2026-12');
    expect(titlesOf()).toEqual(['December, 09 2026 (Wed)', 'December, 14 2026 (Mon)']);
    await userEvent.clear(field);
    await userEvent.type(field, 'yesterday');
    expect(titlesOf()).toEqual(['December, 14 2026 (Mon)']);
    // Picked by date text: the link is described by the day's title.
    await userEvent.click(options()[0]!);
    expect(onPick).toHaveBeenCalledWith({
      id: '2026-12-14',
      description: 'December, 14 2026 (Mon)',
    });
  });

  it("spec: Link to yesterday (journal-today: the link ID is yesterday's date)", async () => {
    const { onPick } = open();
    // "Recent and related" lists yesterday's day last (decision 51).
    const yesterday = options().at(-1)!;
    expect(yesterday.textContent).toContain('December, 14 2026 (Mon)');
    await userEvent.click(yesterday);
    expect(onPick).toHaveBeenCalledWith({
      id: '2026-12-14',
      description: 'December, 14 2026 (Mon)',
    });
    expect(orgIdLink({ id: '2026-12-14', description: 'December, 14 2026 (Mon)' })).toBe(
      '[[id:2026-12-14][December, 14 2026 (Mon)]]',
    );
    expect(addDays(dayIdOf(NOW), -1)).toBe('2026-12-14');
  });

  it('a journal day matched by an alias is still described by its title (batch 9)', async () => {
    const nodes = PICKER_NODES.map((n) =>
      n.id === '2026-12-14' ? { ...n, aliases: ['Frost day'] } : n,
    );
    const { field, onPick } = open({ nodes });
    await userEvent.type(field, 'Frost day');
    await userEvent.click(options()[0]!);
    expect(onPick).toHaveBeenCalledWith({
      id: '2026-12-14',
      description: 'December, 14 2026 (Mon)',
    });
  });

  it('a journal day whose file still has a UUID ID is linked by its date (Q108)', async () => {
    const uuidDay = {
      ...PICKER_NODES.find((n) => n.id === '2026-12-09')!,
      id: `cccccccc-0000-4000-8000-${'000000000011'}`,
      title: 'December, 11 2026 (Fri)',
      file: 'journal/2026-12-11.org',
    };
    const { field, onPick } = open({ nodes: [...PICKER_NODES, uuidDay] });
    await userEvent.type(field, 'December, 11');
    await userEvent.click(options()[0]!);
    expect(onPick).toHaveBeenCalledWith({
      id: '2026-12-11',
      description: 'December, 11 2026 (Fri)',
    });
    expect(orgIdLink({ id: '2026-12-11', description: 'December, 11 2026 (Fri)' })).toBe(
      '[[id:2026-12-11][December, 11 2026 (Fri)]]',
    );
  });

  it('arrow keys move through the rows and Enter picks', async () => {
    const { field, onPick } = open();
    await userEvent.type(field, 'o');
    expect(field.getAttribute('aria-activedescendant')).toBe(options()[0]!.id);
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(options()[1]!.getAttribute('aria-selected')).toBe('true');
    expect(field.getAttribute('aria-activedescendant')).toBe(options()[1]!.id);
    const second = titlesOf()[1];
    fireEvent.keyDown(field, { key: 'Enter' });
    const picked = PICKER_NODES.find((n) => n.title === second)!;
    expect(onPick).toHaveBeenCalledWith({ id: picked.id, description: picked.title });
  });

  /**
   * jsdom has no layout: a small model of the picker. The sheet content shows
   * `contentHeight` px; the field, chips and heading take the first 130 px of it,
   * then the results (`resultsHeight` px tall) with 56 px rows. Both scroll.
   */
  function fakeLayout({ contentHeight = 600, resultsHeight = 112 } = {}) {
    const row = 56;
    const head = 130;
    const style = document.createElement('style');
    style.textContent = '[data-sheet-content], [data-picker-results] { overflow-y: auto; }';
    document.head.append(style);
    const content = () => document.querySelector<HTMLElement>('[data-sheet-content]')!;
    const results = () => document.querySelector<HTMLElement>('[data-picker-results]')!;
    const count = () => results().querySelectorAll('[role="option"]').length;
    const rect = (top: number, height: number) => new DOMRect(0, top, 400, height);
    const resultsTop = () => head - content().scrollTop;
    const saved = (['scrollHeight', 'clientHeight'] as const).map(
      (k) => [k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)] as const,
    );
    const originalRect = Element.prototype.getBoundingClientRect;
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get(this: HTMLElement) {
        if (this.hasAttribute('data-picker-results')) return count() * row;
        if (this.hasAttribute('data-sheet-content')) return head + resultsHeight;
        return 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get(this: HTMLElement) {
        if (this.hasAttribute('data-picker-results')) return resultsHeight;
        if (this.hasAttribute('data-sheet-content')) return contentHeight;
        return 0;
      },
    });
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.hasAttribute('data-sheet-content')) return rect(0, contentHeight);
      if (this.hasAttribute('data-picker-results')) return rect(resultsTop(), resultsHeight);
      if (this.getAttribute('role') === 'option') {
        const i = [...this.parentElement!.children].indexOf(this);
        return rect(resultsTop() + i * row - results().scrollTop, row);
      }
      return rect(0, 0);
    };
    onTestFinished(() => {
      style.remove();
      Element.prototype.getBoundingClientRect = originalRect;
      for (const [k, d] of saved) {
        if (d) Object.defineProperty(HTMLElement.prototype, k, d);
        else Reflect.deleteProperty(HTMLElement.prototype, k);
      }
    });
    /** The active row lies inside both the results and the sheet content, as drawn. */
    const activeShown = () => {
      const active = options().find((o) => o.getAttribute('aria-selected') === 'true')!;
      const r = active.getBoundingClientRect();
      const box = results().getBoundingClientRect();
      return r.top >= Math.max(0, box.top) && r.bottom <= Math.min(contentHeight, box.bottom);
    };
    return { row, content, results, activeShown };
  }

  it('the results scroll by themselves: the field and chips stay outside that scroll', () => {
    const { field } = open();
    const results = screen.getByRole('dialog').querySelector<HTMLElement>('[data-picker-results]')!;
    expect(results.className).toContain('overflow-y-auto');
    expect(results.contains(screen.getByRole('listbox'))).toBe(true);
    expect(results.contains(field)).toBe(false);
    expect(results.contains(screen.getByRole('group', { name: 'Note type' }))).toBe(false);
    // The sheet lays its content out as a column so the results can shrink.
    const content = screen.getByRole('dialog').querySelector('[data-sheet-content]')!;
    expect(content.className).toMatch(/(^|\s)flex-col(\s|$)/);
  });

  it('keyboard navigation scrolls only the results to the active row, wrapping too', async () => {
    const { row, content, results, activeShown } = fakeLayout();
    const { field } = open();
    await userEvent.type(field, 'o');
    const n = options().length;
    expect(n).toBeGreaterThan(3);
    // ArrowUp from the first row wraps to the last: the results scroll to its bottom.
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    expect(options()[n - 1]!.getAttribute('aria-selected')).toBe('true');
    expect(results().scrollTop).toBe(n * row - 112);
    expect(activeShown()).toBe(true);
    // Back to the first row: the results scroll to the top.
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(results().scrollTop).toBe(0);
    for (let i = 1; i < n; i++) {
      fireEvent.keyDown(field, { key: 'ArrowDown' });
      expect(activeShown()).toBe(true);
    }
    // The sheet content fits, so it never scrolls: the field stays in view.
    expect(content().scrollTop).toBe(0);
  });

  it('in a window too short for the whole picker the content scrolls too, so the active row is seen and picked', async () => {
    // 187 px of content: the results start at 130 px, so most of them are below its edge.
    const { content, activeShown } = fakeLayout({ contentHeight: 187 });
    const { field, onPick } = open();
    await userEvent.type(field, 'o');
    const n = options().length;
    for (let i = 1; i < n; i++) {
      fireEvent.keyDown(field, { key: 'ArrowDown' });
      expect(activeShown()).toBe(true);
    }
    expect(content().scrollTop).toBeGreaterThan(0);
    const last = titlesOf()[n - 1];
    fireEvent.keyDown(field, { key: 'Enter' });
    const picked = PICKER_NODES.find((x) => x.title === last)!;
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: picked.id }));
    // Back up to the first row: shown again.
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(activeShown()).toBe(true);
  });

  it('a new query or type shows the new first (active) row: the results return to the top', async () => {
    fakeLayout();
    const { field } = open();
    await userEvent.type(field, 'o');
    const results = screen.getByRole('dialog').querySelector<HTMLElement>('[data-picker-results]')!;
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    expect(results.scrollTop).toBeGreaterThan(0);
    await userEvent.type(field, 'r');
    expect(results.scrollTop).toBe(0);
    expect(field.getAttribute('aria-activedescendant')).toBe(options()[0]!.id);
    await userEvent.type(field, '{Backspace}');
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    expect(results.scrollTop).toBeGreaterThan(0);
    const chip = within(screen.getByRole('group', { name: 'Note type' })).getAllByRole(
      'button',
    )[1]!;
    await userEvent.click(chip);
    expect(results.scrollTop).toBe(0);
  });

  it('returning to an earlier query, type or an empty field makes the first row active again', async () => {
    const { field, onPick } = open();
    const first = () => {
      expect(field.getAttribute('aria-activedescendant')).toBe(options()[0]!.id);
      expect(options()[0]!.getAttribute('aria-selected')).toBe('true');
    };
    await userEvent.type(field, 'o');
    const firstTitle = titlesOf()[0];
    expect(options().length).toBeGreaterThan(2);
    // Wrap to the last row, refine, then go back to the same query.
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    expect(options().at(-1)!.getAttribute('aria-selected')).toBe('true');
    await userEvent.type(field, 'r');
    await userEvent.type(field, '{Backspace}');
    first();
    // Away to another type and back to All.
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    await userEvent.click(screen.getByRole('button', { name: 'People' }));
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    first();
    // Clearing the field and typing the same query again.
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    await userEvent.type(field, 'o');
    first();
    // Enter picks the visible first row, not the one that was active before.
    fireEvent.keyDown(field, { key: 'Enter' });
    const picked = PICKER_NODES.find((n) => n.title === firstTitle)!;
    expect(onPick).toHaveBeenCalledWith({ id: picked.id, description: picked.title });
  });

  it('Enter and arrows during an IME composition are left to the composition', async () => {
    const { field, onPick } = open();
    await userEvent.type(field, 'o');
    fireEvent.keyDown(field, { key: 'ArrowDown', isComposing: true });
    expect(options()[0]!.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 });
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledOnce();
  });

  it('Escape cancels without picking', async () => {
    const { onPick, onClose } = open();
    const dialog = screen.getByRole('dialog', { name: 'Insert link' });
    act(() => {
      dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    });
    expect(onClose).toHaveBeenCalledOnce();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('when the index failed it says so and offers Retry (as Find does)', async () => {
    const onRetryIndex = vi.fn();
    const { field } = open({ nodes: null, related: [], indexError: true, onRetryIndex });
    expect(screen.getByText(INDEX_FAILED, { selector: 'p:not([role="status"])' })).toBeTruthy();
    expect(screen.getByText('Check the connection and try again.')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(INDEX_FAILED);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetryIndex).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(field);
  });

  it('while the index loads, nothing then a placeholder then the status (tasks.md 3.3)', () => {
    vi.useFakeTimers();
    try {
      open({ nodes: null, related: [] });
      expect(screen.queryByText('Loading notes…')).toBeNull();
      expect(document.querySelector('[data-placeholder]')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(document.querySelector('[data-placeholder="rows"]')).toBeTruthy();
      expect(screen.queryByText('Loading notes…')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(1800);
      });
      expect(screen.getAllByText('Loading notes…').length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('create from the picker (task 7.3)', () => {
  it('offers "Create note “<query>”" when nothing matches', async () => {
    const { field } = open();
    await userEvent.type(field, 'zzqx');
    expect(options()).toHaveLength(0);
    expect(document.querySelector('[data-no-match]')?.textContent).toBe(
      'No titles or aliases match “zzqx”',
    );
    expect(screen.getByRole('button', { name: 'Create note “zzqx”' })).toBeTruthy();
  });

  it('the default stub says creation arrives in batch 8 and inserts nothing', async () => {
    const { field, onPick } = open();
    await userEvent.type(field, 'zzqx');
    await userEvent.click(screen.getByRole('button', { name: 'Create note “zzqx”' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', CREATE_ARRIVES);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('spec: Create from the picker: the new note is handed over as an id link', async () => {
    const createNote = vi.fn<CreateNoteHandler>(() =>
      // Creation may settle on another title than the query (the template step).
      Promise.resolve({ kind: 'created', id: 'new-1', title: 'Mulch depth (beds)' }),
    );
    const { field, onPick } = open({ createNote });
    await userEvent.type(field, 'Mulch depth');
    await userEvent.click(screen.getByRole('button', { name: 'Create note “Mulch depth”' }));
    expect(createNote).toHaveBeenCalledWith('Mulch depth');
    await vi.waitFor(() =>
      expect(onPick).toHaveBeenCalledWith({ id: 'new-1', description: 'Mulch depth (beds)' }),
    );
  });

  it('a cancelled creation keeps the picker open and inserts nothing', async () => {
    const createNote = vi.fn<CreateNoteHandler>(() => Promise.resolve({ kind: 'cancelled' }));
    const { field, onPick, onClose } = open({ createNote });
    await userEvent.type(field, 'zzqx');
    // Tapped: focus leaves the field for the button while creation runs.
    await userEvent.click(screen.getByRole('button', { name: 'Create note “zzqx”' }));
    expect(createNote).toHaveBeenCalledWith('zzqx');
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: 'Create note “zzqx”' })).toBeTruthy(),
    );
    expect(onPick).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Insert link' })).toBeTruthy();
    expect(document.activeElement).toBe(field);
  });

  it('a creation that ends after the picker closed, or after a new picker opened, inserts nothing', async () => {
    let finish: (r: Awaited<ReturnType<CreateNoteHandler>>) => void = () => undefined;
    const createNote = vi.fn<CreateNoteHandler>(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const onPick = vi.fn();
    const onClose = vi.fn();
    const props = { nodes: PICKER_NODES, related, createNote, onPick, onClose };
    const { rerender } = render(<LinkPicker open {...props} />);
    const field = screen.getByRole('combobox', { name: 'Search titles and aliases' });
    await userEvent.type(field, 'zzqx{Enter}');
    expect(createNote).toHaveBeenCalledOnce();
    // Escape: the parent closes the picker; then a new `[[` picker opens.
    rerender(<LinkPicker open={false} {...props} />);
    rerender(<LinkPicker open initialQuery="" {...props} />);
    await act(async () => {
      finish({ kind: 'created', id: 'late-1', title: 'Late note' });
      await Promise.resolve();
    });
    expect(onPick).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Insert link' })).toBeTruthy();
  });

  it('spec: Offline creation: disabled with "Creating notes needs a connection"', async () => {
    setOnline(false);
    const createNote = vi.fn<CreateNoteHandler>();
    const { field } = open({ createNote });
    await userEvent.type(field, 'zzqx');
    const button = screen.getByRole('button', { name: 'Create note “zzqx”' });
    expect(button).toHaveProperty('disabled', true);
    expect(screen.getByText(CREATE_NEEDS_CONNECTION)).toBeTruthy();
    expect(button.getAttribute('aria-describedby')).toBe(
      screen.getByText(CREATE_NEEDS_CONNECTION).id,
    );
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(createNote).not.toHaveBeenCalled();
  });

  it('decision 56: "Create note" is offered below the results too', async () => {
    const createNote = vi.fn<CreateNoteHandler>(() => Promise.resolve({ kind: 'cancelled' }));
    const { field, onPick } = open({ createNote });
    await userEvent.type(field, 'Soil');
    expect(titlesOf()[0]).toBe('Soil testing');
    expect(document.querySelector('[data-no-match]')).toBeNull();
    const create = screen.getByRole('button', { name: 'Create note “Soil”' });
    // Below the list of results.
    const list = screen.getByRole('listbox');
    expect(list.compareDocumentPosition(create) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Enter still picks the highlighted result, not the create row.
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledWith({ id: 'n-soil', description: 'Soil testing' });
    expect(createNote).not.toHaveBeenCalled();
    await userEvent.click(create);
    expect(createNote).toHaveBeenCalledWith('Soil');
  });

  it('decision 56: no create row when a result has exactly the query as its title (case ignored)', async () => {
    const { field } = open();
    await userEvent.type(field, 'soil TESTING');
    expect(titlesOf()[0]).toBe('Soil testing');
    expect(screen.queryByRole('button', { name: /^Create note/u })).toBeNull();
    // An alias equal to the query does not count: SN is only an alias.
    await userEvent.clear(field);
    await userEvent.type(field, 'SN');
    expect(screen.getByRole('button', { name: 'Create note “SN”' })).toBeTruthy();
    // Empty query: Recent and related, no create row.
    await userEvent.clear(field);
    expect(screen.queryByRole('button', { name: /^Create note/u })).toBeNull();
  });

  it('decision 56: offline, the create row below the results is disabled with the same sentence', async () => {
    setOnline(false);
    const { field } = open();
    await userEvent.type(field, 'Soil');
    expect(options().length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Create note “Soil”' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByText(CREATE_NEEDS_CONNECTION)).toBeTruthy();
  });

  it('with a chip, other types’ matches are pointed out', async () => {
    const { field } = open();
    await userEvent.click(screen.getByRole('button', { name: 'Books' }));
    await userEvent.type(field, 'Soil');
    expect(screen.getByText(/Other types have 1 match: choose All\./)).toBeTruthy();
  });
});

/** @vitest-environment jsdom */
/**
 * Task 4.4: the outline column on wide screens and the Read/Edit toggle
 * scaffold, as component tests of the note screen (in-memory API).
 */
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type NoteResponse, type NotesApi } from '../api/client';
import { ShellChromeContext } from '../shell/chrome';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { NOTE_NOT_FOUND, NoteScreen } from './NoteScreen';
import { buildLookup } from './lookup';
import { NOTE, api as noteApi, lookup, renderNote } from './note-fixture';
import { MOC_ADD_UNTAGGED, MOC_EMPTY, RailParent } from './Sections';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

describe('outline column and Read/Edit toggle (task 4.4)', () => {
  it('opens in Read mode; Edit shows the editor and Read returns', async () => {
    await renderNote();
    expect((screen.getByRole('radio', { name: 'Read' }) as HTMLInputElement).checked).toBe(true);
    const body = () => document.querySelector('[data-note-body]');
    expect(body()).not.toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    expect(body()).toBeNull();
    await screen.findByRole('textbox', { name: 'Note text' });
    await userEvent.click(screen.getByRole('radio', { name: 'Read' }));
    expect(body()).not.toBeNull();
  });

  it('the outline lists headings by level, is shown only from 1024px, and jumps to a heading', async () => {
    await renderNote();
    const outline = screen.getByRole('navigation', { name: 'Outline' });
    expect(outline.parentElement!.className).toMatch(/(^|\s)hidden(\s|$)/u);
    expect(outline.parentElement!.className).toContain('lg:block');
    const items = within(outline).getAllByRole('button');
    expect(items.map((b) => [b.textContent, b.style.paddingLeft])).toEqual([
      ['Plants', '8px'],
      ['Marginal', '22px'],
      ['Wildlife', '8px'],
    ]);
    const target = document.getElementById('h-wildlife')!;
    const scroll = vi.fn();
    target.scrollIntoView = scroll;
    await userEvent.click(items[2]!);
    expect(scroll).toHaveBeenCalledOnce();
  });

  it('wide layout: body and side column side by side at lg, backlinks in the side column', async () => {
    await renderNote();
    const grid = document.querySelector('[data-note]')!;
    expect(grid.className).toContain('rail:grid');
    expect(grid.className).toContain('rail:grid-cols-[minmax(0,1fr)_19rem]');
    expect(grid.parentElement!.className).toContain('@container/note');
    const aside = screen.getByRole('complementary', { name: 'About this note' });
    expect(within(aside).getByRole('heading', { name: /Linked from/u })).toBeTruthy();
    expect(within(aside).getByText('Dug the Sample Pond.')).toBeTruthy();
  });

  it('C37: the side column is PARENT (a link to the parent MOC), then OUTLINE, then LINKED FROM; PARENT is wide-only', async () => {
    const MAP: NoteResponse = {
      ...NOTE,
      id: 'map-1',
      title: 'Sample Ponds (MOC)',
      file: 'maps/sample_ponds.org',
      type: 'moc',
      tags: ['moc'],
      backlinks: [],
    };
    const text = NOTE.text.replace(
      '#+created:',
      '#+parent: [[id:map-1][Sample Ponds (MOC)]]\n#+created:',
    );
    render(
      <NoteScreen
        id="note-1"
        api={noteApi({ ...NOTE, text })}
        lookup={buildLookup({ nodes: [NOTE, MAP] })}
        onOpen={() => undefined}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
    const aside = screen.getByRole('complementary', { name: 'About this note' });
    expect(
      within(aside)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(['Parent', 'Outline', expect.stringMatching(/^Linked from/u)]);
    const parent = aside.querySelector('[data-rail-parent]')!;
    expect(within(aside).getByRole('heading', { name: 'Parent' }).className).toContain('uppercase');
    const link = within(parent as HTMLElement).getByRole('link', { name: 'Sample Ponds (MOC)' });
    expect(link.getAttribute('href')).toBe('#/note/map-1');
    expect(link.className).toContain('text-accent');
    // Below 1024px the section is hidden, as the outline is: phones are unchanged.
    expect(parent.parentElement!.className).toMatch(/(^|\s)hidden(\s|$)/u);
    expect(parent.parentElement!.className).toContain('lg:block');
  });

  it('C37: a note without a parent MOC has no PARENT section', async () => {
    await renderNote();
    const aside = screen.getByRole('complementary', { name: 'About this note' });
    expect(aside.querySelector('[data-rail-parent]')).toBeNull();
    expect(within(aside).queryByRole('heading', { name: 'Parent' })).toBeNull();
  });

  it('C37: a resolved parent with no ID is accent text, not a link', () => {
    render(<RailParent parent={{ id: null, title: 'Sample Map (MOC)', resolved: true }} />);
    const parent = document.querySelector<HTMLElement>('[data-rail-parent]')!;
    expect(within(parent).queryByRole('link')).toBeNull();
    const text = within(parent).getByText('Sample Map (MOC)');
    expect(text.className).toContain('text-accent');
    expect(text.hasAttribute('data-missing')).toBe(false);
    expect(text.className).not.toContain('decoration-dashed');
  });

  it('C37: a missing parent is marked missing, with a dashed underline and no link', () => {
    render(<RailParent parent={{ id: 'gone-1', title: 'Sample Lost Map', resolved: false }} />);
    const parent = document.querySelector<HTMLElement>('[data-rail-parent]')!;
    expect(within(parent).queryByRole('link')).toBeNull();
    const text = within(parent).getByText('Sample Lost Map');
    expect(text.hasAttribute('data-missing')).toBe(true);
    expect(text.className).toContain('underline');
    expect(text.className).toContain('decoration-dashed');
    expect(text.className).not.toContain('text-accent');
  });

  it('a note that cannot be loaded shows an error; Retry fetches it again', async () => {
    const getNote = vi
      .fn<NotesApi['getNote']>()
      .mockRejectedValueOnce(new ApiError(404, 'not found'))
      .mockResolvedValueOnce(NOTE);
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      getNote,
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    render(<NoteScreen id="note-1" api={api} lookup={lookup} onOpen={() => undefined} />);
    expect(await screen.findByText(NOTE_NOT_FOUND)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sample Pond' })).toBeTruthy();
    expect(getNote).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(NOTE_NOT_FOUND)).toBeNull();
  });

  it('in the shell, Back and the status stay while loading and on a load error, then the header row replaces them', async () => {
    let fail: (e: unknown) => void = () => undefined;
    const getNote = vi
      .fn<NotesApi['getNote']>()
      .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
      .mockResolvedValueOnce(NOTE);
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      getNote,
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    render(
      <ShellChromeContext.Provider
        value={{ status: { kind: 'saved' }, back: { label: 'Find', onBack: () => undefined } }}
      >
        <NoteScreen id="note-1" api={api} lookup={lookup} onOpen={() => undefined} />
      </ShellChromeContext.Provider>,
    );
    const rows = () => document.querySelectorAll('[data-screen-row], [data-note-row]');
    const shellBits = () => ({
      back: screen.queryAllByRole('button', { name: 'Back to Find' }).length,
      status: document.querySelectorAll('[data-status="saved"]').length,
    });
    // Loading: nothing visible yet (AC1 quiet phase), the shell bits untouched.
    expect(rows()).toHaveLength(1);
    expect(shellBits()).toEqual({ back: 1, status: 1 });
    // A load error: the empty state keeps the h1, the row stays above it.
    await act(async () => fail(new ApiError(404, 'not found')));
    expect(await screen.findByText(NOTE_NOT_FOUND)).toBeTruthy();
    expect(shellBits()).toEqual({ back: 1, status: 1 });
    expect(rows()).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    // Loaded: exactly one row, the note header's.
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sample Pond' })).toBeTruthy();
    expect(shellBits()).toEqual({ back: 1, status: 1 });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]!.hasAttribute('data-note-row')).toBe(true);
  });

  it('tasks.md 3.1: nothing for 200 ms, then a note placeholder, then the status, with Back kept focused', async () => {
    vi.useFakeTimers();
    let resolveNote: (n: NoteResponse) => void = () => undefined;
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      getNote: () => new Promise<NoteResponse>((r) => (resolveNote = r)),
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    try {
      render(
        <ShellChromeContext.Provider
          value={{ status: { kind: 'saved' }, back: { label: 'Find', onBack: () => undefined } }}
        >
          <NoteScreen id="note-1" api={api} lookup={lookup} onOpen={() => undefined} />
        </ShellChromeContext.Provider>,
      );
      const back = screen.getByRole('button', { name: 'Back to Find' });
      back.focus();
      expect(document.querySelector('[data-placeholder]')).toBeNull();
      expect(document.querySelector('[data-wait-status]')?.textContent).toBe('');
      act(() => {
        vi.advanceTimersByTime(199);
      });
      expect(document.querySelector('[data-placeholder]')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(document.querySelector('[data-placeholder="note"]')).toBeTruthy();
      expect(document.querySelector('[data-wait-status]')?.textContent).toBe('');
      expect(document.activeElement).toBe(back);
      act(() => {
        vi.advanceTimersByTime(1800);
      });
      expect(document.querySelector('[data-wait-status]')?.textContent).toBe('Loading note…');
      expect(document.activeElement).toBe(back);
      await act(async () => {
        resolveNote(NOTE);
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByRole('heading', { level: 1, name: 'Sample Pond' })).toBeTruthy();
      expect(document.querySelector('[data-placeholder]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('in the shell, Back keeps keyboard focus when the note finishes loading (review r2-a11y-ux-1)', async () => {
    let load: (n: NoteResponse) => void = () => undefined;
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      getNote: () => new Promise<NoteResponse>((resolve) => (load = resolve)),
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    render(
      <ShellChromeContext.Provider
        value={{ status: { kind: 'saved' }, back: { label: 'Find', onBack: () => undefined } }}
      >
        <NoteScreen id="note-1" api={api} lookup={lookup} onOpen={() => undefined} focusOnOpen />
      </ShellChromeContext.Provider>,
    );
    const pending = screen.getByRole('button', { name: 'Back to Find' });
    pending.focus();
    expect(document.activeElement).toBe(pending);
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    try {
      await act(async () => load(NOTE));
      await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
      const loaded = screen.getByRole('button', { name: 'Back to Find' });
      expect(loaded).not.toBe(pending);
      expect(loaded.closest('[data-note-row]')).not.toBeNull();
      expect(document.activeElement).toBe(loaded);
      // The handoff must not scroll back to the header and undo a heading scroll (review r3-2).
      const handoff = focus.mock.contexts.indexOf(loaded);
      expect(handoff).toBeGreaterThanOrEqual(0);
      expect(focus.mock.calls[handoff]).toEqual([{ preventScroll: true }]);
    } finally {
      focus.mockRestore();
    }
  });

  it('scrolls to heading from ?h=', async () => {
    // jsdom has no scrollIntoView: record which element each call scrolls to.
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
    try {
      // `?h=1` is the file's second heading in outline order (Plants, Marginal, Wildlife).
      render(
        <NoteScreen
          id="note-1"
          api={noteApi(NOTE)}
          lookup={lookup}
          onOpen={() => undefined}
          heading={1}
        />,
      );
      await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
      // The scroll runs in an effect after the commit: wait for it, so it never
      // runs after `finally` restores scrollIntoView.
      await waitFor(() => expect(scrolled).toEqual(['h-marginal']));
      cleanup();
      // An ordinal past the last heading scrolls nowhere.
      scrolled.length = 0;
      render(
        <NoteScreen
          id="note-1"
          api={noteApi(NOTE)}
          lookup={lookup}
          onOpen={() => undefined}
          heading={9}
        />,
      );
      await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
      expect(scrolled).toEqual([]);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('opened from Find, focus moves to the heading, or to the note without one', async () => {
    const original = Element.prototype.scrollIntoView;
    let scrolls = 0;
    Element.prototype.scrollIntoView = () => {
      scrolls++;
    };
    try {
      const onFocused = vi.fn();
      render(
        <NoteScreen
          id="note-1"
          api={noteApi(NOTE)}
          lookup={lookup}
          onOpen={() => undefined}
          heading={1}
          focusOnOpen
          onFocused={onFocused}
        />,
      );
      await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
      // Focus moves in an effect after the commit that shows the note: the
      // heading can be found before it runs (a flake under load), so wait for it.
      await waitFor(() => expect(document.activeElement?.id).toBe('h-marginal'));
      expect(document.activeElement?.getAttribute('tabindex')).toBe('-1');
      expect(onFocused).toHaveBeenCalledTimes(1);
      cleanup();
      // No heading to go to: the note article takes focus.
      render(
        <NoteScreen
          id="note-1"
          api={noteApi(NOTE)}
          lookup={lookup}
          onOpen={() => undefined}
          heading={9}
          focusOnOpen
        />,
      );
      await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
      await waitFor(() => expect(document.activeElement?.tagName).toBe('ARTICLE'));
      cleanup();
      // Not from Find: focus stays where it was, once the effect has run (its
      // scroll is the sign).
      scrolls = 0;
      render(
        <NoteScreen
          id="note-1"
          api={noteApi(NOTE)}
          lookup={lookup}
          onOpen={() => undefined}
          heading={1}
        />,
      );
      await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
      await waitFor(() => expect(scrolls).toBe(1));
      expect(document.activeElement).toBe(document.body);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('opened from Find, a control focused while the note loads keeps focus', async () => {
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = () => undefined;
    try {
      let release: (n: NoteResponse) => void = () => undefined;
      const slow: NotesApi = {
        ...noteApi(NOTE),
        getNote: () => new Promise<NoteResponse>((r) => (release = r)),
      };
      const onFocused = vi.fn();
      render(
        <>
          <button type="button">Back</button>
          <NoteScreen
            id="note-1"
            api={slow}
            lookup={lookup}
            onOpen={() => undefined}
            heading={1}
            focusOnOpen
            onFocused={onFocused}
          />
        </>,
      );
      const back = screen.getByRole('button', { name: 'Back' });
      back.focus();
      await act(async () => release(NOTE));
      await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
      // The intent is used up all the same, by the effect that scrolls: wait
      // for it, so it never runs after `finally` restores scrollIntoView.
      await waitFor(() => expect(onFocused).toHaveBeenCalledTimes(1));
      expect(document.activeElement).toBe(back);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});

describe('MOC Notes section', () => {
  const mocNote = (text: string): NoteResponse => ({
    ...NOTE,
    id: 'map-1',
    title: 'Sample Map',
    file: 'moc/sample_map.org',
    type: 'moc',
    text: `#+title: Sample Map\n\n${text}`,
    backlinks: [],
  });
  const mocLookup = buildLookup({ nodes: [NOTE] });

  function renderMoc(text: string) {
    const note = mocNote(text);
    const mocApi: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      saveNote: () => Promise.reject(new Error('unused')),
      getNote: () => Promise.resolve(note),
    };
    render(<NoteScreen id="map-1" api={mocApi} lookup={mocLookup} onOpen={() => undefined} />);
    return screen.findByRole('heading', { level: 1, name: 'Sample Map' });
  }

  it('entries from mixed and split lists become rows; other items stay in the body', async () => {
    await renderMoc(
      '* Notes\n- [[id:note-1][Pond]]\n- A loose thought\n\nBetween lists.\n\n- [[id:note-1][Pond again]]\n',
    );
    const moc = document.querySelector('[data-moc-entries]') as HTMLElement;
    // Listed twice, shown once (decision 3); the second item leaves the body too.
    expect(within(moc).getAllByRole('button', { name: /Sample Pond/u })).toHaveLength(1);
    const body = document.querySelector('[data-note-body]') as HTMLElement;
    expect(within(body).getByText('A loose thought')).toBeTruthy();
    expect(within(body).getByText('Between lists.')).toBeTruthy();
    // The entries are not repeated as body links.
    expect(within(body).queryByRole('link', { name: /Pond/u })).toBeNull();
  });

  it('an entry with nested content becomes a row; its nested content stays in the body', async () => {
    await renderMoc(
      '* Notes\n- [[id:note-1][Pond]]\n  - A related aside\n- [[id:note-1][Pond again]]\n',
    );
    const moc = document.querySelector('[data-moc-entries]') as HTMLElement;
    // Listed twice, shown once (decision 3); the second item leaves the body too.
    expect(within(moc).getAllByRole('button', { name: /Sample Pond/u })).toHaveLength(1);
    const body = document.querySelector('[data-note-body]') as HTMLElement;
    expect(within(body).getByText('A related aside')).toBeTruthy();
    expect(within(body).queryByRole('link', { name: /Pond/u })).toBeNull();
  });

  it('an ordered list split around an entry keeps numbering its other items', async () => {
    await renderMoc(`* Notes\n1. First\n2. [[id:${NOTE.id}][Pond]]\n   - Nested\n3. Last\n`);
    const body = document.querySelector('[data-note-body]') as HTMLElement;
    const lists = Array.from(body.querySelectorAll('ol'));
    expect(lists.map((ol) => ol.textContent)).toEqual(['First', 'Last']);
    expect(lists.map((ol) => ol.start)).toEqual([1, 2]);
    expect(within(body).getByText('Nested')).toBeTruthy();
  });
});

describe('empty MOC', () => {
  async function renderMap(text: string) {
    const note: NoteResponse = {
      ...NOTE,
      id: 'map-2',
      title: 'Empty Map',
      file: 'moc/empty_map.org',
      type: 'moc',
      text: `#+title: Empty Map\n\n${text}`,
      backlinks: [],
    };
    const mapApi: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      saveNote: () => Promise.reject(new Error('unused')),
      getNote: () => Promise.resolve(note),
    };
    render(<NoteScreen id="map-2" api={mapApi} lookup={lookup} onOpen={() => undefined} />);
    await screen.findByRole('heading', { level: 1, name: 'Empty Map' });
  }

  function expectEmptyState() {
    const moc = document.querySelector('[data-moc-entries]') as HTMLElement;
    expect(within(moc).getByText(MOC_EMPTY)).toBeTruthy();
    const add = within(moc).getByRole('button', { name: 'Add a note to this map' });
    // This map's file has no moc tag (batch 12): the action says why it is off.
    expect((add as HTMLButtonElement).disabled).toBe(true);
    expect(add.getAttribute('aria-describedby')).toBe('moc-add-why');
    expect(document.getElementById('moc-add-why')!.textContent).toBe(MOC_ADD_UNTAGGED);
  }

  it('a Notes heading without entries shows the empty state', async () => {
    await renderMap('Intro text.\n\n* Notes\n\n* Later\n');
    expectEmptyState();
    expect(
      within(document.querySelector('[data-moc-entries]')!).queryByRole('listitem'),
    ).toBeNull();
  });

  it('a map without a Notes heading shows the empty state after the body', async () => {
    await renderMap('Only some intro text.\n');
    expectEmptyState();
    const body = document.querySelector('[data-note-body]') as HTMLElement;
    const intro = within(body).getByText('Only some intro text.');
    const empty = body.querySelector('[data-moc-entries]') as HTMLElement;
    expect(within(empty).getByText(MOC_EMPTY)).toBeTruthy();
    expect(intro.compareDocumentPosition(empty) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

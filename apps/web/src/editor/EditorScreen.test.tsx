/** @vitest-environment jsdom */
/**
 * The editor screen in the app (tasks 6.3, 6.4 and 6.6; AC3, AC10, AC11,
 * AC13, AC14, AC15, AC18) against the REAL API over a temporary fixture remote.
 */
import { EditorView } from '@codemirror/view';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import { commitInfo } from '../../../api/test/bare-remote';
import { READ_VIEW, startFixtureApi, type FixtureApi } from '../../test/fixture-api';
import { App } from '../App';
import { installDialogPolyfill } from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import type { NotesApi, SaveRequest } from '../api/client';
import { readDraft, writeDraft } from './drafts';
import { CONFLICT_PLACEHOLDER } from './EditorScreen';

/** A controllable `window.visualViewport` (jsdom has none). */
class FakeVisualViewport extends EventTarget {
  height = 800;
  offsetTop = 0;
  set(height: number) {
    this.height = height;
    this.dispatchEvent(new Event('resize'));
  }
  /** A pan inside the layout viewport (iOS): only `offsetTop` moves, then `scroll` fires. */
  pan(offsetTop: number) {
    this.offsetTop = offsetTop;
    this.dispatchEvent(new Event('scroll'));
  }
}

let fx: FixtureApi;
let vv: FakeVisualViewport;
let restoreDialog: () => void;
let wide = true;
let coarse = false;

beforeAll(async () => {
  fx = await startFixtureApi(READ_VIEW);
  // jsdom has no layout: CodeMirror measures ranges when scrolling the cursor into view.
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect() as DOMRect;
});
afterAll(async () => {
  await fx.close();
});
beforeEach(() => {
  localStorage.clear();
  fx.calls.length = 0;
  wide = true;
  coarse = false;
  vv = new FakeVisualViewport();
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  window.matchMedia = ((query: string) => ({
    matches: query.includes('min-width: 1024px')
      ? wide
      : query.includes('pointer: coarse')
        ? coarse
        : false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  restoreDialog = installDialogPolyfill();
});
afterEach(async () => {
  cleanup();
  // An editor left with unsaved text saves on unmount (a microtask later): let
  // that save and its refresh finish here, so their git commit and push on the
  // shared remote never overlap the next test (they delayed its save past the
  // wait limit, or raced its Emacs-clone push).
  await fx.settled();
  restoreDialog();
  window.location.hash = '';
});

const WAIT = { timeout: 20_000 };

async function openNote(title: string, api: NotesApi = fx.api) {
  act(() => {
    window.location.hash = `#/note/${encodeURIComponent(fx.idOf(title))}`;
  });
  render(
    <ThemeProvider>
      <App api={api} />
    </ThemeProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: title }, WAIT);
}

async function openEditor(title: string, api: NotesApi = fx.api): Promise<EditorView> {
  await openNote(title, api);
  await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
  return editorView();
}

async function editorView(): Promise<EditorView> {
  const content = await screen.findByRole('textbox', { name: 'Note text' }, WAIT);
  const view = EditorView.findFromDOM(content);
  if (!view) throw new Error('no editor');
  return view;
}

function typeAt(view: EditorView, pos: number, text: string) {
  act(() => {
    view.dispatch({ changes: { from: pos, insert: text }, userEvent: 'input.type' });
  });
}

const posts = () => fx.calls.filter((c) => c.method === 'POST');

/** Typed input through the inputHandler facet (as CodeMirror delivers it), so `[[` triggers. */
function typeWithTrigger(view: EditorView, at: number, text: string) {
  act(() => {
    const insert = () =>
      view.state.update({
        changes: { from: at, insert: text },
        selection: { anchor: at + text.length },
        userEvent: 'input.type',
      });
    const handled = view.state
      .facet(EditorView.inputHandler)
      .some((h) => h(view, at, at, text, insert));
    if (!handled) view.dispatch(insert());
  });
}

describe('editor screen', () => {
  it('shows raw tags and drawers', async () => {
    const view = await openEditor('Compost basics');
    const text = view.state.doc.toString();
    expect(text.startsWith(':PROPERTIES:\n:ID:')).toBe(true);
    expect(view.contentDOM.textContent).toContain('#+filetags: :garden:soil:');
    expect(view.contentDOM.textContent).toContain(':PROPERTIES:');
    expect(screen.getByText('ID locked')).toBeTruthy();
    // No chips in Edit: tags are text.
    expect(document.querySelector('[data-editor-screen] [data-chip]')).toBeNull();
  });

  it('wide layout: toolbar, outline, backlinks', async () => {
    await openEditor('Compost basics');
    const toolbar = screen.getByRole('toolbar', { name: 'Formatting' });
    expect(
      within(toolbar)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual([
      'Insert link',
      'H−, heading level down',
      'H+, heading level up',
      'New sibling heading',
      'List item',
      'Toggle TODO',
      'Add tag',
      'Bold',
      'Italic',
      'Block quote',
    ]);
    const aside = screen.getByRole('complementary', { name: 'About this note' });
    expect(within(aside).getByRole('navigation', { name: 'Outline' })).toBeTruthy();
    expect(within(aside).getByText(/Linked from/u)).toBeTruthy();
    expect(aside.className).toContain('lg:block');
  });

  it('outline click moves the cursor to the heading', async () => {
    const view = await openEditor('Compost basics');
    const outline = screen.getByRole('navigation', { name: 'Outline' });
    const first = within(outline).getAllByRole('button')[0]!;
    await userEvent.click(first);
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    expect(line.text.startsWith('*')).toBe(true);
    expect(line.text).toContain(first.textContent ?? '');
  });

  it('shortcuts: Mod-k opens the link picker; Alt-ArrowRight demotes a heading', async () => {
    const view = await openEditor('Compost basics');
    const heading = view.state.doc.toString().indexOf('\n* ') + 1;
    act(() => {
      view.dispatch({ selection: { anchor: heading + 3 } });
    });
    fireEvent.keyDown(view.contentDOM, { key: 'ArrowRight', altKey: true });
    expect(view.state.doc.lineAt(heading).text.startsWith('** ')).toBe(true);
    fireEvent.keyDown(view.contentDOM, { key: 'k', ctrlKey: true });
    expect(await screen.findByRole('dialog', { name: 'Insert link' })).toBeTruthy();
  });

  it('spec: Insert link by shortcut: Mod-k on a wide screen opens a popover anchored to the cursor', async () => {
    const width = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    onTestFinished(() => {
      Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
    });
    const view = await openEditor('Compost basics');
    const head = view.state.doc.toString().indexOf('\n* ') + 4;
    act(() => {
      view.dispatch({ selection: { anchor: head } });
    });
    const coords = vi
      .spyOn(view, 'coordsAtPos')
      .mockReturnValue({ left: 300, right: 300, top: 200, bottom: 220 });
    fireEvent.keyDown(view.contentDOM, { key: 'k', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    expect(coords).toHaveBeenCalledWith(head);
    expect(dialog.dataset.presentation).toBe('popover');
    expect(dialog.style.getPropertyValue('--pop-left')).toBe('300px');
    expect(dialog.style.getPropertyValue('--pop-top')).toBe('228px');
  });

  it('spec: Insert link by shortcut: in a short wide window (1280 x 400) Mod-k still opens the popover at the cursor', async () => {
    const width = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    const height = Object.getOwnPropertyDescriptor(window, 'innerHeight');
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 400, configurable: true });
    onTestFinished(() => {
      if (width) Object.defineProperty(window, 'innerWidth', width);
      if (height) Object.defineProperty(window, 'innerHeight', height);
    });
    const view = await openEditor('Compost basics');
    // The cursor mid-window: 166 px of room above and below its line.
    vi.spyOn(view, 'coordsAtPos').mockReturnValue({ left: 300, right: 300, top: 190, bottom: 210 });
    fireEvent.keyDown(view.contentDOM, { key: 'k', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    expect(dialog.dataset.presentation).toBe('popover');
    expect(dialog.style.getPropertyValue('--pop-top')).toBe('218px');
    // As tall as the room below the cursor; its content scrolls.
    expect(dialog.style.getPropertyValue('--pop-max')).toBe('166px');
  });

  it('decision 54: with text selected, the picker starts from it and the link replaces it', async () => {
    const view = await openEditor('Compost basics');
    const doc = view.state.doc.toString();
    const word = 'Ratios';
    const from = doc.indexOf(word);
    act(() => {
      view.dispatch({ selection: { anchor: from, head: from + word.length } });
    });
    fireEvent.keyDown(view.contentDOM, { key: 'k', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    const field = within(dialog).getByRole('combobox', { name: 'Search titles and aliases' });
    expect(field).toHaveProperty('value', word);
    // Pick another note: the selected word is the description.
    await userEvent.clear(field);
    await userEvent.type(field, 'Seed starting');
    await userEvent.click(within(dialog).getAllByRole('option')[0]!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const link = `[[id:${fx.idOf('Seed starting indoors')}][${word}]]`;
    expect(view.state.doc.toString()).toBe(
      doc.slice(0, from) + link + doc.slice(from + word.length),
    );
  });

  it('decision 55: a link picked with the cursor in the ID line shows why nothing was inserted', async () => {
    const view = await openEditor('Compost basics');
    const doc = view.state.doc.toString();
    act(() => {
      view.dispatch({ selection: { anchor: doc.indexOf(':ID:') + 8 } });
    });
    fireEvent.keyDown(view.contentDOM, { key: 'k', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    const field = within(dialog).getByRole('combobox', { name: 'Search titles and aliases' });
    await userEvent.type(field, 'Seed starting');
    await userEvent.click(within(dialog).getAllByRole('option')[0]!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.state.doc.toString()).toBe(doc);
    // The existing toast component says why (it is a polite live region).
    const toast = await screen.findByText("Links can't go in the ID line");
    expect(toast.closest('[role=status]')?.getAttribute('aria-live')).toBe('polite');
  });

  it('spec: Open from the accessory bar: link button opens the picker, focus in its field, selection kept', async () => {
    const view = await openEditor('Compost basics');
    const pos = view.state.doc.toString().indexOf('\n* ') + 4;
    act(() => {
      view.dispatch({ selection: { anchor: pos } });
    });
    const before = view.state.doc.toString();
    await userEvent.click(screen.getByRole('button', { name: 'Insert link' }));
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    const field = within(dialog).getByRole('combobox', { name: 'Search titles and aliases' });
    expect(document.activeElement).toBe(field);
    expect(view.state.selection.main.head).toBe(pos);
    // "Recent and related": the note's parent MOC and the notes it links to.
    expect(within(dialog).getByRole('heading', { name: 'Recent and related' })).toBeTruthy();
    expect(within(dialog).getAllByRole('option').length).toBeGreaterThan(0);
    // Pick through an alias: the link goes in at the kept cursor, cursor after it.
    await userEvent.type(field, 'Pat S.');
    const row = within(dialog).getAllByRole('option')[0]!;
    expect(row.textContent).toContain('aka Pat S.');
    await userEvent.click(row);
    const link = `[[id:${fx.idOf('Pat Sample')}][Pat S.]]`;
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.state.doc.toString()).toBe(before.slice(0, pos) + link + before.slice(pos));
    expect(view.state.selection.main.head).toBe(pos + link.length);
    await waitFor(() => expect(document.activeElement).toBe(view.contentDOM));
  });

  it('a failed index shows the failure and Retry in the picker; Retry loads it', async () => {
    let fail = true;
    const api: NotesApi = {
      ...fx.api,
      getIndex: (signal) => (fail ? Promise.reject(new Error('offline')) : fx.api.getIndex(signal)),
    };
    await openEditor('Compost basics', api);
    await userEvent.click(screen.getByRole('button', { name: 'Insert link' }));
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    expect(
      await within(dialog).findByText(
        'Could not load the note list.',
        { selector: 'p:not([role="status"])' },
        WAIT,
      ),
    ).toBeTruthy();
    fail = false;
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
    expect(
      await within(dialog).findByRole('option', { name: /Sample Garden \(MOC\)/u }, WAIT),
    ).toBeTruthy();
  });

  it('Recent and related is worked out again when the index arrives after the picker opened', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const api: NotesApi = {
      ...fx.api,
      getIndex: (signal) => gate.then(() => fx.api.getIndex(signal)),
    };
    await openEditor('Compost basics', api);
    await userEvent.click(screen.getByRole('button', { name: 'Insert link' }));
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    expect(within(dialog).getAllByText('Loading notes…').length).toBeGreaterThan(0);
    expect(within(dialog).queryAllByRole('option')).toHaveLength(0);
    await act(async () => {
      release();
      await gate;
    });
    // The parent MOC (from #+parent) now appears from the opening context.
    const row = await within(dialog).findByRole('option', { name: /Sample Garden \(MOC\)/u }, WAIT);
    expect(row.dataset.reason).toBe('parent');
  });

  it('typing [[ opens the picker with the query; a pick replaces [[ and the query', async () => {
    const view = await openEditor('Compost basics');
    const at = view.state.doc.length;
    typeWithTrigger(view, at, '[[seed');
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    const field = within(dialog).getByRole('combobox', { name: 'Search titles and aliases' });
    expect(field).toHaveProperty('value', 'seed');
    expect(view.state.doc.toString().endsWith('[[seed')).toBe(true);
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const doc = view.state.doc.toString();
    expect(doc.slice(at)).toBe(`[[id:${fx.idOf('Seed starting indoors')}][Seed starting indoors]]`);
  });

  it('spec: Dismiss after typing brackets: the typed [[ stays', async () => {
    const view = await openEditor('Compost basics');
    const at = view.state.doc.length;
    typeWithTrigger(view, at, '[[');
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.state.doc.toString().slice(at)).toBe('[[');
    expect(view.state.selection.main.head).toBe(at + 2);
  });

  it('tag prompt suggests existing tags and appends the pick to the heading', async () => {
    const view = await openEditor('Compost basics');
    const heading = view.state.doc.toString().indexOf('\n* ') + 1;
    act(() => {
      view.dispatch({ selection: { anchor: heading + 2 } });
    });
    await userEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    const dialog = await screen.findByRole('dialog');
    // Tags from the index snapshot are offered.
    expect(within(dialog).getByRole('button', { name: /person/u })).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: /person/u }));
    expect(view.state.doc.lineAt(heading).text).toMatch(/:person:$/u);
  });

  it('keyboard open uses accessory bar', async () => {
    wide = false;
    const view = await openEditor('Compost basics');
    expect(document.querySelector('[data-inline-toolbar]')).not.toBeNull();
    act(() => {
      view.focus();
      view.contentDOM.dispatchEvent(new FocusEvent('focus'));
      vv.set(464);
    });
    const bar = await waitFor(() => {
      const el = document.querySelector('[data-accessory-bar]');
      if (!el) throw new Error('no bar');
      return el as HTMLElement;
    });
    // Lifted onto the keyboard by a transform (written on the next frame), not by `bottom`.
    await waitFor(() => expect(bar.style.transform).toBe('translate3d(0px, -336px, 0px)'));
    expect(bar.style.bottom).toBe('');
    expect(document.querySelector('[data-inline-toolbar]')).toBeNull();
  });

  it('a pan of the visual viewport does not re-scroll the editor or resize its bottom room', async () => {
    wide = false;
    const view = await openEditor('Compost basics');
    act(() => {
      view.focus();
      view.contentDOM.dispatchEvent(new FocusEvent('focus'));
      vv.set(464);
    });
    await waitFor(() => {
      if (!document.querySelector('[data-accessory-bar]')) throw new Error('no bar');
    });
    const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
    // Let the keyboard opening settle (its own scroll into view), then count.
    await act(async () => {
      await frame();
      await frame();
    });
    const dispatch = view.dispatch.bind(view) as (...a: unknown[]) => void;
    let scrolls = 0;
    view.dispatch = ((...args: unknown[]) => {
      const spec = args[0] as { scrollIntoView?: boolean } | undefined;
      if (spec && spec.scrollIntoView) scrolls++;
      dispatch(...args);
    }) as typeof view.dispatch;
    const room = () => {
      const host = view.dom.closest('[style*="padding-bottom"]') as HTMLElement | null;
      return host ? host.style.paddingBottom : 'none';
    };
    const rooms = new Set<string>([room()]);
    // A 12-step pan with a frame between each: iOS keeps firing `scroll`.
    for (let i = 1; i <= 12; i++) {
      await act(async () => {
        vv.pan(i * 8);
        await frame();
      });
      rooms.add(room());
    }
    await act(async () => {
      await frame();
      await frame();
    });
    expect(scrolls).toBe(0);
    expect(rooms.size).toBe(1);
  });

  it('C22: a hardware keyboard on a touch device can Tab into the accessory bar and Escape back', async () => {
    wide = false;
    coarse = true;
    const view = await openEditor('Compost basics');
    act(() => view.focus());
    const bar = await waitFor(() => {
      const el = document.querySelector('[data-accessory-bar]');
      if (!el) throw new Error('no bar');
      return el as HTMLElement;
    });
    await userEvent.tab();
    const first = within(bar).getAllByRole('button')[0]!;
    expect(document.activeElement).toBe(first);
    // Focus moved into the bar: it stays.
    expect(document.querySelector('[data-accessory-bar]')).toBe(bar);
    await userEvent.tab();
    expect(bar.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(view.hasFocus).toBe(true);
    expect(document.querySelector('[data-accessory-bar]')).not.toBeNull();
    // Focus leaving both: the bar goes.
    act(() => (document.activeElement as HTMLElement).blur());
    await waitFor(() => expect(document.querySelector('[data-accessory-bar]')).toBeNull());
  });

  it('Done saves and returns to Read', async () => {
    const view = await openEditor('Raised bed layout');
    const before = await fx.remoteHead();
    typeAt(view, view.state.doc.length, '\nA line typed in the editor.\n');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(
      () =>
        expect((screen.getByRole('radio', { name: 'Read' }) as HTMLInputElement).checked).toBe(
          true,
        ),
      WAIT,
    );
    expect(await screen.findByText('A line typed in the editor.')).toBeTruthy();
    await waitFor(async () => expect(await fx.remoteHead()).not.toBe(before), WAIT);
    const info = await commitInfo(fx.remote, await fx.remoteHead());
    expect(info.subject).toMatch(/^#pocket: UPDATE/u);
    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.url).toMatch(/\/api\/notes\/[^/]+\/save$/u);
  });

  it('spec: restore after reload offers Save and Discard', async () => {
    const note = await fx.api.getNote(fx.idOf('Seed starting indoors'));
    writeDraft(localStorage, {
      v: 1,
      noteId: note.id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text,
      text: `${note.text}A draft line from before the reload.\n`,
      updatedAt: Date.now() - 60_000,
    });
    await openNote('Seed starting indoors');
    // Opens in Edit with the draft text and the banner.
    const view = await editorView();
    expect((screen.getByRole('radio', { name: 'Edit' }) as HTMLInputElement).checked).toBe(true);
    expect(view.state.doc.toString()).toContain('A draft line from before the reload.');
    const banner = screen.getByRole('region', { name: 'Unsaved changes' });
    expect(within(banner).getByText(/^Unsaved changes from /u)).toBeTruthy();
    expect(within(banner).getByRole('button', { name: 'Save' })).toBeTruthy();
    // No save until the user chooses.
    expect(posts()).toHaveLength(0);
    await userEvent.click(within(banner).getByRole('button', { name: 'Discard' }));
    expect(view.state.doc.toString()).toBe(note.text);
    expect(readDraft(localStorage, note.id)).toBeNull();
    expect(posts()).toHaveLength(0);
  });

  it('identical draft deleted silently', async () => {
    const note = await fx.api.getNote(fx.idOf('Pat Sample'));
    writeDraft(localStorage, {
      v: 1,
      noteId: note.id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text,
      text: note.text,
      updatedAt: Date.now(),
    });
    await openNote('Pat Sample');
    expect((screen.getByRole('radio', { name: 'Read' }) as HTMLInputElement).checked).toBe(true);
    expect(readDraft(localStorage, note.id)).toBeNull();
  });

  it('spec: overlapping upstream change → Conflict placeholder, read-only', async () => {
    const view = await openEditor('A Sample Garden Book');
    const note = await fx.api.getNote(fx.idOf('A Sample Garden Book'));
    // Emacs rewrites the last line of the note at the same time.
    const lines = note.text.split('\n');
    const last = lines.length - 2;
    const emacs = [...lines];
    emacs[last] = 'Changed in Emacs.';
    await fx.remote.emacs.commit(note.file, emacs.join('\n'));
    // The editor changes the same line.
    const line = view.state.doc.line(last + 1);
    act(() => {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: 'Changed in the pocket.' },
        userEvent: 'input.type',
      });
    });
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    // Done stays in Edit on a conflict: placeholder, Conflict status, read-only.
    expect(await screen.findByText(CONFLICT_PLACEHOLDER, {}, WAIT)).toBeTruthy();
    // The status chip and the read-only switch follow in effects after the
    // render that shows the placeholder (asserting at once was a flake under load).
    await waitFor(() => expect(screen.getAllByText('Conflict').length).toBeGreaterThan(0), WAIT);
    await waitFor(() => expect(view.state.facet(EditorView.editable)).toBe(false), WAIT);
    const draft = readDraft(localStorage, note.id);
    expect(draft?.conflictId).toBeTruthy();
    // Reopening offers the kept draft read-only with the placeholder.
    cleanup();
    await openNote('A Sample Garden Book');
    expect(await screen.findByText(CONFLICT_PLACEHOLDER, {}, WAIT)).toBeTruthy();
    const again = await editorView();
    await waitFor(() => expect(again.state.facet(EditorView.editable)).toBe(false), WAIT);
  });
});

/**
 * An API whose saves wait for the test: each POST is recorded, then held until
 * `release(ok)`; `ok = false` fails it as a dropped connection. `idle()` waits
 * until no save or refresh is under way and the flow has handled the result.
 */
function heldSaves() {
  const sent: SaveRequest[] = [];
  const waiting: ((ok: boolean) => void)[] = [];
  let busy = 0;
  const api: NotesApi = {
    ...fx.api,
    async getNote(...a) {
      busy++;
      try {
        return await fx.api.getNote(...a);
      } finally {
        busy--;
      }
    },
    async saveNote(id, body, opts) {
      busy++;
      try {
        sent.push(body);
        const ok = await new Promise<boolean>((resolve) => waiting.push(resolve));
        if (!ok) throw new TypeError('Failed to fetch');
        return await fx.api.saveNote(id, body, opts);
      } finally {
        busy--;
      }
    },
  };
  const release = async (ok: boolean) => {
    await waitFor(() => expect(waiting.length).toBeGreaterThan(0), WAIT);
    waiting.shift()!(ok);
  };
  const idle = async () => {
    await waitFor(() => expect(busy).toBe(0), WAIT);
    await act(() => new Promise((r) => setTimeout(r, 50)));
    await waitFor(() => expect(busy).toBe(0), WAIT);
  };
  return { api, sent, release, idle };
}

describe('overlapping edits during a save (C03)', () => {
  it('typing over the line Emacs changed, before the refresh lands: conflict placeholder, text kept', async () => {
    let hold = false;
    let release: (() => void) | null = null;
    const api: NotesApi = {
      ...fx.api,
      async saveNote(...a) {
        const res = await fx.api.saveNote(...a);
        hold = true; // the refresh after this save waits for the test
        return res;
      },
      async getNote(...a) {
        if (hold) {
          hold = false;
          await new Promise<void>((r) => (release = r));
        }
        return fx.api.getNote(...a);
      },
    };
    const view = await openEditor('Seed starting indoors', api);
    const note = await fx.api.getNote(fx.idOf('Seed starting indoors'));
    const lines = note.text.split('\n');
    // Emacs rewrites the last line; the editor saves an edit of the first body line.
    const last = lines.length - 2;
    const emacs = [...lines];
    emacs[last] = 'Rewritten in Emacs.';
    await fx.remote.emacs.commit(note.file, emacs.join('\n'));
    const head = await fx.remoteHead();
    typeAt(view, view.state.doc.line(view.state.doc.lines - 4).to, ' (typed)');
    fireEvent.keyDown(view.contentDOM, { key: 's', ctrlKey: true });
    await waitFor(() => expect(release).not.toBeNull(), WAIT);
    const merged = await fx.remoteHead();
    expect(merged).not.toBe(head);
    // The same last line, typed over before the refresh lands.
    const line = view.state.doc.line(last + 1);
    act(() => {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: 'Rewritten in the pocket.' },
        userEvent: 'input.type',
      });
    });
    const typed = view.state.doc.toString();
    act(() => release!());
    expect(await screen.findByText(CONFLICT_PLACEHOLDER, {}, WAIT)).toBeTruthy();
    await waitFor(() => expect(view.state.facet(EditorView.editable)).toBe(false), WAIT);
    expect(view.state.doc.toString()).toBe(typed);
    expect(view.state.doc.toString()).not.toContain('Emacs');
    expect(readDraft(localStorage, note.id)?.text).toBe(typed);
    expect(posts()).toHaveLength(1);
    expect(await fx.remoteHead()).toBe(merged);
  });
});

describe('a background save of a restored pending draft (V7)', () => {
  it('page hidden sends it: the banner goes and Discard is not offered', async () => {
    const held = heldSaves();
    const note = await fx.api.getNote(fx.idOf('Seed starting indoors'));
    const text = `${note.text}A pending line from before the reload.\n`;
    writeDraft(localStorage, {
      v: 1,
      noteId: note.id,
      file: note.file,
      baseRev: note.rev,
      baseText: note.text,
      text,
      updatedAt: Date.now() - 60_000,
      notSynced: true,
    });
    await openNote('Seed starting indoors', held.api);
    const view = await editorView();
    const banner = screen.getByRole('region', { name: 'Unsaved changes' });
    expect(within(banner).getByRole('button', { name: 'Discard' })).toBeTruthy();
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
    } finally {
      hidden.mockRestore();
    }
    await waitFor(() => expect(held.sent.map((b) => b.text)).toEqual([text]), WAIT);
    await waitFor(
      () => expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull(),
      WAIT,
    );
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    await held.release(true);
    await held.idle();
    expect(view.state.doc.toString()).toBe(text);
    expect((await fx.api.getNote(note.id)).text).toBe(text);
    expect(readDraft(localStorage, note.id)).toBeNull();
  });
});

describe('leaving while a save is in flight (the editor is gone)', () => {
  it('a save that then fails offline keeps the typed text as the draft', async () => {
    const held = heldSaves();
    const view = await openEditor('Raised bed layout', held.api);
    const note = await fx.api.getNote(fx.idOf('Raised bed layout'));
    typeAt(view, view.state.doc.length, 'Typed before leaving.\n');
    const typed = view.state.doc.toString();
    // Leaving (unmount) starts a save; the editor is torn down before it answers.
    cleanup();
    await held.release(false);
    await held.idle();
    expect(readDraft(localStorage, note.id)?.text).toBe(typed);
    expect(held.sent.map((b) => b.text)).toEqual([typed]);
  });

  it('a save that then succeeds leaves no draft and sends nothing more', async () => {
    const held = heldSaves();
    const view = await openEditor('Raised bed layout', held.api);
    const note = await fx.api.getNote(fx.idOf('Raised bed layout'));
    typeAt(view, view.state.doc.length, 'Typed and saved after leaving.\n');
    const typed = view.state.doc.toString();
    cleanup();
    await held.release(true);
    await held.idle();
    expect(readDraft(localStorage, note.id)).toBeNull();
    expect(held.sent.map((b) => b.text)).toEqual([typed]);
    expect((await fx.api.getNote(note.id)).text).toBe(typed);
  });

  it('the follow-up queued on the way out sends the latest text, never the opening text', async () => {
    const held = heldSaves();
    const view = await openEditor('Seed starting indoors', held.api);
    const note = await fx.api.getNote(fx.idOf('Seed starting indoors'));
    typeAt(view, view.state.doc.length, 'First line.\n');
    const first = view.state.doc.toString();
    // Mod-s: a save in flight.
    fireEvent.keyDown(view.contentDOM, { key: 's', ctrlKey: true });
    await waitFor(() => expect(held.sent).toHaveLength(1), WAIT);
    typeAt(view, view.state.doc.length, 'Second line.\n');
    const second = view.state.doc.toString();
    // Leaving queues the follow-up; the editor is gone when it runs.
    cleanup();
    await held.release(true);
    await held.release(true);
    await held.idle();
    expect(held.sent.map((b) => b.text)).toEqual([first, second]);
    expect((await fx.api.getNote(note.id)).text).toBe(second);
    expect(readDraft(localStorage, note.id)).toBeNull();
  });

  it('C21: the app status follows a save that ends after Back (not stuck at Saving)', async () => {
    const held = heldSaves();
    const view = await openEditor('Compost basics', held.api);
    typeAt(view, view.state.doc.length, 'Typed before Back.\n');
    fireEvent.keyDown(view.contentDOM, { key: 's', ctrlKey: true });
    await waitFor(() => expect(held.sent).toHaveLength(1), WAIT);
    const statuses = () =>
      [...document.querySelectorAll('[data-status]')].map((e) => e.getAttribute('data-status'));
    await waitFor(() => expect(statuses()).toContain('saving'), WAIT);
    // Back: the editor unmounts while its save is in flight; the app stays.
    act(() => {
      window.location.hash = '#/';
    });
    await waitFor(
      () => expect(screen.queryByRole('textbox', { name: 'Note text' })).toBeNull(),
      WAIT,
    );
    await held.release(true);
    await held.idle();
    await waitFor(() => expect(statuses()).not.toContain('saving'), WAIT);
    expect(statuses()).toContain('saved');
  });
});

describe('opening an editor keeps an actionable status (open item 21)', () => {
  it('Not synced from an earlier save stays when another note opens in Edit', async () => {
    // Saves really commit and push; the app is told the push did not happen.
    const api: NotesApi = {
      ...fx.api,
      async saveNote(id, body, opts) {
        const res = await fx.api.saveNote(id, body, opts);
        return res.kind === 'saved'
          ? { kind: 'not-synced', rev: res.rev, message: 'Not pushed yet (test).' }
          : res;
      },
    };
    const view = await openEditor('Raised bed layout', api);
    typeAt(view, view.state.doc.length, '\nOne more line.');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(
      () => expect(document.querySelector('[data-status="not-synced"]')).not.toBeNull(),
      WAIT,
    );
    await fx.settled();
    act(() => {
      window.location.hash = `#/note/${encodeURIComponent(fx.idOf('Seed starting indoors'))}`;
    });
    await screen.findByRole('heading', { level: 1, name: 'Seed starting indoors' }, WAIT);
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    await editorView();
    expect(document.querySelector('[data-status="not-synced"]')).not.toBeNull();
    expect(document.querySelector('[data-status="saved"]')).toBeNull();
  });
});

/**
 * add-external-links-to-picker (tasks 2.x, 3.x): the link action in the real
 * editor screen. The URLs are invented (`.invalid`).
 */
describe('external links in the editor (add-external-links-to-picker)', () => {
  const URL_A = 'https://example.invalid/features';

  /**
   * A fresh line at the end of the note (plain text, outside any link and any
   * heading): the position after its "See ". The fixture remote is shared, so
   * tests append rather than edit what other tests read.
   */
  const bodyPos = (view: EditorView) => {
    typeAt(view, view.state.doc.length, '\nSee ');
    return view.state.doc.length;
  };

  const modK = (view: EditorView) =>
    fireEvent.keyDown(view.contentDOM, { key: 'k', ctrlKey: true });
  const move = (view: EditorView, anchor: number, head = anchor) =>
    act(() => {
      view.dispatch({ selection: { anchor, head } });
    });
  const pasteInto = (el: HTMLElement, text: string) =>
    fireEvent.paste(el, { clipboardData: { getData: () => text } });

  /** Puts a link on a fresh last line (as typed text) and returns where it starts. */
  function withLink(view: EditorView, link = `[[${URL_A}][Docs]]`) {
    typeAt(view, view.state.doc.length, `\n${link} `);
    return { at: view.state.doc.length - link.length - 1, link };
  }

  it('spec: Paste a URL: Mod-k, paste, Enter writes [[url]] at the cursor and the cursor after it', async () => {
    const view = await openEditor('Compost basics');
    const at = bodyPos(view);
    const before = view.state.doc.toString();
    move(view, at);
    modK(view);
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    const field = within(dialog).getByRole('combobox', { name: 'Search titles and aliases' });
    expect(field).toHaveProperty('placeholder', 'Search notes or paste a link');
    await userEvent.click(field);
    await userEvent.paste(URL_A);
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.state.doc.toString()).toBe(before.slice(0, at) + `[[${URL_A}]]` + before.slice(at));
    expect(view.state.selection.main.head).toBe(at + `[[${URL_A}]]`.length);
  });

  it('spec: Selection becomes the description: select a word, Mod-k, paste a URL, Enter', async () => {
    const view = await openEditor('Compost basics');
    const doc = view.state.doc.toString();
    const word = 'sponge';
    const from = doc.indexOf(word);
    move(view, from, from + word.length);
    modK(view);
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    const field = within(dialog).getByRole('combobox', { name: 'Search titles and aliases' });
    expect(field).toHaveProperty('value', word);
    pasteInto(field, URL_A);
    expect(field).toHaveProperty('value', URL_A);
    // No Text field: the selection supplies it.
    expect(within(dialog).queryByRole('textbox', { name: 'Text (optional)' })).toBeNull();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.state.doc.toString()).toBe(
      doc.slice(0, from) + `[[${URL_A}][${word}]]` + doc.slice(from + word.length),
    );
  });

  it('spec: URL with text: the Text field becomes the description', async () => {
    const view = await openEditor('Compost basics');
    const at = bodyPos(view);
    move(view, at);
    await userEvent.click(screen.getByRole('button', { name: 'Insert link' }));
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    await userEvent.type(
      within(dialog).getByRole('combobox', { name: 'Search titles and aliases' }),
      'https://example.invalid',
    );
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: 'Text (optional)' }),
      'Stables{Enter}',
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.state.doc.toString().slice(at)).toMatch(
      /^\[\[https:\/\/example\.invalid\]\[Stables\]\]/u,
    );
  });

  it('spec: Cursor in the ID line: a web link changes nothing and the toast says why', async () => {
    const view = await openEditor('Compost basics');
    const doc = view.state.doc.toString();
    move(view, doc.indexOf(':ID:') + 8);
    modK(view);
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    await userEvent.type(
      within(dialog).getByRole('combobox', { name: 'Search titles and aliases' }),
      `${URL_A}{Enter}`,
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.state.doc.toString()).toBe(doc);
    expect(await screen.findByText("Links can't go in the ID line")).toBeTruthy();
  });

  it('note insert regression: a note picked by title still writes [[id:..][title]]', async () => {
    const view = await openEditor('Compost basics');
    const at = bodyPos(view);
    const before = view.state.doc.toString();
    move(view, at);
    modK(view);
    const dialog = await screen.findByRole('dialog', { name: 'Insert link' });
    const field = within(dialog).getByRole('combobox', { name: 'Search titles and aliases' });
    await userEvent.type(field, 'Seed starting');
    expect(within(dialog).queryByRole('heading', { name: 'Web link' })).toBeNull();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const link = `[[id:${fx.idOf('Seed starting indoors')}][Seed starting indoors]]`;
    expect(view.state.doc.toString()).toBe(before.slice(0, at) + link + before.slice(at));
  });

  it('spec: Edit an external link: the sheet opens on the link, Save changes only that link', async () => {
    const view = await openEditor('Compost basics');
    const { at, link } = withLink(view);
    const before = view.state.doc.toString();
    move(view, at + 10);
    modK(view);
    const dialog = await screen.findByRole('dialog', { name: 'Edit link' });
    const target = within(dialog).getByRole('textbox', { name: 'Target' });
    expect(target).toHaveProperty('value', URL_A);
    expect(within(dialog).getByRole('textbox', { name: 'Text' })).toHaveProperty('value', 'Docs');
    await userEvent.clear(target);
    await userEvent.type(target, 'https://example.invalid/pricing');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.state.doc.toString()).toBe(
      before.slice(0, at) +
        '[[https://example.invalid/pricing][Docs]]' +
        before.slice(at + link.length),
    );
  });

  it('the Link button opens the same Edit link sheet when the cursor is in a link', async () => {
    const view = await openEditor('Compost basics');
    const { at } = withLink(view);
    move(view, at + 5);
    await userEvent.click(screen.getByRole('button', { name: 'Insert link' }));
    expect(await screen.findByRole('dialog', { name: 'Edit link' })).toBeTruthy();
  });

  it('spec: Retarget to a note: Link to a note instead writes [[id:..][kept text]]', async () => {
    const view = await openEditor('Compost basics');
    const { at, link } = withLink(view);
    const before = view.state.doc.toString();
    move(view, at + 10);
    modK(view);
    const dialog = await screen.findByRole('dialog', { name: 'Edit link' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Link to a note instead' }));
    await userEvent.type(
      within(dialog).getByRole('combobox', { name: 'Search titles and aliases' }),
      'Seed starting',
    );
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.state.doc.toString()).toBe(
      before.slice(0, at) +
        `[[id:${fx.idOf('Seed starting indoors')}][Docs]]` +
        before.slice(at + link.length),
    );
  });

  it('an id link opens as Edit link with the note title as its target', async () => {
    const view = await openEditor('Compost basics');
    const id = fx.idOf('Seed starting indoors');
    const { at } = withLink(view, `[[id:${id}][seeds]]`);
    move(view, at + 6);
    modK(view);
    const dialog = await screen.findByRole('dialog', { name: 'Edit link' });
    await waitFor(() =>
      expect(within(dialog).getByRole('textbox', { name: 'Target' })).toHaveProperty(
        'value',
        'Seed starting indoors',
      ),
    );
  });

  it('spec: Remove: the link is replaced by its description', async () => {
    const view = await openEditor('Compost basics');
    const { at, link } = withLink(view);
    const before = view.state.doc.toString();
    move(view, at + 10);
    modK(view);
    const dialog = await screen.findByRole('dialog', { name: 'Edit link' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.state.doc.toString()).toBe(
      before.slice(0, at) + 'Docs' + before.slice(at + link.length),
    );
  });

  it('spec: Cancel: the document is unchanged', async () => {
    const view = await openEditor('Compost basics');
    const { at } = withLink(view);
    const before = view.state.doc.toString();
    move(view, at + 10);
    modK(view);
    const dialog = await screen.findByRole('dialog', { name: 'Edit link' });
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Text' }), ' more');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.state.doc.toString()).toBe(before);
  });

  it('spec: Cursor outside any link: the insert picker opens as before', async () => {
    const view = await openEditor('Compost basics');
    const { at, link } = withLink(view);
    // Just after the link and its space: outside it.
    move(view, at + link.length + 1);
    modK(view);
    expect(await screen.findByRole('dialog', { name: 'Insert link' })).toBeTruthy();
  });

  it('typing [[ inside text still opens the insert picker (not the edit sheet)', async () => {
    const view = await openEditor('Compost basics');
    const { at } = withLink(view);
    typeWithTrigger(view, at + 10, '[[');
    expect(await screen.findByRole('dialog', { name: 'Insert link' })).toBeTruthy();
  });
});

describe('edit sheet while the text changes (add-external-links-to-picker review)', () => {
  it('a change before the link while the sheet is open still lands the edit on the link', async () => {
    const view = await openEditor('Compost basics');
    const url = 'https://example.invalid/features';
    typeAt(view, view.state.doc.length, `\n[[${url}][Docs]] `);
    const at = view.state.doc.toString().lastIndexOf(`[[${url}]`);
    act(() => {
      view.dispatch({ selection: { anchor: at + 10 } });
    });
    fireEvent.keyDown(view.contentDOM, { key: 'k', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Edit link' });
    // Text arrives before the link while the sheet is open (the range must follow it).
    typeAt(view, view.state.doc.toString().indexOf('Compost is'), 'XX');
    await userEvent.clear(within(dialog).getByRole('textbox', { name: 'Target' }));
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: 'Target' }),
      'https://example.invalid/new',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const doc = view.state.doc.toString();
    expect(doc).toContain('XXCompost is');
    // The link typed last (earlier tests left theirs) is the one that changed.
    expect(doc.endsWith('[[https://example.invalid/new][Docs]] ')).toBe(true);
  });
});

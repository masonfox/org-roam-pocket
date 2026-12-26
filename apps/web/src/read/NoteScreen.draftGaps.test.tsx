/** @vitest-environment jsdom */
/**
 * The wait on a kept draft follows storage: it ends when the draft is removed
 * while the screen is open, and it counts a draft of the same file kept by
 * another view of it (a heading node's own view, or the file's).
 */
import { EditorView } from '@codemirror/view';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexSnapshot, NoteResponse, NotesApi, SaveResult } from '../api/client';
import { defaultStorage, deleteDraftIf, readDraft, writeDraft, type Draft } from '../editor/drafts';
import { beginSave } from '../editor/pending-saves';
import { MOVE_DRAFT_WAITS, MOVE_IN_CONFLICT } from '../move/useMoveNote';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { buildLookup } from './lookup';
import { NOTE } from './note-fixture';
import { NoteScreen, OTHER_VIEW_NOTICE, SECTION_NOTICE, WAIT_OVER } from './NoteScreen';

let restoreDialog: () => void;
beforeAll(() => {
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect() as DOMRect;
});
beforeEach(() => {
  localStorage.clear();
  restoreDialog = installDialogPolyfill();
});
let endSave: (() => void) | null = null;
/** A save of this note stays out until the test is over. */
const holdSave = () =>
  act(() => {
    endSave = beginSave(NOTE.id);
  });
afterEach(() => {
  cleanup();
  endSave?.();
  endSave = null;
  restoreDialog();
  vi.restoreAllMocks();
});

const WAIT = { timeout: 4000 };
const NOT_SYNCED: SaveResult = { kind: 'not-synced', rev: 'r2', message: 'Not synced.' };

const HEADING: NoteResponse = { ...NOTE, id: 'h-wild', title: 'Wildlife', level: 1 };

/** A screen on `shown`; a 202 commits, as the server does, but is not pushed. */
function setup(shown: NoteResponse = NOTE, opened: (id: string) => void = () => undefined) {
  let note = shown;
  const unused = () => Promise.reject(new Error('unused'));
  const api = {
    getIndex: unused,
    getNote: () => Promise.resolve(note),
    search: unused,
    createNote: unused,
    saveNote: (_id: string, body: { text: string }) => {
      note = { ...note, rev: 'r2', text: body.text };
      return Promise.resolve(NOT_SYNCED);
    },
    listFolders: () => Promise.resolve({ rev: note.rev, folders: ['permanent', 'literature'] }),
    moveNote: unused,
    deleteNote: unused,
    linkToMoc: unused,
  } as unknown as NotesApi;
  const lookup = buildLookup({ nodes: [NOTE] });
  const index = { rev: note.rev, root: 'another-note', nodes: [NOTE] } as unknown as IndexSnapshot;
  return render(
    <NoteScreen id={shown.id} api={api} lookup={lookup} index={index} onOpen={opened} />,
  );
}

const loaded = () => screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
const notice = () => document.querySelector('[data-section-notice]');
const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
const menuItem = (name: string) => screen.getByRole('menuitem', { name });
const ACTIONS = ['Link to MOC', 'Move to…', 'Delete note'];

function expectDisabled(disabled: boolean) {
  openMenu();
  for (const name of ACTIONS) {
    expect(menuItem(name).getAttribute('aria-disabled')).toBe(disabled ? 'true' : null);
  }
  openMenu();
}

const pencil = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Edit “Plants”' });

async function deleteWildlife() {
  fireEvent.click(screen.getByRole('button', { name: 'More actions for “Wildlife”' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  await waitFor(() => expect(notice()).not.toBeNull(), WAIT);
}

async function saveWildlifeField() {
  fireEvent.click(screen.getByRole('button', { name: 'Edit “Wildlife”' }));
  const field = await screen.findByRole('textbox', { name: 'Edit “Wildlife”' }, WAIT);
  act(() => {
    EditorView.findFromDOM(field)!.dispatch({
      changes: { from: 0, to: 0, insert: '* Herons\n' },
      userEvent: 'input.type',
    });
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull(), WAIT);
  await waitFor(() => expect(notice()).not.toBeNull(), WAIT);
}

/** What `useSync` does once the server has nothing left to push. */
function confirmPush(id: string = NOTE.id) {
  const d = readDraft(defaultStorage(), id);
  expect(d).not.toBeNull();
  act(() => {
    expect(deleteDraftIf(defaultStorage(), d as Draft)).toBe(true);
  });
}

const draftOf = (extra: Partial<Draft> = {}): Draft => ({
  v: 1,
  noteId: HEADING.id,
  file: NOTE.file,
  baseRev: NOTE.rev,
  baseText: NOTE.text,
  text: NOTE.text.replace('* Wildlife', '* Wildlife\nHerons.'),
  updatedAt: Date.now(),
  ...extra,
});

describe('the wait ends when the draft is removed from storage', () => {
  const shows = (name: string) => screen.queryByRole('button', { name: `Edit “${name}”` }) !== null;

  it.each([
    // The screen shows the saved text once the wait is over.
    ['a heading delete', deleteWildlife, () => !shows('Wildlife')],
    ['a section field save', saveWildlifeField, () => shows('Herons')],
  ])('after %s is pushed', async (_name, act202, saved) => {
    setup();
    await loaded();
    await act202();
    expectDisabled(true);
    confirmPush();
    await waitFor(() => expect(notice()).toBeNull(), WAIT);
    await waitFor(() => expect(pencil().disabled).toBe(false), WAIT);
    await waitFor(() => expect(saved()).toBe(true), WAIT);
    expectDisabled(false);
    // The screen holds the server's copy again, so the delete can be asked for.
    await waitFor(() => {
      openMenu();
      fireEvent.click(menuItem('Delete note'));
      expect(screen.queryByRole('dialog')).not.toBeNull();
    }, WAIT);
  });

  it('when another tab removes it', async () => {
    writeDraft(localStorage, draftOf());
    setup();
    await loaded();
    await waitFor(() => expect(notice()).not.toBeNull(), WAIT);
    localStorage.clear();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    await waitFor(() => expect(notice()).toBeNull(), WAIT);
    expectDisabled(false);
  });
});

describe('a draft another view of the file keeps', () => {
  it('a heading node view’s kept change makes the file view wait', async () => {
    const view = setup(HEADING);
    await loaded();
    await deleteWildlife();
    view.unmount();
    expect(readDraft(localStorage, HEADING.id)).not.toBeNull();
    // The file view reads the commit the heading view made.
    const d = readDraft(localStorage, HEADING.id) as Draft;
    setup({ ...NOTE, rev: 'r2', text: d.text });
    await loaded();
    expectDisabled(true);
    expect(notice()?.textContent).toContain(OTHER_VIEW_NOTICE.elsewhere);
    confirmPush(HEADING.id);
    await waitFor(() => expect(notice()).toBeNull(), WAIT);
    expectDisabled(false);
  });

  it('reads the file again when the other view’s draft is gone', async () => {
    writeDraft(localStorage, draftOf());
    let note = NOTE;
    const getNote = vi.fn(() => Promise.resolve(note));
    const api = { getNote } as unknown as NotesApi;
    render(
      <NoteScreen id="note-1" api={api} lookup={buildLookup({ nodes: [NOTE] })} onOpen={() => 0} />,
    );
    await loaded();
    await waitFor(() => expect(notice()).not.toBeNull(), WAIT);
    // That view's change has reached the server.
    note = { ...NOTE, rev: 'r2', text: draftOf().text };
    confirmPush(HEADING.id);
    expect(await screen.findByText('Herons.', {}, WAIT)).toBeTruthy();
  });

  it('a draft that only awaits its push offers nothing to open', async () => {
    const text = NOTE.text.replace('* Wildlife', '* Herons');
    writeDraft(
      localStorage,
      draftOf({ notSynced: true, committed: 'r2', baseRev: 'r2', baseText: text, text }),
    );
    setup();
    await loaded();
    await waitFor(() => expect(notice()).not.toBeNull(), WAIT);
    expectDisabled(true);
    expect(screen.queryByRole('button', { name: 'Open it' })).toBeNull();
  });

  it('the file view’s draft makes a heading node view wait', async () => {
    writeDraft(localStorage, draftOf({ noteId: NOTE.id }));
    setup(HEADING);
    await loaded();
    expectDisabled(true);
  });

  it('a conflict kept there gives the conflict reason and opens that view', async () => {
    writeDraft(localStorage, draftOf({ conflictId: 'c-1' }));
    const opened = vi.fn();
    setup(NOTE, opened);
    await loaded();
    openMenu();
    const item = menuItem('Delete note');
    expect(document.getElementById(item.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      MOVE_IN_CONFLICT,
    );
    openMenu();
    expect(notice()?.textContent).toContain(OTHER_VIEW_NOTICE.conflict);
    fireEvent.click(screen.getByRole('button', { name: 'Open it' }));
    expect(opened).toHaveBeenCalledWith(HEADING.id);
    // Only the note's actions wait: a heading of this view can still be edited.
    expect(pencil().disabled).toBe(false);
  });

  it('a conflict there outranks this view’s unsynced change', async () => {
    setup();
    await loaded();
    await saveWildlifeField();
    expect(notice()?.textContent).toContain(SECTION_NOTICE.unsaved);
    act(() => {
      writeDraft(defaultStorage(), draftOf({ conflictId: 'c-1' }));
    });
    openMenu();
    const why = (name: string) =>
      document.getElementById(menuItem(name).getAttribute('aria-describedby') ?? '')?.textContent;
    await waitFor(
      () => expect(ACTIONS.map(why)).toEqual(ACTIONS.map(() => MOVE_IN_CONFLICT)),
      WAIT,
    );
  });

  it('does not read the file again while a save of this note is out', async () => {
    writeDraft(localStorage, draftOf());
    const getNote = vi.fn(() => Promise.resolve(NOTE));
    const api = { getNote } as unknown as NotesApi;
    render(
      <NoteScreen id="note-1" api={api} lookup={buildLookup({ nodes: [NOTE] })} onOpen={() => 0} />,
    );
    await loaded();
    await waitFor(() => expect(notice()).not.toBeNull(), WAIT);
    const reads = getNote.mock.calls.length;
    holdSave();
    confirmPush(HEADING.id);
    await waitFor(() => expect(notice()).toBeNull(), WAIT);
    expect(getNote).toHaveBeenCalledTimes(reads);
  });

  it('a draft of another file, or one that changes nothing, does not wait', async () => {
    writeDraft(localStorage, draftOf({ noteId: 'h-other', file: 'permanent/other.org' }));
    writeDraft(localStorage, draftOf({ text: NOTE.text }));
    setup();
    await loaded();
    expect(notice()).toBeNull();
    expectDisabled(false);
    // It is that view's draft: looked at, never deleted from here.
    expect(readDraft(localStorage, HEADING.id)).not.toBeNull();
  });

  it('an open Move sheet closes when a draft is kept', async () => {
    setup();
    await loaded();
    openMenu();
    fireEvent.click(menuItem('Move to…'));
    await screen.findByRole('dialog', {}, WAIT);
    act(() => {
      writeDraft(defaultStorage(), draftOf());
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    openMenu();
    const item = menuItem('Move to…');
    expect(document.getElementById(item.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      MOVE_DRAFT_WAITS,
    );
  });
});

describe('a notice removed by a change in storage while it has the focus', () => {
  const title = () => screen.getByRole('heading', { level: 1, name: 'Sample Pond' });
  const announced = () => screen.queryByText(WAIT_OVER) !== null;
  const otherTabClears = () => {
    localStorage.clear();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
  };
  const focusOn = async (name: string) => {
    const button = await screen.findByRole('button', { name }, WAIT);
    act(() => button.focus());
    expect(document.activeElement).toBe(button);
    return button;
  };
  it('from “Open it”, moves it to the title and says why', async () => {
    writeDraft(localStorage, draftOf());
    setup();
    await loaded();
    await focusOn('Open it');
    expect(announced()).toBe(false);
    otherTabClears();
    await waitFor(() => expect(notice()).toBeNull(), WAIT);
    expect(document.activeElement).toBe(title());
    expect(announced()).toBe(true);
  });

  it('from “Open in Edit”, moves it to the title and says why', async () => {
    setup();
    await loaded();
    await saveWildlifeField();
    await focusOn('Open in Edit');
    confirmPush();
    await waitFor(() => expect(notice()).toBeNull(), WAIT);
    expect(document.activeElement).toBe(title());
    expect(announced()).toBe(true);
  });

  it('leaves focus that is elsewhere where it is, and says nothing', async () => {
    writeDraft(localStorage, draftOf());
    setup();
    await loaded();
    await waitFor(() => expect(notice()).not.toBeNull(), WAIT);
    const elsewhere = await focusOn('More actions');
    otherTabClears();
    await waitFor(() => expect(notice()).toBeNull(), WAIT);
    expect(document.activeElement).toBe(elsewhere);
    expect(announced()).toBe(false);
  });

  it('does not take focus that was nowhere', async () => {
    writeDraft(localStorage, draftOf());
    setup();
    await loaded();
    await waitFor(() => expect(notice()).not.toBeNull(), WAIT);
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    otherTabClears();
    await waitFor(() => expect(notice()).toBeNull(), WAIT);
    expect(document.activeElement).toBe(document.body);
    expect(announced()).toBe(false);
  });

  it('moves it to the notice that takes its place', async () => {
    setup();
    await loaded();
    await saveWildlifeField();
    act(() => {
      writeDraft(defaultStorage(), draftOf());
    });
    await focusOn('Open in Edit');
    confirmPush();
    await waitFor(() => expect(notice()?.textContent).toContain(OTHER_VIEW_NOTICE.elsewhere), WAIT);
    expect(document.activeElement).toBe(notice());
    expect(announced()).toBe(false);
    // And on to the title when that one goes too.
    confirmPush(HEADING.id);
    await waitFor(() => expect(notice()).toBeNull(), WAIT);
    expect(document.activeElement).toBe(title());
    expect(announced()).toBe(true);
  });

  it('moves it to the notice when only the button goes', async () => {
    writeDraft(localStorage, draftOf());
    setup();
    await loaded();
    await focusOn('Open it');
    const text = NOTE.text.replace('* Wildlife', '* Herons');
    act(() => {
      writeDraft(
        defaultStorage(),
        draftOf({ notSynced: true, committed: 'r2', baseRev: 'r2', baseText: text, text }),
      );
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Open it' })).toBeNull(), WAIT);
    expect(document.activeElement).toBe(notice());
    expect(announced()).toBe(false);
  });

  it('does not say the wait is over while a save of this note is out', async () => {
    writeDraft(localStorage, draftOf());
    setup();
    await loaded();
    await focusOn('Open it');
    holdSave();
    confirmPush(HEADING.id);
    await waitFor(() => expect(notice()).toBeNull(), WAIT);
    expect(document.activeElement).toBe(title());
    expect(announced()).toBe(false);
  });

  it('takes the announcement back when a wait begins again', async () => {
    writeDraft(localStorage, draftOf());
    setup();
    await loaded();
    await focusOn('Open it');
    otherTabClears();
    await waitFor(() => expect(announced()).toBe(true), WAIT);
    act(() => {
      writeDraft(defaultStorage(), draftOf());
    });
    await waitFor(() => expect(notice()).not.toBeNull(), WAIT);
    expect(announced()).toBe(false);
  });
});

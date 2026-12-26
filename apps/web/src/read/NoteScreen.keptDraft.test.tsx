/** @vitest-environment jsdom */
/**
 * The note's own writes (Link to MOC, Choose a different MOC, Add a note to this
 * map, Move to…, Delete note) wait while a draft of the note is kept on this
 * device, from a section field or from the note's editor: a delete would leave
 * that draft behind.
 */
import { EditorView } from '@codemirror/view';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexSnapshot, NoteResponse, NotesApi, SaveResult } from '../api/client';
import { writeDraft, type Draft } from '../editor/drafts';
import { beginSave } from '../editor/pending-saves';
import { MOVE_DRAFT_WAITS, MOVE_IN_CONFLICT } from '../move/useMoveNote';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { buildLookup } from './lookup';
import { NOTE } from './note-fixture';
import { NoteScreen } from './NoteScreen';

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
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

const WAIT = { timeout: 4000 };
const NOT_SYNCED: SaveResult = { kind: 'not-synced', rev: 'r1', message: 'Not synced.' };
const CONFLICT: SaveResult = { kind: 'conflict', conflictId: 'c-1' };

const PARENT: NoteResponse = { ...NOTE, id: 'map-1', title: 'Sample Map', tags: ['moc'] };
const WITH_PARENT: NoteResponse = {
  ...NOTE,
  text: NOTE.text.replace('#+created', '#+parent: [[id:map-1][Sample Map]]\n#+created'),
};

/** A screen on `first`; saves answer `server.answer`, or land when it is null. */
async function setup(
  first: NoteResponse = NOTE,
  answer: SaveResult | null = null,
  deleteNote: unknown = () => Promise.reject(new Error('unused')),
) {
  let note = first;
  const server = { answer };
  const unused = () => Promise.reject(new Error('unused'));
  const api = {
    getIndex: unused,
    getNote: () => Promise.resolve(note),
    search: unused,
    createNote: unused,
    saveNote: (_id: string, body: { text: string }) => {
      if (server.answer) return Promise.resolve(server.answer);
      note = { ...note, rev: 'r2', text: body.text };
      return Promise.resolve({ kind: 'saved' as const, rev: 'r2', changed: true });
    },
    listFolders: unused,
    moveNote: unused,
    deleteNote,
    linkToMoc: unused,
  } as unknown as NotesApi;
  const lookup = buildLookup({ nodes: [note, PARENT] });
  const index = { rev: note.rev, root: 'another-note', nodes: [note] } as unknown as IndexSnapshot;
  const view = render(
    <NoteScreen id="note-1" api={api} lookup={lookup} index={index} onOpen={() => undefined} />,
  );
  return { server, view };
}

const loaded = () => screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
const notice = () => document.querySelector('[data-section-notice]');
const pause = () => new Promise((resolve) => setTimeout(resolve, 300));

function type(field: HTMLElement, insert: string) {
  act(() => {
    EditorView.findFromDOM(field)!.dispatch({
      changes: { from: 0, to: 0, insert },
      userEvent: 'input.type',
    });
  });
}

/** Types in the "Wildlife" field and saves into `answer`: the field ends closed, its draft kept. */
async function keepSectionDraft(answer: SaveResult) {
  fireEvent.click(screen.getByRole('button', { name: 'Edit “Wildlife”' }));
  type(await screen.findByRole('textbox', { name: 'Edit “Wildlife”' }, WAIT), '* Herons\n');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  if (answer.kind === 'conflict') {
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }, WAIT));
  }
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull(), WAIT);
  await waitFor(() => expect(notice()).not.toBeNull(), WAIT);
}

const draftOf = (extra: Partial<Draft> = {}): Draft => ({
  v: 1,
  noteId: NOTE.id,
  file: NOTE.file,
  baseRev: NOTE.rev,
  baseText: NOTE.text,
  text: NOTE.text.replace('* Wildlife', '* Wildlife\nHerons.'),
  updatedAt: Date.now(),
  ...extra,
});

/** The note editor holds a draft and is left for Read. */
async function keepEditorDraft(extra: Partial<Draft> = {}) {
  writeDraft(localStorage, draftOf(extra));
  const made = await setup(NOTE, extra.conflictId ? null : NOT_SYNCED);
  if (extra.conflictId) {
    fireEvent.click(await screen.findByRole('button', { name: 'Back to Read' }, WAIT));
  } else {
    await screen.findByRole('textbox', { name: 'Note text' }, WAIT);
    fireEvent.click(screen.getByRole('radio', { name: 'Read' }));
  }
  await waitFor(() => expect(notice()).not.toBeNull(), WAIT);
  return made;
}

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
const menuItem = (name: string) => screen.getByRole('menuitem', { name });
const describedBy = (el: HTMLElement) =>
  document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent;

function expectWaiting(reason: string, names = ['Link to MOC', 'Move to…', 'Delete note']) {
  openMenu();
  for (const name of names) {
    const item = menuItem(name);
    expect(item.getAttribute('aria-disabled')).toBe('true');
    // The one sentence, said once, not once per action.
    expect(describedBy(item)).toBe(reason);
    fireEvent.click(item);
    expect(screen.queryByRole('dialog')).toBeNull();
  }
  openMenu();
}

async function expectFree() {
  await waitFor(() => expect(notice()).toBeNull(), WAIT);
  await pause();
  openMenu();
  for (const name of ['Link to MOC', 'Move to…', 'Delete note']) {
    expect(menuItem(name).getAttribute('aria-disabled')).toBeNull();
  }
  fireEvent.click(menuItem('Delete note'));
  expect(screen.getByRole('dialog')).toBeTruthy();
}

const KEPT = [
  ['not synced', NOT_SYNCED, MOVE_DRAFT_WAITS],
  ['in conflict', CONFLICT, MOVE_IN_CONFLICT],
] as const;

describe('the note’s actions wait on a kept section draft', () => {
  it.each(KEPT)(
    '%s: Link to MOC, Move to… and Delete note give the reason',
    async (_name, answer, reason) => {
      await setup(NOTE, answer);
      await loaded();
      await keepSectionDraft(answer);
      expectWaiting(reason);
    },
  );

  it.each(KEPT)('%s: Choose a different MOC waits too', async (_name, answer, reason) => {
    await setup(WITH_PARENT, answer);
    await loaded();
    await keepSectionDraft(answer);
    expectWaiting(reason, ['Choose a different MOC', 'Delete note']);
    openMenu();
    expect(menuItem('Link to MOC').getAttribute('aria-disabled')).toBeNull();
  });

  it.each(KEPT)('%s: Add a note to this map waits too', async (_name, answer, reason) => {
    await setup({ ...NOTE, type: 'moc', tags: ['moc'] }, answer);
    await loaded();
    await keepSectionDraft(answer);
    const add = screen.getByRole('button', { name: 'Add a note to this map' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(screen.getByText(reason)).toBeTruthy();
  });

  it('they work again once the draft is saved from the note editor', async () => {
    const { server } = await setup(NOTE, NOT_SYNCED);
    await loaded();
    await keepSectionDraft(NOT_SYNCED);
    server.answer = null;
    fireEvent.click(screen.getByRole('button', { name: 'Open in Edit' }));
    await screen.findByRole('textbox', { name: 'Note text' }, WAIT);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await loaded();
    await expectFree();
  });
});

describe('a draft kept while the delete confirmation is open', () => {
  it('confirming gives the reason and sends nothing', async () => {
    const deleteNote = vi.fn();
    await setup(NOTE, null, deleteNote);
    await loaded();
    openMenu();
    fireEvent.click(menuItem('Delete note'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    // Another screen's save of this note settles, keeping its draft.
    writeDraft(localStorage, draftOf());
    let end: () => void = () => undefined;
    act(() => {
      end = beginSave(NOTE.id);
    });
    act(() => end());
    await waitFor(() => expect(notice()).not.toBeNull(), WAIT);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(MOVE_DRAFT_WAITS)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(deleteNote).not.toHaveBeenCalled();
  });
});

describe('the note’s actions wait on a draft the note editor keeps', () => {
  it.each([
    ['not synced', {}, MOVE_DRAFT_WAITS],
    ['in conflict', { conflictId: 'c-1' }, MOVE_IN_CONFLICT],
  ] as const)('%s: each gives the reason', async (_name, extra, reason) => {
    await keepEditorDraft(extra);
    expectWaiting(reason);
  });

  it('they work again once the draft is saved', async () => {
    const { server } = await keepEditorDraft();
    server.answer = null;
    fireEvent.click(screen.getByRole('button', { name: 'Open in Edit' }));
    await screen.findByRole('textbox', { name: 'Note text' }, WAIT);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await loaded();
    await expectFree();
  });

  it('they work again once the draft is discarded and the note is reopened', async () => {
    const { view } = await keepEditorDraft({ conflictId: 'c-1' });
    // Resolving on the conflict screen drops the draft; the note opens afresh.
    view.unmount();
    localStorage.clear();
    await setup();
    await loaded();
    await expectFree();
  });
});

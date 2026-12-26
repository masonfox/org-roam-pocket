/** @vitest-environment jsdom */
/**
 * The note's own writes (Link to MOC, Move to…, Delete note, Add a note to this
 * map) wait while a section field is open: the field holds text of the note the
 * server does not have, and a delete would leave its draft behind.
 */
import { EditorView } from '@codemirror/view';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexSnapshot, NoteResponse, NotesApi, SaveResult } from '../api/client';
import { LINK_DRAFT_WAITS } from '../moc/useMocLinking';
import { MOVE_DRAFT_WAITS } from '../move/useMoveNote';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { buildLookup } from './lookup';
import { NOTE } from './note-fixture';
import { NoteScreen } from './NoteScreen';
import { DELETE_DRAFT_WAITS } from './useDeleteNote';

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

async function setup(
  first: NoteResponse,
  parents: NoteResponse[] = [],
  answer: SaveResult | null = null,
) {
  let note = first;
  const getNote = vi.fn(() => Promise.resolve(note));
  const unused = () => Promise.reject(new Error('unused'));
  const api = {
    getIndex: unused,
    getNote,
    search: unused,
    createNote: unused,
    saveNote: (_id: string, body: { text: string }) => {
      if (answer) return Promise.resolve(answer);
      note = { ...note, rev: 'r2', text: body.text };
      return Promise.resolve({ kind: 'saved' as const, rev: 'r2', changed: true });
    },
    listFolders: () => Promise.resolve({ rev: note.rev, folders: ['archive'] }),
    moveNote: unused,
    deleteNote: unused,
    linkToMoc: unused,
  } as unknown as NotesApi;
  const lookup = buildLookup({ nodes: [note, ...parents] });
  const index = { rev: note.rev, root: 'another-note', nodes: [note] } as unknown as IndexSnapshot;
  render(
    <NoteScreen id="note-1" api={api} lookup={lookup} index={index} onOpen={() => undefined} />,
  );
  await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
  return { getNote };
}

async function openField() {
  fireEvent.click(screen.getByRole('button', { name: 'Edit “Wildlife”' }));
  await screen.findByRole('textbox', { name: 'Edit “Wildlife”' }, WAIT);
}

async function cancelField() {
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull(), WAIT);
}

const ITEMS = [
  ['Link to MOC', LINK_DRAFT_WAITS],
  ['Move to…', MOVE_DRAFT_WAITS],
  ['Delete note', DELETE_DRAFT_WAITS],
] as const;

const menu = () => {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  return ITEMS.map(([name, reason]) => ({
    item: screen.getByRole('menuitem', { name }),
    reason,
  }));
};
const describedBy = (el: HTMLElement) =>
  document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent;

describe('the note’s actions wait while a section field is open', () => {
  it('Link to MOC, Move to… and Delete note give the reason and open nothing', async () => {
    await setup(NOTE);
    await openField();
    for (const { item, reason } of menu()) {
      expect(item.getAttribute('aria-disabled')).toBe('true');
      expect(describedBy(item)).toContain(reason.replace(/\.$/u, ''));
      fireEvent.click(item);
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  });

  it('they work again once the field is closed', async () => {
    await setup(NOTE);
    await openField();
    await cancelField();
    for (const { item } of menu()) expect(item.getAttribute('aria-disabled')).toBeNull();
  });

  it('with a parent: "Choose a different MOC" waits, "Link to MOC" still opens the parent', async () => {
    const parent: NoteResponse = { ...NOTE, id: 'map-1', title: 'Sample Map', tags: ['moc'] };
    const text = NOTE.text.replace('#+created', '#+parent: [[id:map-1][Sample Map]]\n#+created');
    await setup({ ...NOTE, text }, [parent]);
    const item = (name: string) => screen.getByRole('menuitem', { name });
    await openField();
    menu();
    expect(item('Choose a different MOC').getAttribute('aria-disabled')).toBe('true');
    expect(describedBy(item('Choose a different MOC'))).toContain('before linking this note');
    expect(item('Link to MOC').getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await cancelField();
    menu();
    expect(item('Choose a different MOC').getAttribute('aria-disabled')).toBeNull();
  });

  it('after the field is saved, Delete note asks, not "still saving"', async () => {
    await setup(NOTE);
    await openField();
    const field = screen.getByRole('textbox', { name: 'Edit “Wildlife”' });
    EditorView.findFromDOM(field)!.dispatch({ changes: { from: 0, to: 0, insert: '* Herons\n' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull(), WAIT);
    // Time for the screen to read the note again (not `waitFor`: clicking in it never settles).
    await new Promise((resolve) => setTimeout(resolve, 300));
    menu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete note' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('a field closed with its draft kept (a conflict) reads nothing again', async () => {
    const { getNote } = await setup(NOTE, [], { kind: 'conflict', conflictId: 'c-1' });
    await openField();
    const field = screen.getByRole('textbox', { name: 'Edit “Wildlife”' });
    EditorView.findFromDOM(field)!.dispatch({ changes: { from: 0, to: 0, insert: '* Herons\n' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const close = await screen.findByRole('button', { name: 'Close' }, WAIT);
    const reads = getNote.mock.calls.length;
    fireEvent.click(close);
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull(), WAIT);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(getNote.mock.calls.length).toBe(reads);
    expect(Object.keys(localStorage).some((k) => k.startsWith('orp-draft:'))).toBe(true);
  });

  // The sheet and the picker are lazy chunks: a field can open before they show.
  it.each(['Move to…', 'Link to MOC'])(
    '%s chosen just before a field opens shows nothing to send from',
    async (name) => {
      await setup(NOTE);
      menu();
      fireEvent.click(screen.getByRole('menuitem', { name }));
      await openField();
      // Time for the chunk to arrive.
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );

  it('Add a note to this map waits too, and works once the field is closed', async () => {
    await setup({ ...NOTE, type: 'moc', tags: ['moc'] });
    const add = () =>
      screen.getByRole('button', { name: 'Add a note to this map' }) as HTMLButtonElement;
    expect(add().disabled).toBe(false);
    await openField();
    expect(add().disabled).toBe(true);
    expect(screen.getByText(LINK_DRAFT_WAITS)).toBeTruthy();
    await cancelField();
    expect(add().disabled).toBe(false);
  });
});

/** @vitest-environment jsdom */
/**
 * The note is read again under an open section field (a pull, the reload after
 * a conflict, the queue's replay): the field stays as typed, the body around it
 * stays as it was, and both catch up when the field closes.
 */
import { EditorView } from '@codemirror/view';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse, NotesApi } from '../api/client';
import { createQueryClient } from '../api/queries';
import { flushQueued, installDialogPolyfill } from '../test-utils';
import { NoteScreen } from './NoteScreen';
import { buildLookup } from './lookup';
import { NOTE } from './note-fixture';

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
const TEXT = '* Frost\n* Beds\nOld bed text.\n';

describe('a reload of the note under an open section field', () => {
  it.each([
    ['the heading line changes', '* Frost theirs\n* Beds\nNew bed text.\n'],
    ['a line is added above the heading', 'Added.\n* Frost\n* Beds\nNew bed text.\n'],
  ])('keeps the typed text and the body when %s', async (_what, upstream) => {
    let note: NoteResponse = { ...NOTE, rev: 'r1', text: TEXT, backlinks: [] };
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      getNote: () => Promise.resolve(note),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    const client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <NoteScreen
          id={note.id}
          api={api}
          lookup={buildLookup({ nodes: [note] })}
          onOpen={() => undefined}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Edit “Frost”' }, WAIT));
    const content = await screen.findByRole('textbox', { name: 'Edit “Frost”' }, WAIT);
    const view = EditorView.findFromDOM(content as HTMLElement) as EditorView;
    act(() => {
      view.dispatch({ changes: { from: view.state.doc.line(1).to, insert: ' mine' } });
    });

    note = { ...note, rev: 'r2', text: upstream };
    await act(() => client.invalidateQueries({ queryKey: ['note'] }));
    // The query tells its observers in a later task.
    await flushQueued();

    expect(view.dom.isConnected).toBe(true);
    expect(view.state.doc.toString()).toBe('* Frost mine');
    expect(document.body.textContent).toContain('Old bed text.');
    expect(document.body.textContent).not.toContain('New bed text.');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.body.textContent).toContain('New bed text.'), WAIT);
  });
});

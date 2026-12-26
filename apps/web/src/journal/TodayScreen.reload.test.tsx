/** @vitest-environment jsdom */
/**
 * The day's note is read again under an open section field (the queue's replay
 * invalidates every note): the field stays as typed until it closes.
 */
import { EditorView } from '@codemirror/view';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexNode, IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import { createQueryClient } from '../api/queries';
import { buildLookup } from '../read/lookup';
import { flushQueued, installDialogPolyfill } from '../test-utils';
import { TodayScreen } from './TodayScreen';
import type { Clock } from './clock';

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
const DAY = '2026-12-20';
const NODE: IndexNode = {
  id: 'day-a',
  title: 'Day A',
  aliases: [],
  file: `journal/${DAY}.org`,
  level: 0,
  olp: null,
  tags: [],
  type: 'journal',
};
const clock: Clock = () => new Date(`${DAY}T12:00:00`);

describe('a reload of the day under an open section field', () => {
  it.each([
    ['the heading line changes', '* Frost theirs\n* Beds\nNew bed text.\n'],
    ['a line is added above the heading', 'Added.\n* Frost\n* Beds\nNew bed text.\n'],
  ])('keeps the typed text and the day when %s', async (_what, upstream) => {
    let note: NoteResponse = {
      ...NODE,
      rev: 'r1',
      text: '* Frost\n* Beds\nOld bed text.\n',
      backlinks: [],
    };
    let reads = 0;
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      getNote: () => {
        reads++;
        return Promise.resolve(note);
      },
      saveNote: () => Promise.reject(new Error('unused')),
    };
    const index: IndexSnapshot = { nodes: [NODE], root: 'root', rev: 'r1', builtAt: '', links: [] };
    const client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <TodayScreen
          api={api}
          date={DAY}
          index={index}
          indexError={false}
          lookup={buildLookup(index)}
          clock={clock}
          onOpen={() => undefined}
          onDay={() => undefined}
          onRetryIndex={() => undefined}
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
    const before = reads;
    await act(() => client.invalidateQueries({ queryKey: ['note'] }));
    expect(reads).toBeGreaterThan(before);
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

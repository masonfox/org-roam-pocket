/** @vitest-environment jsdom */
/**
 * Section actions by keyboard (journal-today "Section actions by keyboard"):
 * Alt+Up/Alt+Down with focus on a heading's pencil or `⋯` enters move mode
 * and steps the heading; in move mode the same keys keep stepping it, Enter
 * is Done and Escape is Cancel. Covers the read view (NoteScreen); the day
 * view's own wiring is covered by TodayScreen.keyboard.test.tsx. Uses the
 * same `NOTE` fixture as NoteScreen.sections.test.tsx: top-level siblings
 * `Plants` (with a child `Marginal`) and `Wildlife`, so Plants can move down
 * past Wildlife and back. `fireEvent.keyDown` (not `userEvent.keyboard`) for
 * the Alt combos, as the editor's own Alt-arrow tests do (crlf.test.ts,
 * NoteScreen.edit.test.tsx): precise control of the event's modifier flags.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse, NotesApi, SaveRequest, SaveResult } from '../api/client';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { NoteScreen } from './NoteScreen';
import { buildLookup } from './lookup';
import { NOTE } from './note-fixture';

let restoreDialog: () => void;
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

function memoryApi(initial: NoteResponse, answer?: SaveResult) {
  let note = initial;
  let n = 1;
  const saves: SaveRequest[] = [];
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    getNote: () => Promise.resolve(note),
    saveNote: (_id, body) => {
      saves.push(body);
      if (answer) return Promise.resolve(answer);
      note = { ...note, rev: `r${++n}`, text: body.text };
      return Promise.resolve({ kind: 'saved', rev: note.rev, changed: true });
    },
  };
  return { api, saves, current: () => note };
}

async function renderIt(note: NoteResponse, api: NotesApi) {
  render(
    <NoteScreen
      id={note.id}
      api={api}
      lookup={buildLookup({ nodes: [note] })}
      onOpen={() => undefined}
    />,
  );
  await screen.findByRole('heading', { level: 1, name: note.title });
}

const altDown = { key: 'ArrowDown', altKey: true };
const altUp = { key: 'ArrowUp', altKey: true };
const enter = { key: 'Enter' };
const escape = { key: 'Escape' };

describe('section actions by keyboard: the pencil or ⋯ starts move mode', () => {
  it('Alt+Down on the pencil enters move mode and steps once', async () => {
    const { api } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    const pencil = screen.getByRole('button', { name: 'Edit “Plants”' });
    fireEvent.keyDown(pencil, altDown);
    // Move mode: the row's two controls are now the up/down arrows, named for Plants.
    const up = await screen.findByRole('button', { name: 'Move “Plants” up' });
    const down = screen.getByRole('button', { name: 'Move “Plants” down' });
    expect(screen.queryByRole('button', { name: 'Edit “Plants”' })).toBeNull();
    // Plants has only one sibling (Wildlife): after this one step it is last,
    // so Down is disabled; focus falls back to the other (enabled) arrow, Up,
    // rather than being lost to the body.
    expect((down as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(up));
  });

  it('Alt+Down on the ⋯ button enters move mode the same way', async () => {
    const { api } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    const ellipsis = screen.getByRole('button', { name: 'More actions for “Plants”' });
    fireEvent.keyDown(ellipsis, altDown);
    expect(await screen.findByRole('button', { name: 'Move “Plants” down' })).toBeTruthy();
  });

  it('Alt+Up on the pencil of the first sibling is refused (no move mode)', async () => {
    const { api } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    // Plants is the first top-level heading: moving it up is refused.
    const pencil = screen.getByRole('button', { name: 'Edit “Plants”' });
    fireEvent.keyDown(pencil, altUp);
    expect(screen.queryByRole('button', { name: 'Move “Plants” up' })).toBeNull();
    // Still the ordinary row: nothing changed.
    expect(screen.getByRole('button', { name: 'Edit “Plants”' })).toBeTruthy();
  });
});

describe('in move mode: the same keys keep stepping; Enter is Done, Escape is Cancel', () => {
  it('a second step keeps stepping; focus stays on the controls that moved', async () => {
    const { api } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit “Plants”' }), altDown);
    const up = await screen.findByRole('button', { name: 'Move “Plants” up' });
    // Plants has only one sibling (Wildlife): Down is now refused (disabled)
    // and focus fell back to Up. Up, back to where it started, is the
    // second step that actually moves.
    await waitFor(() => expect(document.activeElement).toBe(up));
    fireEvent.keyDown(up, altUp);
    const down = screen.getByRole('button', { name: 'Move “Plants” down' });
    expect((up as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(down));
  });

  it('Enter in move mode is Done: one save with the heading moved', async () => {
    const { api, saves, current } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit “Plants”' }), altDown);
    const down = await screen.findByRole('button', { name: 'Move “Plants” down' });
    fireEvent.keyDown(down, enter);
    await waitFor(() => expect(saves).toHaveLength(1), WAIT);
    expect(current().text.indexOf('* Wildlife')).toBeLessThan(current().text.indexOf('* Plants'));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Move “Plants” down' })).toBeNull(),
    );
  });

  it('Escape in move mode is Cancel: nothing is saved', async () => {
    const { api, saves, current } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit “Plants”' }), altDown);
    const down = await screen.findByRole('button', { name: 'Move “Plants” down' });
    fireEvent.keyDown(down, escape);
    expect(saves).toHaveLength(0);
    expect(current().text).toBe(NOTE.text);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Move “Plants” down' })).toBeNull(),
    );
  });
});

describe('focus returns sensibly after Done or Cancel', () => {
  it('Cancel returns focus to the pencil of the heading that was moving', async () => {
    const { api } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit “Plants”' }), altDown);
    const down = await screen.findByRole('button', { name: 'Move “Plants” down' });
    fireEvent.keyDown(down, escape);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit “Plants”' })),
    );
  });

  it('Done returns focus to the pencil of the heading that moved', async () => {
    const { api, saves } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit “Plants”' }), altDown);
    const down = await screen.findByRole('button', { name: 'Move “Plants” down' });
    fireEvent.keyDown(down, enter);
    await waitFor(() => expect(saves).toHaveLength(1), WAIT);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit “Plants”' })),
    );
  });
});

describe('every control has an accessible name', () => {
  it('the pencil, the ⋯ and, in move mode, the arrows are all named for the heading', async () => {
    const { api } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    expect(screen.getByRole('button', { name: 'Edit “Plants”' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More actions for “Plants”' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit “Plants”' }), altDown);
    expect(await screen.findByRole('button', { name: 'Move “Plants” up' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move “Plants” down' })).toBeTruthy();
  });
});

describe('moves are announced', () => {
  it('a step highlights the whole moving subtree, and the move bar names the action', async () => {
    const { api } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit “Plants”' }), altDown);
    await screen.findByRole('button', { name: 'Move “Plants” down' });
    // The move bar (Cancel/Done) is present while move mode is active: an
    // observable, queryable state change a screen reader user can act on.
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    // Plants and its child Marginal are both in the moving subtree.
    expect(document.querySelectorAll('[data-move-highlight]')).toHaveLength(2);
  });
});

describe('offline: Alt+Up/Down does nothing (Move is disabled with a reason)', () => {
  it('no move mode starts while offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { api, saves } = memoryApi(NOTE);
    await renderIt(NOTE, api);
    const pencil = screen.getByRole('button', { name: 'Edit “Plants”' }) as HTMLButtonElement;
    expect(pencil.disabled).toBe(true);
    fireEvent.keyDown(pencil, altDown);
    expect(screen.queryByRole('button', { name: 'Move “Plants” down' })).toBeNull();
    expect(saves).toHaveLength(0);
  });
});

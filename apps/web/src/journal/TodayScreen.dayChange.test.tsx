/** @vitest-environment jsdom */
/**
 * Multi Review correctness-1 (`TodayScreen.tsx`): changing the shown day
 * mid-move must cancel move mode (the spec's "nothing is written" for
 * Cancel, or leaving the screen), not just reset the section editor.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexNode, IndexSnapshot, NoteResponse, NotesApi, SaveRequest } from '../api/client';
import { buildLookup } from '../read/lookup';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { TodayScreen } from './TodayScreen';
import type { Clock } from './clock';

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
const DAY_A = '2026-12-20';
const DAY_B = '2026-12-21';
/** Two top-level siblings, the first with one child: Frost can swap with Beds. */
const TEXT_A = '* Frost\n** Mulch\n* Beds\n';
const TEXT_B = '* Walk\n* Kitchen\n';
const NODE_A: IndexNode = {
  id: 'day-a',
  title: 'Day A',
  aliases: [],
  file: `journal/${DAY_A}.org`,
  level: 0,
  olp: null,
  tags: [],
  type: 'journal',
};
const NODE_B: IndexNode = {
  id: 'day-b',
  title: 'Day B',
  aliases: [],
  file: `journal/${DAY_B}.org`,
  level: 0,
  olp: null,
  tags: [],
  type: 'journal',
};
const clock: Clock = () => new Date(`${DAY_A}T12:00:00`);

function memoryApi() {
  const notes = new Map<string, NoteResponse>([
    ['day-a', { ...NODE_A, rev: 'ra1', text: TEXT_A, backlinks: [] }],
    ['day-b', { ...NODE_B, rev: 'rb1', text: TEXT_B, backlinks: [] }],
  ]);
  const saves: SaveRequest[] = [];
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    getNote: (id) =>
      notes.has(id) ? Promise.resolve(notes.get(id)!) : Promise.reject(new Error('404')),
    saveNote: (id, body) => {
      saves.push(body);
      const n = notes.get(id)!;
      notes.set(id, { ...n, rev: 'rX', text: body.text });
      return Promise.resolve({ kind: 'saved', rev: 'rX', changed: true });
    },
  };
  return { api, saves };
}

describe('Today: day navigation mid-move (correctness-1)', () => {
  it('cancels move mode (no save, no stale move bar) when the shown day changes', async () => {
    const { api, saves } = memoryApi();
    const index: IndexSnapshot = {
      rev: 'r1',
      builtAt: '',
      nodes: [NODE_A, NODE_B],
      links: [],
      root: null,
    };
    const lookup = buildLookup(index);
    const { rerender } = render(
      <TodayScreen
        api={api}
        date={DAY_A}
        clock={clock}
        index={index}
        indexError={false}
        onRetryIndex={() => undefined}
        lookup={lookup}
        onOpen={() => undefined}
        onDay={() => undefined}
      />,
    );
    const pencil = await screen.findByRole('button', { name: 'Edit “Frost”' }, WAIT);
    fireEvent.keyDown(pencil, { key: 'ArrowDown', altKey: true });
    await screen.findByRole('button', { name: 'Move “Frost” down' });
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();

    // Navigate to a different day while move mode is still open.
    rerender(
      <TodayScreen
        api={api}
        date={DAY_B}
        clock={clock}
        index={index}
        indexError={false}
        onRetryIndex={() => undefined}
        lookup={lookup}
        onOpen={() => undefined}
        onDay={() => undefined}
      />,
    );

    await waitFor(() => expect(screen.getByText('Walk')).toBeTruthy());
    // The move bar is gone, and Done never got a chance to save anything.
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move “Frost” down' })).toBeNull();
    expect(saves).toHaveLength(0);

    // Back to day A: without the fix, the hook's stale `move` (still keyed
    // to day A's noteId) would resurface here and show the arrows again,
    // even though the user never re-entered move mode.
    rerender(
      <TodayScreen
        api={api}
        date={DAY_A}
        clock={clock}
        index={index}
        indexError={false}
        onRetryIndex={() => undefined}
        lookup={lookup}
        onOpen={() => undefined}
        onDay={() => undefined}
      />,
    );
    await screen.findByRole('button', { name: 'Edit “Frost”' }, WAIT);
    expect(screen.queryByRole('button', { name: 'Move “Frost” down' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  });
});

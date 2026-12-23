/** @vitest-environment jsdom */
/**
 * Section actions by keyboard (journal-today "Section actions by keyboard")
 * on Today: Alt+Up/Alt+Down with focus on a heading's pencil or `⋯` enters
 * move mode and steps the heading; in move mode the same keys keep
 * stepping it, Enter is Done and Escape is Cancel. Mirrors
 * NoteScreen.keyboard.test.tsx's scenarios for the day view (`TodayScreen`'s
 * `DayBody`). `TodayScreen` is rendered directly (not through `App`): the
 * day's index node, text and clock are the only fixtures it needs.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  IndexNode,
  IndexSnapshot,
  NoteResponse,
  NotesApi,
  SaveRequest,
  SaveResult,
} from '../api/client';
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
const DAY = '2026-12-22';
/** Two top-level siblings, the first with one child: Frost can swap with Beds. */
const TEXT = '* Frost\n** Mulch\n* Beds\n';
const NODE: IndexNode = {
  id: 'day-1',
  title: 'Day',
  aliases: [],
  file: `journal/${DAY}.org`,
  level: 0,
  olp: null,
  tags: [],
  type: 'journal',
};
const clock: Clock = () => new Date(`${DAY}T12:00:00`);

function memoryApi(initial = TEXT, answer?: SaveResult) {
  let note: NoteResponse = { ...NODE, rev: 'r1', text: initial, backlinks: [] };
  let n = 1;
  const saves: SaveRequest[] = [];
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    getNote: (id) => (id === note.id ? Promise.resolve(note) : Promise.reject(new Error('404'))),
    saveNote: (_id, body) => {
      saves.push(body);
      if (answer) return Promise.resolve(answer);
      note = { ...note, rev: `r${++n}`, text: body.text };
      return Promise.resolve({ kind: 'saved', rev: note.rev, changed: true });
    },
  };
  return { api, saves, current: () => note };
}

async function renderIt(api: NotesApi) {
  const index: IndexSnapshot = { rev: 'r1', builtAt: '', nodes: [NODE], links: [], root: null };
  render(
    <TodayScreen
      api={api}
      date={DAY}
      clock={clock}
      index={index}
      indexError={false}
      onRetryIndex={() => undefined}
      lookup={buildLookup(index)}
      onOpen={() => undefined}
      onDay={() => undefined}
    />,
  );
  await screen.findByRole('button', { name: 'Edit “Frost”' }, WAIT);
}

describe('Today: Move with no sibling to pass', () => {
  it('the only top-level heading has Move disabled, and says why', async () => {
    const { api } = memoryApi('* Frost\n** Mulch\n');
    await renderIt(api);
    fireEvent.click(screen.getByRole('button', { name: 'More actions for “Frost”' }));
    const move =
      screen.queryByRole('menuitem', { name: 'Move' }) ??
      screen.getByRole('button', { name: 'Move' });
    expect(move.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('Only top-level heading')).toBeTruthy();
  });
});

const altDown = { key: 'ArrowDown', altKey: true };
const altUp = { key: 'ArrowUp', altKey: true };
const enter = { key: 'Enter' };
const escape = { key: 'Escape' };

describe('Today: section actions by keyboard', () => {
  it('Alt+Down on the pencil enters move mode and steps once', async () => {
    const { api } = memoryApi();
    await renderIt(api);
    const pencil = screen.getByRole('button', { name: 'Edit “Frost”' });
    fireEvent.keyDown(pencil, altDown);
    const up = await screen.findByRole('button', { name: 'Move “Frost” up' });
    const down = screen.getByRole('button', { name: 'Move “Frost” down' });
    expect(screen.queryByRole('button', { name: 'Edit “Frost”' })).toBeNull();
    // Frost has only one sibling (Beds): after this one step it is last, so
    // Down is disabled; focus falls back to the other (enabled) arrow, Up.
    expect((down as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(up));
  });

  it('Alt+Down on the ⋯ button enters move mode the same way', async () => {
    const { api } = memoryApi();
    await renderIt(api);
    const ellipsis = screen.getByRole('button', { name: 'More actions for “Frost”' });
    fireEvent.keyDown(ellipsis, altDown);
    expect(await screen.findByRole('button', { name: 'Move “Frost” down' })).toBeTruthy();
  });

  it('Alt+Up on the pencil of the first sibling is refused (no move mode)', async () => {
    const { api } = memoryApi();
    await renderIt(api);
    const pencil = screen.getByRole('button', { name: 'Edit “Frost”' });
    fireEvent.keyDown(pencil, altUp);
    expect(screen.queryByRole('button', { name: 'Move “Frost” up' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit “Frost”' })).toBeTruthy();
  });

  it('a second step keeps stepping; focus stays on the controls that moved', async () => {
    const { api } = memoryApi();
    await renderIt(api);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit “Frost”' }), altDown);
    const up = await screen.findByRole('button', { name: 'Move “Frost” up' });
    await waitFor(() => expect(document.activeElement).toBe(up));
    fireEvent.keyDown(up, altUp);
    const down = screen.getByRole('button', { name: 'Move “Frost” down' });
    expect((up as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(down));
  });

  it('Enter in move mode is Done: one save with the heading moved', async () => {
    const { api, saves, current } = memoryApi();
    await renderIt(api);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit “Frost”' }), altDown);
    const down = await screen.findByRole('button', { name: 'Move “Frost” down' });
    fireEvent.keyDown(down, enter);
    await waitFor(() => expect(saves).toHaveLength(1), WAIT);
    expect(current().text.indexOf('* Beds')).toBeLessThan(current().text.indexOf('* Frost'));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Move “Frost” down' })).toBeNull(),
    );
  });

  it('Escape in move mode is Cancel: nothing is saved', async () => {
    const { api, saves, current } = memoryApi();
    await renderIt(api);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit “Frost”' }), altDown);
    const down = await screen.findByRole('button', { name: 'Move “Frost” down' });
    fireEvent.keyDown(down, escape);
    expect(saves).toHaveLength(0);
    expect(current().text).toBe(TEXT);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Move “Frost” down' })).toBeNull(),
    );
  });

  it('Cancel returns focus to the pencil of the heading that was moving', async () => {
    const { api } = memoryApi();
    await renderIt(api);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit “Frost”' }), altDown);
    const down = await screen.findByRole('button', { name: 'Move “Frost” down' });
    fireEvent.keyDown(down, escape);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit “Frost”' })),
    );
  });

  it('Done returns focus to the pencil of the heading that moved', async () => {
    const { api, saves } = memoryApi();
    await renderIt(api);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit “Frost”' }), altDown);
    const down = await screen.findByRole('button', { name: 'Move “Frost” down' });
    fireEvent.keyDown(down, enter);
    await waitFor(() => expect(saves).toHaveLength(1), WAIT);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit “Frost”' })),
    );
  });

  it('a step highlights the whole moving subtree', async () => {
    const { api } = memoryApi();
    await renderIt(api);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit “Frost”' }), altDown);
    await screen.findByRole('button', { name: 'Move “Frost” down' });
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    // Frost and its child Mulch are both in the moving subtree.
    expect(document.querySelectorAll('[data-move-highlight]')).toHaveLength(2);
  });

  it('offline: Alt+Down does nothing (Move is disabled with a reason)', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { api, saves } = memoryApi();
    await renderIt(api);
    const pencil = screen.getByRole('button', { name: 'Edit “Frost”' }) as HTMLButtonElement;
    expect(pencil.disabled).toBe(true);
    fireEvent.keyDown(pencil, altDown);
    expect(screen.queryByRole('button', { name: 'Move “Frost” down' })).toBeNull();
    expect(saves).toHaveLength(0);
  });
});

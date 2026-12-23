/** @vitest-environment jsdom */
/**
 * Multi Review correctness-2: the `⋯` sheet/menu's subtitle must say "its
 * own note" when the heading itself carries an `:ID:` — previously
 * `ownNote` was hardcoded `false` at both `TodayScreen` and `NoteScreen`'s
 * call sites, so this never showed even though the data was available.
 */
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexNode, IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import { buildLookup } from '../read/lookup';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { NoteScreen } from '../read/NoteScreen';
import { TodayScreen } from './TodayScreen';
import type { Clock } from './clock';

let restoreDialog: () => void;
beforeEach(() => {
  localStorage.clear();
  restoreDialog = installDialogPolyfill();
  // Force the phone bottom-sheet path (coarse pointer or sub-768px width):
  // only the sheet shows the ownNote subtitle, the desktop OverflowMenu doesn't.
  window.matchMedia = ((query: string) => ({
    matches: query.includes('coarse'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

const WAIT = { timeout: 4000 };

describe('correctness-2: ownNote subtitle, Today', () => {
  const DAY = '2026-12-22';
  const TEXT = '* Frost\n:PROPERTIES:\n:ID: n-1\n:END:\n* Beds\n';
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

  it('shows "its own note" for a heading with its own :ID:, not for one without', async () => {
    const note: NoteResponse = { ...NODE, rev: 'r1', text: TEXT, backlinks: [] };
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      getNote: () => Promise.resolve(note),
      saveNote: () => Promise.reject(new Error('unused')),
    };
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
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions for “Frost”' }));
    expect(screen.getByText(/its own note/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'More actions for “Beds”' }));
    expect(screen.queryByText(/its own note/)).toBeNull();
  });
});

describe('correctness-2: ownNote subtitle, the Note view', () => {
  const TEXT = [
    '#+title: Compost basics',
    '',
    '* Bins',
    ':PROPERTIES:',
    ':ID: n-1',
    ':END:',
    '* Ratios',
  ].join('\n');
  const NOTE: NoteResponse = {
    id: 'note-1',
    title: 'Compost basics',
    aliases: [],
    file: 'permanent/compost.org',
    level: 0,
    olp: null,
    tags: [],
    type: 'note',
    rev: 'r1',
    text: TEXT,
    backlinks: [],
  };

  it('shows "its own note" for a heading with its own :ID:, not for one without', async () => {
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      getNote: () => Promise.resolve(NOTE),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    render(
      <NoteScreen
        id={NOTE.id}
        api={api}
        lookup={buildLookup({ nodes: [NOTE] })}
        onOpen={() => undefined}
      />,
    );
    await screen.findByRole('heading', { level: 1, name: 'Compost basics' });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions for “Bins”' }));
    expect(screen.getByText(/its own note/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'More actions for “Ratios”' }));
    expect(screen.queryByText(/its own note/)).toBeNull();
  });
});

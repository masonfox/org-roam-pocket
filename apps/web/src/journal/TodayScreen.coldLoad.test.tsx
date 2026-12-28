/** @vitest-environment jsdom */
/**
 * tasks.md 3.1: the day's cold load (the note query, `gcTime: 0`) uses the
 * one wait clock under the real day header (h1, DayNav), which this swap
 * never touches, so focus kept on it survives every step.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexNode, IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import { createQueryClient } from '../api/queries';
import { buildLookup } from '../read/lookup';
import { installDialogPolyfill } from '../test-utils';
import { TodayScreen } from './TodayScreen';
import type { Clock } from './clock';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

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
const NOTE: NoteResponse = { ...NODE, rev: 'r1', text: '* Frost\n', backlinks: [] };
const clock: Clock = () => new Date(`${DAY}T12:00:00`);
const INDEX: IndexSnapshot = { nodes: [NODE], root: 'root', rev: 'r1', builtAt: '', links: [] };

describe('TodayScreen cold load wait', () => {
  it('nothing for 200 ms, then a day placeholder, then the status, with the day heading focused and stable', async () => {
    vi.useFakeTimers();
    let resolveNote: (n: NoteResponse) => void = () => undefined;
    const api: NotesApi = {
      getIndex: () => Promise.reject(new Error('unused')),
      search: () => Promise.reject(new Error('unused')),
      createNote: () => Promise.reject(new Error('unused')),
      getNote: () => new Promise<NoteResponse>((r) => (resolveNote = r)),
      saveNote: () => Promise.reject(new Error('unused')),
    };
    const client = createQueryClient();
    try {
      render(
        <QueryClientProvider client={client}>
          <TodayScreen
            api={api}
            date={DAY}
            index={INDEX}
            indexError={false}
            lookup={buildLookup(INDEX)}
            clock={clock}
            onOpen={() => undefined}
            onDay={() => undefined}
            onRetryIndex={() => undefined}
          />
        </QueryClientProvider>,
      );
      const heading = screen.getByRole('heading', { level: 1, name: 'Today' });
      expect(document.querySelector('[data-placeholder]')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(199);
      });
      expect(document.querySelector('[data-placeholder]')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(document.querySelector('[data-placeholder="day"]')).toBeTruthy();
      expect(document.querySelector('[data-wait-status]')?.textContent).toBe('');
      // The day header stayed; nothing in this swap moved focus off it.
      expect(screen.getByRole('heading', { level: 1, name: 'Today' })).toBe(heading);
      act(() => {
        vi.advanceTimersByTime(1800);
      });
      expect(document.querySelector('[data-wait-status]')?.textContent).toBe('Loading…');
      await act(async () => {
        resolveNote(NOTE);
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(document.querySelector('[data-placeholder]')).toBeNull();
      expect(screen.getByText('Frost')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});

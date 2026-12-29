/** @vitest-environment jsdom */
/**
 * Task 4.4 of `queue-first-journal-adds` (design decision 6; offline-queue
 * "Day edits wait for pending adds"): while a day has an entry that is
 * being added (online, not yet failed or refused) or sent but not yet
 * shown, that day's pencil (and so Move and Delete, gated by the same
 * `canEdit`) waits with the "still saving" sentence, without registering a
 * write in `pending-saves` (the hold is computed from the queue's mirror
 * alone — `isSaving` is never asked). The hold ends once the entry fails.
 */
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexNode, IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import { isSaving } from '../editor/pending-saves';
import { buildLookup } from '../read/lookup';
import { newEntryId, type QueueEntry, type QueueState } from '../offline/queue';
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
const DAY = '2026-12-20';
const TEXT = '* Frost\n** Mulch\n';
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

function memoryApi() {
  const note: NoteResponse = { ...NODE, rev: 'ra1', text: TEXT, backlinks: [] };
  const api: NotesApi = {
    getIndex: () => Promise.reject(new Error('unused')),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    getNote: () => Promise.resolve(note),
    saveNote: () => Promise.reject(new Error('should not save while held')),
  };
  return api;
}

function entry(overrides: Partial<QueueEntry> = {}): QueueEntry {
  return {
    v: 1,
    id: newEntryId(),
    capturedAt: '2026-12-20T09:00:00',
    date: DAY,
    target: 'journal-new-topic',
    text: 'Garden\nPlanted onions',
    device: 'd1',
    order: 1,
    ...overrides,
  };
}

function queueState(entries: readonly QueueEntry[]): QueueState {
  return { loaded: true, loadError: null, entries, sending: null, persistence: 'unknown' };
}

const index: IndexSnapshot = { rev: 'r1', builtAt: '', nodes: [NODE], links: [], root: null };
const lookup = buildLookup(index);

describe('AC5/AC10-adjacent: day edits wait for a pending add (task 4.4)', () => {
  it('disables the pencil and shows "still saving" while the day has a waiting entry, online', async () => {
    const api = memoryApi();
    render(
      <TodayScreen
        api={api}
        date={DAY}
        clock={clock}
        index={index}
        indexError={false}
        onRetryIndex={() => undefined}
        lookup={lookup}
        onOpen={() => undefined}
        onDay={() => undefined}
        queueState={queueState([entry()])}
      />,
    );
    const pencil = (await screen.findByRole(
      'button',
      { name: 'Edit “Frost”' },
      WAIT,
    )) as HTMLButtonElement;
    expect(pencil.disabled).toBe(true);
    await screen.findByText('This note is still saving. Try again in a moment.', {}, WAIT);
    // The hold never registers as a write of its own (it would block the
    // queue's own admission check otherwise).
    expect(isSaving('day-a')).toBe(false);
  });

  it('the pencil works again once the entry fails', async () => {
    const api = memoryApi();
    render(
      <TodayScreen
        api={api}
        date={DAY}
        clock={clock}
        index={index}
        indexError={false}
        onRetryIndex={() => undefined}
        lookup={lookup}
        onOpen={() => undefined}
        onDay={() => undefined}
        queueState={queueState([
          entry({ failure: { message: 'Could not reach the server.', at: '2026-12-20T09:01:00' } }),
        ])}
      />,
    );
    const pencil = (await screen.findByRole(
      'button',
      { name: 'Edit “Frost”' },
      WAIT,
    )) as HTMLButtonElement;
    await waitFor(() => expect(pencil.disabled).toBe(false), WAIT);
  });
});

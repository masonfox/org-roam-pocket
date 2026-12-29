/** @vitest-environment jsdom */
/**
 * Task 4.2 of `queue-first-journal-adds` (design decisions 4, 5 and 9;
 * offline-queue "Recover a refused entry"): Today's own card for a refused
 * entry offers Edit, Copy and Delete, same as the queue screen's row
 * (`QueueScreen.refused.test.tsx`), and the card's border and marker follow
 * its state.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexNode, IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import { buildLookup } from '../read/lookup';
import type { QueueEntry, QueueState } from '../offline/queue';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { TodayScreen } from './TodayScreen';
import type { Clock } from './clock';

let restoreDialog: () => void;
beforeEach(() => {
  localStorage.clear();
  restoreDialog = installDialogPolyfill();
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  });
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

const WAIT = { timeout: 4000 };
const DAY = '2026-12-20';
const clock: Clock = () => new Date(`${DAY}T12:00:00`);

function nodeOf(): IndexNode {
  return {
    id: 'day-a',
    title: 'Day A',
    aliases: [],
    file: `journal/${DAY}.org`,
    level: 0,
    olp: null,
    tags: [],
    type: 'journal',
  };
}

function memoryApi(): NotesApi {
  const note: NoteResponse = {
    ...nodeOf(),
    rev: 'ra1',
    text: '* Frost\n',
    backlinks: [],
  };
  return {
    getIndex: () => Promise.reject(new Error('unused')),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    getNote: () => Promise.resolve(note),
    saveNote: () => Promise.reject(new Error('unused')),
  };
}

function refusedQueueState(): QueueState {
  const entry: QueueEntry = {
    v: 1,
    id: 'e1',
    capturedAt: '2026-12-20T09:00:00',
    date: DAY,
    target: 'journal-new-topic',
    text: 'Garden\nPlanted onions',
    device: 'd1',
    order: 1,
    refused: { message: 'Bad heading', at: '2026-12-20T09:01:00' },
  };
  return { loaded: true, loadError: null, entries: [entry], sending: null, persistence: 'unknown' };
}

function renderToday(
  queueState: QueueState,
  extra: Partial<Parameters<typeof TodayScreen>[0]> = {},
) {
  const node = nodeOf();
  const index: IndexSnapshot = { rev: 'r1', builtAt: '', nodes: [node], links: [], root: null };
  const lookup = buildLookup(index);
  render(
    <TodayScreen
      api={memoryApi()}
      date={DAY}
      clock={clock}
      index={index}
      indexError={false}
      onRetryIndex={() => undefined}
      lookup={lookup}
      onOpen={() => undefined}
      onDay={() => undefined}
      queueState={queueState}
      {...extra}
    />,
  );
}

describe('AC3: a refused card on Today offers Edit, Copy and Delete (task 4.2)', () => {
  it('shows "not added" with the reason, dashed status-error border', async () => {
    renderToday(refusedQueueState());
    await waitFor(() => expect(screen.getByText('not added')).toBeTruthy(), WAIT);
    expect(screen.getByText('Bad heading')).toBeTruthy();
    const card = document.querySelector('[data-queued="e1"]');
    expect(card?.className).toContain('border-status-error');
  });

  it('Copy puts the text on the clipboard', async () => {
    renderToday(refusedQueueState());
    await waitFor(() => expect(screen.getByText('not added')).toBeTruthy(), WAIT);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Garden\nPlanted onions');
  });

  it('Edit stores the new text through the queue and asks for a flush', async () => {
    const editRefused = vi.fn().mockResolvedValue('updated');
    const onQueued = vi.fn();
    renderToday(refusedQueueState(), {
      queue: { add: vi.fn(), remove: vi.fn(), editRefused },
      onQueued,
    });
    await waitFor(() => expect(screen.getByText('not added')).toBeTruthy(), WAIT);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const field = screen.getByRole('textbox', { name: /Edit/ }) as HTMLTextAreaElement;
    await user.clear(field);
    await user.type(field, 'Garden\nPlanted carrots instead');
    await user.click(screen.getByRole('button', { name: 'Save and send' }));
    await waitFor(() =>
      expect(editRefused).toHaveBeenCalledWith('e1', expect.stringContaining('carrots')),
    );
    await waitFor(() => expect(onQueued).toHaveBeenCalled());
  });

  it('Delete asks once, then removes it', async () => {
    const remove = vi.fn().mockResolvedValue('removed');
    renderToday(refusedQueueState(), { queue: { add: vi.fn(), remove, editRefused: vi.fn() } });
    await waitFor(() => expect(screen.getByText('not added')).toBeTruthy(), WAIT);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(remove).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete this text' }));
    expect(remove).toHaveBeenCalledWith('e1');
  });

  it('review round 1, finding 3: Keep on the delete confirmation keeps focus off <body>', async () => {
    // A may-clear entry (never Edit): Copy+Delete (2 buttons) swap out for
    // text+Delete-this-text+Keep (3), so Keep's own slot is truly removed
    // when it is clicked, not reused for a same-typed sibling.
    const mayClear: QueueState = {
      loaded: true,
      loadError: null,
      entries: [
        {
          v: 1,
          id: 'e1',
          capturedAt: '2026-12-20T09:00:00',
          date: DAY,
          target: 'journal-new-topic',
          text: 'Garden\nPlanted onions',
          device: 'd1',
          order: 1,
          failure: { message: 'No answer from the server.', at: '2026-12-20T09:01:00' },
        },
      ],
      sending: null,
      persistence: 'unknown',
    };
    renderToday(mayClear, { queue: { add: vi.fn(), remove: vi.fn(), editRefused: vi.fn() } });
    await waitFor(() => expect(screen.getByText('not sent yet')).toBeTruthy(), WAIT);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const keep = screen.getByRole('button', { name: 'Keep' });
    keep.focus();
    expect(document.activeElement).toBe(keep);
    await user.click(keep);
    expect(screen.queryByRole('button', { name: 'Keep' })).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('review round 1, finding 3: Cancel (editing) keeps focus off <body>', async () => {
    renderToday(refusedQueueState(), {
      queue: { add: vi.fn(), remove: vi.fn(), editRefused: vi.fn() },
    });
    await waitFor(() => expect(screen.getByText('not added')).toBeTruthy(), WAIT);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    cancel.focus();
    expect(document.activeElement).toBe(cancel);
    await user.click(cancel);
    expect(screen.queryByRole('textbox', { name: /Edit/ })).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('review round 1, finding 3: a successful Save and send keeps focus off <body>', async () => {
    const editRefused = vi.fn().mockResolvedValue('updated');
    renderToday(refusedQueueState(), {
      queue: { add: vi.fn(), remove: vi.fn(), editRefused },
    });
    await waitFor(() => expect(screen.getByText('not added')).toBeTruthy(), WAIT);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const field = screen.getByRole('textbox', { name: /Edit/ }) as HTMLTextAreaElement;
    await user.clear(field);
    await user.type(field, 'Garden\nPlanted carrots instead');
    const save = screen.getByRole('button', { name: 'Save and send' });
    save.focus();
    await user.click(save);
    await waitFor(() => expect(editRefused).toHaveBeenCalled());
    expect(screen.queryByRole('textbox', { name: /Edit/ })).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('review round 1, finding 3: Delete this text keeps focus off <body> once the card unmounts', async () => {
    function Harness() {
      const [queueState, setQueueState] = useState<QueueState>(refusedQueueState());
      const node = nodeOf();
      const index: IndexSnapshot = { rev: 'r1', builtAt: '', nodes: [node], links: [], root: null };
      const lookup = buildLookup(index);
      return (
        <TodayScreen
          api={memoryApi()}
          date={DAY}
          clock={clock}
          index={index}
          indexError={false}
          onRetryIndex={() => undefined}
          lookup={lookup}
          onOpen={() => undefined}
          onDay={() => undefined}
          queueState={queueState}
          queue={{
            add: vi.fn(),
            remove: async (id: string) => {
              setQueueState((s) => ({ ...s, entries: s.entries.filter((e) => e.id !== id) }));
              return 'removed' as const;
            },
            editRefused: vi.fn(),
          }}
        />
      );
    }
    render(<Harness />);
    await waitFor(() => expect(screen.getByText('not added')).toBeTruthy(), WAIT);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const confirm = screen.getByRole('button', { name: 'Delete this text' });
    confirm.focus();
    expect(document.activeElement).toBe(confirm);
    await user.click(confirm);
    await waitFor(() => expect(document.querySelector('[data-queued="e1"]')).toBeNull());
    expect(document.activeElement).not.toBe(document.body);
  });
});

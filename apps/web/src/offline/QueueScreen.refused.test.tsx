/** @vitest-environment jsdom */
/**
 * Task 4.2 of `queue-first-journal-adds` (design decisions 4, 5 and 9;
 * offline-queue "Recover a refused entry", "A refused entry does not block
 * later entries"): the queue screen's wording and controls per entry
 * state. Entries, order and the plain Delete flow are covered already in
 * `QueueScreen.test.tsx`; this file is the refused/may-clear row's own
 * behaviour (Edit, Copy, Delete) and the wording table.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueueEntry, QueueState } from './queue';
import { QueueScreen } from './QueueScreen';

afterEach(() => cleanup());

const BASE: QueueEntry = {
  v: 1,
  id: 'q-1',
  capturedAt: '2026-12-20T09:30:05',
  date: '2026-12-20',
  target: 'journal-new-topic',
  text: 'Seedlings\nStarted indoors.',
  device: 'test-device',
  order: 0,
};

function stateOf(entry: QueueEntry): QueueState {
  return { loaded: true, loadError: null, entries: [entry], sending: null, persistence: 'unknown' };
}

describe('task 4.2: a refused row offers Edit, Copy and Delete', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
  });

  it('shows "not added" and the server\u2019s reason, with Edit/Copy/Delete', () => {
    const entry = { ...BASE, refused: { message: 'Bad heading', at: '2026-12-20T09:31:00' } };
    render(
      <QueueScreen
        state={stateOf(entry)}
        queue={{ remove: () => Promise.resolve('removed' as const), editRefused: vi.fn() }}
        onRetry={() => Promise.resolve()}
        onOpenDay={() => undefined}
      />,
    );
    expect(screen.getByText('not added')).toBeTruthy();
    expect(screen.getByText('Bad heading')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Delete/ })).toBeTruthy();
  });

  it('a may-clear failure offers Copy and Delete, never Edit (its outcome is uncertain)', () => {
    const entry = { ...BASE, failure: { message: 'No answer from the server.', at: 'a' } };
    render(
      <QueueScreen
        state={stateOf(entry)}
        queue={{ remove: () => Promise.resolve('removed' as const), editRefused: vi.fn() }}
        onRetry={() => Promise.resolve()}
        onOpenDay={() => undefined}
      />,
    );
    expect(screen.getByText('not sent yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Delete/ })).toBeTruthy();
  });

  it('Copy puts the entry\u2019s text on the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const entry = { ...BASE, refused: { message: 'Bad heading', at: 'a' } };
    render(
      <QueueScreen
        state={stateOf(entry)}
        queue={{ remove: () => Promise.resolve('removed' as const), editRefused: vi.fn() }}
        onRetry={() => Promise.resolve()}
        onOpenDay={() => undefined}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith(entry.text);
  });

  it('Edit opens a textarea; Save and send stores the new text and asks for a flush', async () => {
    const editRefused = vi.fn().mockResolvedValue('updated');
    const onQueued = vi.fn();
    const entry = { ...BASE, refused: { message: 'Bad heading', at: 'a' } };
    render(
      <QueueScreen
        state={stateOf(entry)}
        queue={{ remove: () => Promise.resolve('removed' as const), editRefused }}
        onRetry={() => Promise.resolve()}
        onOpenDay={() => undefined}
        onQueued={onQueued}
      />,
    );
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const field = screen.getByRole('textbox') as HTMLTextAreaElement;
    await user.clear(field);
    await user.type(field, 'Seedlings\nStarted in trays this time.');
    await user.click(screen.getByRole('button', { name: 'Save and send' }));
    await waitFor(() => expect(editRefused).toHaveBeenCalled());
    expect(editRefused.mock.calls[0]?.[0]).toBe('q-1');
    expect(editRefused.mock.calls[0]?.[1]).toContain('trays');
    await waitFor(() => expect(onQueued).toHaveBeenCalled());
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('Delete still asks once, same as before this task', async () => {
    const remove = vi.fn().mockResolvedValue('removed');
    const entry = { ...BASE, refused: { message: 'Bad heading', at: 'a' } };
    render(
      <QueueScreen
        state={stateOf(entry)}
        queue={{ remove, editRefused: vi.fn() }}
        onRetry={() => Promise.resolve()}
        onOpenDay={() => undefined}
      />,
    );
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: /^Delete/ }));
    expect(remove).not.toHaveBeenCalled();
    await act(async () => {
      await user.click(screen.getByRole('button', { name: 'Delete this text' }));
    });
    expect(remove).toHaveBeenCalledWith('q-1');
  });
});

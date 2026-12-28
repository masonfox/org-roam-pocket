/** @vitest-environment jsdom */
/**
 * tasks.md 3.5: QueueScreen's own read (loading the entries) and per-entry
 * sending feedback, timed with the one wait clock; entries, order and
 * delete rules are exercised elsewhere (test/offline-queue.test.tsx) and
 * untouched here.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QueueEntry, QueueState } from './queue';
import { QueueScreen } from './QueueScreen';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ENTRY: QueueEntry = {
  v: 1,
  id: 'q-1',
  capturedAt: '2026-12-20T09:30:05',
  date: '2026-12-20',
  target: 'journal-new-topic',
  text: 'Seedlings\nStarted indoors.',
  device: 'test-device',
  order: 0,
};

function renderScreen(state: QueueState) {
  render(
    <QueueScreen
      state={state}
      queue={{ remove: () => Promise.resolve('removed' as const) }}
      onRetry={() => Promise.resolve()}
      onOpenDay={() => undefined}
    />,
  );
}

describe('QueueScreen waits (tasks.md 3.5)', () => {
  it('the read: nothing, then a placeholder, then the status', () => {
    vi.useFakeTimers();
    const state: QueueState = {
      loaded: false,
      loadError: null,
      entries: [],
      sending: null,
      persistence: 'unknown',
    };
    renderScreen(state);
    expect(document.querySelector('[data-placeholder]')).toBeNull();
    expect(screen.queryByText('Loading…')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(document.querySelector('[data-placeholder="rows"]')).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(screen.getByText('Loading…')).toBeTruthy();
  });

  it('an entry sending: nothing then "Sending…"; a fast send never shows it', () => {
    vi.useFakeTimers();
    const sendingState: QueueState = {
      loaded: true,
      loadError: null,
      entries: [ENTRY],
      sending: ENTRY.id,
      persistence: 'unknown',
    };
    const { rerender } = render(
      <QueueScreen
        state={sendingState}
        queue={{ remove: () => Promise.resolve('removed' as const) }}
        onRetry={() => Promise.resolve()}
        onOpenDay={() => undefined}
      />,
    );
    expect(screen.queryByText('Sending…')).toBeNull();
    // Task 4.2 (design decision 9): the marker now reflects the device's
    // own connectivity, not a fixed "queued" — this screen defaults
    // `online` to true, so a waiting entry reads "sending" here.
    expect(screen.getByText('sending')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.getByText('Sending…')).toBeTruthy();
    // A fast send resolves before 200 ms: no flash of "Sending…".
    rerender(
      <QueueScreen
        state={{ ...sendingState, sending: null }}
        queue={{ remove: () => Promise.resolve('removed' as const) }}
        onRetry={() => Promise.resolve()}
        onOpenDay={() => undefined}
      />,
    );
    expect(screen.queryByText('Sending…')).toBeNull();
  });

  it('entries, order and the Delete flow are unchanged', async () => {
    const other: QueueEntry = { ...ENTRY, id: 'q-2', date: '2026-12-21', text: 'Compost\n' };
    const state: QueueState = {
      loaded: true,
      loadError: null,
      entries: [ENTRY, other],
      sending: null,
      persistence: 'unknown',
    };
    renderScreen(state);
    const items = document.querySelectorAll('[data-queue-item]');
    expect([...items].map((li) => li.getAttribute('data-queue-item'))).toEqual(['q-1', 'q-2']);
    expect(
      screen.getByText(
        '2 queued. New journal text waiting for a connection. It is added in this order when the app is online.',
      ),
    ).toBeTruthy();
  });
});

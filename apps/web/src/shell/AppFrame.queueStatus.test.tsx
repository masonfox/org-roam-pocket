/** @vitest-environment jsdom */
/**
 * Task 4.3 of `queue-first-journal-adds` (design decision 9; offline-queue
 * "Waiting entries read as sending when online"; sync-and-conflict's status
 * priority): `AppFrame` must feed the shell's status the queue's real
 * per-state report (`queueReport` from `offline/queue.ts`), not a hand
 * count of `.failure` alone. Before this task the shell's own count missed
 * `refused` entries entirely, so a refused add (400/409) left the status
 * reading Saved instead of Not synced.
 */
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { JournalResult, NotesApi } from '../api/client';
import { App, createApp } from '../App';
import { JournalQueue } from '../offline/queue';
import { installFakeIdb } from '../test-utils';

let idb: Awaited<ReturnType<typeof installFakeIdb>>;
beforeEach(async () => {
  idb = await installFakeIdb();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  window.location.hash = '';
});
afterEach(async () => {
  cleanup();
  await idb.restore();
});

describe('AC6/AC3: AppFrame reads the queue through queueReport (task 4.3)', () => {
  it('a refused entry (400/409) shows Not synced, not Saved', async () => {
    const clock = () => new Date(2026, 11, 14, 9, 30);
    const queue = new JournalQueue(clock);
    await queue.add({ date: '2026-12-14', text: 'Refused topic' });
    const api: NotesApi = {
      addToJournal: (): Promise<JournalResult> =>
        Promise.resolve({ kind: 'refused', status: 400, message: 'Bad heading' }),
      saveNote: () => Promise.reject(new Error('not used')),
      createNote: () => Promise.reject(new Error('not used')),
      getIndex: () => Promise.resolve({ rev: 'r0', nodes: [], links: [] }),
    } as unknown as NotesApi;
    const app = createApp(api, clock, false, { queue });
    render(<App app={app} />);
    await act(async () => {
      await app.queue.flush(api);
      // The flush trigger effect in useQueueFlush also needs to settle.
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    let el: Element | null = null;
    await waitFor(() => {
      el = document.querySelector('[data-status]');
      expect(el).not.toBeNull();
    });
    expect((el as Element | null)?.getAttribute('data-status')).toBe('not-synced');
  });
});

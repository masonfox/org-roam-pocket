/** @vitest-environment jsdom */
/**
 * Task 4.2 of `queue-first-journal-adds` (design decision 5, offline-queue
 * "Recover a refused entry"): a toast once a refusal first appears.
 * Simplified from "when the composer has closed" (see the comment in
 * AppFrame.tsx): this is the one place that is actually tested, the toast
 * firing at all and only once per entry.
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

describe('AC3: a toast once a refusal first appears (task 4.2)', () => {
  it('shows "Not added: <reason>" exactly once for one refused entry', async () => {
    const clock = () => new Date(2026, 11, 14, 9, 30);
    const queue = new JournalQueue(clock);
    await queue.add({ date: '2026-12-14', text: 'Refused topic' });
    let calls = 0;
    const api: NotesApi = {
      addToJournal: (): Promise<JournalResult> => {
        calls += 1;
        return Promise.resolve({ kind: 'refused', status: 400, message: 'Bad heading' });
      },
      saveNote: () => Promise.reject(new Error('not used')),
      createNote: () => Promise.reject(new Error('not used')),
      getIndex: () => Promise.resolve({ rev: 'r0', nodes: [], links: [] }),
    } as unknown as NotesApi;
    const app = createApp(api, clock, false, { queue });
    render(<App app={app} />);
    await act(async () => {
      await app.queue.flush(api);
      await new Promise((r) => setTimeout(r, 0));
    });
    await waitFor(() => {
      expect(document.body.textContent).toContain('Not added: Bad heading');
    });
    // A refused entry is never retried on its own (classifyJournalFailure):
    // one flush call, one refusal, one toast.
    expect(calls).toBe(1);
    const toasts = document.querySelectorAll('[role="status"]');
    const matching = [...toasts].filter((t) => t.textContent?.includes('Bad heading'));
    expect(matching.length).toBe(1);
  });
});

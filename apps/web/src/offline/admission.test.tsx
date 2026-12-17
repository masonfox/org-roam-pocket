/** @vitest-environment jsdom */
/**
 * Batch 11 round 1, PK: one admission for every write. A slow create with a
 * queued entry and a foreground event: the queue waits for the create, then
 * goes on its own once it settles. Waits are on promises the test holds.
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CreateResult, JournalRequest, JournalResult, NotesApi } from '../api/client';
import { createQueryClient } from '../api/queries';
import { useCreateNote } from '../create/useCreateNote';
import { installFakeIdb } from '../test-utils';
import { JournalQueue } from './queue';
import { useQueueFlush } from './useQueue';

let idb: Awaited<ReturnType<typeof installFakeIdb>>;
beforeEach(async () => {
  idb = await installFakeIdb();
});
afterEach(async () => {
  cleanup();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  await idb.restore();
});

describe('one admission for all writes (review round 1, PK)', () => {
  it('a slow create holds the queue back on a foreground event; the queue goes once it settles', async () => {
    const queue = new JournalQueue(() => new Date(2026, 11, 14, 9, 30));
    await queue.add({ date: '2026-12-14', text: 'Waiting entry' });
    const sent: JournalRequest[] = [];
    let finishCreate!: (r: CreateResult) => void;
    const api = {
      addToJournal: (body: JournalRequest): Promise<JournalResult> => {
        sent.push(body);
        return Promise.resolve({
          kind: 'written',
          created: false,
          id: '2026-12-14',
          path: 'journal/2026-12-14.org',
          rev: 'r2',
        });
      },
      createNote: () =>
        new Promise<CreateResult>((resolve) => {
          finishCreate = resolve;
        }),
    } as unknown as NotesApi;
    // Opened offline: the open trigger has nothing to try.
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const client = createQueryClient();
    const { result } = renderHook(
      () => ({
        flush: useQueueFlush(queue, api),
        create: useCreateNote(api, undefined, () => undefined),
      }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    let creating!: Promise<void>;
    act(() => {
      creating = result.current.create.create({
        kind: 'note',
        title: 'Seed swap',
        now: { year: 2026, month: 12, day: 14, hour: 9, minute: 30 },
      });
    });
    await waitFor(() => expect(finishCreate).toBeTypeOf('function'));
    // Back to the foreground while the create is out: nothing is sent beside it.
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise<void>((r) => setTimeout(r, 20));
    });
    expect(sent).toEqual([]);
    await act(async () => {
      finishCreate({
        kind: 'created',
        id: 'id-seed-swap',
        title: 'Seed swap',
        path: 'seed_swap.org',
        rev: 'r3',
      });
      await creating;
    });
    // The deferred flush goes on its own once the create settles.
    await waitFor(() => expect(sent.map((r) => r.topic?.heading)).toEqual(['Waiting entry']));
  });
});

/** @vitest-environment jsdom */
/**
 * Tasks 3.2 and 3.3 of `queue-first-journal-adds`: `useQueueFlush`'s retry
 * timer (backoff, visibility and online gating) and its hook point for a
 * sent entry's same-render swap (design decision 3). Timer tests use fake
 * timers exclusively; the swap test proves React batches the Query cache
 * write and the queue's removal by counting renders, not by timing.
 */
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JournalRequest, JournalResult, NotesApi, NoteResponse } from '../api/client';
import { createQueryClient, queryKeys } from '../api/queries';
import { installFakeIdb } from '../test-utils';
import { JournalQueue, type SentInfo } from './queue';
import { RETRY_DELAYS_MS, RETRY_STEADY_MS, useQueueFlush, useQueueState } from './useQueue';

let idb: Awaited<ReturnType<typeof installFakeIdb>>;
beforeEach(async () => {
  idb = await installFakeIdb();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  await idb.restore();
});

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={createQueryClient()}>{children}</QueryClientProvider>;
}

/**
 * Fakes `setTimeout`/`clearTimeout`/`Date` only, never `setImmediate`:
 * fake-indexeddb schedules its callbacks through the real `setImmediate`
 * (`scheduling.js`), so faking that too would deadlock every IDB call
 * until the fake timers were advanced past it.
 */
function useFakeRetryTimers(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
}

/**
 * Advances the fake clock, then yields to the real event loop a few times
 * so the real `setImmediate` callbacks IndexedDB schedules (never faked,
 * see `useFakeRetryTimers`) get to run before the next assertion: the fake
 * clock's own async advance only drains microtasks, not another engine's
 * real macrotask queue. 12 ticks (queue-first-adds gap 1: `sendHead` now
 * marks and clears a `kv` send-in-flight marker around the network
 * request too, two more real IDB round trips per cycle than before).
 */
async function advanceAndSettle(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 12; i++) await new Promise<void>((r) => setImmediate(r));
}

const note = (id: string): NoteResponse => ({
  id,
  title: 'Day',
  aliases: [],
  file: `journal/${id}.org`,
  level: 0,
  olp: null,
  tags: [],
  type: 'journal',
  rev: 'r1',
  text: '* Added',
  backlinks: [],
});

describe('AC4: the retry timer (task 3.2)', () => {
  it('5s, 15s, 60s, then every 5 min, only while visible and online; not for a server-wide (403) head', async () => {
    useFakeRetryTimers();
    const queue = new JournalQueue(() => new Date(2026, 11, 14, 9, 30));
    await queue.add({ date: '2026-12-14', text: 'One' });
    let answer: JournalResult = { kind: 'unreachable', message: 'x' };
    const sentAt: number[] = [];
    const api = {
      addToJournal: (): Promise<JournalResult> => {
        sentAt.push(Date.now());
        return Promise.resolve(answer);
      },
    } as unknown as NotesApi;
    const { result } = renderHook(() => useQueueFlush(queue, api), { wrapper });
    await act(async () => {
      await result.current();
    });
    expect(sentAt).toHaveLength(1);
    // 5s
    await act(async () => {
      await advanceAndSettle(RETRY_DELAYS_MS[0] as number);
    });
    expect(sentAt).toHaveLength(2);
    // 15s
    await act(async () => {
      await advanceAndSettle(RETRY_DELAYS_MS[1] as number);
    });
    expect(sentAt).toHaveLength(3);
    // 60s
    await act(async () => {
      await advanceAndSettle(RETRY_DELAYS_MS[2] as number);
    });
    expect(sentAt).toHaveLength(4);
    // Steady 5 min state, twice.
    await act(async () => {
      await advanceAndSettle(RETRY_STEADY_MS);
    });
    expect(sentAt).toHaveLength(5);
    await act(async () => {
      await advanceAndSettle(RETRY_STEADY_MS);
    });
    expect(sentAt).toHaveLength(6);
    // Now a 403: server-wide. An explicit trigger reclassifies the head;
    // once that answer is known, the timer no longer arms for it at all
    // (it does not merely skip firing — nothing is scheduled).
    answer = { kind: 'refused', status: 403, message: 'Writes are disabled.' };
    await act(async () => {
      await result.current('add');
    });
    const afterTrigger = sentAt.length;
    await act(async () => {
      await advanceAndSettle(RETRY_STEADY_MS * 3);
    });
    expect(sentAt).toHaveLength(afterTrigger); // no further attempt: server-wide never times out
  });

  it('does not run while hidden or offline; (re)arms once visible/online again, still from 5s', async () => {
    useFakeRetryTimers();
    const queue = new JournalQueue(() => new Date(2026, 11, 14, 9, 30));
    await queue.add({ date: '2026-12-14', text: 'One' });
    const sentAt: number[] = [];
    const api = {
      addToJournal: (): Promise<JournalResult> => {
        sentAt.push(Date.now());
        return Promise.resolve({ kind: 'unreachable', message: 'x' });
      },
    } as unknown as NotesApi;
    const { result } = renderHook(() => useQueueFlush(queue, api), { wrapper });
    await act(async () => {
      await result.current();
    });
    expect(sentAt).toHaveLength(1);
    // Hidden: the timer that would fire at 5s does not.
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await act(async () => {
      await advanceAndSettle(60_000);
    });
    expect(sentAt).toHaveLength(1);
    // Visible again: arms from 5s (not from where the backoff would have been).
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      // The visibility trigger itself flushes once (a lifecycle trigger).
      await advanceAndSettle(0);
    });
    expect(sentAt).toHaveLength(2);
    await act(async () => {
      await advanceAndSettle((RETRY_DELAYS_MS[0] as number) - 1);
    });
    expect(sentAt).toHaveLength(2);
    await act(async () => {
      await advanceAndSettle(1);
    });
    expect(sentAt).toHaveLength(3);
  });

  it('a lifecycle trigger (a new entry, Retry) restarts the backoff at 5s even mid-sequence', async () => {
    useFakeRetryTimers();
    const queue = new JournalQueue(() => new Date(2026, 11, 14, 9, 30));
    await queue.add({ date: '2026-12-14', text: 'One' });
    const sentAt: number[] = [];
    const api = {
      addToJournal: (): Promise<JournalResult> => {
        sentAt.push(Date.now());
        return Promise.resolve({ kind: 'unreachable', message: 'x' });
      },
    } as unknown as NotesApi;
    const { result } = renderHook(() => useQueueFlush(queue, api), { wrapper });
    await act(async () => {
      await result.current(); // first attempt
    });
    await act(async () => {
      await advanceAndSettle(RETRY_DELAYS_MS[0] as number); // timer: 2nd attempt, backoff now at 15s
    });
    expect(sentAt).toHaveLength(2);
    // A lifecycle trigger (e.g. a new entry, or Retry): explicit call, not 'timer'.
    await act(async () => {
      await result.current('add');
    });
    expect(sentAt).toHaveLength(3);
    // Backoff restarted: the next automatic retry is 5s away, not 15s.
    await act(async () => {
      await advanceAndSettle((RETRY_DELAYS_MS[0] as number) - 1);
    });
    expect(sentAt).toHaveLength(3);
    await act(async () => {
      await advanceAndSettle(1);
    });
    expect(sentAt).toHaveLength(4);
  });

  it('a success resets the backoff: a later unrelated failure retries from 5s again', async () => {
    useFakeRetryTimers();
    const queue = new JournalQueue(() => new Date(2026, 11, 14, 9, 30));
    const e1 = await queue.add({ date: '2026-12-14', text: 'One' });
    const sentAt: number[] = [];
    const answers = new Map<string, JournalResult>([
      [e1.id, { kind: 'unreachable', message: 'x' }],
    ]);
    const api = {
      addToJournal: (body: JournalRequest): Promise<JournalResult> => {
        sentAt.push(Date.now());
        return Promise.resolve(
          answers.get(body.queueId as string) ?? {
            kind: 'written',
            created: false,
            id: null,
            path: 'x',
            rev: 'r',
          },
        );
      },
    } as unknown as NotesApi;
    const { result } = renderHook(() => useQueueFlush(queue, api), { wrapper });
    await act(async () => {
      await result.current();
    });
    await act(async () => {
      await advanceAndSettle(RETRY_DELAYS_MS[0] as number);
    });
    await act(async () => {
      await advanceAndSettle(RETRY_DELAYS_MS[1] as number); // backoff now at 60s next
    });
    expect(sentAt).toHaveLength(3);
    // Now the first entry clears.
    answers.set(e1.id, { kind: 'written', created: false, id: null, path: 'x', rev: 'r2' });
    await act(async () => {
      await advanceAndSettle(RETRY_DELAYS_MS[2] as number); // the scheduled 60s retry: succeeds
    });
    expect(sentAt).toHaveLength(4);
    // Add a fresh failing entry: the timer starts again at 5s, not 5 min.
    answers.set('new-one', { kind: 'unreachable', message: 'x' });
    await act(async () => {
      await queue.add({ date: '2026-12-14', text: 'New', id: 'new-one' });
      await result.current('add');
    });
    expect(sentAt).toHaveLength(5);
    await act(async () => {
      await advanceAndSettle((RETRY_DELAYS_MS[0] as number) - 1);
    });
    expect(sentAt).toHaveLength(5);
    await act(async () => {
      await advanceAndSettle(1);
    });
    expect(sentAt).toHaveLength(6);
  });
});

/** Counts renders of a component reading both the queue state and a query. */
function RenderCounter({
  queue,
  noteId,
  onRender,
}: {
  queue: JournalQueue;
  noteId: string;
  onRender: (frame: { hasEntry: boolean; hasNote: boolean }) => void;
}) {
  const state = useQueueState(queue);
  const q = useQuery({ queryKey: queryKeys.note(noteId), enabled: false });
  onRender({
    hasEntry: state.entries.some((e) => e.id === 'the-entry'),
    hasNote: q.data !== undefined,
  });
  return null;
}

describe('AC2/decision 3: a sent entry swaps for its note in the same render (task 3.3)', () => {
  it('onSentNote + finalizeSent: no frame shows both the card and the note, or neither', async () => {
    const queue = new JournalQueue(() => new Date(2026, 11, 14, 9, 30));
    await queue.add({ date: '2026-12-14', text: 'One', id: 'the-entry' });
    let resolveGetNote!: (n: NoteResponse) => void;
    const api = {
      addToJournal: (): Promise<JournalResult> =>
        Promise.resolve({
          kind: 'written',
          created: true,
          id: '2026-12-14',
          path: 'journal/2026-12-14.org',
          rev: 'r1',
        }),
      getNote: () =>
        new Promise<NoteResponse>((resolve) => {
          resolveGetNote = resolve;
        }),
    } as unknown as NotesApi;

    const client = createQueryClient();
    const frames: { hasEntry: boolean; hasNote: boolean }[] = [];
    function Harness() {
      useQueueFlush(queue, api, () => undefined);
      return <RenderCounter queue={queue} noteId="2026-12-14" onRender={(f) => frames.push(f)} />;
    }
    render(
      <QueryClientProvider client={client}>
        <Harness />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(frames.length).toBeGreaterThan(0));
    const before = frames.length;

    // Drive the flush directly (bypassing the hook's own triggers, which
    // already ran on mount): send, then let the note's GET resolve.
    const flushing = queue.flush(api);
    await waitFor(() => expect(resolveGetNote).toBeTypeOf('function'));
    await act(async () => {
      resolveGetNote(note('2026-12-14'));
      await flushing;
      await new Promise((r) => setTimeout(r, 0));
    });

    // Across every frame rendered once the note read settled: never both
    // the card and the note, and never neither (one strictly replaces the
    // other in the same commit).
    const after = frames.slice(before);
    const last = after.at(-1);
    expect(last).toMatchObject({ hasEntry: false, hasNote: true });
    for (const f of after) {
      expect(f.hasEntry && f.hasNote).toBe(false);
    }
    expect(queue.snapshot().entries).toEqual([]);
  });

  it('review round 1, finding 7: no microtask gap is possible between the cache write and finalizeSent', async () => {
    // A stricter proof than counting rendered frames (automatic batching
    // can still coalesce two React commits separated by a microtask,
    // masking a regression there): this schedules a microtask the instant
    // `setQueryData` runs, and fails if that microtask executes before
    // `finalizeSent` does — which it always would if anything, even a
    // bare `await Promise.resolve()`, were inserted between the two calls
    // in `settleSent`.
    const queue = new JournalQueue(() => new Date(2026, 11, 14, 9, 30));
    await queue.add({ date: '2026-12-14', text: 'One', id: 'the-entry' });
    const api = {
      addToJournal: (): Promise<JournalResult> =>
        Promise.resolve({
          kind: 'written',
          created: true,
          id: '2026-12-14',
          path: 'journal/2026-12-14.org',
          rev: 'r1',
        }),
      getNote: () => Promise.resolve(note('2026-12-14')),
    } as unknown as NotesApi;

    const client = createQueryClient();
    let finalizeCalled = false;
    let microtaskSawFinalizeStillPending = false;
    const realSetQueryData = client.setQueryData.bind(client);
    vi.spyOn(client, 'setQueryData').mockImplementation(
      (...args: Parameters<typeof client.setQueryData>) => {
        void Promise.resolve().then(() => {
          if (!finalizeCalled) microtaskSawFinalizeStillPending = true;
        });
        return realSetQueryData(...args);
      },
    );
    const realFinalize = queue.finalizeSent.bind(queue);
    vi.spyOn(queue, 'finalizeSent').mockImplementation((id: string) => {
      finalizeCalled = true;
      return realFinalize(id);
    });

    function Harness() {
      useQueueFlush(queue, api, () => undefined);
      return null;
    }
    render(
      <QueryClientProvider client={client}>
        <Harness />
      </QueryClientProvider>,
    );
    await act(async () => {
      await queue.flush(api);
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(finalizeCalled).toBe(true);
    expect(microtaskSawFinalizeStillPending).toBe(false);
  });

  it('a failed read leaves the entry sent; the next trigger (or this flush) tries again', async () => {
    const queue = new JournalQueue(() => new Date(2026, 11, 14, 9, 30));
    await queue.add({ date: '2026-12-14', text: 'One', id: 'the-entry' });
    let allowRead = false;
    const api = {
      addToJournal: (): Promise<JournalResult> =>
        Promise.resolve({
          kind: 'written',
          created: true,
          id: '2026-12-14',
          path: 'journal/2026-12-14.org',
          rev: 'r1',
        }),
      getNote: () =>
        allowRead ? Promise.resolve(note('2026-12-14')) : Promise.reject(new Error('network')),
    } as unknown as NotesApi;
    const seen: SentInfo[] = [];
    const { result } = renderHook(() => useQueueFlush(queue, api, (info) => seen.push(info)), {
      wrapper,
    });
    // However many automatic/explicit flushes ran by now (mount flushes
    // too), the read keeps failing: still on the device, not finalized.
    await act(async () => {
      await result.current();
    });
    expect(queue.snapshot().entries).toHaveLength(1);
    expect(queue.snapshot().entries[0]?.sent).toBeTruthy();
    expect(seen).toEqual([]);
    // Now the read can succeed: the next trigger finalizes the left-over sent entry.
    allowRead = true;
    await act(async () => {
      await result.current();
    });
    expect(queue.snapshot().entries).toEqual([]);
    expect(seen).toHaveLength(1);
  });
});

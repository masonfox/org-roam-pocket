/** @vitest-environment jsdom */
/**
 * The shell's sync hook (tasks 10.1 and 10.3) on a stub API: the pull on
 * open, on foreground and every 60 s while visible (Query's refetch hooks,
 * D14), never while a write is out and never pushing; Sync now pushes; a
 * failed push reports once; and unpushed saves on the server show Not synced
 * after a reload without being sent again. Interval timers are faked (no
 * real git here), so nothing waits on the clock.
 */
import { focusManager, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../api/queries';
import type { NotesApi, SaveResult, SyncDetails, SyncOutcome } from '../api/client';
import { writeDraft } from '../editor/drafts';
import { beginWrite } from '../editor/pending-saves';
import type { SyncStatus } from './status';
import { PULL_INTERVAL_MS, useSync, withPushToast } from './useSync';

const DETAILS: SyncDetails = {
  lastPullAt: null,
  lastPushAt: null,
  head: 'h1',
  remoteHead: 'h1',
  unpushed: 0,
  unpushedCommits: [],
  lastError: null,
  writes: { enabled: true },
  blocked: null,
  conflicts: 0,
};

function stub(details: Partial<SyncDetails> = {}) {
  const pushes: (boolean | undefined)[] = [];
  let outcome: SyncOutcome = {
    kind: 'synced',
    changed: false,
    details: { ...DETAILS, ...details },
  };
  const api = {
    syncDetails: vi.fn(async () => ({ ...DETAILS, ...details })),
    listConflicts: vi.fn(async () => []),
    sync: vi.fn(async (opts?: { push?: boolean }) => {
      pushes.push(opts?.push);
      return outcome;
    }),
  } as unknown as NotesApi;
  return {
    api,
    pushes,
    setOutcome: (o: SyncOutcome) => (outcome = o),
  };
}

function mount(api: NotesApi, live = true, activity: SyncStatus = { kind: 'saved' }) {
  const client = createQueryClient();
  const onPushFailed = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  const hook = renderHook(
    (p: { activity: SyncStatus }) => useSync({ api, live, activity: p.activity, onPushFailed }),
    { wrapper, initialProps: { activity } },
  );
  return { ...hook, onPushFailed, client };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'], shouldAdvanceTime: true });
  focusManager.setFocused(true);
});
afterEach(() => {
  vi.useRealTimers();
  focusManager.setFocused(undefined);
  localStorage.clear();
});

/** Lets the pull interval pass once. */
const minute = () =>
  act(async () => {
    vi.advanceTimersByTime(PULL_INTERVAL_MS);
    await Promise.resolve();
  });

describe('pull (task 10.3: on open, on foreground, every 60 s while visible)', () => {
  it('pulls on open, then every 60 s, and never pushes', async () => {
    const s = stub();
    const h = mount(s.api);
    await waitFor(() => expect(s.pushes).toEqual([false]));
    await minute();
    await waitFor(() => expect(s.pushes).toEqual([false, false]));
    await minute();
    await waitFor(() => expect(s.pushes).toEqual([false, false, false]));
    expect(h.result.current.status).toEqual({ kind: 'saved' });
    h.unmount();
  });

  it('pulls again on returning to the foreground', async () => {
    const s = stub();
    const h = mount(s.api);
    await waitFor(() => expect(s.pushes).toHaveLength(1));
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await waitFor(() => expect(s.pushes).toEqual([false, false]));
    h.unmount();
  });

  it('does not pull in the background', async () => {
    const s = stub();
    const h = mount(s.api);
    await waitFor(() => expect(s.pushes).toHaveLength(1));
    act(() => focusManager.setFocused(false));
    await minute();
    await minute();
    expect(s.pushes).toHaveLength(1);
    h.unmount();
  });

  it('never pulls while a write is out; the next pull waits for it', async () => {
    const s = stub();
    const h = mount(s.api, true, { kind: 'saving' });
    await minute();
    await minute();
    expect(s.pushes).toEqual([]);
    h.rerender({ activity: { kind: 'saved' } });
    await waitFor(() => expect(s.pushes).toEqual([false]));
    h.rerender({ activity: { kind: 'saving' } });
    await minute();
    expect(s.pushes).toEqual([false]);
    h.unmount();
  });

  it('round 1, JH: no pull on the interval or the foreground while a resolution is out; released in finally', async () => {
    const s = stub();
    const h = mount(s.api);
    await waitFor(() => expect(s.pushes).toEqual([false]));
    // A deferred resolution holds the shared in-flight write state.
    let finish!: () => void;
    const resolution = new Promise<void>((done) => (finish = done));
    const resolving = (async () => {
      const end = beginWrite('conflict:c1');
      try {
        await resolution;
        throw new Error('refused');
      } finally {
        end();
      }
    })().catch(() => undefined);
    await act(async () => {
      await Promise.resolve();
    });
    await minute();
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await minute();
    expect(s.pushes).toEqual([false]);
    finish();
    await act(async () => {
      await resolving;
    });
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await waitFor(() => expect(s.pushes.length).toBeGreaterThan(1));
    expect(s.pushes.every((p) => p === false)).toBe(true);
    h.unmount();
  });

  it('round 1, JH: no scheduled pull while Sync now is out', async () => {
    const s = stub();
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    const sync = s.api.sync!;
    s.api.sync = vi.fn(async (opts: { push: boolean }) => {
      if (opts?.push) await held;
      return sync(opts);
    });
    const h = mount(s.api);
    await waitFor(() => expect(s.pushes).toEqual([false]));
    let manual!: Promise<unknown>;
    act(() => {
      manual = h.result.current.syncNow();
    });
    await minute();
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await minute();
    expect(s.pushes).toEqual([false]);
    release();
    await act(async () => {
      await manual;
    });
    expect(s.pushes).toEqual([false, true]);
    await minute();
    await waitFor(() => expect(s.pushes).toEqual([false, true, false]));
    h.unmount();
  });

  it('makes no request at all when not live (earlier tests, the story page)', async () => {
    const s = stub();
    const h = mount(s.api, false);
    await minute();
    expect(s.pushes).toEqual([]);
    expect(s.api.syncDetails).not.toHaveBeenCalled();
    h.unmount();
  });
});

describe('Not synced (task 10.3: unpushed saves survive reload, no silent retry)', () => {
  it('unpushed commits on the server show Not synced on opening, and nothing is pushed', async () => {
    const s = stub({ unpushed: 2 });
    const h = mount(s.api);
    await waitFor(() => expect(h.result.current.status).toEqual({ kind: 'not-synced' }));
    await minute();
    await waitFor(() => expect(s.pushes.length).toBeGreaterThanOrEqual(2));
    expect(s.pushes.every((p) => p === false)).toBe(true);
    expect(h.result.current.status).toEqual({ kind: 'not-synced' });
    h.unmount();
  });

  it('a save kept on this device as not synced shows Not synced after a reload', async () => {
    writeDraft(localStorage, {
      v: 1,
      noteId: 'n1',
      file: 'permanent/sample_idea.org',
      baseRev: 'r1',
      baseText: 'a\n',
      text: 'b\n',
      updatedAt: 1,
      notSynced: true,
    });
    const s = stub();
    const h = mount(s.api);
    expect(h.result.current.status).toEqual({ kind: 'not-synced' });
    expect(h.result.current.device.notSynced.map((d) => d.noteId)).toEqual(['n1']);
    h.unmount();
  });

  it('a conflict kept on this device shows Conflict', () => {
    writeDraft(localStorage, {
      v: 1,
      noteId: 'n1',
      file: 'permanent/sample_idea.org',
      baseRev: 'r1',
      baseText: 'a\n',
      text: 'b\n',
      updatedAt: 1,
      conflictId: 'c1',
    });
    const h = mount(stub().api);
    expect(h.result.current.status).toEqual({ kind: 'conflict' });
    h.unmount();
  });

  it('Sync now pushes; a failed push with commits waiting reports once (the error toast)', async () => {
    const s = stub({ unpushed: 1 });
    const h = mount(s.api);
    await waitFor(() => expect(s.pushes).toEqual([false]));
    s.setOutcome({
      kind: 'not-synced',
      cause: 'network',
      message: 'The repository could not be reached over the network.',
      details: { ...DETAILS, unpushed: 1 },
    });
    await act(async () => {
      await h.result.current.syncNow();
    });
    expect(s.pushes).toEqual([false, true]);
    expect(h.onPushFailed).toHaveBeenCalledOnce();
    s.setOutcome({ kind: 'synced', changed: false, details: DETAILS });
    await act(async () => {
      await h.result.current.syncNow();
    });
    expect(h.onPushFailed).toHaveBeenCalledOnce();
    await waitFor(() => expect(h.result.current.status).toEqual({ kind: 'saved' }));
    h.unmount();
  });
});

describe('save reports (sync-and-conflict: push failure state)', () => {
  const saving = (res: SaveResult) => {
    const onPushFailed = vi.fn();
    const api = withPushToast({ saveNote: async () => res } as unknown as NotesApi, onPushFailed);
    return { api, onPushFailed };
  };

  it('spec: Plain saves do not toast', async () => {
    const s = saving({ kind: 'saved', rev: 'r2', changed: true });
    await s.api.saveNote('n1', { text: 'x', baseRev: 'r1', device: 'Browser' });
    expect(s.onPushFailed).not.toHaveBeenCalled();
  });

  it('spec: Error toast with retry: a save committed but not pushed reports the push failure', async () => {
    const s = saving({ kind: 'not-synced', rev: 'r2', cause: 'network', message: 'Not pushed.' });
    expect(
      await s.api.saveNote('n1', { text: 'x', baseRev: 'r1', device: 'Browser' }),
    ).toMatchObject({ kind: 'not-synced' });
    expect(s.onPushFailed).toHaveBeenCalledOnce();
  });

  it('a save that never reached the server (offline) is not a push failure', async () => {
    const s = saving({ kind: 'offline' });
    await s.api.saveNote('n1', { text: 'x', baseRev: 'r1', device: 'Browser' });
    expect(s.onPushFailed).not.toHaveBeenCalled();
  });
});

describe('round 1, JD: a confirmed push reconciles drafts that only waited for it', () => {
  it('a stored draft at its 202 commit goes; a device-only draft and newer typing stay', async () => {
    const base = {
      v: 1 as const,
      file: 'permanent/sample_idea.org',
      baseRev: 'r2',
      baseText: 'b\n',
      updatedAt: 1,
      notSynced: true as const,
    };
    writeDraft(localStorage, { ...base, noteId: 'pushed', text: 'b\n', committed: 'r2' });
    writeDraft(localStorage, { ...base, noteId: 'newer', text: 'c\n', committed: 'r2' });
    writeDraft(localStorage, { ...base, noteId: 'device', text: 'd\n' });
    const s = stub({ unpushed: 1 });
    const confirmed = vi.fn();
    const client = createQueryClient();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children);
    const h = renderHook(
      () =>
        useSync({
          api: s.api,
          live: true,
          activity: { kind: 'saved' },
          onPushFailed: vi.fn(),
          onPushConfirmed: confirmed,
        }),
      { wrapper },
    );
    await waitFor(() => expect(h.result.current.device.notSynced).toHaveLength(3));
    expect(confirmed).not.toHaveBeenCalled();
    s.setOutcome({ kind: 'synced', changed: false, details: { ...DETAILS, unpushed: 0 } });
    await act(async () => {
      await h.result.current.syncNow();
    });
    expect(confirmed).toHaveBeenCalledWith(false);
    await waitFor(() =>
      expect(h.result.current.device.notSynced.map((d) => d.noteId).sort()).toEqual([
        'device',
        'newer',
      ]),
    );
    h.unmount();
  });

  it('round 2, MD: a stored 202 draft whose follow-up read failed goes once the note is that commit; newer typing stays', async () => {
    const base = {
      v: 1 as const,
      file: 'permanent/sample_idea.org',
      baseRev: 'r1',
      baseText: 'a\n',
      updatedAt: 1,
      notSynced: true as const,
      committed: 'r2',
      unverified: { rev: 'r2', sent: 'b\n' },
    };
    writeDraft(localStorage, { ...base, noteId: 'pushed', text: 'b\n' });
    writeDraft(localStorage, { ...base, noteId: 'newer', text: 'c\n' });
    const s = stub({ unpushed: 1 });
    const api = {
      ...s.api,
      getNote: vi.fn(async (id: string) => ({ id, rev: 'r2', text: 'b\n' })),
    } as unknown as NotesApi;
    const client = createQueryClient();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children);
    const h = renderHook(
      () => useSync({ api, live: true, activity: { kind: 'saved' }, onPushFailed: vi.fn() }),
      { wrapper },
    );
    await waitFor(() => expect(h.result.current.device.notSynced).toHaveLength(2));
    s.setOutcome({ kind: 'synced', changed: false, details: { ...DETAILS, unpushed: 0 } });
    await act(async () => {
      await h.result.current.syncNow();
    });
    await waitFor(() =>
      expect(h.result.current.device.notSynced.map((d) => d.noteId)).toEqual(['newer']),
    );
    expect(h.result.current.status.kind).toBe('not-synced');
    h.unmount();
  });

  // tasks.md 4.1: `checking`, `failed` and `known`, independent of `deriveStatus`.
  it('checking, failed and known report the details query, not deriveStatus', async () => {
    const s = stub({ unpushed: 0 });
    const { result } = mount(s.api);
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.failed).toBe(false);
    expect(result.current.known).toEqual({ ...DETAILS, unpushed: 0 });
  });

  it('a failed check keeps the last known details; known is unaffected by deriveStatus', async () => {
    let fail = false;
    const api = {
      syncDetails: vi.fn(async () => {
        if (fail) throw new Error('boom');
        return DETAILS;
      }),
      listConflicts: vi.fn(async () => []),
      sync: vi.fn(async () => ({ kind: 'synced', changed: false, details: DETAILS }) as const),
    } as unknown as NotesApi;
    const { result, client } = mount(api);
    await waitFor(() => expect(result.current.known).toEqual(DETAILS));
    expect(result.current.failed).toBe(false);
    fail = true;
    await act(async () => {
      await client.refetchQueries({ queryKey: ['sync', 'details'], exact: true });
    });
    await waitFor(() => expect(result.current.failed).toBe(true));
    // The last successful answer is still there, not cleared by the failure.
    expect(result.current.known).toEqual(DETAILS);
    expect(result.current.checking).toBe(false);
  });
});

// tasks.md 4.3: the periodic pull and a failed details check are separate
// concerns; neither pushes a line, toast or announcement of its own, and
// deriveStatus (Conflict, Not synced, N queued) is computed from other
// inputs, unaffected by `checking`/`failed`.
describe('the periodic pull and a failed check are independent (tasks.md 4.3)', () => {
  it('the periodic pull never flips checking or failed (a different query)', async () => {
    const s = stub();
    const h = mount(s.api);
    await waitFor(() => expect(h.result.current.checking).toBe(false));
    expect(h.result.current.failed).toBe(false);
    await minute();
    await minute();
    await minute();
    // Three pulls happened (the detail above), none of them a details fetch.
    await waitFor(() => expect(s.pushes).toHaveLength(4));
    expect(h.result.current.checking).toBe(false);
    expect(h.result.current.failed).toBe(false);
    h.unmount();
  });

  it('a failed details check does not clear or recolour an existing conflict/not-synced/queued status', async () => {
    let fail = false;
    const api = {
      syncDetails: vi.fn(async () => {
        if (fail) throw new Error('boom');
        return DETAILS;
      }),
      listConflicts: vi.fn(async () => [{ id: 'c1' }]),
      sync: vi.fn(async () => ({ kind: 'synced', changed: false, details: DETAILS }) as const),
    } as unknown as NotesApi;
    const { result, client } = mount(api);
    await waitFor(() => expect(result.current.status.kind).toBe('conflict'));
    fail = true;
    await act(async () => {
      await client
        .refetchQueries({ queryKey: ['sync', 'details'], exact: true })
        .catch(() => undefined);
    });
    await waitFor(() => expect(result.current.failed).toBe(true));
    // Status is still Conflict: deriveStatus does not look at checking/failed.
    expect(result.current.status.kind).toBe('conflict');
    expect(result.current.serverConflicts).toEqual(['c1']);
  });
});

/** @vitest-environment jsdom */
/**
 * Review B: a create drives the shell's one sync status only when it wrote
 * something. A create that writes nothing (duplicate, offline, unreachable,
 * source changed, refused) leaves the status as it was, and never replaces a
 * status someone else (the editor) set while it ran.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import {
  CREATE_UNCERTAIN,
  readCreateResponse,
  type CreateResult,
  type NotesApi,
} from '../api/client';
import type { SyncStatus } from '../sync/status';
import { statusOwner } from '../sync/status-owner';
import { useCreateNote } from './useCreateNote';

const NOW = { year: 2026, month: 12, day: 13, hour: 10, minute: 0 };
const INPUT = { kind: 'note' as const, title: 'Mulch depth', now: NOW };

/**
 * The shell's status as AppFrame keeps it (sync/status-owner). The shown
 * value is stored as a copy, so nothing can rely on object identity.
 */
function shell(initial: SyncStatus) {
  const box = { status: initial };
  const owner = statusOwner((s) => {
    box.status = { ...s };
  }, initial);
  return { box, owner };
}

/** An API whose create answers when `answer` is called. */
function pendingApi() {
  let answer: (r: CreateResult) => void = () => undefined;
  const api = {
    createNote: () =>
      new Promise<CreateResult>((resolve) => {
        answer = resolve;
      }),
  } as unknown as NotesApi;
  return { api, answer: (r: CreateResult) => answer(r) };
}

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

async function run(
  initial: SyncStatus,
  result: CreateResult,
  during?: (s: ReturnType<typeof shell>) => void,
) {
  const s = shell(initial);
  const { api, answer } = pendingApi();
  const created: string[] = [];
  const { result: hook } = renderHook(
    () => useCreateNote(api, s.owner.claim, (n) => created.push(n.id)),
    { wrapper },
  );
  let done: Promise<void> = Promise.resolve();
  act(() => {
    done = hook.current.create(INPUT);
  });
  expect(s.box.status.kind).toBe('saving');
  during?.(s);
  await act(async () => {
    answer(result);
    await done;
  });
  return { status: s.box.status, created };
}

const EXISTS: CreateResult = {
  kind: 'exists',
  path: 'permanent/mulch_depth.org',
  existing: null,
};
const CREATED: CreateResult = {
  kind: 'created',
  id: 'new-1',
  title: 'Mulch depth',
  path: 'permanent/mulch_depth.org',
  rev: 'r1',
};

describe('the shell status around a create (review B)', () => {
  it('Not synced stays after a duplicate attempt (nothing was written)', async () => {
    const { status } = await run({ kind: 'not-synced' }, EXISTS);
    expect(status).toEqual({ kind: 'not-synced' });
  });

  it('an offline attempt does not show Saved: the status before it stays', async () => {
    const { status } = await run({ kind: 'queued', count: 2 }, { kind: 'offline' });
    expect(status).toEqual({ kind: 'queued', count: 2 });
  });

  it('every no-write answer restores the status before it', async () => {
    const results: CreateResult[] = [
      { kind: 'unreachable', message: 'x' },
      { kind: 'source-changed' },
      { kind: 'busy', message: 'x' },
      { kind: 'refused', status: 403, message: 'Writes disabled' },
    ];
    for (const r of results) {
      const { status } = await run({ kind: 'conflict' }, r);
      expect(status, r.kind).toEqual({ kind: 'conflict' });
    }
  });

  it("a create over an editor mid-save does not clobber the editor's status", async () => {
    // The editor reports its own Saving while the create runs.
    for (const result of [EXISTS, CREATED]) {
      const { status } = await run({ kind: 'saved' }, result, (s) =>
        s.owner.set({ kind: 'saving' }),
      );
      expect(status, result.kind).toEqual({ kind: 'saving' });
    }
  });

  it('a create refused after its pull recorded conflicts for earlier saves shows Conflict (review I a)', async () => {
    const results: CreateResult[] = [
      { ...EXISTS, otherConflictIds: ['c1'] },
      { kind: 'source-changed', otherConflictIds: ['c1'] },
      { kind: 'unreachable', message: 'x', otherConflictIds: ['c1'] },
      { kind: 'busy', message: 'x', otherConflictIds: ['c1'] },
    ];
    for (const r of results) {
      const { status } = await run({ kind: 'not-synced' }, r);
      expect(status, r.kind).toEqual({ kind: 'conflict' });
    }
  });

  it('a successful create keeps a prior Conflict, Not synced, queued count or editor Saving (review I b)', async () => {
    const befores: SyncStatus[] = [
      { kind: 'conflict' },
      { kind: 'not-synced' },
      { kind: 'queued', count: 2 },
      { kind: 'saving' },
    ];
    for (const before of befores) {
      expect((await run(before, CREATED)).status, before.kind).toEqual(before);
    }
  });

  it('a create that wrote something reports it: Saved, or Conflict for pulled conflicts', async () => {
    expect((await run({ kind: 'saved' }, CREATED)).status).toEqual({ kind: 'saved' });
    expect((await run({ kind: 'saved' }, { ...CREATED, otherConflictIds: ['c1'] })).status).toEqual(
      { kind: 'conflict' },
    );
  });
});

describe('readCreateResponse keeps the conflicts the create pulled (review B)', () => {
  it('otherConflictIds from a 201 body', async () => {
    const body = {
      status: 'created',
      id: 'new-1',
      title: 'Mulch depth',
      path: 'permanent/mulch_depth.org',
      rev: 'r1',
      otherConflictIds: ['c1', 'c2'],
    };
    const res = new Response(JSON.stringify(body), {
      status: 201,
      headers: { 'content-type': 'application/json' },
    });
    expect(await readCreateResponse(res)).toMatchObject({
      kind: 'created',
      otherConflictIds: ['c1', 'c2'],
    });
  });
});

describe('a create whose pushes were all rejected (review H)', () => {
  it('503 busy is read as a no-write answer with the server sentence; there is no 202 create', async () => {
    const busy = new Response(
      JSON.stringify({ error: 'busy', message: 'The notes repository kept changing.' }),
      { status: 503, headers: { 'content-type': 'application/json' } },
    );
    expect(await readCreateResponse(busy)).toEqual({
      kind: 'busy',
      message: 'The notes repository kept changing.',
    });
    const accepted = new Response(
      JSON.stringify({ id: 'n', title: 't', path: 'permanent/t.org', rev: 'r' }),
      { status: 202, headers: { 'content-type': 'application/json' } },
    );
    expect((await readCreateResponse(accepted)).kind).toBe('refused');
  });
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

describe('a create whose outcome the server could not confirm (review L)', () => {
  it('504, with or without a body (a proxy time limit), reads as uncertain: never "Nothing was created"', async () => {
    const fromServer = await readCreateResponse(
      json(504, { error: 'uncertain', cause: 'network', message: 'Something else.' }),
    );
    const fromProxy = await readCreateResponse(new Response('Gateway Timeout', { status: 504 }));
    for (const read of [fromServer, fromProxy]) {
      expect(read).toEqual({ kind: 'uncertain', message: CREATE_UNCERTAIN });
    }
    expect(CREATE_UNCERTAIN).not.toMatch(/Nothing was created/u);
  });

  it('the hook shows the uncertain sentence and puts the prior status back', async () => {
    const s = shell({ kind: 'not-synced' });
    const { api, answer } = pendingApi();
    const { result: hook } = renderHook(() => useCreateNote(api, s.owner.claim, () => undefined), {
      wrapper,
    });
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = hook.current.create(INPUT);
    });
    await act(async () => {
      answer({ kind: 'uncertain', message: CREATE_UNCERTAIN });
      await done;
    });
    expect(hook.current.state).toEqual({ kind: 'error', message: CREATE_UNCERTAIN });
    expect(s.box.status).toEqual({ kind: 'not-synced' });
  });
});

describe('statusOwner (review I: explicit ownership)', () => {
  it('a claim is owned until anyone writes; its before is the value shown when claimed', () => {
    const shown: SyncStatus[] = [];
    const owner = statusOwner((s) => shown.push(s), { kind: 'not-synced' });
    const claim = owner.claim({ kind: 'saving' });
    expect(claim.before).toEqual({ kind: 'not-synced' });
    expect(claim.owned()).toBe(true);
    owner.set((current) => current);
    expect(claim.owned()).toBe(false);
    const again = owner.claim({ kind: 'saving' });
    const later = owner.claim({ kind: 'saving' });
    expect(again.owned()).toBe(false);
    expect(later.owned()).toBe(true);
    later.set(later.before);
    expect(owner.current()).toEqual({ kind: 'saving' });
    expect(shown.at(-1)).toEqual({ kind: 'saving' });
  });
});

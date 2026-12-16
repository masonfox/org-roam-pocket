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
import { CREATE_ONE_AT_A_TIME, useCreateNote } from './useCreateNote';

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
  it('503 busy is read as a no-write answer with the server sentence; a 202 is no create the client can read (uncertain, review S)', async () => {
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
    expect((await readCreateResponse(accepted)).kind).toBe('uncertain');
  });
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

describe('every refusal carries the conflicts the create pulled, from the body to the status (review O)', () => {
  const IDS = ['c1', 'c2'];
  const cases: [string, Response, CreateResult['kind']][] = [
    [
      '409 exists',
      json(409, {
        error: 'exists',
        path: 'permanent/mulch_depth.org',
        existing: null,
        otherConflictIds: IDS,
      }),
      'exists',
    ],
    [
      '409 source-changed',
      json(409, { error: 'source-changed', otherConflictIds: IDS }),
      'source-changed',
    ],
    [
      '502 unreachable',
      json(502, {
        error: 'unreachable',
        cause: 'network',
        message: 'Down.',
        otherConflictIds: IDS,
      }),
      'unreachable',
    ],
    ['503 busy', json(503, { error: 'busy', message: 'Busy.', otherConflictIds: IDS }), 'busy'],
    [
      '504 uncertain',
      json(504, {
        error: 'uncertain',
        cause: 'network',
        message: 'Unsure.',
        otherConflictIds: IDS,
      }),
      'uncertain',
    ],
  ];
  for (const [name, response, kind] of cases) {
    it(`${name}: read with its otherConflictIds, and the hook shows Conflict`, async () => {
      const read = await readCreateResponse(response);
      expect(read).toMatchObject({ kind, otherConflictIds: IDS });
      const { status, created } = await run({ kind: 'saved' }, read);
      expect(status).toEqual({ kind: 'conflict' });
      expect(created).toEqual([]);
    });
  }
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

describe('a file name the repository ignores (review R)', () => {
  it('409 ignored shows the server sentence, nothing created', async () => {
    const message =
      'The notes repository ignores this file name (permanent/mulch_depth.org). Nothing was created.';
    const read = await readCreateResponse(
      json(409, { error: 'ignored', path: 'permanent/mulch_depth.org', message }),
    );
    expect(read).toEqual({ kind: 'refused', status: 409, message });
    const s = shell({ kind: 'saved' });
    const { api, answer } = pendingApi();
    const { result: hook } = renderHook(() => useCreateNote(api, s.owner.claim, () => undefined), {
      wrapper,
    });
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = hook.current.create(INPUT);
    });
    await act(async () => {
      answer(read);
      await done;
    });
    expect(hook.current.state).toEqual({ kind: 'error', message });
    expect(s.box.status).toEqual({ kind: 'saved' });
  });
});

describe('an answer the client cannot read says neither created nor not (review S)', () => {
  /** A 201 whose body stops part way (the connection dropped after the headers). */
  const truncated = () =>
    new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('{"status":"created","id":"n'));
          c.error(new TypeError('network error (test)'));
        },
      }),
      { status: 201, headers: { 'content-type': 'application/json' } },
    );
  const cases: [string, () => Response][] = [
    ['a 201 cut short', truncated],
    ['a 201 with no body', () => new Response(null, { status: 201 })],
    ['a 201 that is not JSON', () => new Response('<html>ok</html>', { status: 201 })],
    ['a proxy 502 page', () => new Response('<html>Bad Gateway</html>', { status: 502 })],
    ['a 500 without the not-created envelope', () => json(500, { error: 'internal error' })],
    ['a 503 from a proxy', () => new Response('Service Unavailable', { status: 503 })],
    ['a 504 from a proxy', () => new Response('Gateway Timeout', { status: 504 })],
  ];
  for (const [name, response] of cases) {
    it(`${name}: uncertain, never "Nothing was created"`, async () => {
      expect(await readCreateResponse(response())).toEqual({
        kind: 'uncertain',
        message: CREATE_UNCERTAIN,
      });
    });
  }

  it('the API envelopes still say nothing was written', async () => {
    expect(
      await readCreateResponse(
        json(500, {
          error: 'not-created',
          message: 'Could not create the note. Nothing was created.',
        }),
      ),
    ).toEqual({
      kind: 'refused',
      status: 500,
      message: 'Could not create the note. Nothing was created.',
    });
    expect((await readCreateResponse(json(502, { error: 'unreachable', message: 'x' }))).kind).toBe(
      'unreachable',
    );
    expect((await readCreateResponse(json(503, { error: 'busy', message: 'x' }))).kind).toBe(
      'busy',
    );
    expect((await readCreateResponse(json(409, { error: 'source-changed' }))).kind).toBe(
      'source-changed',
    );
  });
});

describe('statusOwner (review I: explicit ownership)', () => {
  it('a claim is owned until anyone writes; its before is the value shown when claimed', () => {
    const shown: SyncStatus[] = [];
    const owner = statusOwner((s) => shown.push(s), { kind: 'not-synced' });
    const claim = owner.claim({ kind: 'saving' })!;
    expect(claim.before).toEqual({ kind: 'not-synced' });
    expect(claim.owned()).toBe(true);
    owner.set({ kind: 'queued', count: 1 });
    expect(claim.owned()).toBe(false);
    claim.end();
    expect(owner.current()).toEqual({ kind: 'queued', count: 1 });
    expect(shown.at(-1)).toEqual({ kind: 'queued', count: 1 });
  });

  it('one claim at a time: another is refused until the open one is set or ended (review M)', () => {
    const owner = statusOwner(() => undefined, { kind: 'conflict' });
    const first = owner.claim({ kind: 'saving' })!;
    expect(owner.claim({ kind: 'saving' })).toBeNull();
    first.set(first.before);
    expect(owner.current()).toEqual({ kind: 'conflict' });
    const second = owner.claim({ kind: 'saving' })!;
    expect(second.before).toEqual({ kind: 'conflict' });
    owner.set({ kind: 'not-synced' });
    second.end();
    // A closed claim writes nothing more.
    second.set({ kind: 'saved' });
    expect(owner.current()).toEqual({ kind: 'not-synced' });
    expect(owner.claim({ kind: 'saving' })).not.toBeNull();
  });
});

describe('overlapping creates from two mounts (review M)', () => {
  /** Two create forms (a dismissed picker sheet and the New tab, say) on one shell. */
  function twoMounts(initial: SyncStatus) {
    const s = shell(initial);
    const a = pendingApi();
    const b = pendingApi();
    let bCalls = 0;
    const bApi = {
      createNote: (...args: unknown[]) => {
        bCalls++;
        return (b.api.createNote as (...x: unknown[]) => Promise<CreateResult>)(...args);
      },
    } as unknown as NotesApi;
    const first = renderHook(() => useCreateNote(a.api, s.owner.claim, () => undefined), {
      wrapper,
    });
    const second = renderHook(() => useCreateNote(bApi, s.owner.claim, () => undefined), {
      wrapper,
    });
    return { s, a, b, first, second, bCalls: () => bCalls };
  }

  for (const order of ['first answers first', 'second answers first'] as const) {
    it(`the second create is refused while the first runs; the prior Conflict comes back (${order})`, async () => {
      const m = twoMounts({ kind: 'conflict' });
      let doneA: Promise<void> = Promise.resolve();
      let doneB: Promise<void> = Promise.resolve();
      act(() => {
        doneA = m.first.result.current.create(INPUT);
      });
      act(() => {
        doneB = m.second.result.current.create({ ...INPUT, title: 'Other' });
      });
      expect(m.s.box.status.kind).toBe('saving');
      // The first form is dismissed while its create runs.
      m.first.unmount();
      const answers = [() => m.a.answer(EXISTS), () => m.b.answer(EXISTS)];
      if (order === 'second answers first') answers.reverse();
      await act(async () => {
        for (const answer of answers) answer();
        await doneA;
        await doneB;
      });
      expect(m.s.box.status).toEqual({ kind: 'conflict' });
      expect(m.bCalls()).toBe(0);
      expect(m.second.result.current.state).toEqual({
        kind: 'error',
        message: CREATE_ONE_AT_A_TIME,
      });
      // Once the first is done, the second form can create.
      act(() => {
        doneB = m.second.result.current.create({ ...INPUT, title: 'Other' });
      });
      expect(m.bCalls()).toBe(1);
      expect(m.s.box.status.kind).toBe('saving');
      await act(async () => {
        m.b.answer(EXISTS);
        await doneB;
      });
      expect(m.s.box.status).toEqual({ kind: 'conflict' });
    });
  }
});

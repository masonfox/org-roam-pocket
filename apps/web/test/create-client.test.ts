/**
 * The HTTP client's reading of a create's 503 answers (review round 8,
 * tests-4): `restarting` and `blocked` say nothing was created; any other
 * 503 cannot say either way.
 */
import { describe, expect, it } from 'vitest';
import { httpApi, type CreateRequest } from '../src/api/client';

const BODY: CreateRequest = { kind: 'note', title: 'Sample Seed Bed', now: '2026-12-16T09:00' };

/** A client whose every POST answers `status` with `body` (JSON, or text as is). */
function answering(status: number, body: unknown) {
  const posts: string[] = [];
  const api = httpApi('', async (input, init) => {
    posts.push(`${init?.method ?? 'GET'} ${String(input)}`);
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(text, {
      status,
      headers: { 'content-type': typeof body === 'string' ? 'text/plain' : 'application/json' },
    });
  });
  return { api, posts };
}

describe('createNote: 503 envelopes', () => {
  it("503 'restarting': refused, nothing created, the restart guidance", async () => {
    const { api, posts } = answering(503, {
      error: 'restarting',
      message: 'The server is restarting. Try again in a moment.',
    });
    expect(await api.createNote(BODY)).toEqual({
      kind: 'refused',
      status: 503,
      message: 'The server is restarting. Nothing was created. Try again in a moment.',
    });
    expect(posts).toEqual(['POST /api/notes']);
  });

  it("503 'blocked': refused with the server's message", async () => {
    const message =
      'The notes checkout on the server has changes that are in no commit. Nothing was saved or created.';
    const { api } = answering(503, { error: 'blocked', message });
    expect(await api.createNote(BODY)).toEqual({ kind: 'refused', status: 503, message });
  });

  it('an unknown 503 (a proxy, an unexpected envelope) stays uncertain', async () => {
    for (const body of [{ error: 'something-else' }, 'Service Unavailable', {}]) {
      const { api } = answering(503, body);
      expect((await api.createNote(BODY)).kind).toBe('uncertain');
    }
  });
});

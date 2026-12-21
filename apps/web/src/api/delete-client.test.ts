/** @vitest-environment jsdom */
/** `deleteNote` on the HTTP client (delete-note): the request and every answer's reading. */
import { describe, expect, it, vi } from 'vitest';
import { DELETE_UNCERTAIN, httpApi } from './client';

const REV = 'a'.repeat(40);

function client(answer: () => Response | Promise<Response>) {
  const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(answer()));
  return { api: httpApi('', fetchImpl), fetchImpl };
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('httpApi.deleteNote', () => {
  it('POSTs baseRev and device to /api/notes/:id/delete, the id encoded', async () => {
    const { api, fetchImpl } = client(() =>
      json(200, { status: 'deleted', rev: REV, paths: ['a.org'] }),
    );
    const res = await api.deleteNote!('id with/slash', { baseRev: 'r1', device: 'phone' });
    expect(res).toEqual({ kind: 'done', rev: REV, paths: ['a.org'] });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('/api/notes/id%20with%2Fslash/delete');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({ baseRev: 'r1', device: 'phone' });
  });

  it('409 changed is refused with the server sentence and code', async () => {
    const { api } = client(() => json(409, { error: 'changed', message: 'It changed.' }));
    expect(await api.deleteNote!('n', { baseRev: 'r1' })).toEqual({
      kind: 'refused',
      status: 409,
      code: 'changed',
      message: 'It changed.',
    });
  });

  it.each([
    [400, { error: 'root note', message: 'The root note cannot be deleted.' }],
    [403, { error: 'writes disabled', message: 'Writes are off.' }],
    [404, { error: 'not found' }],
    [503, { error: 'restarting', message: 'Restarting.' }],
    [503, { error: 'blocked', message: 'The checkout is blocked.' }],
    [503, { error: 'busy', message: 'Busy.' }],
    [502, { error: 'unreachable', message: 'No remote.' }],
    [500, { error: 'not-created', message: 'Nothing written.' }],
  ])('%s is a refusal (nothing was written)', async (status, body) => {
    const { api } = client(() => json(status, body));
    const res = await api.deleteNote!('n', { baseRev: 'r1' });
    expect(res.kind).toBe('refused');
    if (res.kind === 'refused') {
      expect(res.status).toBe(status);
      expect(res.message).toBe(
        (body as { message?: string }).message ?? `${body.error}. Nothing was deleted.`,
      );
    }
  });

  it('504 and an unreadable 200 are uncertain, never "refused"', async () => {
    const a = client(() => json(504, { error: 'uncertain' }));
    expect(await a.api.deleteNote!('n', { baseRev: 'r1' })).toEqual({
      kind: 'uncertain',
      message: DELETE_UNCERTAIN,
    });
    const b = client(() => new Response('not json', { status: 200 }));
    expect((await b.api.deleteNote!('n', { baseRev: 'r1' })).kind).toBe('uncertain');
  });

  it('no answer is offline', async () => {
    const api = httpApi('', () => Promise.reject(new TypeError('Failed to fetch')));
    expect(await api.deleteNote!('n', { baseRev: 'r1' })).toEqual({ kind: 'offline' });
  });
});

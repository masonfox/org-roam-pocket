/**
 * move-note: the review/dev proxy forwards `POST /api/notes/<id>/move` (found by
 * QA: it answered 405 and no move could be done from the app in review mode),
 * and only that exact path, with a JSON body, in review mode.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { apiProxy, isMoveUrl } from '../scripts/api-proxy';

function bypass(
  opts: { allowSave: boolean },
  req: { method: string; url: string; headers?: Record<string, string> },
) {
  const headers = { 'content-type': 'application/json', ...req.headers };
  const res = { statusCode: 0, setHeader: () => undefined, end: () => undefined };
  const proxy = apiProxy('http://127.0.0.1:1', opts);
  const answer = (
    proxy as unknown as {
      bypass: (req: IncomingMessage, res: ServerResponse) => string | undefined;
    }
  ).bypass(
    { method: req.method, url: req.url, headers } as unknown as IncomingMessage,
    res as unknown as ServerResponse,
  );
  return { forwarded: answer === undefined, status: res.statusCode };
}

describe('isMoveUrl', () => {
  it('accepts exactly a move path with an id', () => {
    expect(isMoveUrl('/api/notes/abc-123_X.y:z/move')).toBe(true);
    for (const no of [
      '/api/notes/abc/move/',
      '/api/notes/abc/move?x=1',
      '/api/notes//move',
      '/api/notes/../move',
      '/api/notes/./move',
      '/api/notes/a..b/move',
      '/api/notes/a%2Fb/move',
      '/api/notes/abc/save',
      '/api/notes/abc/delete',
      '/api/folders',
    ]) {
      expect(isMoveUrl(no)).toBe(false);
    }
  });
});

describe('apiProxy with allowSave', () => {
  it('forwards POST move with a JSON body', () => {
    expect(bypass({ allowSave: true }, { method: 'POST', url: '/api/notes/n1/move' })).toEqual({
      forwarded: true,
      status: 0,
    });
  });

  it('refuses a move without a JSON body type, by another method, or with a method override', () => {
    const url = '/api/notes/n1/move';
    expect(
      bypass(
        { allowSave: true },
        { method: 'POST', url, headers: { 'content-type': 'text/plain' } },
      ).status,
    ).toBe(405);
    expect(bypass({ allowSave: true }, { method: 'PUT', url }).status).toBe(405);
    expect(
      bypass(
        { allowSave: true },
        { method: 'POST', url, headers: { 'x-http-method-override': 'DELETE' } },
      ).status,
    ).toBe(405);
  });

  it('GET /api/folders passes (a read)', () => {
    expect(bypass({ allowSave: true }, { method: 'GET', url: '/api/folders' }).forwarded).toBe(
      true,
    );
  });
});

describe('apiProxy without allowSave (vite.config.ts)', () => {
  it('never forwards a move', () => {
    expect(bypass({ allowSave: false }, { method: 'POST', url: '/api/notes/n1/move' }).status).toBe(
      405,
    );
  });
});

/**
 * delete-note: the review proxy forwards exactly `POST /api/notes/<id>/delete`
 * and nothing near it. Pure checks of the path matcher (a `fetch` normalises
 * `./` and `../` away before it reaches the proxy, so the traversal ids are
 * only reachable here).
 */
import { describe, expect, it } from 'vitest';
import { isDeleteUrl, isSaveUrl } from '../scripts/api-proxy.ts';

describe('isDeleteUrl', () => {
  it.each([
    '/api/notes/bbbbbbbb-0000-4000-8000-000000000003/delete',
    '/api/notes/2026-12-10/delete',
    '/api/notes/a.b:c_d-e/delete',
  ])('accepts %s', (url) => {
    expect(isDeleteUrl(url)).toBe(true);
  });

  it.each([
    '/api/notes/./delete',
    '/api/notes/../delete',
    '/api/notes/a..b/delete',
    '/api/notes//delete',
    '/api/notes/delete',
    '/api/notes/x/delete/',
    '/api/notes/x/delete/y',
    '/api/notes/x/delete?y=1',
    '/api//notes/x/delete',
    '/api/notes/x%2Fdelete',
    '/api/notes/x%2e%2e/delete',
    '/api/notes/a b/delete',
    `/api/notes/${'x'.repeat(201)}/delete`,
    '/api/notes/x/Delete',
    '/api/notes/x/remove',
    '/api/note/x/delete',
  ])('refuses %s', (url) => {
    expect(isDeleteUrl(url)).toBe(false);
  });

  it('is not a save path, and a save path is not a delete path', () => {
    expect(isSaveUrl('/api/notes/x/delete')).toBe(false);
    expect(isDeleteUrl('/api/notes/x/save')).toBe(false);
  });
});

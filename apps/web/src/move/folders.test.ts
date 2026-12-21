import { describe, expect, it } from 'vitest';
import { readMoveResponse } from '../api/client';
import {
  choices,
  fileIn,
  filterFolders,
  folderLabel,
  folderOf,
  leafOf,
  parentLabel,
  typeIn,
} from './folders';

describe('folder names', () => {
  it('splits a file into folder and name, and a folder into leaf and parent', () => {
    expect(folderOf('permanent/a.org')).toBe('permanent');
    expect(folderOf('a/b/c.org')).toBe('a/b');
    expect(folderOf('root.org')).toBe('');
    expect(leafOf('archive/2026/q4')).toBe('q4');
    expect(leafOf('')).toBe('Notes root');
    expect(parentLabel('archive/2026/q4')).toBe('archive/2026');
    expect(parentLabel('archive')).toBe('in the notes root');
    expect(parentLabel('')).toBe('');
    expect(folderLabel('')).toBe('Notes root');
    expect(folderLabel('maps')).toBe('maps');
  });

  it('names the file in a folder, keeping its name; the root is the bare name', () => {
    expect(fileIn('permanent/a.org', 'maps')).toBe('maps/a.org');
    expect(fileIn('permanent/a.org', '')).toBe('a.org');
    expect(fileIn('a.org', 'x/y')).toBe('x/y/a.org');
  });

  it('offers the root first and filters by every word, case-insensitively', () => {
    const all = choices(['archive', 'archive/2026', 'maps']);
    expect(all).toEqual(['', 'archive', 'archive/2026', 'maps']);
    expect(filterFolders(all, '')).toEqual(all);
    expect(filterFolders(all, '  ')).toEqual(all);
    expect(filterFolders(all, 'ARCH 26')).toEqual(['archive/2026']);
    expect(filterFolders(all, 'root')).toEqual(['']);
    expect(filterFolders(all, 'nope')).toEqual([]);
  });

  it('predicts the derived type as the index does: a file tag first, then the top-level folder', () => {
    expect(typeIn('permanent/a.org', 'maps', [])).toBe('moc');
    expect(typeIn('permanent/a.org', 'archive/2026', [])).toBe('note');
    expect(typeIn('maps/a.org', 'permanent', [])).toBe('note');
    expect(typeIn('permanent/a.org', 'people', [])).toBe('person');
    expect(typeIn('permanent/a.org', 'literature/books', [])).toBe('literature');
    expect(typeIn('permanent/a.org', 'journal', [])).toBe('journal');
    expect(typeIn('permanent/a.org', 'permanent', ['moc'])).toBe('moc');
    expect(typeIn('permanent/a.org', '', [])).toBe('note');
  });
});

describe('readMoveResponse', () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const REV = 'a'.repeat(40);

  it('maps 200 moved and 200 unchanged', async () => {
    expect(
      await readMoveResponse(
        json(200, {
          status: 'moved',
          rev: REV,
          from: 'permanent/a.org',
          to: 'maps/a.org',
          type: { from: 'note', to: 'moc' },
        }),
      ),
    ).toEqual({
      kind: 'moved',
      rev: REV,
      from: 'permanent/a.org',
      to: 'maps/a.org',
      type: { from: 'note', to: 'moc' },
    });
    expect(
      await readMoveResponse(json(200, { status: 'unchanged', rev: REV, path: 'permanent/a.org' })),
    ).toEqual({ kind: 'unchanged', rev: REV, path: 'permanent/a.org' });
  });

  it('a refusal that wrote nothing carries the server’s message and code', async () => {
    for (const [status, error] of [
      [400, 'bad folder'],
      [404, 'folder-not-found'],
      [409, 'exists'],
      [403, 'writes disabled'],
      [500, 'not-created'],
      [502, 'unreachable'],
      [503, 'busy'],
      [503, 'blocked'],
    ] as const) {
      expect(await readMoveResponse(json(status, { error, message: 'No.' }))).toEqual({
        kind: 'refused',
        status,
        code: error,
        message: 'No.',
      });
    }
    expect(await readMoveResponse(json(409, { error: 'exists' }))).toMatchObject({
      message: 'exists. Nothing was moved.',
    });
    expect(await readMoveResponse(json(404, { error: 'not found' }))).toMatchObject({
      code: 'not found',
    });
  });

  it('an answer that may have written (504, a 5xx without a code, a 200 without a body) is uncertain', async () => {
    for (const res of [
      json(504, { error: 'uncertain', message: 'Unsure.' }),
      json(500, {}),
      json(200, {}),
      new Response('<html>', { status: 502 }),
    ]) {
      expect((await readMoveResponse(res)).kind).toBe('uncertain');
    }
    expect(await readMoveResponse(json(504, { error: 'uncertain', message: 'Unsure.' }))).toEqual({
      kind: 'uncertain',
      message: 'Unsure.',
    });
  });
});

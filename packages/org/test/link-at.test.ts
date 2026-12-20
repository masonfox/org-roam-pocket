import { describe, expect, it } from 'vitest';
import { linkAt } from '../src/links';

const URL_LINK = '[[https://example.invalid/a][Docs]]';

describe('linkAt (add-external-links-to-picker task 1.2)', () => {
  it('finds the link around a cursor and returns its range, path and description', () => {
    const text = `See ${URL_LINK} now`;
    const from = 4;
    const to = from + URL_LINK.length;
    for (const pos of [from + 1, from + 10, to - 1]) {
      expect(linkAt(text, pos)).toEqual({
        from,
        to,
        path: 'https://example.invalid/a',
        description: 'Docs',
      });
    }
  });

  it('a cursor at either edge of the link is outside it', () => {
    const text = `See ${URL_LINK} now`;
    expect(linkAt(text, 4)).toBeNull();
    expect(linkAt(text, 4 + URL_LINK.length)).toBeNull();
    expect(linkAt(text, 0)).toBeNull();
  });

  it('a selection inside the link, or exactly the link, finds it; one reaching outside does not', () => {
    const text = `See ${URL_LINK} now`;
    const to = 4 + URL_LINK.length;
    expect(linkAt(text, 14, 18)?.from).toBe(4);
    expect(linkAt(text, 4, to)?.to).toBe(to);
    expect(linkAt(text, 2, 10)).toBeNull();
    expect(linkAt(text, 10, to + 2)).toBeNull();
  });

  it('reads an id link and a link without a description', () => {
    expect(linkAt('[[id:abc-1][Sample Note]]', 5)).toEqual({
      from: 0,
      to: 25,
      path: 'id:abc-1',
      description: 'Sample Note',
    });
    expect(linkAt('x [[mailto:a@b.invalid]] y', 8)).toEqual({
      from: 2,
      to: 24,
      path: 'mailto:a@b.invalid',
      description: null,
    });
  });

  it('unescapes brackets and backslashes in the path', () => {
    const text = '[[https://e.invalid/a\\[1\\]][x]]';
    expect(linkAt(text, 5)?.path).toBe('https://e.invalid/a[1]');
    expect(linkAt('[[a\\\\\\[b]]', 4)?.path).toBe('a\\[b');
  });

  it('picks the right link when a line holds several', () => {
    const text = '[[https://one.invalid][One]] and [[https://two.invalid][Two]]';
    expect(linkAt(text, 5)?.description).toBe('One');
    expect(linkAt(text, 40)?.description).toBe('Two');
    expect(linkAt(text, 30)).toBeNull();
  });

  it('is null outside a link, in an unclosed one, and in an empty one', () => {
    expect(linkAt('plain text', 3)).toBeNull();
    expect(linkAt('open [[https://e.invalid and more', 12)).toBeNull();
    expect(linkAt('[[]] and [[a][]]', 1)).toBeNull();
  });

  it('only looks at the cursor line: a link across a line break is not found', () => {
    const text = '[[https://e.invalid][first\nsecond]]';
    expect(linkAt(text, 8)).toBeNull();
    expect(linkAt(text, 28)).toBeNull();
  });

  it('works on the second line and with CRLF line endings (the carriage return is not part of it)', () => {
    const text = `first\r\n- ${URL_LINK}\r\nlast`;
    const from = 'first\r\n- '.length;
    const hit = linkAt(text, from + 6);
    expect(hit).toEqual({
      from,
      to: from + URL_LINK.length,
      path: 'https://example.invalid/a',
      description: 'Docs',
    });
    expect(text.slice(hit?.from, hit?.to)).toBe(URL_LINK);
  });

  it('hides a link inside =verbatim= or ~code~ as org-element does', () => {
    expect(linkAt('a =[[https://e.invalid][x]]= b', 10)).toBeNull();
    expect(linkAt('a ~[[https://e.invalid][x]]~ b', 10)).toBeNull();
  });

  it('is null for a position outside the text', () => {
    expect(linkAt(URL_LINK, -1)).toBeNull();
    expect(linkAt(URL_LINK, 99)).toBeNull();
    expect(linkAt('', 0)).toBeNull();
  });

  it('a description with a closing bracket guard keeps the guard character', () => {
    const text = '[[u:x][a]\u200b]]';
    expect(linkAt(text, 3)?.description).toBe('a]\u200b');
  });
});

import { describe, expect, it } from 'vitest';
import { classifyLink, linkDisplayFormat } from '../src/links';
import { orgIdLink, orgLink } from '../src/link-make';
import { unescapeBracketPath } from '../src/links';

describe('orgLink (add-external-links-to-picker task 1.1)', () => {
  it('writes [[path][description]] and [[path]] for a blank description', () => {
    expect(orgLink({ path: 'https://example.invalid/a', description: 'Docs' })).toBe(
      '[[https://example.invalid/a][Docs]]',
    );
    expect(orgLink({ path: 'https://example.invalid/a', description: '' })).toBe(
      '[[https://example.invalid/a]]',
    );
    expect(orgLink({ path: 'https://example.invalid/a', description: ' \n ' })).toBe(
      '[[https://example.invalid/a]]',
    );
  });

  it('spec: Brackets in a URL: they are backslash-escaped and the link parses back to the same URL', () => {
    const url = 'https://example.invalid/a[1]/b]c';
    const link = orgLink({ path: url, description: 'x' });
    expect(link).toBe('[[https://example.invalid/a\\[1\\]/b\\]c][x]]');
    // Read the link back with the shared parser.
    const body = link.slice(2, link.indexOf(']['));
    expect(unescapeBracketPath(body)).toBe(url);
    expect(linkDisplayFormat(link)).toBe('x');
  });

  it('doubles backslashes before a bracket and at the end of the path', () => {
    expect(orgLink({ path: 'a\\[b', description: '' })).toBe('[[a\\\\\\[b]]');
    expect(orgLink({ path: 'a\\', description: '' })).toBe('[[a\\\\]]');
    expect(orgLink({ path: 'a\\b', description: '' })).toBe('[[a\\b]]');
  });

  it('guards a description that ends in or contains two closing brackets', () => {
    expect(orgLink({ path: 'u:x', description: 'a]' })).toBe('[[u:x][a]\u200b]]');
    expect(orgLink({ path: 'u:x', description: 'a]]b' })).toBe('[[u:x][a]\u200b]b]]');
  });

  it('keeps line breaks of the description with verbatim, one line otherwise', () => {
    expect(orgLink({ path: 'u:x', description: 'a\nb' })).toBe('[[u:x][a b]]');
    expect(orgLink({ path: 'u:x', description: 'a\nb' }, { verbatim: true })).toBe('[[u:x][a\nb]]');
  });

  it('orgIdLink is orgLink with an id: path (no output change)', () => {
    for (const description of ['Sample Note', '', 'a]', ' x ']) {
      expect(orgIdLink({ id: 'abc-1', description })).toBe(
        orgLink({ path: 'id:abc-1', description }),
      );
    }
    expect(orgIdLink({ id: 'abc-1', description: 'Sample Note' })).toBe(
      '[[id:abc-1][Sample Note]]',
    );
    expect(classifyLink('id:abc-1')).toEqual(['id', 'abc-1']);
  });
});

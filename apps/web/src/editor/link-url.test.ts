import { describe, expect, it } from 'vitest';
import { detectUrl, urlLabel } from './link-url';

describe('detectUrl (add-external-links-to-picker task 2.1)', () => {
  it('takes http, https, mailto and tel as they stand', () => {
    expect(detectUrl('https://example.invalid/features')).toBe('https://example.invalid/features');
    expect(detectUrl('http://example.invalid')).toBe('http://example.invalid');
    expect(detectUrl('mailto:someone@example.invalid')).toBe('mailto:someone@example.invalid');
    expect(detectUrl('tel:+15550100')).toBe('tel:+15550100');
  });

  it('takes any typed scheme followed by a non-space character', () => {
    expect(detectUrl('geo:12.5,-3.25')).toBe('geo:12.5,-3.25');
    expect(detectUrl('x-custom+v2.app:thing')).toBe('x-custom+v2.app:thing');
  });

  it('trims the query and keeps a scheme in any letter case', () => {
    expect(detectUrl('  https://example.invalid  ')).toBe('https://example.invalid');
    expect(detectUrl('HTTPS://Example.invalid')).toBe('HTTPS://Example.invalid');
  });

  it('promotes www. to https://', () => {
    expect(detectUrl('www.example.invalid')).toBe('https://www.example.invalid');
    expect(detectUrl('www.example.invalid/a?b=1')).toBe('https://www.example.invalid/a?b=1');
  });

  it('spec: Not a URL: plain words are not links', () => {
    expect(detectUrl('stables pricing')).toBeNull();
    expect(detectUrl('')).toBeNull();
    expect(detectUrl('   ')).toBeNull();
    expect(detectUrl('www')).toBeNull();
    expect(detectUrl('www.')).toBeNull();
    expect(detectUrl('www example')).toBeNull();
  });

  it('a colon followed by a space, or by nothing, is note search text', () => {
    expect(detectUrl('re: something')).toBeNull();
    expect(detectUrl('https:')).toBeNull();
    expect(detectUrl('https: //example.invalid')).toBeNull();
  });

  it('ignores a single-letter scheme (a drive, not a link)', () => {
    expect(detectUrl('a:b')).toBeNull();
    expect(detectUrl('C:\\Users')).toBeNull();
    expect(detectUrl('c:/dir')).toBeNull();
  });
});

describe('urlLabel', () => {
  it('shows the host without www., or the address of a mail or phone link', () => {
    expect(urlLabel('https://www.example.invalid/a/b?c=1')).toBe('example.invalid');
    expect(urlLabel('http://sub.example.invalid:8080/x')).toBe('sub.example.invalid:8080');
    expect(urlLabel('mailto:someone@example.invalid')).toBe('someone@example.invalid');
    expect(urlLabel('tel:+15550100')).toBe('+15550100');
  });
});

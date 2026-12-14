import { describe, expect, it } from 'vitest';
import { elispRead, elispString } from './elisp';

describe('elispRead', () => {
  it('reads strings with escapes', () => {
    expect(elispRead('"plain"')).toBe('plain');
    expect(elispRead('"say \\"hi\\" \\\\ ok"')).toBe('say "hi" \\ ok');
    expect(elispRead('"line\\\nnext"')).toBe('linenext');
  });

  it('decodes the newline and control escapes emacsql prints', () => {
    expect(elispRead('"one\\ntwo"')).toBe('one\ntwo');
    expect(elispRead('"one\\1two"')).toBe('one\u0001two');
    expect(elispRead('"one\\0012"')).toBe('one\u00012');
    expect(elispRead('"tab\\there"')).toBe('tab\there');
    expect(elispRead('("a\\nb" "c\\1")')).toEqual(['a\nb', 'c\u0001']);
    expect(elispRead('#("x\\ny" 0 3 (face bold))')).toBe('x\ny');
  });

  it('rejects an unterminated string', () => {
    expect(() => elispRead('"open')).toThrow();
  });

  it('reads integers, nil and symbols', () => {
    expect(elispRead('42')).toBe(42);
    expect(elispRead(7)).toBe(7);
    expect(elispRead('nil')).toBeNull();
    expect(elispRead(null)).toBeNull();
    expect(elispRead('id')).toBe('id');
  });

  it('reads lists and propertized strings', () => {
    expect(elispRead('("a" "b c")')).toEqual(['a', 'b c']);
    expect(elispRead('(#("Title" 0 5 (face bold)) "x")')).toEqual(['Title', 'x']);
    expect(elispRead('()')).toEqual([]);
  });

  it('reads dotted pairs', () => {
    expect(elispRead('(a . "b")')).toEqual([['a'], 'b']);
  });

  it('elispString rejects non-strings', () => {
    expect(() => elispString('12')).toThrow();
  });
});

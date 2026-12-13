import { describe, expect, it } from 'vitest';
import { elispRead, elispString } from './elisp';

describe('elispRead', () => {
  it('reads strings with escapes', () => {
    expect(elispRead('"plain"')).toBe('plain');
    expect(elispRead('"say \\"hi\\" \\\\ ok"')).toBe('say "hi" \\ ok');
    expect(elispRead('"line\\\nnext"')).toBe('linenext');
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

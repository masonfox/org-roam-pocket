/**
 * Minimal reader for the Emacs Lisp values emacsql stores in org-roam.db:
 * strings, integers, nil, symbols, lists (and dotted pairs), and propertized
 * strings `#("str" ...)`. Port of the spike's compare.py reader. Strings use
 * the Emacs Lisp reader's escapes: emacsql prints with print-escape-newlines
 * and print-escape-control-characters, so a stored value may hold `\n` or a
 * short octal escape such as `\1`.
 */
import { readElispString } from '@org-roam-pocket/org';

export type ElispValue = string | number | null | ElispValue[] | [ElispValue[], ElispValue];

export function elispRead(input: unknown): ElispValue {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number' || typeof input === 'bigint') return Number(input);
  const s = String(input);
  let pos = 0;

  const ws = () => {
    while (pos < s.length && ' \t\n'.includes(s[pos] as string)) pos++;
  };
  const expect = (cond: boolean) => {
    if (!cond) throw new Error(`elispRead: unexpected input at ${pos}`);
  };

  const read = (): ElispValue => {
    ws();
    expect(pos < s.length);
    const c = s[pos];
    if (c === '"') {
      const [value, end] = readElispString(s, pos);
      pos = end;
      return value;
    }
    if (c === '(') {
      pos++;
      const items: ElispValue[] = [];
      for (;;) {
        ws();
        expect(pos < s.length);
        if (s[pos] === ')') {
          pos++;
          return items;
        }
        if (s[pos] === '.' && ' \t\n'.includes(s[pos + 1] ?? '')) {
          pos++;
          const tail = read(); // dotted pair; not used for compared fields
          ws();
          pos++;
          return [items, tail];
        }
        items.push(read());
      }
    }
    if (c === '#' && s[pos + 1] === '(') {
      pos += 2;
      const val = read();
      let depth = 1;
      while (depth) {
        expect(pos < s.length);
        if (s[pos] === '(') depth++;
        else if (s[pos] === ')') depth--;
        else if (s[pos] === '"') {
          pos++;
          while (s[pos] !== '"') {
            expect(pos < s.length);
            pos += s[pos] === '\\' ? 2 : 1;
          }
        }
        pos++;
      }
      return val;
    }
    const start = pos;
    while (pos < s.length && !' \t\n()'.includes(s[pos] as string)) pos++;
    const tok = s.slice(start, pos);
    if (tok === 'nil') return null;
    return /^[-+]?\d+$/.test(tok) ? Number.parseInt(tok, 10) : tok;
  };

  return read();
}

export function elispString(input: unknown): string {
  const v = elispRead(input);
  if (typeof v !== 'string') throw new Error('elispString: not a string');
  return v;
}

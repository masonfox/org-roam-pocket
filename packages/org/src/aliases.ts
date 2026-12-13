import { pySplit } from './pycompat';

/**
 * Emacs `split-string-and-unquote`, used by org-roam for `ROAM_ALIASES`:
 *
 * ```elisp
 * (let ((i (string-search "\"" string)))
 *   (if (null i) (split-string string "\\s-+" t)
 *     (append (unless (eq i 0) (split-string (substring string 0 i) sep t))
 *             (let ((rfs (read-from-string string i)))
 *               (cons (car rfs) (split-string-and-unquote (substring string (cdr rfs))))))))
 * ```
 *
 * Only double quotes group words, and a quoted part is read as an Emacs Lisp
 * string literal (so `\"` and `\\` escape). Single quotes are ordinary
 * characters. Deliberate deviation from the spike's Python indexer, which used
 * `shlex` and so also treated single quotes as quotes; the conformance fixture
 * `constructs/headings.org` pins the Emacs behaviour.
 *
 * Untested (no fixture): string escapes other than `\"` and `\\`, and an
 * unterminated double quote (Emacs signals an error; this falls back to
 * whitespace splitting, as the spike did). Separators
 * are ASCII whitespace (space, tab, newline, return, form feed), the whitespace
 * syntax class of org-mode's syntax table for those characters.
 */
export function splitStringAndUnquote(s: string): string[] {
  try {
    return emacsSplitStringAndUnquote(s);
  } catch {
    return pySplit(s);
  }
}

const SEP_RE = /[ \t\n\r\f]+/u;

function splitString(s: string): string[] {
  return s.split(SEP_RE).filter((p) => p !== '');
}

function emacsSplitStringAndUnquote(s: string): string[] {
  const out: string[] = [];
  let rest = s;
  for (;;) {
    const i = rest.indexOf('"');
    if (i < 0) return [...out, ...splitString(rest)];
    if (i > 0) out.push(...splitString(rest.slice(0, i)));
    const [value, end] = readElispString(rest, i);
    out.push(value);
    rest = rest.slice(end);
  }
}

/**
 * Read an Emacs Lisp string literal starting at `s[start] === '"'`; return the
 * value and the index after the closing quote. Throws when unterminated.
 */
export function readElispString(s: string, start: number): [string, number] {
  let out = '';
  let i = start + 1;
  const simple: Record<string, string> = {
    n: '\n',
    t: '\t',
    r: '\r',
    f: '\f',
    v: '\v',
    a: '\x07',
    b: '\b',
    e: '\x1b',
    d: '\x7f',
    s: ' ',
  };
  while (i < s.length) {
    const c = s[i] as string;
    if (c === '"') return [out, i + 1];
    if (c !== '\\') {
      out += c;
      i++;
      continue;
    }
    i++;
    if (i >= s.length) break;
    const e = s[i] as string;
    if (e === '\n' || e === ' ') {
      i++; // escaped newline / space: ignored
    } else if (e in simple) {
      out += simple[e];
      i++;
    } else if (e === 'x') {
      const m = /^[0-9A-Fa-f]+/u.exec(s.slice(i + 1));
      if (!m) throw new Error('bad \\x escape');
      out += String.fromCodePoint(Number.parseInt(m[0], 16)); // `\ ` after it is skipped as an escape
      i += 1 + m[0].length;
    } else if (e === 'u' || e === 'U') {
      const n = e === 'u' ? 4 : 8;
      const hex = s.slice(i + 1, i + 1 + n);
      if (!new RegExp(`^[0-9A-Fa-f]{${n}}$`, 'u').test(hex)) throw new Error('bad \\u escape');
      out += String.fromCodePoint(Number.parseInt(hex, 16));
      i += 1 + n;
    } else if (/[0-7]/u.test(e)) {
      const m = /^[0-7]{1,3}/u.exec(s.slice(i)) as RegExpExecArray;
      out += String.fromCodePoint(Number.parseInt(m[0], 8));
      i += m[0].length;
    } else {
      out += e; // \" \\ and any other character stand for themselves
      i++;
    }
  }
  throw new Error('unterminated string');
}

import { describe, expect, it } from 'vitest';
import { tokenFor } from './engine';
import { highlight, runClass, type Run } from './highlight';
import { ALLOW_LIST, loaderFor, MAX_BYTES, MAX_LINES, withinCap } from './languages';

const text = (runs: Run[]): string => runs.map((r) => r.text).join('');
const tokensOf = (runs: Run[], token: Run['token']): string[] =>
  runs.filter((r) => r.token === token).map((r) => r.text);

const FIXTURES: Record<string, string> = {
  'emacs-lisp': ';; setup\n(defun greet (name)\n  "Say hi."\n  (message "Hello %s" name)\n  42)\n',
  sh: '# build\nif [ -f x ]; then\n  echo "ok" $HOME\nfi\n',
  python: '# c\ndef f(x):\n    return "a" + 3\n',
  javascript: 'const f = (a) => { return "s" + 1 }; // c\n',
  json: '{"a": [1, true, null, "s"]}\n',
  yaml: '# c\nname: "x"\ncount: 3\n',
  css: '/* c */\na { color: red; margin: 0 }\n',
  html: '<div class="a">hi</div>\n',
};

describe('allow-list', () => {
  it('covers the spec languages, minus SQL (dropped for the size budget)', () => {
    for (const lang of [
      'emacs-lisp',
      'elisp',
      'lisp',
      'scheme',
      'clojure',
      'sh',
      'bash',
      'zsh',
      'shell',
      'python',
      'js',
      'javascript',
      'ts',
      'typescript',
      'json',
      'yaml',
      'css',
      'html',
      'xml',
    ]) {
      expect(loaderFor(lang), lang).toBeTypeOf('function');
    }
    expect(loaderFor('sql')).toBeNull();
  });

  it('is case-insensitive and ignores unknown, empty and non-code languages', () => {
    expect(loaderFor('Emacs-Lisp')).toBe(loaderFor('elisp'));
    for (const lang of ['brainfuck', '', undefined, 'text', 'example', 'toString', '__proto__']) {
      expect(loaderFor(lang), String(lang)).toBeNull();
    }
  });

  it('every entry loads a parser with a token function', async () => {
    for (const [lang, load] of Object.entries(ALLOW_LIST)) {
      expect((await load()).token, lang).toBeTypeOf('function');
    }
  });
});

describe('tokenFor', () => {
  it('maps legacy-mode names onto the six tokens', () => {
    expect(tokenFor('keyword')).toBe('keyword');
    expect(tokenFor('string')).toBe('string');
    expect(tokenFor('string-2')).toBe('string');
    expect(tokenFor('number')).toBe('number');
    expect(tokenFor('atom')).toBe('number');
    expect(tokenFor('def')).toBe('function');
    expect(tokenFor('builtin')).toBe('function');
    expect(tokenFor('variableName.function')).toBe('function');
    expect(tokenFor('typeName')).toBe('type');
    expect(tokenFor('comment')).toBe('comment');
  });

  it('leaves everything else in ink', () => {
    expect(tokenFor(null)).toBeNull();
    expect(tokenFor('')).toBeNull();
    expect(tokenFor('variableName')).toBeNull();
    expect(tokenFor('operator')).toBeNull();
    expect(tokenFor('bracket')).toBeNull();
    expect(tokenFor('constructor')).toBeNull();
  });
});

describe('highlight', () => {
  it('colors an emacs-lisp block: comment, keyword, string, number', async () => {
    const runs = (await highlight(FIXTURES['emacs-lisp']!, 'emacs-lisp'))!;
    expect(tokensOf(runs, 'comment')).toEqual([';; setup']);
    expect(tokensOf(runs, 'keyword')).toContain('defun');
    expect(tokensOf(runs, 'string')).toEqual(['"Say hi."', '"Hello %s"']);
    expect(tokensOf(runs, 'number')).toEqual(['42']);
  });

  it('colors shell and python', async () => {
    const sh = (await highlight(FIXTURES['sh']!, 'sh'))!;
    expect(tokensOf(sh, 'comment')).toEqual(['# build']);
    expect(tokensOf(sh, 'keyword')).toEqual(expect.arrayContaining(['if', 'then', 'fi']));
    expect(tokensOf(sh, 'string')).toEqual(['"ok"']);
    const py = (await highlight(FIXTURES['python']!, 'python'))!;
    expect(tokensOf(py, 'keyword')).toEqual(expect.arrayContaining(['def', 'return']));
    expect(tokensOf(py, 'string')).toEqual(['"a"']);
    expect(tokensOf(py, 'number')).toEqual(['3']);
  });

  it('never changes the text, for every allow-listed language', async () => {
    for (const [lang, code] of Object.entries(FIXTURES)) {
      const runs = (await highlight(code, lang))!;
      expect(runs, lang).not.toBeNull();
      expect(text(runs), lang).toBe(code);
    }
  });

  it('keeps tabs, blank lines, CRLF-free odd spacing and trailing newlines', async () => {
    const code = '(a\t b)\n\n\n   (c)  \n';
    expect(text((await highlight(code, 'lisp'))!)).toBe(code);
  });

  it('merges adjacent runs of one token', async () => {
    const runs = (await highlight(FIXTURES['emacs-lisp']!, 'elisp'))!;
    runs
      .slice(1)
      .forEach((r, i) => expect(r.token === runs[i]!.token && r.token !== null).toBe(false));
  });

  it('returns null (plain ink) for unknown, example, text, empty-language and empty code', async () => {
    expect(await highlight('++++[>++<-]', 'brainfuck')).toBeNull();
    expect(await highlight('x', 'example')).toBeNull();
    expect(await highlight('x', 'text')).toBeNull();
    expect(await highlight('(a)', undefined)).toBeNull();
    expect(await highlight('(a)', '')).toBeNull();
    expect(await highlight('', 'elisp')).toBeNull();
  });

  it('returns null for a block over the size cap, without running the loader', async () => {
    const original = ALLOW_LIST['python']!;
    let loaded = 0;
    (ALLOW_LIST as Record<string, unknown>)['python'] = () => {
      loaded++;
      return original();
    };
    try {
      const tooLong = Array.from({ length: MAX_LINES + 1 }, () => 'x = 1').join('\n');
      expect(await highlight(tooLong, 'python')).toBeNull();
      const tooBig = '#' + 'a'.repeat(MAX_BYTES);
      expect(await highlight(tooBig, 'python')).toBeNull();
      expect(loaded).toBe(0);
      const atCap = Array.from({ length: MAX_LINES }, () => 'x = 1').join('\n');
      expect(await highlight(atCap, 'python')).not.toBeNull();
    } finally {
      (ALLOW_LIST as Record<string, unknown>)['python'] = original;
    }
  });

  it('counts the cap in bytes and lines', () => {
    expect(withinCap('a\n'.repeat(MAX_LINES - 1))).toBe(true);
    expect(withinCap('a\n'.repeat(MAX_LINES + 1))).toBe(false);
    expect(withinCap('é'.repeat(MAX_BYTES / 2))).toBe(true);
    expect(withinCap('é'.repeat(MAX_BYTES / 2 + 1))).toBe(false);
  });

  it('falls back to plain ink when the loader fails or the parser throws', async () => {
    const original = ALLOW_LIST['python']!;
    try {
      (ALLOW_LIST as Record<string, unknown>)['python'] = () =>
        Promise.reject(new Error('offline'));
      expect(await highlight('x = 1', 'python')).toBeNull();
      (ALLOW_LIST as Record<string, unknown>)['python'] = () =>
        Promise.resolve({
          token() {
            throw new Error('boom');
          },
        });
      expect(await highlight('x = 1', 'python')).toBeNull();
    } finally {
      (ALLOW_LIST as Record<string, unknown>)['python'] = original;
    }
  });

  it('survives a parser that does not advance', async () => {
    const original = ALLOW_LIST['python']!;
    try {
      (ALLOW_LIST as Record<string, unknown>)['python'] = () =>
        Promise.resolve({ token: () => 'keyword' });
      const runs = (await highlight('abc', 'python'))!;
      expect(text(runs)).toBe('abc');
    } finally {
      (ALLOW_LIST as Record<string, unknown>)['python'] = original;
    }
  });
});

describe('runClass', () => {
  it('maps each token to its text-syn utility; comments are italic; ink has none', () => {
    expect(runClass('keyword')).toBe('text-syn-keyword');
    expect(runClass('string')).toBe('text-syn-string');
    expect(runClass('function')).toBe('text-syn-function');
    expect(runClass('number')).toBe('text-syn-number');
    expect(runClass('type')).toBe('text-syn-type');
    expect(runClass('comment')).toBe('text-syn-comment italic');
    expect(runClass(null)).toBeUndefined();
  });
});

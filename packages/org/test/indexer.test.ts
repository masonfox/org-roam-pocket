// One test group per rule in the note-index spec. IDs are short synthetic
// strings (the indexer does not require UUIDs), so no UUID-shaped strings live
// outside fixtures/.
import { describe, expect, it } from 'vitest';
import { indexCorpus, indexFile, parseHeading, toRoamIndex, type RoamNode } from '../src/index';

const org = (...lines: string[]) => lines.join('\n') + '\n';
const nodes = (text: string, file = 'n.org') => indexFile(text, file).nodes;
const links = (text: string, file = 'n.org') =>
  indexFile(text, file).links.map(({ source, dest, type }) => ({ source, dest, type }));
const byId = (ns: RoamNode[], id: string) => ns.find((n) => n.id === id);

describe('file nodes and heading nodes', () => {
  it('creates a file node from a top drawer with an ID and a title', () => {
    expect(nodes(org(':PROPERTIES:', ':ID:       f1', ':END:', '#+title: Sample Note'))).toEqual([
      { id: 'f1', title: 'Sample Note', aliases: [], file: 'n.org', level: 0, olp: null, tags: [] },
    ]);
  });

  it('allows blank and comment lines before the file drawer', () => {
    expect(nodes(org('', '# a comment', ':PROPERTIES:', ':ID: f1', ':END:'))).toHaveLength(1);
  });

  it('creates no file node when the drawer follows a #+title line', () => {
    expect(nodes(org('#+title: Late drawer', ':PROPERTIES:', ':ID: f1', ':END:'))).toEqual([]);
  });

  it('creates no node for an empty :ID:', () => {
    expect(nodes(org(':PROPERTIES:', ':ID:', ':END:', '#+title: x'))).toEqual([]);
  });

  it('creates heading nodes, with planning lines allowed before the drawer', () => {
    const ns = nodes(
      org(
        '* First',
        ':PROPERTIES:',
        ':ID: h1',
        ':END:',
        '** TODO Second',
        'SCHEDULED: <2026-12-14 Mon>',
        ':PROPERTIES:',
        ':ID: h2',
        ':END:',
      ),
    );
    expect(ns.map((n) => [n.id, n.level, n.title, n.olp])).toEqual([
      ['h1', 1, 'First', null],
      ['h2', 2, 'Second', ['First']],
    ]);
  });

  it('drops a heading with an ID but an empty title, and the links under it', () => {
    const text = org(
      ':PROPERTIES:',
      ':ID: f1',
      ':END:',
      '* ',
      ':PROPERTIES:',
      ':ID: h1',
      ':END:',
      'see [[id:x1]]',
    );
    expect(nodes(text).map((n) => n.id)).toEqual(['f1']);
    expect(links(text)).toEqual([]);
  });

  it('treats an unterminated drawer as no drawer', () => {
    expect(nodes(org(':PROPERTIES:', ':ID: f1'))).toEqual([]);
  });

  it('rejects a drawer at its first non-property line (heading, blank line or prose)', () => {
    const head = [':PROPERTIES:', ':ID: f1', ':END:'];
    const cutOff = org(
      ...head,
      '* Damaged',
      ':PROPERTIES:',
      ':ID: h1',
      'body [[id:x1]]',
      '* Valid',
      ':PROPERTIES:',
      ':ID: h2',
      ':END:',
    );
    expect(nodes(cutOff).map((n) => [n.id, n.title])).toEqual([
      ['f1', ''],
      ['h2', 'Valid'],
    ]);
    expect(links(cutOff)).toEqual([{ source: 'f1', dest: 'x1', type: 'id' }]);
    for (const [bad, dests] of [
      ['', ['x2']],
      ['prose [[id:x1]]', ['x1', 'x2']],
    ] as const) {
      const text = org(...head, '* H', ':PROPERTIES:', ':ID: h1', bad, ':END:', 'after [[id:x2]]');
      expect(nodes(text).map((n) => n.id)).toEqual(['f1']);
      expect(links(text)).toEqual(dests.map((dest) => ({ source: 'f1', dest, type: 'id' })));
    }
  });
});

describe('property drawer whitespace follows the Org syntax table', () => {
  const head = [':PROPERTIES:', ':ID: f1', ':END:'];
  const drawer = (...lines: string[]) => nodes(org(...head, '* H', ...lines)).map((n) => n.id);

  it('accepts property names holding characters that are not Org whitespace', () => {
    for (const ch of ['\u000b', '\u001c', '\u0085', ' ', ' ']) {
      expect(drawer(':PROPERTIES:', ':ID: h1', `:a${ch}b: v`, ':END:')).toEqual(['f1', 'h1']);
    }
  });

  it('rejects names holding Org whitespace, and padding other than spaces and tabs', () => {
    expect(drawer(':PROPERTIES:', ':ID: h1', ':a​b: v', ':END:')).toEqual(['f1']);
    expect(drawer(':PROPERTIES:', ':ID: h1', ':END:\u000b')).toEqual(['f1']);
    expect(drawer(':PROPERTIES:　', ':ID: h1', ':END:')).toEqual(['f1']);
    expect(drawer(' :PROPERTIES:\t', ':ID: h1', '\t:END: ')).toEqual(['f1', 'h1']);
  });
});

describe('titles follow org-roam rules', () => {
  it('joins multiple #+title lines with a space', () => {
    expect(
      nodes(
        org(':PROPERTIES:', ':ID: f1', ':END:', '#+title: First half', '#+TITLE: second half'),
      )[0]?.title,
    ).toBe('First half second half');
  });

  it('gives a file without #+title an empty title', () => {
    expect(nodes(org(':PROPERTIES:', ':ID: f1', ':END:', 'body'))[0]?.title).toBe('');
  });

  it('shows links in titles by their description', () => {
    expect(
      nodes(
        org(
          ':PROPERTIES:',
          ':ID: f1',
          ':END:',
          '#+title: A [[https://example.com][link]] and [[id:x]]',
        ),
      )[0]?.title,
    ).toBe('A link and id:x');
  });

  it('drops TODO keyword, priority and tags from heading titles', () => {
    expect(parseHeading('TODO [#A] Draft the plan :work:')).toEqual({
      title: 'Draft the plan',
      tags: ['work'],
    });
    expect(parseHeading('DONE Finished')).toEqual({ title: 'Finished', tags: [] });
    expect(parseHeading('[X] Checked')).toEqual({ title: 'Checked', tags: [] });
    expect(parseHeading('[#B] Priority only')).toEqual({ title: 'Priority only', tags: [] });
    expect(parseHeading('TODO')).toEqual({ title: '', tags: [] });
  });

  it('keeps COMMENT in heading titles', () => {
    expect(parseHeading('COMMENT Commented heading')).toEqual({
      title: 'COMMENT Commented heading',
      tags: [],
    });
  });

  it('only strips Doom TODO keywords', () => {
    expect(parseHeading('LATER Not a keyword').title).toBe('LATER Not a keyword');
  });
});

describe('exclusion rules', () => {
  it('excludes a file node carrying ROAM_EXCLUDE (heading nodes inside are still indexed, as org-roam does)', () => {
    const text = org(
      ':PROPERTIES:',
      ':ID: f1',
      ':ROAM_EXCLUDE: t',
      ':END:',
      'dropped [[id:x1]]',
      '* Inner',
      ':PROPERTIES:',
      ':ID: h1',
      ':END:',
      'kept [[id:x2]]',
    );
    expect(nodes(text).map((n) => n.id)).toEqual(['h1']);
    expect(links(text)).toEqual([{ source: 'h1', dest: 'x2', type: 'id' }]);
  });

  it('excludes a heading carrying ROAM_EXCLUDE; its links fall back to the enclosing node', () => {
    const text = org(
      ':PROPERTIES:',
      ':ID: f1',
      ':END:',
      '* Skip',
      ':PROPERTIES:',
      ':ID: h1',
      ':ROAM_EXCLUDE: t',
      ':END:',
      '[[id:x1]]',
    );
    expect(nodes(text).map((n) => n.id)).toEqual(['f1']);
    expect(links(text)).toEqual([{ source: 'f1', dest: 'x1', type: 'id' }]);
  });
});

describe('tags and inheritance', () => {
  const text = org(
    ':PROPERTIES:',
    ':ID: f1',
    ':END:',
    '#+filetags: :person:crypt:',
    '* Parent :p:crypt:',
    '** Child :c:',
    ':PROPERTIES:',
    ':ID: h1',
    ':END:',
  );

  it('gives file nodes only their file tags', () => {
    expect(byId(nodes(text), 'f1')?.tags).toEqual(['person', 'crypt']);
  });

  it('lets heading nodes inherit file and ancestor tags except crypt', () => {
    expect(byId(nodes(text), 'h1')?.tags).toEqual(['person', 'p', 'c']);
  });

  it('keeps a heading node’s own crypt tag', () => {
    expect(nodes(org('* Own :crypt:', ':PROPERTIES:', ':ID: h1', ':END:'))[0]?.tags).toEqual([
      'crypt',
    ]);
  });

  it('accumulates several #+filetags lines', () => {
    expect(
      nodes(org(':PROPERTIES:', ':ID: f1', ':END:', '#+filetags: :a:', '#+filetags: :b:'))[0]?.tags,
    ).toEqual(['a', 'b']);
  });
});

describe('aliases', () => {
  it('reads quoted multi-word aliases', () => {
    expect(
      nodes(org(':PROPERTIES:', ':ID: f1', ':ROAM_ALIASES: "Sample Alias" short', ':END:'))[0]
        ?.aliases,
    ).toEqual(['Sample Alias', 'short']);
  });

  it('appends values from a ROAM_ALIASES+ property', () => {
    expect(
      nodes(org(':PROPERTIES:', ':ID: f1', ':ROAM_ALIASES: one', ':ROAM_ALIASES+: two', ':END:'))[0]
        ?.aliases,
    ).toEqual(['one', 'two']);
  });

  it('groups only double-quoted words, reading them as Emacs Lisp strings', () => {
    const aliases = (v: string) =>
      nodes(org(':PROPERTIES:', ':ID: f1', `:ROAM_ALIASES: ${v}`, ':END:'))[0]?.aliases;
    expect(aliases("'Single quoted' plain")).toEqual(["'Single", "quoted'", 'plain']);
    expect(aliases('before"Mid Quote"after tail')).toEqual([
      'before',
      'Mid Quote',
      'after',
      'tail',
    ]);
    expect(aliases('"Esc \\"q\\" \\\\ x" "tab\\there" "\\x41\\101"')).toEqual([
      'Esc "q" \\ x',
      'tab\there',
      'AA',
    ]);
    expect(aliases('"" empty')).toEqual(['', 'empty']);
  });

  it('falls back to whitespace splitting on an unbalanced quote', () => {
    expect(
      nodes(org(':PROPERTIES:', ':ID: f1', ':ROAM_ALIASES: "open alias', ':END:'))[0]?.aliases,
    ).toEqual(['"open', 'alias']);
  });
});

describe('link extraction', () => {
  const head = [':PROPERTIES:', ':ID: f1', ':END:'];
  const one = (line: string) => links(org(...head, line));

  it('extracts id, https, roam, file, mailto, fuzzy and custom-id links', () => {
    expect(
      one(
        '[[id:x1][d]] [[https://example.com][e]] [[roam:Some Title]] [[file:a.org]] mailto:a@example.com [[*Heading]] [[#cid]]',
      ),
    ).toEqual([
      { source: 'f1', dest: 'x1', type: 'id' },
      { source: 'f1', dest: '//example.com', type: 'https' },
      { source: 'f1', dest: 'Some Title', type: 'roam' },
      { source: 'f1', dest: 'a.org', type: 'file' },
      { source: 'f1', dest: 'a@example.com', type: 'mailto' },
      { source: 'f1', dest: '*Heading', type: 'fuzzy' },
      { source: 'f1', dest: 'cid', type: 'custom-id' },
    ]);
  });

  it('records a link to an unknown scheme as fuzzy', () => {
    expect(one('[[foo:bar]]')).toEqual([{ source: 'f1', dest: 'foo:bar', type: 'fuzzy' }]);
  });

  it('handles plain and angle URLs, dropping trailing punctuation', () => {
    expect(one('see https://example.com/path. and <https://example.com/angle>')).toEqual([
      { source: 'f1', dest: '//example.com/path', type: 'https' },
      { source: 'f1', dest: '//example.com/angle', type: 'https' },
    ]);
  });

  it('expands link abbreviations before typing them', () => {
    expect(one('[[github:org-roam/org-roam]] [[wikipedia:Page]]')).toEqual([
      { source: 'f1', dest: '//github.com/org-roam/org-roam', type: 'https' },
      { source: 'f1', dest: '//en.wikipedia.org/wiki/Page', type: 'https' },
    ]);
  });

  it('types relative paths as file and strips ::search options', () => {
    expect(one('[[./sub/a.org]] [[file:b.org::12]] [[id:x1::*Heading]]')).toEqual([
      { source: 'f1', dest: './sub/a.org', type: 'file' },
      { source: 'f1', dest: 'b.org', type: 'file' },
      { source: 'f1', dest: 'x1', type: 'id' },
    ]);
  });

  it('extracts links from property drawers and #+parent, but not ROAM_REFS or #+transclude', () => {
    const text = org(
      ':PROPERTIES:',
      ':ID: f1',
      ':ROAM_REFS: https://refs.example.com',
      ':EXTRA: [[id:x1]]',
      ':END:',
      '#+parent: [[id:x2][P]]',
      '#+transclude: [[id:x3]]',
    );
    expect(links(text).map((l) => l.dest)).toEqual(['x1', 'x2']);
  });

  it('skips links in verbatim, code, comments and fixed-width lines', () => {
    expect(one('=[[id:x1]]= and ~https://code.example.com~')).toEqual([]);
    expect(one('# comment [[id:x1]]')).toEqual([]);
    expect(one(': fixed width [[id:x1]]')).toEqual([]);
  });

  it('skips links in source, example, export and comment blocks', () => {
    for (const kind of ['src elisp', 'example', 'export html', 'comment']) {
      const name = kind.split(' ')[0] as string;
      expect(links(org(...head, `#+begin_${kind}`, '[[id:x1]]', `#+end_${name}`))).toEqual([]);
    }
    expect(
      links(org(...head, '#+BEGIN_SRC', '[[id:x1]]', '#+END_SRC', '[[id:x2]]')).map((l) => l.dest),
    ).toEqual(['x2']);
  });

  it('records links inside a quote block with the enclosing node as source', () => {
    expect(links(org(...head, '#+begin_quote', 'Quoted [[id:x1][q]]', '#+end_quote'))).toEqual([
      { source: 'f1', dest: 'x1', type: 'id' },
    ]);
  });

  it('stores file+sys and file+emacs links as file in every link form', () => {
    expect(
      one(
        '[[file+sys:a.txt]] [[file+emacs:b.org::*H][d]] <file+sys:c.txt> <file+emacs:d.org> file+sys:e.txt file+emacs:f.org [[file+other:g.txt]]',
      ),
    ).toEqual([
      ...['a.txt', 'b.org', 'c.txt', 'd.org', 'e.txt', 'f.org'].map((dest) => ({
        source: 'f1',
        dest,
        type: 'file',
      })),
      { source: 'f1', dest: 'file+other:g.txt', type: 'fuzzy' },
    ]);
  });

  it('parses elements inside a quote: nested raw blocks and comments hide links', () => {
    const text = org(
      ...head,
      '#+begin_quote',
      'kept [[id:x1]]',
      '#+begin_src emacs-lisp',
      '[[id:x2]]',
      '#+end_src',
      '# comment [[id:x3]]',
      '#+end_quote',
    );
    expect(links(text).map((l) => l.dest)).toEqual(['x1']);
  });

  it('parses only objects inside a verse block', () => {
    const text = org(
      ...head,
      '#+begin_verse',
      '#+begin_src',
      '[[id:x1]]',
      '#+end_src',
      '#+end_verse',
    );
    expect(links(text).map((l) => l.dest)).toEqual(['x1']);
  });

  it('closes a block only at a whole-line closer, matched case-insensitively', () => {
    const text = org(
      ...head,
      '#+BEGIN_EXAMPLE',
      '[[id:x1]]',
      '#+End_Example',
      '#+begin_src',
      '#+end_src then prose [[id:x2]]',
      '[[id:x3]]',
      '#+end_src',
      '[[id:x4]]',
    );
    expect(links(text).map((l) => l.dest)).toEqual(['x4']);
  });

  it('treats an opener without a closer in its section or parent as a paragraph', () => {
    const unmatched = org(
      ...head,
      '#+begin_src [[id:x1]]',
      '[[id:x2]]',
      '* Later',
      ':PROPERTIES:',
      ':ID: h1',
      ':END:',
      '[[id:x3]]',
    );
    expect(nodes(unmatched).map((n) => n.id)).toEqual(['f1', 'h1']);
    expect(links(unmatched)).toEqual([
      { source: 'f1', dest: 'x1', type: 'id' },
      { source: 'f1', dest: 'x2', type: 'id' },
      { source: 'h1', dest: 'x3', type: 'id' },
    ]);
    // The closer after the heading is in another section.
    const split = org(...head, '#+begin_src', '[[id:x1]]', '* H', '[[id:x2]]', '#+end_src');
    expect(links(split).map((l) => l.dest)).toEqual(['x1', 'x2']);
    // The closer after #+end_quote is outside the quote.
    const outside = org(
      ...head,
      '#+begin_quote',
      '#+begin_src',
      '[[id:x1]]',
      '#+end_quote',
      '[[id:x2]]',
      '#+end_src',
    );
    expect(links(outside).map((l) => l.dest)).toEqual(['x1', 'x2']);
  });

  it('bounds a nested block by its immediate drawer or dynamic block', () => {
    for (const [open, close] of [
      [':LOGBOOK:', ':END:'],
      ['#+begin: clocktable', '#+end:'],
    ]) {
      const outside = org(
        ...head,
        '#+begin_quote',
        open as string,
        '#+begin_src text',
        '[[id:x1]]',
        close as string,
        '[[id:x2]]',
        '#+end_src',
        '#+end_quote',
      );
      expect(links(outside).map((l) => l.dest)).toEqual(['x1', 'x2']);
      const inside = org(
        ...head,
        open as string,
        '#+begin_src',
        '[[id:x1]]',
        '#+end_src',
        '[[id:x2]]',
        close as string,
      );
      expect(links(inside).map((l) => l.dest)).toEqual(['x2']);
    }
    // A dynamic block's opening line is not a keyword: its links are dropped.
    expect(links(org(...head, '#+begin: clocktable [[id:x1]]', '#+end:'))).toEqual([]);
  });

  it('matches drawer names with Org word syntax', () => {
    const nested = (name: string) =>
      links(org(...head, `:${name}:`, '#+begin_src text', '[[id:x1]]', ':END:', '#+end_src')).map(
        (l) => l.dest,
      );
    // A drawer bounds the source block, whose opener is then paragraph text.
    for (const name of ['é', 'a$b', "a'b", 'a%b', 'LOG-book_2', 'été'])
      expect(nested(name)).toEqual(['x1']);
    // Not word syntax (U+02C7 and U+AADB are letters): no drawer, the block closes.
    for (const name of ['aˇb', 'aꫛb', 'a+b', 'a.b']) expect(nested(name)).toEqual([]);
  });

  it('starts a dynamic-block name at a character that is not Org whitespace', () => {
    const opener = (ch: string) =>
      links(org(...head, `#+begin:${ch} [[id:x1]]`, '#+end:')).map((l) => l.dest);
    // Org whitespace: no name, so the line is a keyword and its link is kept.
    for (const ch of ['​', '　', ' ']) expect(opener(ch)).toEqual(['x1']);
    // Not Org whitespace: a dynamic block, whose opener's link is dropped.
    for (const ch of ['\u000b', ' ', '\u0085', ' ']) expect(opener(ch)).toEqual([]);
  });

  it('treats a dynamic-block opener without a closer as paragraph text', () => {
    const text = org(...head, '', '#+begin: clocktable =[[id:x1]]= [[id:x2]]', '* H', '#+end:');
    expect(links(text).map((l) => l.dest)).toEqual(['x2']);
  });

  it('needs a space after the stars for a heading: a bare * or *<TAB> line is text', () => {
    for (const stars of ['*', '*\ttext']) {
      const inBlock = org(
        ...head,
        '#+begin_src text',
        stars,
        '[[id:x1]]',
        '#+end_src',
        '[[id:x2]]',
      );
      expect(links(inBlock)).toEqual([{ source: 'f1', dest: 'x2', type: 'id' }]);
      const outside = org(
        ...head,
        '* H',
        ':PROPERTIES:',
        ':ID: h1',
        ':END:',
        stars,
        ':PROPERTIES:',
        ':ID: h2',
        ':END:',
        '[[id:x1]]',
      );
      expect(nodes(outside).map((n) => n.id)).toEqual(['f1', 'h1']);
      expect(links(outside)).toEqual([{ source: 'h1', dest: 'x1', type: 'id' }]);
    }
    expect(nodes(org(...head, '* ', ':PROPERTIES:', ':ID: h1', ':END:'))).toHaveLength(1);
  });

  it('attributes links to the nearest enclosing node', () => {
    const text = org(
      ...head,
      '* Node',
      ':PROPERTIES:',
      ':ID: h1',
      ':END:',
      '** Plain child',
      '[[id:x1]]',
      '* Plain top',
      '[[id:x2]]',
    );
    expect(links(text)).toEqual([
      { source: 'h1', dest: 'x1', type: 'id' },
      { source: 'f1', dest: 'x2', type: 'id' },
    ]);
  });

  it('drops links in a file without a node', () => {
    expect(links(org('#+title: No node', '[[id:x1]]'))).toEqual([]);
  });

  it('treats CRLF and lone CR as line ends', () => {
    expect(nodes(':PROPERTIES:\r\n:ID: f1\r\n:END:\r#+title: T\r\n')[0]?.title).toBe('T');
  });
});

describe('corpus', () => {
  it('sorts nodes by id and links by source, dest, type', () => {
    const idx = indexCorpus([
      { path: 'b.org', text: org(':PROPERTIES:', ':ID: b', ':END:', '[[id:z]] [[id:a]]') },
      { path: 'a.org', text: org(':PROPERTIES:', ':ID: a', ':END:', '[[id:b]]') },
    ]);
    const roam = toRoamIndex(idx);
    expect(roam.nodes.map((n) => n.id)).toEqual(['a', 'b']);
    expect(roam.links.map((l) => `${l.source}>${l.dest}`)).toEqual(['a>b', 'b>a', 'b>z']);
  });
});

describe('link offsets', () => {
  it('keeps UTF-16 offsets after a verbatim span with an astral character', () => {
    const line = 'a ~\u{1F600}~ [[id:t1][Target]] b';
    const [l] = indexFile(org(':PROPERTIES:', ':ID: f1', ':END:', line), 'n.org').links;
    expect(l?.start).toBe(line.indexOf('[['));
    expect(line.slice(l!.start, l!.end)).toBe('[[id:t1][Target]]');
  });
});

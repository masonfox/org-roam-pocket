/**
 * Task 4.1: the org-to-view parser. One test per construct in the read-view
 * spec ("Rendered org body", "Links in the body"), the literal fallback, and
 * two invariants over every fixture note: every source line is accounted for by
 * a top-level or hidden range, and every inline run round-trips to its source
 * text. Nested content is checked by explicit source-to-output tests.
 */
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  foldChar,
  foldKey,
  foldMemoSize,
  formatCreated,
  inlineSource,
  inlineText,
  mocEntries,
  outlineOf,
  parseInline,
  parseOrgDocument,
  splitHeading,
  type Block,
  type Inline,
  type OrgDoc,
} from '../src/index';
import { readCorpus } from './corpus';

const EDGE = fileURLToPath(new URL('../../../fixtures/edge-notes/', import.meta.url));
const READ = fileURLToPath(new URL('../../../fixtures/read-view/', import.meta.url));

const ofType = <T extends Block['t']>(doc: OrgDoc, t: T) =>
  doc.blocks.filter((b): b is Extract<Block, { t: T }> => b.t === t);
const one = <T extends Block['t']>(text: string, t: T) => {
  const found = ofType(parseOrgDocument(text), t);
  expect(found).toHaveLength(1);
  return found[0]!;
};
const link = (n: Inline | undefined) => {
  expect(n?.t).toBe('link');
  return n as Extract<Inline, { t: 'link' }>;
};

describe('headings', () => {
  it('splits keyword, priority, title and tags (spec: TODO heading with a tag)', () => {
    const doc = parseOrgDocument('** TODO Pull quotes :quotes:\nSCHEDULED: <2026-12-14 Mon>\n');
    const [h, p] = doc.blocks;
    expect(h).toMatchObject({
      t: 'heading',
      level: 2,
      keyword: 'TODO',
      priority: null,
      text: 'Pull quotes',
      tags: ['quotes'],
    });
    expect(p).toMatchObject({ t: 'planning', items: [{ keyword: 'SCHEDULED' }] });
    const ts = (p as Extract<Block, { t: 'planning' }>).items[0]!.ts[0];
    expect(ts).toEqual({ t: 'timestamp', active: true, v: '<2026-12-14 Mon>' });
  });

  it('reads DONE, priority cookies and COMMENT; a heading that is only tags', () => {
    expect(splitHeading('DONE [#A] Ship it :a:b:')).toEqual({
      keyword: 'DONE',
      priority: 'A',
      title: 'Ship it',
      tags: ['a', 'b'],
    });
    expect(splitHeading('COMMENT Hidden in export')).toMatchObject({
      keyword: null,
      title: 'COMMENT Hidden in export',
    });
    expect(splitHeading(':only:tags:')).toMatchObject({ title: '', tags: ['only', 'tags'] });
    // A lowercase "todo" is a word, not a keyword.
    expect(splitHeading('todo later')).toMatchObject({ keyword: null, title: 'todo later' });
  });

  it('hides a heading property drawer but keeps its ID for anchors; outline lists headings', () => {
    const doc = parseOrgDocument('* One\n:PROPERTIES:\n:ID: x-1\n:END:\ntext\n** Two\n* One\n');
    const outline = outlineOf(doc);
    expect(outline.map((h) => [h.level, h.text, h.anchor])).toEqual([
      [1, 'One', 'h-one'],
      [2, 'Two', 'h-two'],
      [1, 'One', 'h-one-2'],
    ]);
    expect(outline[0]!.id).toBe('x-1');
    expect(doc.hidden).toEqual([{ reason: 'properties', from: 1, to: 4 }]);
    expect(JSON.stringify(doc.blocks)).not.toContain(':ID:');
  });

  it('gives every heading a unique anchor, even against suffixed titles', () => {
    const doc = parseOrgDocument('* Topic\n* Topic\n* Topic-2\n* Topic\n');
    const anchors = outlineOf(doc).map((h) => h.anchor);
    expect(anchors).toEqual(['h-topic', 'h-topic-2', 'h-topic-2-2', 'h-topic-3']);
    expect(new Set(anchors).size).toBe(anchors.length);
  });

  it('a bare star or star-tab line is not a heading', () => {
    const doc = parseOrgDocument('*\n*\tx\n');
    expect(ofType(doc, 'heading')).toHaveLength(0);
  });
});

describe('file header', () => {
  it('lifts title, created, filetags and parent out of the body and hides the ID drawer', () => {
    const doc = parseOrgDocument(
      [
        ':PROPERTIES:',
        ':ID:       sample-id',
        ':ROAM_ALIASES: "Two Words" one',
        ':END:',
        '#+title: First',
        '#+TITLE: second',
        '#+created: [2026-12-13 Sun]',
        '#+filetags: :person:x:',
        '#+parent: [[id:moc-id][A Map]]',
        '#+source: https://example.test/x',
        '',
        'Body.',
      ].join('\n'),
    );
    expect(doc.title).toBe('First second');
    expect(doc.created).toBe('[2026-12-13 Sun]');
    expect(doc.fileTags).toEqual(['person', 'x']);
    expect(link(doc.parent?.[0]).target).toBe('moc-id');
    expect(doc.fileProps.get('ID')).toBe('sample-id');
    expect(doc.blocks.map((b) => b.t)).toEqual(['paragraph']);
    expect(JSON.stringify(doc.blocks)).not.toContain('sample-id');
    expect(JSON.stringify(doc.blocks)).not.toContain('example.test');
  });

  it('hides every other #+keyword line from the body, empty or filled', () => {
    const doc = parseOrgDocument(
      [
        '#+title: T',
        '#+source:',
        '#+source: https://example.test/x',
        '#+startup: overview',
        '#+roam_tags: alpha beta',
        '',
        'Body.',
        '',
        '* H',
        '#+roam_key: late',
        'More.',
      ].join('\n'),
    );
    expect(doc.title).toBe('T');
    expect(doc.blocks.map((b) => b.t)).toEqual(['paragraph', 'heading', 'paragraph']);
    expect(JSON.stringify(doc.blocks)).not.toMatch(/source|startup|roam_|example\.test|alpha/u);
    expect(doc.hidden.filter((h) => h.reason === 'keyword').map((h) => doc.lines[h.from])).toEqual([
      '#+source:',
      '#+source: https://example.test/x',
      '#+startup: overview',
      '#+roam_tags: alpha beta',
      '#+roam_key: late',
    ]);
    // The source text is untouched, so the editor still shows every line.
    expect(doc.lines).toContain('#+source:');
  });

  it('hides a header keyword after the first heading too, without lifting it', () => {
    const doc = parseOrgDocument('* H\n#+title: late\n');
    expect(doc.title).toBe('');
    expect(ofType(doc, 'keyword')).toHaveLength(0);
    expect(doc.hidden).toMatchObject([{ reason: 'keyword', from: 1, to: 2 }]);
  });

  it('keeps #+transclude lines in the body, in any case, while hiding the rest', () => {
    const doc = parseOrgDocument(
      [
        '#+source: https://example.test/x',
        '#+startup: overview',
        '#+roam_tags: alpha',
        '#+caption: Cap',
        '#+name: ex',
        '#+transclude: [[id:first-id][First]]',
        '',
        '* H',
        '#+TRANSCLUDE: [[id:second-id][Second]]',
      ].join('\n'),
    );
    const shown = ofType(doc, 'keyword');
    expect(shown.map((b) => b.key)).toEqual(['transclude', 'TRANSCLUDE']);
    expect(shown.map((b) => link(b.value[0]).target)).toEqual(['first-id', 'second-id']);
    expect(doc.hidden.map((h) => doc.lines[h.from])).toEqual([
      '#+source: https://example.test/x',
      '#+startup: overview',
      '#+roam_tags: alpha',
      '#+caption: Cap',
      '#+name: ex',
    ]);
  });

  it('keeps block delimiters and #+name/#+caption lines out of the keyword rule', () => {
    const doc = parseOrgDocument('#+name: ex\n#+caption: Cap\n#+begin_example\nx\n#+end_example\n');
    expect(doc.blocks.map((b) => b.t)).toEqual(['example']);
    expect(doc.hidden.map((h) => h.reason)).toEqual(['keyword', 'keyword']);
  });

  it('formats #+created as a short date and leaves other text alone', () => {
    expect(formatCreated('[2026-12-13 Sun]')).toBe('Dec 13, 2026');
    expect(formatCreated('[2026-01-05 Mon 10:00]')).toBe('Jan 5, 2026');
    expect(formatCreated('someday')).toBe('someday');
  });
});

describe('paragraphs and inline objects', () => {
  it('parses emphasis, verbatim and code with org boundary rules', () => {
    const c = parseInline('a *b* /i/ _u_ +s+ =v= ~c~ x*y* 2*3*4');
    expect(c.map((n) => n.t)).toEqual([
      'text',
      'bold',
      'text',
      'italic',
      'text',
      'underline',
      'text',
      'strike',
      'text',
      'verbatim',
      'text',
      'code',
      'text',
    ]);
    // `x*y*` and `2*3*4` are not emphasis (no allowed character before the marker).
    expect(inlineText(c)).toBe('a b i u s v c x*y* 2*3*4');
  });

  it('nests emphasis and keeps links inside it', () => {
    const [b] = parseInline('*bold [[https://e.example.com][link]]*');
    expect(b).toMatchObject({ t: 'bold' });
    const inner = (b as Extract<Inline, { c: Inline[] }>).c;
    expect(link(inner[1]).linkType).toBe('https');
  });

  it('verbatim hides links and markup', () => {
    const [v] = parseInline('=[[id:x]] *no*=');
    expect(v).toEqual({ t: 'verbatim', marker: '=', v: '[[id:x]] *no*' });
  });

  it('parses active, inactive and range timestamps', () => {
    const c = parseInline('<2026-12-14 Mon 10:00> [2026-12-13 Sun] <2026-12-01>--<2026-12-03>');
    const ts = c.filter((n) => n.t === 'timestamp');
    expect(ts).toEqual([
      { t: 'timestamp', active: true, v: '<2026-12-14 Mon 10:00>' },
      { t: 'timestamp', active: false, v: '[2026-12-13 Sun]' },
      { t: 'timestamp', active: true, v: '<2026-12-01>--<2026-12-03>' },
    ]);
  });

  it('joins paragraph lines and splits paragraphs on blank lines', () => {
    const doc = parseOrgDocument('one\ntwo\n\nthree\n');
    expect(ofType(doc, 'paragraph').map((p) => inlineSource(p.c))).toEqual(['one\ntwo', 'three']);
  });
});

describe('links', () => {
  it('types id, roam, https, mailto, fuzzy and abbreviation links', () => {
    const c = parseInline(
      '[[id:abc::*h][Desc]] [[roam:Missing Title]] [[https://e.example.com][web]] ' +
        '[[mailto:a@example.com]] [[Some heading]] [[wikipedia:Org]]',
    );
    const links = c.filter((n) => n.t === 'link') as Extract<Inline, { t: 'link' }>[];
    expect(links.map((l) => [l.linkType, l.target])).toEqual([
      ['id', 'abc'],
      ['roam', 'Missing Title'],
      ['https', '//e.example.com'],
      ['mailto', 'a@example.com'],
      ['fuzzy', 'Some heading'],
      ['https', '//en.wikipedia.org/wiki/Org'],
    ]);
    expect(inlineText(links[0]!.desc!)).toBe('Desc');
    expect(links[1]!.desc).toBeNull();
  });

  it('finds angle and plain links, not trailing punctuation', () => {
    const c = parseInline('see <https://a.example.com/x> and https://b.example.com/end, done');
    const links = c.filter((n) => n.t === 'link') as Extract<Inline, { t: 'link' }>[];
    expect(links.map((l) => l.raw)).toEqual([
      '<https://a.example.com/x>',
      'https://b.example.com/end',
    ]);
  });
});

describe('lists', () => {
  it('parses checkboxes, ordered items, description terms and nesting', () => {
    const list = one(
      [
        '- [ ] open',
        '- [X] done',
        '- [-] partly',
        '- term :: meaning',
        '- parent',
        '  1. child one',
        '  2. child two',
        '  continued paragraph',
        '- last',
      ].join('\n'),
      'list',
    );
    expect(list.ordered).toBe(false);
    expect(list.items.map((it) => it.checkbox)).toEqual([' ', 'X', '-', null, null, null]);
    expect(inlineText(list.items[3]!.term!)).toBe('term');
    expect(inlineText(list.items[3]!.c)).toBe('meaning');
    const nested = list.items[4]!.children[0]!;
    expect(nested).toMatchObject({ t: 'list', ordered: true });
    const sub = (nested as Extract<Block, { t: 'list' }>).items;
    expect(sub.map((it) => inlineText(it.c))).toEqual(['child one', 'child two']);
    // A line at the sub-list bullet column ends the sub-list: a paragraph of the parent item.
    expect(list.items[4]!.children.map((b) => b.t)).toEqual(['list', 'paragraph']);
  });

  it('a nested star bullet is a list item; a column-0 star is a heading at the top level', () => {
    const list = one('- Parent\n  * [X] Child\n', 'list');
    expect(inlineText(list.items[0]!.c)).toBe('Parent');
    const nested = list.items[0]!.children[0] as Extract<Block, { t: 'list' }>;
    expect(nested).toMatchObject({ t: 'list', ordered: false });
    expect(nested.items.map((it) => [it.bullet, it.checkbox, inlineText(it.c)])).toEqual([
      ['*', 'X', 'Child'],
    ]);
    expect(parseOrgDocument('- a\n* H\n').blocks.map((b) => b.t)).toEqual(['list', 'heading']);
    // In a block, a star indented in the source is a bullet; a bare star at column 0 is text.
    const quoted = (src: string) =>
      (parseOrgDocument(src).blocks[0] as Extract<Block, { t: 'quote' | 'center' }>).c.map(
        (b) => b.t,
      );
    expect(quoted('#+begin_quote\n  * item\n#+end_quote\n')).toEqual(['list']);
    expect(quoted('#+begin_quote\n*\nafter\n#+end_quote\n')).toEqual(['paragraph']);
  });

  it('ends a list at two blank lines or a less-indented paragraph', () => {
    const doc = parseOrgDocument('- a\n\n- b\n\n\n- c\nplain\n');
    expect(doc.blocks.map((b) => b.t)).toEqual(['list', 'list', 'paragraph']);
    expect(ofType(doc, 'list')[0]!.items).toHaveLength(2);
  });
});

describe('tables, blocks, drawers and other elements', () => {
  it('parses table rows, rule lines and cell objects', () => {
    const t = one('| A | *B* |\n|---+---|\n| 1 | [[id:x][y]] |\n', 'table');
    expect(t.rows[1]).toBe('rule');
    expect((t.rows[0] as Inline[][])[1]![0]).toMatchObject({ t: 'bold' });
    expect(link((t.rows[2] as Inline[][])[1]![0]).target).toBe('x');
  });

  it('parses quote blocks recursively and keeps src / example text verbatim', () => {
    const doc = parseOrgDocument(
      '#+begin_quote\nQuoted *line*\n#+end_quote\n#+BEGIN_SRC python\nprint("[[id:x]]")\n#+END_SRC\n#+begin_example\n  *raw*\n#+end_example\n',
    );
    const [q, s, e] = doc.blocks;
    expect(q).toMatchObject({ t: 'quote', c: [{ t: 'paragraph' }] });
    expect(s).toEqual({ t: 'src', lang: 'python', v: 'print("[[id:x]]")', from: 3, to: 6 });
    expect(e).toMatchObject({ t: 'example', v: '*raw*' });
  });

  it('verse keeps lines; center and special blocks hold child blocks', () => {
    const doc = parseOrgDocument(
      '#+begin_verse\nline one\n  line two\n#+end_verse\n#+begin_center\nmid\n#+end_center\n#+begin_aside\n- x\n#+end_aside\n',
    );
    expect(doc.blocks.map((b) => b.t)).toEqual(['verse', 'center', 'special']);
    expect((doc.blocks[0] as Extract<Block, { t: 'verse' }>).lines).toHaveLength(2);
    expect(doc.blocks[2]).toMatchObject({ name: 'aside', c: [{ t: 'list' }] });
  });

  it('a block opener without a closer is paragraph text', () => {
    const doc = parseOrgDocument('#+begin_quote\nno closer\n');
    expect(doc.blocks.map((b) => b.t)).toEqual(['paragraph']);
  });

  it('comments, fixed-width lines, drawers, rules and keywords', () => {
    const doc = parseOrgDocument(
      '# a comment\n: fixed\n: width\n:LOGBOOK:\n- State "DONE"\n:END:\n-----\n#+startup: overview\n',
    );
    expect(doc.blocks.map((b) => b.t)).toEqual(['comment', 'fixed', 'drawer', 'rule']);
    expect(doc.blocks[1]).toMatchObject({ v: 'fixed\nwidth' });
    expect(doc.blocks[2]).toMatchObject({ name: 'LOGBOOK', v: '- State "DONE"' });
  });
});

describe('literal fallback (spec: "Unrenderable construct")', () => {
  it('shows dynamic blocks, table.el tables and unknown objects as written', () => {
    const src = '#+BEGIN: clocktable :scope file\n| x |\n#+END:\n+---+\n| a |\n+---+\n';
    const doc = parseOrgDocument(src);
    expect(doc.blocks).toEqual([
      { t: 'literal', v: '#+BEGIN: clocktable :scope file\n| x |\n#+END:', from: 0, to: 3 },
      { t: 'literal', v: '+---+\n| a |\n+---+', from: 3, to: 6 },
    ]);
  });

  it('keeps footnotes, entities, macros, LaTeX and cookies as text', () => {
    const s = '[fn:1] note \\alpha {{{macro(x)}}} $a^2$ [1/3] [50%] \\\\';
    expect(parseInline(s)).toEqual([{ t: 'text', v: s }]);
  });
});

describe('MOC entries', () => {
  it('decision 3: lists the id-link items under * Notes once each (first wins), with trailing text', () => {
    const doc = parseOrgDocument(
      '#+title: M\n\n* Notes\n- [[id:a][A]]\n- [[id:b][B]] (second)\n- [[id:a][A again]] later\n** Sub\n- [[id:c][C]]\n',
    );
    const { entries, lists } = mocEntries(doc);
    expect(entries).toEqual([
      { id: 'a', label: 'A', note: '' },
      { id: 'b', label: 'B', note: '(second)' },
    ]);
    // The duplicate item is still an entry item: it leaves the body too.
    expect(lists[0]!.entryItems).toEqual([0, 1, 2]);
  });

  it('takes the id-link items of a mixed list and says which items they are', () => {
    const doc = parseOrgDocument(
      '* Notes\n- [[id:a][A]]\n- plain thought\n- [ ] [[id:x][X]]\n- [[id:b][B]] later\n',
    );
    const { entries, lists } = mocEntries(doc);
    expect(entries).toEqual([
      { id: 'a', label: 'A', note: '' },
      { id: 'b', label: 'B', note: 'later' },
    ]);
    expect(lists).toHaveLength(1);
    expect(lists[0]!.list.items).toHaveLength(4);
    expect(lists[0]!.entryItems).toEqual([0, 3]);
  });

  it('collects entries across lists separated by a paragraph', () => {
    const doc = parseOrgDocument(
      '* Notes\n- [[id:a][A]]\n\nBetween the lists.\n\n- [[id:b][B]]\n- [[id:c][C]]\n',
    );
    const { entries, lists } = mocEntries(doc);
    expect(entries.map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect(lists.map((l) => l.entryItems)).toEqual([[0], [0, 1]]);
    expect(doc.blocks.some((b) => b.t === 'paragraph')).toBe(true);
  });

  it('counts an id-link item with nested content as an entry, keeping its children', () => {
    const doc = parseOrgDocument('* Notes\n- [[id:a][A]]\n  - related\n- [[id:b][B]]\n');
    const { entries, lists } = mocEntries(doc);
    expect(entries.map((e) => e.id)).toEqual(['a', 'b']);
    expect(lists[0]!.entryItems).toEqual([0, 1]);
    expect(lists[0]!.list.items[0]!.children).toHaveLength(1);
  });

  it('has no entries without a Notes heading', () => {
    expect(mocEntries(parseOrgDocument('* Other\n- [[id:a][A]]\n')).entries).toEqual([]);
  });
});

/** Every line of the text is in a block, a hidden range, or blank. */
function uncoveredLines(doc: OrgDoc): number[] {
  const covered = new Array<boolean>(doc.lines.length).fill(false);
  for (const r of [...doc.blocks, ...doc.hidden]) {
    for (let i = r.from; i < r.to; i++) covered[i] = true;
  }
  return covered.flatMap((c, i) => (c || /^[ \t]*$/u.test(doc.lines[i]!) ? [] : [i]));
}

/** Every inline run in the tree, for the round-trip invariant. */
function inlineRuns(blocks: readonly Block[]): Inline[][] {
  const out: Inline[][] = [];
  const walk = (bs: readonly Block[]) => {
    for (const b of bs) {
      if (b.t === 'heading') out.push(b.title);
      else if (b.t === 'paragraph') out.push(b.c);
      else if (b.t === 'keyword') out.push(b.value);
      else if (b.t === 'verse') out.push(...b.lines);
      else if (b.t === 'planning') out.push(...b.items.map((p) => p.ts));
      else if (b.t === 'table') {
        for (const r of b.rows) if (r !== 'rule') out.push(...r);
      } else if (b.t === 'quote' || b.t === 'center' || b.t === 'special') walk(b.c);
      else if (b.t === 'list') {
        for (const it of b.items) {
          out.push(it.c);
          if (it.term) out.push(it.term);
          walk(it.children);
        }
      }
    }
  };
  walk(blocks);
  return out;
}

describe('nested and after-drawer text reaches the tree', () => {
  it('keeps a dynamic block inside a quote and a footnote inside a list item', () => {
    const doc = parseOrgDocument(
      '#+begin_quote\n#+BEGIN: clocktable :scope file\n| cell |\n#+END:\n#+end_quote\n' +
        '- item\n  [fn:1] a footnote line\n',
    );
    const [quote, list] = doc.blocks;
    expect(quote).toMatchObject({
      t: 'quote',
      c: [{ t: 'literal', v: '#+BEGIN: clocktable :scope file\n| cell |\n#+END:' }],
    });
    const item = (list as Extract<Block, { t: 'list' }>).items[0]!;
    expect(inlineSource(item.c)).toBe('item\n[fn:1] a footnote line');
  });

  it('does not hide visible text right after a heading or file property drawer', () => {
    const heading = parseOrgDocument(
      '* H\n:PROPERTIES:\n:ID: h-1\n:END:\nAfter the heading drawer\n',
    );
    expect(heading.hidden).toEqual([{ reason: 'properties', from: 1, to: 4 }]);
    expect(heading.blocks[1]).toMatchObject({ t: 'paragraph', from: 4, to: 5 });
    expect(inlineSource((heading.blocks[1] as Extract<Block, { t: 'paragraph' }>).c)).toBe(
      'After the heading drawer',
    );
    const file = parseOrgDocument(':PROPERTIES:\n:ID: f-1\n:END:\nAfter the file drawer\n');
    expect(file.hidden).toEqual([{ reason: 'properties', from: 0, to: 3 }]);
    expect(file.blocks).toEqual([
      { t: 'paragraph', c: [{ t: 'text', v: 'After the file drawer' }], from: 3, to: 4 },
    ]);
  });
});

describe('nothing is dropped, over every fixture note', () => {
  const files = [
    ...readCorpus(EDGE).map((f) => ({ ...f, path: `edge-notes/${f.path}` })),
    ...readCorpus(READ).map((f) => ({ ...f, path: `read-view/${f.path}` })),
  ];

  it('covers the fixture corpora', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it.each(files.map((f) => [f.path, f.text] as const))(
    '%s: range accounting (every line in a top-level block range, a hidden range, or blank); inline runs round-trip',
    (_path, text) => {
      const doc = parseOrgDocument(text);
      expect(uncoveredLines(doc)).toEqual([]);
      // Top-level blocks and hidden ranges do not overlap.
      const ranges = [...doc.blocks, ...doc.hidden].sort((a, b) => a.from - b.from);
      for (let i = 1; i < ranges.length; i++) {
        expect(ranges[i]!.from).toBeGreaterThanOrEqual(ranges[i - 1]!.to);
      }
      for (const run of inlineRuns(doc.blocks)) {
        expect(parseInline(inlineSource(run))).toEqual(run);
      }
      // Hidden lines are only property drawers, the header keywords and other
      // single `#+key:` lines (never a `#+begin_`/`#+end_` delimiter or a
      // `#+transclude:` line).
      for (const h of doc.hidden) {
        const first = doc.lines[h.from]!;
        if (h.reason !== 'properties') expect(h.to).toBe(h.from + 1);
        if (h.reason === 'properties') expect(first).toMatch(/^\s*:PROPERTIES:\s*$/iu);
        else if (h.reason === 'header') {
          expect(first).toMatch(/^\s*#\+(title|created|filetags|parent):/iu);
        } else {
          expect(first).toMatch(/^\s*#\+[^:\s]+:/u);
          expect(first).not.toMatch(/^\s*#\+(begin|end)_/iu);
          expect(first).not.toMatch(/^\s*#\+transclude:/iu);
        }
      }
    },
  );

  it('the parser does not alter the text it is given', () => {
    for (const f of files) {
      const before = f.text;
      const doc = parseOrgDocument(f.text);
      expect(f.text).toBe(before);
      expect(doc.lines.join('\n')).toBe(before.replace(/\r\n?/gu, '\n').replace(/\n$/u, ''));
    }
  });
});

describe('large and adversarial input', () => {
  it('parses 150,000 headings and a 150,000-line quote without overflowing the stack', () => {
    const headings = Array.from({ length: 150_000 }, (_, i) => `* H${i}`).join('\n');
    expect(parseOrgDocument(headings).blocks).toHaveLength(150_000);
    const quote = `#+begin_quote\n${'  x\n'.repeat(150_000)}#+end_quote\n`;
    expect(parseOrgDocument(quote).blocks.map((b) => b.t)).toEqual(['quote']);
  });

  it('parses 16,000 unclosed emphasis openers in linear time', () => {
    const s = '*a '.repeat(16_000);
    const start = performance.now();
    expect(parseInline(s)).toEqual([{ t: 'text', v: s }]);
    expect(performance.now() - start).toBeLessThan(1500);
  });

  it('parses 16,000 unclosed drawer or block openers in linear time', () => {
    for (const opener of [':LOGBOOK:', '#+begin_quote']) {
      const src = `A paragraph.\n${`${opener}\n`.repeat(16_000)}`;
      const start = performance.now();
      const doc = parseOrgDocument(src);
      expect(performance.now() - start).toBeLessThan(1500);
      expect(doc.blocks.map((b) => b.t)).toEqual(['paragraph']);
    }
  });

  it('parses distinct same-length non-ASCII unclosed openers with non-matching closers in linear time', () => {
    const n = 8_000;
    const name = (i: number) => String.fromCharCode(0x4e00 + i);
    const openers = Array.from({ length: n }, (_, i) => `#+begin_${name(i)}\n`).join('');
    const closers = Array.from({ length: n }, (_, i) => `#+end_${name(n + i)}\n`).join('');
    const start = performance.now();
    const doc = parseOrgDocument(`A paragraph.\n${openers}${closers}`);
    expect(performance.now() - start).toBeLessThan(1500);
    expect(doc.blocks.map((b) => b.t)).toEqual(['paragraph']);
  });

  it('gives every pair of BMP code points equal under an iu match the same block-name key', () => {
    let all = '';
    for (let i = 0; i < 0x10000; i++) if (i < 0xd800 || i > 0xdfff) all += String.fromCharCode(i);
    // A code point outside this set only matches itself under `iu`, so every
    // matching pair has a member here; each member is matched against all.
    const cased = Array.from(all).filter(
      (c) => /\p{CWCM}|\p{CWCF}/u.test(c) || c.toLowerCase() !== c || c.toUpperCase() !== c,
    );
    const bad: string[] = [];
    for (const c of cased) {
      const re = new RegExp(c.replace(/[\\^$.*+?()[\]{}|/-]/gu, '\\$&'), 'giu');
      for (const [d] of all.matchAll(re)) {
        if (foldKey(d) !== foldKey(c)) bad.push(`${c} ${d}`);
      }
    }
    expect(bad).toEqual([]);
    expect(foldKey('一')).not.toBe(foldKey('丁'));
    expect(foldKey('QUOTE')).toBe(foldKey('quote'));
  });

  it('keys every BMP code point by a code point it matches under iu', () => {
    const bad: string[] = [];
    for (let i = 0; i < 0x10000; i++) {
      const c = String.fromCharCode(i);
      const re = new RegExp(`^${c.replace(/[\\^$.*+?()[\]{}|]/gu, '\\$&')}$`, 'iu');
      if (!re.test(foldChar(c))) bad.push(i.toString(16));
    }
    expect(bad).toEqual([]);
  });

  it('parses a closer of many distinct uncased code points quickly without memoising them', () => {
    let name = '';
    for (let i = 0; i < 60_000; i++) name += String.fromCodePoint(0xf0000 + i);
    const before = foldMemoSize();
    const start = performance.now();
    const doc = parseOrgDocument(`A paragraph.\n#+end_${name}\n`);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(doc.blocks.length).toBeGreaterThan(0);
    expect(foldMemoSize()).toBe(before);
    expect(foldKey('\u4E00\uE000')).toBe('\u4E00\uE000');
    expect(foldMemoSize()).toBe(before);
  });

  it('keeps dotless i and i apart in block-name keys', () => {
    expect(foldKey('ı')).not.toBe(foldKey('i'));
    expect(foldKey('I')).toBe(foldKey('i'));
  });

  it('parses many unclosed blocks with dotless-i names quickly', () => {
    const n = 8_000;
    const name = (v: number) =>
      Array.from({ length: 15 }, (_, b) => ((v >> b) & 1 ? 'ı' : 'i')).join('');
    const openers = Array.from({ length: n }, (_, v) => `#+begin_${name(v)}\n`).join('');
    const closers = Array.from({ length: n }, (_, v) => `#+end_${name(16_384 + v)}\n`).join('');
    const start = performance.now();
    const doc = parseOrgDocument(`A paragraph.\n${openers}${closers}`);
    expect(performance.now() - start).toBeLessThan(1500);
    expect(doc.blocks.map((b) => b.t)).toEqual(['paragraph']);
  });

  it('keeps a block in a list item around a dedented star bullet', () => {
    const doc = parseOrgDocument('- Parent\n  #+begin_quote\n  * child\n  #+end_quote\n');
    const item = (doc.blocks[0] as Extract<Block, { t: 'list' }>).items[0]!;
    expect(inlineText(item.c)).toBe('Parent');
    expect(item.children.map((b) => b.t)).toEqual(['quote']);
    const quote = item.children[0] as Extract<Block, { t: 'quote' | 'center' }>;
    expect(quote.c.map((b) => b.t)).toEqual(['list']);
  });

  it('matches block closers case-insensitively and stops at headings, as before', () => {
    const doc = parseOrgDocument('#+begin_Quote\nq\n#+END_QUOTE\n#+begin_src\nx\n* H\n#+end_src\n');
    expect(doc.blocks.map((b) => b.t)).toEqual(['quote', 'paragraph', 'heading', 'paragraph']);
  });

  it('still allows one line break inside emphasis, not two', () => {
    expect(parseInline('*a\nb*')[0]).toMatchObject({ t: 'bold' });
    expect(parseInline('*a\nb\nc*')).toEqual([{ t: 'text', v: '*a\nb\nc*' }]);
  });
});

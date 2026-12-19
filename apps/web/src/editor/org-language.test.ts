/**
 * @vitest-environment jsdom
 */
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import {
  initialOrgLineState,
  orgHighlightSpecs,
  orgHighlightStyle,
  orgLanguage,
  tokenizeOrgLine,
  type OrgLineState,
} from './org-language';

/** The labelled (non-plain) ranges of a line as `[text, type]` pairs. */
function labels(line: string, state: OrgLineState = initialOrgLineState()): string[][] {
  return tokenizeOrgLine(line, state)
    .tokens.filter((t) => t.type !== null)
    .map((t) => [line.slice(t.from, t.to), t.type as string]);
}

// Lines copied from fixtures/edge-notes/constructs/{headings,drawers,blocks}.org
// and fixtures/read-view/permanent/compost_basics.org.
const FIXTURE_LINES: [string, string[][]][] = [
  // headings.org
  [':PROPERTIES:', [[':PROPERTIES:', 'drawer']]],
  [':ID:       aaaaaaaa-0000-4000-8000-0000000030', [[':ID:', 'property']]],
  [':END:', [[':END:', 'drawer']]],
  ['#+title: Heading edge cases', [['#+title:', 'keyword']]],
  ['#+filetags: :alpha:', [['#+filetags:', 'keyword']]],
  [
    '* Secret parent :crypt:private:',
    [
      ['* ', 'heading'],
      ['Secret parent ', 'heading'],
      [':crypt:private:', 'tag'],
    ],
  ],
  [
    '** Child of crypt heading',
    [
      ['** ', 'heading'],
      ['Child of crypt heading', 'heading'],
    ],
  ],
  [
    '* KILL [#C] Cancelled plan :@home:',
    [
      ['* ', 'heading'],
      ['KILL', 'done'],
      [' ', 'heading'],
      ['[#C]', 'priority'],
      [' Cancelled plan ', 'heading'],
      [':@home:', 'tag'],
    ],
  ],
  [
    'DEADLINE: <2026-12-20 Sun>',
    [
      ['DEADLINE:', 'planning'],
      ['<2026-12-20 Sun>', 'timestamp'],
    ],
  ],
  [
    'CLOSED: [2026-12-12 Sat 09:00]',
    [
      ['CLOSED:', 'planning'],
      ['[2026-12-12 Sat 09:00]', 'timestamp'],
    ],
  ],
  [':properties:', [[':properties:', 'drawer']]],
  [':roam_aliases: before"Mid Quote"after', [[':roam_aliases:', 'property']]],
  [':end:', [[':end:', 'drawer']]],
  [
    '* Parent with [[https://olp.example.com][a link]] in title',
    [
      ['* ', 'heading'],
      ['Parent with ', 'heading'],
      ['[[https://olp.example.com][a link]]', 'link'],
      [' in title', 'heading'],
    ],
  ],
  [
    '** WAIT Deep child :w:',
    [
      ['** ', 'heading'],
      ['WAIT', 'todo'],
      [' ', 'heading'],
      ['Deep child ', 'heading'],
      [':w:', 'tag'],
    ],
  ],
  [
    ':ROAM_REFS: [[https://refs.example.com]]',
    [
      [':ROAM_REFS:', 'property'],
      ['[[https://refs.example.com]]', 'link'],
    ],
  ],
  [
    'Two links [[id:aaaaaaaa-0000-4000-8000-0000000020]] and [[id:aaaaaaaa-0000-4000-8000-0000000020]] on one line.',
    [
      ['[[id:aaaaaaaa-0000-4000-8000-0000000020]]', 'link'],
      ['[[id:aaaaaaaa-0000-4000-8000-0000000020]]', 'link'],
    ],
  ],
  // drawers.org
  [
    'Body of a damaged drawer [[https://drawers.example.com/cut-off]]',
    [['[[https://drawers.example.com/cut-off]]', 'link']],
  ],
  // blocks.org
  ['#+begin_quote', [['#+begin_quote', 'block']]],
  ['#+BEGIN_EXAMPLE', [['#+BEGIN_EXAMPLE', 'block']]],
  ['#+end_src', [['#+end_src', 'block']]],
  [
    '# comment line in a quote [[https://blocks.example.com/quote-comment-dropped]]',
    [['# comment line in a quote [[https://blocks.example.com/quote-comment-dropped]]', 'comment']],
  ],
  // compost_basics.org
  [
    '#+created: [2026-11-08 Sun 18:40]',
    [
      ['#+created:', 'keyword'],
      ['[2026-11-08 Sun 18:40]', 'timestamp'],
    ],
  ],
  [
    '#+parent: [[id:bbbbbbbb-0000-4000-8000-0000000001][Sample Garden (MOC)]]',
    [
      ['#+parent:', 'keyword'],
      ['[[id:bbbbbbbb-0000-4000-8000-0000000001][Sample Garden (MOC)]]', 'link'],
    ],
  ],
  [
    '[[https://compost.example.com/guide][an invented guide]].',
    [['[[https://compost.example.com/guide][an invented guide]]', 'link']],
  ],
  [
    '* TODO Turn the pile :weekly:',
    [
      ['* ', 'heading'],
      ['TODO', 'todo'],
      [' ', 'heading'],
      ['Turn the pile ', 'heading'],
      [':weekly:', 'tag'],
    ],
  ],
  [
    'SCHEDULED: <2026-12-16 Wed>',
    [
      ['SCHEDULED:', 'planning'],
      ['<2026-12-16 Wed>', 'timestamp'],
    ],
  ],
  [
    '* DONE Build the second bay',
    [
      ['* ', 'heading'],
      ['DONE', 'done'],
      [' ', 'heading'],
      ['Build the second bay', 'heading'],
    ],
  ],
  ['| Material      | Type   | Parts |', []],
  ['Compost is /slow/ cooking for the soil.', []],
];

describe('org language mode', () => {
  it.each(FIXTURE_LINES)('tokenizes fixture lines: %s', (line, expected) => {
    expect(labels(line)).toEqual(expected);
  });

  it('tokenizes fixture lines: heading levels and plain URLs', () => {
    const h3 = tokenizeOrgLine('*** Third level', initialOrgLineState()).tokens;
    expect(h3.every((t) => t.type === 'heading' && t.level === 3)).toBe(true);
    expect(
      labels('See https://compost.example.com/guide and mailto:sample@example.com now'),
    ).toEqual([
      ['https://compost.example.com/guide', 'link'],
      ['mailto:sample@example.com', 'link'],
    ]);
    // A bare star or bold text is not a heading.
    expect(labels('*bold* start')).toEqual([]);
    // Planning words are only keywords on a planning line.
    expect(labels('The DEADLINE: is soft')).toEqual([]);
  });

  it('tokenizes fixture lines: raw blocks are code until their closer; a heading ends them', () => {
    let state = initialOrgLineState();
    const lines = [
      '#+begin_src emacs-lisp',
      '(message "[[https://blocks.example.com/nested-src-dropped]]")',
      '#+end_quote',
      '#+end_src',
      'After the block [[https://blocks.example.com/after-src-kept]]',
    ];
    const out = lines.map((line) => {
      const res = tokenizeOrgLine(line, state);
      state = res.state;
      return res.tokens.map((t) => t.type);
    });
    expect(out).toEqual([['block'], ['code'], ['code'], ['block'], [null, 'link']]);

    state = tokenizeOrgLine('#+begin_src', initialOrgLineState()).state;
    expect(state.rawBlock).toBe('src');
    const heading = tokenizeOrgLine('* Heading inside the would-be block', state);
    expect(heading.tokens[0]?.type).toBe('heading');
    expect(heading.state.rawBlock).toBeNull();
  });

  it('never changes text', () => {
    const lines = [
      ...FIXTURE_LINES.map(([l]) => l),
      ...FIXTURE_LINES.map(([l]) => `${l}\r`),
      '',
      '\r',
      '* ',
      '*   TODO   [#A]   spaced  :a:b:  ',
      '\t:PROPERTIES:\t',
      '[[unclosed link',
      '<2026-12-16 Wed',
      'Unicode ✓ [[id:x][désc]] ünïcode',
    ];
    for (const line of lines) {
      for (const state of [initialOrgLineState(), { ...initialOrgLineState(), rawBlock: 'src' }]) {
        const { tokens } = tokenizeOrgLine(line, state);
        expect(tokens.map((t) => line.slice(t.from, t.to)).join('')).toBe(line);
        let pos = 0;
        for (const t of tokens) {
          expect(t.from).toBe(pos);
          expect(t.to).toBeGreaterThan(t.from);
          pos = t.to;
        }
      }
    }
  });

  it('keeps a trailing \\r out of the labelled ranges (CRLF files)', () => {
    const { tokens } = tokenizeOrgLine('* TODO Turn the pile :weekly:\r', initialOrgLineState());
    expect(tokens.at(-1)).toEqual({ from: 29, to: 30, type: null });
    expect(labels('* TODO Turn the pile :weekly:\r').at(-1)).toEqual([':weekly:', 'tag']);
    expect(labels(':END:\r')).toEqual([[':END:', 'drawer']]);
  });

  it('highlight style uses only org tokens', () => {
    const allowed =
      /^var\(--(?:org-todo|org-done|org-tag|org-link|org-date|org-meta|ink|muted|syn-(?:keyword|string|function|number|type|comment))\)$/u;
    expect(orgHighlightSpecs.length).toBeGreaterThan(0);
    expect(orgHighlightStyle.specs).toEqual(orgHighlightSpecs);
    for (const spec of orgHighlightStyle.specs) {
      for (const [key, value] of Object.entries(spec)) {
        if (key === 'tag' || key === 'class') continue;
        if (/colou?r|background|border|fill|stroke|shadow|outline/iu.test(key)) {
          expect(String(value)).toMatch(allowed);
        } else {
          expect(['fontWeight', 'fontStyle', 'textDecoration']).toContain(key);
        }
      }
    }
    // Headings get weight, not a colour of their own.
    const headings = orgHighlightStyle.specs.slice(0, 3);
    expect(headings.map((s) => [s['color'], s['fontWeight']])).toEqual([
      ['var(--ink)', '700'],
      ['var(--ink)', '650'],
      ['var(--ink)', '600'],
    ]);
  });

  it('highlights a document in an editor without changing it', () => {
    const doc = ':PROPERTIES:\n:ID: x\n:END:\n#+title: T\n* TODO Turn the pile :weekly:\n';
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({ doc, extensions: [orgLanguage()] }),
      parent,
    });
    expect(view.state.doc.toString()).toBe(doc);
    const heading = view.contentDOM.querySelectorAll('.cm-line')[4] as HTMLElement;
    expect(heading.textContent).toBe('* TODO Turn the pile :weekly:');
    // Styled ranges become spans with the highlight style's generated classes.
    expect(heading.querySelectorAll('span').length).toBeGreaterThan(2);
    view.destroy();
    parent.remove();
  });
});

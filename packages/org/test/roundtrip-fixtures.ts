// Fixtures for the section round-trip harness (roundtrip.test.ts): invented notes
// that stress byte preservation. Each is the exact file text, written with explicit
// escapes so the line endings and the missing final newline are visible.
//
// IDs are synthetic (rt-id-NN).

export interface RoundTripFixture {
  name: string;
  text: string;
  /** What the fixture is there to catch (shown in a failing test's name). */
  why: string;
}

const DRAWER = ':PROPERTIES:\n:ID:       rt-id-01\n:END:\n';

export const FIXTURES: RoundTripFixture[] = [
  {
    name: 'plain',
    why: 'baseline: preamble drawer, title, two topics with a child',
    text:
      DRAWER +
      '#+title: Plain note\n\nIntro line.\n\n* First\nBody one.\n\n** Child\nChild body.\n\n* Second\nBody two.\n',
  },
  {
    name: 'crlf',
    why: 'every line ends CRLF: inserted lines must too, nothing else may change',
    text:
      ':PROPERTIES:\r\n:ID:       rt-id-02\r\n:END:\r\n' +
      '#+title: CRLF note\r\n\r\n* First\r\nBody one.\r\n\r\n** Child\r\nChild body.\r\n\r\n* Second\r\nBody two.\r\n',
  },
  {
    name: 'crlf-no-trailing-newline',
    why: 'CRLF file whose last line has no break',
    text: '#+title: CRLF cut\r\n\r\n* First\r\nBody one.\r\n* Last\r\nNo break after this',
  },
  {
    name: 'lf-no-trailing-newline',
    why: 'LF file whose last line has no break: the append must add the break itself',
    text: DRAWER + '#+title: Cut\n\n* First\nBody one.\n* Last\nNo break after this',
  },
  {
    name: 'heading-last-line-no-newline',
    why: 'the file ends on a heading line with no break',
    text: '#+title: Bare end\n\n* First\nBody.\n* Last',
  },
  {
    name: 'mixed-line-endings',
    why: 'CRLF first, then bare LF and bare CR lines: the first break decides new lines, all else stays',
    text: '#+title: Mixed\r\n\r\n* First\nLF body.\r\nCRLF body.\rCR body.\r\n** Child\nLF child.\r\n* Second\r\nEnd.\n',
  },
  {
    name: 'drawers',
    why: 'property and LOGBOOK drawers under headings, indented stars inside',
    text:
      DRAWER +
      '#+title: Drawers\n\n* TODO First :tag:\n:PROPERTIES:\n:CUSTOM_ID: first\n:END:\n:LOGBOOK:\n- State "DONE"       from "TODO"       [2026-12-01 Tue 09:00]\n  * indented star is not a heading\n:END:\nBody after drawers.\n\n** NEXT Child\nSCHEDULED: <2026-12-02 Wed>\n:PROPERTIES:\n:EFFORT: 1:00\n:END:\nChild body.\n\n* Second\n:PROPERTIES:\n:ID: rt-id-03\n:END:\nBody.\n',
  },
  {
    name: 'blocks-with-stars',
    why: 'comma-escaped and indented "* " lines inside source, quote, example and verse blocks are not headings',
    text: '#+title: Blocks\n\n* Code\n#+begin_src org\n,* not a heading\n,** nor this\n  * indented\n#+end_src\nAfter the block.\n\n* Quote\n#+begin_quote\n,* quoted star\n#+end_quote\n#+begin_example\n  * example star\n#+end_example\n#+begin_verse\n,* verse star\n#+end_verse\n\n** Real child\nText with a star: * mid-line.\n\n* Last\n  * indented list star\n',
  },
  {
    name: 'blocks-crlf',
    why: 'blocks containing escaped "* " in a CRLF file',
    text: '#+title: Blocks CRLF\r\n\r\n* Code\r\n#+begin_src org\r\n,* not a heading\r\n  * indented\r\n#+end_src\r\n* After\r\nBody.\r\n',
  },
  {
    name: 'heading-inside-open-block',
    why: 'an unescaped column-0 "* " inside a block is a heading (it interrupts the block, as in Org); offsets still add up',
    text: '#+title: Interrupted\n\n* Code\n#+begin_src org\n* heading inside the block\ncode line\n#+end_src\n* After\nBody.\n',
  },
  {
    name: 'duplicate-headings',
    why: 'the same heading line repeated, at one level and nested: each ordinal must hit its own subtree',
    text: '#+title: Dupes\n\n* Tasks\nfirst tasks body\n** Todo\nfirst todo\n* Notes\nbetween\n* Tasks\nsecond tasks body\n** Todo\nsecond todo\n** Todo\nthird todo\n* Tasks\n',
  },
  {
    name: 'preamble-only',
    why: 'no heading at all: nothing to splice or append under',
    text: DRAWER + '#+title: No headings\n#+filetags: :a:b:\n\nJust prose.\n',
  },
  {
    name: 'long-preamble',
    why: 'keywords, drawer, prose and a link list before the first heading stay locked',
    text:
      DRAWER +
      '#+title: Long preamble\n#+filetags: :x:\n#+startup: showall\n\nSome prose [[id:rt-id-99][a link]].\n\n- item\n- item two\n\n* Only heading\nBody.\n',
  },
  {
    name: 'moc',
    why: 'a map of content: link lists under headings, nested, with blank-line runs',
    text:
      DRAWER +
      '#+title: Kitchen map\n#+filetags: :map:\n\nStart here.\n\n* Staples\n- [[id:rt-id-201][Bread]]\n- [[id:rt-id-202][Stock]]\n\n\n** Herbs\n- [[id:rt-id-203][Chives]]\n\n* Tools\n- [[id:rt-id-204][Knives]]\n\n* Staples\n- [[id:rt-id-205][Second staples list]]\n',
  },
  {
    name: 'moc-crlf-no-trailing-newline',
    why: 'MOC with CRLF and a final link line without a break',
    text: '#+title: Map\r\n\r\n* Links\r\n- [[id:rt-id-206][One]]\r\n** Deeper\r\n- [[id:rt-id-207][Two]]',
  },
  {
    name: 'blank-runs-and-whitespace',
    why: 'blank-line runs, trailing spaces and tabs under and between headings',
    text: '#+title: Space\n\n\n* One   \nbody with trailing spaces   \n\t\ttabbed\n\n\n\n* Two\n\n\n** Three\n\n\n',
  },
  {
    name: 'unicode',
    why: 'non-ASCII headings and bodies (byte offsets differ from UTF-16 offsets)',
    text: '#+title: Café ☕\n\n* Tâche ✓ :été:\nDéjà vu — “quotes”, 日本語, 🙂 emoji.\n\n** 子項目\nBody 🙂.\n\n* Fin\n',
  },
  {
    name: 'bare-stars-and-odd-headings',
    why: 'bare "*" lines, "*\\t" and stars without a space are not headings; keyword/priority/tag headings are',
    text: '#+title: Odd\n\n*\n*\ttab star\n*notheading\n* TODO [#A] Real :t1:t2:\nBody.\n**\n** DONE Child ~code~\nChild.\n',
  },
  {
    name: 'deep-levels',
    why: 'levels jump (1 to 4), siblings after a deep subtree, a level-3 heading after a level-1',
    text: '#+title: Deep\n\n* L1\n**** L4 skipped levels\ndeep body\n*** L3\nbody\n** L2\nbody\n* L1 again\n*** L3 right under L1\n',
  },
  {
    name: 'nasty-paste-characters',
    why: 'NUL, BOM, NBSP, U+2028 and a lone surrogate in headings and bodies (clipboard junk) stay byte-exact',
    text: '#+title: Paste\n\n* One\u00a0nbsp heading\nbody\u0000nul\u2028ls\n\u00a0\n* Two \ud800 lone\n\u00a0\n\ufeff* BOM-prefixed is no heading\nend\n',
  },
  {
    name: 'single-heading',
    why: 'the smallest note with a heading',
    text: '* A\n',
  },
  {
    name: 'single-heading-no-newline',
    why: 'the smallest note, no final break',
    text: '* A',
  },
  {
    name: 'empty',
    why: 'an empty file',
    text: '',
  },
  {
    name: 'only-newline',
    why: 'a file of one blank line',
    text: '\n',
  },
];

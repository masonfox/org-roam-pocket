// Invented files for the subtree tests and the Emacs oracle (section-actions).

/** A journal day: drawer, keywords, blank lines between topics, three levels, two node headings. */
export const JOURNAL_DAY = [
  ':PROPERTIES:',
  ':ID:       2026-12-14',
  ':END:',
  '#+title: December, 14 2026 (Mon)',
  '#+filetags: :journal:daily:',
  '',
  '* Frost :garden:',
  'Hard frost overnight.',
  '',
  '** Beds',
  '- [X] cover the chard',
  '',
  '*** North bed',
  'Fleece pegged down.',
  '** Greenhouse',
  ':PROPERTIES:',
  ':ID:       node-greenhouse',
  ':END:',
  'Heater held.',
  '',
  '',
  '* Kitchen',
  'SCHEDULED: <2026-12-15 Tue>',
  ':PROPERTIES:',
  ':ID:       node-kitchen',
  ':END:',
  'Soup.',
  '',
  '* Sowing',
  'Two modules.',
  '',
].join('\n');

/** A plain note: preamble text, uneven level jumps, no final line break. */
export const PLAIN_NOTE = [
  '#+title: Compost basics',
  '',
  'Intro text before any heading.',
  '',
  '* Bins',
  '** Wire bin',
  '**** Lid',
  '**** Base',
  '*** Leaves',
  '*** Twigs',
  '** Pallet bin',
  '',
  '* Ratios',
  'Thirty to one.',
  '#+begin_example',
  '  30:1',
  '#+end_example',
  '* Troubleshooting',
  'Smells sour: add browns.',
].join('\n');

export const SUBTREE_CASES: readonly { name: string; text: string }[] = [
  { name: 'journal day', text: JOURNAL_DAY },
  { name: 'journal day, CRLF', text: JOURNAL_DAY.replaceAll('\n', '\r\n') },
  { name: 'journal day, no final line break', text: JOURNAL_DAY.slice(0, -1) },
  { name: 'plain note, no final line break', text: PLAIN_NOTE },
  { name: 'plain note, final line break', text: `${PLAIN_NOTE}\n` },
  { name: 'plain note, trailing blank lines', text: `${PLAIN_NOTE}\n\n\n` },
  { name: 'heading first, blank lines between', text: '* a\n\n* b\n\n\n* c' },
  { name: 'no blank lines, no final line break', text: '* a\n* b\n* c' },
  {
    name: 'CRLF, no final line break',
    text: '#+title: x\r\n\r\n* a\r\nA\r\n\r\n* b\r\nB',
  },
  { name: 'first heading deeper than the next', text: '** a\n** b\n* c\n** d\n' },
  { name: 'level falls under no parent', text: '*** a\n** b\n** c\n**** d\n** e\n' },
  // The same two with a line before the first heading: org refuses these moves.
  { name: 'first heading deeper, after a preamble', text: 'x\n** a\n** b\n* c\n** d\n' },
  { name: 'level falls, after a preamble', text: 'x\n*** a\n** b\n** c\n**** d\n** e\n' },
  { name: 'empty titles and drawers', text: '* \n:PROPERTIES:\n:ID: x\n:END:\n* b\n** \n** d' },
  // org glues a subtree moved past this onto the spaces (subtree-golden.test.ts).
  { name: 'ends in a line of spaces, no line break', text: '* a\nA\n* b\n   ' },
  { name: 'non-ASCII', text: '* Émile 🌱\ntext ✓\n* 東京\n** ñ\n' },
];

/** Moves tried for every heading of every case (refusals included). */
export const ORACLE_STEPS = [-3, -2, -1, 1, 2, 3] as const;

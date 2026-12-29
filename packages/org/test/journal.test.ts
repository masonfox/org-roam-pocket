// Task 9.1: journal file text, title and appends (specs/journal-today; design D12).
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  appendFallbackTopic,
  topicSubtree,
  isPureAppend,
  addDays,
  appendTopic,
  appendUnderTopic,
  dayIdOf,
  dayNodeOf,
  entryLines,
  fileIdOf,
  findTopic,
  indexCorpus,
  dayOutline,
  linkIdOf,
  journalHeadings,
  journalPath,
  journalFileDay,
  journalTitle,
  lineEndingOf,
  newJournalText,
  nodeTypes,
  parseDayId,
  relocateTopic,
  JOURNAL_LIMITS,
  journalLengthProblem,
  topicProblem,
  subtopicOf,
  headingSections,
  findSection,
  sectionText,
  spliceSection,
  editedSection,
  underProblem,
} from '../src/index';
import { applyJournalCase } from './journal-golden';
import { JOURNAL_CASES } from './journal-cases';

const fixtures = fileURLToPath(new URL('../../../fixtures/journal/', import.meta.url));
const read = (p: string) => readFileSync(`${fixtures}${p}`, 'utf8');

const TWO_TOPICS =
  ':PROPERTIES:\n:ID:       2026-12-13\n:END:\n#+title: December, 13 2026 (Sun)\n' +
  '#+filetags: :journal:daily:\n\n* Sample topic\nFirst line.\n\n* Second topic\nMore.\n';

describe('spec: Journal file shape', () => {
  it('spec: New journal file text', () => {
    expect(journalPath('2026-12-13')).toBe('journal/2026-12-13.org');
    expect(newJournalText('2026-12-13', { heading: 'Sample topic' })).toBe(
      ':PROPERTIES:\n:ID:       2026-12-13\n:END:\n#+title: December, 13 2026 (Sun)\n' +
        '#+filetags: :journal:daily:\n\n* Sample topic\n\n',
    );
  });

  it('task 4.6: journalFileDay is journalPath\u2019s inverse, null for anything else', () => {
    expect(journalFileDay('journal/2026-12-13.org')).toBe('2026-12-13');
    expect(journalFileDay('notes/garden.org')).toBeNull();
    expect(journalFileDay('journal/not-a-date.org')).toBeNull();
    expect(journalFileDay('journal/2026-13-40.org')).toBeNull();
  });

  it('a new day with body lines: each on its own line, blank lines at the ends dropped', () => {
    expect(
      newJournalText('2026-12-13', { heading: '  Sample topic ', body: '\n\nOne\n\n  two\n\n' }),
    ).toMatch(/\n\n\* Sample topic\nOne\n\n {2}two\n\n$/u);
  });
});

describe('spec: Journal title format', () => {
  it('spec: Single-digit day', () => {
    expect(journalTitle('2026-12-05')).toBe('December, 05 2026 (Sat)');
  });

  it('every month name in English, the comma kept, the weekday abbreviated', () => {
    const titles = Array.from({ length: 12 }, (_, m) =>
      journalTitle({ year: 2027, month: m + 1, day: 1 }),
    );
    expect(titles).toEqual([
      'January, 01 2027 (Fri)',
      'February, 01 2027 (Mon)',
      'March, 01 2027 (Mon)',
      'April, 01 2027 (Thu)',
      'May, 01 2027 (Sat)',
      'June, 01 2027 (Tue)',
      'July, 01 2027 (Thu)',
      'August, 01 2027 (Sun)',
      'September, 01 2027 (Wed)',
      'October, 01 2027 (Fri)',
      'November, 01 2027 (Mon)',
      'December, 01 2027 (Wed)',
    ]);
    expect(journalTitle('2028-02-29')).toBe('February, 29 2028 (Tue)');
  });

  it('day IDs: only real dates', () => {
    expect(parseDayId('2026-02-29')).toBeNull();
    expect(parseDayId('2028-02-29')).toEqual({ year: 2028, month: 2, day: 29 });
    expect(parseDayId('2026-1-05')).toBeNull();
    expect(parseDayId('2026-13-01')).toBeNull();
    expect(() => journalPath('../x')).toThrow();
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(dayIdOf(new Date(2026, 0, 9, 23, 59))).toBe('2026-01-09');
  });
});

describe('spec: Add a topic', () => {
  it('spec: Append at the end', () => {
    const out = appendTopic(TWO_TOPICS, { heading: 'Another topic' });
    expect(out).toBe(`${TWO_TOPICS}\n* Another topic\n\n`);
    const heads = journalHeadings(out);
    expect(heads.at(-1)?.line).toBe('* Another topic');
  });

  it('a file without a final line break gets one before the topic', () => {
    expect(appendTopic('* A\nx', { heading: 'B', body: 'y' })).toBe('* A\nx\n\n* B\ny\n\n');
  });

  it('trailing blank lines stay as they are (open item 1)', () => {
    expect(appendTopic('* A\nx\n\n\n', { heading: 'B' })).toBe('* A\nx\n\n\n* B\n\n');
  });

  it('a CRLF file gets CRLF lines; an LF file LF lines', () => {
    expect(appendTopic('* A\r\nx\r\n', { heading: 'B', body: 'one\ntwo' })).toBe(
      '* A\r\nx\r\n\r\n* B\r\none\r\ntwo\r\n\r\n',
    );
    expect(lineEndingOf('a\nb\r\n')).toBe('\n');
    expect(lineEndingOf('a\r\nb\n')).toBe('\r\n');
    expect(lineEndingOf('no break')).toBe('\n');
  });
});

describe('spec: A blank line around every added block (Mason, 2026-12-23)', () => {
  const A = { ordinal: 0, line: '* A' };

  it('a topic after body text: one blank line before it and one after it', () => {
    expect(appendTopic('* A\nbody\n', { heading: 'B', body: 'text' })).toBe(
      '* A\nbody\n\n* B\ntext\n\n',
    );
  });

  it('a subtopic mid-file, before a heading of the same or a higher level', () => {
    expect(appendUnderTopic('* A\n** S\nbody\n** T\n', { ordinal: 1, line: '** S' }, 'x')).toBe(
      '* A\n** S\nbody\n\n*** x\n\n** T\n',
    );
    expect(appendUnderTopic('* A\n** S\nbody\n* B\n', A, 'x')).toBe(
      '* A\n** S\nbody\n\n** x\n\n* B\n',
    );
  });

  it('a subtopic at the end of the file', () => {
    expect(appendUnderTopic('* A\nbody\n', A, 'x')).toBe('* A\nbody\n\n** x\n\n');
  });

  it('two appends in a row leave one blank line between them', () => {
    const topics = appendTopic(appendTopic('* A\n', { heading: 'B' }), { heading: 'C' });
    expect(topics).toBe('* A\n\n* B\n\n* C\n\n');
    const once = appendUnderTopic('* A\n* Z\n', A, 'x') as string;
    expect(appendUnderTopic(once, A, 'y')).toBe('* A\n\n** x\n\n** y\n\n* Z\n');
    // A new topic right after a subtopic added at the end.
    const under = appendUnderTopic('* A\n', A, 'x') as string;
    expect(appendTopic(under, { heading: 'B' })).toBe('* A\n\n** x\n\n* B\n\n');
  });

  it('an already blank-separated file: nothing doubled, whitespace-only lines count', () => {
    expect(appendTopic('* A\n\n', { heading: 'B' })).toBe('* A\n\n* B\n\n');
    expect(appendTopic('* A\n  \n', { heading: 'B' })).toBe('* A\n  \n* B\n\n');
    expect(appendUnderTopic('* A\nx\n\n* B\n', A, 'y')).toBe('* A\nx\n\n** y\n\n* B\n');
    expect(appendUnderTopic('* A\nx\n\n\n* B\n', A, 'y')).toBe('* A\nx\n\n** y\n\n\n* B\n');
    expect(appendUnderTopic('* A\nx\n\t\n', A, 'y')).toBe('* A\nx\n\n** y\n\t\n');
  });

  it('CRLF: the blank lines are CRLF too', () => {
    expect(appendTopic('* A\r\nx\r\n', { heading: 'B' })).toBe('* A\r\nx\r\n\r\n* B\r\n\r\n');
    expect(appendUnderTopic('* A\r\nx\r\n\r\n* B\r\n', A, 'y')).toBe(
      '* A\r\nx\r\n\r\n** y\r\n\r\n* B\r\n',
    );
  });

  it('no final line break', () => {
    expect(appendTopic('* A\nx', { heading: 'B' })).toBe('* A\nx\n\n* B\n\n');
    expect(appendTopic('* A\n', { heading: 'B' })).toBe('* A\n\n* B\n\n');
    expect(appendUnderTopic('* A\r\nx', A, 'y')).toBe('* A\r\nx\r\n\r\n** y\r\n\r\n');
  });

  it('lone CR breaks: the new LF does not fuse with the CR and eat the blank line', () => {
    expect(appendTopic('* A\rbody\r', { heading: 'B' })).toBe('* A\rbody\r\n\n* B\n\n');
    expect(appendUnderTopic('* A\rbody\r* C\r', A, 'x')).toBe('* A\rbody\r\n\n** x\n\n* C\r');
    // Already blank: nothing more than the one blank line.
    expect(appendTopic('* A\r\r', { heading: 'B' })).toBe('* A\r\r\n* B\n\n');
  });

  it('an empty file gets no leading blank line', () => {
    expect(appendTopic('', { heading: 'B' })).toBe('* B\n\n');
  });

  it('a new day: a blank line before the topic and one after it, then no doubling', () => {
    const header = `:PROPERTIES:\n:ID:       2026-12-13\n:END:\n#+title: December, 13 2026 (Sun)\n#+filetags: :journal:daily:\n\n`;
    const day = newJournalText('2026-12-13', { heading: 'A', body: 'x' });
    expect(day).toBe(`${header}* A\nx\n\n`);
    expect(appendTopic(day, { heading: 'B' })).toBe(`${header}* A\nx\n\n* B\n\n`);
  });
});

describe('spec: Add under an existing topic (a subtopic: Mason, 2026-12-16)', () => {
  it('spec: Append to a topic: a child heading one level below, the first line its heading', () => {
    const out = appendUnderTopic(
      TWO_TOPICS,
      { ordinal: 0, line: '* Sample topic' },
      'Added\nWith a line of text.',
    );
    expect(out).toBe(
      TWO_TOPICS.replace('First line.\n', 'First line.\n\n** Added\nWith a line of text.\n'),
    );
    // After the topic's last body line, before the second heading.
    const lines = (out as string).split('\n');
    expect(lines.indexOf('** Added')).toBe(lines.indexOf('First line.') + 2);
    expect(lines.indexOf('** Added')).toBeLessThan(lines.indexOf('* Second topic'));
  });

  it('a topic with nothing beneath: right after its heading line', () => {
    expect(appendUnderTopic('* A\n* B\n', { ordinal: 0, line: '* A' }, 'x')).toBe(
      '* A\n\n** x\n\n* B\n',
    );
  });

  it('a topic with body text and no children: after the body', () => {
    expect(appendUnderTopic('* A\none\ntwo\n* B\n', { ordinal: 0, line: '* A' }, 'x')).toBe(
      '* A\none\ntwo\n\n** x\n\n* B\n',
    );
  });

  it('the last topic at the end of a file without a final line break', () => {
    expect(appendUnderTopic('* A\nx', { ordinal: 0, line: '* A' }, 'y')).toBe('* A\nx\n\n** y\n\n');
  });

  it('a topic with children: after its last descendant, existing children keep their order (open item 2)', () => {
    const text = '* A\na\n** A1\nb\n*** A1a\nc\n** A2\n\n* B\n';
    expect(appendUnderTopic(text, { ordinal: 0, line: '* A' }, 'z')).toBe(
      '* A\na\n** A1\nb\n*** A1a\nc\n** A2\n\n** z\n\n* B\n',
    );
    // Deeper levels: under a level-2 heading a level-3 one, before its sibling.
    expect(appendUnderTopic(text, { ordinal: 1, line: '** A1' }, 'z\nbody')).toBe(
      '* A\na\n** A1\nb\n*** A1a\nc\n\n*** z\nbody\n\n** A2\n\n* B\n',
    );
    // And a level-4 one under a level-3 one.
    expect(appendUnderTopic(text, { ordinal: 2, line: '*** A1a' }, 'z')).toBe(
      '* A\na\n** A1\nb\n*** A1a\nc\n\n**** z\n\n** A2\n\n* B\n',
    );
  });

  it('CRLF: the subtopic and its text with CRLF, every other byte kept', () => {
    expect(appendUnderTopic('* A\r\nx\r\n* B\r\n', { ordinal: 0, line: '* A' }, 'y\nbody')).toBe(
      '* A\r\nx\r\n\r\n** y\r\nbody\r\n\r\n* B\r\n',
    );
  });

  it('the typed text: first line the heading (trimmed), the rest its body', () => {
    expect(subtopicOf('\n  Heading  \nline one\n\nline two\n')).toEqual({
      heading: '  Heading  ',
      body: 'line one\n\nline two',
    });
    expect(appendUnderTopic('* A\n', { ordinal: 0, line: '* A' }, '  Heading  \nline')).toBe(
      '* A\n\n** Heading\nline\n\n',
    );
  });

  it('headings as the parser reads them: `* ` at a line start is one even inside a block', () => {
    // Org ends a block at a heading (fixtures/edge-notes "a heading inside a would-be block").
    const text = '* A\n#+begin_example\n* inside\n#+end_example\n* B\n';
    expect(journalHeadings(text).map((h) => h.line)).toEqual(['* A', '* inside', '* B']);
    // A bare `*` line is not a heading.
    expect(journalHeadings('* A\n*\n* B\n').map((h) => h.line)).toEqual(['* A', '* B']);
  });

  it('a topic is named by its ordinal and its exact line: anything else is not found', () => {
    expect(appendUnderTopic(TWO_TOPICS, { ordinal: 0, line: '* Second topic' }, 'x')).toBeNull();
    expect(appendUnderTopic(TWO_TOPICS, { ordinal: 5, line: '* Sample topic' }, 'x')).toBeNull();
    expect(findTopic(TWO_TOPICS, { ordinal: 1, line: '* Second topic' })?.level).toBe(1);
  });

  it('relocating a topic in a newer text: the one heading with the same path', () => {
    const base = '* G\na\n* H\nb\n';
    const current = '* New\n* G\na\n* H\nb\n';
    expect(relocateTopic(base, current, { ordinal: 1, line: '* H' })).toEqual({
      ordinal: 2,
      line: '* H',
    });
    expect(relocateTopic(base, '* G\na\n', { ordinal: 1, line: '* H' })).toBeNull();
    // A unique path stays found when the same line is added elsewhere.
    expect(
      relocateTopic('* Garden\n** Tasks\n', '* Shed\n** Tasks\n* Garden\n** Tasks\n', {
        ordinal: 1,
        line: '** Tasks',
      }),
    ).toEqual({ ordinal: 3, line: '** Tasks' });
  });

  it('a heading path that repeats is never told apart by its order (review round 2, QB)', () => {
    // Repeated in base: even an unchanged-looking shift is not trusted.
    expect(
      relocateTopic('* G\na\n* G\nb\n', '* New\n* G\na\n* G\nb\n', { ordinal: 1, line: '* G' }),
    ).toBeNull();
    // Two Plot parents reordered: counts and ancestry match, the place does not.
    const north = '* Plot\nnorth\n** Tasks\n';
    const south = '* Plot\nsouth\n** Tasks\n';
    expect(
      relocateTopic(`${north}${south}`, `${south}${north}`, { ordinal: 1, line: '** Tasks' }),
    ).toBeNull();
    // The first Tasks deleted, a new one appended.
    expect(
      relocateTopic(
        '* Tasks\n* Garden\n* Tasks\n* Shed\n',
        '* Garden\n* Tasks\n* Shed\n* Tasks\n',
        {
          ordinal: 0,
          line: '* Tasks',
        },
      ),
    ).toBeNull();
    // Unique in base, repeated now: not told either.
    expect(
      relocateTopic('* Tasks\n* Garden\n', '* Tasks\n* Garden\n* Tasks\n', {
        ordinal: 0,
        line: '* Tasks',
      }),
    ).toBeNull();
  });

  it('never a guess between identical headings (review round 1, PF)', () => {
    const base = '* Garden\n** Tasks\n* Kitchen\n** Tasks\n';
    // The first Tasks's subtree deleted: the other one is not it.
    expect(
      relocateTopic(base, '* Kitchen\n** Tasks\n', { ordinal: 1, line: '** Tasks' }),
    ).toBeNull();
    // Moved under another heading: not the same place either.
    expect(
      relocateTopic('* Garden\n** Tasks\n', '* Shed\n** Tasks\n', { ordinal: 1, line: '** Tasks' }),
    ).toBeNull();
    // Unchanged around it: found.
    expect(relocateTopic(base, `* New\n${base}`, { ordinal: 3, line: '** Tasks' })).toEqual({
      ordinal: 4,
      line: '** Tasks',
    });
  });
});

describe("a plus on every heading (Mason's decision, 2026-12-16): level+1 at the end of that subtree", () => {
  const DAY = [
    '#+title: Sample',
    '* One',
    'Body one.',
    '** Two',
    '*** Three',
    'Body three.',
    '**** Four',
    '** Two b',
    '* Last',
    '*** Deep under last',
    '',
  ].join('\n');
  const at = (line: string) => {
    const h = journalHeadings(DAY).find((x) => x.line === line);
    if (!h) throw new Error(line);
    return { ordinal: h.ordinal, line: h.line };
  };

  it('level 1 with children: ** after its last descendant, before the next * heading', () => {
    expect(appendUnderTopic(DAY, at('* One'), 'New\nIts text.')).toBe(
      DAY.replace('** Two b\n', '** Two b\n\n** New\nIts text.\n\n'),
    );
  });

  it('level 2 with children: *** after its last descendant (a ****), before the next **', () => {
    expect(appendUnderTopic(DAY, at('** Two'), 'New')).toBe(
      DAY.replace('**** Four\n', '**** Four\n\n*** New\n\n'),
    );
  });

  it('level 3 with a child: **** after it', () => {
    expect(appendUnderTopic(DAY, at('*** Three'), 'New')).toBe(
      DAY.replace('**** Four\n', '**** Four\n\n**** New\n\n'),
    );
  });

  it('level 2 without children: *** right after its line', () => {
    expect(appendUnderTopic(DAY, at('** Two b'), 'New')).toBe(
      DAY.replace('** Two b\n', '** Two b\n\n*** New\n\n'),
    );
  });

  it('the heading last in the file (and one without a final newline)', () => {
    expect(appendUnderTopic(DAY, at('* Last'), 'New')).toBe(`${DAY}\n** New\n\n`);
    expect(appendUnderTopic(DAY, at('*** Deep under last'), 'New')).toBe(`${DAY}\n**** New\n\n`);
    const bare = DAY.slice(0, -1);
    expect(appendUnderTopic(bare, at('* Last'), 'New')).toBe(`${bare}\n\n** New\n\n`);
  });

  it("CRLF: the new lines in the file's own line breaks, every other byte kept", () => {
    const crlf = DAY.replace(/\n/gu, '\r\n');
    const h = journalHeadings(crlf).find((x) => x.line.replace(/\r$/u, '') === '** Two');
    expect(h).toBeDefined();
    expect(appendUnderTopic(crlf, { ordinal: h!.ordinal, line: h!.line }, 'New\nIts text.')).toBe(
      crlf.replace('**** Four\r\n', '**** Four\r\n\r\n*** New\r\nIts text.\r\n\r\n'),
    );
  });
});

describe('what may be typed (open item 4)', () => {
  it('a heading is one non-empty line', () => {
    expect(topicProblem({ heading: '  ' })).toBe('empty-heading');
    expect(topicProblem({ heading: 'a\nb' })).toBe('heading-line-break');
    expect(topicProblem({ heading: 'a\tb' })).toBe('control');
    expect(topicProblem({ heading: '*bold* start' })).toBeNull();
  });

  it('a line that would change the outline is refused, not escaped', () => {
    expect(topicProblem({ heading: 'A', body: '  #+begin_src' })).toBe('structure');
    expect(underProblem('Subtopic\n* shallower')).toBe('structure');
    expect(underProblem('Subtopic\n** shallower', 3)).toBe('structure');
    expect(underProblem('Subtopic\n#+begin_quote')).toBe('structure');
    expect(underProblem('Subtopic\n#+end_quote')).toBe('structure');
    expect(underProblem('Subtopic\n#+begin_quote\n#+begin_quote\n#+end_quote')).toBe('structure');
    expect(underProblem('Subtopic\n#+begin_quote\n*** a\n#+end_quote')).toBe('structure');
    expect(topicProblem({ heading: '**' })).toBe('empty-heading');
    expect(underProblem('** a heading first')).toBe('empty-heading');
    expect(underProblem('Subtopic\twith a tab')).toBe('control');
    expect(underProblem('*bold* is fine\n- a list\n  indented * star')).toBeNull();
    expect(underProblem('#hash is fine')).toBeNull();
    expect(underProblem('\n \n')).toBe('empty-text');
    expect(() => appendTopic('', { heading: 'A', body: '#+title: B' })).toThrow();
  });

  it('a new entry cannot bring an ID with it', () => {
    // Directly under the entry's own heading, too.
    const own = ':PROPERTIES:\n:ID: taken\n:END:';
    expect(topicProblem({ heading: 'A', body: own })).toBe('structure');
    expect(underProblem(`Sub\n${own.toLowerCase()}`)).toBe('structure');
    for (const id of [':ID: taken', '  :id:  taken', ':ID+: taken']) {
      const text = `Sub\n** Other\n:PROPERTIES:\n${id}\n:END:`;
      expect(underProblem(text), id).toBe('structure');
      expect(topicProblem({ heading: 'A', body: `* B\nwords\n${id}` }), id).toBe('structure');
    }
    expect(underProblem('Sub\n** Other\nthe :ID: of it')).toBeNull();
  });

  it('a whole quote block and headings at the entry level or deeper are written as typed', () => {
    const quote = 'Subtopic\n#+begin_quote\nStill water.\n#+END_QUOTE';
    expect(underProblem(quote)).toBeNull();
    expect(underProblem('Subtopic\n** sibling\n*** child')).toBeNull();
    expect(topicProblem({ heading: 'A', body: '* B\n** C' })).toBeNull();
    const day = '* Pond\n** Old\n\n* Shed\n';
    const target = { ordinal: 0, line: '* Pond' };
    expect(appendUnderTopic(day, target, `${quote}\n** Next`)).toBe(
      '* Pond\n** Old\n\n** Subtopic\n#+begin_quote\nStill water.\n#+END_QUOTE\n** Next\n\n* Shed\n',
    );
    // Under a deeper heading the same "**" would climb out of it.
    const deep = '* Pond\n** Old\n';
    expect(() => appendUnderTopic(deep, { ordinal: 1, line: '** Old' }, 'S\n** out')).toThrow();
  });

  it('typed line breaks of any kind are read as lines', () => {
    expect(entryLines('a\r\nb\rc\n')).toEqual(['a', 'b', 'c']);
  });
});

describe('spec: Existing duplicate IDs', () => {
  it('spec: UUID-ID journal file', () => {
    const before = read('before/journal/2026-11-25.org');
    const out = appendTopic(before, { heading: 'Pond' });
    expect(out.startsWith(before)).toBe(true);
    expect(fileIdOf(out)).toBe(`cccccccc-0000-4000-8000-${'000000000091'}`);
  });

  it('a day is found by its path whatever its ID, else by the date ID', () => {
    const nodes = [
      { id: `cccccccc-0000-4000-8000-${'000000000091'}`, file: 'journal/2026-11-25.org', level: 0 },
      { id: '2026-11-26', file: 'daily/2026-11-26.org', level: 0 },
      { id: '2026-11-27', file: 'journal/2026-11-27.org', level: 1 },
    ];
    expect(dayNodeOf(nodes, '2026-11-25')?.file).toBe('journal/2026-11-25.org');
    expect(dayNodeOf(nodes, '2026-11-26')?.file).toBe('daily/2026-11-26.org');
    expect(dayNodeOf(nodes, '2026-11-27')).toBeNull();
  });
});

describe('golden files (fixtures/journal)', () => {
  for (const c of JOURNAL_CASES) {
    it(`${c.day}: ${c.shows}`, () => {
      const before = c.before ? read(`before/journal/${c.day}.org`) : null;
      expect(existsSync(`${fixtures}before/journal/${c.day}.org`)).toBe(c.before);
      const out = applyJournalCase(c, before);
      expect(out).toBe(read(`notes/journal/${c.day}.org`));
      // Every byte of the old file is kept, in place: only additions.
      if (before !== null) {
        const kept = before.replace(/\r?\n$/u, '');
        expect(out.startsWith(kept) || c.steps.some((s) => s.kind === 'under')).toBe(true);
      }
    });
  }

  it('the CRLF golden really is CRLF (git keeps it: .gitattributes)', () => {
    const text = read('notes/journal/2026-11-24.org');
    expect(text.split('\r\n').length).toBe(text.split('\n').length);
  });

  it("the goldens index with the app's indexer as journal days: title, ID, tags", () => {
    const files = JOURNAL_CASES.map((c) => ({
      path: `journal/${c.day}.org`,
      text: read(`notes/journal/${c.day}.org`),
    }));
    const index = indexCorpus(files);
    const types = nodeTypes(index);
    for (const c of JOURNAL_CASES) {
      const node = index.nodes.find((n) => n.file === `journal/${c.day}.org` && n.level === 0);
      expect(node?.id).toBe(c.id);
      expect(node?.title).toBe(journalTitle(c.day));
      expect(node?.tags).toEqual(c.id === c.day ? ['journal', 'daily'] : ['journal']);
      expect(types.get(c.id)).toBe('journal');
    }
  });
});

describe('spec: Edit a heading in place (sections: Mason, 2026-12-16)', () => {
  const DAY = [
    ':PROPERTIES:',
    ':ID:       2026-12-14',
    ':END:',
    '#+title: December, 14 2026 (Mon)',
    '',
    '* First',
    'one',
    '** Child',
    'two',
    '*** Grandchild',
    'three',
    '',
    '* Middle',
    'four',
    '* Last',
    'five',
    '',
  ].join('\n');
  const at = (line: string) => {
    const s = headingSections(DAY).find((x) => x.line === line);
    if (!s) throw new Error(line);
    return s;
  };
  /** Replaces the section, then checks every byte outside it is kept. */
  const edit = (text: string, line: string, field: string) => {
    const s = headingSections(text).find((x) => x.line === line)!;
    const out = spliceSection(text, s, field);
    expect(out.slice(0, s.from)).toBe(text.slice(0, s.from));
    expect(out.slice(out.length - (text.length - s.end))).toBe(text.slice(s.end));
    return out;
  };

  it('a section is the heading and its own text, up to its first child or the next heading', () => {
    expect(sectionText(DAY, at('* First'))).toBe('* First\none');
    expect(sectionText(DAY, at('** Child'))).toBe('** Child\ntwo');
    // Trailing blank lines belong to the section; only its last line break is outside.
    expect(sectionText(DAY, at('*** Grandchild'))).toBe('*** Grandchild\nthree\n');
    expect(sectionText(DAY, at('* Last'))).toBe('* Last\nfive');
    expect(findSection(DAY, { ordinal: 1, line: '** Child' })?.level).toBe(2);
    expect(findSection(DAY, { ordinal: 1, line: '* First' })).toBeNull();
  });

  it('the first section: only its bytes change', () => {
    expect(edit(DAY, '* First', '* First\none, edited')).toBe(
      DAY.replace('* First\none\n', '* First\none, edited\n'),
    );
  });

  it('a middle section', () => {
    expect(edit(DAY, '* Middle', '* Middle renamed\nfour\nmore')).toBe(
      DAY.replace('* Middle\nfour\n', '* Middle renamed\nfour\nmore\n'),
    );
  });

  it('the last section', () => {
    expect(edit(DAY, '* Last', '* Last\nfive\nsix')).toBe(DAY.replace('five\n', 'five\nsix\n'));
  });

  it('a section with children: the children are not part of it and stay as they are', () => {
    const out = edit(DAY, '* First', '* First :tag:\nchanged');
    expect(out).toContain('* First :tag:\nchanged\n** Child\ntwo\n*** Grandchild\nthree\n');
  });

  it('a deeply nested section', () => {
    expect(edit(DAY, '*** Grandchild', '*** Grandchild\nthree, then three and a half\n')).toBe(
      DAY.replace('three\n', 'three, then three and a half\n'),
    );
  });

  it('CRLF: the field keeps its \\r, the line break after the section is kept', () => {
    const crlf = '* A\r\nx\r\n* B\r\ny\r\n';
    const a = headingSections(crlf)[0]!;
    expect(sectionText(crlf, a)).toBe('* A\r\nx');
    expect(edit(crlf, '* A', '* A\r\nx\r\nnew')).toBe('* A\r\nx\r\nnew\r\n* B\r\ny\r\n');
  });

  it('a file without a final line break', () => {
    const text = '* A\nx\n* B\ny';
    expect(sectionText(text, headingSections(text)[1]!)).toBe('* B\ny');
    expect(edit(text, '* B', '* B\ny\nz')).toBe('* A\nx\n* B\ny\nz');
  });

  it('text that changes structure is saved as typed (open item 21)', () => {
    expect(edit(DAY, '* Middle', '* Middle\nfour\n* New top\nfive?')).toBe(
      DAY.replace('* Middle\nfour\n', '* Middle\nfour\n* New top\nfive?\n'),
    );
  });

  it('the section a draft changed, found from its base text', () => {
    const edited = DAY.replace('four\n', 'four and more\n');
    expect(editedSection(DAY, edited)).toEqual({
      section: at('* Middle'),
      field: '* Middle\nfour and more',
    });
    // Changes in two sections: no single section.
    expect(editedSection(DAY, edited.replace('five', 'FIVE'))).toBeNull();
    expect(editedSection(DAY, DAY)).toBeNull();
  });
});

describe('dayOutline (review round 1: one parse, one pass)', () => {
  it('heads, subtree ends, sections and names from one parse, as the separate functions give them', () => {
    const text = [
      ':PROPERTIES:',
      ':ID:       2026-12-14',
      ':END:',
      '#+title: Sample',
      '* TODO Frost :garden:',
      'Cold.',
      '** Beds',
      '*** North bed',
      'Covered.',
      '** Paths',
      '* Kitchen',
      'Notes:',
      '** Pantry',
      'Flour.',
      '*** Deep under Kitchen',
      '* Last',
      '',
    ].join('\n');
    const o = dayOutline(text);
    expect(o.heads).toEqual(journalHeadings(text));
    expect(o.sections).toEqual(headingSections(text));
    expect(o.heads.map((h) => [h.line, h.lineNo, h.endLine])).toEqual([
      ['* TODO Frost :garden:', 4, 10],
      ['** Beds', 6, 9],
      ['*** North bed', 7, 9],
      ['** Paths', 9, 10],
      ['* Kitchen', 10, 15],
      ['** Pantry', 12, 15],
      ['*** Deep under Kitchen', 14, 15],
      ['* Last', 15, 16],
    ]);
    expect(o.names).toEqual([
      'Frost',
      'Beds',
      'North bed',
      'Paths',
      'Kitchen',
      'Pantry',
      'Deep under Kitchen',
      'Last',
    ]);
    expect(o.doc.blocks.filter((b) => b.t === 'heading')).toHaveLength(8);
  });

  it('a long day: subtree ends found in one pass (siblings do not rescan the rest)', () => {
    const text = Array.from({ length: 3000 }, (_, i) => `${'*'.repeat((i % 3) + 1)} H${i}\n`).join(
      '',
    );
    const o = dayOutline(text);
    expect(o.heads).toHaveLength(3000);
    // Each level-1 heading's subtree ends at the next level-1 heading.
    expect(o.heads[0]?.endLine).toBe(3);
    expect(o.heads[2997]?.endLine).toBe(3000);
    expect(o.heads[1]?.endLine).toBe(3);
  });
});

describe('linkIdOf (Q108: a journal day is linked by its date)', () => {
  it('the date for the file at journal/<date>.org, whatever its ID; any other node its own ID', () => {
    const uuid = `cccccccc-0000-4000-8000-${'000000000011'}`;
    expect(linkIdOf({ id: uuid, file: 'journal/2026-12-11.org', level: 0 })).toBe('2026-12-11');
    expect(linkIdOf({ id: '2026-12-11', file: 'journal/2026-12-11.org', level: 0 })).toBe(
      '2026-12-11',
    );
    // A heading in a day, a day filed elsewhere (its own ID), and other notes keep their IDs.
    expect(linkIdOf({ id: uuid, file: 'journal/2026-12-11.org', level: 1 })).toBe(uuid);
    expect(linkIdOf({ id: '2026-12-02', file: 'daily/2026-12-02.org', level: 0 })).toBe(
      '2026-12-02',
    );
    expect(linkIdOf({ id: uuid, file: 'journal/notes.org', level: 0 })).toBe(uuid);
    expect(linkIdOf({ id: uuid, file: 'permanent/2026-12-11.org', level: 0 })).toBe(uuid);
  });
});

describe("topicSubtree (batch 11: a queued subtopic's place)", () => {
  it('the topic and everything beneath it, to the end of its last non-blank line (without its break)', () => {
    const text = '#+title: Day\n* One\nText.\n** Child\nMore.\n\n* Two\nOther.\n';
    expect(topicSubtree(text, { ordinal: 0, line: '* One' })).toBe('* One\nText.\n** Child\nMore.');
    expect(topicSubtree(text, { ordinal: 2, line: '* Two' })).toBe('* Two\nOther.');
    expect(topicSubtree(text, { ordinal: 0, line: '* Gone' })).toBeNull();
    // A topic added after it, or a final newline added, leaves it the same.
    const two = { ordinal: 0, line: '* Two' };
    expect(topicSubtree('* Two\nOther.\n* Three\n', two)).toBe('* Two\nOther.');
    expect(topicSubtree('* Two\nOther.', two)).toBe('* Two\nOther.');
    // A line added beneath it does not.
    expect(topicSubtree('* Two\nOther.\nMore.\r\n', two)).toBe('* Two\nOther.\nMore.');
  });
});

describe('isPureAppend (batch 11.1, design decision 7, AC8: a fresh-line boundary)', () => {
  it('true when current only gained whole lines at the end', () => {
    expect(isPureAppend('* Two\nOther.', '* Two\nOther.\n* Three\nMore.')).toBe(true);
    // Identical is trivially a pure append (nothing added at all).
    expect(isPureAppend('* Two\nOther.', '* Two\nOther.')).toBe(true);
  });

  it("false when the base's last line is only extended, not followed by a fresh line (the boundary check)", () => {
    // "Other." grew to "Other. More text" in place: current starts with
    // base byte for byte, but what follows base's end is not a line break,
    // so it is a continuation of base's last line, never a pure append.
    // Removing the boundary check (just testing startsWith + length) would
    // wrongly call this true.
    expect(isPureAppend('* Two\nOther.', '* Two\nOther. More text')).toBe(false);
    expect(isPureAppend('* Two\nOther.', '* Two\nOther.2026-12-15')).toBe(false);
  });

  it('false when current does not start with base at all (a rewrite or reorder)', () => {
    expect(isPureAppend('* Two\nOther.', '* Two\nChanged.')).toBe(false);
    expect(isPureAppend('* Two\nOther.', 'Shorter')).toBe(false);
  });

  it('a CRLF boundary right after base still counts as a fresh line', () => {
    expect(isPureAppend('* Two\nOther.', '* Two\nOther.\r\n* Three\n')).toBe(true);
  });

  it('base itself without a trailing newline, current with one added: still a pure append', () => {
    // base's own text has no trailing \n (topicSubtree never keeps one);
    // current adding exactly a single \n with nothing after it is the
    // boundary itself landing right at current's end.
    expect(isPureAppend('* Two\nOther.', '* Two\nOther.\n')).toBe(true);
  });
});

describe('appendFallbackTopic (batch 11: a queued subtopic whose topic is gone)', () => {
  const day = newJournalText('2026-12-13', { heading: 'Garden', body: 'Watered.' });

  it('a new topic named after the original, the text as its subtopic, every earlier byte kept', () => {
    const out = appendFallbackTopic(day, '2026-12-13', 'Market', 'Bought chard\nTwo bunches.');
    expect(out).toBe(`${day}* Market\n\n** Bought chard\nTwo bunches.\n\n`);
    expect(out?.startsWith(day)).toBe(true);
  });

  it('no final newline and CRLF are kept as the other appends keep them', () => {
    expect(appendFallbackTopic('* A\nx', '2026-12-13', 'B', 'c')).toBe('* A\nx\n\n* B\n\n** c\n\n');
    expect(appendFallbackTopic('* A\r\nx\r\n', '2026-12-13', 'B', 'c')).toBe(
      '* A\r\nx\r\n\r\n* B\r\n\r\n** c\r\n\r\n',
    );
  });

  it('no day yet: the standard header, then the topic and its subtopic', () => {
    expect(appendFallbackTopic(null, '2026-12-05', 'Market', 'Bought chard')).toBe(
      `${newJournalText('2026-12-05', { heading: 'Market' })}** Bought chard\n\n`,
    );
  });

  it('a day ending in an unclosed block (not a block to org): the topic is still the last heading', () => {
    const out = appendFallbackTopic('* A\n#+begin_src sh\necho\n', '2026-12-13', 'B', 'c') ?? '';
    expect(out).toBe('* A\n#+begin_src sh\necho\n\n* B\n\n** c\n\n');
    expect(journalHeadings(out).map((h) => h.line)).toEqual(['* A', '* B', '** c']);
  });

  it('refuses text that would change the outline, or an empty name', () => {
    expect(() => appendFallbackTopic(day, '2026-12-13', 'B', 'x\n* y')).toThrow();
    expect(() => appendFallbackTopic(day, '2026-12-13', ' ', 'x')).toThrow();
  });
});

describe('the journal route limits (review round 1, PI)', () => {
  it('each part at its limit passes; one character over says which', () => {
    const at = (n: number) => 'x'.repeat(n);
    const L = JOURNAL_LIMITS;
    expect(journalLengthProblem({ heading: at(L.heading), body: at(L.body) })).toBeNull();
    expect(journalLengthProblem({ heading: at(L.heading + 1) })).toMatch(/^The first line/u);
    expect(journalLengthProblem({ body: at(L.body + 1) })).toMatch(/^The text is too long/u);
    expect(journalLengthProblem({ under: at(L.under + 1) })).toMatch(/^The text is too long/u);
    expect(journalLengthProblem({ line: `* ${at(L.line)}` })).toMatch(
      /^The heading it goes under/u,
    );
    expect(journalLengthProblem({ fallback: at(L.fallback + 1) })).toMatch(/^The heading/u);
    // Counted in characters, as the route's schema counts them.
    expect(journalLengthProblem({ heading: '🌱'.repeat(L.heading) })).toBeNull();
  });
});

// Tasks (add-tasks-tab group 1): extraction, timestamps, completion bytes and Undo.
// Completion bytes are the oracle's (design D3, proved by conformance/src/tasks.ts);
// every note here is invented.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  completeTask,
  completionEdit,
  extractTasks,
  headingSections,
  indexCorpus,
  parseOrgTimestamp,
  undoCompletion,
  type Task,
} from '../src/index';

const NOTE = { id: 'task-note-sample', title: 'Sample', journal: false };
const NOW = new Date(2026, 11, 20, 13, 42);
const STAMP = 'CLOSED: [2026-12-20 Sun 13:42]';
const S = 'SCHEDULED: <2026-12-20 Sun>';
const D = 'DEADLINE: <2026-12-24 Thu>';

const tasksOf = (text: string): Task[] => extractTasks(text, 'sample.org', NOTE);
const complete = (text: string, ordinal = 0) =>
  completeTask(text, headingSections(text)[ordinal] as never, NOW);

describe('task dates', () => {
  it('reads a day, the day name and nothing else', () => {
    expect(parseOrgTimestamp('<2026-12-20 Sun>')).toEqual({ date: '2026-12-20' });
    expect(parseOrgTimestamp('[2026-12-20 Sun]')).toEqual({ date: '2026-12-20' });
    expect(parseOrgTimestamp('<2026-12-20>')).toEqual({ date: '2026-12-20' });
  });

  it('reads a time of day, and a time range by its start', () => {
    expect(parseOrgTimestamp('<2026-12-20 Sun 09:30>')).toEqual({
      date: '2026-12-20',
      time: '09:30',
    });
    expect(parseOrgTimestamp('<2026-12-20 Sun 9:05-10:30>')).toEqual({
      date: '2026-12-20',
      time: '09:05',
    });
  });

  it('reads every repeater form and unit', () => {
    for (const r of ['+1w', '++1m', '.+1d', '+2h', '+3y', '+1d/3d']) {
      expect(parseOrgTimestamp(`<2026-12-20 Sun ${r}>`)).toEqual({
        date: '2026-12-20',
        repeater: r,
      });
    }
  });

  it('reads a warning period, alone or with a repeater', () => {
    expect(parseOrgTimestamp('<2026-12-24 Thu -2d>')).toEqual({
      date: '2026-12-24',
      warning: '-2d',
    });
    expect(parseOrgTimestamp('<2026-12-24 Thu --3w>')).toEqual({
      date: '2026-12-24',
      warning: '--3w',
    });
    expect(parseOrgTimestamp('<2026-12-24 Thu 08:00 .+1d -3d>')).toEqual({
      date: '2026-12-24',
      time: '08:00',
      repeater: '.+1d',
      warning: '-3d',
    });
  });

  it('reads a range by its start and keeps the end date', () => {
    expect(parseOrgTimestamp('<2026-12-20 Sun>--<2026-12-22 Tue>')).toEqual({
      date: '2026-12-20',
      end: '2026-12-22',
    });
    expect(parseOrgTimestamp('[2026-12-20 Sun 08:00]--[2026-12-20 Sun 09:00]')).toEqual({
      date: '2026-12-20',
      time: '08:00',
      end: '2026-12-20',
    });
  });

  it('returns null for malformed input and never throws', () => {
    const bad = [
      '',
      'tomorrow',
      '<2026-13-01 Sun>',
      '<2026-02-30 Mon>',
      '<2026-12-20 Sun',
      '<2026-12-20 Sun]',
      '2026-12-20',
      '<2026-12-20 Sun 25:00>',
      '<2026-12-20 Sun 09:61>',
      '<2026-12-20 Sun +1x>',
      '<2026-12-20 Sun 12345>',
      '<2026-12-20 Sun>--',
      '<2026-12-20 Sun>--<nope>',
      '<>',
    ];
    for (const raw of bad) expect(() => parseOrgTimestamp(raw)).not.toThrow();
    for (const raw of bad) expect(parseOrgTimestamp(raw), raw).toBeNull();
    expect(parseOrgTimestamp(undefined as never)).toBeNull();
  });

  it('accepts a leap day only in a leap year', () => {
    expect(parseOrgTimestamp('<2028-02-29 Tue>')).toEqual({ date: '2028-02-29' });
    expect(parseOrgTimestamp('<2027-02-29 Mon>')).toBeNull();
  });
});

describe('extractTasks', () => {
  it('lists every open and closed keyword, and no other keyword', () => {
    const open = ['TODO', 'PROJ', 'LOOP', 'STRT', 'WAIT', 'HOLD', 'IDEA'];
    const text =
      [
        ...open.map((k) => `* ${k} Task ${k}`),
        '* DONE Closed one',
        '* KILL Closed two',
        '* OKAY Not a task',
        '* YES Not a task',
        '* NO Not a task',
        '* [ ] Checkbox heading',
        '* [X] Checkbox done heading',
        '* NOPE Unknown keyword',
        '* todo lowercase',
        '* Plain heading',
      ].join('\n') + '\n';
    const tasks = tasksOf(text);
    expect(tasks.map((t) => t.keyword)).toEqual([...open, 'DONE', 'KILL']);
    expect(tasks.map((t) => t.ordinal)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('reads every part of a heading', () => {
    const text = [
      '#+title: Sample',
      '* Plans',
      '** TODO [#A] Draft the plan :work:',
      'DEADLINE: <2026-12-24 Thu>',
      '',
    ].join('\n');
    const [t] = tasksOf(text);
    expect(t).toEqual({
      noteId: 'task-note-sample',
      noteTitle: 'Sample',
      journal: false,
      file: 'sample.org',
      ordinal: 1,
      line: '** TODO [#A] Draft the plan :work:',
      keyword: 'TODO',
      priority: 'A',
      title: 'Draft the plan',
      tags: ['work'],
      scheduled: null,
      deadline: { date: '2026-12-24' },
      closed: null,
      path: ['Plans'],
    });
  });

  it('reads dates, repeaters and a stamp from a planning line directly under the heading', () => {
    const text = [
      '* TODO A',
      'SCHEDULED: <2026-12-20 Sun +1w> DEADLINE: <2026-12-24 Thu .+1d -2d>',
      '* DONE B',
      'CLOSED: [2026-12-19 Sat 08:15] SCHEDULED: <2026-12-18 Fri>',
      '',
    ].join('\n');
    const [a, b] = tasksOf(text);
    expect(a?.scheduled).toEqual({ date: '2026-12-20', repeater: '+1w' });
    expect(a?.deadline).toEqual({ date: '2026-12-24', repeater: '.+1d', warning: '-2d' });
    expect(b?.closed).toEqual({ date: '2026-12-19', time: '08:15' });
    expect(b?.scheduled).toEqual({ date: '2026-12-18' });
  });

  it('ignores a planning line after a blank line or a body line', () => {
    const text =
      '* TODO A\n\nSCHEDULED: <2026-12-20 Sun>\n* TODO B\ntext\nDEADLINE: <2026-12-24 Thu>\n';
    for (const t of tasksOf(text)) {
      expect(t.scheduled).toBeNull();
      expect(t.deadline).toBeNull();
    }
  });

  it('inherits file tags and ancestor tags, excludes crypt, de-duplicates', () => {
    const text = [
      '#+filetags: :garden:seasonal:',
      '* Beds :errand:',
      '** TODO Order seed potatoes :urgent:',
      '* Vault :crypt:',
      '** TODO Does not inherit crypt',
      '* TODO Own crypt tag :crypt:',
      '* TODO Same tag as the file :garden:',
      '',
    ].join('\n');
    const [a, b, c, d] = tasksOf(text);
    expect(a?.tags).toEqual(['garden', 'seasonal', 'errand', 'urgent']);
    expect(b?.tags).toEqual(['garden', 'seasonal']);
    expect(c?.tags).toEqual(['garden', 'seasonal', 'crypt']);
    expect(d?.tags).toEqual(['garden', 'seasonal']);
  });

  it('gives the heading path, outermost first, and keeps nesting right after a sibling', () => {
    const text = [
      '* Garden jobs',
      '** Front bed',
      '*** TODO Weed the front bed',
      '** Back bed',
      '*** WAIT Wait for compost',
      '* TODO Top-level task',
      '** TODO Child of a task',
      '',
    ].join('\n');
    expect(tasksOf(text).map((t) => t.path)).toEqual([
      ['Garden jobs', 'Front bed'],
      ['Garden jobs', 'Back bed'],
      [],
      ['Top-level task'],
    ]);
  });

  it('skips a * TODO line inside a source or example block (escaped or indented)', () => {
    const text = [
      '#+begin_src org',
      ',* TODO Escaped, not a heading',
      '  * TODO Indented, not a heading',
      '#+end_src',
      '#+begin_example',
      ',* TODO Escaped too',
      '   * TODO Indented too',
      '#+end_example',
      '* TODO Real task',
      '',
    ].join('\n');
    const tasks = tasksOf(text);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.title).toBe('Real task');
    expect(tasks[0]?.ordinal).toBe(0);
  });

  it('a star at column 0 inside a block is a heading, as Org reads it (the oracle agrees)', () => {
    const text = '#+begin_src org\n* TODO Org reads a heading here\n#+end_src\n';
    expect(tasksOf(text).map((t) => t.title)).toEqual(['Org reads a heading here']);
  });

  it('carries the note, its journal flag and the heading line as written (CRLF stripped)', () => {
    const text = '* TODO Call the supplier\r\nbody\r\n';
    const [t] = extractTasks(text, 'journal/2026-12-20.org', {
      id: '2026-12-20',
      title: 'Day',
      journal: true,
    });
    expect(t?.journal).toBe(true);
    expect(t?.noteId).toBe('2026-12-20');
    expect(t?.line).toBe('* TODO Call the supplier');
  });

  it('a heading with only a keyword and a note with no headings', () => {
    expect(tasksOf('* TODO\n').map((t) => [t.keyword, t.title])).toEqual([['TODO', '']]);
    expect(tasksOf('')).toEqual([]);
    expect(tasksOf('just text\n')).toEqual([]);
  });
});

describe("ordinal equals the read view's", () => {
  it("every task's ordinal is its heading's index in headingSections", () => {
    const dir = fileURLToPath(new URL('../../../fixtures/tasks/notes/', import.meta.url));
    let checked = 0;
    for (const sub of ['extraction', 'completion']) {
      for (const name of readdirSync(join(dir, sub), { recursive: true }) as string[]) {
        if (!name.endsWith('.org')) continue;
        const text = readFileSync(join(dir, sub, name), 'utf8');
        const sections = headingSections(text);
        for (const t of extractTasks(text, name, NOTE)) {
          expect(sections[t.ordinal]?.line, `${sub}/${name}`).toBe(t.line);
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('a block line before a task does not shift the ordinal', () => {
    const text = '#+begin_src org\n  * TODO Not one\n#+end_src\n* Intro\n* TODO Real\n';
    const [t] = tasksOf(text);
    expect(t?.ordinal).toBe(1);
    expect(headingSections(text)[1]?.line).toBe('* TODO Real');
  });
});

describe('fixtures extract', () => {
  const dir = fileURLToPath(new URL('../../../fixtures/tasks/notes/', import.meta.url));
  const read = (rel: string) => readFileSync(join(dir, rel), 'utf8');

  it('every fixture note with a file node yields tasks, the file without one is not indexed', () => {
    const files = (readdirSync(dir, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.org'))
      .map((f) => ({ path: f, text: read(f) }));
    const withNode = new Set(
      indexCorpus(files)
        .nodes.filter((n) => n.level === 0)
        .map((n) => n.file),
    );
    expect(withNode.has('extraction/no-file-node.org')).toBe(false);
    expect(withNode.has('extraction/keywords.org')).toBe(true);
    expect(withNode.size).toBe(files.length - 1);
  });

  it('the CRLF completion fixtures are stored with CRLF (.gitattributes -text)', () => {
    for (const f of ['completion/31-crlf.org', 'completion/32-crlf-no-planning.org']) {
      const text = read(f);
      expect(text.split('\r\n').join('').includes('\n'), f).toBe(false);
      expect(text.includes('\r\n'), f).toBe(true);
    }
  });

  it('keywords, dates and tags come out of the invented notes', () => {
    const kw = extractTasks(read('extraction/keywords.org'), 'k.org', NOTE);
    expect(kw.map((t) => t.keyword)).toEqual([
      'TODO',
      'PROJ',
      'LOOP',
      'STRT',
      'WAIT',
      'HOLD',
      'IDEA',
      'DONE',
      'KILL',
    ]);
    const dates = extractTasks(read('extraction/dates.org'), 'd.org', NOTE);
    const by = (title: string) => dates.find((t) => t.title === title) as Task;
    expect(by('Weekly repeater').scheduled?.repeater).toBe('+1w');
    expect(by('Catch-up repeater').deadline?.repeater).toBe('++1m');
    expect(by('Restart repeater').scheduled?.repeater).toBe('.+1d');
    expect(by('Date range').scheduled?.end).toBe('2026-12-22');
    expect(by('Planning after a blank line').scheduled).toBeNull();
    expect(by('Planning after a body line').scheduled).toBeNull();
    expect(by('Finished with a stamp').closed).toEqual({ date: '2026-12-19', time: '08:15' });
    const tags = extractTasks(read('extraction/tags.org'), 't.org', NOTE);
    expect(tags.find((t) => t.title === 'Does not inherit crypt')?.tags).toEqual([
      'garden',
      'seasonal',
    ]);
    const journal = extractTasks(read('extraction/journal/2026-12-20.org'), 'j.org', {
      ...NOTE,
      journal: true,
    });
    expect(journal.map((t) => [t.title, t.path])).toEqual([['Call the nursery', ['Morning']]]);
  });
});

/** The rows of design.md D3: [name, before, after]. */
const TABLE: [string, string, string][] = [
  [
    'no planning line, property drawer',
    '* TODO Order seed potatoes\n:PROPERTIES:\n:ID: sample-id\n:END:\nbody\n',
    `* DONE Order seed potatoes\n${STAMP}\n:PROPERTIES:\n:ID: sample-id\n:END:\nbody\n`,
  ],
  [
    'no planning line, no drawer',
    '* TODO Order seed potatoes\nbody\n',
    `* DONE Order seed potatoes\n${STAMP}\nbody\n`,
  ],
  [
    'level 2: the stamp line has no indentation',
    '** TODO Order seed potatoes\nbody\n',
    `** DONE Order seed potatoes\n${STAMP}\nbody\n`,
  ],
  [
    'level 3',
    '*** TODO Order seed potatoes\nbody\n',
    `*** DONE Order seed potatoes\n${STAMP}\nbody\n`,
  ],
  [
    'SCHEDULED only',
    `* TODO Order seed potatoes\n${S}\nbody\n`,
    `* DONE Order seed potatoes\n${STAMP} ${S}\nbody\n`,
  ],
  [
    'DEADLINE only',
    `* TODO Order seed potatoes\n${D}\nbody\n`,
    `* DONE Order seed potatoes\n${STAMP} ${D}\nbody\n`,
  ],
  [
    'both, SCHEDULED first',
    `* TODO Order seed potatoes\n${S} ${D}\nbody\n`,
    `* DONE Order seed potatoes\n${STAMP} ${S} ${D}\nbody\n`,
  ],
  [
    'both, DEADLINE first (existing order kept)',
    `* TODO Order seed potatoes\n${D} ${S}\nbody\n`,
    `* DONE Order seed potatoes\n${STAMP} ${D} ${S}\nbody\n`,
  ],
  [
    'extra spaces between items are kept',
    `* TODO Order seed potatoes\n${S}   ${D}\nbody\n`,
    `* DONE Order seed potatoes\n${STAMP} ${S}   ${D}\nbody\n`,
  ],
  [
    'indented planning line keeps its indent',
    `** TODO Order seed potatoes\n   ${S}\n   body\n`,
    `** DONE Order seed potatoes\n   ${STAMP} ${S}\n   body\n`,
  ],
  [
    'time of day, warning period and range are untouched',
    '* TODO Order seed potatoes\nSCHEDULED: <2026-12-20 Sun 09:00> DEADLINE: <2026-12-24 Thu -2d>--<2026-12-25 Fri>\n',
    `* DONE Order seed potatoes\n${STAMP} SCHEDULED: <2026-12-20 Sun 09:00> DEADLINE: <2026-12-24 Thu -2d>--<2026-12-25 Fri>\n`,
  ],
  [
    'stale CLOSED last: replaced and moved first',
    `* TODO Order seed potatoes\n${S} CLOSED: [2026-12-01 Tue 08:00]\nbody\n`,
    `* DONE Order seed potatoes\n${STAMP} ${S}\nbody\n`,
  ],
  [
    'stale CLOSED first',
    `* TODO Order seed potatoes\nCLOSED: [2026-12-01 Tue 08:00] ${S}\nbody\n`,
    `* DONE Order seed potatoes\n${STAMP} ${S}\nbody\n`,
  ],
  [
    'stale CLOSED in the middle',
    `* TODO Order seed potatoes\n${S} CLOSED: [2026-12-01 Tue 08:00] ${D}\nbody\n`,
    `* DONE Order seed potatoes\n${STAMP} ${S} ${D}\nbody\n`,
  ],
  [
    'stale CLOSED alone',
    '* TODO Order seed potatoes\nCLOSED: [2026-12-01 Tue 08:00]\nbody\n',
    `* DONE Order seed potatoes\n${STAMP}\nbody\n`,
  ],
  [
    'SCHEDULED after a blank line is not a planning line',
    `* TODO Order seed potatoes\n\n${S}\n`,
    `* DONE Order seed potatoes\n${STAMP}\n\n${S}\n`,
  ],
  [
    'CLOSED inside the body is untouched',
    '* TODO Order seed potatoes\nbody CLOSED: [2026-12-19 Sat 08:00]\n',
    `* DONE Order seed potatoes\n${STAMP}\nbody CLOSED: [2026-12-19 Sat 08:00]\n`,
  ],
  ['WAIT', `* WAIT Order seed potatoes\n${S}\n`, `* DONE Order seed potatoes\n${STAMP} ${S}\n`],
  ['IDEA', '* IDEA Order seed potatoes\n', `* DONE Order seed potatoes\n${STAMP}\n`],
  ['HOLD', `* HOLD Order seed potatoes\n${D}\n`, `* DONE Order seed potatoes\n${STAMP} ${D}\n`],
  ['PROJ', '* PROJ Order seed potatoes\n', `* DONE Order seed potatoes\n${STAMP}\n`],
  ['STRT', '* STRT Order seed potatoes\n', `* DONE Order seed potatoes\n${STAMP}\n`],
  [
    'LOOP without a repeater is an ordinary completion',
    `* LOOP Order seed potatoes\n${S}\n`,
    `* DONE Order seed potatoes\n${STAMP} ${S}\n`,
  ],
  [
    'priority and tags keep their bytes (the app does not re-pad)',
    `* TODO [#A] Order seed potatoes :garden:errand:\n${S}\n`,
    `* DONE [#A] Order seed potatoes :garden:errand:\n${STAMP} ${S}\n`,
  ],
  [
    'no final newline, no planning line',
    '* TODO Order seed potatoes',
    `* DONE Order seed potatoes\n${STAMP}`,
  ],
  [
    'no final newline, planning line',
    `* TODO Order seed potatoes\n${S}`,
    `* DONE Order seed potatoes\n${STAMP} ${S}`,
  ],
  [
    'heading is the last line, with a final newline',
    '* TODO Order seed potatoes\n',
    `* DONE Order seed potatoes\n${STAMP}\n`,
  ],
  [
    'CRLF: the inserted line uses CRLF',
    `* TODO Order seed potatoes\r\nbody\r\n`,
    `* DONE Order seed potatoes\r\n${STAMP}\r\nbody\r\n`,
  ],
  [
    'CRLF with a planning line',
    `* TODO Order seed potatoes\r\n${S}\r\nbody\r\n`,
    `* DONE Order seed potatoes\r\n${STAMP} ${S}\r\nbody\r\n`,
  ],
  [
    'CRLF, no final newline',
    '* TODO Order seed potatoes\r\nbody',
    `* DONE Order seed potatoes\r\n${STAMP}\r\nbody`,
  ],
];

describe('completeTask matches the Emacs table', () => {
  it.each(TABLE)('%s', (_name, before, after) => {
    const ordinal = headingSections(before).findIndex((s) => /^\*+ [A-Z]+ /u.test(s.line));
    expect(complete(before, Math.max(ordinal, 0))).toBe(after);
  });

  it('completes the heading it is given, not the first one', () => {
    const text = `* TODO First\n${S}\n* TODO Second\nbody\n`;
    expect(complete(text, 1)).toBe(`* TODO First\n${S}\n* DONE Second\n${STAMP}\nbody\n`);
  });

  it('the day name and time are the English local ones whatever the device locale', () => {
    const text = '* TODO A\n';
    const t = (d: Date) => completeTask(text, headingSections(text)[0] as never, d)?.split('\n')[1];
    expect(t(new Date(2027, 0, 3, 7, 5))).toBe('CLOSED: [2027-01-03 Sun 07:05]');
    expect(t(new Date(2026, 11, 26, 23, 59))).toBe('CLOSED: [2026-12-26 Sat 23:59]');
    expect(t(new Date(2028, 1, 29, 0, 0))).toBe('CLOSED: [2028-02-29 Tue 00:00]');
  });

  it('refuses a heading that is not an open task', () => {
    for (const kw of ['DONE', 'KILL', 'OKAY']) {
      const text = `* ${kw} Thing\n`;
      expect(complete(text)).toBeNull();
    }
    expect(complete('* Plain\n')).toBeNull();
  });

  it('keeps every byte outside the heading and planning lines', () => {
    const before = `#+title: X\n\nintro\n* TODO A :t:\n${S}\n:PROPERTIES:\n:ID: x\n:END:\nbody  \n** Child\n* Tail\n`;
    const after = complete(before, 0) as string;
    expect(after.startsWith('#+title: X\n\nintro\n* DONE A :t:\n')).toBe(true);
    expect(after.endsWith(':PROPERTIES:\n:ID: x\n:END:\nbody  \n** Child\n* Tail\n')).toBe(true);
  });
});

describe('undoCompletion restores the exact bytes', () => {
  const dir = fileURLToPath(new URL('../../../fixtures/tasks/notes/completion/', import.meta.url));
  const fixtures = readdirSync(dir)
    .filter((f) => f.endsWith('.org'))
    .map((f): [string, string] => [f, readFileSync(join(dir, f), 'utf8')]);

  const roundTrips = (text: string, ordinal: number) => {
    const section = headingSections(text)[ordinal] as never;
    const edit = completionEdit(text, section, NOW);
    expect(edit).not.toBeNull();
    const done = headingSections((edit as { text: string }).text)[ordinal] as never;
    const undone = undoCompletion((edit as { text: string }).text, done, edit as never);
    expect(undone).toBe(text);
  };

  it.each(TABLE.filter((r) => /^\*+ (TODO|WAIT|IDEA|HOLD|PROJ|STRT|LOOP) /u.test(r[1])))(
    'table case: %s',
    (_name, before) => {
      const ordinal = headingSections(before).findIndex((s) => /^\*+ [A-Z]+ /u.test(s.line));
      roundTrips(before, Math.max(ordinal, 0));
    },
  );

  it.each(fixtures)('fixture %s', (_name, text) => {
    const tasks = extractTasks(text, 'x.org', NOTE).filter((t) => t.keyword !== 'DONE');
    expect(tasks.length).toBeGreaterThan(0);
    roundTrips(text, (tasks[0] as Task).ordinal);
  });

  it('puts back the prior keyword, including WAIT, IDEA and HOLD', () => {
    for (const kw of ['WAIT', 'IDEA', 'HOLD']) {
      const text = `* ${kw} Thing\nbody\n`;
      roundTrips(text, 0);
    }
  });

  it('removes the planning line the completion created, and keeps SCHEDULED otherwise', () => {
    const plain = '* TODO A\nbody\n';
    const edit = completionEdit(plain, headingSections(plain)[0] as never, NOW) as never;
    expect((edit as { text: string }).text).toContain(STAMP);
    const sched = `* TODO A\n${S}\n`;
    const e2 = completionEdit(sched, headingSections(sched)[0] as never, NOW) as { text: string };
    const back = undoCompletion(e2.text, headingSections(e2.text)[0] as never, e2 as never);
    expect(back).toBe(sched);
  });

  it('is refused when the section changed since the completion', () => {
    const text = '* TODO A\nbody\n';
    const edit = completionEdit(text, headingSections(text)[0] as never, NOW) as {
      text: string;
      before: string;
      after: string;
    };
    const edited = edit.text.replace('body', 'body, edited elsewhere');
    expect(undoCompletion(edited, headingSections(edited)[0] as never, edit)).toBeNull();
    const retagged = edit.text.replace('* DONE A', '* DONE A :late:');
    expect(undoCompletion(retagged, headingSections(retagged)[0] as never, edit)).toBeNull();
  });

  it('writes nothing outside the section: a change elsewhere is kept', () => {
    const text = '* TODO A\nbody\n* TODO B\n';
    const edit = completionEdit(text, headingSections(text)[0] as never, NOW) as {
      text: string;
      before: string;
      after: string;
    };
    const elsewhere = `${edit.text}tail line\n`;
    expect(undoCompletion(elsewhere, headingSections(elsewhere)[0] as never, edit)).toBe(
      `${text}tail line\n`,
    );
  });
});

describe('completeTask edge cases found in review', () => {
  it('a file with lone CR line breaks gets a CR stamp line, even on a last heading with no break', () => {
    const text = '#+title: X\rsome body text\r* TODO Last heading no newline';
    const done = complete(text, 0) as string;
    expect(done).toBe(`#+title: X\rsome body text\r* DONE Last heading no newline\r${STAMP}`);
    expect(done.includes('\n')).toBe(false);
    const withBody = '* TODO A\rbody\r';
    expect(complete(withBody)).toBe(`* DONE A\r${STAMP}\rbody\r`);
  });

  it('a mixed file stamps with the heading’s own break', () => {
    const text = '* Intro\r\ntext\n* TODO A\nbody\r\n';
    expect(complete(text, 1)).toBe(`* Intro\r\ntext\n* DONE A\n${STAMP}\nbody\r\n`);
  });

  it('refuses a repeating task: Emacs shifts its date and keeps the keyword instead', () => {
    for (const planning of [
      'SCHEDULED: <2026-12-20 Sun +1w>',
      'DEADLINE: <2026-12-24 Thu .+1d>',
      'SCHEDULED: <2026-12-20 Sun ++1m> DEADLINE: <2026-12-24 Thu>',
      'DEADLINE: <2026-12-24 Thu> SCHEDULED: <2026-12-20 Sun +2w -1d>',
    ]) {
      const text = `* TODO Water the ferns\n${planning}\nbody\n`;
      expect(complete(text), planning).toBeNull();
      expect(completionEdit(text, headingSections(text)[0] as never, NOW), planning).toBeNull();
    }
    // A LOOP heading without a repeater is an ordinary completion (the UI disables it, not this).
    expect(complete(`* LOOP Water the ferns\n${S}\n`)).toBe(
      `* DONE Water the ferns\n${STAMP} ${S}\n`,
    );
  });

  it('a warning period or a time of day is not a repeater', () => {
    const text = '* TODO A\nSCHEDULED: <2026-12-20 Sun 09:00 -2d>\n';
    expect(complete(text)).toBe(`* DONE A\n${STAMP} SCHEDULED: <2026-12-20 Sun 09:00 -2d>\n`);
  });
});

describe('extractTasks, file tags', () => {
  it('leaves crypt out of the file tags a task inherits, and keeps the others in order', () => {
    const text = '#+filetags: :crypt:garden:seasonal:\n* TODO Seal the jars\n';
    expect(tasksOf(text)[0]?.tags).toEqual(['garden', 'seasonal']);
  });

  it('inherits nothing from a file with no filetags', () => {
    expect(tasksOf('* TODO Plain\n')[0]?.tags).toEqual([]);
  });
});

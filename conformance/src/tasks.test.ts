/**
 * Unit tests for the pure task-conformance comparison logic (tasks.md 7.2):
 * no Docker, no file I/O. A planted difference must fail; the tag-padding
 * normalisation must accept only that one whitespace difference.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runTasksConformance } from './tasks';
import {
  collapseTagPadding,
  compareCompletion,
  compareExtraction,
  type OracleTasksDump,
} from './tasks-compare';

const NOTE_A = {
  path: 'a.org',
  id: 'note-a',
  title: 'Note A',
  text: [
    ':PROPERTIES:',
    ':ID: note-a',
    ':END:',
    '#+title: Note A',
    '#+filetags: :garden:',
    '',
    '* Beds :errand:',
    '** TODO Weed the bed :urgent:',
    'SCHEDULED: <2026-12-20 Sun>',
    '* OKAY Not a task',
    '',
  ].join('\n'),
};

function oracleForNoteA(): OracleTasksDump {
  return {
    files: [
      {
        path: 'a.org',
        headings: [
          {
            ordinal: 0,
            level: 1,
            keyword: null,
            priority: null,
            title: 'Beds',
            tags: ['errand'],
            scheduled: null,
            deadline: null,
            closed: null,
          },
          {
            ordinal: 1,
            level: 2,
            keyword: 'TODO',
            priority: null,
            title: 'Weed the bed',
            tags: ['errand', 'garden', 'urgent'],
            scheduled: { date: '2026-12-20' },
            deadline: null,
            closed: null,
          },
          {
            ordinal: 2,
            level: 1,
            keyword: 'OKAY',
            priority: null,
            title: 'Not a task',
            tags: [],
            scheduled: null,
            deadline: null,
            closed: null,
          },
        ],
      },
    ],
  };
}

describe('compareExtraction', () => {
  it('agrees with a matching oracle dump: zero mismatches', () => {
    const report = compareExtraction([NOTE_A], oracleForNoteA());
    expect(report.mismatches).toEqual([]);
    expect(report.counts).toEqual({ headings: 3, tags: 1, dates: 3 });
  });

  it('fails a planted tag difference', () => {
    const oracle = oracleForNoteA();
    (oracle.files[0] as { headings: { tags: string[] }[] }).headings[1]!.tags = [
      'garden',
      'urgent',
    ];
    const report = compareExtraction([NOTE_A], oracle);
    expect(report.mismatches).toHaveLength(1);
    expect(report.mismatches[0]?.category).toBe('tags');
  });

  it('fails a planted keyword difference', () => {
    const oracle = oracleForNoteA();
    (oracle.files[0] as { headings: { keyword: string | null }[] }).headings[1]!.keyword = 'WAIT';
    const report = compareExtraction([NOTE_A], oracle);
    expect(report.mismatches.some((m) => m.category === 'headings')).toBe(true);
  });

  it('fails a planted date difference', () => {
    const oracle = oracleForNoteA();
    (
      oracle.files[0] as { headings: { scheduled: { date: string } | null }[] }
    ).headings[1]!.scheduled = { date: '2026-12-21' };
    const report = compareExtraction([NOTE_A], oracle);
    expect(report.mismatches).toHaveLength(1);
    expect(report.mismatches[0]?.category).toBe('dates');
  });

  it('does not flag a file the oracle dumped that the app has no note for (no file-level node)', () => {
    const oracle = oracleForNoteA();
    oracle.files.push({ path: 'extra.org', headings: [] });
    const report = compareExtraction([NOTE_A], oracle);
    expect(report.mismatches.some((m) => m.file === 'extra.org')).toBe(false);
  });

  it('flags a note the oracle has no dump for', () => {
    const report = compareExtraction([NOTE_A], { files: [] });
    expect(report.mismatches).toHaveLength(1);
    expect(report.mismatches[0]?.detail).toMatch(/no dump/);
  });

  it('does not flag a non-task heading whose keyword/title the app parses differently', () => {
    // The app does not recognise Org's checkbox keyword sequence
    // ([ ]/[X]/...) as a TODO keyword (design D11): this divergence is
    // expected and not compared, only the heading's level and task-ness.
    const oracle = oracleForNoteA();
    const headings = (oracle.files[0] as { headings: { keyword: string | null; title: string }[] })
      .headings;
    headings[2] = { ...headings[2]!, keyword: '[ ]', title: 'Not a task' };
    const report = compareExtraction([NOTE_A], oracle);
    expect(report.mismatches).toEqual([]);
  });
});

describe('collapseTagPadding', () => {
  it('collapses a run of spaces before trailing tags to one', () => {
    expect(collapseTagPadding('* DONE Title     :garden:errand:')).toBe(
      '* DONE Title :garden:errand:',
    );
  });

  it('collapses a single space to one (no-op)', () => {
    expect(collapseTagPadding('* DONE Title :garden:')).toBe('* DONE Title :garden:');
  });

  it('leaves a heading with no tags untouched', () => {
    expect(collapseTagPadding('* DONE Title')).toBe('* DONE Title');
  });
});

describe('compareCompletion', () => {
  const before = '* TODO Order seed potatoes :garden:errand:\nSCHEDULED: <2026-12-20 Sun>\nbody\n';

  it('passes identical bytes', () => {
    const after =
      '* DONE Order seed potatoes :garden:errand:\nCLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>\nbody\n';
    expect(compareCompletion(after, after).ok).toBe(true);
  });

  it('passes when the only difference is tag padding on the completed heading', () => {
    const app =
      '* DONE Order seed potatoes :garden:errand:\nCLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>\nbody\n';
    const oracle =
      '* DONE Order seed potatoes     :garden:errand:\nCLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>\nbody\n';
    expect(compareCompletion(app, oracle).ok).toBe(true);
  });

  it('fails any other whitespace difference (not the tag gap)', () => {
    const app =
      '* DONE Order seed potatoes :garden:errand:\nCLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>\nbody\n';
    const oracle =
      '* DONE Order seed potatoes :garden:errand:\nCLOSED: [2026-12-20 Sun 13:42]  SCHEDULED: <2026-12-20 Sun>\nbody\n';
    const result = compareCompletion(app, oracle);
    expect(result.ok).toBe(false);
  });

  it('fails a planted content difference', () => {
    const app =
      '* DONE Order seed potatoes :garden:errand:\nCLOSED: [2026-12-20 Sun 13:42] SCHEDULED: <2026-12-20 Sun>\nbody\n';
    const oracle =
      '* DONE Order seed potatoes :garden:errand:\nCLOSED: [2026-12-20 Sun 13:43] SCHEDULED: <2026-12-20 Sun>\nbody\n';
    const result = compareCompletion(app, oracle);
    expect(result.ok).toBe(false);
    expect(result.detail).toBeDefined();
  });

  it('unaffected by the unchanged part of the file', () => {
    expect(compareCompletion(before, before).ok).toBe(true);
  });
});

describe('an empty comparison is not a pass', () => {
  it('fails with a usage-style error when there is nothing to compare', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orp-tasks-empty-'));
    try {
      for (const sub of ['extraction', 'completion', 'oracle/completion']) {
        mkdirSync(join(dir, sub), { recursive: true });
      }
      writeFileSync(join(dir, 'oracle', 'tasks.json'), JSON.stringify({ files: [] }));
      expect(() =>
        runTasksConformance({
          notesDir: dir,
          image: 'unused',
          noBuild: true,
          oracleDir: join(dir, 'oracle'),
          details: false,
        }),
      ).toThrow(/nothing to compare/u);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

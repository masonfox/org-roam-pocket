// Task 8.1: templates, slugs and timestamps (specs/note-creation; design D9).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  formatWallClock,
  idDrawer,
  inactiveTimestamp,
  indexCorpus,
  nodeTypes,
  parseWallClock,
  renderTemplate,
  slug,
  TEMPLATES,
  templateTitle,
  titleProblem,
  wallClockOf,
  weekday,
  type WallClock,
} from '../src/index';
import { GOLDEN_CASES, GOLDEN_NOW } from './template-cases';

const fixtures = fileURLToPath(new URL('../../../fixtures/templates/', import.meta.url));
const NOW: WallClock = { year: 2026, month: 12, day: 13, hour: 10, minute: 0 };
const ID = `${'a'.repeat(8)}-1111-4222-8333-${'4'.repeat(12)}`;

const render = (kind: Parameters<typeof renderTemplate>[0], title: string, now = NOW) =>
  renderTemplate(kind, { title, now, id: ID });

describe('golden files (fixtures/templates/notes)', () => {
  for (const c of GOLDEN_CASES) {
    it(`${c.kind}: ${c.path} is byte-identical`, () => {
      const r = renderTemplate(c.kind, { title: c.title, now: GOLDEN_NOW, id: c.id });
      expect(r.path).toBe(c.path);
      expect(r.text).toBe(readFileSync(`${fixtures}notes/${c.path}`, 'utf8'));
    });
  }

  it("the goldens index with the app's indexer as their template's type, title and ID", () => {
    const files = GOLDEN_CASES.map((c) => ({
      path: c.path,
      text: readFileSync(`${fixtures}notes/${c.path}`, 'utf8'),
    }));
    const index = indexCorpus(files);
    const types = nodeTypes(index);
    const expectedType = { note: 'note', literature: 'literature', moc: 'moc', person: 'person' };
    for (const c of GOLDEN_CASES) {
      const node = index.nodes.find((n) => n.file === c.path);
      expect(node?.id).toBe(c.id);
      expect(node?.title).toBe(c.kind === 'moc' ? `${c.title} (MOC)` : c.title);
      expect(types.get(c.id)).toBe(expectedType[c.kind]);
    }
  });
});

describe('spec: Node ID and drawer', () => {
  it('spec: Drawer text', () => {
    for (const t of TEMPLATES) {
      const lines = render(t.kind, 'Sample').text.split('\n');
      expect(lines.slice(0, 3)).toEqual([':PROPERTIES:', `:ID:       ${ID}`, ':END:']);
    }
    // `:ID:` padded to ten characters, then one space (org-property-format "%-10s %s").
    expect(idDrawer('x').split('\n')[1]).toBe(':ID:       x');
  });
});

describe('the four templates', () => {
  it('spec: Create a note', () => {
    const r = render('note', 'Sample Idea');
    expect(r.path).toBe('permanent/sample_idea.org');
    expect(r.text).toBe(
      `:PROPERTIES:\n:ID:       ${ID}\n:END:\n#+title: Sample Idea\n#+created: [2026-12-13 Sun 10:00]\n\n`,
    );
    expect(r.text).not.toContain('#+filetags');
  });

  it('spec: Literature title is as typed', () => {
    const r = render('literature', 'Sample Novel');
    expect(r.path).toBe('literature/sample_novel.org');
    expect(r.text).toContain('\n#+title: Sample Novel\n');
    expect(r.text).toContain('\n#+filetags: :literature:\n');
    expect(r.text).toContain('\n#+source:\n');
    expect(r.text).not.toContain('(Book)');
  });

  it('spec: User adds the book habit', () => {
    const r = render('literature', 'Sample Novel (Book)');
    expect(r.title).toBe('Sample Novel (Book)');
    expect(r.text).toContain('\n#+title: Sample Novel (Book)\n');
    expect(r.path).toBe('literature/sample_novel_book.org');
  });

  it('spec: MOC title suffix', () => {
    const r = render('moc', 'Sample Topic');
    expect(r.path).toBe('maps/sample_topic.org');
    expect(r.title).toBe('Sample Topic (MOC)');
    expect(r.text).toContain('\n#+title: Sample Topic (MOC)\n');
    expect(r.text).toContain('\n#+filetags: :moc:\n');
    expect(r.text.endsWith('\n\n* Notes\n')).toBe(true);
  });

  it('spec: Slug excludes the suffix', () => {
    expect(render('moc', 'Sample Topic').path).toBe('maps/sample_topic.org');
    expect(slug('Sample Topic (MOC)')).toBe('sample_topic_moc');
  });

  it('spec: Suffix typed by the user is not doubled', () => {
    const r = render('moc', 'Sample Topic (MOC)');
    expect(r.title).toBe('Sample Topic (MOC)');
    expect(r.path).toBe('maps/sample_topic.org');
    expect(templateTitle('moc', '  Sample Topic (MOC)  ')).toEqual({
      title: 'Sample Topic (MOC)',
      base: 'Sample Topic',
    });
    // Only the exact suffix counts; other templates never add or strip one.
    expect(render('moc', 'Sample Topic (moc)').title).toBe('Sample Topic (moc) (MOC)');
    expect(render('note', 'Sample Topic (MOC)').title).toBe('Sample Topic (MOC)');
  });

  it('spec: Person created date', () => {
    const r = render('person', 'Robin Sample');
    expect(r.path).toBe('people/robin_sample.org');
    expect(r.text).toContain('\n#+created: [2026-12-13 Sun]\n');
    expect(r.text).toContain('\n#+filetags: :person:\n');
  });

  it('header order and the blank line after the header, per template', () => {
    const headers = (kind: Parameters<typeof render>[0]) =>
      render(kind, 'X')
        .text.split('\n')
        .slice(3)
        .filter((l) => l.startsWith('#+'));
    expect(headers('note')).toEqual(['#+title: X', '#+created: [2026-12-13 Sun 10:00]']);
    expect(headers('literature')).toEqual([
      '#+title: X',
      '#+created: [2026-12-13 Sun 10:00]',
      '#+filetags: :literature:',
      '#+source:',
    ]);
    expect(headers('moc')).toEqual([
      '#+title: X (MOC)',
      '#+created: [2026-12-13 Sun 10:00]',
      '#+filetags: :moc:',
    ]);
    expect(headers('person')).toEqual([
      '#+title: X',
      '#+created: [2026-12-13 Sun]',
      '#+filetags: :person:',
    ]);
  });

  it('templates are one table of data: folders, order and the cursor at the end of the body', () => {
    expect(TEMPLATES.map((t) => [t.kind, t.folder])).toEqual([
      ['note', 'permanent/'],
      ['literature', 'literature/'],
      ['moc', 'maps/'],
      ['person', 'people/'],
    ]);
    for (const t of TEMPLATES) {
      const r = render(t.kind, 'Sample');
      expect(r.path.startsWith(t.folder)).toBe(true);
      expect(r.cursor).toBe(r.text.length);
      expect(r.text.endsWith('\n')).toBe(true);
    }
  });

  it('the title is trimmed; other characters are kept as typed', () => {
    const r = render('note', '  Sample  idea\t');
    expect(r.title).toBe('Sample  idea');
    expect(r.path).toBe('permanent/sample_idea.org');
  });
});

describe('titles that cannot be created', () => {
  it('empty, line breaks, no letter or digit, too long', () => {
    expect(titleProblem('note', '')).toBe('empty');
    expect(titleProblem('note', '   ')).toBe('empty');
    expect(titleProblem('note', 'a\nb')).toBe('line-break');
    expect(titleProblem('note', 'a\tb')).toBe('control');
    expect(titleProblem('note', 'a\u0007b')).toBe('control');
    expect(titleProblem('note', '???')).toBe('no-slug');
    expect(titleProblem('note', '🌱')).toBe('no-slug');
    expect(titleProblem('moc', '(MOC)')).toBeNull();
    expect(titleProblem('note', 'x'.repeat(200))).toBeNull();
    expect(titleProblem('note', 'x'.repeat(201))).toBe('too-long');
    // A file name over 255 UTF-8 bytes (three bytes per character here).
    expect(titleProblem('note', '東'.repeat(90))).toBe('too-long');
    // Boundaries: 83 × 3 + ".org" = 253 bytes; 84 × 3 + 4 = 256.
    expect(titleProblem('note', '東'.repeat(83))).toBeNull();
    expect(titleProblem('note', '東'.repeat(84))).toBe('too-long');
    // Four-byte letters (Deseret): 62 × 4 + 4 = 252; 63 × 4 + 4 = 256.
    expect(titleProblem('note', '\u{10428}'.repeat(62))).toBeNull();
    expect(titleProblem('note', '\u{10428}'.repeat(63))).toBe('too-long');
    expect(() => render('note', '???')).toThrow(/no-slug/);
  });
});

describe('spec: Slug rule', () => {
  it('spec: Accents and punctuation', () => {
    expect(slug('Café: Notes & Ideas')).toBe('cafe_notes_ideas');
  });

  it('matches org-roam-node-slug over the oracle-checked table (fixtures/templates/slug-cases.json)', () => {
    const cases = JSON.parse(readFileSync(`${fixtures}slug-cases.json`, 'utf8')) as {
      title: string;
      slug: string;
    }[];
    expect(cases.length).toBeGreaterThan(50);
    for (const c of cases) expect(slug(c.title), c.title).toBe(c.slug);
  });
});

describe('spec: Timestamp formats', () => {
  it('spec: Weekday abbreviation is English', () => {
    // A week of dates, whatever the process locale: no Intl, no toLocale*.
    const days = [13, 14, 15, 16, 17, 18, 19].map((day) => weekday({ year: 2026, month: 12, day }));
    expect(days).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    expect(
      inactiveTimestamp({ year: 2027, month: 1, day: 4, hour: 7, minute: 5 }, 'datetime'),
    ).toBe('[2027-01-04 Mon 07:05]');
    expect(inactiveTimestamp({ year: 2028, month: 2, day: 29, hour: 23, minute: 59 }, 'date')).toBe(
      '[2028-02-29 Tue]',
    );
  });

  it('wall clock: local fields of a Date, sent as YYYY-MM-DDTHH:MM, validated', () => {
    const t = wallClockOf(new Date(2026, 11, 13, 9, 7));
    expect(t).toEqual({ year: 2026, month: 12, day: 13, hour: 9, minute: 7 });
    expect(formatWallClock(t)).toBe('2026-12-13T09:07');
    expect(parseWallClock('2026-12-13T09:07')).toEqual(t);
    for (const bad of [
      '2026-02-30T10:00',
      '2026-12-13T24:00',
      '2026-12-13 10:00',
      '26-12-13T10:00',
      '',
    ])
      expect(parseWallClock(bad), bad).toBeNull();
    expect(() => render('note', 'X', { ...NOW, day: 32 })).toThrow(/time/);
  });
});

// Round-trip harness for the byte-preservation constraint (Pilot T5): whatever the
// note, spliceSection, appendUnderTopic and editedSection change only what they
// name, and every other byte comes back identical, line endings and a missing
// final newline included.
//
// (apps/web/test/byte-preservation.test.ts covers the same constraint through the real
// editor and API; this file covers the pure functions over many more notes.)
//
// The corpus is the inline fixtures (roundtrip-fixtures.ts) plus every .org file
// under fixtures/, each also rewritten with CRLF endings and with the final
// newline cut. Properties are checked for every heading of every note.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  appendUnderTopic,
  editedSection,
  findSection,
  headingSections,
  journalHeadings,
  lineEndingOf,
  sectionText,
  spliceSection,
  topicSubtree,
  type Section,
  type TopicTarget,
} from '../src/index';
import { FIXTURES } from './roundtrip-fixtures';

// ---------------------------------------------------------------------------
// Corpus

const fixturesDir = fileURLToPath(new URL('../../../fixtures/', import.meta.url));

function orgFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...orgFiles(p));
    else if (name.endsWith('.org')) out.push(p);
  }
  return out;
}

const toCrlf = (t: string) => t.replace(/\r\n|\r|\n/gu, '\r\n');
const cutFinalBreak = (t: string) => t.replace(/(\r\n|\r|\n)$/u, '');

interface Note {
  name: string;
  text: string;
}

function variants(name: string, text: string): Note[] {
  const out: Note[] = [{ name, text }];
  const crlf = toCrlf(text);
  if (crlf !== text) out.push({ name: `${name} [as CRLF]`, text: crlf });
  const cut = cutFinalBreak(text);
  if (cut !== text) out.push({ name: `${name} [no final newline]`, text: cut });
  const cutCrlf = cutFinalBreak(crlf);
  if (cutCrlf !== crlf && cutCrlf !== cut) {
    out.push({ name: `${name} [CRLF, no final newline]`, text: cutCrlf });
  }
  return out;
}

const corpusFiles = orgFiles(fixturesDir);
const NOTES: Note[] = [
  ...FIXTURES.flatMap((f) => variants(`fixture ${f.name}`, f.text)),
  ...corpusFiles.flatMap((p) =>
    variants(`corpus ${relative(fixturesDir, p)}`, readFileSync(p, 'utf8')),
  ),
];

// ---------------------------------------------------------------------------
// Helpers

const bytes = (s: string) => Buffer.from(s, 'utf8');

/**
 * Where `after` is `before` with one run inserted: the range [lo, hi] of offsets
 * at which the run can start (a run that begins like the text after it can slide),
 * or null when `after` is not `before` plus an insertion at all. At each offset in
 * the range the bytes around the run are `before`'s.
 */
function insertion(before: string, after: string): { lo: number; hi: number; n: number } | null {
  const n = after.length - before.length;
  if (n < 0) return null;
  let hi = 0;
  while (hi < before.length && before[hi] === after[hi]) hi++;
  let shared = 0; // length of the common suffix
  while (
    shared < before.length &&
    before[before.length - 1 - shared] === after[after.length - 1 - shared]
  ) {
    shared++;
  }
  const lo = Math.max(0, before.length - shared);
  return lo <= hi ? { lo, hi, n } : null;
}

/** How many CRLF, bare LF and bare CR breaks `s` has. */
function breaks(s: string): { crlf: number; lf: number; cr: number } {
  return {
    crlf: (s.match(/\r\n/gu) ?? []).length,
    lf: (s.match(/(?<!\r)\n/gu) ?? []).length,
    cr: (s.match(/\r(?!\n)/gu) ?? []).length,
  };
}

const ADDS = [
  'Plain',
  'Heading\nwith one body line',
  'Heading\n\nbody after a blank\n\nand more',
  'Typed on Windows\r\nbody line',
  'Tâche ✓\n日本語 🙂',
  '  padded heading  \n  padded body  ',
];

const FIELDS = (s: string, eol: string): string[] => [
  s, // identity
  '', // emptied
  `${s} edited`,
  `${s}${eol}more${eol}lines`,
  `${s}${eol}${eol}`, // trailing blank lines
  `${s}${eol}* typed star line`, // may turn into a heading: still only this section changes
  'x\r\ny\rz\nw', // foreign endings typed into the field
  'Tâche ✓ 🙂',
];

// ---------------------------------------------------------------------------

describe('corpus', () => {
  it('has the fixtures it claims to cover', () => {
    const names = new Set(FIXTURES.map((f) => f.name));
    for (const need of [
      'crlf',
      'lf-no-trailing-newline',
      'drawers',
      'blocks-with-stars',
      'duplicate-headings',
      'long-preamble',
      'moc',
    ]) {
      expect(names.has(need), need).toBe(true);
    }
    expect(corpusFiles.length).toBeGreaterThan(50);
    expect(NOTES.some((n) => n.text.includes('\r\n'))).toBe(true);
    expect(NOTES.some((n) => !/[\r\n]$/u.test(n.text) && n.text !== '')).toBe(true);
  });

  it('the stress fixtures read as they are meant to', () => {
    const lines = (name: string) =>
      journalHeadings((FIXTURES.find((f) => f.name === name) as { text: string }).text).map(
        (h) => h.line,
      );
    // "* " inside source, quote, example and verse blocks is no heading.
    expect(lines('blocks-with-stars')).toEqual(['* Code', '* Quote', '** Real child', '* Last']);
    expect(lines('blocks-crlf')).toEqual(['* Code', '* After']);
    // An unescaped one is a heading: it interrupts the block, as in Org.
    expect(lines('heading-inside-open-block')).toEqual([
      '* Code',
      '* heading inside the block',
      '* After',
    ]);
    // A repeated heading line keeps one ordinal per occurrence.
    expect(lines('duplicate-headings')).toEqual([
      '* Tasks',
      '** Todo',
      '* Notes',
      '* Tasks',
      '** Todo',
      '** Todo',
      '* Tasks',
    ]);
    expect(lines('preamble-only')).toEqual([]);
    expect(lines('empty')).toEqual([]);
  });
});

describe.each(NOTES)('round trip: $name', ({ text }) => {
  const eol = lineEndingOf(text);
  const sections = headingSections(text);
  const heads = journalHeadings(text);

  it('sections partition the file: preamble, then each section and its break, to the last byte', () => {
    expect(sections.length).toBe(heads.length);
    const first = sections[0];
    // Nothing before the first heading belongs to a section (the preamble stays locked).
    if (first) expect(first.from).toBeGreaterThanOrEqual(0);
    let cursor = first ? first.from : text.length;
    for (const s of sections) {
      expect(s.from).toBe(cursor);
      expect(s.end).toBeGreaterThanOrEqual(s.from);
      expect(s.to).toBeGreaterThanOrEqual(s.end);
      // What is between `end` and `to` is a single line break, or nothing at the very end.
      expect(['', '\r\n', '\r', '\n']).toContain(text.slice(s.end, s.to));
      expect(sectionText(text, s)).toBe(text.slice(s.from, s.end));
      expect(sectionText(text, s).startsWith(s.line)).toBe(true);
      cursor = s.to;
    }
    expect(cursor).toBe(text.length);
    // Concatenating the pieces gives the file back.
    const pieces = [text.slice(0, first ? first.from : text.length)];
    for (const s of sections) pieces.push(text.slice(s.from, s.to));
    expect(pieces.join('')).toBe(text);
  });

  it("spliceSection with the section's own text is the identity", () => {
    for (const s of sections) expect(spliceSection(text, s, sectionText(text, s))).toBe(text);
  });

  it('spliceSection changes only the section: the bytes around it are identical', () => {
    for (const s of sections) {
      for (const field of FIELDS(sectionText(text, s), eol)) {
        const out = spliceSection(text, s, field);
        const head = bytes(text.slice(0, s.from));
        const tail = bytes(text.slice(s.end));
        const outBytes = bytes(out);
        expect(outBytes.length).toBe(head.length + bytes(field).length + tail.length);
        expect(outBytes.subarray(0, head.length).equals(head)).toBe(true);
        expect(outBytes.subarray(outBytes.length - tail.length).equals(tail)).toBe(true);
        // The line break that ended the section is among the kept bytes.
        expect(out.slice(s.from + field.length)).toBe(text.slice(s.end));
      }
    }
  });

  it('editedSection finds the section an edit touched and splices back to the same bytes', () => {
    expect(editedSection(text, text)).toBeNull();
    for (const s of sections) {
      for (const field of FIELDS(sectionText(text, s), eol)) {
        const edited = spliceSection(text, s, field);
        if (edited === text) continue;
        const found = editedSection(text, edited);
        expect(found, `section ${s.ordinal} ${JSON.stringify(field)}`).not.toBeNull();
        const f = found as { section: Section; field: string };
        expect(spliceSection(text, f.section, f.field)).toBe(edited);
        // The first section that can hold the whole difference is never a later one.
        expect(f.section.ordinal).toBeLessThanOrEqual(s.ordinal);
      }
    }
  });

  it('editedSection refuses an edit spread over two sections', () => {
    for (let i = 0; i + 1 < sections.length; i++) {
      const a = sections[i] as Section;
      const b = sections[i + 1] as Section;
      const edited =
        text.slice(0, a.end) + ' ONE' + text.slice(a.end, b.end) + ' TWO' + text.slice(b.end);
      expect(editedSection(text, edited), `sections ${i}+${i + 1}`).toBeNull();
    }
  });

  it('appendUnderTopic adds one subtopic and keeps every other byte', () => {
    const before = breaks(text);
    for (const h of heads) {
      for (const add of ADDS) {
        const out = appendUnderTopic(text, { ordinal: h.ordinal, line: h.line }, add);
        expect(out, `under ${h.ordinal} ${h.line}`).not.toBeNull();
        const o = out as string;
        const ins = insertion(text, o);
        expect(ins, `under ${h.ordinal} ${h.line}`).not.toBeNull();
        const { lo, hi, n } = ins as { lo: number; hi: number; n: number };
        expect(n).toBeGreaterThan(0);
        // At every offset the run can start, the bytes around it are the original's, byte for byte.
        for (const at of new Set([lo, hi])) {
          expect(bytes(o.slice(0, at)).equals(bytes(text.slice(0, at)))).toBe(true);
          expect(bytes(o.slice(at + n)).equals(bytes(text.slice(at)))).toBe(true);
        }
        // The added lines use the file's line ending: the other break kinds are untouched.
        const afterB = breaks(o);
        const mine = eol === '\r\n' ? 'crlf' : 'lf';
        for (const kind of ['crlf', 'lf', 'cr'] as const) {
          if (kind === mine) expect(afterB[kind]).toBeGreaterThan(before[kind]);
          else expect(afterB[kind], `${kind} count`).toBe(before[kind]);
        }
        // The text goes after the topic's last non-blank line, inside its subtree.
        const subtree = topicSubtree(text, { ordinal: h.ordinal, line: h.line }) as string;
        const subtreeEnd = (sections[h.ordinal] as Section).from + subtree.length;
        expect(hi).toBeGreaterThanOrEqual(subtreeEnd);
        // ...after it: the topic's own break, one blank line, then the new heading line,
        // so blank lines that followed the subtree stay after the addition.
        const stars = '*'.repeat(h.level + 1);
        expect(o.slice(subtreeEnd)).toMatch(
          new RegExp(`^(?:\\r\\n|\\r|\\n)${eol}\\${stars.split('').join('\\')} `, 'u'),
        );
        // Exactly one new heading, one level below the topic, after the topic's own subtree.
        const after = journalHeadings(o);
        expect(after.length).toBe(heads.length + 1);
        const nextSibling = heads.findIndex((x) => x.ordinal > h.ordinal && x.level <= h.level);
        const newOrdinal = nextSibling === -1 ? heads.length : nextSibling;
        expect(after[newOrdinal]?.level).toBe(h.level + 1);
        // A blank line follows the addition too.
        const added = after[newOrdinal] as TopicTarget;
        const end =
          sectionsStart(o, newOrdinal) +
          (topicSubtree(o, { ordinal: newOrdinal, line: added.line }) as string).length;
        expect(o.slice(end)).toMatch(/^(?:\r\n|\r|\n)[^\S\r\n]*(?:\r\n|\r|\n)/u);
        const remaining = after.filter((_, i) => i !== newOrdinal).map((x) => x.line);
        expect(remaining).toEqual(heads.map((x) => x.line));
      }
    }
  });

  it('appendUnderTopic under duplicate headings goes under the one named, by ordinal', () => {
    const seen = new Map<string, number>();
    for (const h of heads) seen.set(h.line, (seen.get(h.line) ?? 0) + 1);
    for (const h of heads) {
      if ((seen.get(h.line) ?? 0) < 2) continue;
      const out = appendUnderTopic(text, { ordinal: h.ordinal, line: h.line }, 'Marker') as string;
      const ins = insertion(text, out) as { lo: number; hi: number };
      // Exactly where this occurrence's subtree ends (after its own break), never in
      // another subtree that shares the heading line.
      const subtree = topicSubtree(text, { ordinal: h.ordinal, line: h.line }) as string;
      const end = sectionsStart(text, h.ordinal) + subtree.length;
      const brk = /^(?:\r\n|\r|\n)/u.exec(text.slice(end))?.[0] ?? '';
      expect(ins.lo).toBeLessThanOrEqual(end + brk.length);
      expect(ins.hi).toBeGreaterThanOrEqual(end);
      // The new heading comes after the topic and the topic itself is unchanged.
      const after = journalHeadings(out);
      expect(after.findIndex((x) => x.line.endsWith('Marker'))).toBeGreaterThan(h.ordinal);
      expect(after[h.ordinal]?.line).toBe(h.line);
    }
  });

  it('appendUnderTopic refuses a target that is not there and changes nothing', () => {
    expect(appendUnderTopic(text, { ordinal: heads.length, line: '* Nope' }, 'x')).toBeNull();
    expect(appendUnderTopic(text, { ordinal: 9999, line: '* Nope' }, 'x')).toBeNull();
    for (const h of heads) {
      // Right ordinal, stale line: the file changed under the editor.
      expect(
        appendUnderTopic(text, { ordinal: h.ordinal, line: `${h.line} (stale)` }, 'x'),
      ).toBeNull();
    }
  });

  it('findSection agrees with headingSections and rejects stale names', () => {
    for (const s of sections) {
      expect(findSection(text, { ordinal: s.ordinal, line: s.line })).toEqual(s);
      expect(findSection(text, { ordinal: s.ordinal, line: `${s.line}!` })).toBeNull();
    }
  });

  it('a splice then an append on the same heading keeps the untouched bytes of both', () => {
    for (const h of heads) {
      const s = sections[h.ordinal] as Section;
      // At the last non-blank line, so the blank lines after it stay as they were.
      const edited = sectionText(text, s).replace(/(?=\s*$)/u, ' (edited)');
      const spliced = spliceSection(text, s, edited);
      const both = appendUnderTopic(spliced, journalHeadings(spliced)[h.ordinal] as never, 'Added');
      if (both === null) continue; // an edit that changed the heading itself
      // Everything before the heading's own section is still the original's, and the
      // append added to the spliced text only: the rest of it is kept byte for byte.
      expect(both.startsWith(text.slice(0, s.from))).toBe(true);
      // The append adds the same run it adds to the unedited note (worked out apart from
      // `spliced`), and `spliced` is still whole around it.
      const plain = appendUnderTopic(text, { ordinal: h.ordinal, line: h.line }, 'Added') as string;
      expect(both.length - spliced.length).toBe(plain.length - text.length);
      expect(insertion(spliced, both)).not.toBeNull();
    }
  });
});

/** Start offset of heading `ordinal`'s section. */
function sectionsStart(text: string, ordinal: number): number {
  return (headingSections(text)[ordinal] as Section).from;
}

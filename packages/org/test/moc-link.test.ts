// Link to MOC (task 12.1): the pure functions, spec `moc-linking`, and the
// goldens under fixtures/moc-link (invented text only).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { indexCorpus, indexFile } from '../src/indexer';
import {
  addMocEntry,
  isMocText,
  linkNoteText,
  linkPlan,
  linkTexts,
  mocEntryLine,
  mocLinksTo,
  parentIdOf,
  parentLine,
  setMocLevelTag,
  setParentLine,
  targetHeading,
} from '../src/moc-link';
import { mocEntries, parseOrgDocument } from '../src/render';
import { MOC_LINK_STEPS } from './moc-link-cases';
import { applyMocLinkStep } from './moc-link-golden';

const fixtures = fileURLToPath(new URL('../../../fixtures/moc-link/', import.meta.url));
const read = (rel: string) => readFileSync(`${fixtures}${rel}`, 'utf8');

/** An invented ID of this file (built, so no literal UUID sits outside fixtures/). */
const fid = (tail: string) => `ffffffff-9000-4000-8000-${tail.padStart(12, '0')}`;
const NOTE_ID = fid('1');
const MOC = { id: fid('a1'), title: 'Sample Map (MOC)' };
const OTHER = { id: fid('a2'), title: 'Other Map (MOC)' };
const ROOT = { id: fid('ff'), title: 'Sample Index' };

const note = (...header: string[]) =>
  [':PROPERTIES:', `:ID:       ${NOTE_ID}`, ':END:', ...header, '', 'Body text.', ''].join('\n');

const lines = (text: string) => text.split('\n');

describe('spec: Parent line', () => {
  it('spec: No parent yet: the #+parent line is the line directly after #+filetags', () => {
    const before = note('#+title: Sample', '#+created: [2026-11-01 Sun 10:00]', '#+filetags: :a:');
    const out = setParentLine(before, MOC);
    const l = lines(out);
    expect(l[l.indexOf('#+filetags: :a:') + 1]).toBe(
      `#+parent: [[id:${MOC.id}][Sample Map (MOC)]]`,
    );
    // Only that line was added.
    expect(out.replace(`#+parent: [[id:${MOC.id}][Sample Map (MOC)]]\n`, '')).toBe(before);
  });

  it('after the last of #+title, #+created and #+filetags, whatever their order', () => {
    const before = note('#+filetags: :a:', '#+title: Sample', '#+created: [2026-11-01 Sun 10:00]');
    const l = lines(setParentLine(before, MOC));
    expect(l[l.indexOf('#+created: [2026-11-01 Sun 10:00]') + 1]).toMatch(/^#\+parent: /u);
  });

  it('only #+title: right after it; no keywords: right after the property drawer', () => {
    const titled = lines(setParentLine(note('#+title: Sample'), MOC));
    expect(titled[4]).toMatch(/^#\+parent: /u);
    const bare = lines(setParentLine(note(), MOC));
    expect(bare[2]).toBe(':END:');
    expect(bare[3]).toMatch(/^#\+parent: /u);
  });

  it('spec: Change the parent: that line is replaced and no second #+parent line exists', () => {
    const before = note(
      '#+title: Sample',
      `#+parent: [[id:${OTHER.id}][Other Map (MOC)]]`,
      '#+filetags: :a:',
    );
    const out = setParentLine(before, MOC);
    expect(out).toBe(
      before.replace(
        `#+parent: [[id:${OTHER.id}][Other Map (MOC)]]`,
        `#+parent: [[id:${MOC.id}][Sample Map (MOC)]]`,
      ),
    );
    expect(out.match(/^#\+parent:/gmu)).toHaveLength(1);
    expect(parentIdOf(out)).toBe(MOC.id);
  });

  it('a #+parent line in the body (after a heading) is not the header one', () => {
    const before = note('#+title: Sample') + '* Heading\n#+parent: not a header\n';
    const out = setParentLine(before, MOC);
    expect(out.match(/^#\+parent:/gmu)).toHaveLength(2);
    expect(lines(out)[4]).toMatch(/^#\+parent: \[\[id:/u);
  });

  it('CRLF: the new line ends in CRLF; a last line without a line break gets one', () => {
    const crlf = note('#+title: Sample').replace(/\n/gu, '\r\n');
    const out = setParentLine(crlf, MOC);
    expect(out).toBe(
      crlf.replace(
        '#+title: Sample\r\n',
        `#+title: Sample\r\n#+parent: [[id:${MOC.id}][Sample Map (MOC)]]\r\n`,
      ),
    );
    const cut = `:PROPERTIES:\n:ID:       ${NOTE_ID}\n:END:\n#+title: Sample`;
    expect(setParentLine(cut, MOC)).toBe(`${cut}\n#+parent: [[id:${MOC.id}][Sample Map (MOC)]]\n`);
  });

  it('brackets in a title are guarded as the link picker writes them', () => {
    const out = setParentLine(note('#+title: x'), { id: MOC.id, title: 'Odd [x]' });
    expect(out).toContain(`#+parent: [[id:${MOC.id}][Odd [x]\u200b]]`);
  });
});

describe('spec: Target heading', () => {
  it('Notes for every parent but the root note', () => {
    expect(targetHeading(false, false)).toBe('Notes');
    expect(targetHeading(false, true)).toBe('Notes');
  });

  it('spec: Link a MOC under root: the entry goes under * Maps of Content in root.org', () => {
    expect(targetHeading(true, true)).toBe('Maps of Content');
    const root = '#+title: Sample Index\n\n* Maps of Content\n\n* Other Higher-Order Notes\n';
    const moc = note('#+title: Spice Map (MOC)', '#+filetags: :moc:');
    const out = linkTexts(
      { noteText: moc, mocText: root },
      { note: { id: NOTE_ID, title: 'Spice Map (MOC)' }, moc: ROOT, parentIsRoot: true },
    );
    expect(out.mocText).toBe(
      `#+title: Sample Index\n\n* Maps of Content\n- [[id:${NOTE_ID}][Spice Map (MOC)]]\n\n* Other Higher-Order Notes\n`,
    );
  });

  it('spec: Link a plain note under root: the entry goes under * Other Higher-Order Notes', () => {
    expect(targetHeading(true, false)).toBe('Other Higher-Order Notes');
    const root = '#+title: Sample Index\n\n* Maps of Content\n\n* Other Higher-Order Notes\n';
    const out = linkTexts(
      { noteText: note('#+title: Soup', '#+filetags: :cooking:'), mocText: root },
      { note: { id: NOTE_ID, title: 'Soup' }, moc: ROOT, parentIsRoot: true },
    );
    expect(out.mocText).toBe(`${root}- [[id:${NOTE_ID}][Soup]]\n`);
  });
});

describe('spec: Entry in the MOC', () => {
  const map = (body: string) =>
    `:PROPERTIES:\n:ID:       ${MOC.id}\n:END:\n#+title: Sample Map (MOC)\n#+filetags: :moc:\n\n${body}`;
  const entry = `- [[id:${NOTE_ID}][Sample note]]`;
  const target = { id: NOTE_ID, title: 'Sample note' };

  it('spec: Append to Notes: the new entry is the third list item under * Notes', () => {
    const before = map(`* Notes\n- [[id:${fid('10')}][One]]\n- [[id:${fid('11')}][Two]]\n`);
    const out = addMocEntry(before, 'Notes', target);
    expect(out).toBe(`${before}${entry}\n`);
    const items = mocEntries(parseOrgDocument(out)).entries;
    expect(items).toHaveLength(3);
    expect(items[2]?.id).toBe(NOTE_ID);
  });

  it("appended to the heading's own text, before any sub-heading; blank lines stay after it", () => {
    const before = map(`* Notes\n- [[id:${fid('10')}][One]]\n\n** Later\n- x\n`);
    expect(addMocEntry(before, 'Notes', target)).toBe(
      map(`* Notes\n- [[id:${fid('10')}][One]]\n${entry}\n\n** Later\n- x\n`),
    );
  });

  it('an empty * Notes: the entry is the line after the heading', () => {
    expect(addMocEntry(map('* Notes\n* Other\n'), 'Notes', target)).toBe(
      map(`* Notes\n${entry}\n* Other\n`),
    );
  });

  it('spec: Missing heading: a blank line and * <heading> are appended at the end, the entry under it', () => {
    const before = map('Some intro.\n');
    expect(addMocEntry(before, 'Notes', target)).toBe(`${before}\n* Notes\n${entry}\n`);
    // A file already ending in a blank line gets no second one.
    expect(addMocEntry(`${before}\n`, 'Notes', target)).toBe(`${before}\n* Notes\n${entry}\n`);
    // No final line break: one first, then the blank line.
    expect(addMocEntry(map('Some intro.'), 'Notes', target)).toBe(
      `${map('Some intro.')}\n\n* Notes\n${entry}\n`,
    );
  });

  it('a heading named differently (Notes with a TODO keyword, or a deeper match first) counts by text', () => {
    const before = map('* TODO Notes\n* Archive\n** Notes\n- y\n');
    // The first heading whose text is exactly Notes and has no TODO keyword.
    expect(addMocEntry(before, 'Notes', target)).toBe(
      map(`* TODO Notes\n* Archive\n** Notes\n- y\n${entry}\n`),
    );
  });

  it('spec: Already listed: when the MOC already links to the note ID the text is returned unchanged', () => {
    const before = map(`Intro mentions [[id:${NOTE_ID}][it]].\n\n* Notes\n`);
    expect(mocLinksTo(before, NOTE_ID)).toBe(true);
    expect(addMocEntry(before, 'Notes', target)).toBe(before);
    // A link only inside a src block is no link (as org-roam reads links).
    const code = map(`#+begin_src text\n[[id:${NOTE_ID}]]\n#+end_src\n* Notes\n`);
    expect(mocLinksTo(code, NOTE_ID)).toBe(false);
  });

  it('CRLF: the entry ends in CRLF; every other byte kept', () => {
    const before = map(`* Notes\n- [[id:${fid('10')}][One]]\n`).replace(/\n/gu, '\r\n');
    expect(addMocEntry(before, 'Notes', target)).toBe(`${before}${entry}\r\n`);
  });
});

describe('spec: Top and nest tag', () => {
  it('spec: MOC under root becomes top: #+filetags becomes :moc:top:', () => {
    const before = note('#+title: M (MOC)', '#+filetags: :moc:');
    expect(setMocLevelTag(before, true)).toBe(
      before.replace('#+filetags: :moc:', '#+filetags: :moc:top:'),
    );
  });

  it('spec: Relink top MOC under another MOC: #+filetags becomes :moc:nest:', () => {
    const before = note('#+title: M (MOC)', '#+filetags: :moc:top:');
    expect(setMocLevelTag(before, false)).toBe(before.replace(':moc:top:', ':moc:nest:'));
  });

  it('spec: Non-MOC tags are left alone: a note without moc keeps its #+filetags', () => {
    const before = note('#+title: N', '#+filetags: :top:herbs:');
    expect(setMocLevelTag(before, true)).toBe(before);
    expect(setMocLevelTag(before, false)).toBe(before);
    expect(linkNoteText(before, MOC, true)).toBe(setParentLine(before, MOC));
  });

  it('every #+filetags line: the old level tag goes from each, the new one once at the end of the last (round 1, KE)', () => {
    const before = note(
      '#+title: M',
      '#+filetags: :moc:',
      '#+filetags: :top:herbs:',
      '#+filetags: :jar:',
    );
    const after = setMocLevelTag(before, false);
    expect(lines(after).slice(4, 7)).toEqual([
      '#+filetags: :moc:',
      '#+filetags: :herbs:',
      '#+filetags: :jar:nest:',
    ]);
    expect(parseOrgDocument(after).fileTags).toEqual(['moc', 'herbs', 'jar', 'nest']);
    // Every other byte kept.
    expect(after.replace(':herbs:', ':top:herbs:').replace(':jar:nest:', ':jar:')).toBe(before);
    // A level tag on an earlier line only: that line loses it, the last gains the new one.
    const early = note('#+title: M', '#+filetags: :moc:nest:', '#+filetags: :herbs:');
    expect(parseOrgDocument(setMocLevelTag(early, true)).fileTags).toEqual(['moc', 'herbs', 'top']);
  });

  it('other tags are kept in order, the new tag last, an earlier top or nest removed', () => {
    const before = note('#+title: M', '#+FILETAGS:   :nest:kitchen:moc:  ');
    expect(lines(setMocLevelTag(before, true))[4]).toBe('#+FILETAGS: :kitchen:moc:top:');
    // Already right: unchanged byte for byte.
    const right = note('#+title: M', '#+filetags: :moc:nest:');
    expect(setMocLevelTag(right, false)).toBe(right);
  });

  it('a #+filetags line below the first heading is read and edited too, CRLF kept (round 2, LA)', () => {
    const before = [
      ':PROPERTIES:',
      `:ID:       ${NOTE_ID}`,
      ':END:',
      '#+title: Herb Map (MOC)',
      '#+filetags: :moc:',
      '',
      '* Notes',
      '#+filetags: :top:kitchen:',
      '- Basil',
      '',
    ].join('\r\n');
    const after = linkTexts(
      { noteText: before, mocText: '* Notes\r\n' },
      { note: { id: NOTE_ID, title: 'Herb Map (MOC)' }, moc: OTHER, parentIsRoot: false },
    ).noteText;
    // No top anywhere; kitchen kept; nest once, at the end of the last line.
    expect(after).not.toMatch(/:top:/u);
    expect(indexFile(after, 'm.org').fileTags).toEqual(['moc', 'kitchen', 'nest']);
    expect(after.split('\r\n')[8]).toBe('#+filetags: :kitchen:nest:');
    // Every other byte kept, CRLF included.
    expect(
      after.replace(`${parentLine(OTHER)}\r\n`, '').replace(':kitchen:nest:', ':top:kitchen:'),
    ).toBe(before);
  });

  it('root entry: a MOC whose moc tag sits below the first heading goes under Maps of Content (round 2, LA)', () => {
    const mocBelow = [
      ':PROPERTIES:',
      `:ID:       ${NOTE_ID}`,
      ':END:',
      '#+title: Herb Map (MOC)',
      '#+filetags: :herbs:',
      '',
      '* Notes',
      '#+filetags: :moc:top:',
      '',
    ].join('\n');
    expect(isMocText(mocBelow)).toBe(true);
    const root = ['* Maps of Content', '', '* Other Higher-Order Notes', ''].join('\n');
    const { mocText } = linkTexts(
      { noteText: mocBelow, mocText: root },
      { note: { id: NOTE_ID, title: 'Herb Map (MOC)' }, moc: ROOT, parentIsRoot: true },
    );
    expect(lines(mocText).slice(0, 2)).toEqual([
      '* Maps of Content',
      mocEntryLine({ id: NOTE_ID, title: 'Herb Map (MOC)' }),
    ]);
  });

  it('isMocText reads #+filetags', () => {
    expect(isMocText(note('#+filetags: :moc:'))).toBe(true);
    expect(isMocText(note('#+filetags: :mocha:'))).toBe(false);
  });
});

describe('spec: Missing entry repaired (Q155)', () => {
  const linked = note('#+title: Sample', `#+parent: [[id:${MOC.id}][Sample Map (MOC)]]`);
  const ids = { note: { id: NOTE_ID, title: 'Sample' }, moc: MOC, parentIsRoot: false };
  const moc = (...entries: string[]) =>
    [
      ':PROPERTIES:',
      `:ID:       ${MOC.id}`,
      ':END:',
      '#+title: Sample Map (MOC)',
      '',
      '* Notes',
      ...entries,
      '',
    ].join('\n');

  it('spec: Missing entry repaired: the parent is this MOC, the entry is missing: only the entry is added, the note unchanged', () => {
    const out = linkPlan({ noteText: linked, mocText: moc() }, ids);
    expect(out).not.toBe('already-linked');
    if (out === 'already-linked') return;
    expect(out.noteText).toBe(linked);
    expect(out.mocText).toBe(moc(mocEntryLine(ids.note)));
  });

  it('both sides in place: already-linked (nothing to write)', () => {
    expect(linkPlan({ noteText: linked, mocText: moc(mocEntryLine(ids.note)) }, ids)).toBe(
      'already-linked',
    );
  });

  it('a note with another parent (or none) is linked as linkTexts links it', () => {
    const plain = note('#+title: Sample');
    expect(linkPlan({ noteText: plain, mocText: moc() }, ids)).toEqual(
      linkTexts({ noteText: plain, mocText: moc() }, ids),
    );
  });
});

describe('golden files (fixtures/moc-link)', () => {
  const corpus = () => {
    const files = new Map<string, string>();
    for (const dir of ['maps', 'permanent']) {
      for (const name of readdirSync(`${fixtures}before/${dir}`)) {
        files.set(`${dir}/${name}`, read(`before/${dir}/${name}`));
      }
    }
    return files;
  };

  it('each step changes exactly the files it names (the previous MOC is never edited)', () => {
    const files = corpus();
    for (const step of MOC_LINK_STEPS) {
      const before = new Map(files);
      applyMocLinkStep(files, step);
      const changed = [...files].filter(([p, t]) => before.get(p) !== t).map(([p]) => p);
      expect(changed.sort(), step.shows).toEqual([...step.changes].sort());
    }
  });

  it('spec: Previous MOC is not edited (golden): the old parent of a relinked note is byte-identical', () => {
    expect(read('notes/maps/herb_garden.org')).toContain('Mint runners');
    expect(read('notes/maps/sample_root.org')).toContain('Pantry Staples (MOC)');
  });

  it('the steps over before/ give notes/ byte for byte', () => {
    const files = corpus();
    for (const step of MOC_LINK_STEPS) applyMocLinkStep(files, step);
    for (const [path, text] of files) expect(text, path).toBe(read(`notes/${path}`));
  });

  it('the CRLF goldens really are CRLF (git keeps them: .gitattributes)', () => {
    for (const f of ['maps/kitchen_map.org', 'permanent/chive_flowers.org']) {
      for (const set of ['before', 'notes']) {
        const text = read(`${set}/${f}`);
        expect(text.split('\r\n').length, `${set}/${f}`).toBe(text.split('\n').length);
      }
    }
  });

  it('every link written shows as an edge both ways in the index (note -> MOC, MOC -> note)', () => {
    const files = [...corpus().keys()].map((path) => ({ path, text: read(`notes/${path}`) }));
    const index = indexCorpus(files);
    const idOf = (file: string) => index.nodes.find((n) => n.file === file && n.level === 0)?.id;
    for (const [i, step] of MOC_LINK_STEPS.entries()) {
      const n = idOf(step.note);
      const m = idOf(step.moc);
      // A note linked again by a later step has that later parent (Q155's repair step).
      const relinked = MOC_LINK_STEPS.slice(i + 1).some((s) => s.note === step.note);
      expect(
        index.links.some((l) => l.source === n && l.dest === m && l.type === 'id'),
        step.shows,
      ).toBe(!relinked);
      expect(
        index.links.some((l) => l.source === m && l.dest === n && l.type === 'id'),
        step.shows,
      ).toBe(true);
    }
  });
});

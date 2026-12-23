// Section delete and move (specs/journal-today, section-actions): the byte rules.
import { describe, expect, it } from 'vitest';
import {
  deleteSubtree,
  findSubtree,
  headingHasOwnId,
  journalHeadings,
  moveSubtree,
  siblingPosition,
  subtreeNodeIds,
  undoDelete,
  type TopicTarget,
} from '../src/index';
import { JOURNAL_DAY, PLAIN_NOTE } from './subtree-cases';

/** The first heading whose line is `line`. */
function at(text: string, line: string): TopicTarget {
  const h = journalHeadings(text).find((x) => x.line === line);
  if (!h) throw new Error(`no heading ${line}`);
  return { ordinal: h.ordinal, line: h.line };
}

/** The text between the line `from` (included) and the line `to` (excluded, or the end). */
function slice(text: string, from: string, to?: string): string {
  const start = text.indexOf(`${from}\n`);
  const end = to === undefined ? text.length : text.indexOf(`${to}\n`, start + 1);
  return text.slice(start, end);
}

const PREAMBLE = JOURNAL_DAY.slice(0, JOURNAL_DAY.indexOf('* Frost'));
const FROST = slice(JOURNAL_DAY, '* Frost :garden:', '* Kitchen');
const BEDS = slice(JOURNAL_DAY, '** Beds', '** Greenhouse');
const GREENHOUSE = slice(JOURNAL_DAY, '** Greenhouse', '* Kitchen');
const KITCHEN = slice(JOURNAL_DAY, '* Kitchen', '* Sowing');
const SOWING = slice(JOURNAL_DAY, '* Sowing');

describe('subtree range', () => {
  it('runs from the heading line to the next heading of the same or a higher level', () => {
    const s = findSubtree(JOURNAL_DAY, at(JOURNAL_DAY, '** Beds'));
    expect(JOURNAL_DAY.slice(s?.from, s?.to)).toBe(BEDS);
  });

  it('runs to the end of the file for the last subtree', () => {
    const s = findSubtree(PLAIN_NOTE, at(PLAIN_NOTE, '* Troubleshooting'));
    expect(s?.to).toBe(PLAIN_NOTE.length);
  });

  it('is null when the ordinal or the line does not match, in every operation', () => {
    for (const target of [
      { ordinal: 0, line: '* Kitchen' },
      { ordinal: 99, line: '* Kitchen' },
      { ordinal: -1, line: '* Kitchen' },
    ]) {
      expect(findSubtree(JOURNAL_DAY, target)).toBeNull();
      expect(siblingPosition(JOURNAL_DAY, target)).toBeNull();
      expect(moveSubtree(JOURNAL_DAY, target, 1)).toBeNull();
      expect(deleteSubtree(JOURNAL_DAY, target)).toBeNull();
      expect(subtreeNodeIds(JOURNAL_DAY, target)).toBeNull();
    }
  });

  it('refuses a file with a heading line the parser does not read as a heading', () => {
    const text = '* a\n* b\u2028c\nbody\n* d\n';
    const target = { ordinal: 0, line: '* a' };
    expect(deleteSubtree(text, target)).toBeNull();
    expect(moveSubtree(text, target, 1)).toBeNull();
  });
});

describe('siblings', () => {
  it('counts headings of the same level under the same parent', () => {
    expect(siblingPosition(JOURNAL_DAY, at(JOURNAL_DAY, '** Greenhouse'))).toEqual({
      index: 1,
      count: 2,
      canMoveUp: true,
      canMoveDown: false,
      parent: { ordinal: 0, line: '* Frost :garden:' },
    });
    expect(siblingPosition(JOURNAL_DAY, at(JOURNAL_DAY, '* Frost :garden:'))).toEqual({
      index: 0,
      count: 3,
      canMoveUp: false,
      canMoveDown: true,
      parent: null,
    });
    expect(siblingPosition(JOURNAL_DAY, at(JOURNAL_DAY, '*** North bed'))).toMatchObject({
      index: 0,
      count: 1,
      canMoveUp: false,
      canMoveDown: false,
    });
  });

  it('uneven level jumps: siblings are found by parent and level, as org does', () => {
    const where = (line: string) => siblingPosition(PLAIN_NOTE, at(PLAIN_NOTE, line));
    const wire = at(PLAIN_NOTE, '** Wire bin');
    expect(where('**** Base')).toMatchObject({ index: 1, count: 2, parent: wire });
    // `***` after `****`, both under Wire bin: not siblings of the `****` ones.
    expect(where('*** Leaves')).toMatchObject({ index: 0, count: 2, parent: wire });
    expect(where('** Pallet bin')).toMatchObject({ index: 1, count: 2 });
    expect(moveSubtree(PLAIN_NOTE, at(PLAIN_NOTE, '*** Leaves'), -1)).toBeNull();
    expect(moveSubtree(PLAIN_NOTE, at(PLAIN_NOTE, '**** Base'), 1)).toBeNull();
  });
});

describe('move', () => {
  it('swaps with the next sibling and leaves every other byte unchanged', () => {
    const moved = moveSubtree(JOURNAL_DAY, at(JOURNAL_DAY, '** Beds'), 1);
    expect(moved?.text).toBe(JOURNAL_DAY.replace(BEDS + GREENHOUSE, GREENHOUSE + BEDS));
    expect(moved?.target).toEqual({ ordinal: 2, line: '** Beds' });
    expect(journalHeadings(moved?.text ?? '')[2]?.line).toBe('** Beds');
  });

  it('passes several siblings at once, and keeps blank lines with their subtree', () => {
    const moved = moveSubtree(JOURNAL_DAY, at(JOURNAL_DAY, '* Frost :garden:'), 2);
    expect(moved?.text).toBe(PREAMBLE + KITCHEN + SOWING + FROST);
    expect(moved?.target).toEqual({ ordinal: 2, line: '* Frost :garden:' });
  });

  it('moves up, and the new target names the heading in the new text', () => {
    const moved = moveSubtree(JOURNAL_DAY, at(JOURNAL_DAY, '* Sowing'), -2);
    expect(moved?.text).toBe(PREAMBLE + SOWING + FROST + KITCHEN);
    expect(moved?.target).toEqual({ ordinal: 0, line: '* Sowing' });
  });

  it('keeps the preamble, keywords and the property drawers as written', () => {
    const moved = moveSubtree(JOURNAL_DAY, at(JOURNAL_DAY, '* Kitchen'), -1);
    expect(moved?.text).toBe(PREAMBLE + KITCHEN + FROST + SOWING);
    expect(moved?.text).toContain(
      '* Kitchen\nSCHEDULED: <2026-12-15 Tue>\n:PROPERTIES:\n:ID:       node-kitchen\n:END:\n',
    );
  });

  it('no final line break: the last subtree gets one when it moves away from the end', () => {
    expect(moveSubtree('x\n* a\n* b', { ordinal: 1, line: '* b' }, -1)?.text).toBe('x\n* b\n* a\n');
    expect(moveSubtree('x\n* a\n* b', { ordinal: 0, line: '* a' }, 1)?.text).toBe('x\n* b\n* a\n');
    expect(moveSubtree('* a\r\n* b', { ordinal: 1, line: '* b' }, -1)?.text).toBe('* b\r\n* a\r\n');
  });

  it('no final line break is kept when the last subtree does not move', () => {
    expect(moveSubtree('* a\n* b\n* c', { ordinal: 0, line: '* a' }, 1)?.text).toBe(
      '* b\n* a\n* c',
    );
  });

  it('zero steps is the unchanged text', () => {
    const target = at(PLAIN_NOTE, '* Ratios');
    expect(moveSubtree(PLAIN_NOTE, target, 0)).toEqual({ text: PLAIN_NOTE, target });
  });

  it('is null past the first or last sibling, and for a step that is not a whole number', () => {
    const target = at(JOURNAL_DAY, '* Kitchen');
    for (const steps of [-2, 2, 0.5, Number.NaN]) {
      expect(moveSubtree(JOURNAL_DAY, target, steps)).toBeNull();
    }
  });
});

describe('delete and undo', () => {
  it('removes the heading with its whole subtree and nothing else', () => {
    const edit = deleteSubtree(JOURNAL_DAY, at(JOURNAL_DAY, '* Frost :garden:'));
    expect(edit).toEqual({
      before: JOURNAL_DAY,
      after: PREAMBLE + KITCHEN + SOWING,
      subtopics: 3,
    });
  });

  it('a nested subtree goes with its blank lines, a drawer with its heading', () => {
    expect(deleteSubtree(JOURNAL_DAY, at(JOURNAL_DAY, '** Greenhouse'))).toMatchObject({
      after: JOURNAL_DAY.replace(GREENHOUSE, ''),
      subtopics: 0,
    });
  });

  it('the last subtree of a file with no final line break leaves what was before it', () => {
    const edit = deleteSubtree(PLAIN_NOTE, at(PLAIN_NOTE, '* Troubleshooting'));
    expect(edit?.after).toBe(PLAIN_NOTE.slice(0, PLAIN_NOTE.indexOf('* Troubleshooting')));
  });

  it('keeps the preamble of a plain note when its only kind of heading goes', () => {
    const text = '#+title: t\n\nIntro.\n\n* only\n** child\n';
    expect(deleteSubtree(text, { ordinal: 0, line: '* only' })?.after).toBe(
      '#+title: t\n\nIntro.\n\n',
    );
  });

  it('undo restores the exact bytes', () => {
    for (const text of [JOURNAL_DAY, PLAIN_NOTE, JOURNAL_DAY.replaceAll('\n', '\r\n')]) {
      for (const h of journalHeadings(text)) {
        const edit = deleteSubtree(text, h);
        expect(edit).not.toBeNull();
        if (edit) expect(undoDelete(edit.after, edit)).toBe(text);
      }
    }
  });

  it('undo refuses when the file changed at all since the delete', () => {
    const edit = deleteSubtree(JOURNAL_DAY, at(JOURNAL_DAY, '* Kitchen'));
    if (!edit) throw new Error('no edit');
    for (const current of [
      edit.before,
      `${edit.after}x`,
      edit.after.replace('Hard frost', 'Light frost'),
      edit.after.replace('Two modules.', 'Three modules.'),
      edit.after.replaceAll('\n', '\r\n'),
    ]) {
      expect(undoDelete(current, edit)).toBeNull();
    }
  });
});

describe('node IDs in a subtree', () => {
  it('lists the heading and its descendants in file order, never the file ID', () => {
    expect(subtreeNodeIds(JOURNAL_DAY, at(JOURNAL_DAY, '* Frost :garden:'))).toEqual([
      'node-greenhouse',
    ]);
    expect(subtreeNodeIds(JOURNAL_DAY, at(JOURNAL_DAY, '* Kitchen'))).toEqual(['node-kitchen']);
    expect(subtreeNodeIds(JOURNAL_DAY, at(JOURNAL_DAY, '* Sowing'))).toEqual([]);
    const both = '* a\n:PROPERTIES:\n:ID: one\n:END:\n** b\n:PROPERTIES:\n:ID: two\n:END:\n* c\n';
    expect(subtreeNodeIds(both, { ordinal: 0, line: '* a' })).toEqual(['one', 'two']);
  });

  it('includes a heading excluded from the index: an id link can still point at it', () => {
    const text = '* a\n:PROPERTIES:\n:ID: one\n:ROAM_EXCLUDE: t\n:END:\n';
    expect(subtreeNodeIds(text, { ordinal: 0, line: '* a' })).toEqual(['one']);
  });

  it('ignores a drawer that gives no ID: empty, or not under the heading', () => {
    const text = '* a\n:PROPERTIES:\n:ID:\n:END:\n** b\ntext\n:PROPERTIES:\n:ID: two\n:END:\n';
    expect(subtreeNodeIds(text, { ordinal: 0, line: '* a' })).toEqual([]);
  });
});

describe('headingHasOwnId', () => {
  it('is true only when the heading itself (not a descendant) carries the :ID:', () => {
    // Frost has no ID of its own; its child Greenhouse does.
    expect(headingHasOwnId(JOURNAL_DAY, at(JOURNAL_DAY, '* Frost :garden:'))).toBe(false);
    expect(headingHasOwnId(JOURNAL_DAY, at(JOURNAL_DAY, '** Greenhouse'))).toBe(true);
    // Kitchen's own ID sits after a SCHEDULED planning line.
    expect(headingHasOwnId(JOURNAL_DAY, at(JOURNAL_DAY, '* Kitchen'))).toBe(true);
    expect(headingHasOwnId(JOURNAL_DAY, at(JOURNAL_DAY, '* Sowing'))).toBe(false);
  });

  it('is null when the target names no heading', () => {
    expect(headingHasOwnId(JOURNAL_DAY, { ordinal: 99, line: '* Kitchen' })).toBeNull();
  });

  it('ignores an empty :ID: on the heading itself', () => {
    const text = '* a\n:PROPERTIES:\n:ID:\n:END:\n';
    expect(headingHasOwnId(text, { ordinal: 0, line: '* a' })).toBe(false);
  });
});

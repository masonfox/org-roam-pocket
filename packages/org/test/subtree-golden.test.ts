// subtree.ts against Emacs (`org-cut-subtree`, `org-move-subtree-up/down`):
// every heading of every case, every step, refusals included. CI has no Emacs,
// so the results are committed (write-subtree-golden.ts).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { deleteSubtree, journalHeadings, moveSubtree } from '../src/index';
import { ORACLE_STEPS, SUBTREE_CASES } from './subtree-cases';

interface Golden {
  cases: {
    name: string;
    text: string;
    headings: { line: string; deleted: string; moves: Record<string, string | null> }[];
  }[];
}

const golden = JSON.parse(
  readFileSync(fileURLToPath(new URL('./subtree-golden.json', import.meta.url)), 'utf8'),
) as Golden;

/**
 * The one place we do not follow org. When the file's first line is a heading
 * deeper than the one moving up, `org-get-previous-sibling` stops at the start
 * of the buffer and takes it for a sibling; the move would give it another
 * parent, which the approved design forbids. With any line before it, org
 * refuses too. These moves are refused here: [case, heading, steps].
 */
const REFUSED_UNLIKE_ORG: readonly string[] = [
  'first heading deeper than the next | * c | -1',
  'level falls under no parent | ** b | -1',
  'level falls under no parent | ** c | -2',
  'level falls under no parent | ** e | -3',
];
const seen: string[] = [];

/**
 * The one place our text differs. A file ending in a line of only spaces or
 * tabs, with no line break: moving a subtree down to the end, org appends it
 * to that line, so it stops being a heading. We start it on its own line.
 */
const GLUED_BY_ORG: readonly string[] = ['ends in a line of spaces, no line break | * a | 1'];
const glued: string[] = [];

describe('subtree edits match Emacs', () => {
  it('the committed results are of the current cases', () => {
    expect(golden.cases.map(({ name, text }) => ({ name, text }))).toEqual(SUBTREE_CASES);
  });

  it.each(golden.cases)('$name', ({ name, text, headings }) => {
    const heads = journalHeadings(text);
    expect(heads.map((h) => h.line)).toEqual(headings.map((h) => h.line));
    heads.forEach((h, i) => {
      const emacs = headings[i] as Golden['cases'][number]['headings'][number];
      expect(deleteSubtree(text, h)?.after, `delete ${h.line}`).toBe(emacs.deleted);
      expect(
        Object.keys(emacs.moves)
          .map(Number)
          .sort((a, b) => a - b),
      ).toEqual(ORACLE_STEPS);
      for (const n of ORACLE_STEPS) {
        const moved = moveSubtree(text, h, n);
        const org = emacs.moves[String(n)] ?? null;
        if (moved === null && org !== null) seen.push(`${name} | ${h.line} | ${n}`);
        else if (moved && org !== null && journalHeadings(org).length < heads.length) {
          glued.push(`${name} | ${h.line} | ${n}`);
          // Ours is org's text with the missing line break put back.
          expect(moved.text.replace(/\n(?=\* a\n)/u, '')).toBe(org);
          expect(journalHeadings(moved.text)).toHaveLength(heads.length);
        } else expect(moved?.text ?? null, `move ${h.line} by ${n}`).toBe(org);
        // The returned target is the moved heading in the moved text.
        if (moved) expect(journalHeadings(moved.text)[moved.target.ordinal]?.line).toBe(h.line);
      }
    });
  });

  it('refuses a move org allows only in the start-of-file cases listed', () => {
    expect(seen).toEqual(REFUSED_UNLIKE_ORG);
  });

  it('differs in text only where org would glue a heading onto a line of spaces', () => {
    expect(glued).toEqual(GLUED_BY_ORG);
  });
});

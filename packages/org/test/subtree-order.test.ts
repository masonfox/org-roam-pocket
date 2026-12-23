// `moveOrder`: which heading of the old text sits at each place of the moved one.
import { describe, expect, it } from 'vitest';
import { journalHeadings, moveOrder, moveSubtree } from '../src/index';
import { SUBTREE_CASES } from './subtree-cases';

describe('moveOrder', () => {
  it('names the old ordinal of every heading of the moved text, for every case and step', () => {
    let moves = 0;
    for (const { text } of SUBTREE_CASES) {
      const before = journalHeadings(text);
      for (const h of before) {
        const target = { ordinal: h.ordinal, line: h.line };
        for (let steps = -before.length; steps <= before.length; steps++) {
          const moved = moveSubtree(text, target, steps);
          const order = moveOrder(text, target, steps);
          if (!moved) {
            expect(order).toBeNull();
            continue;
          }
          moves++;
          expect(order?.map((i) => before[i]?.line)).toEqual(
            journalHeadings(moved.text).map((x) => x.line),
          );
          expect(new Set(order).size).toBe(before.length);
          expect(order?.[moved.target.ordinal]).toBe(h.ordinal);
        }
      }
    }
    expect(moves).toBeGreaterThan(20);
  });

  it('tells two headings with the same line apart', () => {
    const text = '* Same\n** one\n* Same\n** two\n';
    expect(moveOrder(text, { ordinal: 2, line: '* Same' }, -1)).toEqual([2, 3, 0, 1]);
  });
});

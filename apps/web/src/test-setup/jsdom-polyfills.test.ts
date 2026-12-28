/** @vitest-environment jsdom */
/**
 * CI flake fix: jsdom's `Range` has no `getClientRects`/
 * `getBoundingClientRect` at all (unlike `Element`, which jsdom stubs with
 * an all-zero rect). CodeMirror calls these on a measuring rAF that can
 * fire after a test's component tree is torn down, throwing an uncaught
 * `TypeError` in CI (`NoteScreen.sessionPreview.test.tsx` and friends).
 * The polyfill is installed globally (vitest.config.ts `setupFiles`); this
 * just proves it is in place and callable.
 */
import { describe, expect, it } from 'vitest';

describe('jsdom Range.getClientRects polyfill', () => {
  it('is callable and returns an empty, iterable list', () => {
    const range = document.createRange();
    range.selectNodeContents(document.body);
    const rects = range.getClientRects();
    expect(() => [...rects]).not.toThrow();
    expect([...rects]).toEqual([]);
    expect(rects.length).toBe(0);
  });

  it('getBoundingClientRect is callable and returns a zero rect', () => {
    const range = document.createRange();
    range.selectNodeContents(document.body);
    const rect = range.getBoundingClientRect();
    expect(rect.width).toBe(0);
    expect(rect.height).toBe(0);
  });

  it("never shadows Element's own getClientRects/getBoundingClientRect", () => {
    const el = document.createElement('div');
    expect(typeof el.getClientRects).toBe('function');
    expect(typeof el.getBoundingClientRect).toBe('function');
    expect(() => el.getClientRects()).not.toThrow();
  });
});

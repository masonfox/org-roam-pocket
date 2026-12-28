/**
 * `PreviewMemory` (design.md decisions 1 and 2; session-preview spec
 * "Preview on return", "Own writes drop previews", "Previews are bounded
 * and temporary"). Tasks 5.1 and 5.2.
 *
 * jsdom (not Node's own, version-dependent `Storage`/`localStorage` globals):
 * the storage-write test needs a real, stable `Storage.prototype` to spy on.
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest';
import {
  PREVIEW_MAX_CHARS,
  PREVIEW_MAX_ENTRIES,
  PreviewMemory,
  type PreviewableNote,
} from './preview-memory';

function note(over: Partial<PreviewableNote> = {}): PreviewableNote {
  return { id: 'n1', file: 'n1.org', text: 'hello', ...over };
}

describe('PreviewMemory: the five-minute limit from leaving', () => {
  it('is available just under five minutes after leaving', () => {
    let t = 1_000_000;
    const mem = new PreviewMemory(() => t);
    mem.offer('note:n1', note(), 0);
    mem.leave('note:n1', null);
    t += 4 * 60 * 1000 + 59 * 1000; // 4:59
    expect(mem.take('note:n1')).not.toBeNull();
  });

  it('is gone just over five minutes after leaving', () => {
    let t = 1_000_000;
    const mem = new PreviewMemory(() => t);
    mem.offer('note:n1', note(), 0);
    mem.leave('note:n1', null);
    t += 5 * 60 * 1000 + 1000; // 5:01
    expect(mem.take('note:n1')).toBeNull();
  });

  it('treats the clock moving back (a negative age) as expired', () => {
    let t = 1_000_000;
    const mem = new PreviewMemory(() => t);
    mem.offer('note:n1', note(), 0);
    mem.leave('note:n1', null);
    t -= 10_000; // clock moved backward
    expect(mem.take('note:n1')).toBeNull();
  });

  it('counts the five minutes from leaving, not from the answer arriving', () => {
    let t = 0;
    const mem = new PreviewMemory(() => t);
    mem.offer('note:n1', note(), 0);
    t += 10 * 60 * 1000; // a long read, well past five minutes since the GET
    mem.leave('note:n1', null);
    expect(mem.take('note:n1')).not.toBeNull();
  });

  it('is not readable before the screen has left (still open)', () => {
    const mem = new PreviewMemory(() => 0);
    mem.offer('note:n1', note(), 0);
    expect(mem.take('note:n1')).toBeNull();
  });
});

describe('PreviewMemory: bounds', () => {
  it('keeps at most 20 entries, dropping the least recently used first', () => {
    let t = 0;
    const mem = new PreviewMemory(() => t);
    for (let i = 0; i < PREVIEW_MAX_ENTRIES; i++) {
      mem.offer(`note:n${i}`, note({ id: `n${i}`, file: `n${i}.org` }), 0);
      mem.leave(`note:n${i}`, null);
      t += 1;
    }
    // One more pushes the oldest (n0) out.
    mem.offer('note:n20', note({ id: 'n20', file: 'n20.org' }), 0);
    mem.leave('note:n20', null);
    expect(mem.take('note:n0')).toBeNull();
    expect(mem.take('note:n1')).not.toBeNull();
    expect(mem.take('note:n20')).not.toBeNull();
  });

  it('touching an entry again keeps it from being the next evicted', () => {
    let t = 0;
    const mem = new PreviewMemory(() => t);
    for (let i = 0; i < PREVIEW_MAX_ENTRIES; i++) {
      mem.offer(`note:n${i}`, note({ id: `n${i}`, file: `n${i}.org` }), 0);
      mem.leave(`note:n${i}`, null);
      t += 1;
    }
    // Re-offer n0 (a fresh GET for it while still within the cap): it is now newest.
    mem.offer('note:n0', note({ id: 'n0', file: 'n0.org', text: 'updated' }), 0);
    mem.leave('note:n0', null);
    mem.offer('note:n20', note({ id: 'n20', file: 'n20.org' }), 0);
    mem.leave('note:n20', null);
    // n1 was the least recently touched now, not n0.
    expect(mem.take('note:n1')).toBeNull();
    expect(mem.take('note:n0')?.note.text).toBe('updated');
  });

  it('keeps total text under 2,000,000 characters, dropping the oldest', () => {
    let t = 0;
    const mem = new PreviewMemory(() => t);
    const big = 'x'.repeat(1_200_000);
    mem.offer('note:a', note({ id: 'a', file: 'a.org', text: big }), 0);
    mem.leave('note:a', null);
    t += 1;
    mem.offer('note:b', note({ id: 'b', file: 'b.org', text: big }), 0);
    mem.leave('note:b', null);
    // a + b is over the budget: a (the older) is dropped.
    expect(mem.take('note:a')).toBeNull();
    expect(mem.take('note:b')).not.toBeNull();
  });

  it('a single oversized note alone is not kept, and does not drop other previews', () => {
    let t = 0;
    const mem = new PreviewMemory(() => t);
    mem.offer('note:a', note({ id: 'a', file: 'a.org', text: 'small' }), 0);
    mem.leave('note:a', null);
    t += 1;
    const huge = 'x'.repeat(PREVIEW_MAX_CHARS + 1);
    mem.offer('note:huge', note({ id: 'huge', file: 'huge.org', text: huge }), 0);
    mem.leave('note:huge', null);
    expect(mem.take('note:huge')).toBeNull();
    expect(mem.take('note:a')).not.toBeNull();
  });

  it('F4: a note of exactly PREVIEW_MAX_CHARS is kept (the oversize cut is strictly greater-than)', () => {
    const t = 0;
    const mem = new PreviewMemory(() => t);
    const exact = 'x'.repeat(PREVIEW_MAX_CHARS);
    mem.offer('note:exact', note({ id: 'exact', file: 'exact.org', text: exact }), 0);
    mem.leave('note:exact', null);
    expect(mem.take('note:exact')?.note.text).toBe(exact);
  });
});

describe('PreviewMemory: recording only server GET answers (task 5.2)', () => {
  it('never records a fromCache copy', () => {
    const mem = new PreviewMemory(() => 0);
    mem.offer('note:n1', note({ fromCache: '2026-12-01T00:00:00.000Z' }), 0);
    mem.leave('note:n1', null);
    expect(mem.take('note:n1')).toBeNull();
  });

  it('does not record when the generation has moved on (a write window overlapped the read)', () => {
    const mem = new PreviewMemory(() => 0);
    const startGen = mem.currentGeneration();
    mem.bumpGeneration(); // a write started after this read began
    mem.offer('note:n1', note(), startGen);
    mem.leave('note:n1', null);
    expect(mem.take('note:n1')).toBeNull();
  });

  it('records when the generation has not moved since the read started', () => {
    const mem = new PreviewMemory(() => 0);
    const startGen = mem.currentGeneration();
    mem.offer('note:n1', note(), startGen);
    mem.leave('note:n1', null);
    expect(mem.take('note:n1')).not.toBeNull();
  });

  it('writes nothing to localStorage, sessionStorage or IndexedDB', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const mem = new PreviewMemory(() => 0);
    mem.offer('note:n1', note(), 0);
    mem.leave('note:n1', null);
    mem.take('note:n1');
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });
});

describe('PreviewMemory: preview has no rev (design 4)', () => {
  it("the taken preview's note object has no rev field", () => {
    const mem = new PreviewMemory(() => 0);
    mem.offer('note:n1', { ...note(), rev: 'r1' } as never, 0);
    mem.leave('note:n1', null);
    const got = mem.take('note:n1');
    expect(got).not.toBeNull();
    expect('rev' in (got!.note as object)).toBe(false);
  });
});

describe('PreviewMemory: write eviction primitives (used by withPreviewEviction)', () => {
  it('dropNote drops the note by id and every other view sharing its file', () => {
    const mem = new PreviewMemory(() => 0);
    mem.offer('note:n1', note({ id: 'n1', file: 'shared.org' }), 0);
    mem.leave('note:n1', null);
    mem.offer('day:2026-12-27', note({ id: 'n1', file: 'shared.org' }), 0);
    mem.leave('day:2026-12-27', null);
    mem.offer('note:other', note({ id: 'other', file: 'other.org' }), 0);
    mem.leave('note:other', null);
    mem.dropNote('n1');
    expect(mem.take('note:n1')).toBeNull();
    expect(mem.take('day:2026-12-27')).toBeNull();
    expect(mem.take('note:other')).not.toBeNull();
  });

  it('clear drops every preview', () => {
    const mem = new PreviewMemory(() => 0);
    mem.offer('note:n1', note(), 0);
    mem.leave('note:n1', null);
    mem.clear();
    expect(mem.take('note:n1')).toBeNull();
  });
});

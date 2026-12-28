/**
 * `noPreviewReason` (design.md decision 4; session-preview spec "Local text
 * comes first", "Preview is read-only"). Task 6.1.
 */
import { describe, expect, it } from 'vitest';
import { writeDraft, type Draft, type DraftStorage } from '../editor/drafts';
import { noPreviewReason, type ListableDraftStorage } from './preview-rules';

function memoryStorage(): ListableDraftStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

function draft(over: Partial<Draft> = {}): Draft {
  return {
    v: 1,
    noteId: 'n1',
    file: 'n1.org',
    baseRev: 'r1',
    baseText: 'a',
    text: 'b',
    updatedAt: 0,
    ...over,
  };
}

describe('noPreviewReason', () => {
  const base = (storage: DraftStorage | null) => ({
    noteId: 'n1',
    file: 'n1.org',
    storage: storage as ListableDraftStorage | null,
    saving: false,
  });

  it('is null (a preview may show) with nothing in the way', () => {
    expect(noPreviewReason(base(memoryStorage()))).toBeNull();
  });

  it('"just created" (openInEdit) gets no preview', () => {
    expect(noPreviewReason({ ...base(memoryStorage()), openInEdit: true })).toBe('just-created');
  });

  it('"Open as note" (editOnOpen) gets no preview', () => {
    expect(noPreviewReason({ ...base(memoryStorage()), editOnOpen: true })).toBe('edit-on-open');
  });

  it('a save still out gets no preview', () => {
    expect(noPreviewReason({ ...base(memoryStorage()), saving: true })).toBe('save-out');
  });

  it("Today's open subtopic composer with text gets no preview", () => {
    expect(noPreviewReason({ ...base(memoryStorage()), subtopicHeld: true })).toBe('subtopic-open');
  });

  it('a draft of this note on this device gets no preview', () => {
    const storage = memoryStorage();
    writeDraft(storage, draft());
    expect(noPreviewReason(base(storage))).toBe('draft');
  });

  it('a shell-held draft (storage could not keep it) gets no preview', () => {
    expect(noPreviewReason({ ...base(memoryStorage()), shellHeldDraft: true })).toBe('draft');
  });

  it('a conflict draft of this note gets no preview', () => {
    const storage = memoryStorage();
    writeDraft(storage, draft({ conflictId: 'c1' }));
    expect(noPreviewReason(base(storage))).toBe('conflict');
  });

  it("another view's draft of the same file (a heading node) gets no preview", () => {
    const storage = memoryStorage();
    // A draft under a different note id, same file.
    writeDraft(storage, draft({ noteId: 'heading-2', file: 'n1.org' }));
    expect(noPreviewReason(base(storage))).toBe('other-view-draft');
  });

  it('a draft of an unrelated file does not block a preview', () => {
    const storage = memoryStorage();
    writeDraft(storage, draft({ noteId: 'other', file: 'other.org' }));
    expect(noPreviewReason(base(storage))).toBeNull();
  });

  it("F4: this note's own draft wins over another view's draft of the same file", () => {
    const storage = memoryStorage();
    // Another view (a heading node sharing the file) also has a draft.
    writeDraft(storage, draft({ noteId: 'heading-2', file: 'n1.org' }));
    // This note's own draft too: its reason must win, not 'other-view-draft'.
    writeDraft(storage, draft({ noteId: 'n1', file: 'n1.org' }));
    expect(noPreviewReason(base(storage))).toBe('draft');
  });

  it("F4: this note's own conflict wins over another view's draft of the same file", () => {
    const storage = memoryStorage();
    writeDraft(storage, draft({ noteId: 'heading-2', file: 'n1.org' }));
    writeDraft(storage, draft({ noteId: 'n1', file: 'n1.org', conflictId: 'c1' }));
    expect(noPreviewReason(base(storage))).toBe('conflict');
  });

  it('with no storage available, only the non-storage reasons can block a preview', () => {
    expect(noPreviewReason(base(null))).toBeNull();
    expect(noPreviewReason({ ...base(null), saving: true })).toBe('save-out');
  });
});

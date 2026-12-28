/**
 * `withPreviewEviction` (design.md decision 3). Tasks 5.3 and 5.4.
 */
import { describe, expect, it, vi } from 'vitest';
import type { NotesApi } from './client';
import { PreviewMemory } from './preview-memory';
import {
  PREVIEW_READ_METHODS,
  PREVIEW_WRITE_EVICTION,
  withPreviewEviction,
} from './preview-eviction';

/**
 * Every method `NotesApi` declares, tied to the type itself (not hand-kept
 * in sync): a new method on `NotesApi` that is missing here fails to
 * compile (task 5.4's completeness check would otherwise never see it, since
 * nothing forces this list to grow with the interface).
 */
const ALL_NOTES_API_METHODS_MAP = {
  getIndex: true,
  getTasks: true,
  getNote: true,
  readNote: true,
  offlineCopy: true,
  search: true,
  saveNote: true,
  createNote: true,
  addToJournal: true,
  syncDetails: true,
  sync: true,
  listConflicts: true,
  getConflict: true,
  discardConflict: true,
  resolveNote: true,
  restoreConflict: true,
  deletion: true,
  restorePath: true,
  lastChange: true,
  linkToMoc: true,
  undoLink: true,
  deleteNote: true,
  getSettings: true,
  saveSidebarTitle: true,
  listFolders: true,
  moveNote: true,
} satisfies Record<keyof NotesApi, true>;
const ALL_NOTES_API_METHODS = Object.keys(ALL_NOTES_API_METHODS_MAP) as (keyof NotesApi)[];

function note(over: Partial<{ id: string; file: string; text: string }> = {}) {
  return { id: 'n1', file: 'n1.org', text: 'hello', ...over };
}

const unused = () => Promise.reject(new Error('unused'));
function baseApi(): NotesApi {
  return {
    getIndex: unused,
    getNote: unused,
    search: unused,
    saveNote: vi.fn(() => Promise.resolve({ kind: 'saved', rev: 'r2', changed: true } as const)),
    createNote: vi.fn(() =>
      Promise.resolve({ kind: 'created', id: 'new', title: 't', path: 'p', rev: 'r1' } as const),
    ),
  };
}

describe('task 5.4: every write method of NotesApi is classified', () => {
  it('every method is either a read or a classified write', () => {
    for (const m of ALL_NOTES_API_METHODS) {
      const isRead = (PREVIEW_READ_METHODS as readonly string[]).includes(m);
      const isWrite = m in PREVIEW_WRITE_EVICTION;
      expect([isRead, isWrite], `${m} must be exactly one of read or write`).toContain(true);
      expect(isRead && isWrite).toBe(false);
    }
  });

  it('fails if a method is in neither list (regression guard)', () => {
    const classified = new Set([...PREVIEW_READ_METHODS, ...Object.keys(PREVIEW_WRITE_EVICTION)]);
    const missing = ALL_NOTES_API_METHODS.filter((m) => !classified.has(m));
    expect(missing).toEqual([]);
  });
});

describe('withPreviewEviction: races between a read and a write', () => {
  it('a read that started before the write is not recorded once the write has started', async () => {
    const memory = new PreviewMemory(() => 0);
    const api = withPreviewEviction(baseApi(), memory);
    const startGen = memory.currentGeneration();
    await api.saveNote('n1', { text: 'x', baseRev: 'r1', device: 'Browser' });
    // The read's answer arrives only now, with the generation it started under.
    memory.offer('note:n1', note(), startGen);
    memory.leave('note:n1', null);
    expect(memory.take('note:n1')).toBeNull();
  });

  it('F3: a read offered while the write is still pending (before it settles) is not recorded, from the write-start bump alone', async () => {
    const memory = new PreviewMemory(() => 0);
    const startGen = memory.currentGeneration();
    let resolveWrite!: (r: { kind: 'saved'; rev: string; changed: boolean }) => void;
    const api = withPreviewEviction(
      {
        ...baseApi(),
        saveNote: () =>
          new Promise((resolve) => {
            resolveWrite = resolve;
          }),
      },
      memory,
    );
    const writePromise = api.saveNote('n1', { text: 'x', baseRev: 'r1', device: 'Browser' });
    // The write has not settled yet (its promise is still out): a read
    // captured before it started offers its answer right now, inside the
    // pending window. Caught only by the write's own start-time bump (the
    // settle bump has not run yet to catch it another way).
    memory.offer('note:n1', note(), startGen);
    memory.leave('note:n1', null);
    expect(memory.take('note:n1')).toBeNull();
    resolveWrite({ kind: 'saved', rev: 'r2', changed: true });
    await writePromise;
  });

  it('a read that started during the write and answers after it settled is not recorded', async () => {
    const memory = new PreviewMemory(() => 0);
    let capturedDuring: number | null = null;
    const api = withPreviewEviction(
      {
        ...baseApi(),
        saveNote: async () => {
          // A read starts while this write is out, capturing the generation.
          capturedDuring = memory.currentGeneration();
          return { kind: 'saved', rev: 'r2', changed: true };
        },
      },
      memory,
    );
    await api.saveNote('n1', { text: 'x', baseRev: 'r1', device: 'Browser' });
    memory.offer('note:n1', note(), capturedDuring!);
    memory.leave('note:n1', null);
    expect(memory.take('note:n1')).toBeNull();
  });

  it('a read that starts and answers entirely after the write settled is recorded normally', async () => {
    const memory = new PreviewMemory(() => 0);
    const api = withPreviewEviction(baseApi(), memory);
    await api.saveNote('n1', { text: 'x', baseRev: 'r1', device: 'Browser' });
    const startGen = memory.currentGeneration();
    memory.offer('note:n1', note(), startGen);
    memory.leave('note:n1', null);
    expect(memory.take('note:n1')).not.toBeNull();
  });
});

describe('withPreviewEviction: saveNote drops by file', () => {
  it('drops the saved note and another view of the same file (a heading node), not an unrelated note', async () => {
    const memory = new PreviewMemory(() => 0);
    const api = withPreviewEviction(baseApi(), memory);
    memory.offer('note:n1', note({ id: 'n1', file: 'shared.org' }), memory.currentGeneration());
    memory.leave('note:n1', null);
    memory.offer(
      'note:heading-2',
      note({ id: 'heading-2', file: 'shared.org' }),
      memory.currentGeneration(),
    );
    memory.leave('note:heading-2', null);
    memory.offer(
      'note:other',
      note({ id: 'other', file: 'other.org' }),
      memory.currentGeneration(),
    );
    memory.leave('note:other', null);
    await api.saveNote('n1', { text: 'x', baseRev: 'r1', device: 'Browser' });
    expect(memory.take('note:n1')).toBeNull();
    expect(memory.take('note:heading-2')).toBeNull();
    expect(memory.take('note:other')).not.toBeNull();
  });
});

describe('withPreviewEviction: unclassified-note writes clear everything', () => {
  it('createNote (affected notes not known beforehand) clears every preview', async () => {
    const memory = new PreviewMemory(() => 0);
    const api = withPreviewEviction(baseApi(), memory);
    memory.offer('note:n1', note(), memory.currentGeneration());
    memory.leave('note:n1', null);
    await api.createNote({ kind: 'person', title: 't', now: '2026-12-27T00:00' });
    expect(memory.take('note:n1')).toBeNull();
  });

  it('a task completion (saveNote on the task note) only drops that note, not an unrelated preview', async () => {
    const memory = new PreviewMemory(() => 0);
    const api = withPreviewEviction(baseApi(), memory);
    memory.offer(
      'note:task-note',
      note({ id: 'task-note', file: 'task.org' }),
      memory.currentGeneration(),
    );
    memory.leave('note:task-note', null);
    memory.offer(
      'day:2026-12-27',
      note({ id: 'other-day', file: 'journal.org' }),
      memory.currentGeneration(),
    );
    memory.leave('day:2026-12-27', null);
    // Tasks completion saves the task's own note (tasks/completion.ts calls saveNote).
    await api.saveNote('task-note', { text: 'x', baseRev: 'r1', device: 'Browser' });
    expect(memory.take('note:task-note')).toBeNull();
    expect(memory.take('day:2026-12-27')).not.toBeNull();
  });

  it('a queue replay (addToJournal) clears every preview, since the affected day is not known ahead', async () => {
    const memory = new PreviewMemory(() => 0);
    const api = withPreviewEviction(
      {
        ...baseApi(),
        addToJournal: vi.fn(() =>
          Promise.resolve({
            kind: 'written',
            created: false,
            id: null,
            path: 'p',
            rev: 'r2',
          } as const),
        ),
      },
      memory,
    );
    memory.offer(
      'day:2026-12-27',
      note({ id: 'd1', file: 'journal/2026-12-27.org' }),
      memory.currentGeneration(),
    );
    memory.leave('day:2026-12-27', null);
    await api.addToJournal?.({ date: '2026-12-27', topic: { heading: 'x' } });
    expect(memory.take('day:2026-12-27')).toBeNull();
  });
});

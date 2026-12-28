/**
 * `withPreviewEviction` (design.md decision 3; session-preview spec "Own
 * writes drop previews"). Wraps the outermost `NotesApi` in `createApp` so
 * every write — a screen's save, a task completion, the offline queue's
 * replay — passes through it. A write to a known note's id drops the
 * preview of every view holding its file; any other write (its affected
 * notes not known from the call alone) drops every preview.
 *
 * Each write raises `PreviewMemory`'s generation when it starts and again
 * when it settles, so a GET whose window overlaps the write — whichever
 * side it began or finished on — is never recorded as a preview (covered by
 * `PreviewMemory.offer`'s own generation check, not by anything here).
 */
import type { NotesApi } from './client';
import type { PreviewMemory } from './preview-memory';

/** How a write affects previews: by the note it names, or by clearing all, or not at all. */
type Eviction = 'note' | 'all' | 'none';

/**
 * Every write method of `NotesApi`, classified. A method not listed here and
 * not in `PREVIEW_READ_METHODS` fails `preview-eviction.test.ts`'s
 * completeness check (task 5.4): a new write must be classified before it
 * can ship.
 */
export const PREVIEW_WRITE_EVICTION: Record<string, Eviction> = {
  saveNote: 'note',
  createNote: 'all',
  addToJournal: 'all',
  linkToMoc: 'all',
  undoLink: 'all',
  deleteNote: 'all',
  moveNote: 'all',
  resolveNote: 'all',
  restoreConflict: 'all',
  restorePath: 'all',
  sync: 'all',
  // Drops a conflict record only; never changes a note's file text.
  discardConflict: 'none',
  // Changes the sidebar's title (app settings), never a note's text.
  saveSidebarTitle: 'none',
};

/** Every read-only `NotesApi` method (no preview effect either way). */
export const PREVIEW_READ_METHODS = [
  'getIndex',
  'getTasks',
  'getNote',
  'readNote',
  'offlineCopy',
  'search',
  'syncDetails',
  'listConflicts',
  'getConflict',
  'deletion',
  'lastChange',
  'getSettings',
  'listFolders',
] as const;

function around<A extends unknown[], R>(
  memory: PreviewMemory,
  evict: (args: A) => void,
  fn: (...a: A) => Promise<R>,
): (...a: A) => Promise<R> {
  return async (...args: A) => {
    memory.bumpGeneration();
    evict(args);
    try {
      return await fn(...args);
    } finally {
      memory.bumpGeneration();
    }
  };
}

const dropAll = (memory: PreviewMemory) => () => memory.clear();

export function withPreviewEviction(api: NotesApi, memory: PreviewMemory): NotesApi {
  const clearAll = dropAll(memory);
  const saveNote = around<
    Parameters<NotesApi['saveNote']>,
    Awaited<ReturnType<NotesApi['saveNote']>>
  >(memory, ([id]) => memory.dropNote(id), api.saveNote.bind(api));
  const createNote = around<
    Parameters<NotesApi['createNote']>,
    Awaited<ReturnType<NotesApi['createNote']>>
  >(memory, clearAll, api.createNote.bind(api));
  return {
    ...api,
    saveNote,
    createNote,
    ...(api.addToJournal
      ? { addToJournal: around(memory, clearAll, api.addToJournal.bind(api)) }
      : {}),
    ...(api.linkToMoc ? { linkToMoc: around(memory, clearAll, api.linkToMoc.bind(api)) } : {}),
    ...(api.undoLink ? { undoLink: around(memory, clearAll, api.undoLink.bind(api)) } : {}),
    ...(api.deleteNote ? { deleteNote: around(memory, clearAll, api.deleteNote.bind(api)) } : {}),
    ...(api.moveNote ? { moveNote: around(memory, clearAll, api.moveNote.bind(api)) } : {}),
    ...(api.resolveNote
      ? { resolveNote: around(memory, clearAll, api.resolveNote.bind(api)) }
      : {}),
    ...(api.restoreConflict
      ? { restoreConflict: around(memory, clearAll, api.restoreConflict.bind(api)) }
      : {}),
    ...(api.restorePath
      ? { restorePath: around(memory, clearAll, api.restorePath.bind(api)) }
      : {}),
    ...(api.sync ? { sync: around(memory, clearAll, api.sync.bind(api)) } : {}),
  };
}

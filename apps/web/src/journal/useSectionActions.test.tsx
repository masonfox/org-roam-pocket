/** @vitest-environment jsdom */
/**
 * section-actions (AC7-AC10): `useSectionActions` driven directly against a
 * minimal `NotesApi` double (no draft, no editor), as `completion.test.tsx`
 * does for `useCompleteTask`. Covers move mode (one save on Done, net-zero
 * writes nothing, Cancel writes nothing, a stale move refuses), delete with
 * Undo (reads the current text first, refuses on a changed file), the
 * confirm dialog's backlinks lookup, and the offline reason exported for the
 * UI layer.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse, NotesApi, SaveRequest, SaveResult } from '../api/client';
import {
  ACTION_CONFLICT,
  OFFLINE_REASON,
  UNDO_DELETE_REFUSED,
  useSectionActions,
} from './useSectionActions';

afterEach(() => {
  vi.restoreAllMocks();
});

const unused = () => Promise.reject(new Error('unused'));

/** Two top-level headings, the first with one child: siblings at the top level. */
const TEXT = '* Frost\n** Mulch\n* Beds\n';

function memoryApi(initial: string, answer?: SaveResult) {
  let note: NoteResponse = {
    id: 'day-1',
    title: 'Day',
    aliases: [],
    file: 'journal/2026-12-22.org',
    level: 0,
    olp: null,
    tags: [],
    type: 'journal',
    rev: 'r1',
    text: initial,
    backlinks: [],
  };
  let n = 1;
  const saves: SaveRequest[] = [];
  const api: NotesApi = {
    getIndex: unused,
    search: unused,
    createNote: unused,
    getNote: (id: string) =>
      id === note.id ? Promise.resolve(note) : Promise.reject(new Error('404')),
    saveNote: (_id, body) => {
      saves.push(body);
      if (answer) return Promise.resolve(answer);
      note = { ...note, rev: `r${++n}`, text: body.text };
      return Promise.resolve({ kind: 'saved', rev: note.rev, changed: true });
    },
  };
  return { api, saves, current: () => note, note };
}

function setup(initial = TEXT, answer?: SaveResult) {
  const mem = memoryApi(initial, answer);
  const showToast = vi.fn();
  const onStatus = vi.fn();
  const hook = renderHook(() =>
    useSectionActions({ api: mem.api, online: true, showToast, onStatus }),
  );
  return { ...mem, showToast, onStatus, hook };
}

describe('move mode (AC9: one save on Done, nothing on Cancel or a net-zero move)', () => {
  /** Three top-level siblings, so Frost can move down twice. */
  const MOVE_TEXT = '* Frost\n** Mulch\n* Beds\n* Walk\n';

  it('Move down twice then Done writes one save with the heading two places down', async () => {
    const { hook, saves, current } = setup(MOVE_TEXT);
    const note = { id: 'day-1', rev: 'r1', text: MOVE_TEXT };
    act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
    await waitFor(() => expect(hook.result.current.move?.steps).toBe(1));
    act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
    await waitFor(() => expect(hook.result.current.move?.steps).toBe(2));
    await act(() => hook.result.current.doneMove());
    expect(saves).toHaveLength(1);
    expect(current().text).toBe('* Beds\n* Walk\n* Frost\n** Mulch\n');
    expect(hook.result.current.move).toBeNull();
  });

  it('Cancel writes nothing', async () => {
    const { hook, saves } = setup(MOVE_TEXT);
    const note = { id: 'day-1', rev: 'r1', text: MOVE_TEXT };
    act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
    await waitFor(() => expect(hook.result.current.move).not.toBeNull());
    act(() => hook.result.current.cancelMove());
    expect(saves).toHaveLength(0);
    expect(hook.result.current.move).toBeNull();
  });

  it('a net-zero move (down then up) writes nothing on Done', async () => {
    const { hook, saves } = setup(MOVE_TEXT);
    const note = { id: 'day-1', rev: 'r1', text: MOVE_TEXT };
    act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
    await waitFor(() => expect(hook.result.current.move?.steps).toBe(1));
    act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', -1));
    await waitFor(() => expect(hook.result.current.move?.steps).toBe(0));
    await act(() => hook.result.current.doneMove());
    expect(saves).toHaveLength(0);
  });

  it('a conflict on Done (the file changed under the pending move) is reported, nothing committed', async () => {
    const { hook, saves, showToast, note, api } = setup(MOVE_TEXT);
    act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
    await waitFor(() => expect(hook.result.current.move).not.toBeNull());
    // The day changed under the pending move: the first sibling no longer exists.
    vi.spyOn(api, 'getNote').mockResolvedValueOnce({ ...note, text: '* Only one\n' });
    await act(() => hook.result.current.doneMove());
    expect(saves).toHaveLength(0);
    expect(showToast).toHaveBeenCalledWith({ message: ACTION_CONFLICT });
  });
});

describe('delete with Undo (AC8)', () => {
  it('deletes the subtree, one save, and Undo restores the exact bytes', async () => {
    const { hook, saves, current, showToast } = setup();
    const note = { id: 'day-1', rev: 'r1', text: TEXT };
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    expect(saves).toHaveLength(1);
    expect(current().text).toBe('* Beds\n');
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Deleted "Frost" and 1 subtopic',
        action: expect.objectContaining({ label: 'Undo' }),
      }),
    );
    const toastCall = showToast.mock.calls.at(-1)![0];
    await act(() => toastCall.action.onAction());
    expect(saves).toHaveLength(2);
    expect(current().text).toBe(TEXT);
  });

  it('Undo is refused, and writes nothing, when the file changed since the delete', async () => {
    const { hook, saves, current, showToast } = setup();
    const note = { id: 'day-1', rev: 'r1', text: TEXT };
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    expect(saves).toHaveLength(1);
    // Something else changed the file (e.g. Emacs) before Undo is pressed.
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Beds' }, 'Beds'),
    );
    expect(saves).toHaveLength(2);
    const toastCall = showToast.mock.calls[0]![0];
    await act(() => toastCall.action.onAction());
    expect(saves).toHaveLength(2);
    expect(showToast).toHaveBeenCalledWith({ message: UNDO_DELETE_REFUSED });
    expect(current().text).not.toBe(TEXT);
  });

  it('a subtree holding a node ID opens the confirm dialog first; nothing is deleted until confirmed', async () => {
    const withNode = '* Frost\n** Mulch\n:PROPERTIES:\n:ID: n-1\n:END:\n* Beds\n';
    const { hook, saves } = setup(withNode);
    const note = { id: 'day-1', rev: 'r1', text: withNode };
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    expect(saves).toHaveLength(0);
    await waitFor(() => expect(hook.result.current.confirm).not.toBeNull());
    expect(hook.result.current.confirm?.name).toBe('Frost');
    await act(() => hook.result.current.confirmDelete());
    expect(saves).toHaveLength(1);
    expect(hook.result.current.confirm).toBeNull();
  });

  it('Cancel on the confirm dialog writes nothing', async () => {
    const withNode = '* Frost\n:PROPERTIES:\n:ID: n-1\n:END:\n* Beds\n';
    const { hook, saves } = setup(withNode);
    const note = { id: 'day-1', rev: 'r1', text: withNode };
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    await waitFor(() => expect(hook.result.current.confirm).not.toBeNull());
    act(() => hook.result.current.cancelDelete());
    expect(saves).toHaveLength(0);
    expect(hook.result.current.confirm).toBeNull();
  });

  it('lists the deduped backlinks of every node ID in the subtree', async () => {
    const withNode = '* Frost\n:PROPERTIES:\n:ID: n-1\n:END:\n* Beds\n';
    const mem = memoryApi(withNode);
    const original = mem.api.getNote.bind(mem.api);
    mem.api.getNote = (id: string) =>
      id === 'n-1'
        ? Promise.resolve({
            ...mem.note,
            id: 'n-1',
            backlinks: [
              { sourceId: 'a', sourceTitle: 'A', sourceType: 'note' as const },
              { sourceId: 'a', sourceTitle: 'A', sourceType: 'note' as const },
              { sourceId: 'b', sourceTitle: 'B', sourceType: 'note' as const },
            ],
          })
        : original(id);
    const showToast = vi.fn();
    const hook = renderHook(() =>
      useSectionActions({ api: mem.api, online: true, showToast, onStatus: vi.fn() }),
    );
    const note = { id: 'day-1', rev: 'r1', text: withNode };
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    await waitFor(() => expect(hook.result.current.confirm?.linking).not.toBeNull());
    expect(hook.result.current.confirm?.linking?.map((r) => r.sourceId)).toEqual(['a', 'b']);
  });

  it('says no other notes link there when the node has no backlinks', async () => {
    const withNode = '* Frost\n:PROPERTIES:\n:ID: n-1\n:END:\n* Beds\n';
    const mem = memoryApi(withNode);
    const original = mem.api.getNote.bind(mem.api);
    mem.api.getNote = (id: string) =>
      id === 'n-1' ? Promise.resolve({ ...mem.note, id: 'n-1', backlinks: [] }) : original(id);
    const hook = renderHook(() =>
      useSectionActions({ api: mem.api, online: true, showToast: vi.fn(), onStatus: vi.fn() }),
    );
    const note = { id: 'day-1', rev: 'r1', text: withNode };
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    await waitFor(() => expect(hook.result.current.confirm?.linking).not.toBeNull());
    expect(hook.result.current.confirm?.linking).toEqual([]);
    expect(hook.result.current.confirm?.fetchFailed).toBe(false);
  });
});

describe('the offline reason (AC10)', () => {
  it('exports the fixed sentence Move/Delete show while offline', () => {
    expect(OFFLINE_REASON).toBe('Offline');
  });
});

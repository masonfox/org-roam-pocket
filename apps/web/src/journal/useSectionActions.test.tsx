/** @vitest-environment jsdom */
/**
 * section-actions (AC7-AC10): `useSectionActions` driven directly against a
 * minimal `NotesApi` double (no draft, no editor), as `completion.test.tsx`
 * does for `useCompleteTask`. Covers:
 *
 * - Done and Delete go through the ordinary save flow (`SaveController`,
 *   coordinator defect 1): the loaded `rev` is sent as `baseRev`, a 409
 *   conflict keeps a local draft and commits nothing more, and a network
 *   failure is Not synced with its draft kept — exactly like a section save.
 * - Move and Delete are computed once, synchronously, from the text already
 *   loaded (coordinator defect 2 and 3): `step` never reads the note again,
 *   so rapid taps cannot lose a step to a stale async read, and a file with
 *   two identical heading lines is never confused (matched by ordinal in the
 *   loaded text, not re-found by line in some later fetch).
 * - The header status never reports Saved while a move is pending
 *   (coordinator defect 4).
 * - Delete with Undo (reads the current text first, refuses on a changed
 *   file — the one place that *does* re-read), the confirm dialog's
 *   backlinks lookup, and the offline reason exported for the UI layer.
 */
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NoteResponse, NotesApi, SaveRequest, SaveResult } from '../api/client';
import { defaultStorage, readDraft, writeDraft } from '../editor/drafts';
import {
  ACTION_CONFLICT,
  ACTION_NOT_SYNCED,
  OFFLINE_REASON,
  UNDO_DELETE_REFUSED,
  movingPosition,
  useSectionActions,
} from './useSectionActions';

afterEach(() => {
  vi.restoreAllMocks();
  defaultStorage()?.removeItem('orp-draft:day-1');
});

const unused = () => Promise.reject(new Error('unused'));

/** `useSectionActions` reads `useQueryClient()` (section-actions' own cache
 * sync, mirroring `useSectionEdit`'s): every `renderHook` needs this. */
function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient();
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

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
  const hook = renderHook(
    () => useSectionActions({ api: mem.api, online: true, showToast, onStatus }),
    { wrapper },
  );
  return { ...mem, showToast, onStatus, hook };
}

const asNoteRef = (note: { id: string; rev: string; text: string; file?: string }) => note;

describe('move mode (AC9: one save on Done, nothing on Cancel or a net-zero move)', () => {
  /** Three top-level siblings, so Frost can move down twice. */
  const MOVE_TEXT = '* Frost\n** Mulch\n* Beds\n* Walk\n';

  it('Move down twice then Done writes one save with the heading two places down', async () => {
    const { hook, saves, current } = setup(MOVE_TEXT);
    const note = asNoteRef({ id: 'day-1', rev: 'r1', text: MOVE_TEXT, file: 'journal/d.org' });
    act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
    expect(hook.result.current.move?.steps).toBe(1);
    act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
    expect(hook.result.current.move?.steps).toBe(2);
    await act(() => hook.result.current.doneMove());
    expect(saves).toHaveLength(1);
    expect(saves[0]).toMatchObject({ baseRev: 'r1' });
    expect(current().text).toBe('* Beds\n* Walk\n* Frost\n** Mulch\n');
    expect(hook.result.current.move).toBeNull();
  });

  it('Cancel writes nothing', async () => {
    const { hook, saves } = setup(MOVE_TEXT);
    const note = asNoteRef({ id: 'day-1', rev: 'r1', text: MOVE_TEXT });
    act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
    expect(hook.result.current.move).not.toBeNull();
    act(() => hook.result.current.cancelMove());
    expect(saves).toHaveLength(0);
    expect(hook.result.current.move).toBeNull();
  });

  it('a net-zero move (down then up) writes nothing on Done', async () => {
    const { hook, saves } = setup(MOVE_TEXT);
    const note = asNoteRef({ id: 'day-1', rev: 'r1', text: MOVE_TEXT });
    act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
    expect(hook.result.current.move?.steps).toBe(1);
    act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', -1));
    expect(hook.result.current.move?.steps).toBe(0);
    await act(() => hook.result.current.doneMove());
    expect(saves).toHaveLength(0);
  });

  describe('defect 2 + 3: step is synchronous and pure over the loaded text', () => {
    it('never reads the note again while stepping or on Done: no stale re-read of fresh text', async () => {
      const { hook, api } = setup(MOVE_TEXT);
      const spy = vi.spyOn(api, 'getNote');
      const note = asNoteRef({ id: 'day-1', rev: 'r1', text: MOVE_TEXT });
      act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
      // The preview updates in the very same tick: no awaited fetch in between.
      expect(hook.result.current.move?.current).toEqual({ ordinal: 1, line: '* Frost' });
      expect(spy).not.toHaveBeenCalled();
      await act(() => hook.result.current.doneMove());
      // Done resolves the move from `baseText`; the only read is the save
      // flow's post-save refresh (`adopt`), after the save itself.
      expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
    });

    it('two rapid taps land both steps (no lost step to a stale closure)', () => {
      const { hook } = setup(MOVE_TEXT);
      const note = asNoteRef({ id: 'day-1', rev: 'r1', text: MOVE_TEXT });
      act(() => {
        hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1);
        hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1);
      });
      expect(hook.result.current.move?.steps).toBe(2);
    });

    it('a heading matched by ordinal, not by line text: two identical heading lines never confuse a step', () => {
      // Two siblings share the exact same heading line; the first (ordinal 0) is moving.
      const text = '* Note\n* Note\n* Other\n';
      const { hook } = setup(text);
      const note = asNoteRef({ id: 'day-1', rev: 'r1', text });
      act(() => hook.result.current.step(note, { ordinal: 0, line: '* Note' }, 'Note', 1));
      // Moved past the second "* Note" (ordinal 1), landing before "* Other": ordinal 1 now.
      expect(hook.result.current.move?.current).toEqual({ ordinal: 1, line: '* Note' });
    });
  });

  describe('movingPosition: up/down enablement while a subtree with children moves', () => {
    it(
      'the row’s own up/down state, not siblingsOf(baseText, current): `current`’s ordinal is in the ' +
        'moved text, a different numbering than baseText whenever the passed sibling has children',
      () => {
        // Frost (ordinal 0) has a child Mulch (ordinal 1); Beds (ordinal 2) and
        // Walk (ordinal 3) have none. siblingsOf(MOVE_TEXT, move.current) would
        // locate baseText's ordinal 1 ("** Mulch") against move.current's line
        // ("* Frost") and find nothing — exactly the bug movingPosition avoids.
        const { hook } = setup(MOVE_TEXT);
        const note = asNoteRef({ id: 'day-1', rev: 'r1', text: MOVE_TEXT });
        act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
        const move = hook.result.current.move!;
        // siblingsOf(baseText, current) — the old computation — fails to locate
        // it at all: baseText's ordinal 1 is "** Mulch", not "* Frost".
        expect(hook.result.current.siblingsOf(move.baseText, move.current)).toBeNull();
        expect(movingPosition(move)).toEqual({ canMoveUp: true, canMoveDown: true });
      },
    );

    it('at the last sibling, Down is disabled; at the first, Up is', () => {
      const { hook } = setup(MOVE_TEXT);
      const note = asNoteRef({ id: 'day-1', rev: 'r1', text: MOVE_TEXT });
      act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
      act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
      // Frost is now past both Beds and Walk: the last top-level sibling.
      expect(movingPosition(hook.result.current.move!)).toEqual({
        canMoveUp: true,
        canMoveDown: false,
      });
      act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', -1));
      act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', -1));
      // Back at the first sibling.
      expect(movingPosition(hook.result.current.move!)).toEqual({
        canMoveUp: false,
        canMoveDown: true,
      });
    });
  });

  describe('defect 1: Done reuses the section save flow', () => {
    it('a conflict on Done keeps a local draft and commits nothing further', async () => {
      const { hook, saves, current, showToast } = setup(MOVE_TEXT, {
        kind: 'conflict',
        conflictId: 'c-1',
      });
      const note = asNoteRef({ id: 'day-1', rev: 'r1', text: MOVE_TEXT, file: 'journal/d.org' });
      act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
      act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
      await act(() => hook.result.current.doneMove());
      expect(saves).toHaveLength(1);
      expect(saves[0]).toMatchObject({ baseRev: 'r1' });
      expect(current().text).toBe(MOVE_TEXT);
      expect(showToast).toHaveBeenCalledWith({ message: ACTION_CONFLICT });
      expect(hook.result.current.move).toBeNull();
      const draft = readDraft(defaultStorage(), 'day-1');
      expect(draft?.conflictId).toBe('c-1');
      expect(draft?.baseRev).toBe('r1');
    });

    it('a network failure on Done is Not synced, keeps its draft, and commits nothing', async () => {
      const { hook, saves, current, showToast } = setup(MOVE_TEXT, { kind: 'offline' });
      const note = asNoteRef({ id: 'day-1', rev: 'r1', text: MOVE_TEXT, file: 'journal/d.org' });
      act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
      await act(() => hook.result.current.doneMove());
      expect(saves).toHaveLength(1);
      expect(current().text).toBe(MOVE_TEXT);
      // correctness-4: Not synced is a different kind from Conflict, and gets its own,
      // accurate wording (never the Conflict sentence, which is false here).
      expect(showToast).toHaveBeenCalledWith({ message: ACTION_NOT_SYNCED });
      const draft = readDraft(defaultStorage(), 'day-1');
      expect(draft?.notSynced).toBe(true);
    });
  });

  describe('defect 4: the header status never says Saved while a move is pending', () => {
    it('reports nothing-saved while steps are pending, and Saved only once Done settles', async () => {
      const { hook, onStatus } = setup(MOVE_TEXT);
      const note = asNoteRef({ id: 'day-1', rev: 'r1', text: MOVE_TEXT, file: 'journal/d.org' });
      act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
      act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
      expect(onStatus).not.toHaveBeenCalledWith({ kind: 'saved' }, expect.anything());
      await act(() => hook.result.current.doneMove());
      expect(onStatus).toHaveBeenCalledWith({ kind: 'saved' }, null);
    });
  });
});

describe('delete with Undo (AC8)', () => {
  it('deletes the subtree, one save, and Undo restores the exact bytes', async () => {
    const { hook, saves, current, showToast } = setup();
    const note = asNoteRef({ id: 'day-1', rev: 'r1', text: TEXT });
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
    const note = asNoteRef({ id: 'day-1', rev: 'r1', text: TEXT });
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    expect(saves).toHaveLength(1);
    // Something else changed the file (e.g. Emacs) before Undo is pressed.
    await act(() =>
      hook.result.current.requestDelete(
        { id: 'day-1', rev: current().rev, text: current().text },
        { ordinal: 0, line: '* Beds' },
        'Beds',
      ),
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
    const note = asNoteRef({ id: 'day-1', rev: 'r1', text: withNode });
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    expect(saves).toHaveLength(0);
    expect(hook.result.current.confirm).not.toBeNull();
    expect(hook.result.current.confirm?.name).toBe('Frost');
    await act(() => hook.result.current.confirmDelete());
    expect(saves).toHaveLength(1);
    expect(hook.result.current.confirm).toBeNull();
  });

  it('Cancel on the confirm dialog writes nothing', async () => {
    const withNode = '* Frost\n:PROPERTIES:\n:ID: n-1\n:END:\n* Beds\n';
    const { hook, saves } = setup(withNode);
    const note = asNoteRef({ id: 'day-1', rev: 'r1', text: withNode });
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    expect(hook.result.current.confirm).not.toBeNull();
    act(() => hook.result.current.cancelDelete());
    expect(saves).toHaveLength(0);
    expect(hook.result.current.confirm).toBeNull();
  });

  describe('defect 1 + 2 for Delete: the loaded text/rev, reused save flow', () => {
    it('a conflict on confirmDelete keeps a draft and commits nothing', async () => {
      const withNode = '* Frost\n:PROPERTIES:\n:ID: n-1\n:END:\n* Beds\n';
      const { hook, saves, current, showToast } = setup(withNode, {
        kind: 'conflict',
        conflictId: 'c-2',
      });
      const note = asNoteRef({ id: 'day-1', rev: 'r1', text: withNode, file: 'journal/d.org' });
      await act(() =>
        hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
      );
      await act(() => hook.result.current.confirmDelete());
      expect(saves).toHaveLength(1);
      expect(saves[0]).toMatchObject({ baseRev: 'r1' });
      expect(current().text).toBe(withNode);
      expect(showToast).toHaveBeenCalledWith({ message: ACTION_CONFLICT });
      const draft = readDraft(defaultStorage(), 'day-1');
      expect(draft?.conflictId).toBe('c-2');
    });

    it('a plain delete (no confirm) sends the loaded rev as baseRev, unread again', async () => {
      const { hook, saves, api } = setup(TEXT);
      const spy = vi.spyOn(api, 'getNote');
      const note = asNoteRef({ id: 'day-1', rev: 'r1', text: TEXT });
      await act(() =>
        hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
      );
      expect(saves).toHaveLength(1);
      expect(saves[0]).toMatchObject({ baseRev: 'r1' });
      // One read, at most: the save flow's post-save refresh, not a precheck.
      expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
    });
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
    const hook = renderHook(
      () => useSectionActions({ api: mem.api, online: true, showToast, onStatus: vi.fn() }),
      { wrapper },
    );
    const note = asNoteRef({ id: 'day-1', rev: 'r1', text: withNode });
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(hook.result.current.confirm?.linking).not.toBeNull();
    expect(hook.result.current.confirm?.linking?.map((r) => r.sourceId)).toEqual(['a', 'b']);
  });

  it('says no other notes link there when the node has no backlinks', async () => {
    const withNode = '* Frost\n:PROPERTIES:\n:ID: n-1\n:END:\n* Beds\n';
    const mem = memoryApi(withNode);
    const original = mem.api.getNote.bind(mem.api);
    mem.api.getNote = (id: string) =>
      id === 'n-1' ? Promise.resolve({ ...mem.note, id: 'n-1', backlinks: [] }) : original(id);
    const hook = renderHook(
      () =>
        useSectionActions({ api: mem.api, online: true, showToast: vi.fn(), onStatus: vi.fn() }),
      { wrapper },
    );
    const note = asNoteRef({ id: 'day-1', rev: 'r1', text: withNode });
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(hook.result.current.confirm?.linking).toEqual([]);
    expect(hook.result.current.confirm?.fetchFailed).toBe(false);
  });

  it('correctness-4: a network failure on confirmDelete is Not synced, not the Conflict sentence', async () => {
    const withNode = '* Frost\n:PROPERTIES:\n:ID: n-1\n:END:\n* Beds\n';
    const { hook, saves, current, showToast } = setup(withNode, { kind: 'offline' });
    const note = asNoteRef({ id: 'day-1', rev: 'r1', text: withNode, file: 'journal/d.org' });
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    await act(() => hook.result.current.confirmDelete());
    expect(saves).toHaveLength(1);
    expect(current().text).toBe(withNode);
    expect(showToast).toHaveBeenCalledWith({ message: ACTION_NOT_SYNCED });
  });

  it('correctness-2: ownNote is true only when the heading itself (not a descendant) has the ID', async () => {
    const descendantOnly = '* Frost\n** Mulch\n:PROPERTIES:\n:ID: n-1\n:END:\n* Beds\n';
    const { hook } = setup(descendantOnly);
    const note = asNoteRef({ id: 'day-1', rev: 'r1', text: descendantOnly });
    await act(() =>
      hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    expect(hook.result.current.confirm?.ownNote).toBe(false);
    expect(hook.result.current.confirm?.descendantNoteCount).toBe(1);

    const ownHeading =
      '* Frost\n:PROPERTIES:\n:ID: n-1\n:END:\n** Mulch\n:PROPERTIES:\n:ID: n-2\n:END:\n* Beds\n';
    const { hook: hook2 } = setup(ownHeading);
    const note2 = asNoteRef({ id: 'day-1', rev: 'r1', text: ownHeading });
    await act(() =>
      hook2.result.current.requestDelete(note2, { ordinal: 0, line: '* Frost' }, 'Frost'),
    );
    expect(hook2.result.current.confirm?.ownNote).toBe(true);
    expect(hook2.result.current.confirm?.descendantNoteCount).toBe(1);
  });

  describe('test-1: the backlinks fetch failure branch of requestDelete', () => {
    it('sets fetchFailed when one of the subtree node ID lookups rejects', async () => {
      const withNode = '* Frost\n:PROPERTIES:\n:ID: n-1\n:END:\n* Beds\n';
      const mem = memoryApi(withNode);
      const original = mem.api.getNote.bind(mem.api);
      mem.api.getNote = (id: string) =>
        id === 'n-1' ? Promise.reject(new Error('network')) : original(id);
      const hook = renderHook(
        () =>
          useSectionActions({ api: mem.api, online: true, showToast: vi.fn(), onStatus: vi.fn() }),
        { wrapper },
      );
      const note = asNoteRef({ id: 'day-1', rev: 'r1', text: withNode });
      await act(() =>
        hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(hook.result.current.confirm?.fetchFailed).toBe(true);
      // Never a false "no links": linking stays null when the fetch failed.
      expect(hook.result.current.confirm?.linking).toBeNull();
    });
  });

  describe("test-2: doneMove's stale-session guard", () => {
    it('a save in flight that is cancelled before it resolves does not clobber the cancelled state', async () => {
      const MOVE_TEXT = '* Frost\n** Mulch\n* Beds\n* Walk\n';
      let resolveSave: ((r: SaveResult) => void) | null = null;
      const mem = memoryApi(MOVE_TEXT);
      const original = mem.api.saveNote.bind(mem.api);
      mem.api.saveNote = (id, body) =>
        new Promise((resolve) => {
          resolveSave = resolve;
          void original(id, body);
        });
      const showToast = vi.fn();
      const hook = renderHook(
        () => useSectionActions({ api: mem.api, online: true, showToast, onStatus: vi.fn() }),
        { wrapper },
      );
      const note = asNoteRef({ id: 'day-1', rev: 'r1', text: MOVE_TEXT, file: 'journal/d.org' });
      act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
      let settled = false;
      const donePromise = hook.result.current.doneMove().then(() => {
        settled = true;
      });
      // Let doneMove reach the save call (the dynamic SaveController import
      // resolves over a few microtask ticks) before Cancel races it.
      for (let i = 0; i < 20 && !resolveSave; i++) {
        await act(async () => {
          await Promise.resolve();
        });
      }
      expect(resolveSave).not.toBeNull();
      // Cancel fires while the save is still in flight (a stale Escape/Cancel race).
      act(() => hook.result.current.cancelMove());
      expect(hook.result.current.move).toBeNull();
      resolveSave!({ kind: 'saved', rev: 'r2', changed: true });
      await act(async () => {
        await donePromise;
      });
      expect(settled).toBe(true);
      // The stale session's post-save effects never ran: no conflict/not-synced
      // toast for a save that in fact succeeded, and `move` is still cleared
      // (cancel's own null), not clobbered by the late save's own setMove(null)
      // running twice or reviving state.
      expect(showToast).not.toHaveBeenCalled();
      expect(hook.result.current.move).toBeNull();
    });
  });

  describe('a11y-5: focus after a successful delete', () => {
    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('moves focus to the previous remaining heading, never leaving it on <body>', async () => {
      document.body.innerHTML = `
        <div data-section="0"><button aria-label="Edit “Frost”">edit</button></div>
        <div data-section="2"><button aria-label="Edit “Beds”">edit</button></div>
      `;
      const { hook } = setup(TEXT);
      const note = asNoteRef({ id: 'day-1', rev: 'r1', text: TEXT });
      await act(() =>
        hook.result.current.requestDelete(note, { ordinal: 2, line: '* Beds' }, 'Beds'),
      );
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(document.activeElement).not.toBe(document.body);
      expect((document.activeElement as HTMLElement | null)?.getAttribute('aria-label')).toBe(
        'Edit “Frost”',
      );
    });

    it('does not steal focus from a control already claimed since the delete settled', async () => {
      document.body.innerHTML = `
        <div data-section="0"><button aria-label="Edit “Frost”">edit</button></div>
        <button id="elsewhere">Undo</button>
      `;
      const { hook } = setup(TEXT);
      const note = asNoteRef({ id: 'day-1', rev: 'r1', text: TEXT });
      await act(() =>
        hook.result.current.requestDelete(note, { ordinal: 0, line: '* Frost' }, 'Frost'),
      );
      document.getElementById('elsewhere')!.focus();
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      expect((document.activeElement as HTMLElement | null)?.id).toBe('elsewhere');
    });
  });
});

describe('the offline reason (AC10)', () => {
  it('exports the fixed sentence Move/Delete show while offline', () => {
    expect(OFFLINE_REASON).toBe('Offline');
  });
});

describe('a server-merged save keeps the merged text, not the text first sent', () => {
  const note = { id: 'day-1', rev: 'r1', text: TEXT, file: 'journal/d.org' };
  /** Frost moved below Beds, plus a line another device added under Beds. */
  const MERGED = '* Beds\nfrom elsewhere\n* Frost\n** Mulch\n';

  function merged(answer: SaveResult) {
    const s = setup(TEXT, answer);
    s.api.getNote = () => Promise.resolve({ ...s.note, rev: 'r2', text: MERGED });
    return s;
  }

  async function moveFrost(hook: ReturnType<typeof setup>['hook']) {
    act(() => hook.result.current.step(note, { ordinal: 0, line: '* Frost' }, 'Frost', 1));
    await act(() => hook.result.current.doneMove());
  }

  it('a merged 200 leaves no draft behind (one would undo the upstream edit if saved)', async () => {
    const { hook } = merged({ kind: 'saved', rev: 'r2', changed: true });
    await moveFrost(hook);
    expect(readDraft(defaultStorage(), 'day-1')).toBeNull();
  });

  it('a 202 draft that was never read back is not replaced by a later save', async () => {
    const unread = {
      v: 1 as const,
      noteId: 'day-1',
      file: 'journal/d.org',
      baseRev: 'r1',
      baseText: TEXT,
      text: MERGED,
      updatedAt: 1,
      notSynced: true as const,
      committed: 'r2',
      unverified: { rev: 'r2', sent: MERGED },
      writer: 'earlier',
    };
    writeDraft(defaultStorage(), unread);
    const { hook } = setup(TEXT, { kind: 'offline' });
    await moveFrost(hook);
    expect(readDraft(defaultStorage(), 'day-1')).toEqual(unread);
  });

  it('a merged 202 keeps a draft that only waits for the push', async () => {
    const { hook } = merged({ kind: 'not-synced', rev: 'r2', message: 'Not pushed.' });
    await moveFrost(hook);
    expect(readDraft(defaultStorage(), 'day-1')).toMatchObject({
      baseRev: 'r2',
      text: MERGED,
      committed: 'r2',
    });
  });
});

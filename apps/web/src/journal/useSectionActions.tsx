/**
 * Section actions (`section-actions`): the `⋯` menu's Move up, Move down and
 * Delete, shared by Today (`TodayScreen`'s `DayBody`) and the Note view
 * (`NoteScreen`). Add under keeps living in `useSectionEdit` (`openUnder`);
 * this hook only adds the three actions the write layer in `packages/org`
 * (`subtree.ts`) makes possible.
 *
 * Every write re-reads the note fresh (`api.getNote`), exactly as
 * `useCompleteTask` does for a task: nothing here holds one note's text
 * across calls, so Undo and a move Done always act on the current bytes and
 * the server's three-way merge decides a stale save (`sync-and-conflict`).
 */
import { useCallback, useRef, useState } from 'react';
import {
  deleteSubtree,
  moveSubtree,
  siblingPosition,
  subtreeNodeIds,
  undoDelete,
  type SiblingPosition,
  type SubtreeDelete,
  type TopicTarget,
} from '@org-roam-pocket/org';
import type { BacklinkRowData, NotesApi, SaveResult } from '../api/client';
import { currentDevice } from '../editor/device';
import { beginSave } from '../editor/pending-saves';
import type { StatusUpdate } from '../sync/status';
import type { ToastRequest } from '../tasks/completion';

/** Undo's toast when the file no longer holds the bytes the delete wrote. */
export const UNDO_DELETE_REFUSED = "Couldn't undo: this changed.";
/** Shown for a move Done or a Delete that hits a save conflict (same as a section save's). */
export const ACTION_CONFLICT = 'This changed elsewhere. Your change was not saved.';
/** The reason Move and Delete give while offline (journal-today "Section actions offline"). */
export const OFFLINE_REASON = 'Offline';

export interface NoteRef {
  id: string;
  rev: string;
  text: string;
}

/** One step of move mode, taken from the text loaded when the mode began. */
export interface MoveMode {
  noteId: string;
  /** The heading as named when move mode began (for the sheet/bar's wording). */
  name: string;
  /** The target move mode started from; net `steps` from here is what Done saves. */
  origin: TopicTarget;
  /** Net steps taken so far (positive: down). */
  steps: number;
  /** Where the heading sits now, so the highlight and arrows track it. */
  current: TopicTarget;
  busy: boolean;
}

export interface DeleteConfirm {
  noteId: string;
  target: TopicTarget;
  name: string;
  subtopics: number;
  /** Backlinks of every `:ID:` heading in the subtree, deduped by source note; null until fetched. */
  linking: BacklinkRowData[] | null;
  /** The backlinks fetch failed: never claim there are no links when this is true. */
  fetchFailed: boolean;
}

export interface UseSectionActionsOptions {
  api: NotesApi;
  online: boolean;
  showToast: (t: ToastRequest) => void;
  onStatus?: ((status: StatusUpdate, message: string | null) => void) | undefined;
}

function dedupeBacklinks(rows: BacklinkRowData[]): BacklinkRowData[] {
  const seen = new Set<string>();
  const out: BacklinkRowData[] = [];
  for (const r of rows) {
    if (seen.has(r.sourceId)) continue;
    seen.add(r.sourceId);
    out.push(r);
  }
  return out;
}

export function useSectionActions(opts: UseSectionActionsOptions) {
  const { api, online, showToast, onStatus } = opts;
  const [move, setMove] = useState<MoveMode | null>(null);
  const [confirm, setConfirm] = useState<DeleteConfirm | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  /** Guards a move mode session against a stale Done/Cancel firing after it ended. */
  const moveSession = useRef(0);

  const siblingsOf = useCallback(
    (text: string, target: TopicTarget): SiblingPosition | null => siblingPosition(text, target),
    [],
  );

  /** Enters move mode at `target`, or (already in it) takes one more step. */
  const step = useCallback(
    (note: NoteRef, target: TopicTarget, name: string, dir: 1 | -1) => {
      const session = moveSession.current;
      setMove((cur) => {
        const origin = cur?.noteId === note.id ? cur.origin : target;
        const steps = (cur?.noteId === note.id ? cur.steps : 0) + dir;
        return { noteId: note.id, name, origin, steps, current: target, busy: false };
      });
      // Re-derive `current` against the note's current text, so the highlight
      // and the up/down guards track the heading as it actually moved.
      void (async () => {
        const fresh = await api.getNote(note.id).catch(() => null);
        if (!fresh || moveSession.current !== session) return;
        const base = move?.noteId === note.id ? move.origin : target;
        const steps = (move?.noteId === note.id ? move.steps : 0) + dir;
        const moved = moveSubtree(fresh.text, base, steps);
        if (!moved) return;
        setMove((cur) => (cur && cur.noteId === note.id ? { ...cur, current: moved.target } : cur));
      })();
    },
    [api, move],
  );

  const cancelMove = useCallback(() => {
    moveSession.current += 1;
    setMove(null);
  }, []);

  /** Done: one save of the net steps, from the note's current text. Nothing when net is zero. */
  const doneMove = useCallback(async () => {
    if (!move) return;
    if (move.steps === 0) {
      cancelMove();
      return;
    }
    const session = moveSession.current;
    setMove((cur) => (cur ? { ...cur, busy: true } : cur));
    const fresh = await api.getNote(move.noteId).catch(() => null);
    if (!fresh) {
      showToast({ message: ACTION_CONFLICT });
      moveSession.current += 1;
      setMove(null);
      return;
    }
    const moved = moveSubtree(fresh.text, move.origin, move.steps);
    if (!moved) {
      // The heading or its siblings changed under the pending move: refuse
      // rather than apply a stale offset or target.
      showToast({ message: ACTION_CONFLICT });
      moveSession.current += 1;
      setMove(null);
      return;
    }
    onStatus?.({ kind: 'saving' }, null);
    const end = beginSave(move.noteId);
    let res: SaveResult;
    try {
      res = await api.saveNote(move.noteId, {
        text: moved.text,
        baseRev: fresh.rev,
        device: currentDevice(),
      });
    } finally {
      end();
    }
    if (moveSession.current !== session) return;
    if (res.kind === 'saved') {
      onStatus?.({ kind: 'saved' }, null);
    } else {
      showToast({ message: ACTION_CONFLICT });
      onStatus?.({ kind: 'conflict' }, null);
    }
    moveSession.current += 1;
    setMove(null);
  }, [api, move, onStatus, showToast, cancelMove]);

  const runDelete = useCallback(
    async (
      noteId: string,
      target: TopicTarget,
      precomputed?: { edit: SubtreeDelete; rev: string },
    ) => {
      setBusyDelete(true);
      try {
        let edit = precomputed?.edit ?? null;
        let rev = precomputed?.rev ?? null;
        if (!edit) {
          const fresh = await api.getNote(noteId).catch(() => null);
          edit = fresh ? deleteSubtree(fresh.text, target) : null;
          rev = fresh?.rev ?? null;
        }
        if (!edit || !rev) {
          showToast({ message: ACTION_CONFLICT });
          return;
        }
        onStatus?.({ kind: 'saving' }, null);
        const end = beginSave(noteId);
        let res: SaveResult;
        try {
          res = await api.saveNote(noteId, {
            text: edit.after,
            baseRev: rev,
            device: currentDevice(),
          });
        } finally {
          end();
        }
        if (res.kind !== 'saved') {
          showToast({ message: ACTION_CONFLICT });
          onStatus?.({ kind: 'conflict' }, null);
          return;
        }
        onStatus?.({ kind: 'saved' }, null);
        const name = target.line.replace(/^\*+\s*/u, '');
        const subtopics = edit.subtopics;
        let settled = false;
        showToast({
          message:
            subtopics > 0
              ? `Deleted "${name}" and ${subtopics} subtopic${subtopics === 1 ? '' : 's'}`
              : `Deleted "${name}"`,
          action: {
            label: 'Undo',
            onAction: () => {
              if (settled) return;
              settled = true;
              void (async () => {
                const latest = await api.getNote(noteId).catch(() => null);
                const text = latest ? undoDelete(latest.text, edit) : null;
                if (!text || !latest) {
                  showToast({ message: UNDO_DELETE_REFUSED });
                  return;
                }
                const end2 = beginSave(noteId);
                let undoRes: SaveResult;
                try {
                  undoRes = await api.saveNote(noteId, {
                    text,
                    baseRev: latest.rev,
                    device: currentDevice(),
                  });
                } finally {
                  end2();
                }
                if (undoRes.kind !== 'saved') showToast({ message: UNDO_DELETE_REFUSED });
              })();
            },
          },
        });
      } finally {
        setBusyDelete(false);
      }
    },
    [api, onStatus, showToast],
  );

  /** Delete, straight away unless the subtree holds a node ID (then `confirm` opens first). */
  const requestDelete = useCallback(
    async (note: NoteRef, target: TopicTarget, name: string) => {
      const fresh = await api.getNote(note.id).catch(() => null);
      if (!fresh) return;
      const edit = deleteSubtree(fresh.text, target);
      if (!edit) return;
      const ids = subtreeNodeIds(fresh.text, target) ?? [];
      if (ids.length === 0) {
        await runDelete(note.id, target, { edit, rev: fresh.rev });
        return;
      }
      setConfirm({
        noteId: note.id,
        target,
        name,
        subtopics: edit.subtopics,
        linking: null,
        fetchFailed: false,
      });
      const rows: BacklinkRowData[] = [];
      let failed = false;
      for (const id of ids) {
        try {
          const n = await api.getNote(id);
          rows.push(...n.backlinks);
        } catch {
          failed = true;
        }
      }
      setConfirm((cur) =>
        cur && cur.noteId === note.id && cur.target.ordinal === target.ordinal
          ? { ...cur, linking: failed ? null : dedupeBacklinks(rows), fetchFailed: failed }
          : cur,
      );
    },
    [api, runDelete],
  );

  const confirmDelete = useCallback(async () => {
    if (!confirm) return;
    const { noteId, target } = confirm;
    setConfirm(null);
    await runDelete(noteId, target);
  }, [confirm, runDelete]);

  const cancelDelete = useCallback(() => setConfirm(null), []);

  return {
    move,
    confirm,
    busyDelete,
    online,
    siblingsOf,
    step,
    cancelMove,
    doneMove,
    requestDelete,
    confirmDelete,
    cancelDelete,
  };
}

export type SectionActions = ReturnType<typeof useSectionActions>;

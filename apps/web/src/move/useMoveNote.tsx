/**
 * The note's "Move to…" action (move-note): a header "…" menu item, the folder
 * sheet and the result toast with Undo. The move is one write like a link: it
 * claims the status, is admitted with every other write (and the offline
 * queue's replay) and never starts while a save of the note is out.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { MoveResult, NotesApi } from '../api/client';
import { queryKeys } from '../api/queries';
import type { MenuAction } from '../components/OverflowMenu';
import { Toast } from '../components/Toast';
import { currentDevice } from '../editor/device';
import { beginWrite, isSaving, NOTE_STILL_SAVING, queueSettled } from '../editor/pending-saves';
import type { ClaimStatus } from '../sync/status-owner';
import { folderLabel, folderOf } from './folders';
import { MoveSheet, MOVE_NEEDS_CONNECTION, type MovingNote } from './MoveSheet';

export const MOVE_DRAFT_WAITS = 'Sync your changes before moving this note.';
export const MOVE_IN_CONFLICT = 'This note has an unresolved sync conflict. Resolve it first.';
export const MOVE_ONE_AT_A_TIME =
  'Another note is still being created, linked or moved. Nothing was sent. Try again when it is done.';
export const MOVE_FAILED = 'Could not move the note. Nothing was moved.';
/**
 * Why moving waits on this device, or null: the note is in conflict, or this
 * device holds text of it the server may not have (a draft the note's editor
 * keeps, a section's kept text, a save out, or only the device's copy on screen).
 */
export function moveWaitReason(on: {
  draft: 'conflict' | 'elsewhere' | 'unsaved' | null;
  sectionNotice: boolean;
  saving: boolean;
  fromCache: boolean;
}): string | null {
  if (on.draft === 'conflict') return MOVE_IN_CONFLICT;
  if (on.draft !== null || on.sectionNotice || on.saving || on.fromCache) return MOVE_DRAFT_WAITS;
  return null;
}
export const movedTo = (folder: string) => `Moved to ${folderLabel(folder)}`;
export const movedBack = (folder: string) => `Moved back to ${folderLabel(folder)}`;
export const alreadyIn = (folder: string) => `Already in ${folderLabel(folder)}`;

interface MoveNoteInput {
  api: NotesApi;
  /** The file note on screen (a heading node's file); null while it loads. */
  note: (MovingNote & { id: string }) | null;
  /** The root note is never moved (its path is a setting). */
  isRoot: boolean;
  online: boolean;
  /** The commit the text on screen was read at, when it is the server's copy; else null. */
  serverRev: string | null;
  /** Why moving waits on this device (an unsynced draft, a conflict): the menu says so. */
  waitReason: string | null;
  claimStatus?: ClaimStatus | undefined;
  /** Reads the note on screen again (its file path changed). */
  reload: () => void;
}

interface ToastState {
  message: string;
  /** The folder to move back into (the Undo), when the toast offers one. */
  undoTo?: string;
}

export function useMoveNote(input: MoveNoteInput): {
  menuItems: MenuAction[];
  /** Why the item is disabled; null when it is not. */
  menuNote: string | null;
  overlay: ReactNode;
} {
  const { api, note, isRoot, online, serverRev, waitReason, claimStatus } = input;
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const latest = useRef(input);
  useEffect(() => {
    latest.current = input;
  });

  /** One move (or its Undo) with the status claim; null when nothing was sent. */
  const write = useCallback(
    async (id: string, folder: string, baseRev: string | null): Promise<MoveResult | null> => {
      const send = api.moveNote;
      if (!send) return null;
      if (busy.current) return null;
      // A save of this note out (the sheet may have been open while one started):
      // checked before the status is claimed, so nothing is left claimed.
      if (isSaving(id)) {
        return { kind: 'refused', status: 0, code: 'saving', message: NOTE_STILL_SAVING };
      }
      const claim = claimStatus?.({ kind: 'saving' });
      if (claim === null) {
        return { kind: 'refused', status: 0, code: 'busy', message: MOVE_ONE_AT_A_TIME };
      }
      busy.current = true;
      let res: MoveResult;
      const end = beginWrite('move');
      const settled = queueSettled();
      if (settled) await settled;
      try {
        res = await send.call(api, id, {
          folder,
          ...(baseRev ? { baseRev } : {}),
          device: currentDevice(),
        });
      } catch {
        res = { kind: 'refused', status: 0, code: null, message: MOVE_FAILED };
      } finally {
        end();
        busy.current = false;
      }
      if (claim) {
        if (claim.owned()) {
          const wasSaved = claim.before.kind === 'saved';
          claim.set(res.kind === 'moved' && wasSaved ? { kind: 'saved' } : claim.before);
        } else claim.end();
      }
      if (res.kind === 'moved') {
        // The note's file and its place in the index changed: read both again.
        void queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
        if (alive.current) latest.current.reload();
      }
      return res;
    },
    [api, claimStatus, queryClient],
  );

  /** The sheet's submit: on success the sheet closes and the toast offers Undo. */
  const submit = async (folder: string): Promise<MoveResult | null> => {
    if (!note) return null;
    if (!online) return { kind: 'offline' };
    const from = folderOf(note.file);
    const res = await write(note.id, folder, serverRev);
    if (!res || !alive.current) return res;
    if (res.kind === 'moved') {
      setOpen(false);
      setToast({ message: movedTo(folder), undoTo: from });
    } else if (res.kind === 'unchanged') {
      setOpen(false);
      setToast({ message: alreadyIn(folder) });
    }
    return res;
  };

  const undo = (to: string) => {
    setToast(null);
    if (!note) return;
    // After the move the screen's note may still carry the old path: the Undo
    // names its destination outright, and the server answers `unchanged` if
    // the note is somehow already there.
    void write(note.id, to, null).then((res) => {
      if (!res || !alive.current) return;
      if (res.kind === 'moved') setToast({ message: movedBack(to) });
      else if (res.kind === 'unchanged') setToast({ message: alreadyIn(to) });
      else if (res.kind === 'offline') setToast({ message: MOVE_NEEDS_CONNECTION });
      else setToast({ message: res.message });
    });
  };

  const canMove = !!api.moveNote && note !== null && !isRoot;
  const why = !online ? MOVE_NEEDS_CONNECTION : waitReason;
  const menuItems: MenuAction[] = canMove
    ? [{ label: 'Move to…', onSelect: () => setOpen(true), disabled: why !== null }]
    : [];

  const overlay = (
    <>
      <MoveSheet open={open} note={note} api={api} onClose={() => setOpen(false)} submit={submit} />
      {toast && (
        <Toast
          message={toast.message}
          {...(toast.undoTo !== undefined
            ? { action: { label: 'Undo', onAction: () => undo(toast.undoTo as string) } }
            : {})}
          onDismiss={() => setToast(null)}
        />
      )}
    </>
  );

  return { menuItems, menuNote: canMove ? why : null, overlay };
}

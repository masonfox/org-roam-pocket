/**
 * The move itself (move-note), in a lazy chunk: the folder sheet, the one write
 * and the result toast with Undo. `useMoveNote` renders it from the first time
 * "Move to…" is chosen and keeps it mounted, so the toast outlives the sheet.
 *
 * The move is one write like a link: it claims the status, is admitted with
 * every other write (and the offline queue's replay) and never starts while a
 * save of the note is out.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MoveResult, NotesApi } from '../api/client';
import { queryKeys } from '../api/queries';
import { Toast } from '../components/Toast';
import { currentDevice } from '../editor/device';
import { beginWrite, isSaving, NOTE_STILL_SAVING, queueSettled } from '../editor/pending-saves';
import type { ClaimStatus } from '../sync/status-owner';
import { folderLabel, folderOf } from './folders';
import {
  MOVE_FAILED,
  MOVE_NEEDS_CONNECTION,
  MOVE_ONE_AT_A_TIME,
  type MovingNote,
} from './messages';
import MoveSheet from './MoveSheet';

const movedTo = (folder: string) => `Moved to ${folderLabel(folder)}`;
const movedBack = (folder: string) => `Moved back to ${folderLabel(folder)}`;
const alreadyIn = (folder: string) => `Already in ${folderLabel(folder)}`;

export interface MoveControllerProps {
  api: NotesApi;
  /** The file note on screen (a heading node's file). */
  note: (MovingNote & { id: string }) | null;
  online: boolean;
  /** The commit the text on screen was read at, when it is the server's copy; else null. */
  serverRev: string | null;
  claimStatus?: ClaimStatus | undefined;
  /** Reads the note on screen again (its file path changed). */
  reload: () => void;
  open: boolean;
  onClose: () => void;
}

interface ToastState {
  message: string;
  /** The folder to move back into (the Undo), when the toast offers one. */
  undoTo?: string;
}

export default function MoveController(props: MoveControllerProps) {
  const { api, note, online, serverRev, claimStatus, open, onClose } = props;
  const queryClient = useQueryClient();
  const [toast, setToast] = useState<ToastState | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // The latest callbacks, so a reply arriving later calls the current screen's.
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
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
      onClose();
      setToast({ message: movedTo(folder), undoTo: from });
    } else if (res.kind === 'unchanged') {
      onClose();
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

  return (
    <>
      <MoveSheet open={open} note={note} api={api} onClose={onClose} submit={submit} />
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
}

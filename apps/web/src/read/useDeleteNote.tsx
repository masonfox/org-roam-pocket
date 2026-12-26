/**
 * Delete note (delete-note, tasks 2.2 to 2.4): the "…" menu's last item, the
 * confirmation, and the write.
 *
 * A delete is a write like a link, so it is hand-written the same way: one at a
 * time with the other writes (the shell's status claim, `beginWrite`), and sent
 * only from the server's copy (the draft guard: `serverRev` is null while the
 * text on screen is not the server's, and the sentence is then "still saving").
 * Online only: nothing is queued. On success the screen hands the deleted note
 * to its owner (`onDeleted`), which goes back, drops the device's copies and
 * shows "Deleted <title>" with Undo; on 409 `changed` the server's sentence
 * shows and the note is read again.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { DeleteResult, NotesApi, ResolveResult } from '../api/client';
import { queryKeys } from '../api/queries';
import type { MenuAction } from '../components/OverflowMenu';
import { Toast } from '../components/Toast';
import { currentDevice } from '../editor/device';
import { beginWrite, isSaving, NOTE_STILL_SAVING, queueSettled } from '../editor/pending-saves';
import type { ClaimStatus } from '../sync/status-owner';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog';

export const DELETE_NEEDS_CONNECTION = 'Deleting needs a connection.';
export const DELETE_FAILED = 'Could not delete the note. Nothing was deleted.';
export const DELETE_ONE_AT_A_TIME =
  'Another note is still being created, linked or deleted. Nothing was deleted. Try again when it is done.';
export const deletedMessage = (title: string) => `Deleted ${title}`;
export const restoredMessage = (title: string) => `Restored ${title}`;
export const UNDO_DELETE_FAILED = 'Could not restore the note.';

/** What a delete hands on: the note as the screen showed it, and the deleting commit. */
export interface DeletedNote {
  id: string;
  title: string;
  /** The file's path in the notes repository (where Undo puts it back). */
  path: string;
  /** The text the screen showed (the server's copy), restored byte for byte by Undo. */
  text: string;
  /** The deleting commit: the revision at which the path is absent. */
  rev: string;
}

/** Undo: puts the file back at its path with the text shown (`POST /api/restore`). */
export async function undoDelete(api: NotesApi, d: DeletedNote): Promise<ResolveResult> {
  if (!api.restorePath) return { kind: 'refused', status: 0, message: UNDO_DELETE_FAILED };
  try {
    return await api.restorePath({
      path: d.path,
      text: d.text,
      theirsRev: d.rev,
      device: currentDevice(),
    });
  } catch {
    return { kind: 'refused', status: 0, message: UNDO_DELETE_FAILED };
  }
}

export interface DeleteNoteInput {
  api: NotesApi;
  /** The file note on screen (a heading node's file); null while nothing is loaded. */
  note: { id: string; title: string; file: string } | null;
  /** The root note is never deleted: no item. */
  isRoot: boolean;
  /** The text on screen when it is the server's copy, and its commit; else null. */
  text: string;
  serverRev: string | null;
  /** Notes linking to it, when the screen is the file's own; null reads the file note first. */
  linkCount: number | null;
  online: boolean;
  /** Why deleting waits on this device (`moveWaitReason`); null when it need not. */
  waitReason: string | null;
  claimStatus?: ClaimStatus | undefined;
  /** The note is gone: go back, drop the device's copies, say so (with Undo). */
  onDeleted: (deleted: DeletedNote) => void;
  /** Reads the note on screen again (the screen's own reload). */
  reload: () => void;
}

export function useDeleteNote(input: DeleteNoteInput): {
  menuItems: MenuAction[];
  overlay: ReactNode;
} {
  const { api, note, isRoot, online } = input;
  const why = !online ? DELETE_NEEDS_CONNECTION : input.waitReason;
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fetchedCount, setFetchedCount] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const busyRef = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // The latest callbacks, so a reply arriving later calls the current screen's.
  const latest = useRef(input);
  useEffect(() => {
    latest.current = input;
  });

  const noteId = note?.id ?? null;
  const needCount = confirming && input.linkCount === null;
  useEffect(() => {
    if (!needCount || noteId === null) return;
    let live = true;
    api.getNote(noteId).then(
      (n) => {
        if (live) setFetchedCount(n.backlinks.length);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [needCount, noteId, api]);

  const begin = () => {
    if (!note) return;
    // The draft guard: only from the server's copy, with no save of it out.
    if (input.serverRev === null || isSaving(note.id)) {
      setToast(NOTE_STILL_SAVING);
      return;
    }
    setConfirming(true);
  };

  const say = (message: string) => {
    if (alive.current) setToast(message);
  };

  const confirm = async () => {
    const send = api.deleteNote;
    const { serverRev } = input;
    if (!note || !send || busyRef.current) return;
    if (!online) {
      setConfirming(false);
      say(DELETE_NEEDS_CONNECTION);
      return;
    }
    if (serverRev === null || isSaving(note.id)) {
      setConfirming(false);
      say(NOTE_STILL_SAVING);
      return;
    }
    // A wait that began under the open dialog (a draft another save kept).
    if (input.waitReason !== null) {
      setConfirming(false);
      say(input.waitReason);
      return;
    }
    const claim = input.claimStatus?.({ kind: 'saving' });
    if (claim === null) {
      setConfirming(false);
      say(DELETE_ONE_AT_A_TIME);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    const shown = { id: note.id, title: note.title, path: note.file, text: input.text };
    let res: DeleteResult;
    // One admission with every other write and the queue's replay.
    const end = beginWrite('delete');
    try {
      const settled = queueSettled();
      if (settled) await settled;
      res = await send.call(api, note.id, { baseRev: serverRev, device: currentDevice() });
    } catch {
      res = { kind: 'refused', status: 0, code: null, message: DELETE_FAILED };
    } finally {
      end();
      busyRef.current = false;
    }
    if (claim) {
      if (claim.owned()) {
        const wasSaved = claim.before.kind === 'saved';
        claim.set(res.kind === 'done' && wasSaved ? { kind: 'saved' } : claim.before);
      } else claim.end();
    }
    if (!alive.current) {
      // The screen closed while the delete was out: the owner still hears of a delete.
      if (res.kind === 'done') latest.current.onDeleted({ ...shown, rev: res.rev });
      return;
    }
    setBusy(false);
    setConfirming(false);
    if (res.kind === 'done') {
      // The index changed (the note is gone): refetch it, a request of its own.
      void queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
      latest.current.onDeleted({ ...shown, rev: res.rev });
    } else if (res.kind === 'offline') {
      say(DELETE_NEEDS_CONNECTION);
    } else if (res.kind === 'refused') {
      say(res.message);
      // Changed (or gone) since the screen loaded: read it again, never delete over unseen work.
      if (res.status === 409) latest.current.reload();
    } else {
      say(res.message);
    }
  };

  const cancel = useCallback(() => setConfirming(false), []);

  const menuItems: MenuAction[] =
    note && !isRoot && api.deleteNote
      ? [
          {
            label: 'Delete note',
            onSelect: begin,
            disabled: why !== null,
            ...(why ? { why } : {}),
            destructive: true,
          },
        ]
      : [];

  const overlay = (
    <>
      <ConfirmDeleteDialog
        title={confirming && note ? note.title : null}
        linkCount={input.linkCount ?? fetchedCount}
        busy={busy}
        onConfirm={() => void confirm()}
        onCancel={cancel}
      />
      {toast && <Toast message={toast} onDismiss={() => setToast(null)} />}
    </>
  );

  return { menuItems, overlay };
}

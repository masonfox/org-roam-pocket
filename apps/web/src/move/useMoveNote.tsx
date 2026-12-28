/**
 * The note's "Move to…" action (move-note): the header "…" menu item, and the
 * overlay that holds the folder sheet, the write and the result toast. Only the
 * item and its reasons are in the entry chunk; the overlay (`MoveController`)
 * is a lazy chunk requested the first time the item is chosen.
 */
import { useLayoutEffect, useState, type ReactNode } from 'react';
import type { NotesApi } from '../api/client';
import type { MenuAction } from '../components/OverflowMenu';
import { WaitStatus } from '../loading/Placeholder';
import { lazyWithRetry } from '../loading/lazyWithRetry';
import { useWait } from '../loading/useWait';
import type { ClaimStatus } from '../sync/status-owner';
import { MOVE_NEEDS_CONNECTION, type MovingNote } from './messages';

/** Updated by the open hook on every render (tasks.md 3.4): the one mount calls it. */
const moveReadyRef: { current: () => void } = { current: () => undefined };
const moveFailedRef: { current: () => void } = { current: () => undefined };
const MoveController = lazyWithRetry<import('./MoveController').MoveControllerProps>(
  () => import('./MoveController'),
  {
    message: 'Could not open Move to…. Try again.',
    fallback: null,
    onReady: () => moveReadyRef.current(),
    onError: () => moveFailedRef.current(),
  },
);

export const MOVE_DRAFT_WAITS = 'Sync your changes before moving this note.';
export const MOVE_IN_CONFLICT = 'This note has an unresolved sync conflict. Resolve it first.';

/**
 * Why the note's writes (move, link, delete) wait on this device, or null: the
 * note is in conflict, or this
 * device holds text of it the server may not have (a draft the note's editor
 * keeps, a section field open, a section's kept text, a save out, or only the
 * device's copy on screen).
 */
export function moveWaitReason(on: {
  draft: 'conflict' | 'elsewhere' | 'unsaved' | null;
  sectionNotice: boolean;
  fieldOpen: boolean;
  saving: boolean;
  fromCache: boolean;
}): string | null {
  if (on.draft === 'conflict') return MOVE_IN_CONFLICT;
  if (on.draft !== null || on.sectionNotice || on.fieldOpen || on.saving || on.fromCache)
    return MOVE_DRAFT_WAITS;
  return null;
}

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

export function useMoveNote(input: MoveNoteInput): {
  menuItems: MenuAction[];
  /** Why the item is disabled; null when it is not. */
  menuNote: string | null;
  overlay: ReactNode;
} {
  const { api, note, isRoot, online, serverRev, waitReason, claimStatus, reload } = input;
  const [open, setOpen] = useState(false);
  /** The overlay's chunk is requested from the first time the item is chosen, and stays mounted. */
  const [opened, setOpened] = useState(false);
  // A wait that began under the sheet, or while its chunk loaded: nothing is sent from it.
  if (open && waitReason) setOpen(false);
  // tasks.md 3.4: the sheet's own code wait (`lazyWithRetry`'s fallback is
  // null, so opening the menu item shows nothing until it mounts, same as
  // every other action here; this status is for assistive tech, and a
  // failed import is retried in place, menu item untouched).
  const [codeReady, setCodeReady] = useState(false);
  const [codeFailed, setCodeFailed] = useState(false);
  useLayoutEffect(() => {
    moveReadyRef.current = () => setCodeReady(true);
    moveFailedRef.current = () => setCodeFailed(true);
  });
  const wait = useWait(open && !codeReady && !codeFailed, 'move-sheet');

  const canMove = !!api.moveNote && note !== null && !isRoot;
  const why = !online ? MOVE_NEEDS_CONNECTION : waitReason;
  const menuItems: MenuAction[] = canMove
    ? [
        {
          label: 'Move to…',
          onSelect: () => {
            setCodeFailed(false);
            setOpened(true);
            setOpen(true);
          },
          disabled: why !== null,
        },
      ]
    : [];

  const overlay = opened ? (
    <>
      <MoveController
        api={api}
        note={note}
        online={online}
        serverRev={serverRev}
        claimStatus={claimStatus}
        reload={reload}
        open={open}
        onClose={() => setOpen(false)}
      />
      <WaitStatus show={wait === 'status'} text="Opening Move to…" />
    </>
  ) : null;

  return { menuItems, menuNote: canMove ? why : null, overlay };
}

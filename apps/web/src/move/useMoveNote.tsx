/**
 * The note's "Move to…" action (move-note): the header "…" menu item, and the
 * overlay that holds the folder sheet, the write and the result toast. Only the
 * item and its reasons are in the entry chunk; the overlay (`MoveController`)
 * is a lazy chunk requested the first time the item is chosen.
 */
import { lazy, Suspense, useState, type ReactNode } from 'react';
import type { NotesApi } from '../api/client';
import type { MenuAction } from '../components/OverflowMenu';
import type { ClaimStatus } from '../sync/status-owner';
import { MOVE_NEEDS_CONNECTION, type MovingNote } from './messages';

const MoveController = lazy(() => import('./MoveController'));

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
  /** A section field is open: a sheet still on its way (lazy chunk) is dropped. */
  fieldOpen?: boolean;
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
  if (open && input.fieldOpen) setOpen(false);

  const canMove = !!api.moveNote && note !== null && !isRoot;
  const why = !online ? MOVE_NEEDS_CONNECTION : waitReason;
  const menuItems: MenuAction[] = canMove
    ? [
        {
          label: 'Move to…',
          onSelect: () => {
            setOpened(true);
            setOpen(true);
          },
          disabled: why !== null,
        },
      ]
    : [];

  const overlay = opened ? (
    <Suspense fallback={null}>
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
    </Suspense>
  ) : null;

  return { menuItems, menuNote: canMove ? why : null, overlay };
}

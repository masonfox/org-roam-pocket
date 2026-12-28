/**
 * Batch 12 (task 12.3): "Link to MOC" on a note, "Add a note to this map" on
 * a MOC, the restricted picker, and the toast "Linked to <MOC title>" with
 * Undo for 4 seconds (spec `moc-linking`).
 *
 * A link is a write, so hand-written (design D14 rule 4): one at a time with
 * creates (the shell's status claim); after it succeeds the index query is
 * invalidated and the screen reads its note again (its own reload, whose
 * generation drops an older answer arriving after a newer one).
 * The draft guard: a link is sent only while the note on screen is the
 * server's copy (no save of it or of the other note in flight, no unsaved
 * text), else "This note is still saving…" and nothing is sent.
 */
import { useQueryClient } from '@tanstack/react-query';
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { IndexNode, IndexSnapshot, LinkResult, NotesApi } from '../api/client';
import { queryKeys } from '../api/queries';
import type { MenuAction } from '../components/OverflowMenu';
import { Toast } from '../components/Toast';
import { currentDevice } from '../editor/device';
import { beginWrite, queueSettled, isSaving, NOTE_STILL_SAVING } from '../editor/pending-saves';
import { lazyWithRetry } from '../loading/lazyWithRetry';
import type { Viewed } from '../read/recent';
import type { ClaimStatus } from '../sync/status-owner';

const MocPicker = lazyWithRetry<import('./MocPicker').MocPickerProps>(() => import('./MocPicker'), {
  message: 'Could not load the picker.',
});

/** Spec "Cannot be its own parent". */
export const LINK_SELF = "A note can't be its own MOC";
export const LINK_NEEDS_CONNECTION = 'Linking notes needs a connection';
export const LINK_ONE_AT_A_TIME =
  'Another note is still being created or linked. Nothing was sent. Try again when it is done.';
export const LINK_UNDONE = 'Link undone.';
export const linkedTo = (title: string) => `Linked to ${title}`;
/** The server could not be asked (an API without the link routes, or a throw). */
export const LINK_FAILED = 'Could not link the note. Nothing was linked.';

export interface MocLinkingInput {
  api: NotesApi;
  /** The file note on screen (a heading node's file). */
  note: { id: string; title: string; isMap: boolean } | null;
  /** The screen's note ID (a heading node's own ID), read again after a write. */
  screenId: string;
  /** The note's parent from its `#+parent` id link, or null. */
  parentId: string | null;
  /** The commit the text on screen was read at, when it is the server's copy; else null. */
  serverRev: string | null;
  index: IndexSnapshot | null;
  indexError?: boolean;
  onRetryIndex?: () => void;
  viewed: readonly Viewed[];
  online: boolean;
  /** Why linking waits on this device (`moveWaitReason`); null when it need not. */
  waitReason?: string | null;
  claimStatus?: ClaimStatus | undefined;
  onOpen: (id: string) => void;
  /**
   * Reads the note on screen again after a link or undo: the screen's own
   * reload, one generation shared with its editor exits, so only the latest
   * reload applies.
   */
  reload: () => void;
}

interface ToastState {
  message: string;
  undoRev?: string;
}

/**
 * The note's actions for the header's "…" menu ("Link to MOC", and "Choose a
 * different MOC" when it has a parent), the map's "Add a note to this map" handler, and the picker and
 * toast to render once.
 */
export function useMocLinking(input: MocLinkingInput): {
  /** The note's actions for the header's "…" menu (C28). */
  menuItems: MenuAction[];
  /** Why an item is disabled, shown under the items; null when none is. */
  menuNote: string | null;
  addToMap: (() => void) | null;
  addWhy: string | null;
  overlay: ReactNode;
} {
  const { api, note, parentId, serverRev, index, online, claimStatus, onOpen } = input;
  const queryClient = useQueryClient();
  const [picker, setPicker] = useState<'parent' | 'add' | null>(null);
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
  const latest = useRef(input);
  useEffect(() => {
    latest.current = input;
  });

  const canSend = online && !!api.linkToMoc;
  const why = canSend ? (input.waitReason ?? null) : LINK_NEEDS_CONNECTION;
  // A wait that began while the picker's chunk loaded: nothing is sent from it.
  if (picker !== null && input.waitReason) setPicker(null);

  /** One write (a link or an undo) with the status claim; null when nothing was sent. */
  const write = useCallback(
    async (send: () => Promise<LinkResult>): Promise<LinkResult | null> => {
      if (busy.current) return null;
      const claim = claimStatus?.({ kind: 'saving' });
      if (claim === null) {
        setToast({ message: LINK_ONE_AT_A_TIME });
        return null;
      }
      busy.current = true;
      let res: LinkResult;
      // One admission with every other write and the queue's replay (PK).
      const end = beginWrite('link');
      const settled = queueSettled();
      if (settled) await settled;
      try {
        res = await send();
      } catch {
        res = { kind: 'refused', status: 0, code: null, message: LINK_FAILED };
      } finally {
        end();
        busy.current = false;
      }
      if (claim) {
        if (res.kind !== 'offline' && res.otherConflictIds?.length) claim.set({ kind: 'conflict' });
        else if (claim.owned()) {
          const wasSaved = claim.before.kind === 'saved';
          claim.set(res.kind === 'done' && wasSaved ? { kind: 'saved' } : claim.before);
        } else claim.end();
      }
      if (res.kind === 'done') {
        // The index changed (both notes' links): refetch it, a request of its own.
        void queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
        if (alive.current) latest.current.reload();
      }
      return res;
    },
    [claimStatus, queryClient],
  );

  const say = (res: LinkResult, done: ToastState) => {
    if (!alive.current) return;
    if (res.kind === 'done') setToast(done);
    else if (res.kind === 'offline') setToast({ message: LINK_NEEDS_CONNECTION });
    else setToast({ message: res.message });
  };

  const undo = (rev: string) => {
    setToast(null);
    const send = api.undoLink;
    if (!send) return;
    void write(() => send(rev)).then((res) => {
      if (res) say(res, { message: LINK_UNDONE });
    });
  };

  /** Links `child` to `moc` from the screen's copy at `serverRev`. */
  const link = (child: { id: string }, moc: { id: string; title: string }) => {
    setPicker(null);
    // Spec "Self link": nothing is sent.
    if (child.id === moc.id) {
      setToast({ message: LINK_SELF });
      return;
    }
    const send = api.linkToMoc;
    if (!send || !online) {
      setToast({ message: LINK_NEEDS_CONNECTION });
      return;
    }
    // The draft guard: only from the server's copy, with no save of either note out.
    if (serverRev === null || isSaving(child.id) || isSaving(moc.id)) {
      setToast({ message: NOTE_STILL_SAVING });
      return;
    }
    void write(() =>
      send({ noteId: child.id, mocId: moc.id, baseRev: serverRev, device: currentDevice() }),
    ).then((res) => {
      if (res)
        say(res, { message: linkedTo(moc.title), undoRev: res.kind === 'done' ? res.rev : '' });
    });
  };

  const onPick = (picked: IndexNode) => {
    if (!note) return;
    if (picker === 'add') link(picked, { id: note.id, title: note.title });
    else link({ id: note.id }, { id: picked.id, title: picked.title });
  };

  // The note header's "…" menu (C28): no inline buttons between the header and the body.
  const menuItems: MenuAction[] = note
    ? [
        {
          label: 'Link to MOC',
          // Spec "Already linked": with a parent, the parent opens.
          onSelect: () => (parentId ? onOpen(parentId) : setPicker('parent')),
          disabled: !parentId && why !== null,
        },
        ...(parentId
          ? [
              {
                label: 'Choose a different MOC',
                onSelect: () => setPicker('parent'),
                disabled: why !== null,
              },
            ]
          : []),
      ]
    : [];

  const overlay = (
    <>
      {picker !== null && note && (
        <Suspense fallback={null}>
          <MocPicker
            mode={picker}
            nodes={index?.nodes ?? null}
            rootId={index?.root ?? null}
            noteId={note.id}
            viewed={input.viewed}
            indexError={input.indexError ?? false}
            {...(input.onRetryIndex ? { onRetryIndex: input.onRetryIndex } : {})}
            onPick={onPick}
            onClose={() => setPicker(null)}
          />
        </Suspense>
      )}
      {toast && (
        <Toast
          message={toast.message}
          {...(toast.undoRev
            ? { action: { label: 'Undo', onAction: () => undo(toast.undoRev as string) } }
            : {})}
          onDismiss={() => setToast(null)}
        />
      )}
    </>
  );

  return {
    menuItems,
    menuNote: menuItems.some((i) => i.disabled) ? why : null,
    addToMap: note?.isMap ? () => setPicker('add') : null,
    addWhy: why,
    overlay,
  };
}

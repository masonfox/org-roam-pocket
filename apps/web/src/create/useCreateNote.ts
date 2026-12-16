/**
 * Batch 8: one creation request (`POST /api/notes`) and what it leads to.
 * A write, so hand-written (design D14 rule 4); after it succeeds the index
 * query is invalidated (refetched without joining a request that may predate
 * the write), and the new note is loaded by its own screen's query.
 */
import { formatWallClock, type TemplateKind, type WallClock } from '@org-roam-pocket/org';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CreateRequest, ExistingNote, NotesApi } from '../api/client';
import { queryKeys } from '../api/queries';
import { currentDevice } from '../editor/device';
import type { StatusUpdate, SyncStatus } from '../sync/status';

/** Spec sentence wherever creating is offline (read-view, link-picker, note-creation). */
export { CREATE_NEEDS_CONNECTION } from '../editor/create-note';

export const CREATE_UNREACHABLE = 'Could not reach the notes repository. Nothing was created.';
export const CREATE_SOURCE_CHANGED =
  'The note with this link changed elsewhere. Nothing was created. Open it again and retry.';
export const CREATE_REFUSED = 'Could not create the note. Nothing was created.';

/** A note that was created (pushed, or committed and not pushed yet). */
export interface Created {
  id: string;
  title: string;
  path: string;
  /** Set when the commit is not pushed yet (Not synced). */
  notSynced?: string;
}

export type CreateState =
  | { kind: 'idle' }
  | { kind: 'pending' }
  | ({ kind: 'exists' } & ExistingNote)
  | { kind: 'error'; message: string };

export interface CreateInput {
  kind: TemplateKind;
  title: string;
  now: WallClock;
  roam?: CreateRequest['roam'];
}

/**
 * Sends one creation at a time. `onCreated` runs once the note exists; the
 * shell's status shows Saving, then Saved (or Not synced, or Conflict when the
 * create's pull recorded conflicts for earlier saves).
 *
 * The status is the whole app's: a create that wrote nothing puts back the
 * status it replaced, and a status someone else set while it ran (the editor's
 * own Saving, say) is left alone unless the create has worse news.
 */
export function useCreateNote(
  api: NotesApi,
  onStatus: ((s: StatusUpdate) => void) | undefined,
  onCreated: (note: Created) => void,
) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<CreateState>({ kind: 'idle' });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const busy = useRef(false);

  const create = useCallback(
    async (input: CreateInput) => {
      if (busy.current) return;
      busy.current = true;
      setState({ kind: 'pending' });
      // This exact object marks the status as the create's own.
      const mine: SyncStatus = { kind: 'saving' };
      let before: SyncStatus = { kind: 'saved' };
      onStatus?.((current) => {
        before = current;
        return mine;
      });
      const res = await api.createNote({
        kind: input.kind,
        title: input.title,
        now: formatWallClock(input.now),
        device: currentDevice(),
        ...(input.roam ? { roam: input.roam } : {}),
      });
      busy.current = false;
      if (res.kind === 'created') {
        const after: SyncStatus = res.otherConflictIds?.length
          ? { kind: 'conflict' }
          : res.notSynced
            ? { kind: 'not-synced' }
            : { kind: 'saved' };
        onStatus?.((current) => (current === mine || after.kind !== 'saved' ? after : current));
        // The index changed: refetch it (a request of its own, after the write).
        void queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
        if (alive.current) setState({ kind: 'idle' });
        onCreated({
          id: res.id,
          title: res.title,
          path: res.path,
          ...(res.notSynced ? { notSynced: res.notSynced } : {}),
        });
        return;
      }
      // Nothing was written: put back what the create replaced, if still shown.
      onStatus?.((current) => (current === mine ? before : current));
      if (!alive.current) return;
      switch (res.kind) {
        case 'exists':
          // The index may not know the existing file yet.
          void queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
          setState({ kind: 'exists', path: res.path, existing: res.existing });
          return;
        case 'offline':
          setState({ kind: 'error', message: 'Creating notes needs a connection' });
          return;
        case 'unreachable':
          setState({ kind: 'error', message: CREATE_UNREACHABLE });
          return;
        case 'source-changed':
          setState({ kind: 'error', message: CREATE_SOURCE_CHANGED });
          return;
        case 'refused':
          setState({
            kind: 'error',
            message: res.status === 400 && res.message ? res.message : CREATE_REFUSED,
          });
          return;
      }
    },
    [api, onStatus, onCreated, queryClient],
  );

  const reset = useCallback(() => setState({ kind: 'idle' }), []);
  return { state, create, reset };
}

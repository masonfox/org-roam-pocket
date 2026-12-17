/**
 * Batch 8: one creation request (`POST /api/notes`) and what it leads to.
 * A write, so hand-written (design D14 rule 4); after it succeeds the index
 * query is invalidated (refetched without joining a request that may predate
 * the write), and the new note is loaded by its own screen's query.
 */
import { formatWallClock, type TemplateKind, type WallClock } from '@org-roam-pocket/org';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CreateRequest, CreateResult, ExistingNote, NotesApi } from '../api/client';
import { queryKeys } from '../api/queries';
import { CREATE_NEEDS_CONNECTION } from '../editor/create-note';
import { currentDevice } from '../editor/device';
import { beginWrite, queueSettled } from '../editor/pending-saves';
import type { ClaimStatus } from '../sync/status-owner';

export const CREATE_UNREACHABLE = 'Could not reach the notes repository. Nothing was created.';
export const CREATE_SOURCE_CHANGED =
  'The note with this link changed elsewhere. Nothing was created. Open it again and retry.';
export const CREATE_REFUSED = 'Could not create the note. Nothing was created.';
/** Another create is still running (one at a time across the app, review M). */
export const CREATE_ONE_AT_A_TIME =
  'Another note is still being created. Nothing was sent. Try again when it is done.';

/** A note that was created (committed and pushed). */
export interface Created {
  id: string;
  title: string;
  path: string;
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
  parent?: CreateRequest['parent'];
}

/**
 * Sends one creation at a time, across the whole app: while another create
 * holds the status claim, this one is refused before anything is sent (a
 * dismissed sheet's create may still be running). `onCreated` runs once the
 * note exists. A create is all or nothing.
 *
 * The status is the whole app's, so the create only claims it for its Saving
 * (sync/status-owner) and then:
 * - shows Conflict when its pulls recorded conflicts for earlier saves,
 *   whether or not it wrote anything;
 * - otherwise, if nobody wrote the status meanwhile, shows Saved after a
 *   create when Saved was showing before (spec: Saving then Saved), and puts
 *   back what was showing in every other case (a Conflict, Not synced or
 *   queued count stays; an editor's Saving stays for its save flow to end);
 * - leaves a status someone else wrote meanwhile alone.
 */
export function useCreateNote(
  api: NotesApi,
  claimStatus: ClaimStatus | undefined,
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
      const claim = claimStatus?.({ kind: 'saving' });
      if (claim === null) {
        setState({ kind: 'error', message: CREATE_ONE_AT_A_TIME });
        return;
      }
      busy.current = true;
      setState({ kind: 'pending' });
      let res: CreateResult;
      // One admission with every other write and the queue's replay (PK).
      const end = beginWrite('create');
      const settled = queueSettled();
      if (settled) await settled;
      try {
        res = await api.createNote({
          kind: input.kind,
          title: input.title,
          now: formatWallClock(input.now),
          device: currentDevice(),
          ...(input.roam ? { roam: input.roam } : {}),
          ...(input.parent ? { parent: input.parent } : {}),
        });
      } catch (err) {
        // Never leave the claim open (it would refuse every later create).
        if (claim?.owned()) claim.set(claim.before);
        else claim?.end();
        busy.current = false;
        throw err;
      } finally {
        end();
      }
      busy.current = false;
      if (claim) {
        if (res.kind !== 'offline' && res.otherConflictIds?.length) claim.set({ kind: 'conflict' });
        else if (claim.owned()) {
          const wasSaved = claim.before.kind === 'saved';
          claim.set(res.kind === 'created' && wasSaved ? { kind: 'saved' } : claim.before);
        } else claim.end();
      }
      if (res.kind === 'created') {
        // The index changed: refetch it (a request of its own, after the write).
        void queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
        if (alive.current) setState({ kind: 'idle' });
        onCreated({ id: res.id, title: res.title, path: res.path });
        return;
      }
      if (!alive.current) return;
      switch (res.kind) {
        case 'exists':
          // The index may not know the existing file yet.
          void queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
          setState({ kind: 'exists', path: res.path, existing: res.existing });
          return;
        case 'offline':
          setState({ kind: 'error', message: CREATE_NEEDS_CONNECTION });
          return;
        case 'unreachable':
          setState({ kind: 'error', message: CREATE_UNREACHABLE });
          return;
        case 'source-changed':
          setState({ kind: 'error', message: CREATE_SOURCE_CHANGED });
          return;
        case 'busy':
        case 'uncertain':
          setState({ kind: 'error', message: res.message });
          return;
        case 'refused':
          setState({
            kind: 'error',
            // A 400 (the title) or 409 (an ignored file name) says why; nothing was written.
            message:
              (res.status === 400 || res.status === 409) && res.message
                ? res.message
                : CREATE_REFUSED,
          });
          return;
      }
    },
    [api, claimStatus, onCreated, queryClient],
  );

  const reset = useCallback(() => setState({ kind: 'idle' }), []);
  return { state, create, reset };
}

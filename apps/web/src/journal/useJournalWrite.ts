/**
 * Batch 9: one journal write (`POST /api/journal`). A write, so hand-written
 * (design D14 rule 4): after it succeeds, the index query is refetched (the
 * day may be new), then the day's note is read with a GET of its own and
 * written into the Query cache, only while the screen that wrote is open.
 *
 * Like a create (useCreateNote), it claims the shell's status for its Saving
 * and is refused before sending while another create or journal write holds
 * the claim: one write of this kind at a time across the app.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { JournalRequest, JournalResult, NotesApi } from '../api/client';
import { queryKeys } from '../api/queries';
import { currentDevice } from '../editor/device';
import { beginWrite, queueSettled } from '../editor/pending-saves';
import type { ClaimStatus } from '../sync/status-owner';

/** Offline with no queue on the device (batch 11 queues the text where it can). */
export const JOURNAL_NEEDS_CONNECTION = 'Adding to the journal needs a connection';
export const JOURNAL_UNREACHABLE = 'Could not reach the notes repository. Nothing was added.';
export const JOURNAL_REFUSED = 'Could not add to the journal. Nothing was added.';
export const JOURNAL_ONE_AT_A_TIME =
  'Another note is still being created or added. Nothing was sent. Try again when it is done.';

export type JournalWriteState =
  { kind: 'idle' } | { kind: 'pending' } | { kind: 'error'; message: string };

/** What a write that wrote nothing (or may not have) tells the user. */
export function journalMessage(res: Exclude<JournalResult, { kind: 'written' }>): string {
  switch (res.kind) {
    case 'already-applied':
      return '';
    case 'offline':
      return JOURNAL_NEEDS_CONNECTION;
    case 'unreachable':
      return JOURNAL_UNREACHABLE;
    case 'topic-changed':
    case 'busy':
    case 'uncertain':
      return res.message;
    case 'refused':
      // A 400 (what was typed) or 409 (a file name) says why; a 503 says what the server is doing.
      return [400, 409, 503].includes(res.status) && res.message ? res.message : JOURNAL_REFUSED;
  }
}

export function useJournalWrite(api: NotesApi, claimStatus: ClaimStatus | undefined) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<JournalWriteState>({ kind: 'idle' });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const busy = useRef(false);

  /**
   * Sends `request` as built (its day is never recomputed). True once written,
   * or once `opts.offline` took the text (batch 11: a request that got no
   * answer is queued; it returns null when queued, else why it could not be).
   */
  const send = useCallback(
    async (
      request: JournalRequest,
      opts: { offline?: () => Promise<string | null> } = {},
    ): Promise<boolean> => {
      if (busy.current) return false;
      const claim = claimStatus?.({ kind: 'saving' });
      if (claim === null) {
        setState({ kind: 'error', message: JOURNAL_ONE_AT_A_TIME });
        return false;
      }
      busy.current = true;
      setState({ kind: 'pending' });
      let res: JournalResult;
      // One admission with every other write and the queue's replay (PK).
      const end = beginWrite('journal');
      const settled = queueSettled();
      if (settled) await settled;
      try {
        res = api.addToJournal
          ? await api.addToJournal({ ...request, device: currentDevice() })
          : { kind: 'refused', status: 0, message: JOURNAL_REFUSED };
      } catch (err) {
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
          claim.set(res.kind === 'written' && wasSaved ? { kind: 'saved' } : claim.before);
        } else claim.end();
      }
      if (res.kind === 'offline' && opts.offline) {
        // No answer at all: queued with the same id, so a replay is idempotent.
        const why = await opts.offline();
        if (alive.current)
          setState(why === null ? { kind: 'idle' } : { kind: 'error', message: why });
        return why === null;
      }
      if (res.kind !== 'written' && res.kind !== 'already-applied') {
        if (alive.current) setState({ kind: 'error', message: journalMessage(res) });
        return false;
      }
      // The day may be new: the index first (its own request, after the write).
      await queryClient.invalidateQueries({ queryKey: queryKeys.index, exact: true });
      if (res.kind === 'written' && res.id !== null) {
        try {
          const note = await api.getNote(res.id);
          if (alive.current) queryClient.setQueryData(queryKeys.note(res.id), note);
        } catch {
          // The day's own query shows its error and Retry.
          if (alive.current) {
            await queryClient.invalidateQueries({ queryKey: queryKeys.note(res.id), exact: true });
          }
        }
      }
      if (alive.current) setState({ kind: 'idle' });
      return true;
    },
    [api, claimStatus, queryClient],
  );

  const reset = useCallback(() => setState({ kind: 'idle' }), []);
  return { state, send, reset };
}
